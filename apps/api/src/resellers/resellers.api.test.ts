import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FixtureBillingProvider, FixturePayoutProvider } from '@pactlab/connectors';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';
import { loadBanks } from './certification/banks';

const SECRET = 'reseller-test-secret-'.padEnd(48, 'x');
type Body = Record<string, unknown>;
const DAY = 86_400_000;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

/** T-093 acceptance, Stripe test mode throughout (the fixture Stripe and Stripe Connect). */
describe('reseller program', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let now = new Date();
  const mail = new CapturingEmailSender();
  const billing = new FixtureBillingProvider('whsec_reseller_test', 'http://localhost:3000/billing/fixture-checkout');
  const payouts = new FixturePayoutProvider('http://localhost:3000/reseller/connect/fixture');
  const sessions = new Map<string, string>();

  async function call(method: 'GET' | 'POST', url: string, payload?: Body | string, bearer?: string, headers: Record<string, string> = {}) {
    const response = await app.inject({ method, url, headers: { ...headers, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, ...(payload !== undefined ? { payload } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as Body };
  }
  const webhook = (delivery: { payload: string; signature: string }) => call('POST', '/v1/webhooks/stripe', delivery.payload, undefined, { 'content-type': 'application/json', 'stripe-signature': delivery.signature });

  async function signIn(email: string): Promise<string> {
    const known = sessions.get(email);
    if (known) return known;
    const before = mail.sent.length;
    await call('POST', '/v1/auth/email/start', { email });
    for (let i = 0; i < 50 && mail.sent.length === before; i += 1) await new Promise((r) => setTimeout(r, 10));
    const code = /\b(\d{6})\b/.exec(mail.sent.at(-1)?.text ?? '')?.[1] ?? '';
    const token = (await call('POST', '/v1/auth/email/verify', { email, code })).body['token'] as string;
    sessions.set(email, token);
    return token;
  }

  async function organization(label: string, domain = 'reseller.example') {
    const organizationId = newId();
    const userId = newId();
    const email = `${label.toLowerCase()}@${domain}`;
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', now())`, [organizationId, `${label} (synthetic)`, `${label.toLowerCase()}-${organizationId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [userId, `pactlab|${userId}`, `${label} (synthetic)`, email]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [newId(), organizationId, userId]);
    return { organizationId, userId, email, token: await signIn(email) };
  }

  /** Train and pass (T-191): only a certified reseller's code attributes. Answers are mapped from the bank by text. */
  const bank = loadBanks().get(1)!;
  async function certify(token: string) {
    for (const module of [1, 2, 3, 4]) expect((await call('POST', `/v1/reseller/certification/modules/${module}/watched`, { via: 'MANUAL' }, token)).status).toBe(200);
    const attempt = (await call('POST', '/v1/reseller/certification/attempts', {}, token)).body as { id: string; questions: { questionId: string; options: string[] }[] };
    const answers = Object.fromEntries(attempt.questions.map((shown) => {
      const question = bank.questions.find((q) => q.id === shown.questionId)!;
      return [shown.questionId, shown.options.indexOf(question.options[question.answer]!)];
    }));
    expect((await call('POST', `/v1/reseller/certification/attempts/${attempt.id}/submit`, { answers }, token)).body).toMatchObject({ status: 'PASSED' });
  }

  /** Apply, approve, claim, accept and certify: a reseller with a live code and an accepted agreement. */
  async function reseller(label: string, operatorToken: string, country = 'US', language = 'en') {
    const person = await organization(label, `${label.toLowerCase()}-partners.example`);
    const applied = await call('POST', '/v1/public/resellers/applications', { firmName: `${label} Advisory`, contactName: label, email: person.email, partnerType: 'ADVISORY', country, language, payoutCountry: country, message: '' });
    expect(applied.status).toBe(202);
    const queue = await call('GET', `/v1/admin/resellers/applications?status=SUBMITTED&limit=100`, undefined, operatorToken);
    const application = (queue.body['items'] as { id: string; email: string }[]).find((item) => item.email === person.email)!;
    const before = mail.sent.length;
    expect((await call('POST', `/v1/admin/resellers/applications/${application.id}/decide`, { decision: 'APPROVE', note: null }, operatorToken)).body).toMatchObject({ status: 'APPROVED' });
    const approval = mail.sent.slice(before).find((message) => message.to === person.email)!;
    const token = new URL(/https?:\/\/\S+/.exec(approval.text)![0]).searchParams.get('token')!;
    expect((await call('POST', '/v1/reseller/claim', { token }, person.token)).status).toBe(200);
    expect((await call('POST', '/v1/reseller/claim', { token }, person.token)).status).toBe(404);
    const portal = (await call('GET', '/v1/reseller', undefined, person.token)).body as { reseller: { code: string }; agreement: { version: number } };
    expect((await call('POST', '/v1/reseller/agreement', { locale: language, version: portal.agreement.version }, person.token)).status).toBe(200);
    await certify(person.token);
    return { ...person, code: portal.reseller.code };
  }

  async function buyPact(token: string) {
    const checkout = await call('POST', '/v1/billing/checkout', { plan: 'PACT' }, token);
    expect(checkout.status, JSON.stringify(checkout.body)).toBe(200);
    const session = new URL(checkout.body['url'] as string).searchParams.get('session') ?? '';
    const request = billing.session(session)!;
    const deliveries = billing.complete(session);
    for (const delivery of deliveries) expect((await webhook(delivery)).status).toBe(200);
    const event = JSON.parse(deliveries[0]!.payload) as { data: { object: { payment_intent: string; amount_total: number } } };
    return { request, intent: event.data.object.payment_intent, customer: request.customerId };
  }

  const ledger = async (token: string, period?: string) => (await call('GET', `/v1/reseller/statement${period ? `?period=${period}` : ''}`, undefined, token)).body as { lines: { kind: string; rate: string; amount: { amount: string; currency: string }; state: string; customerYear: number }[] };
  const balance = async (token: string, currency = 'USD') => ((await call('GET', '/v1/reseller', undefined, token)).body['balances'] as { currency: string; payable: string; inClearance: string; paid: string }[]).find((row) => row.currency === currency);

  let operator: Awaited<ReturnType<typeof organization>>;
  let pactPrice = '';

  beforeAll(async () => {
    db = await startTestDatabase();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger: createLogger('api-test', { level: 'silent' }),
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      signup: { requiresApproval: true, operatorEmail: null, loginUrl: 'http://localhost:3000/login' },
      billing: { provider: billing, enforce: false },
      resellers: { payouts, clock: () => now },
    });
    operator = await organization('Operator', 'pactlab-ops.example');
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [operator.userId]);
    pactPrice = ((await db.owner.query(`SELECT amount::text AS amount FROM billing_plans WHERE key = 'PACT'`)).rows[0] as { amount: string }).amount;
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  }, 60_000);

  it('end to end: apply → approve → code → signup with code → discount at checkout → 15% accrues → payable after clearance → Connect → payout → statement', async () => {
    const partner = await reseller('Meridian', operator.token);
    const customer = await organization('Acme', 'acme.example');
    expect((await call('POST', '/v1/billing/partner', { code: partner.code }, customer.token)).body).toMatchObject({ outcome: 'TAGGED', partner: 'Meridian Advisory', discount: { percent: '10', months: 12 } });
    // A second code cannot re-tag.
    const rival = await reseller('Rival', operator.token);
    expect((await call('POST', '/v1/billing/partner', { code: rival.code }, customer.token)).body).toMatchObject({ outcome: 'ALREADY_TAGGED', partner: 'Meridian Advisory' });

    const bought = await buyPact(customer.token);
    expect(bought.request.promotionCodeId).toMatch(/^promo_fixture_/);
    const charged = bought.request.expected!.amount;
    const cents = (v: string) => Math.round(Number(v) * 100); // test arithmetic on test values only
    expect(cents(charged)).toBe(Math.round(cents(pactPrice) * 0.9));
    let statement = await ledger(partner.token);
    expect(statement.lines).toEqual([expect.objectContaining({ kind: 'COMMISSION', rate: '15', customerYear: 1, state: 'ACCRUED', amount: { amount: (cents(charged) * 0.15 / 100).toFixed(2) + '0000', currency: 'USD' } })]);

    // The customer sees commerce metadata only; the portal lists the customer and its year-rate plainly.
    const customers = (await call('GET', '/v1/reseller/customers', undefined, partner.token)).body['items'] as Body[];
    expect(customers[0]).toMatchObject({ name: 'Acme (synthetic)', rate: { year: 1, rate: '15', ended: false } });
    expect(Object.keys(customers[0]!).sort()).toEqual(['collected', 'firstCollectedAt', 'name', 'organizationId', 'rate', 'selfDealing', 'source', 'taggedAt']);

    expect(await balance(partner.token)).toMatchObject({ payable: '0.00' });
    expect((await call('POST', '/v1/reseller/payouts', { currency: 'USD' }, partner.token)).body).toMatchObject({ code: 'CONNECT_NOT_READY' });
    now = new Date(Date.now() + 31 * DAY);
    expect(Number((await balance(partner.token))!.payable)).toBeGreaterThan(0);

    const connect = await call('POST', '/v1/reseller/connect', {}, partner.token);
    expect(connect.body['url']).toContain('acct_fixture_');
    expect((await call('POST', '/v1/reseller/connect/fixture-complete', {}, partner.token)).body).toEqual({ ready: true });
    const paid = await call('POST', '/v1/reseller/payouts', { currency: 'USD' }, partner.token);
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(paid.body).toMatchObject({ status: 'PAID', payout: { currency: 'USD' }, fx: null });
    expect(await balance(partner.token)).toMatchObject({ payable: '0.00' });
    statement = await ledger(partner.token, new Date().toISOString().slice(0, 7));
    expect(statement.lines[0]).toMatchObject({ state: 'PAID' });

    // A post-payout refund: a clawback, negative until the next payout recovers it.
    const refund = billing.refund(bought.customer, bought.intent, charged, 'USD');
    expect((await webhook(refund)).status).toBe(200);
    expect((await webhook(refund)).status).toBe(200);
    expect(Number((await balance(partner.token))!.payable)).toBeLessThan(0);
    expect((await call('POST', '/v1/reseller/payouts', { currency: 'USD' }, partner.token)).body).toMatchObject({ code: 'PAYOUT_NOTHING_PAYABLE' });
    // The reseller sees what happened to them.
    const activity = (await call('GET', '/v1/reseller/activity?limit=100', undefined, partner.token)).body['items'] as { action: string }[];
    expect(activity.map((row) => row.action)).toEqual(expect.arrayContaining(['reseller.ledger_clawback', 'reseller.payout_paid', 'reseller.customer_tagged']));
    now = new Date();
  }, 60_000);

  it('renewals: year 2 at 10%, year 3 at 5%, year 4 at nothing; a refund before payout reverses its accrual', async () => {
    const partner = await reseller('Renewals', operator.token);
    const customer = await organization('Subscriber', 'subscriber.example');
    await call('POST', '/v1/billing/partner', { code: partner.code }, customer.token);
    const bought = await buyPact(customer.token);
    const first = new Date();
    for (const years of [1, 2, 3]) {
      const paidAt = new Date(first.getTime() + years * 366 * DAY);
      expect((await webhook(billing.renewal(bought.customer, 'sub_fixture_x', '16200.00', 'USD', paidAt))).status).toBe(200);
    }
    const rows = (await call('GET', '/v1/reseller/statement?period=' + new Date(first.getTime() + 366 * DAY).toISOString().slice(0, 7), undefined, partner.token)).body as { lines: { rate: string; amount: { amount: string } }[] };
    expect(rows.lines).toEqual([expect.objectContaining({ rate: '10', amount: expect.objectContaining({ amount: '1620.000000' }) })]);
    const year3 = (await ledger(partner.token, new Date(first.getTime() + 2 * 366 * DAY).toISOString().slice(0, 7))).lines;
    expect(year3).toEqual([expect.objectContaining({ rate: '5', amount: expect.objectContaining({ amount: '810.000000' }) })]);
    expect((await ledger(partner.token, new Date(first.getTime() + 3 * 366 * DAY).toISOString().slice(0, 7))).lines).toEqual([]);

    // Refund the year-1 purchase before any payout: the reversal nets it inside the clearance window.
    expect((await webhook(billing.refund(bought.customer, bought.intent, bought.request.expected!.amount, 'USD'))).status).toBe(200);
    const thisMonth = (await ledger(partner.token)).lines;
    expect(thisMonth.map((line) => line.kind)).toEqual(['COMMISSION', 'REVERSAL']);
    expect(Number(thisMonth[0]!.amount.amount) + Number(thisMonth[1]!.amount.amount)).toBe(0);
  }, 60_000);

  it("self-dealing: a reseller's own organization tagged with their code earns nothing and is flagged", async () => {
    const partner = await reseller('Selfie', operator.token);
    expect((await call('POST', '/v1/billing/partner', { code: partner.code }, partner.token)).body).toMatchObject({ outcome: 'SELF_DEALING', discount: null });
    const bought = await buyPact(partner.token);
    expect(bought.request.promotionCodeId).toBeNull();
    expect((await ledger(partner.token)).lines).toEqual([]);
    const flags = (await call('GET', '/v1/admin/resellers/flags?limit=100', undefined, operator.token)).body['items'] as { flag: string; resellerName: string }[];
    expect(flags).toEqual(expect.arrayContaining([expect.objectContaining({ flag: 'SELF_DEALING', resellerName: 'Selfie Advisory' })]));
  }, 60_000);

  it('deal registration: an approved prospect signing up without a code is tagged inside the window, and not after it', async () => {
    const partner = await reseller('Registrar', operator.token);
    expect((await call('POST', '/v1/reseller/registrations', { prospectName: 'Northwind (synthetic)', prospectDomain: 'northwind.example', note: '' }, partner.token)).status).toBe(201);
    expect((await call('POST', '/v1/reseller/registrations', { prospectName: 'Late (synthetic)', prospectDomain: 'late.example', note: '' }, partner.token)).status).toBe(201);
    const queue = (await call('GET', '/v1/admin/resellers/registrations?status=PENDING&limit=100', undefined, operator.token)).body['items'] as { id: string; prospectDomain: string }[];
    for (const registration of queue.filter((r) => ['northwind.example', 'late.example'].includes(r.prospectDomain))) {
      expect((await call('POST', `/v1/admin/resellers/registrations/${registration.id}/decide`, { approve: true }, operator.token)).body).toEqual({ decided: true });
    }
    // The late prospect's window closed before they signed up.
    await db.owner.query(`UPDATE reseller_deal_registrations SET expires_at = now() - interval '1 day', decided_at = now() - interval '91 days' WHERE prospect_domain = 'late.example'`);
    const inside = await organization('Northwind', 'northwind.example');
    const late = await organization('Late', 'late.example');
    expect((await call('GET', '/v1/billing/partner', undefined, inside.token)).body).toMatchObject({ tagged: false });
    await buyPact(inside.token);
    await buyPact(late.token);
    expect((await call('GET', '/v1/billing/partner', undefined, inside.token)).body).toMatchObject({ tagged: true, partner: 'Registrar Advisory' });
    expect((await call('GET', '/v1/billing/partner', undefined, late.token)).body).toMatchObject({ tagged: false });
  }, 60_000);

  it('markets: a yen commission accrues and is stated in yen; its euro payout shows the rate and date used', async () => {
    const partner = await reseller('Osaka', operator.token, 'DE', 'de');
    const customer = await organization('Yen', 'yen.example');
    await call('POST', '/v1/billing/partner', { code: partner.code }, customer.token);
    const delivery = billing.sign('checkout.session.completed', { id: 'cs_yen', object: 'checkout.session', mode: 'payment', payment_status: 'paid', client_reference_id: customer.organizationId, metadata: { organizationId: customer.organizationId, planKey: 'PACT' }, customer: 'cus_yen', subscription: null, amount_total: 675003, currency: 'jpy', payment_intent: 'pi_yen' });
    expect((await webhook(delivery)).status).toBe(200);
    expect((await ledger(partner.token)).lines).toEqual([expect.objectContaining({ amount: { amount: '101250.000000', currency: 'JPY' }, rate: '15' })]);
    now = new Date(Date.now() + 31 * DAY);
    await call('POST', '/v1/reseller/connect', {}, partner.token);
    await call('POST', '/v1/reseller/connect/fixture-complete', {}, partner.token);
    const paid = await call('POST', '/v1/reseller/payouts', { currency: 'JPY' }, partner.token);
    expect(paid.body).toMatchObject({ amount: { amount: '101250', currency: 'JPY' }, payout: { amount: '619.95', currency: 'EUR' }, fx: { rate: '0.006123', date: '2026-11-27' } });
    const listed = (await call('GET', '/v1/reseller/payouts', undefined, partner.token)).body['items'] as Body[];
    expect(listed[0]).toMatchObject({ amount: { currency: 'JPY' }, payout: { amount: '619.950000', currency: 'EUR' }, fx: { rate: '0.006123', date: '2026-11-27' } });
    // The agreement in the reseller's language, with the figures; acceptance recorded the locale.
    const agreement = (await call('GET', '/v1/reseller/agreement', undefined, partner.token)).body as { locale: string; clauses: string[] };
    expect(agreement.locale).toBe('de');
    expect(agreement.clauses[0]).toContain('Jahr 1: 15%');
    expect((await call('GET', '/v1/reseller', undefined, partner.token)).body['agreement']).toMatchObject({ accepted: true, locale: 'de' });
    now = new Date();
  }, 60_000);

  it("walls: a reseller never reaches a customer's pact; the console is resellers' only; ops routes are operators' only", async () => {
    const partner = await reseller('Walled', operator.token);
    const customer = await organization('Walled-Customer', 'walled-customer.example');
    await call('POST', '/v1/billing/partner', { code: partner.code }, customer.token);
    const pact = await call('POST', '/v1/pacts', { name: 'Customer pact', baseCurrency: 'USD', buyer: { name: 'Buyer (synthetic)', ownership: 'PRIVATE' }, seller: { name: 'Target (synthetic)', ownership: 'PRIVATE', companyType: 'SOFTWARE_SAAS' } }, customer.token);
    expect(pact.status, JSON.stringify(pact.body)).toBe(201);
    const id = pact.body['id'] as string;
    for (const path of [`/v1/deals/${id}`, `/v1/deals/${id}/findings`, `/v1/deals/${id}/documents`, `/v1/deals/${id}/evidence`]) {
      expect([403, 404]).toContain((await call('GET', path, undefined, partner.token)).status);
    }
    expect((await call('GET', '/v1/reseller', undefined, customer.token)).status).toBe(403);
    expect((await call('GET', '/v1/admin/resellers/applications', undefined, partner.token)).status).toBe(403);
    // Nothing a reseller reads names a pact.
    const everything = JSON.stringify([(await call('GET', '/v1/reseller', undefined, partner.token)).body, (await call('GET', '/v1/reseller/customers', undefined, partner.token)).body]);
    expect(everything).not.toContain(id);
    expect(everything).not.toContain('Customer pact');
  }, 60_000);

  it('the application is public, never says whether it was stored, and its emails carry no program figure', async () => {
    const before = mail.sent.length;
    const body = { firmName: 'Quiet Partners', contactName: 'Quinn', email: 'quinn@quiet.example', partnerType: 'CONSULTANT', country: 'JP', language: 'ja', payoutCountry: 'JP', message: 'Hello' };
    expect((await call('POST', '/v1/public/resellers/applications', body)).status).toBe(202);
    expect((await call('POST', '/v1/public/resellers/applications', { ...body, website2: 'bot' })).status).toBe(202);
    const sent = mail.sent.slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain('Pactlab');
    expect(sent[0]!.text).not.toMatch(/\d+\s?%|％/);
  });
});
