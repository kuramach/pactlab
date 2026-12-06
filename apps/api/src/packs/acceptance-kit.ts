import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import { applyLenses, IMPORT_TARGET_DEFINITIONS, lensesFor, newId, PACK_IDS, PACKS, packWithModules, type ImportTarget, type PackId, type PackModuleId } from '@pactlab/domain';
import type { ClaudeGateway } from '@pactlab/ai';
import type { MarketRentProvider, PropertyPhotoProvider, PropertyRecordProvider } from '@pactlab/connectors';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { expect } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { syntheticPdf } from '../documents/synthetic-files';
import { FileSystemObjectStore } from '../documents/storage-adapters';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';

/**
 * Pack acceptance harness (test-only): generates the public demo data
 * (scripts/demo-data/generate.py), starts the real API on a fresh database,
 * creates a pact whose seller is the pack, and loads one `<pack>/<CURRENCY>/`
 * folder through the real import and document APIs — billing, every pack
 * extract (by the target's file name) and every document as a PDF built the
 * way the demo kit builds them.
 */
const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
export type Body = Record<string, unknown>;

export interface AcceptanceDeal {
  readonly app: NestFastifyApplication;
  readonly dealId: string;
  readonly folder: string;
  readonly readme: string;
  /** Uploaded documents by PDF file name. */
  readonly documents: Readonly<Record<string, string>>;
  call(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, who: string, payload?: unknown): Promise<{ status: number; body: Body }>;
  /** The `Authorization` header value for `who`, for tests that read raw (non-JSON) responses. */
  bearer(who: string): string;
  /** POST a CSV file as `who` (an upload). */
  upload(url: string, who: string, csv: string): Promise<{ status: number; body: Body }>;
  /**
   * Seat one more person on the pact under `name` (an investor names their seat, T-141). Like the
   * bidder tests, an organization member holding only that deal role: RLS for real guests is proven in
   * packages/db (spv.test.ts); here the API's role checks and the data layer's wall are what is tested.
   */
  addPerson(name: string, role: 'INVESTOR' | 'VIEWER' | 'BIDDER', options?: { investorId?: string; bidId?: string }): Promise<string>;
  /** The schema owner's query, for assertions that must read past RLS. */
  ownerQuery(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  close(): Promise<void>;
}

/** A PDF as the demo kit builds it: pages split on `---page---`, lines wrapped at 92 characters. */
export function pdfOf(markdown: string): Buffer {
  const wrap = (text: string) =>
    text.split('\n').flatMap((paragraph) => {
      const lines: string[] = [];
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        if (`${line} ${word}`.trim().length > 92) {
          lines.push(line);
          line = word;
        } else line = `${line} ${word}`.trim();
      }
      return [...lines, line];
    });
  return Buffer.from(syntheticPdf(markdown.split(/^---page---$/m).map((page) => wrap(page.trim()))));
}

