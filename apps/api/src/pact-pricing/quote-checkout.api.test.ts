import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FixtureBillingProvider, FixturePayoutProvider, type CheckoutRequest } from '@pactlab/connectors';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';
import { loadBanks } from '../resellers/certification/banks';

const SECRET = 'quote-checkout-test-secret-'.padEnd(48, 'x');
type Body = Record<string, unknown>;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

/** T-177c acceptance: a stored quote checks out in Stripe test mode (the fixture Stripe), itemized, in its own currency. */
describe('quote to checkout', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  const mail = new CapturingEmailSender();
  const stripe = new FixtureBillingProvider('whsec_quote_checkout_test', 'http://localhost:3000/billing/fixture-checkout');
  const sessions = new Map<string, string>();
  let operator = { organizationId: '', userId: '', email: '', token: '' };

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

  async function organization(label: string, domain: string, role = 'ORG_OWNER') {
    const organizationId = newId();
    const userId = newId();
    const email = `${label.toLowerCase()}-${organizationId.slice(-6)}@${domain}`;
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', now())`, [organizationId, `${label} (synthetic)`, `${label.toLowerCase()}-${organizationId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [userId, `pactlab|${userId}`, `${label} (synthetic)`, email]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, $4)`, [newId(), organizationId, userId, role]);
    return { organizationId, userId, email, token: await signIn(email) };
  }

  /** A member of an organization that already exists. */
  async function member(organizationId: string, role: string) {
    const userId = newId();
    const email = `member-${userId.slice(-6)}@quote-buyer.example`;
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [userId, `pactlab|${userId}`, 'Member (synthetic)', email]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, $4)`, [newId(), organizationId, userId, role]);
    return signIn(email);
  }

  const bank = loadBanks().get(1)!;
  /** Apply, approve, claim, accept and certify (T-093, T-191): a reseller with a live code. */
  async function reseller(label: string) {
    const person = await organization(label, `${label.toLowerCase()}-partners.example`);
    expect((await call('POST', '/v1/public/resellers/applications', { firmName: `${label} Advisory`, contactName: label, email: person.email, partnerType: 'ADVISORY', country: 'US', language: 'en', payoutCountry: 'US', message: '' })).status).toBe(202);
    const queue = await call('GET', '/v1/admin/resellers/applications?status=SUBMITTED&limit=100', undefined, operator.token);
    const application = (queue.body['items'] as { id: string; email: string }[]).find((item) => item.email === person.email)!;
    const before = mail.sent.length;
    await call('POST', `/v1/admin/resellers/applications/${application.id}/decide`, { decision: 'APPROVE', note: null }, operator.token);
    const approval = mail.sent.slice(before).find((message) => message.to === person.email)!;
    const claim = new URL(/https?:\/\/\S+/.exec(approval.text)![0]).searchParams.get('token')!;
    expect((await call('POST', '/v1/reseller/claim', { token: claim }, person.token)).status).toBe(200);
    const portal = (await call('GET', '/v1/reseller', undefined, person.token)).body as { reseller: { code: string }; agreement: { version: number } };
    expect((await call('POST', '/v1/reseller/agreement', { locale: 'en', version: portal.agreement.version }, person.token)).status).toBe(200);
    for (const module of [1, 2, 3, 4]) expect((await call('POST', `/v1/reseller/certification/modules/${module}/watched`, { via: 'MANUAL' }, person.token)).status).toBe(200);
    const attempt = (await call('POST', '/v1/reseller/certification/attempts', {}, person.token)).body as { id: string; questions: { questionId: string; options: string[] }[] };
    const answers = Object.fromEntries(attempt.questions.map((shown) => {
      const question = bank.questions.find((q) => q.id === shown.questionId)!;
      return [shown.questionId, shown.options.indexOf(question.options[question.answer]!)];
    }));
    expect((await call('POST', `/v1/reseller/certification/attempts/${attempt.id}/submit`, { answers }, person.token)).body).toMatchObject({ status: 'PASSED' });
    return { ...person, code: portal.reseller.code };
  }

  async function pact(token: string, baseCurrency: string): Promise<string> {
    const created = await call('POST', '/v1/deals', { name: `Pact ${newId().slice(-6)}`, targetName: 'Target (synthetic)', transactionType: 'PRIVATE_ACQUIRER', baseCurrency }, token);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    return created.body['id'] as string;
  }

  async function quote(token: string, body: Body) {
    const created = await call('POST', '/v1/pricing/quotes', body, token);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    return created.body;
  }

  /** Open Checkout for a quote; return the request the fixture Stripe received and its session id. */
  async function checkout(token: string, quoteId: string): Promise<{ session: string; request: CheckoutRequest }> {
    const opened = await call('POST', `/v1/pricing/quotes/${quoteId}/checkout`, {}, token);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const session = new URL(opened.body['url'] as string).searchParams.get('session')!;
    return { session, request: stripe.session(session)! };
  }

  async function pay(session: string) {
    const deliveries = stripe.complete(session);
    for (const delivery of deliveries) expect((await webhook(delivery)).status).toBe(200);
    const event = JSON.parse(deliveries[0]!.payload) as { data: { object: { payment_intent: string; amount_total: number; currency: string; customer: string } } };
    return { deliveries, ...event.data.object };
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger: createLogger('api-test', { level: 'silent' }),
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      signup: { requiresApproval: true, operatorEmail: null, loginUrl: 'http://localhost:3000/login' },
      billing: { provider: stripe, enforce: false },
      resellers: { payouts: new FixturePayoutProvider('http://localhost:3000/reseller/connect/fixture') },
    });
    operator = await organization('Operator', 'pactlab-ops.example');
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [operator.userId]);
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  }, 60_000);

  it('a $100M pact: Checkout shows $5,000 fixed and $27,500 variable by band, $32,500 in all; payment consumes the quote', async () => {
    const buyer = await organization('Buyer', 'quote-buyer.example');
    const dealId = await pact(buyer.token, 'USD');
    const stored = await quote(buyer.token, { market: 'US', enterpriseValue: '100000000', dealId });
    expect(stored).toMatchObject({ quote: { fixed: '5000.00', variable: { amount: '27500.00' }, total: '32500.00' }, price: { applied: 'NONE', total: '32500.00' }, status: 'OPEN', dealId });

    const { session, request } = await checkout(buyer.token, stored['id'] as string);
    expect(request.priceId).toBeNull();
    expect(request.metadata).toEqual({ quoteId: stored['id'], dealId });
    expect(request.itemized).toEqual({
      currency: 'USD',
      lines: [
        { name: 'Pactlab pact: fixed fee', description: null, amount: '5000.00' },
        { name: 'Pactlab pact: variable fee', description: '5 bps of enterprise value from USD 0 to USD 25,000,000', amount: '12500.00' },
        { name: 'Pactlab pact: variable fee', description: '2 bps of enterprise value from USD 25,000,000 to USD 100,000,000', amount: '15000.00' },
      ],
      discount: null,
    });

    const paid = await pay(session);
    expect({ amount: paid.amount_total, currency: paid.currency }).toEqual({ amount: 3250000, currency: 'usd' });
    expect((await call('GET', `/v1/pricing/quotes/${stored['id']}`, undefined, buyer.token)).body).toMatchObject({ status: 'CONSUMED', dealId, price: { total: '32500.00' } });
    // A paid quote grants no plan credit: the money bought this pact, not a spare one.
    expect((await call('GET', '/v1/billing', undefined, buyer.token)).body).toMatchObject({ credits: [] });

    // Stripe's retry changes nothing; the quote cannot be paid twice.
    for (const delivery of paid.deliveries) expect((await webhook(delivery)).status).toBe(200);
    expect((await call('POST', `/v1/pricing/quotes/${stored['id']}/checkout`, {}, buyer.token)).body).toMatchObject({ code: 'QUOTE_NOT_OPEN' });
  }, 60_000);

  it('a ¥10B pact checks out in whole yen', async () => {
    const buyer = await organization('Tokyo', 'quote-buyer.example');
    const dealId = await pact(buyer.token, 'JPY');
    const stored = await quote(buyer.token, { market: 'JP', enterpriseValue: '10000000000', dealId });
    const total = (stored['price'] as { total: string }).total;
    expect(total).toMatch(/^\d+$/);

    const { session, request } = await checkout(buyer.token, stored['id'] as string);
    expect(request.itemized!.currency).toBe('JPY');
    for (const line of request.itemized!.lines) expect(line.amount).toMatch(/^\d+$/);
    const paid = await pay(session);
    expect({ amount: String(paid.amount_total), currency: paid.currency }).toEqual({ amount: total, currency: 'jpy' });
  }, 60_000);

  it('a 20% promo and a partner code: the customer is tagged, the better discount applies, both effects are itemized, commission accrues on what was collected; a refund reverses it and voids the quote and its promo use', async () => {
    const partner = await reseller('Harbour');
    const buyer = await organization('Acme', 'acme-quote.example');
    const promo = await call('POST', '/v1/admin/pricing/promos', { code: 'LAUNCH-20', description: 'Launch', effect: 'PERCENT_TOTAL', percent: '20' }, operator.token);
    expect(promo.status, JSON.stringify(promo.body)).toBe(201);

    const dealId = await pact(buyer.token, 'USD');
    const stored = await quote(buyer.token, { market: 'US', enterpriseValue: '100000000', promoCode: 'LAUNCH-20', partnerCode: partner.code, dealId });
    // The partner's first-year discount is 10%: the 20% promo is better, so it alone applies.
    expect(stored['price']).toMatchObject({
      subtotal: '32500.00',
      applied: 'PROMO',
      promo: { code: 'LAUNCH-20', amount: '6500.00', applied: true, refusal: null },
      reseller: { percent: '10', amount: '3250.00', applied: false },
      total: '26000.00',
    });
    const customers = (await call('GET', '/v1/reseller/customers', undefined, partner.token)).body['items'] as { name: string }[];
    expect(customers.map((row) => row.name)).toEqual(['Acme (synthetic)']);

    const { session, request } = await checkout(buyer.token, stored['id'] as string);
    expect(request.itemized!.discount).toEqual({ name: 'Promo code LAUNCH-20', amount: '6500.00' });
    const paid = await pay(session);
    expect(paid.amount_total).toBe(2600000);

    // The promo's use is counted at purchase, against this pact.
    const redemptions = await call('GET', `/v1/admin/pricing/promos/${promo.body['id']}/redemptions`, undefined, operator.token);
    expect(redemptions.body['items']).toEqual([expect.objectContaining({ dealId, amountForgone: '6500.00', voidedAt: null })]);

    // 15% (year 1) of the 26,000.00 collected, never of the 32,500.00 list price.
    const ledger = async () => ((await call('GET', '/v1/reseller/statement', undefined, partner.token)).body as { lines: { kind: string; rate: string; amount: { amount: string; currency: string } }[] }).lines;
    expect(await ledger()).toEqual([expect.objectContaining({ kind: 'COMMISSION', rate: '15', amount: { amount: '3900.000000', currency: 'USD' } })]);

    // A partial refund voids nothing (T-087b); the full refund voids the quote and the promo's use.
    expect((await webhook(stripe.refund(paid.customer, paid.payment_intent, '1000.00', 'USD', false))).status).toBe(200);
    expect((await call('GET', `/v1/pricing/quotes/${stored['id']}`, undefined, buyer.token)).body).toMatchObject({ status: 'CONSUMED' });
    const refund = stripe.refund(paid.customer, paid.payment_intent, '26000.00', 'USD');
    expect((await webhook(refund)).status).toBe(200);
    expect((await webhook(refund)).status).toBe(200);
    // The commission is reversed for the part refunded, then the rest; the replay adds nothing.
    expect((await ledger()).map((line) => line.kind)).toEqual(['COMMISSION', 'REVERSAL', 'REVERSAL']);
    expect((await call('GET', `/v1/pricing/quotes/${stored['id']}`, undefined, buyer.token)).body).toMatchObject({ status: 'VOIDED', dealId });
    const after = await call('GET', `/v1/admin/pricing/promos/${promo.body['id']}/redemptions`, undefined, operator.token);
    expect(after.body['items']).toEqual([expect.objectContaining({ dealId, voidedAt: expect.any(String) })]);
    const promos = (await call('GET', '/v1/admin/pricing/promos', undefined, operator.token)).body['items'] as { id: string; redemptions: number }[];
    expect(promos.find((row) => row.id === promo.body['id'])).toMatchObject({ redemptions: 0 });
    // The pact it paid for keeps its live period.
    expect((await call('GET', `/v1/deals/${dealId}`, undefined, buyer.token)).status).toBe(200);
  }, 90_000);

  it('only an open quote for a named pact, of your own organization, by an owner or admin, checks out', async () => {
    const buyer = await organization('Guard', 'quote-buyer.example');
    const loose = await quote(buyer.token, { market: 'US', enterpriseValue: '50000000' });
    expect((await call('POST', `/v1/pricing/quotes/${loose['id']}/checkout`, {}, buyer.token)).body).toMatchObject({ code: 'QUOTE_NEEDS_PACT' });

    const dealId = await pact(buyer.token, 'USD');
    const named = await quote(buyer.token, { market: 'US', enterpriseValue: '50000000', dealId });
    const stranger = await organization('Stranger', 'quote-buyer.example');
    expect((await call('POST', `/v1/pricing/quotes/${named['id']}/checkout`, {}, stranger.token)).status).toBe(404);
    const colleague = await member(buyer.organizationId, 'MEMBER');
    expect((await call('POST', `/v1/pricing/quotes/${named['id']}/checkout`, {}, colleague)).status).toBe(403);

    await db.owner.query(`ALTER TABLE pact_quotes DISABLE TRIGGER USER`);
    await db.owner.query(`UPDATE pact_quotes SET created_at = now() - interval '31 days', expires_at = now() - interval '1 day' WHERE id = $1`, [named['id']]);
    await db.owner.query(`ALTER TABLE pact_quotes ENABLE TRIGGER USER`);
    expect((await call('POST', `/v1/pricing/quotes/${named['id']}/checkout`, {}, buyer.token)).body).toMatchObject({ code: 'QUOTE_EXPIRED' });
  }, 60_000);
});
