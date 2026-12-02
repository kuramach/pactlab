import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { BuildiumFixtureTransport, PM_RENT_ROLL_EVIDENCE, pullPropertyManagement } from '@pactlab/connectors';
import {
  addSyntheticDealMember,
  createSyntheticTenant,
  startTestDatabase,
  type SyntheticTenant,
  type TestDatabase,
} from '@pactlab/db/testing';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';
import { pdfOf } from '../packs/acceptance-kit';
import { briarwoodLeaseFiles, PLANTED_CONCESSION } from './briarwood-lease-files';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
const NOW = new Date('2026-11-29T12:00:00Z');
type Body = Record<string, unknown>;
type Unit = { key: string; label: string; tenantLabel: string | null; unit: string | null; tenant: string | null; status: string; rent: string; concession: string };
type View = {
  stage: string;
  viewer: string;
  trust: { level: number; label: string; triangulated: string[] };
  summary: { units: number; occupied: number; occupancy: string; monthlyRent: string; concessionsMonthly: string; delinquentUnits: number };
  units: Unit[];
};
type Source = { id: string; trustLevel: number; provenance: { sha256: string; requestId: string | null; bodyRetained: boolean }[] };
type Result = { check: string; key: string; outcome: string; direction: number; title: string };

/**
 * T-201 acceptance: the seller connects Buildium (a synthetic account) and Pactlab pulls the rent roll,
 * leases, tenant ledgers, deposits and books server-side at level 4 with provenance, restricted from the
 * buyer and with no tenant contact or payment details kept. The buyer sees aggregates at the teaser,
 * "Unit A-12, Tenant 47" after the NDA and real units and names only where the seller released them after
 * the LOI. The planted account raises its four multifamily drafts once; rent collected that disagrees with
 * the owner's books is a draft; the clean twin reconciles to the books (level 5) and to the T-12. The signed
 * lease files in the data room are read against the system (T-201d): the planted concession missing from the
 * rent roll is a cited draft naming no one, and the clean twin's files agree.
 */