export async function startAcceptanceDeal(packId: PackId, currency: string, options: { dataClasses?: Record<string, string>; gateway?: ClaudeGateway; marketRents?: MarketRentProvider | null; propertyRecords?: PropertyRecordProvider | null; propertyPhotos?: PropertyPhotoProvider | null; initiatedBy?: 'SELLER'; variant?: string; packModules?: PackModuleId[]; importFirst?: ImportTarget[]; lenses?: string[]; prepare?: (folder: string) => void } = {}): Promise<AcceptanceDeal> {
  const repo = resolve(import.meta.dirname, '../../../..');
  const out = mkdtempSync(join(tmpdir(), `pactlab-${packId.toLowerCase()}-`));
  const run = spawnSync('python3', [join(repo, 'scripts/demo-data/generate.py'), out], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`generate.py failed: ${run.stderr}`);
  const pack = PACKS[packId];
  // A variant of the pack's demo lives in a subfolder of each currency (T-199: pharma-biotech/<CUR>/ai-platform).
  const folder = join(out, pack.slug, currency, options.variant ?? '');
  const storeDir = mkdtempSync(join(tmpdir(), 'pactlab-acceptance-uploads-'));
  // A test may add to the generated folder before it loads (T-217: a lens's own files, written by the test's fixture).
  options.prepare?.(folder);

  const db: TestDatabase = await startTestDatabase();
  const a: SyntheticTenant = await createSyntheticTenant(db.owner, 'Alpha');
  const b: SyntheticTenant = await createSyntheticTenant(db.owner, 'Bravo');
  const pair = await generateKeyPair('RS256');
  const key: CryptoKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
  const app = await createApp({
    prisma: db.prisma,
    identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
    logger: createLogger('api-test', { level: process.env['TEST_LOG'] ? 'error' : 'silent' }),
    uploads: { objectStore: new FileSystemObjectStore(storeDir), malwareScanner: new SignatureMalwareScanner() },
    documents: { objectStore: new InMemoryObjectStore(), malwareScanner: new SignatureMalwareScanner(), ...(options.gateway ? { gateway: options.gateway } : {}) },
    ...(options.marketRents !== undefined ? { marketRents: options.marketRents } : {}),
    ...(options.propertyRecords !== undefined ? { propertyRecords: options.propertyRecords } : {}),
    ...(options.propertyPhotos !== undefined ? { propertyPhotos: options.propertyPhotos } : {}),
  });
  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  const tokens: Record<string, string> = { lead: await token(a.subject, a.auth0OrganizationId), other: await token(b.subject, b.auth0OrganizationId) };

  const call: AcceptanceDeal['call'] = async (method, url, who, payload) => {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who] ?? ''}` }, ...(payload !== undefined ? { payload: payload as Body } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as Body };
  };

  const upload: AcceptanceDeal['upload'] = async (url, who, csv) => {
    const response = await app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${tokens[who] ?? ''}`, 'content-type': 'text/csv' }, payload: Buffer.from(csv) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as Body };
  };

  const pact = await call('POST', '/v1/pacts', 'lead', {
    name: `Project ${pack.label}`,
    baseCurrency: currency,
    // A seller-led sale (T-196): the seller holds the pact and names no buyer.
    ...(options.initiatedBy === 'SELLER' ? { initiatedBy: 'SELLER', buyer: null } : { buyer: { name: 'Alpha Capital', ownership: 'PRIVATE' } }),
    seller: { name: `${pack.label} target (synthetic)`, ownership: 'PRIVATE', companyType: packId },
    ...(options.packModules ? { packModules: options.packModules } : {}),
    // The starting lens selection (T-218): the named lenses on, every other lens offered to the pack off.
    ...(options.lenses ? { lenses: lensesFor(packId).filter((lens) => lens.available).map((lens) => ({ id: lens.id, enabled: options.lenses?.includes(lens.id) ?? false })) } : {}),
  });
  expect(pact.status, JSON.stringify(pact.body)).toBe(201);
  const dealId = pact.body['id'] as string;
  for (const role of ['REVIEWER', 'TARGET_CONTRIBUTOR'] as const) {
    const member = await addSyntheticDealMember(db.owner, { ...a, dealId }, role);
    tokens[role.toLowerCase()] = await token(member.subject, a.auth0OrganizationId);
  }

  const importCsv = async (file: string, target: string) => {
    const query = new URLSearchParams({ system: 'pactlab_standard', fileName: file, ...(target === 'BILLING_INVOICE_LINE' ? {} : { target }) });
    const uploaded = await app.inject({
      method: 'POST',
      url: `/v1/deals/${dealId}/uploads?${query.toString()}`,
      headers: { authorization: `Bearer ${tokens['lead'] ?? ''}`, 'content-type': 'text/csv' },
      payload: readFileSync(join(folder, file)),
    });
    expect(uploaded.statusCode, `${file}: ${uploaded.body}`).toBe(201);
    const upload = uploaded.json() as { id: string; suggestedMapping: Body };
    const imported = await call('POST', `/v1/deals/${dealId}/uploads/${upload.id}/import`, 'lead', { mapping: upload.suggestedMapping });
    expect(imported.status, `${file}: ${JSON.stringify(imported.body)}`).toBe(200);
    expect(imported.body['syncRun'], file).toMatchObject({ status: 'SUCCEEDED', issuesCount: 0 });
  };
  // A folder's README may import some files first (`importFirst`, in its order): the rest follow in the pack's order.
  // A lens's targets import only when its file is in the folder: a planted gap is a file the room does not hold.
  const core = packWithModules(packId, options.packModules ?? []).importTargets;
  const targets = applyLenses(packWithModules(packId, options.packModules ?? []), packId, options.lenses ?? []).importTargets.filter((target) => core.includes(target) || existsSync(join(folder, IMPORT_TARGET_DEFINITIONS[target].fileName)));
  const first = (options.importFirst ?? []).filter((target) => targets.includes(target));
  for (const target of [...first, ...targets.filter((target) => !first.includes(target))]) await importCsv(IMPORT_TARGET_DEFINITIONS[target].fileName, target);
  const documents: Record<string, string> = {};
  for (const file of readdirSync(join(folder, 'documents')).filter((name) => name.endsWith('.md'))) {
    const uploaded = await call('POST', `/v1/deals/${dealId}/documents`, 'lead', {
      fileName: file.replace(/\.md$/, '.pdf'),
      contentType: 'application/pdf',
      contentBase64: pdfOf(readFileSync(join(folder, 'documents', file), 'utf8')).toString('base64'),
      dataClass: options.dataClasses?.[file] ?? (file.startsWith('99-') ? 'FINANCIAL' : 'BUSINESS'),
    });
    expect(uploaded.status, `${file}: ${JSON.stringify(uploaded.body)}`).toBe(201);
    documents[file.replace(/\.md$/, '.pdf')] = uploaded.body['id'] as string;
  }

  const addPerson: AcceptanceDeal['addPerson'] = async (name, role, extra = {}) => {
    const userId = newId();
    const subject = `auth0|${name}-${userId.slice(-6)}`;
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [userId, subject, `${name} (synthetic)`, `${name}@example.test`]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'MEMBER')`, [newId(), a.organizationId, userId]);
    await db.owner.query(`INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role, investor_id, bid_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [newId(), a.organizationId, dealId, userId, role, extra.investorId ?? null, extra.bidId ?? null]);
    tokens[name] = await token(subject, a.auth0OrganizationId);
    return userId;
  };

  return {
    app,
    dealId,
    folder,
    addPerson,
    ownerQuery: async (sql, params = []) => (await db.owner.query(sql, params)) as { rows: Record<string, unknown>[] },
    readme: readFileSync(join(folder, 'README.md'), 'utf8'),
    documents,
    call,
    bearer: (who) => `Bearer ${tokens[who] ?? ''}`,
    upload,
    close: async () => {
      await app.close();
      await db.stop();
      for (const dir of [out, storeDir]) rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Every built pack with rules has an acceptance folder per currency (guards the harness inputs). */
export const ACCEPTANCE_CURRENCIES = ['USD', 'EUR', 'GBP'] as const;

/** GET …/metrics/pack as the history checks read it (T-184, T-184b). */
export type PackMetricsBody = {
  calculator: string;
  metrics: { key: string; value: string | null; history?: { period: string; value: string | null }[] }[];
  history?: { years: string[]; rows: { key: string; values: (string | null)[] }[]; coverage: { key: string; summary: string }[]; asks: { needs: string[]; note: string }[] };
};
/** The five calendar years of history the demo data holds (T-184b). */
export const HISTORY_YEARS = ['2021', '2022', '2023', '2024', '2025'] as const;
/** A ratio of two integer sums as the history reads it: rounded half up to `digits` places. */
export function ratioOf(numerator: bigint, denominator: bigint, digits = 4): string {
  const scale = 10n ** BigInt(digits);
  const scaled = (numerator * scale * 2n + denominator) / (2n * denominator);
  return (Number(scaled) / Number(scale)).toFixed(digits);
}
/** Σ a column of a CSV's rows as integer hundredths (money and hours with up to two decimals). */
export const centsOf = (rows: readonly string[][], index: number) => rows.reduce((total, row) => total + BigInt(Math.round(Number(row[index] ?? '0') * 100)), 0n);
/** A demo CSV's rows, header dropped (no quoted commas in the history files). */
export const csvRows = (folder: string, file: string) => readFileSync(join(folder, file), 'utf8').trim().split('\n').slice(1).map((line) => line.split(','));
export const BUILT_PACKS = PACK_IDS.filter((id) => PACKS[id].built && PACKS[id].findingRules.length > 0);

export type BridgeLine = { kind: string; findingId?: string; amount: { amount: string } };

/**
 * The human path from a drafted pack finding to a valuation run: optionally
 * price it (as a reviewer would for a drag the rule leaves unpriced), submit,
 * accept as a second person, link it to a scenario and run it. Returns the
 * run's purchase-price bridge lines.
 */
export async function acceptAndValue(
  deal: AcceptanceDeal,
  finding: { id: string; version: number },
  options: { pricedRisk?: { type: string; currency: string; low: string; high: string; basis: string }; assumptions?: Record<string, unknown> } = {},
): Promise<BridgeLine[]> {
  const base = `/v1/deals/${deal.dealId}/findings/${finding.id}`;
  let version = finding.version;
  if (options.pricedRisk) {
    const priced = await deal.call('PATCH', base, 'lead', { expectedVersion: version, pricedRisk: options.pricedRisk });
    expect(priced.status, JSON.stringify(priced.body)).toBe(200);
    version = Number(priced.body['version']);
  }
  const submitted = await deal.call('POST', `${base}/reviews`, 'lead', { expectedVersion: version, decision: 'SUBMITTED', rationale: 'Sources checked (synthetic)' });
  expect(submitted.status, JSON.stringify(submitted.body)).toBe(201);
  const accepted = await deal.call('POST', `${base}/reviews`, 'reviewer', { expectedVersion: version + 1, decision: 'ACCEPTED', rationale: 'Evidence supports the finding (synthetic)' });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
  const scenarios = `/v1/deals/${deal.dealId}/valuation/scenarios`;
  const created = await deal.call('POST', scenarios, 'lead', {
    name: 'Base case',
    values: {
      assumptions: options.assumptions ?? { method: 'ARR_MULTIPLE', arr: '6000000.00', multiple: '3' },
      bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' },
      findingLinks: [{ findingId: finding.id, point: 'LOW' }],
    },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const scenarioId = (created.body['scenario'] as { id: string }).id;
  const ran = await deal.call('POST', `${scenarios}/${scenarioId}/runs`, 'lead', { expectedVersion: 1 });
  expect(ran.status, JSON.stringify(ran.body)).toBe(201);
  return (ran.body['latestRun'] as { result: { bridge: { lines: BridgeLine[] } } }).result.bridge.lines;
}
