import { D } from '@pactlab/calculations';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { documentColors, drawPreparedWith, PACTLAB_ICON, type DocumentBrand } from '../brand/document-brand';
import { documentFontFile } from '../document-copy/catalogs';
import { EN_DOCUMENTS, enumLabel, type DocumentCopy } from '../document-copy/document-copy';
import { formatMoney as formatSharedMoney, formatMoneyRange } from '@pactlab/domain';
import type { ExecutiveReportModel, Money, PactReportModel } from './report-model';

/**
 * Report PDFs (T-110): A4 pages in the Pactlab brand (Manrope, navy and indigo, the logo), real
 * tables that wrap and carry over pages, and on every page the version, "data as of" and a
 * confidentiality line. A document a partner can forward, not a screenshot of the app.
 */

export interface ReportStamp {
  title: string;
  subtitle: string;
  organizationName: string;
  version: number;
  generatedAt: Date;
  generatedByName: string;
  dataAsOf: Date;
  /** The generating organization's kit (T-123), stamped at generation; absent or null: Pactlab's. */
  brand?: DocumentBrand | null;
  /** The language it is written in (T-174c): the pact's working language; absent, English. */
  copy?: DocumentCopy;
}

const LOGO = resolve(import.meta.dirname, '../../assets/brand/pactlab-logo.png');

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const NAVY = rgb(0.043, 0.078, 0.18);
const INDIGO = rgb(0.31, 0.27, 0.9);
const MUTED = rgb(0.4, 0.43, 0.5);
const RULE = rgb(0.86, 0.87, 0.9);
const STRIPE = rgb(0.965, 0.97, 0.98);

/** Documents show money by ISO code (`USD 1,234.50`, `1.234,50 EUR`), through the shared formatter (T-170), in the document's locale. */
export const formatMoney = (money: Money | null | undefined, copy: DocumentCopy = EN_DOCUMENTS): string => formatSharedMoney(money, copy.locale ? { locale: copy.locale } : {});
const rangeIn = (copy: DocumentCopy) => (low: string, high: string, currency: string) => formatMoneyRange(low, high, currency, copy.locale ? { locale: copy.locale } : {});

export class ReportWriter {
  private page!: PDFPage;
  private y = 0;
  private readonly pages: PDFPage[] = [];

  private constructor(
    readonly pdf: PDFDocument,
    private readonly fonts: { regular: PDFFont; semibold: PDFFont; bold: PDFFont },
    private readonly logo: PDFImage | null,
    private readonly meta: ReportStamp,
    private readonly colors: { ink: ReturnType<typeof rgb>; accent: ReturnType<typeof rgb> },
    readonly copy: DocumentCopy,
  ) {}

  static async create(meta: ReportStamp): Promise<ReportWriter> {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    pdf.setTitle(`${meta.title} — v${meta.version}`);
    const brand = meta.brand ?? null;
    const copy = meta.copy ?? EN_DOCUMENTS;
    // A translation declares its language (English documents are left exactly as they were).
    if (copy.locale) pdf.setLanguage(copy.locale);
    pdf.setAuthor(brand ? brand.name : 'Pactlab');
    pdf.setCreator('Pactlab');
    pdf.setCreationDate(meta.generatedAt);
    pdf.setModificationDate(meta.generatedAt);
    pdf.setProducer('Pactlab reports');
    const fonts = {
      // Japanese embeds Noto Sans JP (the brand fonts carry no Japanese glyphs); subset, so only the glyphs used.
      regular: await pdf.embedFont(documentFontFile(copy.language, brand?.font, 400), { subset: true }),
      semibold: await pdf.embedFont(documentFontFile(copy.language, brand?.font, 600), { subset: true }),
      bold: await pdf.embedFont(documentFontFile(copy.language, brand?.font, 700), { subset: true }),
    };
    const logo = await (async (): Promise<PDFImage | null> => {
      try {
        // A branded organization's own logo; with only an SVG (or none) its name prints as a wordmark.
        if (brand) return brand.logo ? await (brand.logo.type === 'image/png' ? pdf.embedPng(brand.logo.bytes) : pdf.embedJpg(brand.logo.bytes)) : null;
        return await pdf.embedPng(readFileSync(LOGO));
      } catch {
        return null;
      }
    })();
    const writer = new ReportWriter(pdf, fonts, logo, meta, documentColors(brand, { ink: NAVY, accent: INDIGO }), copy);
    writer.newPage();
    return writer;
  }

