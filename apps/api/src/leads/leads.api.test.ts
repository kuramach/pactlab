import 'reflect-metadata';
import { ServiceUnavailableException } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';
import { EmailSuppressedError } from '../email-login/ses-email-sender';
import { LEAD_SETTINGS, LeadsService, type LeadSettings } from './leads.service';
import { NURTURE } from './nurture';
import { NurtureSweep } from './nurture-sweep';

const SECRET = 'leads-test-secret-'.padEnd(48, 'x');
const POSTAL = 'Pactlab, 100 Example Street, Suite 1, Dallas, TX 75201, USA';
type Body = Record<string, unknown>;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

/** T-088 acceptance: guide request → confirm → download → nurture in order → unsubscribe, every switch honoured. */
describe('marketing leads', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  const mail = new CapturingEmailSender();
  const logger = createLogger('api-test', { level: 'silent' });
  let operatorToken = '';
  let memberToken = '';
  let settings: LeadSettings;
  let service: LeadsService;
  let sweep: NurtureSweep;

  async function call(method: 'GET' | 'POST', url: string, payload?: Body | string, bearer?: string, headers: Record<string, string> = {}) {
    const response = await app.inject({ method, url, headers: { ...headers, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, ...(payload !== undefined ? { payload } : {}) });
    return { status: response.statusCode, body: response.body, json: () => response.json() as Body, headers: response.headers };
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
    const email = `${label.toLowerCase()}@leads-ops.example`;
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', now())`, [organizationId, `${label} (synthetic)`, `${label.toLowerCase()}-${organizationId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email, platform_operator) VALUES ($1, $2, $3, $4, $5)`, [userId, `pactlab|${userId}`, `${label} (synthetic)`, email, operator]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [newId(), organizationId, userId]);
    return signIn(email);
  }

  let client = 0;
  // A client address per request unless a test shares one (the limit is 5 a client an hour).
  const ask = (email: string, extra: Body = {}, ip = `203.0.113.${(client += 1)}`) =>
    call('POST', '/v1/leads', { email, name: 'Synthetic Visitor', segment: 'PE', magnet: 'PRE_DILIGENCE_SCREENING', sourcePath: '/for/pe-firms', ...extra }, undefined, { 'x-pactlab-client-ip': ip });
  const tokenIn = (message: OutboundEmail | undefined, path: string) => new RegExp(`${path}/([A-Za-z0-9_-]{32,64})`).exec(message?.text ?? '')?.[1] ?? '';
  const to = (email: string) => mail.sent.filter((message) => message.to === email);
  const lead = async (email: string) => (await db.owner.query(`SELECT * FROM marketing_leads WHERE email = $1`, [email])).rows[0] as Record<string, unknown> | undefined;
  const dueNow = (email: string) => db.owner.query(`UPDATE marketing_leads SET next_send_at = now() WHERE email = $1 AND next_send_at IS NOT NULL`, [email]);

  async function confirmed(email: string) {
    expect((await ask(email)).status).toBe(202);
    const token = tokenIn(to(email).at(-1), '/guides/confirm');
    expect((await call('POST', '/v1/leads/confirm', { token })).status).toBe(200);
    return token;
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger,
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      signup: { requiresApproval: true, operatorEmail: null, loginUrl: 'https://app.pactlab.test/login' },
      marketing: { capture: true, postalAddress: POSTAL, siteOrigin: 'https://pactlab.test', apiOrigin: 'https://app.pactlab.test', scheduled: false },
    });
    settings = app.get<LeadSettings>(LEAD_SETTINGS);
    service = app.get(LeadsService);
    sweep = app.get(NurtureSweep);
    operatorToken = await person('Operator', true);
    memberToken = await person('Member');
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  }, 60_000);

  beforeEach(async () => {
    // Each test's sweep sees only its own leads.
    await db.owner.query(`UPDATE marketing_leads SET next_send_at = NULL`);
  });

  it('asks, confirms by button, and downloads; the link may be opened again; the email promises the series only when it will follow', async () => {
    const email = 'first.visitor@leads.example';
    const asked = await ask(email);
    expect(asked.status).toBe(202);
    expect(asked.json()).toEqual({ status: 'CHECK_EMAIL' });
    const [message] = to(email);
    expect(message?.subject).toBe('Your guide: The Pre-Diligence Screening Checklist');
    expect(message?.text).toContain('5 emails over about 3 weeks');
    const token = tokenIn(message, '/guides/confirm');
    expect(message?.text).toContain(`https://app.pactlab.test/guides/confirm/${token}`);
    const confirm = await call('POST', '/v1/leads/confirm', { token });
    expect(confirm.json()).toEqual({ magnet: 'PRE_DILIGENCE_SCREENING', title: 'The Pre-Diligence Screening Checklist', downloadUrl: 'https://pactlab.test/downloads/pre-diligence-screening-checklist.pdf' });
    expect((await call('POST', '/v1/leads/confirm', { token })).status).toBe(200);
    expect((await call('POST', '/v1/leads/confirm', { token: 'x'.repeat(43) })).status).toBe(404);
    // Only hashes of the client address and tokens are stored.
    const row = await lead(email);
    expect(JSON.stringify(row)).not.toContain('203.0.113.');
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it('a repeat request refreshes the link and stores nothing twice; the honeypot is silent', async () => {
    const email = 'repeat.visitor@leads.example';
    await ask(email);
    await ask(email, { segment: 'FOUNDER', magnet: 'RAISE_READINESS' });
    expect((await db.owner.query(`SELECT count(*)::int AS n FROM marketing_leads WHERE email = $1`, [email])).rows[0]).toEqual({ n: 1 });
    const [first, second] = to(email);
    expect((await call('POST', '/v1/leads/confirm', { token: tokenIn(first, '/guides/confirm') })).status).toBe(404);
    expect((await call('POST', '/v1/leads/confirm', { token: tokenIn(second, '/guides/confirm') })).json()).toMatchObject({ magnet: 'RAISE_READINESS' });
    const bot = 'bot@leads.example';
    expect((await ask(bot, { website: 'https://spam.example' })).status).toBe(202);
    expect(to(bot)).toEqual([]);
    expect(await lead(bot)).toBeUndefined();
  });

  it('rate limits by address and by client, with the same answer', async () => {
    const email = 'limited@leads.example';
    for (let i = 0; i < 4; i += 1) expect((await ask(email, {}, '198.51.100.7')).status).toBe(202);
    expect(to(email)).toHaveLength(3);
    const answers = [];
    for (let i = 0; i < 6; i += 1) answers.push((await ask(`client-${i}@leads.example`, {}, '198.51.100.99')).status);
    expect(answers).toEqual([202, 202, 202, 202, 202, 202]);
    expect(mail.sent.filter((message) => /^client-\d@/.test(message.to))).toHaveLength(5);
  });

  it('refuses requests while marketing is off, and says nothing about a series without a postal address', async () => {
    const off = new LeadsService(db.prisma, { ...settings, capture: false });
    await expect(off.request({ email: 'off@leads.example', name: null, segment: 'PE', magnet: 'PRE_DILIGENCE_SCREENING', sourcePath: null }, '192.0.2.1')).rejects.toBeInstanceOf(ServiceUnavailableException);
    const noAddress = new LeadsService(db.prisma, { ...settings, postalAddress: null });
    await noAddress.request({ email: 'no-series@leads.example', name: null, segment: 'CORP_DEV', magnet: 'POST_CLOSE_PRESERVATION', sourcePath: null }, '192.0.2.2');
    const message = to('no-series@leads.example')[0];
    expect(message?.text).not.toMatch(/series|5 emails/);
    // Confirming then starts nothing.
    await noAddress.confirm(tokenIn(message, '/guides/confirm'));
    expect((await lead('no-series@leads.example'))?.['next_send_at']).toBeNull();
  });

  it('sends the series in order, each with one-click unsubscribe and the postal address, spaced even after a pause', async () => {
    const email = 'nurtured@leads.example';
    await confirmed(email);
    const before = to(email).length;
    for (let step = 0; step < 5; step += 1) {
      expect((await sweep.run()).sent).toBe(1);
      // Nothing more until it is due again.
      expect((await sweep.run()).sent).toBe(0);
      await dueNow(email);
    }
    const series = to(email).slice(before);
    expect(series.map((message) => message.subject)).toEqual(NURTURE.PE.map((step) => step.subject));
    for (const message of series) {
      const unsubscribe = tokenIn(message, '/guides/unsubscribe');
      expect(message.text).toContain(POSTAL);
      expect(message.text).toContain('https://pactlab.test/try/');
      expect(message.content?.action).toEqual({ label: 'Run a pact', url: 'https://pactlab.test/try/' });
      expect(message.headers).toEqual([
        { name: 'List-Unsubscribe', value: `<https://app.pactlab.test/v1/leads/unsubscribe/${unsubscribe}>` },
        { name: 'List-Unsubscribe-Post', value: 'List-Unsubscribe=One-Click' },
      ]);
    }
    expect(series[0]?.text).toContain('https://pactlab.test/downloads/pre-diligence-screening-checklist.pdf');
    // Done: nothing is due any more.
    expect(await lead(email)).toMatchObject({ nurture_step: 5, next_send_at: null });
  });

  it('two sweeps at once never send the same email twice', async () => {
    const emails = ['pair-a@leads.example', 'pair-b@leads.example', 'pair-c@leads.example'];
    for (const email of emails) await confirmed(email);
    const other = new NurtureSweep(db.prisma, settings, service, logger);
    const [a, b] = await Promise.all([sweep.run(), other.run()]);
    expect(a.sent + b.sent).toBe(3);
    for (const email of emails) expect(to(email).filter((message) => message.subject === NURTURE.PE[0]?.subject)).toHaveLength(1);
  });

  it('skips a suppressed address, stops on a refused send, and sends nothing without a postal address', async () => {
    const suppressed = 'complained@leads.example';
    await confirmed(suppressed);
    const listed = new NurtureSweep(db.prisma, { ...settings, suppression: { check: async (address) => (address === suppressed ? 'COMPLAINT' : null) } }, service, logger);
    expect(await listed.run()).toMatchObject({ sent: 0, stopped: 1 });
    expect((await lead(suppressed))?.['next_send_at']).toBeNull();

    const refused = 'bounced@leads.example';
    await confirmed(refused);
    const refusing = new NurtureSweep(db.prisma, { ...settings, emailSender: { name: 'refuse', send: async () => { throw new EmailSuppressedError('HARD_BOUNCE'); } } }, service, logger);
    expect(await refusing.run()).toMatchObject({ sent: 0, stopped: 1 });

    const waiting = 'waiting@leads.example';
    await confirmed(waiting);
    const silent = new NurtureSweep(db.prisma, { ...settings, postalAddress: null }, service, logger);
    expect(await silent.run()).toMatchObject({ sent: 0 });
    expect((await lead(waiting))?.['nurture_step']).toBe(0);
  });

  it('unsubscribes from the page and by RFC 8058 one-click; the address goes at once and nothing more is sent', async () => {
    const email = 'leaving@leads.example';
    await confirmed(email);
    await sweep.run();
    const unsubscribe = tokenIn(to(email).at(-1), '/guides/unsubscribe');
    const oneClick = await call('POST', `/v1/leads/unsubscribe/${unsubscribe}`, 'List-Unsubscribe=One-Click', undefined, { 'content-type': 'application/x-www-form-urlencoded' });
    expect(oneClick.status).toBe(200);
    expect((await call('POST', '/v1/leads/unsubscribe', { token: unsubscribe })).status).toBe(200);
    expect((await call('POST', '/v1/leads/unsubscribe', { token: 'y'.repeat(43) })).status).toBe(404);
    const row = (await db.owner.query(`SELECT email, name, next_send_at, unsubscribed_at FROM marketing_leads WHERE unsubscribed_at IS NOT NULL AND email IS NULL ORDER BY updated_at DESC LIMIT 1`)).rows[0] as Record<string, unknown>;
    expect(row).toMatchObject({ email: null, name: null, next_send_at: null });
    const sent = to(email).length;
    await db.owner.query(`UPDATE marketing_leads SET next_send_at = NULL`);
    expect((await sweep.run()).sent).toBe(0);
    expect(to(email)).toHaveLength(sent);
  });

  it('shows operators counts only, and exports confirmed leads as CSV to operators alone, audited', async () => {
    expect((await call('GET', '/v1/admin/leads', undefined, memberToken)).status).toBe(403);
    expect((await call('GET', '/v1/admin/leads/export.csv', undefined, memberToken)).status).toBe(403);
    const summary = await call('GET', '/v1/admin/leads', undefined, operatorToken);
    expect(summary.status).toBe(200);
    expect(summary.json()).toMatchObject({ capture: true, nurture: true });
    expect(summary.body).not.toContain('@');
    const csv = await call('GET', '/v1/admin/leads/export.csv', undefined, operatorToken);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.split('\n')[0]).toBe('email,name,segment,guide,emails_sent,requested_at,confirmed_at,last_email_at');
    expect(csv.body).toContain('"nurtured@leads.example"');
    expect(csv.body).not.toContain('leaving@leads.example');
    expect((await db.owner.query(`SELECT count(*)::int AS n FROM audit_events WHERE action = 'operator.leads_exported'`)).rows[0]).toEqual({ n: 1 });
  });
});
