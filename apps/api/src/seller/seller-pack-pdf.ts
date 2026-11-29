import { PACK_CITATION_REMOVED_LABEL, PACK_CLAIM_LABEL, PACK_SECTION_LABELS, PACK_SECTIONS, type PackItem, type SellerSource } from '@pactlab/domain';
import { ReportWriter, type ReportStamp } from '../reports/report-pdf';

/** What a source says on the page: the document and page, the rows, or where else it was read. */
export const sourceLine = (source: SellerSource) => source.label;

/**
 * The justification pack as a PDF (T-196), through the reports' document writer: the value story by
 * section, each line with its source documents and pages, or its claim label in the pack itself —
 * an assertion is never dressed as evidence.
 */
export async function sellerPackPdf(items: readonly PackItem[], meta: Omit<ReportStamp, 'subtitle' | 'title'> & { title: string }): Promise<{ bytes: Uint8Array; sha256: string }> {
  const w = await ReportWriter.create({ ...meta, title: `${meta.title}: the value story`, subtitle: 'Justification pack, prepared by the seller' });
  w.cover();
  w.text('Every figure here is cited to its source document and page, or to the imported records it is computed from. Anything resting on the seller’s word is labelled a claim.', { size: 9, after: 10 });
  for (const section of PACK_SECTIONS) {
    const lines = items.filter((item) => item.section === section);
    if (lines.length === 0) continue;
    w.heading(PACK_SECTION_LABELS[section]);
    for (const item of lines) {
      w.text(item.text, { size: 10, font: 'semibold', after: 2 });
      if (item.support === 'EVIDENCE' && item.sources.length > 0) {
        w.text(`Source: ${item.sources.map(sourceLine).join('; ')}`, { size: 8, indent: 12, after: 8 });
      } else {
        w.text(item.citationRemoved ? PACK_CITATION_REMOVED_LABEL : PACK_CLAIM_LABEL, { size: 8, font: 'bold', indent: 12, after: 8 });
      }
    }
  }
  return w.finish();
}