  /** Characters the font lacks become "?", never silently dropped; French thin spaces print as no-break spaces. */
  private safe(text: string, font: PDFFont): string {
    const supported = new Set(font.getCharacterSet());
    return [...text.replace(/[\u202f\u2009]/g, '\u00a0').replace(/[ \t\r\n]+/g, ' ')].map((char) => (supported.has(char.codePointAt(0) ?? 0) ? char : '?')).join('');
  }

  private wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const words = this.safe(text, font).split(' ');
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        if (line) lines.push(line);
        // A single word longer than the width is cut, not overflowed.
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }

  private newPage(): void {
    this.page = this.pdf.addPage([A4.width, A4.height]);
    this.pages.push(this.page);
    this.y = A4.height - MARGIN;
    if (this.pages.length > 1) {
      this.page.drawText(this.safe(this.meta.title, this.fonts.semibold), { x: MARGIN, y: this.y, size: 8, font: this.fonts.semibold, color: MUTED });
      this.y -= 22;
    }
  }

  private ensure(height: number): void {
    if (this.y - height < MARGIN + 30) this.newPage();
  }

  cover(): void {
    if (this.logo) {
      // At most 120 wide and 48 tall, whatever the logo's shape.
      const scale = Math.min(120 / this.logo.width, 48 / this.logo.height);
      this.page.drawImage(this.logo, { x: MARGIN, y: this.y - this.logo.height * scale, width: this.logo.width * scale, height: this.logo.height * scale });
      this.y -= this.logo.height * scale + 28;
    } else if (this.meta.brand) {
      this.text(this.meta.brand.name, { size: 18, font: 'bold', color: this.colors.ink, after: 18 });
    }
    this.text(this.meta.title, { size: 22, font: 'bold', color: this.colors.ink, after: 6 });
    this.text(this.meta.subtitle, { size: 12, color: this.colors.accent, after: 18 });
    const { cover } = this.copy.report;
    this.facts([
      [cover.organization, this.meta.organizationName],
      [cover.version, `v${this.meta.version}`],
      [cover.dataAsOf, this.copy.stamp(this.meta.dataAsOf)],
      [cover.generated, cover.generatedBy(this.copy.stamp(this.meta.generatedAt), this.meta.generatedByName)],
    ]);
    this.text(cover.snapshot, { size: 8, color: MUTED, after: this.copy.translatedFrom ? 4 : 12 });
    // A translated document names its source language (T-174c): Pactlab's wording is translated, entries are as written.
    if (this.copy.translatedFrom) this.text(this.copy.translatedFrom, { size: 8, color: MUTED, after: 12 });
  }

  text(content: string, options: { size?: number; font?: 'regular' | 'semibold' | 'bold'; color?: ReturnType<typeof rgb>; after?: number; indent?: number } = {}): void {
    const size = options.size ?? 10;
    const font = this.fonts[options.font ?? 'regular'];
    const indent = options.indent ?? 0;
    for (const line of this.wrap(content, font, size, A4.width - 2 * MARGIN - indent)) {
      this.ensure(size + 4);
      this.page.drawText(line, { x: MARGIN + indent, y: this.y - size, size, font, color: options.color ?? NAVY });
      this.y -= size + 4;
    }
    this.y -= options.after ?? 4;
  }

  heading(content: string): void {
    this.ensure(48);
    this.y -= 10;
    this.text(content, { size: 14, font: 'bold', color: this.colors.ink, after: 2 });
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: A4.width - MARGIN, y: this.y }, thickness: 1.5, color: this.colors.accent });
    this.y -= 10;
  }

  facts(rows: readonly [string, string][]): void {
    for (const [label, value] of rows) {
      const lines = this.wrap(value, this.fonts.regular, 10, A4.width - 2 * MARGIN - 130);
      this.ensure(lines.length * 14);
      this.page.drawText(this.safe(label, this.fonts.semibold), { x: MARGIN, y: this.y - 10, size: 9, font: this.fonts.semibold, color: MUTED });
      for (const [index, line] of lines.entries()) this.page.drawText(line, { x: MARGIN + 130, y: this.y - 10 - index * 14, size: 10, font: this.fonts.regular, color: NAVY });
      this.y -= lines.length * 14 + 2;
    }
    this.y -= 6;
  }

  /** A real table: header row repeated on each page, cells wrapped, zebra rows. Widths are fractions. */
  table(columns: readonly { label: string; width: number; align?: 'right' }[], rows: readonly string[][], empty = this.copy.report.none): void {
    if (rows.length === 0) {
      this.text(empty, { size: 9, color: MUTED, after: 8 });
      return;
    }
    const total = A4.width - 2 * MARGIN;
    const widths = columns.map((column) => column.width * total);
    const header = () => {
      this.ensure(22);
      this.page.drawRectangle({ x: MARGIN, y: this.y - 16, width: total, height: 18, color: this.colors.ink });
      let x = MARGIN;
      for (const [index, column] of columns.entries()) {
        this.page.drawText(this.safe(column.label, this.fonts.semibold), { x: x + 4, y: this.y - 12, size: 8, font: this.fonts.semibold, color: rgb(1, 1, 1) });
        x += widths[index] ?? 0;
      }
      this.y -= 18;
    };
    header();
    for (const [rowIndex, row] of rows.entries()) {
      const cells = row.map((cell, index) => this.wrap(cell, this.fonts.regular, 8.5, (widths[index] ?? 40) - 8));
      const height = Math.max(...cells.map((lines) => lines.length)) * 11 + 6;
      if (this.y - height < MARGIN + 30) {
        this.newPage();
        header();
      }
      if (rowIndex % 2 === 1) this.page.drawRectangle({ x: MARGIN, y: this.y - height, width: total, height, color: STRIPE });
      let x = MARGIN;
      for (const [index, lines] of cells.entries()) {
        const width = widths[index] ?? 40;
        for (const [lineIndex, line] of lines.entries()) {
          const lineWidth = this.fonts.regular.widthOfTextAtSize(line, 8.5);
          const at = columns[index]?.align === 'right' ? x + width - 4 - lineWidth : x + 4;
          this.page.drawText(line, { x: at, y: this.y - 10 - lineIndex * 11, size: 8.5, font: this.fonts.regular, color: NAVY });
        }
        x += width;
      }
      this.y -= height;
      this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: MARGIN + total, y: this.y }, thickness: 0.5, color: RULE });
    }
    this.y -= 12;
  }

  /** Footers last, once the page count is known. */
  async finish(): Promise<{ bytes: Uint8Array; sha256: string }> {
    const icon = this.meta.brand ? await this.pdf.embedPng(readFileSync(PACTLAB_ICON)) : null;
    for (const [index, page] of this.pages.entries()) {
      const footer = this.copy.report.footer({ title: this.meta.title, version: this.meta.version, dataAsOf: this.copy.stamp(this.meta.dataAsOf), organization: this.meta.organizationName, page: index + 1, pages: this.pages.length });
      page.drawLine({ start: { x: MARGIN, y: MARGIN }, end: { x: A4.width - MARGIN, y: MARGIN }, thickness: 0.5, color: RULE });
      page.drawText(this.wrap(footer, this.fonts.regular, 7, A4.width - 2 * MARGIN)[0] ?? '', { x: MARGIN, y: MARGIN - 12, size: 7, font: this.fonts.regular, color: MUTED });
      // A branded document still says where it was made (T-123), on its own line so it is never cut.
      if (this.meta.brand && icon) drawPreparedWith(page, { x: MARGIN, y: MARGIN - 24, size: 7, font: this.fonts.semibold, color: MUTED, icon, text: this.safe(this.copy.preparedWith, this.fonts.semibold) });
    }
    // Deterministic bytes for the same content: no random document id.
    const bytes = await this.pdf.save({ useObjectStreams: true });
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
}


