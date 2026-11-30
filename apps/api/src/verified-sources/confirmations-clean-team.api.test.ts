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
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
type Body = Record<string, unknown>;
type Customer = { key: string; label: string; name: string | null; cleanTeamOnly: boolean };
type Member = { id: string; userId: string; status: string; canApprove: boolean };
type Confirmation = { id: string; status: string; counterpartyEmail: string | null; contactSource: string | null; answer: { value: string; amount: string | null; evidenceItemId: string | null; trustLevel: number | null } | null; events: { event: string; byCounterparty: boolean }[] };

class CapturingEmailSender implements EmailSender {
  readonly name = 'capturing';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail): Promise<void> {
    this.sent.push(message);
  }
}

/**
 * T-200h acceptance. The clean team: the seller's party and the buyer's deal lead each name and approve; a
 * member reads CLEAN_TEAM releases only once both approved and until either ends it, and every such read is
 * audited; everyone else on the buyer side never sees them. Independent confirmations: the buyer proposes and
 * sources the address, the seller consents, Pactlab emails a single-use form in the pact's language, and the
 * answer lands as buyer-only level-4 evidence with its own trail; the seller sees the steps, never the address
 * or the answer.
 */
describe('the clean team and independent confirmations (T-200h)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let key: CryptoKey;
  const mail = new CapturingEmailSender();
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let sourceId = '';
  let customerKey = '';

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string | null, method: 'GET' | 'POST', url: string, payload?: Body) {
    const response = await app.inject({ method, url, headers: who ? { authorization: `Bearer ${tokens[who]!}` } : {}, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const deal = (path: string, dealId = a.dealId) => `/v1/deals/${dealId}${path}`;
  const customers = async (who: string) => {
    const response = await call(who, 'GET', deal(`/verified-sources/${sourceId}/disclosure`));
    expect(response.status, response.text).toBe(200);
    return response.body['customers'] as Customer[];
  };
  const team = async (who: string) => (await call(who, 'GET', deal('/clean-team'))).body as { members: Member[]; member: boolean; canName: boolean };
  const confirmations = async (who: string) => {
    const response = await call(who, 'GET', deal('/third-party-confirmations'));
    expect(response.status, response.text).toBe(200);
    return response.body['items'] as Confirmation[];
  };
  const linkToken = (message: OutboundEmail | undefined) => /\/confirm\/([A-Za-z0-9_-]{43})/.exec(message?.text ?? '')?.[1] ?? '';

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Strategic');
    b = await createSyntheticTenant(db.owner, 'Other');
    await db.owner.query(`UPDATE deals SET target_name = 'Northwind Analytics, Inc. (synthetic)', working_language = 'de' WHERE id = $1`, [a.dealId]);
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
      emailLogin: { tokenSecret: 'test-token-secret-test-token-secret-test', emailSender: mail },
      signup: { requiresApproval: true, operatorEmail: null, loginUrl: 'http://localhost:3000/login' },
      verifiedSources: { keySecret: 'test-disclosure-key-test-disclosure-key', now: () => new Date('2026-11-29T12:00:00Z') },
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    ids['lead'] = a.userId;
    tokens['other'] = await token(b.subject, b.auth0OrganizationId);
    for (const [name, role] of [
      ['analyst', 'ANALYST'],
      ['viewer', 'VIEWER'],
      ['seller', 'TARGET_CONTRIBUTOR'],
    ] as const) {
      const member = await addSyntheticDealMember(db.owner, a, role);
      tokens[name] = await token(member.subject, a.auth0OrganizationId);
      ids[name] = member.userId;
    }
    // The seller connects its books; the NDA and a countersigned letter put the buyer at the LOI stage.
    const connected = await call('seller', 'POST', deal('/verified-sources/quickbooks'), { company: 'northwind-clean' });
    expect(connected.status, connected.text).toBe(201);
    sourceId = connected.body['id'] as string;
    expect((await call('seller', 'POST', deal('/verified-sources/nda'), { signedOn: '2026-11-01' })).status).toBe(201);
    await db.owner.query(`SET session_replication_role = replica`);
    try {
      await db.owner.query(
        `INSERT INTO loi_versions (id, organization_id, deal_id, batch_id, version, status, fields, created_by, sent_at, countersigned_at, exclusivity_ends_at)
         VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 1, 'COUNTERSIGNED', '{}'::jsonb, $3, '2026-11-18T00:00:00Z', '2026-11-20T00:00:00Z', '2027-01-20T00:00:00Z')`,
        [a.organizationId, a.dealId, a.userId],
      );
    } finally {
      await db.owner.query(`SET session_replication_role = DEFAULT`);
    }
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('keeps a clean-team release from the buyer side until both sides approve a member', async () => {
    customerKey = (await customers('seller'))[0]!.key;
    expect((await call('seller', 'POST', deal(`/verified-sources/${sourceId}/releases`), { scope: 'RECORDS', audience: 'CLEAN_TEAM', customerKeys: [customerKey] })).status).toBe(201);
    for (const who of ['lead', 'analyst']) expect((await customers(who)).every((c) => c.name === null)).toBe(true);
    // Only the seller's party and the deal lead name members, and only buyer-side people.
    expect((await call('analyst', 'POST', deal('/clean-team'), { userId: ids['analyst'] })).status).toBe(403);
    expect((await call('other', 'POST', deal('/clean-team'), { userId: ids['analyst'] })).status).toBe(404);
    expect((await call('lead', 'POST', deal('/clean-team'), { userId: ids['seller'] })).body['code']).toBe('NOT_BUYER_SIDE');
    const named = await call('seller', 'POST', deal('/clean-team'), { userId: ids['analyst'] });
    expect(named.status, named.text).toBe(201);
    const pending = (named.body['members'] as Member[])[0]!;
    expect(pending).toMatchObject({ userId: ids['analyst'], status: 'AWAITING_BUYER', canApprove: false });
    expect((await call('seller', 'POST', deal(`/clean-team/${pending.id}/approve`))).body['code']).toBe('NOTHING_TO_APPROVE');
    expect((await customers('analyst')).every((c) => c.name === null)).toBe(true);
    expect((await call('analyst', 'POST', deal(`/clean-team/${pending.id}/approve`))).status).toBe(403);
    expect((await team('lead')).members[0]?.canApprove).toBe(true);
  });

  it('shows the active member the release, audited; the rest of the buyer side never', async () => {
    const memberId = (await team('lead')).members[0]!.id;
    const approved = await call('lead', 'POST', deal(`/clean-team/${memberId}/approve`));
    expect(approved.status, approved.text).toBe(201);
    expect((approved.body['members'] as Member[])[0]?.status).toBe('ACTIVE');
    expect((await team('analyst')).member).toBe(true);
    const seen = await customers('analyst');
    expect(seen.filter((c) => c.name !== null)).toEqual([expect.objectContaining({ key: customerKey, cleanTeamOnly: true })]);
    expect(seen.find((c) => c.key === customerKey)?.name).toMatch(/\(synthetic\)/);
    for (const who of ['lead', 'viewer']) expect((await customers(who)).every((c) => c.name === null)).toBe(true);
    const audit = await db.owner.query<{ actor: string }>(`SELECT actor_user_id AS actor FROM audit_events WHERE deal_id = $1 AND action = 'clean_team.read'`, [a.dealId]);
    expect(audit.rows.map((r) => r.actor)).toEqual([ids['analyst']]);
    // The seller's release log names the audience; nobody else reads a clean-team release at all.
    const log = (await call('seller', 'GET', deal(`/verified-sources/${sourceId}/disclosure`))).body['releases'] as { audience: string }[];
    expect(log.map((r) => r.audience)).toContain('CLEAN_TEAM');
    // Either side ends it; the name closes again.
    expect((await call('seller', 'POST', deal(`/clean-team/${memberId}/end`))).status).toBe(201);
    expect((await customers('analyst')).every((c) => c.name === null)).toBe(true);
    expect((await call('seller', 'POST', deal(`/clean-team/${memberId}/end`))).body['code']).toBe('ALREADY_ENDED');
  });

  it('runs a confirmation: buyer proposes, seller consents, the counterparty answers once, as level-4 evidence', async () => {
    const request = { kind: 'BANK_BALANCE', asOf: '2026-09-30', counterpartyName: 'First Synthetic Bank', counterpartyEmail: 'Confirmations@bank.example', contactSource: "The bank's published audit confirmations address", currency: 'USD', statedAmount: '1250000.00' };
    expect((await call('seller', 'POST', deal('/third-party-confirmations'), request)).status).toBe(403);
    expect((await call('viewer', 'POST', deal('/third-party-confirmations'), request)).status).toBe(403);
    const proposed = await call('lead', 'POST', deal('/third-party-confirmations'), request);
    expect(proposed.status, proposed.text).toBe(201);
    const id = proposed.body['id'] as string;
    expect((await call('lead', 'POST', deal(`/third-party-confirmations/${id}/send`))).body['code']).toBe('CONSENT_REQUIRED');
    expect((await call('lead', 'POST', deal(`/third-party-confirmations/${id}/consent`), { decision: 'CONSENT' })).status).toBe(403);
    // The seller sees what is asked, never the address the buyer sourced.
    const sellerView = (await confirmations('seller')).find((c) => c.id === id)!;
    expect(sellerView).toMatchObject({ status: 'PROPOSED', counterpartyEmail: null, contactSource: null });
    expect((await call('seller', 'POST', deal(`/third-party-confirmations/${id}/consent`), { decision: 'CONSENT' })).status).toBe(201);
    const sent = await call('lead', 'POST', deal(`/third-party-confirmations/${id}/send`));
    expect(sent.status, sent.text).toBe(201);
    expect(sent.body['status']).toBe('SENT');
    const message = mail.sent.at(-1);
    expect(message?.to).toBe('confirmations@bank.example');
    expect(message?.locale).toBe('de');
    expect(message?.subject).toContain('Bestätigungsanfrage');
    const link = linkToken(message);
    expect(link).toHaveLength(43);
    // The form, signed out, in the pact's language; the token is the only key.
    expect((await call(null, 'GET', '/v1/public/third-party-confirmations/' + 'x'.repeat(43))).status).toBe(404);
    const form = await call(null, 'GET', `/v1/public/third-party-confirmations/${link}`);
    expect(form.status, form.text).toBe(200);
    expect(form.body).toMatchObject({ status: 'OPEN', language: 'de' });
    expect((form.body['copy'] as { question: string }).question).toContain('Laut den Unterlagen');
    expect(form.text).not.toContain('bank.example');
    const answered = await call(null, 'POST', `/v1/public/third-party-confirmations/${link}`, { answer: 'DISAGREED', amount: '1180000.00', note: 'Two accounts; one closed in August.' });
    expect(answered.status, answered.text).toBe(200);
    expect((await call(null, 'POST', `/v1/public/third-party-confirmations/${link}`, { answer: 'AGREED' })).status).toBe(410);
    // The buyer reads the answer as level-4 evidence; the seller sees only that it was answered.
    const buyerView = (await confirmations('lead')).find((c) => c.id === id)!;
    expect(buyerView.answer).toMatchObject({ value: 'DISAGREED', amount: '1180000', trustLevel: 4 });
    expect(buyerView.events.map((e) => e.event)).toEqual(['REQUESTED', 'CONSENTED', 'SENT', 'OPENED', 'ANSWERED', 'EVIDENCE_RECORDED']);
    expect(buyerView.events.filter((e) => e.byCounterparty).map((e) => e.event)).toEqual(['OPENED', 'ANSWERED']);
    const evidence = await db.owner.query<{ trust_level: number; visibility: string; pulled: boolean }>(
      `SELECT e.trust_level, e.visibility, p.response_sha256 IS NOT NULL AS pulled FROM evidence_items e JOIN provider_pulls p ON p.id = e.provider_pull_id WHERE e.id = $1`,
      [buyerView.answer?.evidenceItemId],
    );
    expect(evidence.rows[0]).toMatchObject({ trust_level: 4, visibility: 'BUYER_ONLY', pulled: true });
    expect((await call('lead', 'GET', deal(`/evidence/${buyerView.answer?.evidenceItemId}`))).status).toBe(200);
    expect((await call('seller', 'GET', deal(`/evidence/${buyerView.answer?.evidenceItemId}`))).status).toBe(404);
    const sellerAfter = (await confirmations('seller')).find((c) => c.id === id)!;
    expect(sellerAfter).toMatchObject({ status: 'ANSWERED', answer: null });
    expect(JSON.stringify(sellerAfter)).not.toContain('1180000');
    expect((await call('other', 'GET', deal('/third-party-confirmations'))).status).toBe(404);
    const audit = await db.owner.query<{ action: string }>(`SELECT DISTINCT action FROM audit_events WHERE deal_id = $1 AND action LIKE 'third_party_confirmation.%'`, [a.dealId]);
    expect(audit.rows.map((r) => r.action)).toEqual(expect.arrayContaining(['third_party_confirmation.requested', 'third_party_confirmation.consented', 'third_party_confirmation.sent', 'third_party_confirmation.evidence_recorded']));
    ids['disagreed'] = id;
    ids['disagreedEvidence'] = buyerView.answer!.evidenceItemId!;
  });

  /** Proposes, consents, sends and answers one request; returns its id and evidence. */
  async function answeredRequest(request: Body, answer: Body) {
    const id = (await call('lead', 'POST', deal('/third-party-confirmations'), request)).body['id'] as string;
    expect((await call('seller', 'POST', deal(`/third-party-confirmations/${id}/consent`), { decision: 'CONSENT' })).status).toBe(201);
    expect((await call('lead', 'POST', deal(`/third-party-confirmations/${id}/send`))).status).toBe(201);
    expect((await call(null, 'POST', `/v1/public/third-party-confirmations/${linkToken(mail.sent.at(-1))}`, answer)).status).toBe(200);
    const view = (await confirmations('lead')).find((c) => c.id === id)!;
    return { id, evidenceItemId: view.answer!.evidenceItemId! };
  }
  const draftOf = async (confirmationId: string) =>
    (await db.owner.query<{ id: string; status: string; direction: number | null; evidence: string | null }>(
      `SELECT f.id, f.status, f.direction, l.evidence_item_id AS evidence FROM findings f LEFT JOIN finding_evidence_links l ON l.finding_id = f.id WHERE f.deal_id = $1 AND f.fingerprint = $2`,
      [a.dealId, `confirmation:${confirmationId}`],
    )).rows;

  it('drafts a cited finding when the counterparty disagrees beyond the tolerance, or declines; never when it agrees (T-200m)', async () => {
    const [disagreed] = await draftOf(ids['disagreed']!);
    expect(disagreed).toMatchObject({ status: 'DRAFT', direction: -1, evidence: ids['disagreedEvidence'] });
    const finding = await call('lead', 'GET', deal(`/findings/${disagreed!.id}`));
    expect(finding.status, finding.text).toBe(200);
    expect(JSON.stringify(finding.body)).toContain('First Synthetic Bank did not confirm the stated balance');
    // The seller never sees the buyer's draft.
    expect([403, 404]).toContain((await call('seller', 'GET', deal(`/findings/${disagreed!.id}`))).status);
    const base = { kind: 'CUSTOMER_REVENUE', periodStart: '2026-01-01', periodEnd: '2026-06-30', counterpartyEmail: 'ap@customer.example', contactSource: "Customer's accounts payable team, by phone", currency: 'USD', statedAmount: '84000' };
    const declined = await answeredRequest({ ...base, counterpartyName: 'Customer 02 (synthetic)' }, { answer: 'DECLINED' });
    expect((await draftOf(declined.id))[0]).toMatchObject({ status: 'DRAFT', direction: 0 });
    const close = await answeredRequest({ ...base, counterpartyName: 'Customer 03 (synthetic)' }, { answer: 'DISAGREED', amount: '84200' });
    expect(await draftOf(close.id)).toEqual([]);
    const agreed = await answeredRequest({ ...base, counterpartyName: 'Customer 04 (synthetic)' }, { answer: 'AGREED' });
    expect(await draftOf(agreed.id)).toEqual([]);
    ids['agreedEvidence'] = agreed.evidenceItemId;
    // Reading the list again drafts nothing twice.
    await confirmations('lead');
    expect(await draftOf(declined.id)).toHaveLength(1);
  });

  it("confirms the matching claim in the buyer's confirmation pass; a disagreement makes it inconsistent (T-200m)", async () => {
    const claimFor = async (statement: string, evidenceItemId: string) => {
      const created = await call('lead', 'POST', deal('/claims'), { statement, source: 'Management presentation (synthetic)' });
      expect(created.status, created.text).toBe(201);
      const id = (created.body['items'] as { id: string; statement: string }[]).find((claim) => claim.statement === statement)!.id;
      const updated = await app.inject({
        method: 'PUT',
        url: deal(`/claims/${id}`),
        headers: { authorization: `Bearer ${tokens['lead']!}` },
        payload: { expectedVersion: 1, status: 'UNVERIFIED', rationale: 'Sent for independent confirmation (synthetic)', evidenceItemIds: [evidenceItemId] },
      });
      expect(updated.statusCode, updated.body).toBe(200);
      return id;
    };
    const agreedClaim = await claimFor('Customer 04 billed 84,000 in H1 2026 (synthetic)', ids['agreedEvidence']!);
    const disagreedClaim = await claimFor('Cash at the bank was 1,250,000 at 30 September 2026 (synthetic)', ids['disagreedEvidence']!);
    const ran = await call('lead', 'POST', deal('/confirmation/run'));
    expect(ran.status, ran.text).toBe(200);
    const figures = ran.body['figures'] as { key: string; status: string; reason: string; findingId: string | null }[];
    expect(figures.find((f) => f.key === `claim:${agreedClaim}`)).toMatchObject({ status: 'CONFIRMED', reason: 'Confirmed directly to the buyer by Customer 04 (synthetic).' });
    const [draft] = await draftOf(ids['disagreed']!);
    expect(figures.find((f) => f.key === `claim:${disagreedClaim}`)).toMatchObject({ status: 'INCONSISTENT', findingId: draft!.id });
  });

  it('closes a request past its 14 days, and a refused one is never sent', async () => {
    const request = { kind: 'CUSTOMER_REVENUE', periodStart: '2026-01-01', periodEnd: '2026-06-30', counterpartyName: 'Customer 01 (synthetic)', counterpartyEmail: 'ap@customer.example', contactSource: "Customer's accounts payable team, by phone", currency: 'USD', statedAmount: '84000' };
    const refusedId = (await call('lead', 'POST', deal('/third-party-confirmations'), request)).body['id'] as string;
    expect((await call('seller', 'POST', deal(`/third-party-confirmations/${refusedId}/consent`), { decision: 'REFUSE' })).status).toBe(201);
    expect((await call('lead', 'POST', deal(`/third-party-confirmations/${refusedId}/send`))).body['code']).toBe('NOT_SENDABLE');
    const id = (await call('lead', 'POST', deal('/third-party-confirmations'), request)).body['id'] as string;
    await call('seller', 'POST', deal(`/third-party-confirmations/${id}/consent`), { decision: 'CONSENT' });
    expect((await call('lead', 'POST', deal(`/third-party-confirmations/${id}/send`))).status).toBe(201);
    const link = linkToken(mail.sent.at(-1));
    await db.owner.query(`SET session_replication_role = replica`);
    try {
      await db.owner.query(`UPDATE third_party_confirmations SET expires_at = '2026-11-20T00:00:00Z' WHERE id = $1`, [id]);
    } finally {
      await db.owner.query(`SET session_replication_role = DEFAULT`);
    }
    expect((await call(null, 'GET', `/v1/public/third-party-confirmations/${link}`)).body['status']).toBe('EXPIRED');
    expect((await call(null, 'POST', `/v1/public/third-party-confirmations/${link}`, { answer: 'AGREED' })).status).toBe(410);
    const view = (await confirmations('lead')).find((c) => c.id === id)!;
    expect(view.status).toBe('EXPIRED');
    expect(view.events.at(-1)?.event).toBe('EXPIRED');
  });
});
