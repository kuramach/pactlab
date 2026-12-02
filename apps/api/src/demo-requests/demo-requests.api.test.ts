import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';

const SECRET = 'demo-requests-test-secret-'.padEnd(48, 'x');
const TEAM = 'team@pactlab.test';
type Body = Record<string, unknown>;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  failNextTo: string | null = null;
  async send(message: OutboundEmail) {
    if (this.failNextTo === message.to) {
      this.failNextTo = null;
      throw new Error('SES down');
    }
    this.sent.push(message);
  }
}

/** T-214g: the website's Book a demo form — validated, rate-limited, honeypot, stored, the team told, operators list it. */
describe('Book a demo requests', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  const mail = new CapturingEmailSender();
  const logger = createLogger('api-test', { level: 'silent' });
  let operatorToken = '';
  let memberToken = '';

  async function call(method: 'GET' | 'POST', url: string, payload?: Body, bearer?: string, headers: Record<string, string> = {}) {
    const response = await app.inject({ method, url, headers: { ...headers, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, ...(payload !== undefined ? { payload } : {}) });
    return { status: response.statusCode, json: () => response.json() as Body };
  }

  async function signIn(email: string): Promise<string> {
    const before = mail.sent.length;
    await call('POST', '/v1/auth/email/start', { email });
    for (let i = 0; i < 50 && mail.sent.length === before; i += 1) await new Promise((r) => setTimeout(r, 10));
    const code = /\b(\d{6})\b/.exec(mail.sent.at(-1)?.text ?? '')?.[1] ?? '';
    return (await call('POST', '/v1/auth/email/verify', { email, code })).json()['token'] as string;
  }

  async function person(label: string, operator = false) {
    const organizationId = newId();
    const userId = newId();
    const email = `${label.toLowerCase()}@demo-ops.example`;
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', now())`, [organizationId, `${label} (synthetic)`, `${label.toLowerCase()}-${organizationId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email, platform_operator) VALUES ($1, $2, $3, $4, $5)`, [userId, `pactlab|${userId}`, `${label} (synthetic)`, email, operator]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [newId(), organizationId, userId]);
    return signIn(email);
  }

  let client = 0;
  const ask = (email: string, extra: Body = {}, ip = `198.51.100.${(client += 1)}`) =>
    call('POST', '/v1/demo-requests', { email, name: 'Synthetic Visitor', company: 'Synthetic Capital', role: 'BUYING', industry: 'hotels', note: 'We close in March.', locale: 'de', ...extra }, undefined, { 'x-pactlab-client-ip': ip });
  const stored = async (email: string) => (await db.owner.query(`SELECT * FROM demo_requests WHERE email = $1`, [email])).rows as Record<string, unknown>[];
  const toTeam = () => mail.sent.filter((message) => message.to === TEAM);

  beforeAll(async () => {
    db = await startTestDatabase();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger,
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      signup: { requiresApproval: true, operatorEmail: null, loginUrl: 'https://app.pactlab.test/login' },
      demoRequests: { teamEmail: TEAM },
    });
    operatorToken = await person('Operator', true);
    memberToken = await person('Member');
  }, 120_000);
  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('stores the request, tells the team by email, and sends the visitor nothing', async () => {
    const before = toTeam().length;
    const response = await ask('Visitor.One@Example.TEST');
    expect(response.status).toBe(202);
    expect(response.json()).toEqual({ status: 'RECEIVED' });
    const [row] = await stored('visitor.one@example.test');
    expect(row).toMatchObject({ name: 'Synthetic Visitor', company: 'Synthetic Capital', role: 'BUYING', industry: 'hotels', note: 'We close in March.', locale: 'de' });
    expect(row?.['notified_at']).not.toBeNull();
    const told = toTeam().slice(before);
    expect(told).toHaveLength(1);
    expect(told[0]?.subject).toBe('Demo request: Synthetic Capital');
    expect(told[0]?.text).toContain('Work email: visitor.one@example.test');
    expect(told[0]?.text).toContain('They are: Buying');
    expect(mail.sent.some((message) => message.to === 'visitor.one@example.test')).toBe(false);
  });

  it('answers a filled honeypot the same and stores nothing', async () => {
    const response = await ask('bot@example.test', { website: 'https://spam.example' });
    expect(response.status).toBe(202);
    expect(response.json()).toEqual({ status: 'RECEIVED' });
    expect(await stored('bot@example.test')).toHaveLength(0);
  });

  it('refuses fields outside the form and an invalid address', async () => {
    expect((await ask('bad-address')).status).toBe(400);
    expect((await ask('extra@example.test', { phone: '+1 555 0100' })).status).toBe(400);
    expect((await ask('role@example.test', { role: 'INVESTING' })).status).toBe(400);
    expect((await ask('', { name: '' })).status).toBe(400);
  });

  it('rate-limits a client address and an email address, answering the same', async () => {
    const ip = '198.51.100.250';
    const answers = [];
    for (let i = 0; i < 6; i += 1) answers.push((await ask(`burst${i}@example.test`, {}, ip)).status);
    expect(answers).toEqual([202, 202, 202, 202, 202, 202]);
    expect(await stored('burst5@example.test')).toHaveLength(0);
    for (let i = 0; i < 4; i += 1) await ask('again@example.test');
    expect(await stored('again@example.test')).toHaveLength(3);
  });

  it('keeps the request when the team email fails, marked as not emailed', async () => {
    mail.failNextTo = TEAM;
    expect((await ask('quiet@example.test')).status).toBe(202);
    const [row] = await stored('quiet@example.test');
    expect(row?.['notified_at']).toBeNull();
  });

  it('lists requests to operators only, newest first and paged', async () => {
    expect((await call('GET', '/v1/admin/demo-requests', undefined, memberToken)).status).toBe(403);
    expect((await call('GET', '/v1/admin/demo-requests')).status).toBe(401);
    const page = await call('GET', '/v1/admin/demo-requests?limit=2', undefined, operatorToken);
    expect(page.status).toBe(200);
    const body = page.json() as { items: { email: string; notifiedAt: string | null }[]; nextCursor: string | null; total: number };
    expect(body.items).toHaveLength(2);
    expect(body.items[0]?.email).toBe('quiet@example.test');
    expect(body.items[0]?.notifiedAt).toBeNull();
    expect(body.nextCursor).not.toBeNull();
    const next = (await call('GET', `/v1/admin/demo-requests?limit=2&cursor=${encodeURIComponent(body.nextCursor!)}`, undefined, operatorToken)).json() as { items: { email: string }[] };
    expect(next.items.map((item) => item.email)).not.toContain('quiet@example.test');
  });
});
