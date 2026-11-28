import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import { createLogger } from '@pactlab/observability';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { JwtIdentityVerifier } from '../auth/identity';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
const SECRET = 'callback-secret-for-tests';
const SCRIPT = resolve(__dirname, '../../../../scripts/triage-to-task.cjs');
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- JSON bodies in a test

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

/** T-176: a chat-confirmed feature request becomes a proposal; only the operator's approval makes a task. */
describe('feature request triage (T-176)', { timeout: 60_000 }, () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let key: CryptoKey;
  let operator: SyntheticTenant;
  let member: SyntheticTenant;
  let other: SyntheticTenant;
  const tokens: Record<string, string> = {};
  const email = new CapturingEmailSender();
  let ip = 0;

  const token = (tenant: SyntheticTenant) => new SignJWT({ org_id: tenant.auth0OrganizationId }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(tenant.subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);
  async function call(who: string | null, method: 'GET' | 'POST', url: string, payload?: unknown, headers: Record<string, string> = {}) {
    const response = await app.inject({ method, url, headers: { ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}), 'x-pactlab-client-ip': `203.0.113.${(ip += 1)}`, ...headers }, ...(payload ? { payload: payload as Body } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : {}) as Body };
  }
  const handoff = (summary: string, extra: Body = {}) => ({ kind: 'FEATURE_REQUEST', confirmed: true, summary, sessionId: `conversation-${String(Math.random()).slice(2, 12).padEnd(10, '0')}`, transcript: [{ role: 'user', text: summary }], ...extra });
  const fromSite = (summary: string, address: string) => call(null, 'POST', '/v1/public/support-chat/handoff', handoff(summary, { email: address }));
  const queue = async (query = '') => (await call('operator', 'GET', `/v1/admin/feature-requests${query}`)).body['items'] as Body[];
  const mine = async (who: string) => (await call(who, 'GET', '/v1/feature-requests/mine')).body['items'] as Body[];
  const sign = (body: Body) => `sha256=${createHmac('sha256', SECRET).update(JSON.stringify({ proposalId: body['proposalId'], taskId: body['taskId'], taskFile: body['taskFile'] })).digest('hex')}`;

  beforeAll(async () => {
    db = await startTestDatabase();
    operator = await createSyntheticTenant(db.owner, 'Pactlab Ops');
    member = await createSyntheticTenant(db.owner, 'Requester');
    other = await createSyntheticTenant(db.owner, 'Bystander');
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [operator.userId]);
    await db.owner.query(`UPDATE users SET email = 'member@example.test' WHERE id = $1`, [member.userId]);
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) }),
      logger: createLogger('api-test', { level: 'silent' }),
      emailLogin: { tokenSecret: 'x'.repeat(48), emailSender: email },
      supportChat: { teamEmail: 'team@pactlab.test' },
      featureRequests: { taskRepository: 'kuramach/pactlab', callbackSecret: SECRET },
    });
    tokens['operator'] = await token(operator);
    tokens['member'] = await token(member);
    tokens['other'] = await token(other);
  }, 90_000);
  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('stores a confirmed request as a proposal; a site visitor must give an email, and spam is screened', async () => {
    expect((await call(null, 'POST', '/v1/public/support-chat/handoff', handoff('Export the valuation to PowerPoint slides'))).status).toBe(422);
    expect((await fromSite('Cheap backlinks and SEO services for you', 'spam@example.test')).status).toBe(422);
    expect(await queue()).toEqual([]);
    expect((await fromSite('Export the valuation to PowerPoint slides', 'visitor@example.test')).body).toMatchObject({ status: 'SENT', earlierDecision: null });
    const [proposal] = await queue();
    expect(proposal).toMatchObject({ title: 'Export the valuation to PowerPoint slides', surface: 'SITE', status: 'SUBMITTED', supporters: 1, similar: null });
    // The team is told a proposal arrived.
    expect(email.sent.at(-1)).toMatchObject({ to: 'team@pactlab.test' });
  });

  it('suggests a near-duplicate as a supporter, never merging it until the triager confirms', async () => {
    const [first] = await queue();
    const asked = await call('member', 'POST', '/v1/support-chat/handoff', handoff('Please export valuation to PowerPoint'));
    expect(asked.body['status']).toBe('SENT');
    const items = await queue();
    expect(items).toHaveLength(2);
    const duplicate = items.find((item) => item['id'] !== first!['id'])!;
    expect(duplicate).toMatchObject({ surface: 'APP', similar: { id: first!['id'], reference: first!['reference'] } });
    expect(items.find((item) => item['id'] === first!['id'])!['supporters']).toBe(1);

    const merged = await call('operator', 'POST', `/v1/admin/feature-requests/${duplicate['id']}/merge`, { into: first!['id'] });
    expect(merged).toMatchObject({ status: 200, body: { status: 'MERGED', supporters: 2 } });
    const detail = (await call('operator', 'GET', `/v1/admin/feature-requests/${first!['id']}`)).body;
    expect(detail['supporters']).toBe(2);
    expect(detail['requesters']).toEqual(expect.arrayContaining([expect.objectContaining({ email: 'visitor@example.test' }), expect.objectContaining({ email: 'member@example.test' })]));
    expect(detail['excerpt']).toEqual([{ role: 'user', text: 'Export the valuation to PowerPoint slides' }]);
  });

  it('keeps the queue and every action to the operator, and shows a requester only their own', async () => {
    const [proposal] = await queue('?status=SUBMITTED');
    const id = proposal!['id'];
    const routes: [string, string, unknown?][] = [
      ['GET', '/v1/admin/feature-requests'],
      ['GET', `/v1/admin/feature-requests/${id}`],
      ['POST', `/v1/admin/feature-requests/${id}/start`],
      ['POST', `/v1/admin/feature-requests/${id}/reject`, { reason: 'no' }],
      ['POST', `/v1/admin/feature-requests/${id}/ask`, { question: 'Which deck format?' }],
      ['POST', `/v1/admin/feature-requests/${id}/reopen`, {}],
      ['POST', `/v1/admin/feature-requests/${id}/merge`, { into: id }],
      ['POST', `/v1/admin/feature-requests/${id}/approve`, { engine: 'claude', model: 'sonnet', lane: 'web', context: 'standard', touches: ['apps/web'], needs: [] }],
      ['POST', `/v1/admin/feature-requests/${id}/task`, { taskId: 'T-900', taskFile: 'tasks/ready/T-900.md' }],
      ['POST', `/v1/admin/feature-requests/${id}/ship`, { shipped: true }],
    ];
    for (const who of ['member', 'other']) for (const [method, url, body] of routes) expect((await call(who, method as 'GET', url, body)).status, `${who} ${method} ${url}`).toBe(403);
    expect((await call(null, 'GET', '/v1/admin/feature-requests')).status).toBe(401);
    expect((await mine('other'))).toEqual([]);
    expect((await mine('member')).map((item) => item['title'])).toEqual(['Export the valuation to PowerPoint slides']);
    expect((await call('other', 'POST', `/v1/feature-requests/mine/${id}/reply`, { message: 'not mine' })).status).toBe(404);
  });

  it('approve → task file with the origin id → the requester sees approved, with no date', async () => {
    const [proposal] = await queue('?status=SUBMITTED');
    const id = proposal!['id'] as string;
    expect((await call('operator', 'POST', `/v1/admin/feature-requests/${id}/start`)).body['status']).toBe('IN_TRIAGE');
    // Kumar edits the proposed tier and touches before anything is written.
    const draft = { engine: 'claude', model: 'opus', lane: 'web', context: 'deep', touches: ['apps/web', 'packages/contracts'], needs: ['T-175'] };
    const approved = await call('operator', 'POST', `/v1/admin/feature-requests/${id}/approve`, draft);
    expect(approved.status).toBe(200);
    expect(approved.body['issueUrl']).toMatch(/^https:\/\/github\.com\/kuramach\/pactlab\/issues\/new\?/);
    expect(new URL(approved.body['issueUrl']).searchParams.get('labels')).toBe('feature-request,triage-approved');
    // The chat cannot create tasks, and an approval that has no task yet is not shown as approved.
    expect((await mine('member')).find((item) => item['id'] === id)).toMatchObject({ status: 'IN_TRIAGE', taskId: null });
    expect((await call('operator', 'GET', `/v1/admin/feature-requests/${id}`)).body).toMatchObject({ status: 'APPROVAL_PENDING', approvedTask: draft });

    // The workflow's script, run from a clean checkout, writes the task file from the issue.
    const checkout = mkdtempSync(join(tmpdir(), 'fr-task-'));
    mkdirSync(join(checkout, 'tasks', 'ready'), { recursive: true });
    writeFileSync(join(checkout, 'tasks', 'ready', 'T-250.md'), '# T-250 — existing\n');
    const event = join(checkout, 'event.json');
    writeFileSync(event, JSON.stringify({ issue: { number: 7, html_url: 'https://github.com/kuramach/pactlab/issues/7', title: approved.body['issueTitle'], body: approved.body['issueBody'], labels: [{ name: 'feature-request' }, { name: 'triage-approved' }] } }));
    const run = () => execFileSync('node', [SCRIPT], { cwd: checkout, env: { ...process.env, GITHUB_EVENT_PATH: event }, encoding: 'utf8' }).trim();
    expect(run()).toBe('T-251 created tasks/ready/T-251.md');
    expect(run()).toBe('T-251 exists tasks/ready/T-251.md');
    const task = readFileSync(join(checkout, 'tasks', 'ready', 'T-251.md'), 'utf8');
    expect(task).toContain(`Origin: feature-request ${id}`);
    expect(task).toContain('Touches: apps/web packages/contracts');
    expect(task).toContain('Model: opus');
    expect(task).toContain('Needs: T-175');
    expect(task).toContain('> Export the valuation to PowerPoint slides');
    expect(execFileSync('node', [SCRIPT, '--proposal'], { cwd: checkout, env: { ...process.env, GITHUB_EVENT_PATH: event }, encoding: 'utf8' }).trim()).toBe(id);
    expect(readdirSync(join(checkout, 'tasks', 'ready')).sort()).toEqual(['T-250.md', 'T-251.md']);

    // The callback must be signed; once it is, the proposal links to its task and the requesters are told.
    const callback = { proposalId: id, taskId: 'T-251', taskFile: 'tasks/ready/T-251.md' };
    expect((await call(null, 'POST', '/v1/public/feature-requests/task-filed', callback, { 'x-pactlab-signature': `sha256=${'0'.repeat(64)}` })).status).toBe(401);
    expect((await call(null, 'POST', '/v1/public/feature-requests/task-filed', callback)).status).toBe(401);
    const before = email.sent.length;
    expect((await call(null, 'POST', '/v1/public/feature-requests/task-filed', callback, { 'x-pactlab-signature': sign(callback) })).body).toEqual({ status: 'APPROVED' });
    expect((await call(null, 'POST', '/v1/public/feature-requests/task-filed', callback, { 'x-pactlab-signature': sign(callback) })).body).toEqual({ status: 'UNCHANGED' });
    expect(email.sent.slice(before).map((message) => message.to).sort()).toEqual(['member@example.test', 'visitor@example.test']);
    expect(email.sent.at(-1)?.text).toMatch(/not a date/);

    const mineNow = (await mine('member')).find((item) => item['id'] === id)!;
    expect(mineNow).toMatchObject({ status: 'APPROVED', statusLabel: 'Approved', taskId: 'T-251', whatsNewUrl: null });
    expect(mineNow['statusDetail']).toMatch(/not a date/);

    // Built: shipped, with the What's-new card link.
    const shipped = await call('operator', 'POST', `/v1/admin/feature-requests/${id}/ship`, { prUrl: 'https://github.com/kuramach/pactlab/pull/9', whatsNewUrl: 'https://app.pactlab.test/whats-new', shipped: true });
    expect(shipped.body['status']).toBe('SHIPPED');
    expect((await mine('member')).find((item) => item['id'] === id)).toMatchObject({ status: 'SHIPPED', whatsNewUrl: 'https://app.pactlab.test/whats-new', prUrl: 'https://github.com/kuramach/pactlab/pull/9' });
  });

  it('refuses a tampered issue: a bad header files no task', async () => {
    const checkout = mkdtempSync(join(tmpdir(), 'fr-bad-'));
    mkdirSync(join(checkout, 'tasks', 'ready'), { recursive: true });
    const event = join(checkout, 'event.json');
    const body = ['<!-- feature-request:start -->', 'proposal: 0192a000-0000-7000-8000-000000000001', 'reference: FR-0001', 'engine: claude', 'model: opus', 'lane: web', 'context: deep', 'touches: ../../etc/passwd', 'needs: none', '<!-- feature-request:end -->'].join('\n');
    writeFileSync(event, JSON.stringify({ issue: { number: 8, html_url: 'https://github.com/x/y/issues/8', title: '[feature-request] x', body, labels: [{ name: 'feature-request' }] } }));
    expect(() => execFileSync('node', [SCRIPT], { cwd: checkout, env: { ...process.env, GITHUB_EVENT_PATH: event }, stdio: 'pipe' })).toThrow();
    expect(readdirSync(join(checkout, 'tasks', 'ready'))).toEqual([]);
  });

  it('rejects with a reason the requester sees, and resurfaces it when someone asks again', async () => {
    expect((await fromSite('A dark theme for the whole app', 'dark@example.test')).status).toBe(200);
    const proposal = (await queue('?status=SUBMITTED'))[0]!;
    const rejected = await call('operator', 'POST', `/v1/admin/feature-requests/${proposal['id']}/reject`, { reason: 'Not planned this year' });
    expect(rejected.body['status']).toBe('DECLINED');
    expect(email.sent.at(-1)).toMatchObject({ to: 'dark@example.test' });
    expect(email.sent.at(-1)?.text).toContain('Not planned this year');
    // A signed-in requester sees the reason on their own list.
    expect((await call('member', 'POST', '/v1/support-chat/handoff', handoff('Dark theme for the whole app please'))).body).toMatchObject({ status: 'SENT', earlierDecision: { status: 'DECLINED', reason: 'Not planned this year' } });
    expect((await mine('member')).find((item) => item['title'] === 'Dark theme for the whole app please')).toMatchObject({ status: 'SUBMITTED', reason: null });
    // Declined requests stay searchable, with their reason.
    expect((await queue('?q=planned%20this%20year')).map((item) => item['id'])).toContain(proposal['id']);
    expect((await call('operator', 'POST', `/v1/admin/feature-requests/${proposal['id']}/reject`, {})).status).toBe(409);
  });

  it('asks a question by email; the requester\'s answer reopens the proposal', async () => {
    expect((await call('member', 'POST', '/v1/support-chat/handoff', handoff('Bulk upload of lease documents'))).status).toBe(200);
    const proposal = (await queue('?status=SUBMITTED')).find((item) => item['title'] === 'Bulk upload of lease documents')!;
    expect((await call('operator', 'POST', `/v1/admin/feature-requests/${proposal['id']}/ask`, { question: 'Which lease formats?' })).body['status']).toBe('NEEDS_INFO');
    expect(email.sent.at(-1)).toMatchObject({ to: 'member@example.test' });
    expect(email.sent.at(-1)?.text).toContain('Which lease formats?');
    expect((await mine('member')).find((item) => item['id'] === proposal['id'])).toMatchObject({ status: 'NEEDS_INFO', question: 'Which lease formats?' });
    expect((await call('member', 'POST', `/v1/feature-requests/mine/${proposal['id']}/reply`, { message: 'PDF and Word' })).body['status']).toBe('IN_TRIAGE');
    expect((await call('operator', 'GET', `/v1/admin/feature-requests/${proposal['id']}`)).body).toMatchObject({ status: 'IN_TRIAGE', infoReply: 'PDF and Word' });
  });

  it('pages the queue and the requester\'s list', async () => {
    const page = (await call('operator', 'GET', '/v1/admin/feature-requests?limit=1')).body;
    expect(page['items']).toHaveLength(1);
    expect(page['nextCursor']).toEqual(expect.any(String));
    expect(page['total']).toBeGreaterThan(1);
    const next = (await call('operator', 'GET', `/v1/admin/feature-requests?limit=1&cursor=${page['nextCursor']}`)).body;
    expect(next['items'][0]['id']).not.toBe(page['items'][0]['id']);
    expect((await call('member', 'GET', '/v1/feature-requests/mine?limit=1')).body['limit']).toBe(1);
  });
});
