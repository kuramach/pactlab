import { createHmac, timingSafeEqual } from 'node:crypto';
import { ChannelSendError, type LineChannel, type LineEvent, type LineLoginResult, type LineQuota } from './types';

/**
 * LINE (T-182, ADR 0069), verified against developers.line.biz and LINE's OpenAPI specs
 * (github.com/line/line-openapi, messaging-api.yml and webhook.yml) on 2026-11-28:
 *
 * - LINE Login v2.1: `https://access.line.me/oauth2/v2.1/authorize` (response_type=code, client_id,
 *   redirect_uri, state, scope `profile openid`, nonce, bot_prompt, code_challenge with S256);
 *   `POST https://api.line.me/oauth2/v2.1/token` (form, grant_type=authorization_code, code_verifier);
 *   `POST https://api.line.me/oauth2/v2.1/verify` (id_token, client_id, nonce) → `sub`;
 *   `GET https://api.line.me/friendship/v1/status` with the Login access token → `friendFlag`.
 * - Messaging API: `POST https://api.line.me/v2/bot/message/push` ({ to, messages }, at most 5),
 *   `Authorization: Bearer <channel access token>`, `X-Line-Retry-Key` (a UUID, 24 hours); a 429 with
 *   "You have reached your monthly limit." when the plan's allowance is used up.
 * - Webhook: `x-line-signature` = base64 HMAC-SHA256 of the raw body with the channel secret;
 *   `{ destination, events[] }` (events may be empty, to check the URL); `follow` and `unfollow` events
 *   carry `source: { type: 'user', userId }`; `unfollow` means the person blocked the account.
 * - Quota: `GET /v2/bot/message/quota` → `{ type: none | limited, value }`;
 *   `GET /v2/bot/message/quota/consumption` → `{ totalUsage }`.
 *
 * Provider texts are never echoed: they may name the user.
 */
export interface LineOptions {
  /** The Messaging API channel. */
  readonly channelAccessToken: string;
  readonly channelSecret: string;
  /** The LINE Login channel, linked to the official account under the same provider. */
  readonly loginChannelId: string;
  readonly loginChannelSecret: string;
  /** The official account's basic id (`@…`), for the add-friend link. */
  readonly basicId: string;
  readonly fetch?: typeof fetch;
}

/** A LINE user id: `U` and 32 hex digits (webhook.yml, the `destination` pattern; user ids share it). */
export const LINE_USER_ID = /^U[0-9a-f]{32}$/;