/** The investment committee's record on a pact (T-118): buyer side only, so a seller's report never has it. */
export interface CommitteeRecord {
  submissions: { version: number; submittedAt: string; submittedByName: string | null; decision: { decision: string; note: string; decidedByName: string | null; decidedAt: string } | null; conditions: { text: string; status: string }[] }[];
}


export async function pactReportPdf(
  model: PactReportModel,
  meta: ReportStamp,
  extra: { committee?: CommitteeRecord | null; icPack?: { blockers: string[] } } = {},
): Promise<{ bytes: Uint8Array; sha256: string }> {
  const w = await ReportWriter.create(meta);
  const c = w.copy;
  const r = c.report;
  const money = (value: Money | null | undefined) => formatMoney(value, c);
  const range = rangeIn(c);
  w.cover();
  const { deal } = model;
  if (extra.icPack) {
    // The pack opens with what the committee is asked to decide, then the full pact record follows.
    w.heading(r.ic.heading);
    const findings = model.findings ?? [];
    const drags = findings.filter((finding) => finding.direction === -1 && finding.status !== 'REJECTED' && finding.pricedRisk);
    // Ordered by the decimal high end; no floating point on money.
    const largest = [...drags].sort((a, b) => new D(b.pricedRisk?.high ?? '0').cmp(a.pricedRisk?.high ?? '0')).slice(0, 3);
    w.facts([
      [r.ic.decisionAsked, r.ic.decisionAskedValue],
      [r.ic.findings, r.ic.findingsValue(findings.filter((finding) => finding.status === 'ACCEPTED').length, findings.filter((finding) => finding.status === 'DRAFT' || finding.status === 'IN_REVIEW').length)],
      [r.ic.largest, largest.map((finding) => `${finding.title} (${finding.pricedRisk ? range(finding.pricedRisk.low, finding.pricedRisk.high, finding.pricedRisk.currency) : ''})`).join('; ') || r.ic.noneLargest],
    ]);
    w.table([{ label: r.ic.blocker, width: 1 }], extra.icPack.blockers.map((blocker) => [blocker]), r.ic.noBlockers);
  }
  w.heading(r.overview.heading);
  w.facts([
    [r.overview.pact, deal.name],
    [r.overview.target, deal.targetName],
    [r.overview.parties, (deal.parties ?? []).map((party) => `${party.role === 'BUYER' ? r.overview.buyer : r.overview.seller}: ${party.name}`).join(' · ') || '—'],
    [r.overview.phaseStage, `${c.phases[deal.phase]} · ${enumLabel(c.stages, deal.stage)}`],
    [r.overview.viewpoint, r.sides[model.side]],
    [r.overview.baseCurrency, deal.baseCurrency],
  ]);

  if (extra.committee && extra.committee.submissions.length > 0) {
    const k = r.committee;
    w.heading(k.heading);
    w.table(
      [{ label: k.pack, width: 0.1 }, { label: k.submitted, width: 0.2 }, { label: k.decision, width: 0.25 }, { label: k.note, width: 0.45 }],
      extra.committee.submissions.map((submission) => [
        `v${submission.version}`,
        `${c.date(submission.submittedAt)}${submission.submittedByName ? ` · ${submission.submittedByName}` : ''}`,
        submission.decision ? `${k.decisions[submission.decision.decision] ?? submission.decision.decision} · ${c.date(submission.decision.decidedAt)}${submission.decision.decidedByName ? ` · ${submission.decision.decidedByName}` : ''}` : k.awaiting,
        [submission.decision?.note, ...submission.conditions.map((condition) => k.condition(enumLabel(k.conditionStatuses, condition.status), condition.text))].filter(Boolean).join(' | ') || '—',
      ]),
    );
  }

  if (model.evidence) {
    const e = r.evidence;
    w.heading(e.heading);
    w.table(
      [{ label: e.document, width: 0.5 }, { label: e.dataClass, width: 0.15 }, { label: e.intake, width: 0.2 }, { label: e.added, width: 0.15 }],
      model.evidence.documents.map((doc) => [doc.fileName, enumLabel(e.dataClasses, doc.dataClass), (doc.intake?.category ?? doc.intake?.state ?? '—').replace(/_/g, ' ').toLowerCase(), c.date(doc.createdAt)]),
      e.noDocuments,
    );
    w.table(
      [{ label: e.source, width: 0.45 }, { label: e.provider, width: 0.2 }, { label: e.records, width: 0.15, align: 'right' }, { label: e.lastSync, width: 0.2 }],
      model.evidence.sources.map((source) => [source.displayName, source.provider, String(source.evidenceCount ?? 0), source.lastSyncRun?.completedAt ? c.date(source.lastSyncRun.completedAt) : '—']),
      e.noSources,
    );
  }

  if (model.findings) {
    const f = r.findings;
    w.heading(f.heading);
    w.table(
      [{ label: f.finding, width: 0.36 }, { label: f.direction, width: 0.13 }, { label: f.status, width: 0.11 }, { label: f.severity, width: 0.1 }, { label: f.impact, width: 0.3 }],
      model.findings.map((finding) => [
        finding.sourceWithdrawn?.length ? f.withdrawn(finding.title) : finding.title,
        finding.direction === null ? f.undecided : (f.directions[String(finding.direction)] ?? '—'),
        f.statuses[finding.status] ?? finding.status,
        enumLabel(f.severities, finding.severity),
        finding.pricedRisk
          ? `${range(finding.pricedRisk.low, finding.pricedRisk.high, finding.pricedRisk.currency)} (${enumLabel(f.pricedTypes, finding.pricedRisk.type)})`
          : finding.direction === 0
            ? (finding.directionRationale ?? f.neutral)
            : finding.valueConfirmation
              ? f.confirms(finding.valueConfirmation.valueDriver)
              : '—',
      ]),
      f.empty,
    );
  }

  if (model.claims) {
    const k = r.claims;
    w.heading(k.heading);
    w.table(
      [{ label: k.claim, width: 0.4 }, { label: k.status, width: 0.15 }, { label: k.source, width: 0.2 }, { label: k.why, width: 0.25 }],
      model.claims.map((claim) => [claim.statement, enumLabel(k.statuses, claim.status), claim.source ?? '—', claim.rationale ?? '—']),
    );
  }

  if (model.valuation) {
    const v = r.valuation;
    w.heading(v.heading);
    if (model.valuation.persona) w.facts([[v.pricedAs, model.valuation.persona]]);
    for (const item of model.valuation.scenarios) {
      const run = item.latestRun;
      w.text(`${item.scenario.name}${item.scenario.scenarioCase ? v.scenarioCase(enumLabel(v.cases, item.scenario.scenarioCase)) : ''}`, { size: 11, font: 'semibold', after: 2 });
      if (!run) {
        w.text(v.notRun, { size: 9, color: MUTED, after: 8 });
        continue;
      }
      const method = run.result.method;
      const methodName = typeof method === 'string' ? method : method.method;
      w.text(v.method(enumLabel(v.methods, methodName), typeof method === 'object' && method.multiple ? method.multiple : null, c.date(run.ranAt)), { size: 8, color: MUTED, after: 4 });
      // Lines Pactlab names itself are translated by kind; a balance-sheet item keeps the label it was entered with.
      const lineLabel = (line: { label: string; kind?: string; adjustmentType?: string | null }) =>
        c.language === 'en' ? line.label : ((line.kind === 'FINDING_ADJUSTMENT' && line.adjustmentType ? v.bridgeLines[line.adjustmentType] : line.kind ? v.bridgeLines[line.kind] : undefined) ?? line.label);
      w.table(
        [{ label: v.bridge, width: 0.7 }, { label: v.amount, width: 0.3, align: 'right' }],
        [
          ...run.result.bridge.lines.map((line) => [lineLabel(line), money(line.amount)]),
          [v.equityPurchasePrice, money(run.result.bridge.equityPurchasePrice)],
          [v.heldBack, money(run.result.bridge.holdbacks)],
          [v.cashAtClose, money(run.result.bridge.cashAtClose)],
        ],
      );
      if (item.askingComparison) w.facts([[v.asking, money(item.askingComparison.asking)]]);
    }
    if (model.valuation.confirmedValue) {
      w.text(v.confirmedValue, { size: 11, font: 'semibold', after: 2 });
      for (const label of model.valuation.confirmedValue) w.text(`• ${label}`, { size: 9, indent: 8 });
    }
  }

  // Quality of earnings (T-135): buyer-side, platform-prepared; said (claimed) and observed (verified) never merged.
  if (model.qoe) {
    const qoe = model.qoe;
    const q = r.qoe;
    const cur = (amount: string | null) => (amount === null ? '—' : money({ amount, currency: qoe.currency }));
    const cite = (citation: { documentId: string; pageNumber: number; quote: string }) => {
      const name = qoe.entries.find((entry) => entry.citation.documentId === citation.documentId)?.citation.documentName ?? q.document;
      return q.page(name, citation.pageNumber, citation.quote);
    };
    w.heading(q.heading);
    // The schedule's own disclaimer in English; its translation otherwise.
    w.text(c.language === 'en' ? qoe.disclaimer : q.disclaimer, { size: 8, color: MUTED, after: 6 });
    w.text(q.method(qoe.engineVersion), { size: 8, color: MUTED, after: 8 });
    for (const period of qoe.schedule) {
      w.text(q.schedule(period.period), { size: 11, font: 'semibold', after: 2 });
      w.table(
        [{ label: q.line, width: 0.34 }, { label: q.amount, width: 0.2, align: 'right' }, { label: q.source, width: 0.46 }],
        [
          ...(period.pnl
            ? (() => {
                const imported = q.imported(period.pnlFiles.map((file) => file.fileName).join(', '), period.pnl.sources.length, period.pnl.rolledUpFrom?.[0] ?? null, period.pnl.rolledUpFrom?.at(-1) ?? null);
                return [
                  [q.revenue, cur(period.pnl.revenue), imported],
                  [q.costOfRevenue, cur(period.pnl.costOfRevenue), imported],
                  [q.operatingExpenses, cur(period.pnl.operatingExpenses), imported],
                  [q.ebitda, cur(period.pnl.ebitda), qoe.importedPnl.ebitdaBasis],
                ];
              })()
            : []),
          ...(period.reported ? [[period.conflict ? q.reportedConflict : q.reported, cur(period.reported.amount), cite(period.reported.citation)]] : []),
          ...period.adjustments.map((line) => [q.adjustment(line.label, enumLabel(q.categories, line.category)), cur(line.amount), cite(line.citation)]),
          ...period.addBacks.map((line) => [q.addBack(line.label, enumLabel(q.statuses, line.status), line.treatment), cur(line.counted), cite(line.citation)]),
          [q.adjusted, cur(period.adjustedEbitda), q.adjustedSource],
          [q.seller, cur(period.sellerAdjustedEbitda), q.sellerSource],
        ],
      );
      for (const flag of period.flags) w.text(q.flag(flag), { size: 9, after: 2 });
    }
    w.text(q.register, { size: 11, font: 'semibold', after: 2 });
    w.table(
      [{ label: q.registerAddBack, width: 0.24 }, { label: q.claimed, width: 0.14, align: 'right' }, { label: q.registerStatus, width: 0.13 }, { label: q.counted, width: 0.14, align: 'right' }, { label: q.rationale, width: 0.35 }],
      qoe.register.map((line) => [
        q.registerLine(line.label, line.period, line.recurrence !== 'ONE_OFF'),
        cur(line.claimed),
        enumLabel(q.statuses, line.status),
        line.counts ? cur(line.counted) : q.excluded,
        [line.sellerRationale ? q.sellerSaid(line.sellerRationale) : null, q.claimCite(cite(line.citation)), line.verificationCitation ? q.verifiedAgainst(cite(line.verificationCitation)) : null, line.decisionReason ? q.reviewer(line.inclusion === 'INCLUDE', line.decisionReason) : null].filter(Boolean).join(' · '),
      ]),
      q.noAddBacks,
    );
    const wc = qoe.workingCapital;
    if (wc.periods.length > 0) {
      w.text(q.workingCapital, { size: 11, font: 'semibold', after: 2 });
      w.table(
        [{ label: q.periodEnd, width: 0.25 }, { label: q.currentAssets, width: 0.25, align: 'right' }, { label: q.currentLiabilities, width: 0.25, align: 'right' }, { label: q.netWorkingCapital, width: 0.25, align: 'right' }],
        wc.periods.map((period) => [period.periodEnd, cur(period.currentAssets), cur(period.currentLiabilities), cur(period.netWorkingCapital)]),
      );
      w.facts([
        [q.average, cur(wc.average)],
        [q.seasonalRange, wc.low && wc.high ? q.rangeValue(cur(wc.low.amount), wc.low.periodEnd, cur(wc.high.amount), wc.high.periodEnd) : '—'],
        [q.drivers, wc.drivers.slice(0, 3).map((driver) => q.driver(driver.label, cur(driver.range))).join('; ') || '—'],
        [q.peg, wc.peg ? cur(wc.peg.amount) : (wc.pegUnavailable ?? '—')],
        ...(wc.peg ? ([[q.derivation, wc.peg.derivation]] as [string, string][]) : []),
      ]);
      w.text(q.pegNote, { size: 8, color: MUTED, after: 8 });
    }
  }

  if (model.terms) {
    const t = r.terms;
    w.heading(t.heading);
    const proposed = model.terms.proposed;
    if (!proposed) w.text(t.none, { size: 9, color: MUTED });
    else {
      w.facts([[t.version, t.versionValue(proposed.version, proposed.agreedAt ? c.date(proposed.agreedAt) : null)]]);
      w.table(
        [{ label: t.term, width: 0.45 }, { label: t.amount, width: 0.3, align: 'right' }, { label: t.response, width: 0.25 }],
        proposed.terms.map((term) => [
          // English keeps its lower-case lever names; a translation uses the term titles.
          enumLabel(c.language === 'en' ? {} : c.termTitles, term.lever),
          money({ amount: term.amount, currency: term.currency ?? deal.baseCurrency }),
          term.response ? t.responseValue(enumLabel(t.decisions, term.response.decision), term.response.counterAmount ? money({ amount: term.response.counterAmount, currency: term.currency ?? deal.baseCurrency }) : null) : '—',
        ]),
      );
    }
  }

  // Buyer financing (T-117): what funds the deal, as the buyer attests it; the seller's report shows the seller-visible layer.
  if (model.financing) {
    const f = r.financing;
    w.heading(f.heading);
    w.text(f.note, { size: 8, color: MUTED, after: 6 });
    for (const plan of model.financing) {
      if (plan.tranches.length === 0 && !plan.escrow) continue;
      w.facts([
        ...(plan.firmName ? ([[f.bidder, plan.firmName]] as [string, string][]) : []),
        [f.posture, plan.posture.headline],
        [
          f.coverage,
          plan.posture.coverage.against
            ? f.coverageOf(money({ amount: plan.posture.coverage.total, currency: plan.posture.coverage.currency }), money({ amount: plan.posture.coverage.against.price, currency: plan.posture.coverage.currency }), plan.posture.coverage.against.agreed)
            : money({ amount: plan.posture.coverage.total, currency: plan.posture.coverage.currency }),
        ],
        ...(plan.posture.escrow ? ([[f.earnest, plan.posture.escrow]] as [string, string][]) : []),
        ...(plan.commitmentExpectedBy ? ([[f.commitmentBy, c.date(plan.commitmentExpectedBy)]] as [string, string][]) : []),
      ]);
      w.table(
        [{ label: f.source, width: 0.3 }, { label: f.amount, width: 0.25, align: 'right' }, { label: f.status, width: 0.25 }, { label: f.backing, width: 0.2 }],
        plan.tranches.map((tranche) => [enumLabel(f.kinds, tranche.kind), money({ amount: tranche.amount, currency: tranche.currency }), enumLabel(f.statuses, tranche.status), tranche.documented ? f.documented : f.attested]),
      );
      for (const blocker of plan.posture.blockers) w.text(f.open(blocker), { size: 9, after: 2 });
    }
  }

  if (model.postClose) {
    const k = r.postClose;
    w.heading(k.heading);
    w.table(
      [{ label: k.action, width: 0.55 }, { label: k.status, width: 0.2 }, { label: k.due, width: 0.25 }],
      model.postClose.map((item) => [item.title ?? item.kind ?? '—', item.status ? enumLabel(k.statuses, item.status) : '—', item.dueOn ? c.date(item.dueOn) : '—']),
    );
  }
  return w.finish();
}

