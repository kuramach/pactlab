import { LEAD_MAGNETS, magnetDocument, type LeadMagnet } from '@pactlab/domain';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

/**
 * The guides as PDFs (T-088): built at site build time from the product's own rules (`magnetDocument` in
 * @pactlab/domain), into public/downloads/. Plain A4 pages in the brand's navy and indigo, standard fonts,
 * no images: the text is the content. `lines` is everything drawn, for the tests.
 */
const NAVY = rgb(0x08 / 255, 0x11 / 255, 0x27 / 255);
const INDIGO = rgb(0x4b / 255, 0x5a / 255, 0xe0 / 255);
const MUTED = rgb(0x5b / 255, 0x64 / 255, 0x78 / 255);
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 56;

/** The standard fonts speak WinAnsi only: anything else becomes its nearest plain character. */
export const winAnsi = (text: string) =>
  text
    .replaceAll('→', '->')
    .replaceAll('≥', '>=')
    .replaceAll('≤', '<=')
    .replace(/[^\x20-\x7E¡-ÿ–—‘’“”•…]/g, '');

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export async function buildMagnetPdf(magnet: LeadMagnet, options: { created?: Date } = {}): Promise<{ bytes: Uint8Array; lines: string[] }> {
  const doc = magnetDocument(magnet);
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.title);
  pdf.setAuthor('Pactlab');
  pdf.setSubject(doc.subtitle);
  pdf.setCreator('pactlab.ai');
  // A fixed date keeps rebuilds byte-identical.
  const created = options.created ?? new Date('2026-11-29T00:00:00Z');
  pdf.setCreationDate(created);
  pdf.setModificationDate(created);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = A4[0] - MARGIN * 2;
  const lines: string[] = [];
  let page: PDFPage = pdf.addPage(A4);
  let y = A4[1] - MARGIN;

  const draw = (text: string, font: PDFFont, size: number, color = NAVY, indent = 0, after = 4) => {
    for (const line of wrap(winAnsi(text), font, size, width - indent)) {
      if (y - size < MARGIN + 24) {
        page = pdf.addPage(A4);
        y = A4[1] - MARGIN;
      }
      page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color });
      lines.push(line);
      y -= size * 1.4;
    }
    y -= after;
  };

  draw('PACTLAB', bold, 10, INDIGO, 0, 10);
  draw(doc.title, bold, 22, NAVY, 0, 8);
  draw(doc.subtitle, regular, 12, MUTED, 0, 18);
  for (const section of doc.sections) {
    draw(section.heading, bold, 14, NAVY, 0, 4);
    draw(section.intro, regular, 10.5, MUTED, 0, 8);
    for (const item of section.items) {
      draw(`[  ]  ${item.label}`, bold, 11, NAVY, 0, 1);
      draw(item.detail, regular, 10.5, NAVY, 22, 8);
    }
    y -= 8;
  }
  draw(doc.next, bold, 11, INDIGO, 0, 0);
  // Every page's footer.
  const pages = pdf.getPages();
  pages.forEach((each, index) => {
    each.drawText(winAnsi(`Pactlab · pactlab.ai · ${index + 1} of ${pages.length}`), { x: MARGIN, y: MARGIN - 20, size: 8, font: regular, color: MUTED });
  });
  return { bytes: await pdf.save({ useObjectStreams: false }), lines };
}

export const MAGNET_FILES = LEAD_MAGNETS.map((magnet) => ({ magnet, file: magnetDocument(magnet).file }));
