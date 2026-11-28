import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { documentColors, drawPreparedWith, PACTLAB_ICON, type DocumentBrand } from '../brand/document-brand';
import { documentCopy, documentFontFile, drawable, wrapLines } from '../document-copy/catalogs';
import type { LoiContent } from './loi-content';
import { SIGN_ANCHORS } from './term-sheet';

/** Standard fonts encode WinAnsi only: anything else is replaced, never dropped silently. */
const safe = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

/**
 * The letter of intent as signed (T-119): two labelled parts — non-binding intent and binding
 * provisions — a signature block that says only the binding part binds, and the counsel notice
 * on every page. Deterministic for the same content and date, so its digest identifies it.
 */
export async function loiPdf(
  content: LoiContent,
  input: { version: number; issuedAt: string; signatories: { buyer: string; seller: string }; brand?: DocumentBrand | null },
): Promise<{ bytes: Uint8Array; sha256: string }> {
  const brand = input.brand ?? null;
  // In the language the letter was written in (T-174c); a letter from before carries none and is English.
  const copy = documentCopy(content.language ?? 'en');
  const l = copy.loi;
  // English is laid out exactly as before (Pactlab's letter in the standard fonts, a branded one in its kit's font);
  // a translation embeds its font (Noto Sans JP for Japanese) and wraps inside runs with no spaces.
  const english = copy.language === 'en';
  const standard = !brand && english;
  const pdf = await PDFDocument.create();
  const fixed = new Date(input.issuedAt);
  pdf.setCreationDate(fixed);
  pdf.setModificationDate(fixed);
  pdf.setProducer('Pactlab');
  pdf.setCreator('Pactlab');
  pdf.setTitle(english ? safe(l.documentTitle(input.version)) : l.documentTitle(input.version));
  if (!english) pdf.setLanguage(copy.locale ?? copy.language);
  // Pactlab's letter keeps the standard fonts; a branded one (T-123) embeds the kit's font, logo and colors.
  let regular: PDFFont;
  let bold: PDFFont;
  let logo: PDFImage | null = null;
  if (!standard) {
    pdf.registerFontkit(fontkit);
    regular = await pdf.embedFont(documentFontFile(copy.language, brand?.font, 400), { subset: true });
    bold = await pdf.embedFont(documentFontFile(copy.language, brand?.font, 700), { subset: true });
    if (brand?.logo) logo = await (brand.logo.type === 'image/png' ? pdf.embedPng(brand.logo.bytes) : pdf.embedJpg(brand.logo.bytes));
  } else {
    regular = await pdf.embedFont(StandardFonts.Helvetica);
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  }
  const INK = rgb(0.03, 0.07, 0.15);
  const colors = documentColors(brand, { ink: INK, accent: INK });
  const pages: PDFPage[] = [];
  let page: PDFPage = pdf.addPage([595, 842]);
  pages.push(page);
  let y = 790;
  const newPage = () => {
    page = pdf.addPage([595, 842]);
    pages.push(page);
    y = 790;
  };
  const write = (text: string, font: PDFFont, size: number, indent = 50, color = INK) => {
    const width = 545 - indent;
    if (!english) {
      // Translations: what the font lacks prints as "?", and a run with no spaces (Japanese) wraps inside itself.
      for (const line of wrapLines(drawable(text, font), font, size, width)) {
        if (y < 80) newPage();
        page.drawText(line, { x: indent, y, size, font, color });
        y -= size + 6;
      }
      return;
    }
    const words = safe(text).split(/\s+/);
    let line = '';
    const flush = () => {
      if (y < 80) newPage();
      page.drawText(line, { x: indent, y, size, font, color });
      y -= size + 6;
      line = '';
    };
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) flush();
      line = line ? `${line} ${word}` : word;
    }
    if (line) flush();
  };

  if (logo) {
    const scale = Math.min(120 / logo.width, 48 / logo.height);
    page.drawImage(logo, { x: 50, y: y - logo.height * scale + 12, width: logo.width * scale, height: logo.height * scale });
    y -= logo.height * scale + 16;
  } else if (brand) {
    write(brand.name, bold, 16, 50, colors.ink);
    y -= 6;
  }
  write(content.title, bold, 22, 50, colors.ink);
  write(l.versionLine(input.version, copy.date(input.issuedAt)), regular, 10);
  write(content.parties, regular, 11);
  // A translated draft names its source language (T-174c).
  if (copy.translatedFrom) write(copy.translatedFrom, regular, 8);
  y -= 10;
  write(l.nonBindingHeading, bold, 14, 50, colors.accent);
  write(l.nonBindingNote, regular, 9);
  for (const section of content.nonBinding) {
    write(section.heading, bold, 11);
    for (const line of section.lines) write(line, regular, 10, 62);
  }
  y -= 10;
  write(l.bindingHeading, bold, 14, 50, colors.accent);
  write(l.bindingNote, regular, 9);
  for (const section of content.binding) {
    write(section.heading, bold, 11);
    for (const line of section.lines) write(line, regular, 10, 62);
  }
  y -= 14;
  write(content.signatureNote, bold, 10);
  y -= 20;
  for (const [label, anchor] of [
    [l.forBuyer(input.signatories.buyer), SIGN_ANCHORS.BUYER],
    [l.forSeller(input.signatories.seller), SIGN_ANCHORS.SELLER],
  ] as const) {
    if (y < 120) newPage();
    write(label, bold, 11);
    // Printed in white where the signature goes, for the e-signature provider to find.
    // Large enough that a tag-based provider sizes a usable signature field from it (T-136).
    page.drawText(anchor, { x: 50, y, size: 14, font: regular, color: rgb(1, 1, 1) });
    page.drawLine({ start: { x: 50, y: y - 4 }, end: { x: 300, y: y - 4 }, thickness: 0.5, color: rgb(0.5, 0.5, 0.5) });
    y -= 40;
  }
  const icon = brand ? await pdf.embedPng(readFileSync(PACTLAB_ICON)) : null;
  // The notice on one line at the foot of every page; a translation that runs long is set smaller to fit.
  const notice = english ? safe(content.notice) : drawable(content.notice, regular);
  const noticeSize = english ? 8 : Math.min(8, (495 / regular.widthOfTextAtSize(notice, 8)) * 8);
  for (const each of pages) {
    each.drawText(notice, { x: 50, y: 40, size: noticeSize, font: regular, color: rgb(0.4, 0.4, 0.45) });
    if (icon) drawPreparedWith(each, { x: 50, y: 26, size: 7, font: bold, color: rgb(0.4, 0.4, 0.45), icon, ...(english ? {} : { text: drawable(copy.preparedWith, bold) }) });
  }
  const bytes = await pdf.save({ useObjectStreams: false });
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