describe('property-management connectors: Buildium (T-201)', { timeout: 300_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let alpha: SyntheticTenant;
  let other: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const pacts: Record<'planted' | 'clean', string> = { planted: '', clean: '' };
  const sources: Record<'planted' | 'clean', string> = { planted: '', clean: '' };

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, method: 'GET' | 'POST', url: string, payload?: Body) {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const deal = (which: 'planted' | 'clean', path: string) => `/v1/deals/${pacts[which]}${path}`;
  const view = async (who: string, which: 'planted' | 'clean' = 'planted') => {
    const response = await call(who, 'GET', deal(which, `/verified-sources/${sources[which]}/property-disclosure`));
    expect(response.status, response.text).toBe(200);
    return response.body as unknown as View;
  };

  /** The seller's own T-12 and occupancy history, imported through the ordinary pipeline. */
  async function importCsv(which: 'planted' | 'clean', target: string, fileName: string, csv: string) {
    const uploaded = await app.inject({
      method: 'POST',
      url: deal(which, `/uploads?${new URLSearchParams({ system: 'pactlab_standard', fileName, target }).toString()}`),
      headers: { authorization: `Bearer ${tokens[`${which}Lead`]!}`, 'content-type': 'text/csv' },
      payload: Buffer.from(csv),
    });
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    const upload = uploaded.json() as { id: string; suggestedMapping: Body };
    const imported = await call(`${which}Lead`, 'POST', deal(which, `/uploads/${upload.id}/import`), { mapping: upload.suggestedMapping });
    expect(imported.status, imported.text).toBe(200);
  }
  /** A T-12 and occupancy history consistent with the system's own rent roll (so the cross-checks pass). */
  async function importBooks(which: 'planted' | 'clean', account: 'briarwood-planted' | 'briarwood-clean') {
    const pull = await pullPropertyManagement(new BuildiumFixtureTransport(account, { now: () => NOW }));
    const roll = pull.records.filter((r) => r.evidenceType === PM_RENT_ROLL_EVIDENCE);
    const occupied = roll.filter((r) => r.canonical.status === 'occupied');
    const cents = occupied.reduce((sum, r) => sum + Math.round(Number(r.canonical.in_place_rent) * 100), 0);
    const monthly = (cents / 100).toFixed(2);
    const months = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
    await importCsv(which, 'MULTIFAMILY_T12', 't12.csv', ['month,rental_income,other_income,operating_expenses,net_operating_income', ...months.map((m) => `${m},${monthly},0,1000,${(cents / 100 - 1000).toFixed(2)}`)].join('\n'));
    await importCsv(which, 'MULTIFAMILY_OCCUPANCY', 'occupancy-history.csv', ['period,unit_type,units,occupied_units,average_rent,concessions', ...months.map((m) => `${m},All,${roll.length},${occupied.length},1800,0`)].join('\n'));
  }
  /** The account's signed lease files, put in the pact's data room as PDFs; their document ids by file name. */
  async function uploadLeaseFiles(which: 'planted' | 'clean', account: 'briarwood-planted' | 'briarwood-clean') {
    const pull = await pullPropertyManagement(new BuildiumFixtureTransport(account, { now: () => NOW }));
    const files = briarwoodLeaseFiles(pull.records, { planted: account === 'briarwood-planted' });
    expect(files.length).toBeGreaterThanOrEqual(8);
    const ids: Record<string, string> = {};
    for (const file of files) {
      const uploaded = await call(`${which}Lead`, 'POST', deal(which, '/documents'), { fileName: file.fileName, contentType: 'application/pdf', contentBase64: pdfOf(file.markdown).toString('base64'), dataClass: 'BUSINESS' });
      expect(uploaded.status, uploaded.text).toBe(201);
      ids[file.fileName] = uploaded.body['id'] as string;
    }
    return { files, ids };
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    alpha = await createSyntheticTenant(db.owner, 'Alpha');
    other = await createSyntheticTenant(db.owner, 'Other');
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      signing: { fixture: true, docusign: null },
      foresightAutoBaseline: false,
      uploads: { objectStore: new InMemoryObjectStore(), malwareScanner: new SignatureMalwareScanner() },
      documents: { objectStore: new InMemoryObjectStore(), malwareScanner: new SignatureMalwareScanner() },
      verifiedSources: { keySecret: 'test-disclosure-key-test-disclosure-key', now: () => NOW },
    });
    const lead = await token(alpha.subject, alpha.auth0OrganizationId);
    tokens['other'] = await token(other.subject, other.auth0OrganizationId);
    for (const which of ['planted', 'clean'] as const) {
      tokens[`${which}Lead`] = lead;
      const pact = await call(`${which}Lead`, 'POST', '/v1/pacts', {
        name: `Briarwood ${which}`,
        baseCurrency: 'USD',
        buyer: { name: 'Alpha Capital', ownership: 'PRIVATE' },
        seller: { name: 'Briarwood Commons (synthetic)', ownership: 'PRIVATE', companyType: 'MULTIFAMILY' },
      });
      expect(pact.status, pact.text).toBe(201);
      pacts[which] = pact.body['id'] as string;
      const seller = await addSyntheticDealMember(db.owner, { ...alpha, dealId: pacts[which] }, 'TARGET_CONTRIBUTOR');
      tokens[`${which}Seller`] = await token(seller.subject, alpha.auth0OrganizationId);
    }
    tokens['lead'] = lead;
    tokens['seller'] = tokens['plantedSeller']!;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('only the seller connects; the pull is server-side, level 4, with provenance and no tenant contact details', async () => {
    expect((await call('lead', 'POST', deal('planted', '/verified-sources/buildium'), { account: 'briarwood-planted' })).status).toBe(403);
    expect((await call('other', 'POST', deal('planted', '/verified-sources/buildium'), { account: 'briarwood-planted' })).status).toBe(404);
    expect((await call('seller', 'POST', deal('planted', '/verified-sources/buildium'), { mode: 'LIVE', clientId: 'synthetic-id', clientSecret: 'synthetic-secret' })).body['code']).toBe('LIVE_CONSENT_NOT_CONFIGURED');
    expect((await call('seller', 'POST', deal('planted', '/verified-sources/buildium'), { account: 'somebody-real' })).body['code']).toBe('UNKNOWN_FIXTURE');
    const connected = await call('seller', 'POST', deal('planted', '/verified-sources/buildium'), { account: 'briarwood-planted', via: 'RINSE' });
    expect(connected.status, connected.text).toBe(201);
    const source = connected.body as unknown as Source;
    sources.planted = source.id;
    expect(source.trustLevel).toBe(4);
    // Every response is recorded by hash and request id; tenant data's bodies are never retained.
    expect(source.provenance.length).toBeGreaterThan(0);
    expect(source.provenance.every((p) => /^[0-9a-f]{64}$/.test(p.sha256) && p.requestId && !p.bodyRetained)).toBe(true);
    const evidence = await db.owner.query<{ n: number; lo: number; hi: number; restricted: boolean; leaked: number }>(
      `SELECT count(*)::int AS n, min(trust_level) AS lo, max(trust_level) AS hi, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted,
              count(*) FILTER (WHERE canonical::text ~ '@example\\.invalid|\\+1 555|ACH|bank_account')::int AS leaked
         FROM evidence_items WHERE connection_id = $1`,
      [sources.planted],
    );
    expect(evidence.rows[0]).toMatchObject({ lo: 4, hi: 4, restricted: true, leaked: 0 });
    const types = await db.owner.query<{ evidence_type: string }>(`SELECT DISTINCT evidence_type FROM evidence_items WHERE connection_id = $1 ORDER BY 1`, [sources.planted]);
    expect(types.rows.map((r) => r.evidence_type)).toEqual(['multifamily.delinquency', 'multifamily.t12_month', 'multifamily.unit', 'pm.bank_deposit', 'pm.lease', 'pm.ledger_entry', 'pm.property']);
    // The rent roll lands in the import target's shape, so the multifamily calculator reads it unchanged.
    expect((await call('lead', 'GET', deal('planted', '/evidence?limit=100'))).text).not.toContain('(synthetic)');
  });

  it('at the teaser the buyer sees aggregates and the trust badge only', async () => {
    const teaser = await view('lead');
    expect(teaser).toMatchObject({ stage: 'TEASER', viewer: 'BUYER', trust: { level: 4 }, units: [] });
    expect(teaser.summary).toMatchObject({ units: 132, delinquentUnits: 9 });
    expect(Number(teaser.summary.occupancy)).toBeGreaterThan(0.9);
    const seller = await view('seller');
    expect(seller.viewer).toBe('SELLER');
    expect(seller.units.find((u) => u.status === 'occupied')?.tenant).toMatch(/\(synthetic\)$/);
  });

  it('after the NDA, "Unit A-12, Tenant 47"; a release before the LOI still names no one', async () => {
    expect((await call('seller', 'POST', deal('planted', '/verified-sources/nda'), { signedOn: '2026-11-01' })).status).toBe(201);
    const nda = await view('lead');
    expect(nda.stage).toBe('NDA');
    const occupied = nda.units.find((u) => u.status === 'occupied')!;
    expect(occupied.label).toMatch(/^Unit [A-Z]-\d+$/);
    expect(occupied.tenantLabel).toMatch(/^Tenant \d+$/);
    expect(occupied).toMatchObject({ unit: null, tenant: null });
    expect(Number(occupied.rent)).toBeGreaterThan(0);
    const text = JSON.stringify(nda);
    expect(text).not.toContain('(synthetic)');
    expect(text).not.toMatch(/"[A-D]-1\d\d"/);
    expect((await call('lead', 'POST', deal('planted', `/verified-sources/${sources.planted}/releases`), { scope: 'ALL' })).status).toBe(403);
    expect((await call('seller', 'POST', deal('planted', `/verified-sources/${sources.planted}/releases`), { scope: 'ALL' })).status).toBe(201);
    expect(JSON.stringify(await view('lead'))).not.toContain('(synthetic)');
  });

  it('after the LOI, names where the seller released them, never contact details, audited as unmasked reads', async () => {
    await db.owner.query(`SET session_replication_role = replica`);
    try {
      await db.owner.query(
        `INSERT INTO loi_versions (id, organization_id, deal_id, batch_id, version, status, fields, created_by, sent_at, countersigned_at, exclusivity_ends_at)
         VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 1, 'COUNTERSIGNED', '{}'::jsonb, $3, '2026-11-18T00:00:00Z', '2026-11-20T00:00:00Z', '2027-01-20T00:00:00Z')`,
        [alpha.organizationId, pacts.planted, alpha.userId],
      );
    } finally {
      await db.owner.query(`SET session_replication_role = DEFAULT`);
    }
    const named = await view('lead');
    expect(named.stage).toBe('LOI');
    expect(named.units.filter((u) => u.status === 'occupied').every((u) => u.tenant?.endsWith('(synthetic)') && /^[A-D]-\d+$/.test(u.unit ?? ''))).toBe(true);
    const text = JSON.stringify(named);
    for (const leak of ['@example.invalid', '+1 555', 'ACH', 'bank_account', 'email', 'phone']) expect(text).not.toContain(leak);
    // Withdraw, then release one unit only.
    const releases = await db.owner.query<{ id: string }>(`SELECT id FROM disclosure_releases WHERE deal_id = $1 AND withdraws_id IS NULL`, [pacts.planted]);
    expect((await call('seller', 'POST', deal('planted', `/verified-sources/${sources.planted}/releases`), { scope: 'WITHDRAW', withdraws: releases.rows[0]?.id })).status).toBe(201);
    const masked = await view('lead');
    expect(masked.units.every((u) => u.tenant === null && u.unit === null)).toBe(true);
    const first = masked.units.find((u) => u.status === 'occupied')!;
    expect((await call('seller', 'POST', deal('planted', `/verified-sources/${sources.planted}/releases`), { scope: 'RECORDS', customerKeys: [first.key] })).status).toBe(201);
    const one = await view('lead');
    expect(one.units.filter((u) => u.tenant !== null).map((u) => u.key)).toEqual([first.key]);
    const audit = await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'disclosure.unmasked_read'`, [pacts.planted]);
    expect(audit.rows[0]?.n).toBeGreaterThanOrEqual(2);
    expect((await call('other', 'GET', deal('planted', `/verified-sources/${sources.planted}/property-disclosure`))).status).toBe(404);
  });

  it('forensics on the planted account raise the four drafts once; the books disagree with rent collected', async () => {
    await importBooks('planted', 'briarwood-planted');
    const leaseFiles = await uploadLeaseFiles('planted', 'briarwood-planted');
    expect((await call('seller', 'POST', deal('planted', '/verified-sources/quickbooks'), { company: 'briarwood-books' })).status).toBe(201);
    expect((await call('seller', 'POST', deal('planted', `/verified-sources/${sources.planted}/forensics`))).status).toBe(403);
    const run = await call('lead', 'POST', deal('planted', `/verified-sources/${sources.planted}/forensics`));
    expect(run.status, run.text).toBe(201);
    const results = run.body['results'] as Result[];
    const outcome = (check: string, key?: string) => results.find((r) => r.check === check && (!key || r.key === key))?.outcome;
    for (const check of ['PROPERTY_ADDED_LATE', 'LEASE_BACKDATING', 'OCCUPIED_NO_PAYMENTS', 'RENT_BUMP_CLUSTER', 'TRIANGULATION']) expect(outcome(check), check).toBe('FLAG');
    // T-201d: the planted concession is in a signed lease file and missing from the rent roll; the rest agree.
    expect(results.find((r) => r.key === 'concession-mismatch')).toMatchObject({ check: 'CONCESSION_MISMATCH', outcome: 'FLAG', direction: -1, title: '1 concession in the signed leases missing from the system' });
    expect(outcome('CONCESSION_MISMATCH', 'lease-file-terms')).toBe('PASS');
    expect(outcome('RENT_ROLL_VS_T12')).toBe('PASS');
    expect(outcome('OCCUPANCY_VS_HISTORY')).toBe('PASS');
    const drafted = run.body['drafted'] as number;
    expect(drafted).toBe(6);
    const findings = await db.owner.query<{ title: string; status: string; description: string; evidence_item_id: string }>(
      `SELECT f.title, f.status, f.description, l.evidence_item_id FROM findings f JOIN finding_evidence_links l ON l.finding_id = f.id WHERE f.deal_id = $1 AND f.fingerprint LIKE 'forensics:%' AND l.evidence_item_id IS NOT NULL`,
      [pacts.planted],
    );
    expect(findings.rows).toHaveLength(6);
    expect(findings.rows.every((r) => r.status === 'DRAFT' && r.description.includes('Read from Buildium server to server'))).toBe(true);
    // Drafts never name a tenant or a unit number (rule 7); each cites evidence the buyer can open.
    expect(JSON.stringify(findings.rows)).not.toMatch(/\(synthetic\)|"[A-D]-1\d\d"/);
    const cited = await call('lead', 'GET', deal('planted', `/evidence/${findings.rows[0]?.evidence_item_id}`));
    expect(cited.status, cited.text).toBe(200);
    // The concession draft cites the lease file's clause, verified on its page, and names no one.
    const quoted = await db.owner.query<{ title: string; description: string; direction: number; citation: { documentId: string; pageNumber: number; quote: string } }>(
      `SELECT f.title, f.description, f.direction, l.document_citation AS citation FROM findings f JOIN finding_evidence_links l ON l.finding_id = f.id WHERE f.deal_id = $1 AND f.fingerprint LIKE 'forensics:%' AND l.document_citation IS NOT NULL`,
      [pacts.planted],
    );
    expect(quoted.rows).toHaveLength(1);
    const plantedFile = leaseFiles.files.find((f) => f.markdown.includes(`$${PLANTED_CONCESSION}`))!;
    expect(quoted.rows[0]).toMatchObject({ title: '1 concession in the signed leases missing from the system', direction: -1, citation: { documentId: leaseFiles.ids[plantedFile.fileName], pageNumber: 2, quote: `rent concession of $${PLANTED_CONCESSION} a month for the term.` } });
    expect(quoted.rows[0]?.description).toContain('against the signed lease files in the data room');
    expect(JSON.stringify(quoted.rows)).not.toMatch(/\(synthetic\)|[A-D]-1\d\d/);
    expect((await call('lead', 'POST', deal('planted', `/verified-sources/${sources.planted}/forensics`))).body['drafted']).toBe(0);
    expect((await call('seller', 'GET', deal('planted', '/findings'))).text).not.toContain('backdated');
    expect((await view('lead')).trust.level).toBe(4);
  });

  it('the clean twin reconciles to the books (level 5) and to the T-12, and raises nothing', async () => {
    const connected = await call('cleanSeller', 'POST', deal('clean', '/verified-sources/buildium'), { account: 'briarwood-clean' });
    expect(connected.status, connected.text).toBe(201);
    sources.clean = (connected.body as unknown as Source).id;
    expect((await call('cleanSeller', 'POST', deal('clean', '/verified-sources/quickbooks'), { company: 'briarwood-books' })).status).toBe(201);
    await importBooks('clean', 'briarwood-clean');
    await uploadLeaseFiles('clean', 'briarwood-clean');
    const run = await call('cleanLead', 'POST', deal('clean', `/verified-sources/${sources.clean}/forensics`));
    expect(run.status, run.text).toBe(201);
    const results = run.body['results'] as Result[];
    expect(results.filter((r) => r.outcome === 'FLAG').map((r) => r.check)).toEqual([]);
    // The signed lease files agree with the system: rent, dates and concessions (T-201d).
    expect(results.filter((r) => r.check === 'CONCESSION_MISMATCH').map((r) => [r.key, r.outcome])).toEqual([
      ['lease-file-terms', 'PASS'],
      ['concession-mismatch', 'PASS'],
    ]);
    expect(results.find((r) => r.check === 'TRIANGULATION')).toMatchObject({ outcome: 'PASS', title: expect.stringMatching(/^Rent collected verified against the books: matches within/) });
    expect(run.body['drafted']).toBe(0);
    const teaser = await view('cleanLead', 'clean');
    expect(teaser.trust.level).toBe(5);
    expect(teaser.trust.triangulated.join(' ')).toMatch(/Rent collected verified against the books/);
    expect(teaser.trust.triangulated.join(' ')).toMatch(/Rent roll reconciles to the T-12/);
  });

  it('the ledger disclosure refuses a property source, and revoking stops pulls', async () => {
    expect((await call('lead', 'GET', deal('planted', `/verified-sources/${sources.planted}/disclosure`))).body['code']).toBe('NOT_A_LEDGER');
    const revoked = await call('seller', 'POST', deal('planted', `/verified-sources/${sources.planted}/revoke`));
    expect(revoked.body['status']).toBe('REVOKED');
    expect((await call('seller', 'POST', deal('planted', `/verified-sources/${sources.planted}/pull`))).body['code']).toBe('CONNECTION_REVOKED');
    expect((await view('lead')).summary.units).toBe(132);
  });
});
