import 'reflect-metadata';
import { crc32, deflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { defaultPromptRegistry, ScriptedModelTransport, TransportClaudeGateway } from '@pactlab/ai';
import { seedSynthetic } from '@pactlab/db/seed';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import { demoModelResponse, seedDemo } from '../demo-seed/seed';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';
import { ReportsService } from './reports.service';

const SECRET = 'reports-test-secret-'.padEnd(48, 'x');
const CHARLIE = '01900000-0000-7000-8000-00000000c001';
const TROUBLED = '01900000-0000-7000-8c00-0000000d0002';
type Body = Record<string, unknown>;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

/** Images painted on the first page. */
async function coverImages(bytes: Buffer): Promise<number> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const operators = await (await doc.getPage(1)).getOperatorList();
  return operators.fnArray.filter((fn) => fn === pdfjs.OPS.paintImageXObject).length;
}

async function pdfText(bytes: Buffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' '));
  return pages.join('\n');
}

/** T-110 acceptance: executive and pact reports, versioned and immutable, confidential per organization. */
describe('reports', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  const mail = new CapturingEmailSender();
  const sessions = new Map<string, string>();
  const store = new InMemoryObjectStore();

  async function call(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: Body, bearer?: string) {
    const response = await app.inject({ method, url, headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.headers['content-type']?.includes('json') ? response.json() : {}) as Body, raw: response.rawPayload, headers: response.headers };
  }
  async function signIn(email: string): Promise<string> {
    const known = sessions.get(email);
    if (known) return known;
    const before = mail.sent.length;
    await call('POST', '/v1/auth/email/start', { email });
    for (let i = 0; i < 50 && mail.sent.length === before; i += 1) await new Promise((r) => setTimeout(r, 10));
    const code = /\b(\d{6})\b/.exec(mail.sent.at(-1)?.text ?? '')?.[1];
    const token = (await call('POST', '/v1/auth/email/verify', { email, code })).body['token'] as string;
    sessions.set(email, token);
    return token;
  }
  async function generate(token: string, payload: Body) {
    const started = await call('POST', '/v1/reports', payload, token);
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    await app.get(ReportsService, { strict: false }).whenIdle();
    return started.body as { id: string; version: number };
  }
  const download = async (token: string, id: string) => {
    const response = await call('GET', `/v1/reports/${id}/pdf`, undefined, token);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('application/pdf');
    return response.raw;
  };

  beforeAll(async () => {
    db = await startTestDatabase();
    await seedSynthetic(db.owner, db.prisma);
    const synthetic = { modelId: 'synthetic-fixture', effort: 'low' } as const;
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger: createLogger('api-test', { level: 'silent' }),
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      foresightAutoBaseline: false,
      uploads: { objectStore: store, malwareScanner: new SignatureMalwareScanner() },
      documents: { objectStore: store, malwareScanner: new SignatureMalwareScanner(), gateway: new TransportClaudeGateway({ transport: new ScriptedModelTransport(demoModelResponse), registry: defaultPromptRegistry(), routes: { balanced: synthetic, deep_review: synthetic, fast: synthetic } }) },
    });
    await seedDemo(app, db.prisma);
  }, 300_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('the executive report lists every pact the organization can see, with a roll-up made from them', async () => {
    const token = await signIn('lead@charlie.example');
    const report = await generate(token, { scope: 'EXECUTIVE' });
    const history = (await call('GET', '/v1/reports?scope=EXECUTIVE', undefined, token)).body['items'] as { id: string; status: string; captured: { pactCount: number } }[];
    const entry = history.find((item) => item.id === report.id)!;
    expect(entry.status).toBe('READY');
    const deals = (await call('GET', '/v1/deals', undefined, token)).body['items'] as { name: string }[];
    expect(entry.captured.pactCount).toBe(deals.length);
    const text = await pdfText(await download(token, report.id));
    expect(text).toContain('Executive report');
    expect(text).toContain('Every total above is the sum of the pacts listed below.');
    for (const deal of deals) expect(text.replace(/\s+/g, ' ')).toContain(deal.name.slice(0, 20));
    expect(text).toMatch(/Page 1 of \d+/);
    expect(text).toContain('v1');
    // On the Pactlab kit, a report says nothing about being powered by anything.
    expect(text).not.toContain('Prepared with Pactlab');
  });

  it('a branded organization’s report carries its brand, stamped: a rebrand never changes an earlier version (T-123)', async () => {
    const token = await signIn('lead@charlie.example');
    const [org] = (await db.owner.query<{ organization_id: string; name: string }>(
      `SELECT m.organization_id, o.name FROM organization_memberships m JOIN users u ON u.id = m.user_id JOIN organizations o ON o.id = m.organization_id WHERE u.email = 'lead@charlie.example' LIMIT 1`,
    )).rows as [{ organization_id: string; name: string }];
    // A real 2×2 PNG, stored as the organization's logo.
    const row = Buffer.from([0, 255, 0, 0, 0, 0, 255, 0]);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0])),
      pngChunk('IDAT', deflateSync(Buffer.concat([row.subarray(0, 7), row.subarray(0, 7)]))),
      pngChunk('IEND', Buffer.alloc(0)),
    ]);
    const logoKey = `${org.organization_id}/${org.organization_id}/brand-logo.png`;
    await store.put(logoKey, new Uint8Array(png));
    await db.owner.query(
      `INSERT INTO organization_brand_kits (organization_id, source, logo_object_key, logo_content_type, logo_width, logo_height, accent_color, primary_color, font, updated_at)
       VALUES ($1, 'EDITED', $2, 'image/png', 2, 2, '#1a7f37', '#0b1f4d', 'SOURCE_SERIF', now())`,
      [org.organization_id, logoKey],
    );
    const branded = await generate(token, { scope: 'EXECUTIVE' });
    const bytes = await download(token, branded.id);
    const text = await pdfText(bytes);
    expect(text).toContain('Prepared with Pactlab');
    // The organization's logo on the cover, and the Pactlab icon beside "Prepared with Pactlab" in the footer.
    expect(await coverImages(bytes)).toBe(2);
    const document = await PDFDocument.load(bytes);
    expect(document.getAuthor()).toBe(org.name);
    const history = (await call('GET', '/v1/reports?scope=EXECUTIVE', undefined, token)).body['items'] as { id: string; captured: { brand: { font: string; accentColor: string; logoSha256: string | null } } }[];
    expect(history.find((item) => item.id === branded.id)?.captured.brand).toMatchObject({ font: 'SOURCE_SERIF', accentColor: '#1a7f37' });
    expect(history.find((item) => item.id === branded.id)?.captured.brand.logoSha256).toMatch(/^[0-9a-f]{64}$/);

    // Rebrand, then make a new version: the earlier one is byte-for-byte what it was.
    await db.owner.query(`UPDATE organization_brand_kits SET accent_color = '#e11d48', font = 'INTER', logo_object_key = NULL, logo_content_type = NULL WHERE organization_id = $1`, [org.organization_id]);
    const after = await generate(token, { scope: 'EXECUTIVE' });
    expect(Buffer.compare(await download(token, branded.id), bytes)).toBe(0);
    // No logo now: the organization's name prints as a wordmark on the cover.
    const afterBytes = await download(token, after.id);
    expect(await pdfText(afterBytes)).toContain(org.name);
    // No organization logo: only the footer's Pactlab icon is an image.
    expect(await coverImages(afterBytes)).toBe(1);
    await db.owner.query(`DELETE FROM organization_brand_kits WHERE organization_id = $1`, [org.organization_id]);
  });

  it('a pact report reproduces findings, the bridge and the persona; a new version never changes the old one', async () => {
    const token = await signIn('lead@charlie.example');
    const v1 = await generate(token, { scope: 'PACT', dealId: TROUBLED });
    const firstBytes = await download(token, v1.id);
    const text = await pdfText(firstBytes);
    const findings = (await call('GET', `/v1/deals/${TROUBLED}/findings`, undefined, token)).body['items'] as { title: string }[];
    for (const finding of findings.slice(0, 3)) expect(text.replace(/\s+/g, ' ')).toContain(finding.title.slice(0, 30));
    expect(text).toContain('Purchase-price bridge');
    expect(text).toContain('Priced as');

    // The deal moves: a new finding. v2 shows it; v1's stored bytes are exactly as before.
    const created = await call('POST', `/v1/deals/${TROUBLED}/findings`, { domain: 'FINANCIAL', title: 'Late-added synthetic finding for v2', description: 'Synthetic.', severity: 'LOW', confidence: 'HIGH' }, token);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const v2 = await generate(token, { scope: 'PACT', dealId: TROUBLED });
    expect(v2.version).toBe(v1.version + 1);
    expect(Buffer.compare(await download(token, v1.id), firstBytes)).toBe(0);
    expect(await pdfText(await download(token, v2.id))).toContain('Late-added synthetic finding for v2');
    expect(await pdfText(firstBytes)).not.toContain('Late-added synthetic finding for v2');
    const history = (await call('GET', `/v1/reports?dealId=${TROUBLED}`, undefined, token)).body['items'] as { version: number }[];
    expect(history.map((item) => item.version).slice(0, 2)).toEqual([v2.version, v1.version]);
    const audit = await db.owner.query(`SELECT action, count(*)::int AS n FROM audit_events WHERE action LIKE 'report.%' AND organization_id = $1 GROUP BY action ORDER BY action`, [CHARLIE]);
    expect((audit.rows as { action: string }[]).map((row) => row.action)).toEqual(['report.downloaded', 'report.generated']);
  });

  it('a pact report is written in the pact’s working language: German with euros, Japanese with yen and an embedded font (T-174c)', async () => {
    const token = await signIn('lead@charlie.example');
    const pact = async (name: string, currency: string, language: string, title: string, low: string, high: string) => {
      const created = await call('POST', '/v1/deals', { name, targetName: `${name} Ziel (synthetic)`, transactionType: 'PRIVATE_ACQUIRER', baseCurrency: currency }, token);
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const dealId = created.body['id'] as string;
      expect((await call('PATCH', `/v1/deals/${dealId}`, { workingLanguage: language }, token)).status).toBe(200);
      const finding = await call('POST', `/v1/deals/${dealId}/findings`, { domain: 'FINANCIAL', title, description: `${title} (synthetic).`, severity: 'HIGH', confidence: 'MEDIUM', direction: -1, pricedRisk: { type: 'ESCROW', currency, low, high, basis: 'Synthetic test exposure.' } }, token);
      expect(finding.status, JSON.stringify(finding.body)).toBe(201);
      const report = await generate(token, { scope: 'PACT', dealId });
      const entry = ((await call('GET', `/v1/reports?scope=PACT&dealId=${dealId}`, undefined, token)).body['items'] as { id: string; status: string; captured: { language: string } }[]).find((item) => item.id === report.id)!;
      expect(entry.status).toBe('READY');
      return { text: await pdfText(await download(token, report.id)), language: entry.captured.language };
    };

    const german = await pact('Projekt Nord', 'EUR', 'de', 'Kundenkonzentration', '1234567.50', '2500000.00');
    expect(german.language).toBe('de');
    for (const expected of ['Pact-Bericht: Projekt Nord', 'Überblick', 'Basiswährung', 'EUR', 'Befunde', 'Kundenkonzentration', '1.234.567,5 EUR – 2.500.000', 'Datenstand', 'Aus dem Englischen übersetzt']) expect(german.text).toContain(expected);
    for (const english of ['Overview', 'Base currency', 'Data as of', 'Findings', 'Page 1 of', 'EUR 1,234,567.50']) expect(german.text).not.toContain(english);

    const japanese = await pact('桜プロジェクト', 'JPY', 'ja', '顧客集中のリスク', '10000000', '25000000');
    expect(japanese.language).toBe('ja');
    for (const expected of ['案件レポート：桜プロジェクト', '概要', '基準通貨', '指摘事項', '顧客集中のリスク', 'JPY 10,000,000 – 25,000,000', 'データ基準日時', '英語からの翻訳']) expect(japanese.text).toContain(expected);
    expect(japanese.text).not.toContain('?');
    expect(japanese.text).not.toMatch(/JPY [\d,]+\.\d/);
  });

  it('a seller-side contributor gets their view only: no persona, no buyer pricing, no confirmed value', async () => {
    const userId = newId();
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, 'Seller contributor (synthetic)', 'seller@troubled-target.example')`, [userId, `pactlab|${userId}`]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'MEMBER')`, [newId(), CHARLIE, userId]);
    await db.owner.query(`INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role) VALUES ($1, $2, $3, $4, 'TARGET_CONTRIBUTOR')`, [newId(), CHARLIE, TROUBLED, userId]);
    const token = await signIn('seller@troubled-target.example');
    const report = await generate(token, { scope: 'PACT', dealId: TROUBLED });
    const text = await pdfText(await download(token, report.id));
    expect(text).toContain('Pact report');
    for (const secret of ['Priced as', 'Purchase-price bridge', 'Value confirmed, not paid for', 'Equity purchase price']) expect(text, secret).not.toContain(secret);
  });

  it('another organization can generate, list or download nothing of these', async () => {
    const orgId = newId();
    const userId = newId();
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, 'Elsewhere (synthetic)', $2, 'EMAIL_CODE', now())`, [orgId, `elsewhere-${orgId.slice(-8)}`]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, 'Elsewhere lead', 'lead@elsewhere-reports.example')`, [userId, `pactlab|${userId}`]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [newId(), orgId, userId]);
    const token = await signIn('lead@elsewhere-reports.example');
    expect((await call('POST', '/v1/reports', { scope: 'PACT', dealId: TROUBLED }, token)).status).toBe(404);
    expect((await call('GET', '/v1/reports', undefined, token)).body['items']).toEqual([]);
    const theirs = (await db.owner.query(`SELECT id FROM report_versions WHERE organization_id = $1 AND status = 'READY' LIMIT 1`, [CHARLIE])).rows[0] as { id: string };
    expect((await call('GET', `/v1/reports/${theirs.id}/pdf`, undefined, token)).status).toBe(404);
    // Their own executive report has none of Charlie's pacts.
    const own = await generate(token, { scope: 'EXECUTIVE' });
    expect(await pdfText(await download(token, own.id))).toContain('No pacts yet.');
  });
});
