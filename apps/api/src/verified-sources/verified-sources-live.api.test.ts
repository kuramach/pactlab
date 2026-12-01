import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { INTUIT_DISCOVERY_URLS, QuickBooksFixtureTransport, QuickBooksOAuth, type SecretStore } from '@pactlab/connectors';
import {
  addSyntheticDealMember,
  createSyntheticTenant,
  startTestDatabase,
  type SyntheticTenant,
  type TestDatabase,
} from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
const REALM = '4620816365000000001';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
type Body = Record<string, unknown>;
type Method = 'GET' | 'POST';
type Disclosure = {
  stage: string;
  viewer: string;
  bidId: string | null;
  counterparties: { bidId: string | null; label: string; stage: string }[];
  customers: { key: string; label: string; name: string | null }[];
};

class MemoryStore implements SecretStore {
  readonly values = new Map<string, string>();
  async put(ref: string, value: string) {
    this.values.set(ref, value);
  }
  async get(ref: string) {
    const value = this.values.get(ref);
    if (value === undefined) throw new Error('missing');
    return value;
  }
  async delete(ref: string) {
    this.values.delete(ref);
  }
}

/**
 * T-200b acceptance. (1) Live consent: the seller starts at Intuit (endpoints from the discovery document),
 * Intuit's callback is exchanged server side, the refresh token lives only in the credential store, a pull
 * refreshes an expired access token, and revoking revokes at Intuit and destroys the credential. Intuit and
 * QuickBooks are replayed: Intuit's documented token shapes, and the synthetic company served through the
 * live transport's own URLs. (2) Stored pseudonyms. (3) A seller-led sale: stages per bid, from the bid's
 * NDA and, for the awarded bid, the countersigned letter; releases per bid; bidders walled from each other.
 */
