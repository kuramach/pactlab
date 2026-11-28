import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { Writable } from 'node:stream';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { ClaudeGateway } from '@pactlab/ai';
import { FixtureLine } from '@pactlab/connectors';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import { ALERT_FOLD_MINUTES, CHANNEL_PREFIX, CHANNEL_SENDER, newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';
import { NotificationDispatcher } from '../notifications/notification-dispatcher';
import { FixtureIdentityEmails } from './auth0-userinfo';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
const SECRET = 'line-test-secret-at-least-32-characters-long';
const LINE_SECRET = 'fixture-line-secret';
// Synthetic LINE user ids (`U` + 32 hex digits); never real ones.
const LEAD_LINE = `U${'1'.repeat(31)}a`;
const MEMBER_LINE = `U${'2'.repeat(31)}b`;

class RecordingSender implements EmailSender {
  readonly name = 'recording';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
  to(address: string) {
    return this.sent.filter((message) => message.to === address);
  }
}

class RecordingGateway implements ClaudeGateway {
  readonly calls: unknown[] = [];
  invoke(...args: unknown[]): never {
    this.calls.push(args);
    throw new Error('no model calls in contact flows');
  }
}

type Profile = { channels: { id: string; kind: string; label: string }[]; available: { line: boolean }; line: { waitingForFriend: boolean; friendUrl: string | null } };

/**
 * T-182 acceptance, with the fixture LINE account: Connect LINE signs in with LINE Login, the person adds
 * the account as a friend, and a content-free test message arrives in English and Japanese. "Act now"
 * items reach LINE with nothing about the pact in the payload. At the month's allowance nothing more goes
 * on LINE, the email still goes, and the operator console says the allowance is reached. A webhook with
 * a bad signature is refused; `unfollow` disconnects at once and nothing more is sent. No LINE user id
 * reaches a log line or the AI gateway.
 */
describe('LINE (T-182)', () => {
  let round = 0;
  const nextRound = () => new Date(Date.now() + ++round * (ALERT_FOLD_MINUTES + 1) * 60_000);
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let off: NestFastifyApplication;
  let a: SyntheticTenant;
  let dealName = '';
  let key: CryptoKey;
  let dispatcher: NotificationDispatcher;
  let member: Awaited<ReturnType<typeof addSyntheticDealMember>>;
  const sender = new RecordingSender();
  const gateway = new RecordingGateway();
  const identities = new FixtureIdentityEmails();
  const line = new FixtureLine(LINE_SECRET);
  const logLines: string[] = [];
  const tokens: Record<string, string> = {};

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown, on = app) {
    const response = await on.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]!}`, ...(payload ? { 'content-type': 'application/json' } : {}) }, ...(payload ? { payload: JSON.stringify(payload) } : {}) });
    return { status: response.statusCode, body: response.json() as Record<string, unknown> };
  }
  const profile = async (who: string) => (await call(who, 'GET', '/v1/me/contact')).body as unknown as Profile;
  const lineChannel = async (who: string) => (await profile(who)).channels.find((channel) => channel.kind === 'LINE');

  /** Connect LINE: the login URL, and the state LINE Login would hand back. */
  async function startLogin(who: string): Promise<{ url: URL; state: string }> {
    const started = await call(who, 'POST', '/v1/me/contact/line', {});
    expect(started.status).toBe(200);
    const url = new URL(String(started.body['url']));
    return { url, state: url.searchParams.get('state') ?? '' };
  }

  async function webhook(events: unknown[], secret = LINE_SECRET) {
    const payload = JSON.stringify({ destination: `U${'f'.repeat(32)}`, events });
    const signature = createHmac('sha256', secret).update(payload).digest('base64');
    return app.inject({ method: 'POST', url: '/v1/webhooks/line', headers: { 'content-type': 'application/json', 'x-line-signature': signature }, payload });
  }
  const event = (type: 'follow' | 'unfollow', userId: string) => ({
    type,
    mode: 'active',
    timestamp: Date.now(),
    webhookEventId: newId(),
    deliveryContext: { isRedelivery: false },
    source: { type: 'user', userId },
    ...(type === 'follow' ? { replyToken: 'r', follow: { isUnblocked: false } } : {}),
  });

  async function actNowFor(userId: string) {
    const id = newId();
    await db.owner.query(
      `INSERT INTO notification_events (id, organization_id, deal_id, type, urgency, dedupe_key, link_path, visibility) VALUES ($1, $2, $3, 'TERMS_PROPOSED', 'ACT_NOW', $4, $5, 'SHARED')`,
      [id, a.organizationId, a.dealId, `t182-${id}`, `/deals/${a.dealId}/terms`],
    );
    await db.owner.query(`INSERT INTO notifications (id, organization_id, deal_id, event_id, user_id, urgency, visibility) VALUES ($1, $2, $3, $4, $5, 'ACT_NOW', 'SHARED')`, [newId(), a.organizationId, a.dealId, id, userId]);
  }

  /** Nothing about the pact in what LINE is given: not its name, id or link. */
  function expectContentFree(text: string) {
    expect(text.startsWith(`${CHANNEL_PREFIX} `)).toBe(true);
    expect(text).not.toContain(dealName);
    expect(text).not.toContain(a.dealId);
    expect(text).not.toContain('/deals/');
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Line');
    member = await addSyntheticDealMember(db.owner, a, 'ANALYST');
    dealName = (await db.owner.query<{ name: string }>(`SELECT name FROM deals WHERE id = $1`, [a.dealId])).rows[0]?.name ?? '';
    expect(dealName.length).toBeGreaterThan(0);
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [a.userId]);
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    const deps = {
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'debug', destination: new Writable({ write: (chunk: Buffer, _encoding, done) => { logLines.push(chunk.toString('utf8')); done(); } }) }),
      documents: { gateway },
      emailLogin: { tokenSecret: SECRET, emailSender: sender },
    };
    // LINE itself sets no limit here, so Pactlab's own cap (2 this month) is what stops sends.
    line.limit = null;
    app = await createApp({ ...deps, contacts: { identityEmails: identities, line, lineMonthlyCap: 2 } });
    await app.init();
    off = await createApp(deps);
    await off.init();
    dispatcher = app.get(NotificationDispatcher);
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    tokens['member'] = await token(member.subject, a.auth0OrganizationId);
    identities.set(tokens['lead']!, { email: 'lead@line.test', emailVerified: true });
    identities.set(tokens['member']!, { email: 'member@line.test', emailVerified: true });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await off?.close();
    await db?.stop();
  });

  it('is off by default', async () => {
    expect((await call('lead', 'GET', '/v1/me/contact', undefined, off)).body).toMatchObject({ available: { line: false }, line: { waitingForFriend: false, friendUrl: null } });
    expect((await call('lead', 'POST', '/v1/me/contact/line', {}, off)).body).toMatchObject({ code: 'LINE_OFF' });
    expect((await off.inject({ method: 'POST', url: '/v1/webhooks/line', headers: { 'content-type': 'application/json' }, payload: '{"events":[]}' })).statusCode).toBe(404);
  });

  it('connects through LINE Login, then the friend step, and only after both', async () => {
    const { url, state } = await startLogin('lead');
    expect(url.searchParams.get('bot_prompt')).toBe('aggressive');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toMatch(/\/settings\/profile\/line$/);
    line.logins.set('code-lead', LEAD_LINE);
    const back = await call('lead', 'POST', '/v1/me/contact/line/callback', { code: 'code-lead', state });
    expect(back.body).toEqual({ status: 'ADD_FRIEND', friendUrl: line.friendUrl });
    // Signed in with LINE, not yet a friend: no link.
    expect(await profile('lead')).toMatchObject({ available: { line: true }, line: { waitingForFriend: true } });
    expect(await lineChannel('lead')).toBeUndefined();
    // The same state works once.
    line.logins.set('code-lead-2', LEAD_LINE);
    expect((await call('lead', 'POST', '/v1/me/contact/line/callback', { code: 'code-lead-2', state })).body).toMatchObject({ code: 'LINK_EXPIRED' });

    line.friends.add(LEAD_LINE);
    expect((await webhook([event('follow', LEAD_LINE)])).statusCode).toBe(200);
    expect(await lineChannel('lead')).toMatchObject({ kind: 'LINE', label: 'Connected' });
    expect((await profile('lead')).line.waitingForFriend).toBe(false);
  });

  it('links at once when the person is a friend already, and never with another person’s state', async () => {
    const { state } = await startLogin('lead');
    line.logins.set('code-member', MEMBER_LINE);
    line.friends.add(MEMBER_LINE);
    expect((await call('member', 'POST', '/v1/me/contact/line/callback', { code: 'code-member', state })).body).toMatchObject({ code: 'LINK_EXPIRED' });
    const own = await startLogin('member');
    line.logins.set('code-member', MEMBER_LINE);
    expect((await call('member', 'POST', '/v1/me/contact/line/callback', { code: 'code-member', state: own.state })).body).toMatchObject({ status: 'LINKED' });
    expect(await lineChannel('member')).toBeDefined();
  });

  it('refuses a webhook with a bad signature, and changes nothing', async () => {
    const refused = await webhook([event('unfollow', LEAD_LINE)], 'not-the-channel-secret');
    expect(refused.statusCode).toBe(403);
    const unsigned = await app.inject({ method: 'POST', url: '/v1/webhooks/line', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ events: [event('unfollow', LEAD_LINE)] }) });
    expect(unsigned.statusCode).toBe(403);
    expect(await lineChannel('lead')).toBeDefined();
    // LINE's empty verification request is answered 200.
    expect((await webhook([])).statusCode).toBe(200);
  });

  it('sends a content-free test message in English and Japanese, as Pactlab', async () => {
    const channel = await lineChannel('lead');
    expect((await call('lead', 'POST', `/v1/me/contact/channels/${channel!.id}/test`, {})).status).toBe(200);
    const sent = line.outbox.at(-1);
    expect(sent).toMatchObject({ channel: 'LINE', to: LEAD_LINE, sender: CHANNEL_SENDER });
    expect(sent?.payload.messages).toHaveLength(1);
    const [english, japanese] = sent!.text.split('\n\n');
    expect(english).toMatch(/^Pactlab: This is a test message/);
    expect(japanese).toMatch(/^Pactlab: これはテストメッセージです/);
    expectContentFree(sent!.text);
    expect(sent!.retryKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('routes "act now" items to LINE with nothing about the pact in the payload', async () => {
    const before = line.outbox.length;
    await actNowFor(a.userId);
    const outcome = await dispatcher.run(nextRound());
    expect(outcome.alerts).toBe(1);
    const sent = line.outbox.slice(before);
    expect(sent).toHaveLength(1);
    expectContentFree(sent[0]!.text);
    expect(JSON.stringify(sent[0]!.payload)).not.toContain(dealName);
    expect(sent[0]!.text).toContain('/notifications');
    expect(sent[0]!.sender).toBe(CHANNEL_SENDER);
    expect(sender.to('lead@line.test')).toHaveLength(1);
  });

  it('at the month’s allowance: no LINE send, the email still goes, and the operator sees it reached', async () => {
    // Two LINE messages went out this month (the test and one alert): Pactlab's cap of 2 is reached.
    const before = line.outbox.length;
    const emails = sender.to('lead@line.test').length;
    await actNowFor(a.userId);
    const outcome = await dispatcher.run(nextRound());
    expect(outcome.lineCapped).toBe(1);
    expect(line.outbox.length).toBe(before);
    expect(sender.to('lead@line.test')).toHaveLength(emails + 1);

    const status = await call('lead', 'GET', '/v1/admin/line-allowance');
    expect(status.body).toEqual({ configured: true, cap: 2, sentThisMonth: 2, provider: { limit: null, used: line.used }, reached: true });
    expect((await call('member', 'GET', '/v1/admin/line-allowance')).status).toBe(403);
    // A test message is refused too, and says why.
    const channel = await lineChannel('lead');
    expect((await call('lead', 'POST', `/v1/me/contact/channels/${channel!.id}/test`, {})).body).toMatchObject({ code: 'LINE_ALLOWANCE_REACHED' });
    expect(line.outbox.length).toBe(before);
  });

  it('also stops at the limit LINE itself reports', async () => {
    const status = async () => (await call('lead', 'GET', '/v1/admin/line-allowance')).body;
    line.limit = line.used;
    expect(await status()).toMatchObject({ provider: { limit: line.used, used: line.used }, reached: true });
    line.limit = null;
  });

  it('disconnects at once on unfollow, and nothing more is sent', async () => {
    expect((await webhook([event('unfollow', LEAD_LINE)])).statusCode).toBe(200);
    expect(await lineChannel('lead')).toBeUndefined();
    const before = line.outbox.length;
    await db.owner.query(`DELETE FROM contact_channel_deliveries d USING user_contact_channels ch WHERE ch.id = d.channel_id AND ch.kind = 'LINE'`);
    await actNowFor(a.userId);
    await dispatcher.run(nextRound());
    expect(line.outbox.filter((message) => message.to === LEAD_LINE).length).toBe(line.outbox.slice(0, before).filter((message) => message.to === LEAD_LINE).length);
    // A later follow alone does not reconnect anyone.
    expect((await webhook([event('follow', LEAD_LINE)])).statusCode).toBe(200);
    expect(await lineChannel('lead')).toBeUndefined();
  });

  it('keeps LINE user ids out of the logs and away from the AI gateway', () => {
    const logs = logLines.join('\n');
    expect(logs).not.toContain(LEAD_LINE);
    expect(logs).not.toContain(MEMBER_LINE);
    expect(gateway.calls).toEqual([]);
  });
});