export async function executiveReportPdf(model: ExecutiveReportModel, meta: ReportStamp): Promise<{ bytes: Uint8Array; sha256: string }> {
  const w = await ReportWriter.create(meta);
  const c = w.copy;
  const x = c.report.executive;
  const money = (value: Money | null | undefined) => formatMoney(value, c);
  const range = rangeIn(c);
  w.cover();
  w.heading(x.heading);
  const { rollup } = model;
  w.facts([
    [x.pacts, x.pactsValue(model.blocks.length, rollup.openByPhase.PRE, rollup.openByPhase.DILIGENCE, rollup.openByPhase.POST)],
    [x.value, rollup.valueInDiligence.map((value) => money(value)).join(' · ') || '—'],
    [x.exposure, rollup.dragExposure.map((entry) => range(entry.low, entry.high, entry.currency)).join(' · ') || '—'],
  ]);
  w.text(x.traces, { size: 8, color: MUTED, after: 6 });
  for (const role of ['BUYER', 'SELLER'] as const) {
    const blocks = model.blocks.filter((block) => block.role === role);
    if (blocks.length === 0) continue;
    w.heading(role === 'BUYER' ? x.asBuyer : x.asSeller);
    w.table(
      [{ label: x.pact, width: 0.26 }, { label: x.phase, width: 0.12 }, { label: x.asking, width: 0.15, align: 'right' }, { label: x.priced, width: 0.15, align: 'right' }, { label: x.findings, width: 0.17 }, { label: x.next, width: 0.15 }],
      blocks.map((block) => [
        `${block.deal.name} (${block.deal.targetName})`,
        c.phases[block.deal.phase],
        money(block.asking),
        money(block.priced),
        x.findingsValue(block.findings.risks, block.findings.cushions, block.findings.neutral, block.findings.undecided),
        [block.openReview ? x.toReview(block.openReview) : null, block.awaitingResponse ? x.awaiting : null].filter(Boolean).join(' · ') || x.active(c.date(block.lastActivity)),
      ]),
    );
    for (const block of blocks.filter((entry) => entry.topDrags.length)) {
      w.text(x.topRisks(block.deal.name), { size: 9, font: 'semibold', after: 2 });
      for (const drag of block.topDrags) w.text(`• ${drag.title} — ${range(drag.low, drag.high, drag.currency)}`, { size: 8.5, indent: 8, after: 1 });
      w.text('', { size: 4, after: 4 });
    }
  }
  if (model.blocks.length === 0) w.text(x.empty, { size: 10, color: MUTED });
  return w.finish();
}
