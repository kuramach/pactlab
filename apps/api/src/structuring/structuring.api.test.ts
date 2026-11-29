import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';
import { ReportsService } from '../reports/reports.service';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
type Body = Record<string, unknown>;
type Method = 'GET' | 'POST' | 'PUT';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n`).toString('base64');

async function pdfText(bytes: Buffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' '));
  return pages.join('\n');
}

type Step = { key: string; done: boolean; confirmed: boolean; canConfirm: boolean; lateForWindow: boolean; details: Record<string, string> | null; documents: { id: string }[]; entries: { kind: string; capacity: string }[] };
type View = {
  notice: string;
  me: { capacity: string };
  window: { window: string; cause: string; changes: { from: string | null; to: string; cause: string }[] };
  tracks: { key: string; opened: unknown; steps: Step[] }[];
  advisors: { id: string; capacity: string }[];
  candidates: { userId: string }[];
  burnReserve: { amount: string; capacity: string } | null;
  sellerOfRecord: { name: string; trusteeName: string } | null;
};

/** What no buyer-side surface may carry (T-122): the trust's name and its trustee are the only things the buyer sees. */
const SECRETS = ['ZQ-STRUCTURING-MARKER', 'IDGT', 'grantor', 'Form 709', 'structuring', 'burn', 'QSST', 'ESBT', '4321987', '4,321,987', 'Seed gift', 'attestation', 'appraisal', 'sale-to-trust'];
const clean = (text: string, where: string) => {
  for (const secret of SECRETS) expect(text.toLowerCase(), `${where}: ${secret}`).not.toContain(secret.toLowerCase());
};

/**
 * T-122 acceptance on a buyer-led pact: the seller opens the IDGT track, seats a CPA and an estate attorney,
 * works the checklist with evidence and attestations; the window flips OPEN → AT RISK at the letter of intent
 * and → CLOSED at the binding agreement, logged; completing the transfer makes the trust the seller of record
 * on the letter, the term sheet and the closing records; the note repayment is the seller's own closing item.
 * The buyer side, and another tenant, see none of the structuring: proven on views, documents and the report.
 */
describe('seller pre-sale structuring readiness (T-122)', { timeout: 180_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, method: Method, url: string, payload?: Body) {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, raw: response.rawPayload, text: response.body };
  }
  const deal = (path: string, dealId = a.dealId) => `/v1/deals/${dealId}${path}`;
  const view = async (who = 'seller') => {
    const response = await call(who, 'GET', deal('/structuring'));
    expect(response.status, response.text).toBe(200);
    return response.body as unknown as View;
  };
  const idgt = (v: View) => v.tracks.find((track) => track.key === 'IDGT_SALE')!;
  const step = (v: View, key: string) => idgt(v).steps.find((entry) => entry.key === key)!;
  const record = (who: string, stepKey: string, payload: Body) => call(who, 'POST', deal(`/structuring/tracks/IDGT_SALE/steps/${stepKey}/entries`), payload);

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Closer');
    b = await createSyntheticTenant(db.owner, 'Other');
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    const store = new InMemoryObjectStore();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      signing: { fixture: true, docusign: null },
      foresightAutoBaseline: false,
      documents: { objectStore: store, malwareScanner: new SignatureMalwareScanner() },
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    ids['lead'] = a.userId;
    tokens['other'] = await token(b.subject, b.auth0OrganizationId);
    for (const [name, role] of [['analyst', 'ANALYST'], ['seller', 'TARGET_CONTRIBUTOR'], ['cpa', 'TARGET_CONTRIBUTOR'], ['attorney', 'TARGET_CONTRIBUTOR']] as const) {
      const member = await addSyntheticDealMember(db.owner, a, role);
      tokens[name] = await token(member.subject, a.auth0OrganizationId);
      ids[name] = member.userId;
    }
    await db.owner.query(`UPDATE users SET display_name = 'Pat Rowan (synthetic)' WHERE id = $1`, [ids['seller']]);
    await db.owner.query(`INSERT INTO deal_parties (id, organization_id, deal_id, role, name, ownership, company_type, updated_at) VALUES (gen_random_uuid(), $1, $2, 'SELLER', 'Rowan Holdings (synthetic)', 'PRIVATE', 'SOFTWARE_SAAS', now()), (gen_random_uuid(), $1, $2, 'BUYER', 'Closer Capital (synthetic)', 'PRIVATE', NULL, now())`, [a.organizationId, a.dealId]);
    // Agreed terms to issue a letter from: the buyer proposes, the seller accepts.
    const scenario = await call('lead', 'POST', deal('/valuation/scenarios'), {
      name: 'Base',
      scenarioCase: 'BASE',
      values: { assumptions: { method: 'ARR_MULTIPLE', arr: '10000000.00', multiple: '6' }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' } },
    });
    expect(scenario.status, scenario.text).toBe(201);
    expect((await call('lead', 'POST', deal('/pricing/evaluations'), { persona: 'VALUE_INVESTOR' })).status).toBe(201);
    const drafted = (await call('lead', 'POST', deal('/pricing/terms'))).body as { batches: { id: string }[] };
    expect((await call('lead', 'POST', deal(`/pricing/terms/${drafted.batches[0]!.id}/propose`))).status).toBe(201);
    const proposed = (await call('seller', 'GET', deal('/terms/proposed'))).body['proposed'] as { terms: { ordinal: number }[] };
    expect((await call('seller', 'POST', deal('/terms/proposed/responses'), { responses: proposed.terms.map((term) => ({ ordinal: term.ordinal, decision: 'ACCEPT' })) })).status).toBe(201);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('is open to the seller from the start, with the notice, and to no one on the buyer side or elsewhere', async () => {
    const first = await view();
    expect(first.notice).toBe("Pactlab does not provide tax or legal advice. Structuring decisions belong to the seller's CPA and estate attorney.");
    expect(first.window).toMatchObject({ window: 'OPEN', changes: [{ from: null, to: 'OPEN' }] });
    expect(first.tracks.every((track) => track.opened === null)).toBe(true);
    for (const who of ['lead', 'analyst']) expect((await call(who, 'GET', deal('/structuring'))).status).toBe(404);
    expect((await call('other', 'GET', deal('/structuring'))).status).toBe(404);
    expect((await call('lead', 'POST', deal('/structuring/tracks/IDGT_SALE'))).status).toBe(404);
  });

  it('the seller picks the IDGT track and seats the CPA and the estate attorney; advisors seat no one', async () => {
    expect((await call('seller', 'POST', deal('/structuring/tracks/IDGT_SALE'))).status).toBe(201);
    expect((await call('seller', 'POST', deal('/structuring/tracks/IDGT_SALE'))).body['code']).toBe('TRACK_OPEN');
    expect((await call('seller', 'POST', deal('/structuring/advisors'), { userId: ids['cpa']!, capacity: 'CPA' })).status).toBe(201);
    expect((await call('seller', 'POST', deal('/structuring/advisors'), { userId: ids['attorney']!, capacity: 'ESTATE_ATTORNEY' })).status).toBe(201);
    // Not on the seller's side: the buyer's analyst cannot take a seat.
    expect((await call('seller', 'POST', deal('/structuring/advisors'), { userId: ids['analyst']!, capacity: 'CPA' })).body['code']).toBe('ADVISOR_NOT_SELLER_SIDE');
    expect((await call('cpa', 'POST', deal('/structuring/advisors'), { userId: ids['seller']!, capacity: 'CPA' })).status).toBe(403);
    const seated = await view('cpa');
    expect(seated.me.capacity).toBe('CPA');
    expect(seated.advisors.map((entry) => entry.capacity).sort()).toEqual(['CPA', 'ESTATE_ATTORNEY']);
  });

  it('works the checklist end to end with evidence and attestations, before any letter of intent', async () => {
    const attach = (stepKey: string, name: string) => call('seller', 'POST', deal(`/structuring/tracks/IDGT_SALE/steps/${stepKey}/documents`), { fileName: name, contentType: 'application/pdf', contentBase64: pdf(`${name} ZQ-STRUCTURING-MARKER`) });
    expect((await attach('TRUST_DRAFTED', 'trust-agreement.pdf')).status).toBe(201);
    expect((await record('attorney', 'TRUST_DRAFTED', { kind: 'DONE', note: 'Independent trustee, swap power, reimbursement clause at inception. ZQ-STRUCTURING-MARKER' })).status).toBe(201);
    // Only the step's own advisor seat confirms: the CPA does not attest the trust agreement; the seller never attests.
    expect((await record('cpa', 'TRUST_DRAFTED', { kind: 'CONFIRMED', note: '' })).status).toBe(403);
    expect((await record('seller', 'TRUST_DRAFTED', { kind: 'CONFIRMED', note: '' })).status).toBe(403);
    expect((await record('attorney', 'TRUST_DRAFTED', { kind: 'CONFIRMED', note: 'Reviewed.' })).status).toBe(201);
    expect((await record('attorney', 'TRUST_DRAFTED', { kind: 'CONFIRMED', note: '' })).body['code']).toBe('STEP_CONFIRMED');
    for (const [stepKey, who, file] of [['EIN_AND_ACCOUNTS', 'seller', 'ein-letter.pdf'], ['SEED_GIFT_709', 'cpa', 'form-709.pdf'], ['QUALIFIED_APPRAISAL', 'cpa', 'appraisal.pdf'], ['ENTITY_CONSENTS', 'attorney', 'consents.pdf']] as const) {
      expect((await attach(stepKey, file)).status).toBe(201);
      expect((await record(who, stepKey, { kind: 'DONE', note: 'ZQ-STRUCTURING-MARKER' })).status).toBe(201);
    }
    for (const stepKey of ['EIN_AND_ACCOUNTS', 'SEED_GIFT_709', 'QUALIFIED_APPRAISAL']) expect((await record('cpa', stepKey, { kind: 'CONFIRMED', note: '' })).status).toBe(201);
    // The note's terms are recorded as given: rate and AFR side by side, nothing computed.
    expect((await record('attorney', 'SALE_TO_TRUST_NOTE', { kind: 'DONE', note: '', details: { principal: '9000000.00', currency: 'USD', rate: '4.1', afr: '4.0' } })).body['code']).toBe('STEP_DETAILS_INVALID');
    const terms = { principal: '9000000.00', currency: 'USD', rate: '4.1', afr: '4.0', schedule: 'Interest annually; balloon in year 9', noteDate: '2026-09-01' };
    expect((await record('attorney', 'SALE_TO_TRUST_NOTE', { kind: 'DONE', note: '', details: terms })).status).toBe(201);
    expect((await record('attorney', 'SALE_TO_TRUST_NOTE', { kind: 'CONFIRMED', note: '' })).status).toBe(201);
    // Payments on the note, recorded as they are serviced; a payment only where the step keeps payments.
    expect((await record('seller', 'NOTE_PAYMENTS', { kind: 'PAYMENT', note: '', details: { amount: '369000.00', currency: 'USD', paidOn: '2026-10-01', reference: 'Wire 1' } })).status).toBe(201);
    expect((await record('seller', 'EIN_AND_ACCOUNTS', { kind: 'PAYMENT', note: '', details: { amount: '1.00', currency: 'USD', paidOn: '2026-10-01' } })).body['code']).toBe('STEP_NO_PAYMENTS');
    // The CPA's modelled tax-burn reserve: recorded only.
    expect((await call('cpa', 'PUT', deal('/structuring/burn-reserve'), { amount: '4321987.00', currency: 'USD', note: 'Modelled by the CPA. ZQ-STRUCTURING-MARKER' })).status).toBe(200);
    const worked = await view('seller');
    expect(step(worked, 'TRUST_DRAFTED')).toMatchObject({ done: true, confirmed: true, lateForWindow: false });
    expect(step(worked, 'TRUST_DRAFTED').documents).toHaveLength(1);
    expect(step(worked, 'SALE_TO_TRUST_NOTE').details).toMatchObject({ rate: '4.1', afr: '4.0' });
    expect(step(worked, 'ENTITY_CONSENTS')).toMatchObject({ done: true, confirmed: false });
    expect(worked.burnReserve).toMatchObject({ amount: '4321987.00', capacity: 'CPA' });
    // The evidence is the seller's own: downloadable by the seller's party, never by the buyer.
    const documentId = step(worked, 'TRUST_DRAFTED').documents[0]!.id;
    expect((await call('attorney', 'GET', deal(`/structuring/documents/${documentId}`))).status).toBe(200);
    expect((await call('lead', 'GET', deal(`/structuring/documents/${documentId}`))).status).toBe(404);
  });

  it('completing the transfer swaps the seller of record to the trust, shown to both sides', async () => {
    expect((await record('attorney', 'TRANSFER_COMPLETED', { kind: 'DONE', note: 'Assignment executed.', details: { trustName: 'Rowan 2026 Family Trust (synthetic)', trusteeName: 'Pat Rowan' } })).status).toBe(201);
    expect((await record('attorney', 'TRANSFER_COMPLETED', { kind: 'CONFIRMED', note: '' })).status).toBe(201);
    expect((await view()).sellerOfRecord).toMatchObject({ name: 'Rowan 2026 Family Trust (synthetic)', trusteeName: 'Pat Rowan' });
    const close = (await call('lead', 'GET', deal('/close'))).body as { sellerOfRecord: { name: string } | null; sellerOnly?: unknown };
    expect(close.sellerOfRecord?.name).toBe('Rowan 2026 Family Trust (synthetic)');
    expect(close.sellerOnly).toBeUndefined();
  });

  it('the letter of intent names the trust by its trustee, and issuing it flips the window to AT RISK, logged', async () => {
    expect((await call('lead', 'POST', deal('/loi'))).status).toBe(201);
    const id = ((await call('lead', 'GET', deal('/loi'))).body['current'] as { id: string; content: { parties: string } }).id;
    await call('lead', 'PUT', deal(`/loi/${id}/fields`), { exclusivityDays: 30, governingLaw: 'the State of Delaware', expenses: 'Each party bears its own costs.', diligenceDays: 21, targetSigningDate: '2027-01-15', responseDays: 7, conditions: ['A definitive agreement'] });
    await call('lead', 'PUT', deal('/signatories/BUYER'), { userId: ids['lead']! });
    // The trustee signs for the trust: the seller's signatory.
    await call('seller', 'PUT', deal('/signatories/SELLER'), { userId: ids['seller']! });
    expect((await call('lead', 'POST', deal(`/loi/${id}/send`), { method: 'IN_APP' })).status).toBe(200);
    const letter = (await call('lead', 'GET', deal('/loi'))).body['current'] as { content: { parties: string } };
    expect(letter.content.parties).toContain('Rowan 2026 Family Trust (synthetic), by Pat Rowan as trustee');
    const text = await pdfText((await call('lead', 'GET', deal(`/loi/${id}/pdf`))).raw);
    expect(text).toContain('as trustee of Rowan 2026 Family Trust');
    clean(text, 'letter of intent');
    const flipped = await view();
    expect(flipped.window).toMatchObject({ window: 'AT_RISK', cause: 'LOI_ISSUED' });
    expect(flipped.window.changes.map((change) => [change.from, change.to])).toEqual([[null, 'OPEN'], ['OPEN', 'AT_RISK']]);
    // A step practitioners finish before any letter, done after one, is flagged (never refused).
    expect((await record('attorney', 'ENTITY_CONSENTS', { kind: 'REOPENED', note: '' })).status).toBe(201);
    expect((await record('attorney', 'ENTITY_CONSENTS', { kind: 'DONE', note: 'QSST election filed. ZQ-STRUCTURING-MARKER' })).status).toBe(201);
    expect(step(await view(), 'ENTITY_CONSENTS').lateForWindow).toBe(true);
  });

  it('the term sheet and the closing records carry the trust; the note repayment is the seller’s own closing item', async () => {
    const close = (await call('lead', 'GET', deal('/close'))).body as { agreed: { batchId: string } };
    const sheet = await pdfText((await call('seller', 'GET', deal(`/terms/${close.agreed.batchId}/term-sheet.pdf`))).raw);
    expect(sheet).toContain('Seller: Rowan 2026 Family Trust (synthetic), by Pat Rowan as trustee');
    expect(sheet).toContain('For the seller: Pat Rowan (synthetic), as trustee of Rowan 2026 Family Trust (synthetic)');
    clean(sheet, 'term sheet');
    expect((await call('lead', 'POST', deal('/closing-items'), { kind: 'FUNDS', title: 'Purchase price at completion', amount: '60000000.00', currency: 'USD' })).status).toBeLessThan(300);
    expect((await record('seller', 'NOTE_REPAID_AT_CLOSE', { kind: 'DONE', note: '', details: { amount: '9000000.00', currency: 'USD', paidOn: '2027-02-01', reference: 'From proceeds' } })).status).toBe(201);
    const sellerClose = (await call('seller', 'GET', deal('/close'))).body as { sellerOfRecord: { name: string }; sellerOnly?: { noteRepayment: { principal: string; repaid: { amount: string } | null } }; items: { title: string }[]; missing: string[] };
    expect(sellerClose.sellerOnly?.noteRepayment).toMatchObject({ principal: '9000000.00', repaid: { amount: '9000000.00' } });
    // Distinct from the price and the terms: not in the joint checklist, and nothing waits on it.
    expect(sellerClose.items.map((item) => item.title)).toEqual(['Purchase price at completion']);
    const buyerClose = await call('lead', 'GET', deal('/close'));
    expect((buyerClose.body as { sellerOnly?: unknown }).sellerOnly).toBeUndefined();
    clean(buyerClose.text, 'buyer close view');
  });

  it('a binding agreement closes the window, with the change logged', async () => {
    const batchId = ((await call('lead', 'GET', deal('/close'))).body as { agreed: { batchId: string } }).agreed.batchId;
    expect((await call('lead', 'POST', deal(`/terms/${batchId}/signoff`))).status).toBeLessThan(300);
    expect((await call('seller', 'POST', deal(`/terms/${batchId}/signoff`))).status).toBeLessThan(300);
    const closed = await view();
    expect(closed.window).toMatchObject({ window: 'CLOSED', cause: 'BINDING_AGREEMENT' });
    expect(closed.window.changes.at(-1)).toMatchObject({ from: 'AT_RISK', to: 'CLOSED' });
    const trail = (await call('seller', 'GET', deal('/structuring/events?limit=100'))).body as { items: { action: string }[]; total: number };
    expect(trail.items.map((item) => item.action)).toEqual(expect.arrayContaining(['structuring.window_changed', 'structuring.step_confirmed', 'structuring.burn_reserve_recorded', 'structuring.document_read']));
    expect((await call('lead', 'GET', deal('/structuring/events'))).status).toBe(404);
  });

  it('buyer-side views, the audit trail and the generated report carry zero structuring content', async () => {
    // Structuring activity never enters the organization's audit log the buyer's owners read.
    const audit = await db.owner.query(`SELECT action FROM audit_events WHERE deal_id = $1 AND actor_user_id = ANY($2::uuid[])`, [a.dealId, [ids['seller'], ids['cpa'], ids['attorney']]]);
    expect((audit.rows as { action: string }[]).filter((row) => row.action.startsWith('structuring'))).toEqual([]);
    for (const path of ['', '/loi', '/close', '/terms/proposed', '/findings', '/team/summary']) {
      const response = await call('lead', 'GET', deal(path));
      if (response.status === 200) clean(response.text, `buyer ${path || 'pact'}`);
    }
    const auditPage = await call('lead', 'GET', `/v1/audit-events?dealId=${a.dealId}&limit=100`);
    expect(auditPage.status).toBe(200);
    clean(auditPage.text, 'audit trail');
    const started = await call('lead', 'POST', '/v1/reports', { scope: 'PACT', dealId: a.dealId });
    expect(started.status, started.text).toBe(202);
    await app.get(ReportsService, { strict: false }).whenIdle();
    const report = await call('lead', 'GET', `/v1/reports/${(started.body as { id: string }).id}/pdf`);
    expect(report.status).toBe(200);
    clean(await pdfText(report.raw), 'pact report');
    const executive = await call('lead', 'POST', '/v1/reports', { scope: 'EXECUTIVE' });
    expect(executive.status).toBe(202);
    await app.get(ReportsService, { strict: false }).whenIdle();
    clean(await pdfText((await call('lead', 'GET', `/v1/reports/${(executive.body as { id: string }).id}/pdf`)).raw), 'executive report');
  });
});
