import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import { newId, PACK_LENSES, PACKS, type FindingRule, type LensRegistry, type PackLensDefinition } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { DEFAULT_PACK_REGISTRY } from '../findings/pack-rules';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
type Body = Record<string, unknown>;

/** A test-only lens over a test-only rule (no pack rule is retrofitted as a lens, T-218's boundary). */
const LENS_RULE: FindingRule = {
  id: 'test-lens-largest-customer',
  version: '1',
  evidenceTypes: ['billing.customer'],
  detect: ({ evidence }) => {
    const top = [...evidence].sort((x, y) => Number(y.canonical['mrr'] ?? 0) - Number(x.canonical['mrr'] ?? 0))[0];
    return top ? [{ key: `lens:${top.sourceRecordId}`, domain: 'FINANCIAL', title: `Lens check: ${top.sourceRecordId}`, description: 'Test lens rule.', severity: 'LOW', confidence: 'HIGH', direction: 0, directionRationale: 'Test lens: informational.', evidenceIds: [top.id] }] : [];
  },
};
const LENS: PackLensDefinition = {
  id: 'software.test-lens',
  version: 2,
  companyType: 'SOFTWARE_SAAS',
  title: 'Test structure',
  appliesWhen: 'The deal has the test structure.',
  introduction: 'Checks the test structure against the evidence.',
  example: 'Your exit is a test rather than a sale.',
  evidenceAsked: 'The test offering memorandum.',
  whenOn: 'The test check runs and intake asks for the memorandum.',
  defaultOn: false,
  available: true,
  findingRules: [LENS_RULE.id],
  evidenceTypes: ['billing.customer'],
  importTargets: [],
  documentCategories: ['OFFERING_PPM'],
};
const LENSES: LensRegistry = { ...PACK_LENSES, [LENS.id]: LENS };

const PACT = { name: 'Project Lens (synthetic)', baseCurrency: 'USD', initiatedBy: 'BUYER', buyer: { name: 'Alpha Capital (synthetic)', ownership: 'PRIVATE' }, seller: { name: 'Lensco (synthetic)', ownership: 'PRIVATE', companyType: 'SOFTWARE_SAAS' } };

