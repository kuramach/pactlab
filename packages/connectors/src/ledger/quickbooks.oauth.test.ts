import { describe, expect, it } from 'vitest';
import type { SecretStore } from '../credentials';
import { QuickBooksError } from './quickbooks';
import { INTUIT_DISCOVERY_URLS, QuickBooksOAuth, quickBooksAccessToken, storedQuickBooksRefreshToken } from './quickbooks.oauth';

const DISCOVERY = {
  authorization_endpoint: 'https://appcenter.intuit.com/connect/oauth2',
  token_endpoint: 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',
  revocation_endpoint: 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke',
};

function intuit(overrides: { discovery?: Record<string, unknown>; token?: (body: URLSearchParams) => Response } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === INTUIT_DISCOVERY_URLS.sandbox || url === INTUIT_DISCOVERY_URLS.production) return Response.json(overrides.discovery ?? DISCOVERY);
    if (url === DISCOVERY.token_endpoint) {
      const body = new URLSearchParams(String(init.body));
      return overrides.token?.(body) ?? Response.json({ access_token: `at-${body.get('grant_type')}`, refresh_token: 'rt-2', expires_in: 3600, x_refresh_token_expires_in: 8_640_000, token_type: 'bearer' });
    }
    if (url === DISCOVERY.revocation_endpoint) return new Response(null, { status: 200 });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  return { calls, client: new QuickBooksOAuth({ clientId: 'cid', clientSecret: 'csecret', environment: 'sandbox', fetch: fetcher, now: () => 1_000_000 }) };
}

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
}

describe('QuickBooks consent', () => {
  it('reads Intuit endpoints from the discovery document and asks only for the accounting scope', async () => {
    const { client, calls } = intuit();
    const url = new URL(await client.authorizeUrl('https://app.example/settings/verified-sources/quickbooks/callback', 'signed.state'));
    expect(url.origin + url.pathname).toBe(DISCOVERY.authorization_endpoint);
    expect(Object.fromEntries(url.searchParams)).toEqual({ client_id: 'cid', response_type: 'code', scope: 'com.intuit.quickbooks.accounting', redirect_uri: 'https://app.example/settings/verified-sources/quickbooks/callback', state: 'signed.state' });
    expect(calls[0]?.url).toBe(INTUIT_DISCOVERY_URLS.sandbox);
    expect(calls[0]?.init.redirect).toBe('manual');
  });

  it('refuses a discovery document naming a host outside Intuit', async () => {
    const { client } = intuit({ discovery: { ...DISCOVERY, token_endpoint: 'https://evil.example/token' } });
    await expect(client.exchangeCode('c', 'https://app.example/cb')).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
  });

  it('exchanges the code with Basic auth and a form body, and keeps the expiries', async () => {
    const { client, calls } = intuit();
    const tokens = await client.exchangeCode('the-code', 'https://app.example/cb');
    expect(tokens).toEqual({ accessToken: 'at-authorization_code', refreshToken: 'rt-2', expiresAt: 1_000_000 + 3_600_000, refreshExpiresAt: 1_000_000 + 8_640_000_000 });
    const call = calls.find((c) => c.url === DISCOVERY.token_endpoint);
    expect((call?.init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('cid:csecret').toString('base64')}`);
    expect(Object.fromEntries(new URLSearchParams(String(call?.init.body)))).toEqual({ grant_type: 'authorization_code', code: 'the-code', redirect_uri: 'https://app.example/cb' });
  });

  it('reads a refused grant as REVOKED', async () => {
    const { client } = intuit({ token: () => Response.json({ error: 'invalid_grant' }, { status: 400 }) });
    await expect(client.exchangeCode('c', 'https://app.example/cb')).rejects.toMatchObject({ reason: 'REVOKED' });
  });

  it('revokes at the discovered revocation endpoint', async () => {
    const { client, calls } = intuit();
    expect(await client.revoke('rt-1')).toBe(true);
    expect(calls.at(-1)?.url).toBe(DISCOVERY.revocation_endpoint);
    expect(JSON.parse(String(calls.at(-1)?.init.body))).toEqual({ token: 'rt-1' });
  });
});

describe('access tokens at pull time', () => {
  it('uses the stored token while it is fresh, then refreshes and keeps the newest refresh token', async () => {
    const { client } = intuit();
    const store = new MemoryStore();
    await store.put('secretref:o/d/verified-source/c', JSON.stringify({ accessToken: 'at-1', refreshToken: 'rt-1', expiresAt: 10_000_000, refreshExpiresAt: null }));
    let clock = 1_000_000;
    const token = quickBooksAccessToken(client, store, 'secretref:o/d/verified-source/c', () => clock);
    expect(await token()).toBe('at-1');
    clock = 9_990_000;
    expect(await token()).toBe('at-refresh_token');
    expect(JSON.parse(store.values.get('secretref:o/d/verified-source/c') ?? '{}')).toMatchObject({ refreshToken: 'rt-2' });
    expect(await storedQuickBooksRefreshToken(store, 'secretref:o/d/verified-source/c')).toBe('rt-2');
  });

  it('fails as UNAUTHORIZED when nothing is stored or the refresh is refused', async () => {
    const { client } = intuit({ token: () => Response.json({ error: 'invalid_grant' }, { status: 400 }) });
    const store = new MemoryStore();
    await expect(quickBooksAccessToken(client, store, 'secretref:none')()).rejects.toBeInstanceOf(QuickBooksError);
    await store.put('secretref:x', JSON.stringify({ accessToken: 'a', refreshToken: 'r', expiresAt: 0, refreshExpiresAt: null }));
    await expect(quickBooksAccessToken(client, store, 'secretref:x', () => 1)()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
