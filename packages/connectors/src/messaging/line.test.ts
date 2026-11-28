import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FixtureLine } from './fixture.adapter';
import { LineApi, parseLineWebhook, verifyLineSignature } from './line.adapter';
import { ChannelSendError } from './types';

type Call = { url: string; init: RequestInit };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const recorder = (calls: Call[], answer: (url: string) => Response) =>
  (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer(url);
  }) as unknown as typeof fetch;

// Synthetic ids only: a LINE user id is personal data and never appears in a fixture as a real one.
const USER = `U${'0'.repeat(31)}1`;
const options = { channelAccessToken: 'line-token', channelSecret: 'line-secret', loginChannelId: '1234567890', loginChannelSecret: 'login-secret', basicId: '@pactlab' };

describe('LINE adapter (T-182)', () => {
  it('builds the LINE Login URL with PKCE, the nonce and the add-friend prompt', () => {
    const url = new URL(new LineApi(options).loginUrl({ state: 's1', nonce: 'n1', codeChallenge: 'c1', redirectUri: 'https://app.pactlab.ai/settings/profile/line' }));
    expect(url.origin + url.pathname).toBe('https://access.line.me/oauth2/v2.1/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: '1234567890',
      redirect_uri: 'https://app.pactlab.ai/settings/profile/line',
      state: 's1',
      scope: 'profile openid',
      nonce: 'n1',
      bot_prompt: 'aggressive',
      code_challenge: 'c1',
      code_challenge_method: 'S256',
    });
    expect(new LineApi(options).friendUrl).toBe('https://line.me/R/ti/p/%40pactlab');
  });

  it('completes the login: token, verified ID token, then friendship status', async () => {
    const calls: Call[] = [];
    const api = new LineApi({
      ...options,
      fetch: recorder(calls, (url) =>
        url.endsWith('/token') ? reply(200, { access_token: 'at', id_token: 'idt', token_type: 'Bearer' }) : url.endsWith('/verify') ? reply(200, { sub: USER, aud: '1234567890', nonce: 'n1' }) : reply(200, { friendFlag: true }),
      ),
    });
    expect(await api.completeLogin({ code: 'c', codeVerifier: 'v', nonce: 'n1', redirectUri: 'https://app.pactlab.ai/r' })).toEqual({ userId: USER, friend: true });
    expect(calls.map((call) => call.url)).toEqual(['https://api.line.me/oauth2/v2.1/token', 'https://api.line.me/oauth2/v2.1/verify', 'https://api.line.me/friendship/v1/status']);
    expect(Object.fromEntries(new URLSearchParams(String(calls[0]?.init.body)))).toEqual({ grant_type: 'authorization_code', code: 'c', redirect_uri: 'https://app.pactlab.ai/r', client_id: '1234567890', client_secret: 'login-secret', code_verifier: 'v' });
    expect(Object.fromEntries(new URLSearchParams(String(calls[1]?.init.body)))).toEqual({ id_token: 'idt', client_id: '1234567890', nonce: 'n1' });
    expect((calls[2]?.init.headers as Record<string, string>).authorization).toBe('Bearer at');
  });

  it('refuses an ID token for another channel or another nonce', async () => {
    const api = (claims: unknown) =>
      new LineApi({ ...options, fetch: recorder([], (url) => (url.endsWith('/token') ? reply(200, { access_token: 'at', id_token: 'idt' }) : url.endsWith('/verify') ? reply(200, claims) : reply(200, { friendFlag: true }))) });
    await expect(api({ sub: USER, aud: '999', nonce: 'n1' }).completeLogin({ code: 'c', codeVerifier: 'v', nonce: 'n1', redirectUri: 'r' })).rejects.toBeInstanceOf(ChannelSendError);
    await expect(api({ sub: USER, aud: '1234567890', nonce: 'other' }).completeLogin({ code: 'c', codeVerifier: 'v', nonce: 'n1', redirectUri: 'r' })).rejects.toBeInstanceOf(ChannelSendError);
  });

  it('pushes one text bubble with the retry key, and reports the monthly limit by class only', async () => {
    const calls: Call[] = [];
    await new LineApi({ ...options, fetch: recorder(calls, () => reply(200, { sentMessages: [] })) }).push(USER, 'Pactlab: hello', '123e4567-e89b-12d3-a456-426614174000');
    expect(calls[0]?.url).toBe('https://api.line.me/v2/bot/message/push');
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer line-token');
    expect(headers['x-line-retry-key']).toBe('123e4567-e89b-12d3-a456-426614174000');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ to: USER, messages: [{ type: 'text', text: 'Pactlab: hello' }] });

    const limited = new LineApi({ ...options, fetch: recorder([], () => reply(429, { message: 'You have reached your monthly limit.' })) });
    await expect(limited.push(USER, 'x', 'k')).rejects.toMatchObject({ errorClass: 'LineMonthlyLimit' });
    const refused = new LineApi({ ...options, fetch: recorder([], () => reply(400, { message: `Failed to send messages to ${USER}` })) });
    const error = await refused.push(USER, 'x', 'k').catch((e: unknown) => e);
    expect((error as Error).message).toBe('Line400');
    // A retried push whose key was already accepted went out once: not an error.
    await new LineApi({ ...options, fetch: recorder([], () => reply(409, { message: 'The retry key is already accepted' })) }).push(USER, 'x', 'k');
  });

  it('reads the month allowance and its use', async () => {
    const calls: Call[] = [];
    const api = new LineApi({ ...options, fetch: recorder(calls, (url) => (url.endsWith('/consumption') ? reply(200, { totalUsage: 150 }) : reply(200, { type: 'limited', value: 200 }))) });
    expect(await api.quota()).toEqual({ limit: 200, used: 150 });
    expect(calls.map((call) => call.url).sort()).toEqual(['https://api.line.me/v2/bot/message/quota', 'https://api.line.me/v2/bot/message/quota/consumption']);
    const unlimited = new LineApi({ ...options, fetch: recorder([], (url) => (url.endsWith('/consumption') ? reply(200, { totalUsage: 3 }) : reply(200, { type: 'none' }))) });
    expect(await unlimited.quota()).toEqual({ limit: null, used: 3 });
  });

  it('verifies x-line-signature over the raw body, and refuses anything else', () => {
    const body = Buffer.from('{"destination":"U0","events":[]}');
    const signature = createHmac('sha256', 'line-secret').update(body).digest('base64');
    expect(new LineApi(options).verifySignature(body, new Headers({ 'X-Line-Signature': signature }))).toBe(true);
    expect(verifyLineSignature('line-secret', Buffer.from('{}'), signature)).toBe(false);
    expect(verifyLineSignature('other-secret', body, signature)).toBe(false);
    expect(verifyLineSignature('line-secret', body, null)).toBe(false);
    expect(verifyLineSignature('line-secret', body, 'not base64!')).toBe(false);
  });

  it('reads follow and unfollow from people only', () => {
    const event = (type: string, source: unknown) => ({ type, mode: 'active', timestamp: 1, webhookEventId: '01H', deliveryContext: { isRedelivery: false }, source });
    const body = Buffer.from(
      JSON.stringify({
        destination: `U${'f'.repeat(32)}`,
        events: [event('follow', { type: 'user', userId: USER }), event('unfollow', { type: 'user', userId: USER }), event('follow', { type: 'group', groupId: 'C1' }), event('message', { type: 'user', userId: USER }), event('follow', { type: 'user', userId: 'not-an-id' })],
      }),
    );
    expect(parseLineWebhook(body)).toEqual([{ kind: 'FOLLOW', userId: USER }, { kind: 'UNFOLLOW', userId: USER }, { kind: 'IGNORED' }, { kind: 'IGNORED' }, { kind: 'IGNORED' }]);
    expect(parseLineWebhook(Buffer.from('{"destination":"U1","events":[]}'))).toEqual([]);
    expect(parseLineWebhook(Buffer.from('nope'))).toEqual([]);
  });

  it('refuses a misconfigured account at start', () => {
    expect(() => new LineApi({ ...options, basicId: 'pactlab' })).toThrow(/@/);
    expect(() => new LineApi({ ...options, loginChannelId: 'abc' })).toThrow(/digits/);
  });
});

describe('fixture LINE (T-182)', () => {
  it('delivers only to friends, counts the allowance, and stops at it', async () => {
    const line = new FixtureLine();
    line.friends.add(USER);
    line.limit = 1;
    await line.push(USER, 'Pactlab: one', 'k1');
    await line.push(USER, 'Pactlab: one again', 'k1');
    expect(line.outbox).toHaveLength(1);
    expect(line.outbox[0]).toMatchObject({ sender: 'Pactlab', payload: { to: USER, messages: [{ type: 'text', text: 'Pactlab: one' }] } });
    await expect(line.push(USER, 'Pactlab: two', 'k2')).rejects.toMatchObject({ errorClass: 'LineMonthlyLimit' });
    line.limit = null;
    line.friends.delete(USER);
    await line.push(USER, 'Pactlab: three', 'k3');
    expect(line.outbox).toHaveLength(1);
  });
});
