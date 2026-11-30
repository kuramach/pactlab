import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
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

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
type Body = Record<string, unknown>;
type Source = { id: string; provider: string; trustLevel: number; accountRef: string; provenance: { endpoint: string; sha256: string; requestId: string | null; bodyRetained: boolean }[] };
type Result = { check: string; key: string; version: string; outcome: string; direction: number; title: string; detail: string };

/**
 * T-200g acceptance: CRM sources on the T-200 seams. A seller connects a synthetic HubSpot portal or
 * Salesforce org; Pactlab pulls it server-side, level 4 with provenance, restricted from the buyer, and keeps
 * HubSpot's deal history without who made each change. The buyer's checks compare new customers' closed-won
 * by quarter against their first invoices in the pact's ledger (+1 quarter): the cooked portal raises one
 * cited −1 draft; the clean org matches, and both sources show it. The deal-edit checks (T-200l) read the same
 * pull: the cooked portal's history shows close dates moved back, amounts raised after the win and deals
 * entered in bulk, each a question for the seller (direction 0); Salesforce's history is not read, so only
 * its bulk-entry check runs.
 */
describe('verified source extraction: CRM closed-won against invoices (T-200g)', { timeout: 300_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let cooked: SyntheticTenant;
  let clean: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, url: string, payload?: Body) {
    const response = await app.inject({ method: payload ? 'POST' : 'GET', url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const deal = (dealId: string, path: string) => `/v1/deals/${dealId}${path}`;

  beforeAll(async () => {
    db = await startTestDatabase();
    cooked = await createSyntheticTenant(db.owner, 'Wren');
    clean = await createSyntheticTenant(db.owner, 'Finch');
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      signing: { fixture: true, docusign: null },
      foresightAutoBaseline: false,
      documents: { objectStore: new InMemoryObjectStore(), malwareScanner: new SignatureMalwareScanner() },
      verifiedSources: { keySecret: 'test-disclosure-key-test-disclosure-key', now: () => new Date('2026-11-29T12:00:00Z') },
    });
    tokens['lead'] = await token(cooked.subject, cooked.auth0OrganizationId);
    tokens['cleanLead'] = await token(clean.subject, clean.auth0OrganizationId);
    const seller = await addSyntheticDealMember(db.owner, cooked, 'TARGET_CONTRIBUTOR');
    tokens['seller'] = await token(seller.subject, cooked.auth0OrganizationId);
    const cleanSeller = await addSyntheticDealMember(db.owner, clean, 'TARGET_CONTRIBUTOR');
    tokens['cleanSeller'] = await token(cleanSeller.subject, clean.auth0OrganizationId);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  let hubspotId = '';
  let ledgerId = '';

  it('only the seller connects a CRM; the pull is server-side, level 4, restricted, with provenance per response', async () => {
    expect((await call('lead', deal(cooked.dealId, '/verified-sources/hubspot'), { portal: 'wren-cooked' })).status).toBe(403);
    expect((await call('seller', deal(cooked.dealId, '/verified-sources/hubspot'), { portal: 'acme-real' })).body['code']).toBe('UNKNOWN_FIXTURE');
    expect((await call('seller', deal(cooked.dealId, '/verified-sources/salesforce'), { org: 'acme-real' })).body['code']).toBe('UNKNOWN_FIXTURE');
    const connected = await call('seller', deal(cooked.dealId, '/verified-sources/hubspot'), { portal: 'wren-cooked' });
    expect(connected.status, connected.text).toBe(201);
    const source = connected.body as unknown as Source;
    hubspotId = source.id;
    expect(source).toMatchObject({ provider: 'hubspot', trustLevel: 4, accountRef: '9100002' });
    expect(source.provenance.every((p) => /^[0-9a-f]{64}$/.test(p.sha256) && p.bodyRetained && p.requestId === null)).toBe(true);
    const evidence = await db.owner.query<{ type: string; n: number; lo: number; restricted: boolean }>(
      `SELECT evidence_type AS type, count(*)::int AS n, min(trust_level) AS lo, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1 GROUP BY evidence_type`,
      [hubspotId],
    );
    const byType = new Map(evidence.rows.map((row) => [row.type, row]));
    expect(byType.get('crm.account')?.n).toBe(1);
    expect(Number(byType.get('crm.deal')?.n)).toBeGreaterThan(50);
    expect(Number(byType.get('crm.deal_history')?.n)).toBeGreaterThan(50);
    expect(evidence.rows.every((row) => row.lo === 4 && row.restricted)).toBe(true);
    // History keeps what each value was, when and how it was set, never who.
    const history = await db.owner.query<{ canonical: Record<string, string> }>(`SELECT canonical FROM evidence_items WHERE connection_id = $1 AND evidence_type = 'crm.deal_history' LIMIT 1`, [hubspotId]);
    expect(Object.keys(history.rows[0]?.canonical ?? {}).sort()).toEqual(['changed_at', 'kind', 'property', 'record_id', 'source_type', 'value']);
  });

  it('the buyer sees closed-won aggregates at the teaser, never a customer name', async () => {
    const view = await call('lead', deal(cooked.dealId, `/verified-sources/${hubspotId}/disclosure`));
    expect(view.status, view.text).toBe(200);
    expect(view.body).toMatchObject({ stage: 'TEASER', viewer: 'BUYER', measure: 'CLOSED_WON', customers: [] });
    expect((view.body['revenueByYear'] as unknown[]).length).toBeGreaterThan(0);
    expect(view.text).not.toContain('(synthetic)');
  });

  it('with no ledger connected, the comparison says so; the deal-edit checks still read HubSpot\'s history', async () => {
    const run = await call('lead', deal(cooked.dealId, `/verified-sources/${hubspotId}/forensics`), {});
    expect(run.status, run.text).toBe(201);
    const results = run.body['results'] as Result[];
    expect(results.map((r) => [r.check, r.key, r.outcome])).toEqual([
      ['TRIANGULATION', 'triangulation:HubSpot:closed-won:no-ledger', 'NOT_AVAILABLE'],
      ['EDIT_ACTIVITY', 'deal-edits:backdated-close', 'FLAG'],
      ['EDIT_ACTIVITY', 'deal-edits:amount-raised', 'FLAG'],
      ['EDIT_ACTIVITY', 'deal-edits:bulk-entry', 'FLAG'],
    ]);
    expect(results.slice(1).every((r) => r.version === 'deal-edits-1' && r.direction === 0)).toBe(true);
    expect(JSON.stringify(results)).not.toContain('(synthetic)');
    // Three questions for the seller, each citing the history it read.
    expect(run.body['drafted']).toBe(3);
    const drafts = await db.owner.query<{ description: string; direction: number }>(`SELECT description, direction FROM findings WHERE deal_id = $1 AND fingerprint LIKE 'forensics:%'`, [cooked.dealId]);
    expect(drafts.rows).toHaveLength(3);
    expect(drafts.rows.every((r) => r.direction === 0 && r.description.includes('Read from HubSpot server to server') && r.description.includes('(deal-edits-1)'))).toBe(true);
  });

  it('the cooked portal against the ledger raises one cited −1 draft, linked to deals and invoices', async () => {
    const ledger = await call('seller', deal(cooked.dealId, '/verified-sources/quickbooks'), { company: 'northwind-clean' });
    expect(ledger.status, ledger.text).toBe(201);
    ledgerId = (ledger.body as unknown as Source).id;
    expect((await call('seller', deal(cooked.dealId, `/verified-sources/${hubspotId}/forensics`), {})).status).toBe(403);
    const run = await call('lead', deal(cooked.dealId, `/verified-sources/${hubspotId}/forensics`), {});
    expect(run.status, run.text).toBe(201);
    const [result] = run.body['results'] as Result[];
    expect(result).toMatchObject({ check: 'TRIANGULATION', outcome: 'FLAG', title: "Closed-won in HubSpot doesn't match first invoices in QuickBooks Online" });
    expect(result?.detail).toContain("New customers' closed-won by the quarter first won");
    expect(JSON.stringify(run.body)).not.toContain('(synthetic)');
    expect(run.body['drafted']).toBe(1);
    const findings = await db.owner.query<{ id: string; description: string; status: string; direction: number }>(`SELECT id, description, status, direction FROM findings WHERE deal_id = $1 AND fingerprint LIKE 'forensics:%' AND direction = -1`, [cooked.dealId]);
    expect(findings.rows).toHaveLength(1);
    expect(findings.rows[0]).toMatchObject({ status: 'DRAFT', direction: -1 });
    expect(findings.rows[0]?.description).toContain('Read from HubSpot and QuickBooks Online server to server');
    // Records the drafts rest on (a re-run of the edit checks also links each result to the one it supersedes).
    const linked = await db.owner.query<{ connection_id: string }>(
      `SELECT DISTINCT target.connection_id FROM evidence_edges e JOIN evidence_items target ON target.id = e.to_evidence_id JOIN evidence_items source ON source.id = e.from_evidence_id WHERE source.evidence_type = 'forensics.result' AND target.evidence_type <> 'forensics.result' AND source.deal_id = $1`,
      [cooked.dealId],
    );
    expect(linked.rows.map((r) => r.connection_id).sort()).toEqual([hubspotId, ledgerId].sort());
    const stored = await db.owner.query<{ connection_id: string }>(`SELECT connection_id FROM forensic_results WHERE deal_id = $1 AND check_name = 'TRIANGULATION' AND outcome = 'FLAG'`, [cooked.dealId]);
    expect(stored.rows.map((r) => r.connection_id).sort()).toEqual([hubspotId, ledgerId].sort());
    // A re-run drafts nothing new.
    const again = await call('lead', deal(cooked.dealId, `/verified-sources/${hubspotId}/forensics`), {});
    expect(again.body).toMatchObject({ drafted: 0, existing: 4 });
  });

  it('the cooked Salesforce org is flagged the same way', async () => {
    const crm = await call('seller', deal(cooked.dealId, '/verified-sources/salesforce'), { org: 'finch-cooked' });
    expect(crm.status, crm.text).toBe(201);
    const run = await call('lead', deal(cooked.dealId, `/verified-sources/${(crm.body as unknown as Source).id}/forensics`), {});
    expect(run.status, run.text).toBe(201);
    expect((run.body['results'] as Result[]).map((r) => [r.outcome, r.title])).toEqual([
      ['FLAG', "Closed-won in Salesforce doesn't match first invoices in QuickBooks Online"],
      ['NOT_AVAILABLE', 'Close-date history not available in Salesforce'],
      ['NOT_AVAILABLE', 'Amount history not available in Salesforce'],
      ['FLAG', 'Won deals in Salesforce were entered in bulk long after they closed'],
    ]);
  });

  it('the clean Salesforce org matches, and the ledger shows it was checked against the CRM', async () => {
    const ledger = await call('cleanSeller', deal(clean.dealId, '/verified-sources/quickbooks'), { company: 'northwind-clean' });
    expect(ledger.status, ledger.text).toBe(201);
    const crm = await call('cleanSeller', deal(clean.dealId, '/verified-sources/salesforce'), { org: 'finch-clean' });
    expect(crm.status, crm.text).toBe(201);
    expect(crm.body).toMatchObject({ provider: 'salesforce', accountRef: '00DFx0000000001AAA' });
    const run = await call('cleanLead', deal(clean.dealId, `/verified-sources/${(crm.body as unknown as Source).id}/forensics`), {});
    expect(run.status, run.text).toBe(201);
    const [result] = run.body['results'] as Result[];
    expect(result).toMatchObject({ outcome: 'PASS' });
    expect(result?.title).toMatch(/^Closed-won in Salesforce verified against first invoices in QuickBooks Online: matches within 0\.0%$/);
    expect(run.body['drafted']).toBe(0);
    const view = await call('cleanLead', deal(clean.dealId, `/verified-sources/${(ledger.body as unknown as Source).id}/disclosure`));
    expect((view.body['trust'] as { triangulated: string[] }).triangulated).toEqual([result?.title]);
  });
});
