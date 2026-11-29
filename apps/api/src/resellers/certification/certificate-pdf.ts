import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { PACTLAB_ICON } from '../../brand/document-brand';

/** Standard fonts encode WinAnsi only: anything else is replaced, never dropped silently. */
const safe = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

/**
 * The reseller's certificate (T-191): the reseller's name, the date they passed and the exam version, nothing
 * else (no score, no answers). Deterministic for the same record, so its digest identifies it.
 */
export async function certificatePdf(input: { name: string; certifiedAt: Date; examVersion: number; attemptId: string }): Promise<{ bytes: Uint8Array; sha256: string }> {
  const pdf = await PDFDocument.create();
  pdf.setCreationDate(input.certifiedAt);
  pdf.setModificationDate(input.certifiedAt);
  pdf.setProducer('Pactlab');
  pdf.setCreator('Pactlab');
  pdf.setTitle('Pactlab reseller certificate');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const icon = await pdf.embedPng(readFileSync(PACTLAB_ICON));
  const page = pdf.addPage([842, 595]);
  const INK = rgb(0.03, 0.07, 0.15);
  const MUTED = rgb(0.35, 0.39, 0.47);
  const centre = (text: string, size: number, y: number, font = regular, color = INK) => {
    const value = safe(text);
    page.drawText(value, { x: (842 - font.widthOfTextAtSize(value, size)) / 2, y, size, font, color });
  };
  page.drawRectangle({ x: 24, y: 24, width: 794, height: 547, borderColor: INK, borderWidth: 1.5 });
  page.drawImage(icon, { x: 397, y: 470, width: 48, height: 48 });
  centre('Pactlab', 14, 445, bold);
  centre('Certified reseller', 34, 380, bold);
  centre('This certifies that', 14, 330, regular, MUTED);
  centre(input.name, 28, 290, bold);
  centre('has completed the Pactlab reseller training and passed the certification exam.', 14, 250, regular, MUTED);
  const day = input.certifiedAt.toISOString().slice(0, 10);
  centre(`Certified on ${day} · Exam version ${input.examVersion}`, 14, 200);
  centre(`Certificate ${input.attemptId}`, 9, 60, regular, MUTED);
  const bytes = await pdf.save({ useObjectStreams: false });
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
