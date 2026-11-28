import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { loiContent, defaultLoiFields, DEFAULT_LOI_FIELDS } from '../close/loi-content';
import { loiPdf } from '../close/loi-pdf';
import { SIGN_ANCHORS, termSheetPdf } from '../close/term-sheet';
import { pactReportPdf } from '../reports/report-pdf';
import type { PactReportModel } from '../reports/report-model';
import { DOCUMENT_CATALOGS, documentCopy } from './catalogs';
import { DOCUMENT_LANGUAGES, EN_DOCUMENTS, resolveDocumentLanguage } from './document-copy';

async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' '));
  return pages.join('\n');
}

/** The names of the fonts a PDF embeds (object streams decoded). */
async function embeddedFonts(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes);
  return pdf.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) => (object instanceof PDFDict && object.get(PDFName.of('Type'))?.toString() === '/FontDescriptor' ? [object.get(PDFName.of('FontName'))?.toString() ?? ''] : []));
}

/** Every key path of a catalog (functions and strings are leaves), so a translation must have exactly the source's keys. */
function shape(value: unknown, path = ''): string[] {
  if (typeof value === 'function' || typeof value === 'string' || value === null || value === undefined || Array.isArray(value)) return [path];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => shape(child, `${path}.${key}`));
}
const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

const terms = [
  { lever: 'PURCHASE_PRICE', amount: '1234567.50', currency: 'EUR', note: 'Kaufpreis frei von Barmitteln und Schulden.' },
  { lever: 'ESCROW', amount: '250000.00', currency: 'EUR', note: '', dueOn: null },
];
const yen = [
  { lever: 'PURCHASE_PRICE', amount: '150000000.00', currency: 'JPY', note: '現金・負債を除く株式の価格。' },
  { lever: 'FINANCING_CONTINGENCY', amount: '20000000.00', currency: 'JPY', note: '', dueOn: '2027-01-15' },
];

describe('document catalogs (T-174c)', () => {
  it('every language has exactly the English keys, with nothing left empty', () => {
    const source = shape(EN_DOCUMENTS).sort();
    for (const language of DOCUMENT_LANGUAGES) {
      const copy = DOCUMENT_CATALOGS[language];
      expect(copy.language).toBe(language);
      expect(shape(copy).sort(), language).toEqual(source);
      expect(strings(copy).filter((text) => text.trim() === ''), language).toEqual([]);
      expect(copy.loi.defaultConditions.length).toBe(EN_DOCUMENTS.loi.defaultConditions.length);
      // A translation says what it was translated from; the source never does.
      expect(Boolean(copy.translatedFrom)).toBe(language !== 'en');
    }
  });

  it('a document is written in the pact’s language, else the organization’s, else English', () => {
    expect(resolveDocumentLanguage('de', 'ja')).toBe('de');
    expect(resolveDocumentLanguage(null, 'ja-JP')).toBe('ja');
    expect(resolveDocumentLanguage(undefined, 'es')).toBe('en');
  });

  it('English letters keep their wording: the default fields are unchanged', () => {
    expect(defaultLoiFields()).toEqual(DEFAULT_LOI_FIELDS);
    expect(defaultLoiFields(documentCopy('de')).expenses).toContain('Jede Partei');
  });
});

