import { createHash } from 'node:crypto';
import { signHereMarker } from '@pactlab/connectors';
import fontkit from '@pdf-lib/fontkit';
import { formatAmount } from '@pactlab/domain';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { documentFontFile, drawable, wrapLines } from '../document-copy/catalogs';
import { EN_DOCUMENTS, type DocumentCopy } from '../document-copy/document-copy';

/** Where each signatory signs: the seam's marker for signer 1 (buyer) and 2 (seller), which every signing adapter places a signature on (T-136). */
export const SIGN_ANCHORS = { BUYER: signHereMarker(1), SELLER: signHereMarker(2) } as const;

export const TERM_TITLES: Readonly<Record<string, string>> = EN_DOCUMENTS.termTitles;

export interface TermSheetInput {
  readonly dealName: string;
  readonly buyerName: string;
  readonly sellerName: string;
  readonly version: number;
  readonly agreedAt: string;
  readonly terms: readonly { readonly lever: string; readonly amount: string; readonly currency: string; readonly note: string; readonly dueOn?: string | null }[];
  readonly signatories: { readonly buyer: string; readonly seller: string };
  /** A trust holding the seller's interest (T-122): named as the seller, its trustee signing for it. Absent, the sheet is as before, byte for byte. */
  readonly sellerOfRecord?: { readonly name: string; readonly trusteeName: string } | null;
}

/** At the currency's minor unit (JPY whole yen), through the shared formatter (T-170), in the sheet's locale. */
const money = (amount: string, currency: string, copy: DocumentCopy) => formatAmount(amount, currency, { fraction: 'minor', ...(copy.locale ? { locale: copy.locale } : {}) });

/** Standard fonts encode WinAnsi only: anything else is replaced, never dropped silently. */
const safe = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

/**
 * The term sheet both sides sign (T-107): the parties, the agreed version's
 * terms (headline price first) and a signature block per side. Built only
 * from what both sides already see; never a persona, finding or pricing
 * parameter. Deterministic for the same input, so its digest identifies it.
 */
export async function termSheetPdf(input: TermSheetInput, copy: DocumentCopy = EN_DOCUMENTS): Promise<{ bytes: Uint8Array; sha256: string }> {
  const pdf = await PDFDocument.create();
  // Fixed metadata so the same agreed version always produces the same bytes.
  const fixed = new Date(input.agreedAt);
  pdf.setCreationDate(fixed);
  pdf.setModificationDate(fixed);
  pdf.setProducer('Pactlab');
  pdf.setCreator('Pactlab');
  const t = copy.termSheet;
  // English keeps the standard fonts, byte for byte as before (sheets already under signature are matched by digest).
  // A translation embeds its font (Noto Sans JP for Japanese), subset, and wraps its lines.
  const english = copy.language === 'en';
  if (!english) pdf.registerFontkit(fontkit);
  pdf.setTitle(english ? safe(t.documentTitle(input.dealName, input.version)) : t.documentTitle(input.dealName, input.version));
  if (!english) pdf.setLanguage(copy.locale ?? copy.language);
  const regular = english ? await pdf.embedFont(StandardFonts.Helvetica) : await pdf.embedFont(documentFontFile(copy.language, null, 400), { subset: true });
  const bold = english ? await pdf.embedFont(StandardFonts.HelveticaBold) : await pdf.embedFont(documentFontFile(copy.language, null, 700), { subset: true });
  let page: PDFPage = pdf.addPage([595, 842]);
  let y = 790;
  const draw = (line: string, font: PDFFont, size: number, indent: number) => {
    if (y < 80) {
      page = pdf.addPage([595, 842]);
      y = 790;
    }
    page.drawText(line, { x: indent, y, size, font, color: rgb(0.03, 0.07, 0.15) });
    y -= size + 8;
  };
  const write = (text: string, font: PDFFont, size: number, indent = 50) => {
    if (english) return draw(safe(text), font, size, indent);
    for (const line of wrapLines(drawable(text, font), font, size, 545 - indent)) draw(line, font, size, indent);
  };

  write(t.title, bold, 22);
  write(input.dealName, bold, 14);
  write(t.buyer(input.buyerName), regular, 11);
  const record = input.sellerOfRecord ?? null;
  write(t.seller(record ? copy.sellerOfRecord.trust(record.name, record.trusteeName) : input.sellerName), regular, 11);
  write(t.agreed(input.version, copy.date(input.agreedAt)), regular, 11);
  if (copy.translatedFrom) write(copy.translatedFrom, regular, 8);
  y -= 10;
  write(t.terms, bold, 13);
  for (const term of input.terms) {
    write(t.term(copy.termTitles[term.lever] ?? term.lever, money(term.amount, term.currency, copy), term.dueOn ? copy.date(term.dueOn) : null), bold, 11);
    if (term.note) write(term.note.slice(0, 300), regular, 10, 66);
  }
  y -= 16;
  write(t.notice, regular, 9);
  y -= 24;
  for (const [label, anchor] of [
    [t.forBuyer(input.signatories.buyer), SIGN_ANCHORS.BUYER],
    [t.forSeller(record ? copy.sellerOfRecord.trusteeSigns(input.signatories.seller, record.name) : input.signatories.seller), SIGN_ANCHORS.SELLER],
  ] as const) {
    write(label, bold, 11);
    // The anchor is printed in white where the signature goes, for the e-signature provider to find.
    // Large enough that a tag-based provider sizes a usable signature field from it (T-136).
    page.drawText(anchor, { x: 50, y, size: 14, font: regular, color: rgb(1, 1, 1) });
    page.drawLine({ start: { x: 50, y: y - 4 }, end: { x: 300, y: y - 4 }, thickness: 0.5, color: rgb(0.5, 0.5, 0.5) });
    y -= 40;
  }
  const bytes = await pdf.save({ useObjectStreams: false });
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