export class LineApi implements LineChannel {
  readonly name = 'LINE' as const;
  readonly friendUrl: string;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: LineOptions) {
    if (!/^@[a-z0-9._-]{2,40}$/i.test(options.basicId)) throw new Error('LINE_BASIC_ID must be the official account id, starting with @');
    if (!/^\d{5,20}$/.test(options.loginChannelId)) throw new Error('LINE_LOGIN_CHANNEL_ID must be the channel id (digits)');
    this.friendUrl = `https://line.me/R/ti/p/${encodeURIComponent(options.basicId)}`;
    this.fetcher = options.fetch ?? fetch;
  }

  loginUrl(input: { state: string; nonce: string; codeChallenge: string; redirectUri: string }): string {
    return lineLoginUrl(this.options.loginChannelId, input);
  }

  private async request(url: string, init: RequestInit, provider: string): Promise<Response> {
    try {
      return await this.fetcher(url, { ...init, redirect: 'manual' });
    } catch {
      throw new ChannelSendError(`${provider}Unreachable`);
    }
  }

  async completeLogin(input: { code: string; codeVerifier: string; nonce: string; redirectUri: string }): Promise<LineLoginResult> {
    const form = (fields: Record<string, string>) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
    const token = await this.request(
      'https://api.line.me/oauth2/v2.1/token',
      form({ grant_type: 'authorization_code', code: input.code, redirect_uri: input.redirectUri, client_id: this.options.loginChannelId, client_secret: this.options.loginChannelSecret, code_verifier: input.codeVerifier }),
      'LineLogin',
    );
    const tokens = (await token.json().catch(() => null)) as { access_token?: unknown; id_token?: unknown } | null;
    if (!token.ok || typeof tokens?.access_token !== 'string' || typeof tokens.id_token !== 'string') throw new ChannelSendError(`LineLogin${token.status}`);
    const verify = await this.request('https://api.line.me/oauth2/v2.1/verify', form({ id_token: tokens.id_token, client_id: this.options.loginChannelId, nonce: input.nonce }), 'LineLogin');
    const claims = (await verify.json().catch(() => null)) as { sub?: unknown; aud?: unknown; nonce?: unknown } | null;
    const userId = typeof claims?.sub === 'string' ? claims.sub : '';
    // The verify endpoint checks signature, expiry and the nonce; the audience and the nonce are checked again here.
    if (!verify.ok || !LINE_USER_ID.test(userId) || claims?.aud !== this.options.loginChannelId || claims.nonce !== input.nonce) throw new ChannelSendError(`LineVerify${verify.status}`);
    const friendship = await this.request('https://api.line.me/friendship/v1/status', { method: 'GET', headers: { authorization: `Bearer ${tokens.access_token}` } }, 'LineFriendship');
    const status = (await friendship.json().catch(() => null)) as { friendFlag?: unknown } | null;
    if (!friendship.ok) throw new ChannelSendError(`LineFriendship${friendship.status}`);
    return { userId, friend: status?.friendFlag === true };
  }

  async push(userId: string, text: string, retryKey: string): Promise<void> {
    if (!LINE_USER_ID.test(userId)) throw new ChannelSendError('LineInvalidUser', true);
    const response = await this.request(
      'https://api.line.me/v2/bot/message/push',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.options.channelAccessToken}`, 'x-line-retry-key': retryKey },
        body: JSON.stringify({ to: userId, messages: [{ type: 'text', text }] }),
      },
      'Line',
    );
    // 409: this retry key was already accepted, so the message went out once already.
    if (response.ok || response.status === 409) return;
    const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
    if (response.status === 429 && typeof body?.message === 'string' && /monthly limit|free messages|additional messages/i.test(body.message)) throw new ChannelSendError('LineMonthlyLimit');
    throw new ChannelSendError(`Line${response.status}`);
  }

  verifySignature(rawBody: Uint8Array, headers: Headers): boolean {
    return verifyLineSignature(this.options.channelSecret, rawBody, headers.get('x-line-signature'));
  }

  parseWebhook(rawBody: Uint8Array): LineEvent[] {
    return parseLineWebhook(rawBody);
  }

  async quota(): Promise<LineQuota> {
    const get = (path: string) => this.request(`https://api.line.me${path}`, { method: 'GET', headers: { authorization: `Bearer ${this.options.channelAccessToken}` } }, 'LineQuota');
    const [target, consumption] = await Promise.all([get('/v2/bot/message/quota'), get('/v2/bot/message/quota/consumption')]);
    const limit = (await target.json().catch(() => null)) as { type?: unknown; value?: unknown } | null;
    const usage = (await consumption.json().catch(() => null)) as { totalUsage?: unknown } | null;
    if (!target.ok || !consumption.ok || typeof usage?.totalUsage !== 'number') throw new ChannelSendError(`LineQuota${target.ok ? consumption.status : target.status}`);
    return { limit: limit?.type === 'limited' && typeof limit.value === 'number' ? limit.value : null, used: usage.totalUsage };
  }
}

/** Shared by the live and fixture adapters. */
export function lineLoginUrl(channelId: string, input: { state: string; nonce: string; codeChallenge: string; redirectUri: string }, base = 'https://access.line.me/oauth2/v2.1/authorize'): string {
  const url = new URL(base);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', channelId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('state', input.state);
  url.searchParams.set('scope', 'profile openid');
  url.searchParams.set('nonce', input.nonce);
  // A separate add-friend screen after consent: push messages reach only friends.
  url.searchParams.set('bot_prompt', 'aggressive');
  url.searchParams.set('code_challenge', input.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export function verifyLineSignature(channelSecret: string, rawBody: Uint8Array, signature: string | null): boolean {
  if (!signature || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) return false;
  const expected = createHmac('sha256', channelSecret).update(rawBody).digest();
  const given = Buffer.from(signature, 'base64');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** A webhook body reduced to follow and unfollow from one person (`source.type === 'user'`); everything else is ignored. */
export function parseLineWebhook(rawBody: Uint8Array): LineEvent[] {
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(rawBody).toString('utf8'));
  } catch {
    return [];
  }
  const events = (body as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return [];
  return events.slice(0, 100).map((event: unknown): LineEvent => {
    const value = event as { type?: unknown; mode?: unknown; source?: { type?: unknown; userId?: unknown } } | null;
    const userId = value?.source?.type === 'user' && typeof value.source.userId === 'string' && LINE_USER_ID.test(value.source.userId) ? value.source.userId : null;
    if (!userId) return { kind: 'IGNORED' };
    // A standby channel (another module holds the chat) still reports follows and blocks; both are acted on.
    if (value?.type === 'follow') return { kind: 'FOLLOW', userId };
    if (value?.type === 'unfollow') return { kind: 'UNFOLLOW', userId };
    return { kind: 'IGNORED' };
  });
}