describe('term sheet and letter of intent in the pact’s language (T-174c)', () => {
  const sheet = { dealName: 'Projekt Nord', buyerName: 'Käufer GmbH (synthetic)', sellerName: 'Verkäufer AG (synthetic)', version: 2, agreedAt: '2026-11-07T10:00:00.000Z', terms, signatories: { buyer: 'Anna Käufer', seller: 'Bernd Verkäufer' } };

  it('a German EUR term sheet reads German throughout, euros in de-DE', async () => {
    const text = await pdfText((await termSheetPdf(sheet, documentCopy('de'))).bytes);
    for (const expected of ['Term Sheet', 'Käufer: Käufer GmbH (synthetic)', 'Vereinbarte Version 2, 07.11.2026', 'Kaufpreis: 1.234.567,50 EUR', 'Treuhandeinbehalt: 250.000,00 EUR', 'Für den Käufer: Anna Käufer', SIGN_ANCHORS.BUYER, 'Aus dem Englischen übersetzt']) expect(text).toContain(expected);
    for (const english of ['Buyer:', 'Agreed version', 'Purchase price', 'For the buyer', 'EUR 1,234,567.50']) expect(text).not.toContain(english);
    expect(text).not.toContain('?');
  });

  it('a Japanese JPY term sheet embeds Noto Sans JP and prints yen with no replacement glyphs', async () => {
    const { bytes, sha256 } = await termSheetPdf({ ...sheet, dealName: '桜プロジェクト', buyerName: '株式会社買い手（synthetic）', sellerName: '売り手株式会社（synthetic）', terms: yen, signatories: { buyer: '山田 太郎', seller: '佐藤 花子' } }, documentCopy('ja'));
    const text = await pdfText(bytes);
    for (const expected of ['タームシート', '桜プロジェクト', '買い手：株式会社買い手（synthetic）', '買収価格：JPY 150,000,000', 'ファイナンス条件：JPY 20,000,000、資金調達の完了期限 2027/01/15', '買い手を代表して：山田 太郎', '英語からの翻訳']) expect(text.replace(/\s+/g, ' ')).toContain(expected);
    expect(text).not.toContain('?');
    expect(text).not.toMatch(/JPY [\d,]+\.\d/);
    expect((await embeddedFonts(bytes)).some((name) => name.includes('NotoSansJP'))).toBe(true);
    // Deterministic: the same agreed version is the same document, so a sent sheet is matched by its digest.
    expect((await termSheetPdf({ ...sheet, dealName: '桜プロジェクト', buyerName: '株式会社買い手（synthetic）', sellerName: '売り手株式会社（synthetic）', terms: yen, signatories: { buyer: '山田 太郎', seller: '佐藤 花子' } }, documentCopy('ja'))).sha256).toBe(sha256);
  });

  it('a Japanese letter of intent is Japanese, labelled as translated, and keeps its language in the snapshot', async () => {
    const copy = documentCopy('ja');
    const content = loiContent({ dealName: '桜プロジェクト', buyerName: '株式会社買い手', sellerName: '売り手株式会社', termsVersion: 3, agreedAt: '2026-11-07T10:00:00.000Z', terms: yen, fields: { ...defaultLoiFields(copy), governingLaw: '日本', targetSigningDate: '2027-02-01' } }, copy);
    expect(content.language).toBe('ja');
    const text = (await pdfText((await loiPdf(content, { version: 1, issuedAt: '2026-11-10T00:00:00.000Z', signatories: { buyer: '山田 太郎', seller: '佐藤 花子' } })).bytes)).replace(/\s+/g, '');
    for (const expected of ['意向表明書', '法的拘束力のない条項', '法的拘束力のある条項', '買収価格：JPY150,000,000', '本書は日本の法律に準拠します。', '英語からの翻訳', '弁護士の確認']) expect(text).toContain(expected.replace(/\s+/g, ''));
    expect(text).not.toContain('?');
  });

  it('a letter sent before languages existed (no language) is English', async () => {
    const content = loiContent({ dealName: 'D', buyerName: 'B', sellerName: 'S', termsVersion: 1, agreedAt: '2026-11-07T10:00:00.000Z', terms, fields: { ...DEFAULT_LOI_FIELDS, governingLaw: 'Delaware' } });
    const { language: _language, ...legacy } = content;
    const text = await pdfText((await loiPdf(legacy, { version: 1, issuedAt: '2026-11-10T00:00:00.000Z', signatories: { buyer: 'x', seller: 'y' } })).bytes);
    expect(text).toContain('Non-binding provisions');
    expect(text).toContain('EUR 1,234,567.50');
  });
});

describe('pact report in the pact’s language (T-174c)', () => {
  const model = (currency: string, title: string, low: string, high: string): PactReportModel =>
    ({
      kind: 'PACT',
      side: 'BUYER',
      deal: { id: 'd', name: 'Pact', targetName: 'Target (synthetic)', stage: 'DILIGENCE', phase: 'DILIGENCE', status: 'ACTIVE', baseCurrency: currency, createdAt: '2026-10-01T00:00:00Z', parties: [{ role: 'BUYER', name: 'B' }] },
      financing: null,
      evidence: null,
      findings: [{ id: 'f', title, domain: 'FINANCIAL', severity: 'HIGH', status: 'ACCEPTED', direction: -1, pricedRisk: { type: 'ESCROW', currency, low, high, basis: 'x' }, valueConfirmation: null, directionRationale: null, updatedAt: '2026-11-01T00:00:00Z' }],
      claims: null,
      valuation: null,
      terms: { side: 'BUYER', proposed: null },
      postClose: null,
      qoe: null,
      captured: { valuationRunIds: [], findingsCount: 1 },
    }) as PactReportModel;
  const meta = { organizationName: 'Org (synthetic)', version: 1, generatedAt: new Date('2026-11-03T09:30:00Z'), generatedByName: 'Kim', dataAsOf: new Date('2026-11-03T09:30:00Z') };

  it('German with euros in de-DE', async () => {
    const copy = documentCopy('de');
    const text = await pdfText((await pactReportPdf(model('EUR', 'Kundenkonzentration', '1234567.50', '2500000.00'), { ...meta, copy, title: copy.report.titles.pact('Pact'), subtitle: 'Target' })).bytes);
    for (const expected of ['Pact-Bericht: Pact', 'Überblick', 'Basiswährung', 'Befunde', 'Kundenkonzentration', 'Risiko', '1.234.567,50 EUR – 2.500.000,00', 'Datenstand', 'Seite 1 von 1']) expect(text).toContain(expected);
    for (const english of ['Overview', 'Base currency', 'Data as of', 'Page 1 of']) expect(text).not.toContain(english);
  });

  it('Japanese with an embedded font, yen formatting and no "?"', async () => {
    const copy = documentCopy('ja');
    const { bytes } = await pactReportPdf(model('JPY', '顧客集中のリスク', '10000000', '25000000'), { ...meta, copy, title: copy.report.titles.pact('桜プロジェクト'), subtitle: '対象会社' });
    const text = await pdfText(bytes);
    for (const expected of ['案件レポート：桜プロジェクト', '概要', '基準通貨', '指摘事項', '顧客集中のリスク', 'JPY 10,000,000 – 25,000,000', '承認済み']) expect(text).toContain(expected);
    expect(text).not.toContain('?');
    expect((await embeddedFonts(bytes)).some((name) => name.includes('NotoSansJP'))).toBe(true);
  });
});
