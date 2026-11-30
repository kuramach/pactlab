import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FixtureBillingProvider, FixturePayoutProvider } from '@pactlab/connectors';
import type { CertificationView, ExamAttemptSummaryView, ExamAttemptView } from '@pactlab/contracts';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId, type ExamBank } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { DisabledIdentityVerifier } from '../../auth/identity';
import type { EmailSender, OutboundEmail } from '../../email-login/email-sender';
import { loadBanks } from './banks';

const SECRET = 'certification-test-secret-'.padEnd(48, 'x');
type Body = Record<string, unknown>;
const HOUR = 3_600_000;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

async function pdfText(bytes: Buffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const page = await doc.getPage(1);
  return (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ');
}

/** T-191 acceptance: train → fail → cooldown → pass → the link attributes; recert, exempt, revoke. */
describe('reseller certification', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let now = new Date();
  const mail = new CapturingEmailSender();
  const billing = new FixtureBillingProvider('whsec_certification_test', 'http://localhost:3000/billing/fixture-checkout');
  const sessions = new Map<string, string>();
  const repo = loadBanks();
  const v1 = repo.get(1)!;
  // Later bank versions, as Kumar would file them: the same questions under a new version.
  const banks = new Map<number, ExamBank>([[1, v1], [2, { ...v1, version: 2 }], [3, { ...v1, version: 3 }]]);

  async function call(method: 'GET' | 'POST' | 'PUT', url: string, payload?: Body | string, bearer?: string, headers: Record<string, string> = {}) {
    const response = await app.inject({ method, url, headers: { ...headers, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, ...(payload !== undefined ? { payload } : {}) });
    const json = response.headers['content-type']?.toString().includes('json');
    return { status: response.statusCode, body: (json && response.body ? response.json() : null) as Body, raw: response.rawPayload, headers: response.headers };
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

  async function organization(label: string, domain: string) {
    const organizationId = newId();
    const userId = newId();
    const email = `${label.toLowerCase()}@${domain}`;
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', now())`, [organizationId, `${label} (synthetic)`, `${label.toLowerCase()}-${organizationId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [userId, `pactlab|${userId}`, `${label} (synthetic)`, email]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [newId(), organizationId, userId]);
    return { organizationId, userId, email, token: await signIn(email) };
  }

  /** Apply, approve, claim and accept: a reseller in training. */
  async function reseller(label: string) {
    const person = await organization(label, `${label.toLowerCase()}-partners.example`);
    await call('POST', '/v1/public/resellers/applications', { firmName: `${label} Advisory`, contactName: label, email: person.email, partnerType: 'ADVISORY', country: 'US', language: 'en', payoutCountry: 'US', message: '' });
    const queue = await call('GET', `/v1/admin/resellers/applications?status=SUBMITTED&limit=100`, undefined, operator.token);
    const application = (queue.body['items'] as { id: string; email: string }[]).find((item) => item.email === person.email)!;
    const before = mail.sent.length;
    await call('POST', `/v1/admin/resellers/applications/${application.id}/decide`, { decision: 'APPROVE', note: null }, operator.token);
    const approval = mail.sent.slice(before).find((message) => message.to === person.email)!;
    const token = new URL(/https?:\/\/\S+/.exec(approval.text)![0]).searchParams.get('token')!;
    expect((await call('POST', '/v1/reseller/claim', { token }, person.token)).status).toBe(200);
    const portal = (await call('GET', '/v1/reseller', undefined, person.token)).body as { reseller: { code: string }; agreement: { version: number } };
    await call('POST', '/v1/reseller/agreement', { locale: 'en', version: portal.agreement.version }, person.token);
    const id = ((await db.owner.query(`SELECT reseller_id::text AS id FROM reseller_members WHERE user_id = $1`, [person.userId])).rows[0] as { id: string }).id;
    return { ...person, code: portal.reseller.code, resellerId: id };
  }

  const view = async (token: string) => (await call('GET', '/v1/reseller/certification', undefined, token)).body as unknown as CertificationView;
  const watchAll = async (token: string) => {
    for (const module of [1, 2, 3, 4]) expect((await call('POST', `/v1/reseller/certification/modules/${module}/watched`, { via: 'MANUAL' }, token)).status).toBe(200);
  };

  /** Answers by option text: the candidate's view never carries the key, so the test maps it from the bank. */
  function answersFor(attempt: ExamAttemptView, right: boolean): Record<string, number> {
    const bank = banks.get(attempt.examVersion)!;
    return Object.fromEntries(
      attempt.questions.map((shown) => {
        const question = bank.questions.find((q) => q.id === shown.questionId)!;
        const correct = shown.options.indexOf(question.options[question.answer]!);
        return [shown.questionId, right ? correct : (correct + 1) % shown.options.length];
      }),
    );
  }
  const sit = async (token: string, right: boolean) => {
    const started = await call('POST', '/v1/reseller/certification/attempts', {}, token);
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const attempt = started.body as unknown as ExamAttemptView;
    const submitted = await call('POST', `/v1/reseller/certification/attempts/${attempt.id}/submit`, { answers: answersFor(attempt, right) }, token);
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    return { attempt, result: submitted.body as unknown as ExamAttemptSummaryView };
  };
  const certify = async (token: string) => {
    await watchAll(token);
    return sit(token, true);
  };

  async function buyPact(token: string) {
    const checkout = await call('POST', '/v1/billing/checkout', { plan: 'PACT' }, token);
    expect(checkout.status, JSON.stringify(checkout.body)).toBe(200);
    const session = new URL(checkout.body['url'] as string).searchParams.get('session') ?? '';
    for (const delivery of billing.complete(session)) expect((await webhook(delivery)).status).toBe(200);
  }
  // Commissions accrue at real time while the statement defaults to the test clock's month; the clock runs 25 h ahead,
  // so near a month end the two differ (failed on 2026-11-29 at 23:5x UTC). Count both months.
  const commissions = async (token: string) => {
    const periods = [...new Set([new Date(), now].map((at) => at.toISOString().slice(0, 7)))];
    let count = 0;
    for (const period of periods) count += ((await call('GET', `/v1/reseller/statement?period=${period}`, undefined, token)).body['lines'] as { kind: string }[]).filter((line) => line.kind === 'COMMISSION').length;
    return count;
  };
  const tag = async (code: string, token: string) => (await call('POST', '/v1/billing/partner', { code }, token)).body['outcome'];
  const codeActive = async (code: string) => (await call('GET', `/v1/public/reseller-codes/${code}`)).body['active'];

  let operator: Awaited<ReturnType<typeof organization>>;

  beforeAll(async () => {
    db = await startTestDatabase();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger: createLogger('api-test', { level: 'silent' }),
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      signup: { requiresApproval: true, operatorEmail: null, loginUrl: 'http://localhost:3000/login' },
      billing: { provider: billing, enforce: false },
      resellers: { payouts: new FixturePayoutProvider('http://localhost:3000/reseller/connect/fixture'), clock: () => now, examBanks: banks },
    });
    operator = await organization('Operator', 'pactlab-ops.example');
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [operator.userId]);
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  }, 60_000);

  it('acceptance: modules in sequence → fail → refused inside 24 hours → pass a fresh draw → the link attributes only from the pass', async () => {
    const partner = await reseller('Meridian');
    const early = await organization('Early', 'early.example');
    // In training: the link does not resolve, the code tags nobody, registrations are refused, the kit is locked.
    expect((await view(partner.token)).state).toBe('IN_TRAINING');
    expect(await codeActive(partner.code)).toBe(false);
    expect(await tag(partner.code, early.token)).toBe('NONE');
    expect((await call('GET', '/v1/billing/partner', undefined, early.token)).body).toMatchObject({ tagged: false });
    expect((await call('POST', '/v1/reseller/registrations', { prospectName: 'Prospect (synthetic)', prospectDomain: 'prospect.example', note: '' }, partner.token)).body).toMatchObject({ code: 'CERTIFICATION_REQUIRED' });
    expect((await call('GET', '/v1/reseller/certification/kit/pactlab-logo.png', undefined, partner.token)).status).toBe(403);
    expect((await call('GET', '/v1/reseller', undefined, partner.token)).body['certification']).toEqual({ state: 'IN_TRAINING', certifiedVersion: null, commerceActive: false });

    // Modules unlock in sequence: module 3 stays locked until module 2 is watched.
    expect((await view(partner.token)).modules.map((m) => m.unlocked)).toEqual([true, false, false, false]);
    await call('POST', '/v1/reseller/certification/modules/1/watched', { via: 'PLAYER' }, partner.token);
    expect((await call('POST', '/v1/reseller/certification/modules/3/watched', { via: 'MANUAL' }, partner.token)).body).toMatchObject({ code: 'MODULE_LOCKED' });
    expect((await view(partner.token)).modules.map((m) => m.unlocked)).toEqual([true, true, false, false]);
    expect((await call('POST', '/v1/reseller/certification/attempts', {}, partner.token)).body).toMatchObject({ code: 'EXAM_MODULES_INCOMPLETE' });
    await call('POST', '/v1/reseller/certification/modules/2/watched', { via: 'MANUAL' }, partner.token);
    expect((await view(partner.token)).modules.map((m) => m.unlocked)).toEqual([true, true, true, false]);
    await watchAll(partner.token); // re-watching changes nothing
    expect((await view(partner.token)).modules.every((m) => m.watched && m.unlocked)).toBe(true);

    // Attempt 1: 25 questions, stratified, no answer key anywhere in what the candidate receives; failed.
    const first = await sit(partner.token, false);
    expect(first.attempt.questions).toHaveLength(25);
    expect(first.attempt.questions.filter((q) => q.section === 'B').length).toBeGreaterThanOrEqual(5);
    expect(first.attempt.questions.filter((q) => q.section === 'D').length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(first.attempt)).not.toMatch(/"answer"|rationale|✓/);
    expect(first.result).toMatchObject({ status: 'FAILED', score: 0, total: 25, passMark: 20 });
    expect(first.result.restudy.map((r) => r.module)).toEqual([1, 2, 3, 4]);
    expect(JSON.stringify(first.result)).not.toMatch(/"answer"|options|prompt/);
    // A finished attempt never shows its questions again.
    expect((await call('GET', `/v1/reseller/certification/attempts/${first.attempt.id}`, undefined, partner.token)).body['questions']).toEqual([]);

    // Refused inside 24 hours, with when it may be retaken.
    expect((await call('POST', '/v1/reseller/certification/attempts', {}, partner.token)).body).toMatchObject({ code: 'EXAM_COOLDOWN' });
    now = new Date(now.getTime() + 23 * HOUR);
    const waiting = await view(partner.token);
    expect(waiting.exam).toMatchObject({ eligible: false, refusal: 'COOLDOWN' });
    expect(new Date(waiting.exam!.retryAt!).getTime()).toBeGreaterThan(now.getTime());
    now = new Date(now.getTime() + 2 * HOUR);

    // Attempt 2: a fresh draw; passed. Stamped with version 1 and the date.
    const second = await sit(partner.token, true);
    expect(second.attempt.id).not.toBe(first.attempt.id);
    expect(second.attempt.questions.map((q) => `${q.questionId}:${q.options.join('|')}`)).not.toEqual(first.attempt.questions.map((q) => `${q.questionId}:${q.options.join('|')}`));
    expect(second.result).toMatchObject({ status: 'PASSED', score: 25, restudy: [] });
    const certified = await view(partner.token);
    expect(certified).toMatchObject({ state: 'CERTIFIED', certifiedVersion: 1, commerceActive: true, certificateAvailable: true });
    expect(certified.attempts.map((a) => a.status)).toEqual(['PASSED', 'FAILED']);
    expect((await call('POST', '/v1/reseller/certification/attempts', {}, partner.token)).body).toMatchObject({ code: 'EXAM_ALREADY_CERTIFIED' });

    // From the moment of the pass: the link resolves and a test client is attributed.
    expect(await codeActive(partner.code)).toBe(true);
    const client = await organization('Client', 'client.example');
    expect(await tag(partner.code, client.token)).toBe('TAGGED');
    expect((await call('GET', '/v1/billing/partner', undefined, client.token)).body).toMatchObject({ tagged: true, partner: 'Meridian Advisory' });
    expect((await call('GET', '/v1/reseller/certification/kit', undefined, partner.token)).body).toEqual({ unlocked: true, assets: ['pactlab-logo.png', 'pactlab-icon.png'] });
    const logo = await call('GET', '/v1/reseller/certification/kit/pactlab-logo.png', undefined, partner.token);
    expect(logo.status).toBe(200);
    expect(logo.headers['content-type']).toBe('image/png');

    // The certificate: name, date and exam version.
    const certificate = await call('GET', '/v1/reseller/certification/certificate', undefined, partner.token);
    expect(certificate.status).toBe(200);
    expect(certificate.headers['content-type']).toBe('application/pdf');
    const text = await pdfText(Buffer.from(certificate.raw));
    expect(text).toContain('Meridian Advisory');
    expect(text).toContain('Exam version 1');
    expect(text).toContain(`Certified on ${certified.certifiedAt!.slice(0, 10)}`);
    expect(Buffer.from((await call('GET', '/v1/reseller/certification/certificate', undefined, partner.token)).raw).equals(Buffer.from(certificate.raw))).toBe(true);

    // The admin console: certified, with both attempts listed and scored.
    const listed = (await call('GET', '/v1/admin/reseller-certification/resellers?state=CERTIFIED&limit=100', undefined, operator.token)).body['items'] as Body[];
    expect(listed.find((row) => row['id'] === partner.resellerId)).toMatchObject({ state: 'CERTIFIED', certifiedVersion: 1, attempts: 2, lastStatus: 'PASSED', lastScore: 25 });
    const history = (await call('GET', `/v1/admin/reseller-certification/resellers/${partner.resellerId}/attempts`, undefined, operator.token)).body['items'] as ExamAttemptSummaryView[];
    expect(history.map((a) => [a.status, a.score, a.total, a.examVersion])).toEqual([['PASSED', 25, 25, 1], ['FAILED', 0, 25, 1]]);

    // Publishing bank version 2: recert required. The existing client's payment still accrues; a new client is not attributed.
    const published = await call('POST', '/v1/admin/reseller-certification/publish', { version: 2 }, operator.token);
    expect(published.body).toMatchObject({ published: 2 });
    expect(published.body['recertRequired']).toBeGreaterThanOrEqual(1);
    expect((await view(partner.token))).toMatchObject({ state: 'RECERT_REQUIRED', certifiedVersion: 1, commerceActive: false });
    expect(await codeActive(partner.code)).toBe(false);
    await buyPact(client.token);
    expect(await commissions(partner.token)).toBe(1);
    const late = await organization('Late', 'late.example');
    expect(await tag(partner.code, late.token)).toBe('NONE');
    expect((await call('GET', '/v1/billing/partner', undefined, late.token)).body).toMatchObject({ tagged: false });
    // The client tagged before keeps its partner.
    expect((await call('GET', '/v1/billing/partner', undefined, client.token)).body).toMatchObject({ tagged: true });

    // Re-certifying on version 2 resumes attribution.
    const recert = await sit(partner.token, true);
    expect(recert.attempt.examVersion).toBe(2);
    expect(await view(partner.token)).toMatchObject({ state: 'CERTIFIED', certifiedVersion: 2 });
    expect(await tag(partner.code, late.token)).toBe('TAGGED');

    // Revoking pauses new attribution at once, and the action is in the audit log.
    expect((await call('POST', `/v1/admin/reseller-certification/resellers/${partner.resellerId}`, { action: 'REVOKE', reason: 'Quoted figures outside the kit' }, operator.token)).body).toEqual({ state: 'REVOKED' });
    expect(await codeActive(partner.code)).toBe(false);
    const afterRevoke = await organization('After', 'after.example');
    expect(await tag(partner.code, afterRevoke.token)).toBe('NONE');
    expect((await call('GET', '/v1/reseller/certification/certificate', undefined, partner.token)).status).toBe(403);
    const audit = (await call('GET', '/v1/audit-events?limit=100', undefined, operator.token)).body['items'] as { action: string; targetId: string }[];
    expect(audit).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'reseller.certification_revoked', targetId: partner.resellerId }), expect.objectContaining({ action: 'reseller.certification_published', targetId: '2' })]));
    const trail = (await call('GET', '/v1/reseller/activity?limit=100', undefined, partner.token)).body['items'] as { action: string; detail: Body }[];
    expect(trail.find((event) => event.action === 'reseller.certification_revoked')?.detail).toMatchObject({ reason: 'Quoted figures outside the kit' });
    // Revoked: no retake; reinstating returns to certified (they passed the current version).
    expect((await call('POST', '/v1/reseller/certification/attempts', {}, partner.token)).body).toMatchObject({ code: 'EXAM_REVOKED' });
    expect((await call('POST', `/v1/admin/reseller-certification/resellers/${partner.resellerId}`, { action: 'REINSTATE', reason: 'Reviewed with Kumar' }, operator.token)).body).toEqual({ state: 'CERTIFIED' });
    expect(await codeActive(partner.code)).toBe(true);
  }, 60_000);

  it('exemption: Kumar keeps one reseller attributing through a new version, with a recorded reason', async () => {
    const partner = await reseller('Exempt');
    await certify(partner.token);
    await call('POST', '/v1/admin/reseller-certification/publish', { version: 3 }, operator.token);
    expect((await view(partner.token)).state).toBe('RECERT_REQUIRED');
    // Exempting applies only to a reseller who needs to re-certify, and needs a reason.
    expect((await call('POST', `/v1/admin/reseller-certification/resellers/${partner.resellerId}`, { action: 'EXEMPT', reason: 'ok' }, operator.token)).status).toBe(400);
    expect((await call('POST', `/v1/admin/reseller-certification/resellers/${partner.resellerId}`, { action: 'EXEMPT', reason: 'Recorded the v3 changes with them by call' }, operator.token)).body).toEqual({ state: 'CERTIFIED' });
    expect(await codeActive(partner.code)).toBe(true);
    const listed = (await call('GET', '/v1/admin/reseller-certification/resellers?state=CERTIFIED&limit=100', undefined, operator.token)).body['items'] as Body[];
    expect(listed.find((row) => row['id'] === partner.resellerId)).toMatchObject({ exemptVersion: 3, note: 'Recorded the v3 changes with them by call' });
    expect((await call('POST', `/v1/admin/reseller-certification/resellers/${partner.resellerId}`, { action: 'EXEMPT', reason: 'Again, already certified' }, operator.token)).body).toMatchObject({ code: 'CERTIFICATION_EXEMPT_REFUSED' });
    // Publishing is the next version only; a version not in the repo is refused.
    expect((await call('POST', '/v1/admin/reseller-certification/publish', { version: 3 }, operator.token)).body).toMatchObject({ code: 'EXAM_VERSION_NOT_NEXT' });
    expect((await call('POST', '/v1/admin/reseller-certification/publish', { version: 9 }, operator.token)).body).toMatchObject({ code: 'EXAM_BANK_MISSING' });
  }, 60_000);

  it('a 30-minute limit: answers after it do not count and the attempt fails', async () => {
    const partner = await reseller('Slow');
    await watchAll(partner.token);
    const attempt = (await call('POST', '/v1/reseller/certification/attempts', {}, partner.token)).body as unknown as ExamAttemptView;
    // Starting again while it runs continues the same draw.
    expect(((await call('POST', '/v1/reseller/certification/attempts', {}, partner.token)).body as unknown as ExamAttemptView).id).toBe(attempt.id);
    now = new Date(now.getTime() + 32 * 60_000);
    const late = await call('POST', `/v1/reseller/certification/attempts/${attempt.id}/submit`, { answers: answersFor(attempt, true) }, partner.token);
    // Graded, but recorded as expired: a failure, even with every answer right.
    expect(late.body).toMatchObject({ status: 'EXPIRED', score: 25 });
    expect((await view(partner.token)).attempts[0]).toMatchObject({ status: 'EXPIRED' });
    expect((await view(partner.token)).state).toBe('IN_TRAINING');
    expect((await call('POST', '/v1/reseller/certification/attempts', {}, partner.token)).body).toMatchObject({ code: 'EXAM_COOLDOWN' });
  }, 60_000);

  it('walls: only resellers reach their certification; only operators reach the console; videos keep the embed id only', async () => {
    const outsider = await organization('Outsider', 'outsider.example');
    const partner = await reseller('Viewer');
    expect((await call('GET', '/v1/reseller/certification', undefined, outsider.token)).status).toBe(403);
    expect((await call('POST', '/v1/reseller/certification/attempts', {}, outsider.token)).status).toBe(403);
    for (const path of ['/v1/admin/reseller-certification', '/v1/admin/reseller-certification/resellers', `/v1/admin/reseller-certification/resellers/${partner.resellerId}/attempts`]) {
      expect((await call('GET', path, undefined, partner.token)).status).toBe(403);
    }
    expect((await call('POST', '/v1/admin/reseller-certification/publish', { version: 9 }, partner.token)).status).toBe(403);
    expect((await call('PUT', '/v1/admin/reseller-certification/modules/1', { url: 'https://vimeo.com/76979871' }, partner.token)).status).toBe(403);

    expect((await call('PUT', '/v1/admin/reseller-certification/modules/1', { url: 'https://vimeo.com/76979871' }, operator.token)).body).toEqual({ saved: true });
    expect((await call('PUT', '/v1/admin/reseller-certification/modules/2', { url: 'https://example.com/video' }, operator.token)).body).toMatchObject({ code: 'VIDEO_URL_UNSUPPORTED' });
    expect((await view(partner.token)).modules[0]!.video).toEqual({ provider: 'VIMEO', embedId: '76979871' });
    const overview = (await call('GET', '/v1/admin/reseller-certification', undefined, operator.token)).body as { published: { version: number; matchesRepo: boolean }[] };
    expect(overview.published.find((row) => row.version === 1)).toMatchObject({ matchesRepo: true });
    expect((await call('PUT', '/v1/admin/reseller-certification/modules/1', { url: null }, operator.token)).body).toEqual({ saved: true });
    expect((await view(partner.token)).modules[0]!.video).toBeNull();
    // The answer key never reaches a candidate: no response a reseller can read carries it.
    const readable = JSON.stringify([await view(partner.token), (await call('GET', '/v1/reseller', undefined, partner.token)).body]);
    expect(readable).not.toMatch(/rationale|"answer"/);
  });
});