describe('pack lens selection (T-218)', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let key: CryptoKey;
  let dealId = '';
  const tokens: Record<string, string> = {};

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(method: 'GET' | 'POST' | 'PUT', url: string, who: string, payload?: Body, headers: Record<string, string> = {}) {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who] ?? ''}`, ...headers }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: response.json() as Body };
  }
  const lensOf = (body: Body) => (body['lenses'] as { lens: { id: string; introduction: string; example: string }; enabled: boolean; source: string; choice: { reason: string | null; setByName: string | null } | null }[]).find((entry) => entry.lens.id === LENS.id);
  const runRules = async () => { const ran = await call('POST', `/v1/deals/${dealId}/findings/pack-rules/run`, 'lead'); if (ran.status !== 200) throw new Error(JSON.stringify(ran)); return ran.body as { rules: { id: string }[] }; };
  const checklistIds = async () => ((await call('GET', `/v1/deals/${dealId}/intake`, 'lead')).body['checklist'] as { id: string }[]).map((item) => item.id);

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      // The core software rules are not the subject: only the lens's rule runs, when the lens is on.
      packs: { packs: { ...PACKS, SOFTWARE_SAAS: { ...PACKS.SOFTWARE_SAAS, findingRules: [] } }, rules: { ...DEFAULT_PACK_REGISTRY.rules, [LENS_RULE.id]: LENS_RULE } },
      lenses: LENSES,
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    tokens['other'] = await token(b.subject, b.auth0OrganizationId);
    for (const role of ['REVIEWER', 'TARGET_CONTRIBUTOR'] as const) {
      const member = await addSyntheticDealMember(db.owner, a, role);
      tokens[role.toLowerCase()] = await token(member.subject, a.auth0OrganizationId);
    }
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('lists the lens with its registry help under the organization defaults; only an owner or admin sets them', async () => {
    const listed = await call('GET', '/v1/organization/lenses', 'lead');
    expect(listed.status).toBe(200);
    expect(listed.body['canEdit']).toBe(true);
    const organizationLenses = listed.body['items'] as { companyType: string; lenses: { lens: { id: string; introduction: string; example: string }; enabled: boolean; source: string }[] }[];
    expect(organizationLenses.find((item) => item.companyType === 'SOFTWARE_SAAS')?.lenses).toMatchObject([{ lens: { id: LENS.id, introduction: LENS.introduction, example: LENS.example }, enabled: false, source: 'PLATFORM_DEFAULT' }]);
    expect(organizationLenses.find((item) => item.companyType === 'MULTIFAMILY')?.lenses.some((item) => item.lens.id === 'multifamily.insurance-repricing' && !item.enabled)).toBe(true);
    expect((await call('PUT', `/v1/organization/lenses/SOFTWARE_SAAS/${LENS.id}`, 'reviewer', { enabled: true })).status).toBe(403);
    expect((await call('PUT', `/v1/organization/lenses/HOTELS/${LENS.id}`, 'lead', { enabled: true })).status).toBe(422);
    const set = await call('PUT', `/v1/organization/lenses/SOFTWARE_SAAS/${LENS.id}`, 'lead', { enabled: true });
    expect(set.status).toBe(200);
    expect((set.body['items'] as { companyType: string; lenses: { lens: { id: string }; enabled: boolean; source: string }[] }[]).find((item) => item.companyType === 'SOFTWARE_SAAS')?.lenses).toMatchObject([{ enabled: true, source: 'ORG_DEFAULT' }]);
    const audit = await db.owner.query(`SELECT outcome FROM audit_events WHERE action = 'organization.lens_default_set' ORDER BY occurred_at, id`);
    expect((audit.rows as { outcome: string }[]).map((row) => row.outcome)).toEqual(['DENIED', 'SUCCEEDED']);
  });

  it('records the starting selection made at pact creation, and refuses a lens the company type does not offer', async () => {
    expect((await call('POST', '/v1/pacts', 'lead', { ...PACT, lenses: [{ id: 'energy.abs', enabled: true }] })).status).toBe(422);
    // The organization default is on; the person starting the pact chooses off.
    const started = await call('POST', '/v1/pacts', 'lead', { ...PACT, lenses: [{ id: LENS.id, enabled: false }] });
    expect(started.status).toBe(201);
    dealId = started.body['id'] as string;
    const view = await call('GET', `/v1/deals/${dealId}/lenses`, 'lead');
    expect(view.body).toMatchObject({ companyType: 'SOFTWARE_SAAS', canOverride: true });
    expect(lensOf(view.body)).toMatchObject({ enabled: false, source: 'PACT_CREATION', choice: { reason: null } });
    const connection = await call('POST', `/v1/deals/${dealId}/connections`, 'lead', { provider: 'csv', displayName: 'Lensco export', mode: 'FIXTURE', config: { datasets: ['TroubledCo/customers.csv'] } });
    await call('POST', `/v1/deals/${dealId}/sync-runs`, 'lead', { connectionId: connection.body['id'] }, { 'idempotency-key': `sync-${newId()}` });
  });

  it('off is silent: the lens’s rule does not run and intake does not ask for its document', async () => {
    expect((await runRules()).rules.map((rule) => rule.id)).not.toContain(LENS_RULE.id);
    const findings = (await call('GET', `/v1/deals/${dealId}/findings?domain=FINANCIAL`, 'lead')).body['items'] as { title: string }[];
    expect(findings.filter((finding) => finding.title.startsWith('Lens check'))).toEqual([]);
    expect(await checklistIds()).not.toContain('OFFERING_PPM');
  });

  it('a pact override needs a reason, is stamped with who and why, and switches the lens’s rules and evidence demands on', async () => {
    expect((await call('PUT', `/v1/deals/${dealId}/lenses/${LENS.id}`, 'lead', { enabled: true })).status).toBe(400);
    expect((await call('PUT', `/v1/deals/${dealId}/lenses/energy.abs`, 'lead', { enabled: true, reason: 'Wrong pack' })).status).toBe(422);
    const overridden = await call('PUT', `/v1/deals/${dealId}/lenses/${LENS.id}`, 'lead', { enabled: true, reason: 'The exit is now the test structure (synthetic)' });
    expect(overridden.status).toBe(200);
    expect(lensOf(overridden.body)).toMatchObject({ enabled: true, source: 'PACT_OVERRIDE', choice: { reason: 'The exit is now the test structure (synthetic)', setByName: expect.any(String) } });
    expect((await runRules()).rules.map((rule) => rule.id)).toContain(LENS_RULE.id);
    const findings = (await call('GET', `/v1/deals/${dealId}/findings?domain=FINANCIAL`, 'lead')).body['items'] as { title: string }[];
    expect(findings.filter((finding) => finding.title.startsWith('Lens check'))).toHaveLength(1);
    expect(await checklistIds()).toContain('OFFERING_PPM');
  });

  it('stamps every valuation run with the selection it ran under; a different selection is a new run with its own stamp', async () => {
    const scenarios = `/v1/deals/${dealId}/valuation/scenarios`;
    const created = await call('POST', scenarios, 'lead', { name: 'Base', values: { assumptions: { method: 'ARR_MULTIPLE', arr: '10000000.00', multiple: '6.5' }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' } } });
    expect(created.status).toBe(201);
    const id = (created.body['scenario'] as { id: string }).id;
    const first = await call('POST', `${scenarios}/${id}/runs`, 'lead', { expectedVersion: 1 });
    expect(first.status).toBe(201);
    expect((first.body['latestRun'] as { lensSelection: unknown }).lensSelection).toEqual({ lenses: [{ id: LENS.id, version: 2, enabled: true, source: 'PACT_OVERRIDE' }] });
    await call('PUT', `/v1/deals/${dealId}/lenses/${LENS.id}`, 'lead', { enabled: false, reason: 'Back to an outright sale (synthetic)' });
    const second = await call('POST', `${scenarios}/${id}/runs`, 'lead', { expectedVersion: (first.body['scenario'] as { version: number }).version });
    expect((second.body['latestRun'] as { lensSelection: unknown }).lensSelection).toEqual({ lenses: [{ id: LENS.id, version: 2, enabled: false, source: 'PACT_OVERRIDE' }] });
    // The first run keeps its stamp.
    const stamps = await db.owner.query(`SELECT lens_selection FROM valuation_runs WHERE deal_id = $1 ORDER BY ran_at`, [dealId]);
    expect((stamps.rows as { lens_selection: { lenses: { enabled: boolean }[] } }[]).map((row) => row.lens_selection.lenses[0]?.enabled)).toEqual([true, false]);
  });

  it('keeps lens selections from the seller and other tenants', async () => {
    const contributor = await addSyntheticDealMember(db.owner, { ...a, dealId }, 'TARGET_CONTRIBUTOR');
    tokens['seller'] = await token(contributor.subject, a.auth0OrganizationId);
    expect((await call('GET', `/v1/deals/${dealId}/lenses`, 'seller')).status).toBe(403);
    expect((await call('PUT', `/v1/deals/${dealId}/lenses/${LENS.id}`, 'seller', { enabled: true, reason: 'Seller wants it' })).status).toBe(403);
    expect((await call('GET', `/v1/deals/${dealId}/lenses`, 'other')).status).toBe(404);
    const rows = await db.owner.query(`SELECT count(*)::int AS n FROM deal_lens_choices WHERE deal_id = $1`, [dealId]);
    expect((rows.rows[0] as { n: number }).n).toBe(3);
  });
});
