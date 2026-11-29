import type { DocumentProvenanceView, RinseSetView } from '@pactlab/contracts';
import { formatDate } from '@pactlab/domain';
import { Badge } from '@pactlab/ui';
import Link from 'next/link';
import { EN, type I18n } from '../../../../../lib/i18n';

/**
 * Where a document came from when it arrived in a set finished in Pactlab Rinse (T-178d): the canonical
 * copy the pact reads and cites, the seller's original it was converted from (left at the source), and
 * what was checked on the seller's machine. Shown on the document and beside its citations.
 */
const short = (sha: string) => `${sha.slice(0, 12)}…`;

/** One line for a citation: whose original this copy reproduces, and how it was checked. */
export function provenanceLine(item: DocumentProvenanceView, t: I18n = EN): string {
  const c = t.m.documents.rinse;
  const who = `${item.set.preparedBy.name}, ${item.set.preparedBy.organization}`;
  if (!item.original) return t.fill(c.carried, { who, path: item.canonical.path });
  const audit = item.entry.audit ? t.fill(c.auditSuffix, { matched: item.entry.audit.figuresMatched, compared: item.entry.audit.figuresCompared }) : '';
  return t.fill(c.canonical, { path: item.original.path, who, audit });
}

/** The lines shown on the document: the original, the audit, the checks and the conversion steps. */
export function provenanceDetails(item: DocumentProvenanceView, t: I18n = EN): string[] {
  const c = t.m.documents.rinse;
  const lines = [provenanceLine(item, t)];
  if (item.original) lines.push(t.fill(c.hashes, { original: short(item.original.sha256), copy: short(item.canonical.sha256) }));
  const audit = item.entry.audit;
  if (audit) {
    lines.push(t.fill(c.conversion, { readBy: c.readBy[audit.originalReadBy], pagesFrom: audit.pages.original, pagesTo: audit.pages.converted, tablesFrom: audit.tables.original, tablesTo: audit.tables.converted }));
    for (const mismatch of audit.mismatches) lines.push(t.fill(c.resolvedBefore, { resolution: mismatch.resolution.toLowerCase(), label: mismatch.label }));
    for (const discrepancy of audit.sourceDiscrepancies) lines.push(t.fill(c.doesNotFoot, { label: discrepancy.label, page: discrepancy.page, stated: discrepancy.stated, computed: discrepancy.computed }));
  }
  const flagged = item.entry.checks.filter((check) => check.severity !== 'INFO');
  for (const check of flagged) lines.push(t.fill(check.severity === 'ERROR' ? c.resolved : c.noted, { message: check.message }));
  if (item.entry.conversionLog.length) lines.push(t.fill(c.steps, { steps: item.entry.conversionLog.map((step) => `${step.step.toLowerCase().replace(/_/g, ' ')} (${step.tool})`).join(', ') }));
  return lines;
}

export function RinseProvenance({ items, t = EN }: { items: readonly DocumentProvenanceView[]; t?: I18n }) {
  const item = items[0];
  if (!item) return null;
  const c = t.m.documents.rinse;
  return (
    <section aria-label={c.sectionAria} className="mb-4 flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-xs">
      <span className="flex flex-wrap items-center gap-2">
        <Badge variant="reviewed">{c.brand}</Badge>
        <span className="text-muted-foreground">{t.fill(c.meta, { name: item.set.name, origin: item.set.origin === 'ARCHIVE' ? c.archive : c.folder, date: formatDate(item.set.readyAt) })}</span>
      </span>
      {provenanceDetails(item, t).map((line) => (
        <span key={line}>{line}</span>
      ))}
    </section>
  );
}

/** The sets that reached the pact: the seller's gap notes, and the originals that do not foot, with their drafts. */
export function RinseSets({ dealId, sets, t = EN }: { dealId: string; sets: readonly RinseSetView[]; t?: I18n }) {
  const c = t.m.documents.rinse;
  if (sets.length === 0) return <p className="text-sm text-muted-foreground">{c.none}</p>;
  return (
    <ul className="flex flex-col gap-4 text-sm" aria-label={c.setsAria}>
      {sets.map((set) => (
        <li key={set.id} className="flex flex-col gap-1">
          <span className="font-medium">
            {set.name}{' '}
            <span className="font-normal text-muted-foreground">
              {t.fill(c.setLine, { name: set.preparedBy.name, organization: set.preparedBy.organization, documents: set.documents, origin: set.origin === 'ARCHIVE' ? c.zipImport : c.connectedFolder })}
            </span>
          </span>
          {set.gaps
            .filter((gap) => gap.state === 'NOTED' || gap.state === 'NOT_APPLICABLE' || gap.state === 'HAND_SOURCED')
            .map((gap) => (
              <span key={gap.input}>
                {t.fill(c.gapLine, { label: gap.label, state: c.gapStates[gap.state].toLowerCase() })}
                {gap.note ? <span className="text-muted-foreground">{t.fill(c.gapNote, { note: gap.note })}</span> : null}
              </span>
            ))}
          {set.sourceDiscrepancies.map((item) => (
            <span key={`${item.manifestDocumentId}-${item.label}-${item.page}`}>
              {t.fill(c.discrepancy, { title: item.title, label: item.label, page: item.page, stated: item.stated, computed: item.computed })}{' '}
              {item.findingId ? (
                <Link className="underline" href={`/deals/${dealId}/findings/${item.findingId}`}>
                  {c.draftFinding}
                </Link>
              ) : (
                <span className="text-muted-foreground">{c.becomesDraft}</span>
              )}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