describe('verified sources: live consent, stored pseudonyms and seller-led stages (T-200b)', { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let sale: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const store = new MemoryStore();
  const intuitCalls: { url: string; body: string }[] = [];
  let clock = new Date('2026-11-29T12:00:00Z');
  let sourceId = '';
  let saleSourceId = '';
  const bids: Record<string, string> = {};

  const fixture = new QuickBooksFixtureTransport('northwind-clean', { now: () => clock });
  const fakeFetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const body = typeof init.body === 'string' ? init.body : '';
    if (url.toString() === INTUIT_DISCOVERY_URLS.sandbox)
      return Response.json({ authorization_endpoint: 'https://appcenter.intuit.com/connect/oauth2', token_endpoint: TOKEN_URL, revocation_endpoint: REVOKE_URL });
    if (url.toString() === TOKEN_URL) {
      intuitCalls.push({ url: TOKEN_URL, body });
      const form = new URLSearchParams(body);
      if (form.get('code') === 'bad-code') return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({ access_token: `access-${intuitCalls.length}`, refresh_token: `refresh-${intuitCalls.length}`, expires_in: 3600, x_refresh_token_expires_in: 8_726_400, token_type: 'bearer' });
    }
    if (url.toString() === REVOKE_URL) {
      intuitCalls.push({ url: REVOKE_URL, body });
      return new Response(null, { status: 200 });
    }
    if (url.hostname === 'sandbox-quickbooks.api.intuit.com') {
      expect((init.headers as Record<string, string>)['Authorization']).toMatch(/^Bearer access-\d+$/);
      expect(init.redirect).toBe('manual');
      const raw = url.pathname.endsWith(`/companyinfo/${REALM}`)
        ? await fixture.companyInfo()
        : await (async () => {
            const match = /FROM (\w+) STARTPOSITION (\d+)/.exec(url.searchParams.get('query') ?? '');
            return fixture.query(match?.[1] as 'Invoice', Number(match?.[2]));
          })();
      return new Response(raw.body, { status: 200, headers: { intuit_tid: `tid-${url.pathname.length}` } });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, method: Method, url: string, payload?: Body) {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]!}` }, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, text: response.body };
  }
  const disclosure = async (who: string, dealId: string, source: string, query = '') => {
    const response = await call(who, 'GET', `/v1/deals/${dealId}/verified-sources/${source}/disclosure${query}`);
    expect(response.status, response.text).toBe(200);
    return response.body as unknown as Disclosure;
  };

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Livewire');
    sale = await createSyntheticTenant(db.owner, 'Seller-led');
    await db.owner.query(`UPDATE deals SET initiated_by = 'SELLER' WHERE id = $1`, [sale.dealId]);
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
      verifiedSources: {
        keySecret: 'test-disclosure-key-test-disclosure-key',
        now: () => clock,
        live: {
          quickBooks: new QuickBooksOAuth({ clientId: 'pactlab-test-client', clientSecret: 'pactlab-test-secret', environment: 'sandbox', fetch: fakeFetch, now: () => clock.getTime() }),
          minorVersion: '75',
          secrets: store,
          stateSecret: 'test-state-secret-test-state-secret',
          webOrigin: 'https://app.pactlab.test',
          fetch: fakeFetch,
        },
      },
    });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    const seller = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    tokens['seller'] = await token(seller.subject, a.auth0OrganizationId);
    const other = await addSyntheticDealMember(db.owner, a, 'TARGET_CONTRIBUTOR');
    tokens['otherSeller'] = await token(other.subject, a.auth0OrganizationId);

    // The sale: the seller's team holds the pact; two bidding firms, each one person.
    tokens['saleLead'] = await token(sale.subject, sale.auth0OrganizationId);
    for (const firm of ['Alder', 'Birch']) {
      const bidId = newId();
      bids[firm] = bidId;
      await db.owner.query(`INSERT INTO bids (id, organization_id, deal_id, firm_name, status, created_by) VALUES ($1, $2, $3, $4, 'ACTIVE', $5)`, [bidId, sale.organizationId, sale.dealId, `${firm} Capital (synthetic)`, sale.userId]);
      const userId = newId();
      const subject = `auth0|bidder-${userId.slice(-8)}`;
      await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name) VALUES ($1, $2, $3)`, [userId, subject, `${firm} bidder (synthetic)`]);
      await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'MEMBER')`, [newId(), sale.organizationId, userId]);
      await db.owner.query(`INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role, bid_id) VALUES ($1, $2, $3, $4, 'BIDDER', $5)`, [newId(), sale.organizationId, sale.dealId, userId, bidId]);
      tokens[firm] = await token(subject, sale.auth0OrganizationId);
    }
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('the seller signs in at Intuit; the code is exchanged server side and the refresh token stays in the store', async () => {
    const path = `/v1/deals/${a.dealId}/verified-sources/quickbooks/start`;
    expect((await call('lead', 'POST', path, {})).status).toBe(403);
    const started = await call('seller', 'POST', path, {});
    expect(started.status, started.text).toBe(201);
    const url = new URL(started.body['authorizeUrl'] as string);
    expect(url.origin + url.pathname).toBe('https://appcenter.intuit.com/connect/oauth2');
    expect(url.searchParams.get('scope')).toBe('com.intuit.quickbooks.accounting');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.pactlab.test/settings/verified-sources/quickbooks/callback');
    const state = url.searchParams.get('state') ?? '';

    const callback = '/v1/verified-source-sign-ins/quickbooks/callback';
    // Someone else, a forged state, or a refused code: nothing is connected.
    expect((await call('otherSeller', 'POST', callback, { code: 'c', state, realmId: REALM })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', 'POST', callback, { code: 'c', state: `${state.split('.')[0]}.forged`, realmId: REALM })).body['code']).toBe('CONSENT_EXPIRED');
    expect((await call('seller', 'POST', callback, { code: 'bad-code', state, realmId: REALM })).body['code']).toBe('CONSENT_REFUSED');

    const done = await call('seller', 'POST', callback, { code: 'good-code', state, realmId: REALM });
    expect(done.status, done.text).toBe(201);
    expect(done.body['dealId']).toBe(a.dealId);
    sourceId = done.body['connectionId'] as string;
    const exchange = new URLSearchParams(intuitCalls.find((c) => c.body.includes('good-code'))?.body ?? '');
    expect(Object.fromEntries(exchange)).toEqual({ grant_type: 'authorization_code', code: 'good-code', redirect_uri: 'https://app.pactlab.test/settings/verified-sources/quickbooks/callback' });

    const row = await db.owner.query<{ mode: string; credential_ref: string; external_account_ref: string; config: unknown }>(`SELECT mode, credential_ref, external_account_ref, config FROM connections WHERE id = $1`, [sourceId]);
    expect(row.rows[0]).toMatchObject({ mode: 'LIVE', external_account_ref: REALM, credential_ref: `secretref:${a.organizationId}/${a.dealId}/verified-source/${sourceId}` });
    expect(JSON.parse(store.values.get(row.rows[0]!.credential_ref) ?? '{}')).toMatchObject({ refreshToken: expect.stringMatching(/^refresh-/) });
    // The token is nowhere a person can read it: not on the connection, the audit trail or the view.
    const listed = await call('seller', 'GET', `/v1/deals/${a.dealId}/verified-sources`);
    expect(listed.body).toMatchObject({ liveConsent: true, canManage: true });
    expect(listed.text).not.toMatch(/refresh-\d|access-\d/);
    const audit = await db.owner.query<{ text: string }>(`SELECT string_agg(action || ' ' || coalesce(target_id, ''), ' | ') AS text FROM audit_events WHERE deal_id = $1`, [a.dealId]);
    expect(audit.rows[0]?.text).not.toMatch(/refresh-\d|access-\d/);
    expect(audit.rows[0]?.text).toContain('verified_source.connected');

    // The first pull ran through the live transport: level 4, every record named by its Intuit response.
    const evidence = await db.owner.query<{ n: number; lo: number; restricted: boolean }>(`SELECT count(*)::int AS n, min(trust_level) AS lo, bool_and(visibility = 'SELLER_RESTRICTED') AS restricted FROM evidence_items WHERE connection_id = $1`, [sourceId]);
    expect(evidence.rows[0]).toMatchObject({ lo: 4, restricted: true });
    expect(Number(evidence.rows[0]?.n)).toBeGreaterThan(1000);
    const pulls = await db.owner.query<{ endpoint: string; request_id: string }>(`SELECT endpoint, request_id FROM provider_pulls WHERE connection_id = $1 LIMIT 1`, [sourceId]);
    expect(pulls.rows[0]?.endpoint).toContain(`/v3/company/${REALM}/`);
    expect(pulls.rows[0]?.request_id).toMatch(/^tid-/);
  });

  it('a pull after the access token lapsed refreshes it and keeps Intuit’s new refresh token', async () => {
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    const before = intuitCalls.length;
    const pulled = await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/pull`);
    expect(pulled.status, pulled.text).toBe(201);
    const refresh = intuitCalls.slice(before).find((c) => c.url === TOKEN_URL);
    expect(new URLSearchParams(refresh?.body ?? '').get('grant_type')).toBe('refresh_token');
    const ref = `secretref:${a.organizationId}/${a.dealId}/verified-source/${sourceId}`;
    expect(JSON.parse(store.values.get(ref) ?? '{}').refreshToken).toBe(`refresh-${before + 1}`);
  });

  it('letters are stored at first disclosure and never move', async () => {
    expect((await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/nda`, { signedOn: '2026-11-01' })).status).toBe(201);
    const first = await disclosure('lead', a.dealId, sourceId);
    expect(first.stage).toBe('NDA');
    const stored = await db.owner.query<{ record_key: string; letter: string }>(`SELECT record_key, letter FROM pseudonym_maps WHERE connection_id = $1 AND counterparty = 'PACT'`, [sourceId]);
    // Every customer has a letter, the ones shown included.
    expect(stored.rows.length).toBeGreaterThanOrEqual(first.customers.length);
    // Swap the two largest customers' stored letters: the view reads the map, not the current order.
    const letterOf = new Map(stored.rows.map((r) => [r.record_key, r.letter]));
    const [x, y] = first.customers.slice(0, 2).map((c) => ({ record_key: c.key, letter: letterOf.get(c.key)! }));
    await db.owner.query(`UPDATE pseudonym_maps SET letter = 'ZZ' WHERE connection_id = $1 AND record_key = $2`, [sourceId, x!.record_key]);
    await db.owner.query(`UPDATE pseudonym_maps SET letter = $3 WHERE connection_id = $1 AND record_key = $2`, [sourceId, y!.record_key, x!.letter]);
    await db.owner.query(`UPDATE pseudonym_maps SET letter = $3 WHERE connection_id = $1 AND record_key = $2`, [sourceId, x!.record_key, y!.letter]);
    const again = await disclosure('lead', a.dealId, sourceId);
    expect(again.customers.find((c) => c.key === x!.record_key)?.label).toBe(`Customer ${y!.letter}`);
    expect(again.customers.find((c) => c.key === y!.record_key)?.label).toBe(`Customer ${x!.letter}`);
    // Another pull adds nothing new to the map.
    await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/pull`);
    const after = await db.owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM pseudonym_maps WHERE connection_id = $1`, [sourceId]);
    expect(after.rows[0]?.n).toBe(stored.rows.length);
  });

  it('revoking revokes the grant at Intuit and destroys the credential', async () => {
    const ref = `secretref:${a.organizationId}/${a.dealId}/verified-source/${sourceId}`;
    const refreshToken = JSON.parse(store.values.get(ref) ?? '{}').refreshToken as string;
    const revoked = await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/revoke`);
    expect(revoked.status, revoked.text).toBe(201);
    expect(revoked.body['status']).toBe('REVOKED');
    expect(JSON.parse(intuitCalls.at(-1)?.body ?? '{}')).toEqual({ token: refreshToken });
    expect(store.values.has(ref)).toBe(false);
    expect((await call('seller', 'POST', `/v1/deals/${a.dealId}/verified-sources/${sourceId}/pull`)).body['code']).toBe('CONNECTION_REVOKED');
  });

  it('on a sale, each bid has its own stage, letters and releases; bidders never see each other', async () => {
    const connected = await call('saleLead', 'POST', `/v1/deals/${sale.dealId}/verified-sources/quickbooks`, { company: 'northwind-clean' });
    expect(connected.status, connected.text).toBe(201);
    saleSourceId = (connected.body as { id: string }).id;
    expect((await call('Alder', 'POST', `/v1/deals/${sale.dealId}/verified-sources/quickbooks`, { company: 'northwind-clean' })).status).toBe(403);

    // Before any NDA: both bids at the teaser.
    const teaser = await disclosure('Alder', sale.dealId, saleSourceId);
    expect(teaser).toMatchObject({ stage: 'TEASER', viewer: 'BIDDER', bidId: bids['Alder'], customers: [] });
    // Alder accepts the NDA: Alder sees pseudonyms; Birch is still at the teaser.
    await db.owner.query(`UPDATE bids SET nda_accepted_at = '2026-11-20T00:00:00Z' WHERE id = $1`, [bids['Alder']]);
    const alder = await disclosure('Alder', sale.dealId, saleSourceId);
    expect(alder.stage).toBe('NDA');
    expect(alder.customers[0]).toMatchObject({ label: 'Customer A', name: null });
    expect((await disclosure('Birch', sale.dealId, saleSourceId)).stage).toBe('TEASER');
    const maps = await db.owner.query<{ counterparty: string }>(`SELECT DISTINCT counterparty FROM pseudonym_maps WHERE connection_id = $1`, [saleSourceId]);
    expect(maps.rows.map((r) => r.counterparty)).toEqual([bids['Alder']]);

    // A release on a sale names its bid; and it counts only once that bid is at LOI.
    expect((await call('saleLead', 'POST', `/v1/deals/${sale.dealId}/verified-sources/${saleSourceId}/releases`, { scope: 'ALL' })).body['code']).toBe('BID_REQUIRED');
    expect((await call('Alder', 'POST', `/v1/deals/${sale.dealId}/verified-sources/${saleSourceId}/releases`, { scope: 'ALL', bidId: bids['Alder'] })).status).toBe(403);
    expect((await call('saleLead', 'POST', `/v1/deals/${sale.dealId}/verified-sources/${saleSourceId}/releases`, { scope: 'ALL', bidId: bids['Alder'] })).status).toBe(201);
    expect((await disclosure('Alder', sale.dealId, saleSourceId)).customers.every((c) => c.name === null)).toBe(true);

    // Alder wins and the letter is countersigned: Alder at LOI, names released to Alder; Birch none.
    await db.owner.query(`UPDATE bids SET status = 'WON', nda_accepted_at = '2026-11-20T00:00:00Z' WHERE id = $1`, [bids['Alder']]);
    await db.owner.query(`UPDATE bids SET nda_accepted_at = '2026-11-21T00:00:00Z' WHERE id = $1`, [bids['Birch']]);
    await db.owner.query(`SET session_replication_role = replica`);
    try {
      await db.owner.query(
        `INSERT INTO loi_versions (id, organization_id, deal_id, batch_id, version, status, fields, created_by, sent_at, countersigned_at, exclusivity_ends_at)
         VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 1, 'COUNTERSIGNED', '{}'::jsonb, $3, '2026-11-24T00:00:00Z', '2026-11-25T00:00:00Z', '2027-01-25T00:00:00Z')`,
        [sale.organizationId, sale.dealId, sale.userId],
      );
    } finally {
      await db.owner.query(`SET session_replication_role = DEFAULT`);
    }
    const won = await disclosure('Alder', sale.dealId, saleSourceId);
    expect(won.stage).toBe('LOI');
    expect(won.customers.every((c) => c.name?.endsWith('(synthetic)'))).toBe(true);
    const birch = await disclosure('Birch', sale.dealId, saleSourceId);
    expect(birch.stage).toBe('NDA');
    expect(JSON.stringify(birch)).not.toContain('(synthetic)');
    expect(birch.counterparties).toEqual([]);

    // The seller sees each bid's stage, and can preview a bid's view.
    const own = await disclosure('saleLead', sale.dealId, saleSourceId);
    expect(own.viewer).toBe('SELLER');
    expect(Object.fromEntries(own.counterparties.map((c) => [c.bidId, c.stage]))).toEqual({ [bids['Alder']!]: 'LOI', [bids['Birch']!]: 'NDA' });
    const preview = await disclosure('saleLead', sale.dealId, saleSourceId, `?bidId=${bids['Birch']}`);
    expect(preview.customers.every((c) => c.name === null)).toBe(true);
    // A bidder cannot read another bid's view, or the seller's release log.
    const leaked = await call('Birch', 'GET', `/v1/deals/${sale.dealId}/verified-sources/${saleSourceId}/disclosure?bidId=${bids['Alder']}`);
    expect(leaked.status).toBe(200);
    expect((leaked.body as unknown as Disclosure).bidId).toBe(bids['Birch']);

    // Forensics on a sale run on the seller's own side.
    expect((await call('Alder', 'POST', `/v1/deals/${sale.dealId}/verified-sources/${saleSourceId}/forensics`)).status).toBe(403);
    expect((await call('saleLead', 'POST', `/v1/deals/${sale.dealId}/verified-sources/${saleSourceId}/forensics`)).status).toBe(201);
  });
});
