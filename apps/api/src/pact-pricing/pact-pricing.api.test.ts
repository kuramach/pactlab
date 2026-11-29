import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';

const SECRET = 'pact-pricing-test-secret-'.padEnd(48, 'x');
type Body = Record<string, unknown>;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

/** T-177a acceptance: versioned price books per market, pact promo codes and stored quotes, through the API. */
describe('pact pricing storage', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  const mail = new CapturingEmailSender();
  const sessions = new Map<string, string>();
  let ops = { organizationId: '', userId: '', email: '' };
  let opsToken = '';
  let buyer = '';

  async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: Body, bearer?: string) {
    const response = await app.inject({ method, url, headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, ...(payload !== undefined ? { payload } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as Body, raw: response.body };
  }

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

  async function organization(label: string, role = 'ORG_OWNER') {
    const organizationId = newId();
    const userId = newId();
    const email = `${label.toLowerCase()}-${organizationId.slice(-6)}@pricing.example`;
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', now())`, [organizationId, `${label} (synthetic)`, `${label.toLowerCase()}-${organizationId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [userId, `pactlab|${userId}`, `${label} (synthetic)`, email]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, $4)`, [newId(), organizationId, userId, role]);
    return { organizationId, userId, email };
  }

  const quote = (token: string, currency: string, enterpriseValue: string | null, promoCode: string | null = null) => call('POST', '/v1/pricing/quotes', { currency, enterpriseValue, promoCode }, token);
  const marketQuote = (token: string, market: string, enterpriseValue: string | null) => call('POST', '/v1/pricing/quotes', { market, enterpriseValue }, token);
  const liveUsd = async () => (await call('GET', '/v1/pricing/books/USD', undefined, buyer)).body;

  beforeAll(async () => {
    db = await startTestDatabase();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger: createLogger('api-test', { level: 'silent' }),
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      signup: { requiresApproval: true, operatorEmail: null, loginUrl: 'http://localhost:3000/login' },
    });
    ops = await organization('Ops');
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [ops.userId]);
    opsToken = await signIn(ops.email);
    buyer = await signIn((await organization('Buyer')).email);
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('organizations read the live book; a market with no book refuses a quote; only owners and admins quote', async () => {
    expect(await liveUsd()).toMatchObject({ currency: 'USD', version: 1, status: 'PUBLISHED', fixedFee: '5000.00', variableCap: '50000.00' });
    expect((await call('GET', '/v1/pricing/books/CH', undefined, buyer)).status).toBe(404);
    expect((await marketQuote(buyer, 'CH', '1000000')).body).toMatchObject({ code: 'NO_PRICE_BOOK' });
    const member = await signIn((await organization('Member', 'MEMBER')).email);
    expect((await quote(member, 'USD', '1000000')).status).toBe(403);
    expect((await call('GET', '/v1/pricing/books/USD')).status).toBe(401);
  });

  it('lists eight market books; Germany and France hold distinct euro books, each version 1 with the research attribution (T-195)', async () => {
    const markets = ['US', 'GB', 'DE', 'FR', 'JP', 'IN', 'CA', 'AU'];
    const live = await Promise.all(markets.map(async (market) => (await call('GET', `/v1/pricing/books/${market}`, undefined, buyer)).body));
    expect(live.map((book) => [book['market'], book['currency'], book['version']])).toEqual([
      ['US', 'USD', 1],
      ['GB', 'GBP', 1],
      ['DE', 'EUR', 1],
      ['FR', 'EUR', 1],
      ['JP', 'JPY', 1],
      ['IN', 'INR', 1],
      ['CA', 'CAD', 1],
      ['AU', 'AUD', 1],
    ]);
    expect(live[2]?.['id']).not.toBe(live[3]?.['id']);
    expect([live[2]?.['fixedFee'], live[3]?.['fixedFee']]).toEqual(['4500.00', '3500.00']);
    for (const market of markets.slice(1)) {
      const history = await call('GET', `/v1/admin/pricing/books?market=${market}`, undefined, opsToken);
      expect(history.body, market).toMatchObject({ total: 1, items: [{ market, version: 1, status: 'PUBLISHED', basedOnVersion: null, changes: [], attribution: 'Local market price books (researched, approved 2026-11-28), docs/pricing-research.md' }] });
    }
    // A currency alone names its one market; the euro has two, so it must name one.
    expect((await call('GET', '/v1/pricing/books/GBP', undefined, buyer)).body).toMatchObject({ market: 'GB' });
    expect((await call('GET', '/v1/pricing/books/EUR', undefined, buyer)).status).toBe(404);
    expect((await call('GET', '/v1/admin/pricing/books?currency=EUR', undefined, opsToken)).body).toMatchObject({ code: 'MARKET_REQUIRED' });
  });

  it('a German and a French pact at the same enterprise value quote the two researched totals', async () => {
    const [germany, france] = [await marketQuote(buyer, 'DE', '91400000'), await marketQuote(buyer, 'FR', '91400000')];
    expect(germany.status, JSON.stringify(germany.body)).toBe(201);
    expect(germany.body).toMatchObject({ quote: { market: 'DE', currency: 'EUR', fixed: '4500.00', total: '30280.00' }, price: { currency: 'EUR', total: '30280.00' } });
    expect(france.body).toMatchObject({ quote: { market: 'FR', currency: 'EUR', fixed: '3500.00', total: '29280.00' }, price: { currency: 'EUR', total: '29280.00' } });
    // Re-shown from storage, the quote keeps its market.
    expect((await call('GET', `/v1/pricing/quotes/${france.body['id']}`, undefined, buyer)).body).toMatchObject({ quote: { market: 'FR', total: '29280.00' } });
    expect((await quote(buyer, 'EUR', '91400000')).body).toMatchObject({ code: 'MARKET_REQUIRED' });
    expect((await call('POST', '/v1/pricing/quotes', { market: 'DE', currency: 'GBP', enterpriseValue: '1' }, buyer)).body).toMatchObject({ code: 'WRONG_CURRENCY' });
  });

  it('every seeded book quotes the worked totals in the pricing doc, India’s ₹100 crore and capped ₹930 crore cases included', async () => {
    const cases: [string, string, string][] = [
      ['GB', '10000000', '9000.00'],
      ['GB', '76300000', '25260.00'],
      ['DE', '10000000', '9500.00'],
      ['FR', '10000000', '8500.00'],
      ['JP', '1000000000', '1250000'],
      ['JP', '15950000000', '4745000'],
      ['IN', '1000000000', '700000.00'],
      ['IN', '9300000000', '2200000.00'],
      ['CA', '15000000', '15000.00'],
      ['CA', '142500000', '46250.00'],
      ['AU', '15000000', '15000.00'],
      ['AU', '150400000', '49540.00'],
    ];
    for (const [market, ev, total] of cases) {
      const response = await marketQuote(buyer, market, ev);
      expect(response.body, `${market} ${ev}`).toMatchObject({ quote: { market, bookVersion: 1, total }, price: { total } });
    }
    expect((await marketQuote(buyer, 'IN', '9300000000')).body).toMatchObject({ quote: { variable: { capped: true, uncapped: '2330000.00', amount: '2000000.00' } } });
  });

  it('publishing a new USD version changes fresh quotes with no deploy; an existing quote re-shows unchanged', async () => {
    const first = await quote(buyer, 'USD', '100000000');
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({ status: 'OPEN', quote: { bookVersion: 1, fixed: '5000.00', total: '32500.00', variable: { amount: '27500.00' } }, price: { total: '32500.00', applied: 'NONE' } });
    const id = first.body['id'] as string;
    const before = (await call('GET', `/v1/pricing/quotes/${id}`, undefined, buyer)).raw;

    const v1 = await liveUsd();
    const draft = await call('POST', '/v1/admin/pricing/books/drafts', { fromVersionId: v1['id'] }, opsToken);
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    const book = draft.body;
    const edited = await call('PUT', `/v1/admin/pricing/books/drafts/${draft.body['id']}`, { book: { market: 'US', currency: 'USD', fixedFee: '6000', baseIncludes: book['baseIncludes'], bands: book['bands'], variableCap: book['variableCap'], pilotFlat: book['pilotFlat'], rounding: book['rounding'] } }, opsToken);
    expect(edited.body).toMatchObject({ status: 'DRAFT', version: 2, fixedFee: '6000.00', basedOnVersionId: v1['id'] });
    expect((await call('POST', `/v1/admin/pricing/books/drafts/${draft.body['id']}/preview`, { enterpriseValues: ['100000000'] }, opsToken)).body).toMatchObject({ draft: [{ total: '33500.00' }], live: [{ total: '32500.00' }] });
    const published = await call('POST', `/v1/admin/pricing/books/drafts/${draft.body['id']}/publish`, {}, opsToken);
    expect(published.body).toMatchObject({ status: 'PUBLISHED', version: 2 });
    // The history says who changed what, and when (T-177b).
    const history = await call('GET', '/v1/admin/pricing/books?currency=USD&limit=1', undefined, opsToken);
    expect(history.body['items']).toMatchObject([{ version: 2, basedOnVersion: 1, createdByName: 'Ops (synthetic)', publishedByName: 'Ops (synthetic)', changes: [{ field: 'fixedFee', from: '5000.00', to: '6000.00' }] }]);
    expect((history.body['items'] as Body[])[0]?.['publishedAt']).toEqual(expect.any(String));

    expect((await quote(buyer, 'USD', '100000000')).body).toMatchObject({ quote: { bookVersion: 2, fixed: '6000.00', total: '33500.00' } });
    expect((await call('GET', `/v1/pricing/quotes/${id}`, undefined, buyer)).raw).toBe(before);
    const outsider = await signIn((await organization('Outsider')).email);
    expect((await call('GET', `/v1/pricing/quotes/${id}`, undefined, outsider)).status).toBe(404);
  });

  it('editing a version that has quoted is refused; a new version is created from it instead', async () => {
    const v2 = await liveUsd();
    expect(v2['firstQuotedAt']).not.toBeNull();
    const body = { market: 'US', currency: 'USD', fixedFee: '1', baseIncludes: v2['baseIncludes'], bands: v2['bands'], variableCap: v2['variableCap'], pilotFlat: v2['pilotFlat'], rounding: v2['rounding'] };
    expect((await call('PUT', `/v1/admin/pricing/books/drafts/${v2['id']}`, { book: body }, opsToken)).body).toMatchObject({ code: 'VERSION_PUBLISHED' });
    expect((await call('DELETE', `/v1/admin/pricing/books/drafts/${v2['id']}`, undefined, opsToken)).body).toMatchObject({ code: 'VERSION_PUBLISHED' });
    const draft = await call('POST', '/v1/admin/pricing/books/drafts', { fromVersionId: v2['id'] }, opsToken);
    expect(draft.body).toMatchObject({ status: 'DRAFT', version: 3, basedOnVersionId: v2['id'] });
    expect((await call('POST', '/v1/admin/pricing/books/drafts', { fromVersionId: v2['id'] }, opsToken)).body).toMatchObject({ code: 'DRAFT_EXISTS' });
    expect((await call('POST', `/v1/admin/pricing/books/drafts/${draft.body['id']}/publish`, { effectiveFrom: '2020-01-01T00:00:00Z' }, opsToken)).body).toMatchObject({ code: 'BACKDATED' });
    expect((await call('DELETE', `/v1/admin/pricing/books/drafts/${draft.body['id']}`, undefined, opsToken)).body).toEqual({ discarded: true });
    const history = await call('GET', '/v1/admin/pricing/books?currency=USD&limit=1', undefined, opsToken);
    expect(history.body).toMatchObject({ total: 2, limit: 1, items: [{ version: 2 }] });
    expect((await call('GET', `/v1/admin/pricing/books?cursor=${history.body['nextCursor']}&limit=1&currency=USD`, undefined, opsToken)).body).toMatchObject({ items: [{ version: 1 }], nextCursor: null });
  });

  it('a JPY-scoped promo applies to a JPY pact and not to a USD one', async () => {
    // A market Pactlab has no book for yet starts from a suggested conversion, with its rate and date kept.
    const usd = await liveUsd();
    const chf = await call('POST', '/v1/admin/pricing/books/drafts', { suggest: { fromVersionId: usd['id'], market: 'CH', currency: 'CHF', rate: '0.9', rateDate: '2026-11-27', rounding: '1' } }, opsToken);
    expect(chf.body).toMatchObject({ market: 'CH', currency: 'CHF', version: 1, fixedFee: '5400.00', attribution: null, suggestedFrom: { market: 'US', currency: 'USD', version: 2, rate: '0.9', rateDate: '2026-11-27' } });
    expect((await call('POST', `/v1/admin/pricing/books/drafts/${chf.body['id']}/publish`, {}, opsToken)).status).toBe(200);

    const created = await call('POST', '/v1/admin/pricing/promos', { code: 'japan-launch', description: 'Japan launch', effect: 'PERCENT_TOTAL', percent: '20', markets: ['JPY'] }, opsToken);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ code: 'JAPAN-LAUNCH', status: 'ACTIVE', markets: ['JPY'], redemptions: 0 });

    const yen = await quote(buyer, 'JPY', '15000000000', 'JAPAN-LAUNCH');
    expect(yen.status, JSON.stringify(yen.body)).toBe(201);
    expect(yen.body).toMatchObject({ price: { currency: 'JPY', applied: 'PROMO', promo: { code: 'JAPAN-LAUNCH', applied: true, refusal: null } } });
    const yenPrice = yen.body['price'] as { subtotal: string; total: string };
    expect(Number(yenPrice.total)).toBe(Number(yenPrice.subtotal) * 0.8);

    const dollars = await quote(buyer, 'USD', '100000000', 'JAPAN-LAUNCH');
    expect(dollars.body).toMatchObject({ price: { applied: 'NONE', total: '33500.00', promo: { code: 'JAPAN-LAUNCH', applied: false, refusal: 'WRONG_MARKET' } } });
    expect((await quote(buyer, 'USD', '100000000', 'NO-SUCH-CODE')).body).toMatchObject({ code: 'PROMO_UNKNOWN' });
    // An amount is in one currency, so its code is valid only in that market.
    expect((await call('POST', '/v1/admin/pricing/promos', { code: 'YEN-OFF', description: 'x', effect: 'AMOUNT_OFF', amount: '10000', currency: 'JPY', markets: ['USD'] }, opsToken)).status).toBe(400);

    const paused = await call('PATCH', `/v1/admin/pricing/promos/${created.body['id']}`, { status: 'PAUSED' }, opsToken);
    expect(paused.body).toMatchObject({ status: 'PAUSED' });
    expect((await quote(buyer, 'JPY', '15000000000', 'JAPAN-LAUNCH')).body).toMatchObject({ code: 'PROMO_PAUSED' });
    expect((await call('GET', '/v1/admin/pricing/promos?limit=10', undefined, opsToken)).body).toMatchObject({ total: 1, items: [{ code: 'JAPAN-LAUNCH' }] });
    expect((await call('GET', `/v1/admin/pricing/promos/${created.body['id']}/redemptions`, undefined, opsToken)).body).toMatchObject({ total: 0, items: [] });
  });

  it('a pilot organization quotes the flat pilot price at any size', async () => {
    const pilot = await organization('Pilot');
    await db.owner.query(`INSERT INTO organization_flags (organization_id, pilot_mode) VALUES ($1, true)`, [pilot.organizationId]);
    expect((await quote(await signIn(pilot.email), 'USD', '900000000')).body).toMatchObject({ quote: { pilot: true, enterpriseValue: null, total: '5000.00' }, price: { total: '5000.00' } });
  });

  it('only operators manage books and promos; the audit log shows every book and promo change', async () => {
    for (const [method, url, payload] of [
      ['GET', '/v1/admin/pricing/books', undefined],
      ['POST', '/v1/admin/pricing/books/drafts', { fromVersionId: (await liveUsd())['id'] }],
      ['GET', '/v1/admin/pricing/promos', undefined],
      ['POST', '/v1/admin/pricing/promos', { code: 'SNEAKY-1', description: 'x', effect: 'WAIVE_VARIABLE' }],
      ['POST', `/v1/admin/pricing/books/drafts/${(await liveUsd())['id']}/preview`, { enterpriseValues: ['10000000'] }],
      ['POST', `/v1/admin/pricing/books/drafts/${(await liveUsd())['id']}/publish`, {}],
      ['PATCH', `/v1/admin/pricing/promos/${(await liveUsd())['id']}`, { status: 'PAUSED' }],
    ] as const) {
      expect((await call(method, url, payload, buyer)).status, `${method} ${url}`).toBe(403);
    }
    const actions = (await db.owner.query(`SELECT action FROM audit_events WHERE organization_id = $1 AND action LIKE 'pricing.%' ORDER BY chain_seq`, [ops.organizationId])).rows.map((row) => (row as { action: string }).action);
    expect(actions).toEqual([
      'pricing.book_drafted',
      'pricing.book_draft_updated',
      'pricing.book_published',
      'pricing.book_drafted',
      'pricing.book_draft_discarded',
      'pricing.book_drafted',
      'pricing.book_published',
      'pricing.promo_created',
      'pricing.promo_paused',
    ]);
    const quotes = (await db.owner.query(`SELECT count(*)::int AS n FROM audit_events WHERE action = 'pricing.quote_created'`)).rows[0] as { n: number };
    expect(quotes.n).toBeGreaterThan(0);
  });
});
