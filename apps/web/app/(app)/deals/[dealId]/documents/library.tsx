'use client';

import { Badge, Button } from '@pactlab/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fill } from '@pactlab/ui';
import { documents } from '../../../../../messages/en/documents';
import { readerDate, UTC_CLOCK, type ReaderClock } from '../../../../../lib/i18n/dates';
import { libraryHref } from './library-href';
import { importTargetOf, TABLE_TYPES } from './spreadsheets';

export { importTargetOf, TABLE_TYPES } from './spreadsheets';
import { DOCUMENT_KINDS } from '@pactlab/contracts';
import { useState } from 'react';
import { citationHref, visionLine, type DocumentListItem } from '../../../documents/_lib/view';
import { classifyOne, extractOne, importDocument, readImagesAgain } from './actions';

export interface LibraryRow extends DocumentListItem {
  /** AI drafts and decided findings citing this document. */
  readonly findings: number;
  readonly pending: number;
}

type SortKey = 'name' | 'uploaded' | 'pages';

const KIND: Readonly<Record<string, string>> = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
  'text/csv': 'CSV',
  'text/plain': 'Text',
  'text/markdown': 'Markdown',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PowerPoint',
  'image/png': 'Image',
  'image/jpeg': 'Image',
};

export const kindOf = (contentType: string) => KIND[contentType] ?? 'File';

/** What intake made of the file (T-098), for the Category column. */
export function categoryCell(row: Pick<LibraryRow, 'intake'>, labels: Readonly<Record<string, string>>, copy = documents.library.category): { label: string; tone: 'neutral' | 'reviewed' | 'draft'; title?: string } {
  const intake = row.intake;
  if (!intake || intake.state === 'UNCLASSIFIED') return { label: copy.notSorted, tone: 'neutral' };
  if (intake.state === 'NEEDS_YOU' || intake.state === 'NOT_READ') return { label: copy.needsYou, tone: 'draft', ...(intake.question ? { title: intake.question } : {}) };
  const label = (intake.category && labels[intake.category]) ?? intake.category ?? copy.filed;
  const who = intake.source === 'PERSON' ? copy.byPerson : `${copy.byAi}${intake.confidence !== null ? fill(copy.sure, { percent: Math.round(intake.confidence * 100) }) : ''}`;
  return { label: intake.counterpartyName ? `${label} · ${intake.counterpartyName}` : label, tone: 'reviewed', title: [who, intake.reason].filter(Boolean).join(' — ') };
}

/** Every type the library can filter by, from the shared contract. */
export const LIBRARY_KINDS = Object.keys(DOCUMENT_KINDS);

/** What people see while a file is checked for malware, and when it is refused (T-103). */
export const MALWARE_COPY = documents.library.malware;

/** The malware check's line under a file's name, or null once it is ready (or was never quarantined). */
export function scanLine(row: Pick<LibraryRow, 'status'>, copy: typeof MALWARE_COPY = MALWARE_COPY): { text: string; alert: boolean } | null {
  if (row.status === 'SCANNING') return { text: copy.checking, alert: false };
  if (row.status === 'REJECTED_MALWARE') return { text: copy.blocked, alert: true };
  if (row.status === 'SCAN_FAILED') return { text: copy.failed, alert: true };
  return null;
}

function aiState(row: LibraryRow, aiOn: boolean, copy: typeof documents.library.ai): { label: string; tone: 'neutral' | 'reviewed' | 'draft' } {
  if (row.status === 'PURGED') return { label: copy.purged, tone: 'neutral' };
  if (row.status === 'SCANNING') return { label: copy.notRead, tone: 'neutral' };
  if (row.status === 'REJECTED_MALWARE') return { label: copy.blocked, tone: 'neutral' };
  if (row.status === 'SCAN_FAILED') return { label: copy.notStored, tone: 'neutral' };
  if (row.aiExcluded) return { label: copy.excluded, tone: 'neutral' };
  if (row.findings > 0) return row.pending > 0 ? { label: fill(copy.toReview, { count: row.pending }), tone: 'draft' } : { label: copy.reviewed, tone: 'reviewed' };
  return { label: aiOn ? copy.noDrafts : copy.off, tone: 'neutral' };
}

/**
 * The deal's document library (T-094 B11): each document with its type,
 * pages, upload date, AI state and finding count; search, filter by type and
 * sort, all in the database a page at a time (T-126); select several on the
 * page to re-run AI extraction. Clicking a name opens it in the page pane.
 */
export function DocumentLibrary({
  dealId,
  rows,
  openId,
  aiOn,
  writer,
  categoryLabels = {},
  total,
  filters,
  params,
  copy = documents.library,
  clock = UTC_CLOCK,
}: {
  /** The reader's language and time zone, for upload dates. */
  clock?: ReaderClock;
  dealId: string;
  /** This page of the library, already searched, filtered and ordered by the API. */
  rows: readonly LibraryRow[];
  openId?: string;
  aiOn: boolean;
  writer: boolean;
  /** Category id → label for this pact (from intake). */
  categoryLabels?: Readonly<Record<string, string>>;
  /** Documents matching the search and type, across every page. */
  total: number;
  filters: { readonly q: string; readonly kind: string; readonly sort: SortKey; readonly dir: 'asc' | 'desc' };
  /** The page's other URL parameters, kept on every link. */
  params: Readonly<Record<string, string>>;
  copy?: typeof documents.library;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(filters.q);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [running, setRunning] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const shown = rows;
  const go = (overrides: Record<string, string | undefined>) => router.push(`/deals/${dealId}/documents?${libraryHref(params, overrides)}`);
  const descending = filters.dir === 'desc';

  const header = (key: SortKey, label: string) => {
    // A new column starts newest or largest first (names A to Z); the same column flips.
    const next = filters.sort === key ? (descending ? 'asc' : 'desc') : key === 'name' ? 'asc' : 'desc';
    return (
      <th scope="col" aria-sort={filters.sort === key ? (descending ? 'descending' : 'ascending') : 'none'} className="px-2 py-2 font-medium">
        <Link href={`/deals/${dealId}/documents?${libraryHref(params, { sort: key, dir: next })}`} className="hover:underline">
          {label}
          {filters.sort === key ? (descending ? ' ↓' : ' ↑') : ''}
        </Link>
      </th>
    );
  };

  const rerun = async () => {
    // Spreadsheets are imported as data, not read as contracts (Kumar, 2026-11-25).
    const ids = shown.filter((row) => selected.has(row.id) && !row.aiExcluded && row.status === 'AVAILABLE' && !TABLE_TYPES.has(row.contentType)).map((row) => row.id);
    let drafted = 0;
    const problems: string[] = [];
    for (const id of ids) {
      setRunning(id);
      const result = await extractOne(dealId, id).catch(() => ({ kind: 'error' as const, message: copy.extractionFailed }));
      if (result.kind === 'ok') drafted += result.drafted;
      else problems.push(`${rows.find((row) => row.id === id)?.fileName}: ${result.message}`);
      router.refresh();
    }
    setRunning(null);
    setSelected(new Set());
    setNote(problems.length ? problems.join(' ') : fill(copy.extractionDone, { count: ids.length, drafted }));
  };

  /** Let the AI sort selected files: earlier uploads, or ones to look at again. A person's answer is kept. */
  const sortSelected = async () => {
    const ids = shown.filter((row) => selected.has(row.id) && row.status === 'AVAILABLE').map((row) => row.id);
    let filed = 0;
    let asked = 0;
    const problems: string[] = [];
    for (const id of ids) {
      setRunning(id);
      const result = await classifyOne(dealId, id).catch(() => ({ kind: 'error' as const, message: copy.sortFailed }));
      if (result.kind === 'filed') filed += 1;
      else if (result.kind === 'needs-you') asked += 1;
      else problems.push(`${rows.find((row) => row.id === id)?.fileName}: ${result.message}`);
      router.refresh();
    }
    setRunning(null);
    setSelected(new Set());
    setNote(problems.length ? problems.join(' ') : fill(copy.sorted, { count: ids.length, filed, asked }));
  };

  const allShownSelected = shown.length > 0 && shown.every((row) => selected.has(row.id));

  return (
    <nav aria-label={copy.navAria} className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            go({ q: query.trim() || undefined });
          }}
        >
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchAria}
            className="w-56 rounded-md border border-border bg-background px-3 py-1.5"
          />
        </form>
        <select value={filters.kind} onChange={(event) => go({ kind: event.target.value === 'ALL' ? undefined : event.target.value })} aria-label={copy.filterAria} className="rounded-md border border-border bg-background px-2 py-1.5">
          <option value="ALL">{copy.allTypes}</option>
          {LIBRARY_KINDS.map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
        </select>
        <span className="text-muted-foreground">
          {fill(total === 1 ? copy.countOne : copy.countMany, { count: total, matching: filters.q || filters.kind !== 'ALL' ? copy.matching : '' })}
        </span>
        {writer && aiOn && selected.size > 0 ? (
          <>
            <Button type="button" size="sm" variant="outline" disabled={running !== null} onClick={() => void sortSelected()}>
              {running ? copy.working : fill(copy.sortWithAi, { count: selected.size })}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={running !== null} onClick={() => void rerun()}>
              {running ? copy.runningExtraction : fill(copy.rerun, { count: selected.size })}
            </Button>
          </>
        ) : null}
      </div>
      {note ? (
        <p role="status" className="text-xs text-muted-foreground">
          {note}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full min-w-[48rem] border-collapse text-left">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-8 px-2 py-2">
                <input
                  type="checkbox"
                  aria-label={copy.selectAll}
                  checked={allShownSelected}
                  onChange={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((row) => row.id)))}
                />
              </th>
              {header('name', copy.name)}
              <th scope="col" className="px-2 py-2 font-medium">
                {copy.categoryColumn}
              </th>
              <th scope="col" className="px-2 py-2 font-medium">
                {copy.type}
              </th>
              {header('pages', copy.pages)}
              {header('uploaded', copy.uploaded)}
              <th scope="col" className="px-2 py-2 font-medium">
                {copy.aiColumn}
              </th>
              <th scope="col" className="px-2 py-2 font-medium">{copy.findings}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const state = aiState(row, aiOn, copy.ai);
              const category = categoryCell(row, categoryLabels, copy.category);
              return (
                <tr key={row.id} className={`border-t border-border ${row.id === openId ? 'bg-muted' : ''}`}>
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      aria-label={fill(copy.selectOne, { name: row.fileName })}
                      checked={selected.has(row.id)}
                      onChange={() =>
                        setSelected((current) => {
                          const next = new Set(current);
                          if (next.has(row.id)) next.delete(row.id);
                          else next.add(row.id);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td className="px-2 py-2">
                    {row.status === 'AVAILABLE' || row.status === 'PURGED' ? (
                      <Link href={citationHref(dealId, { documentId: row.id, pageNumber: 1 })} scroll={false} className="font-medium hover:underline" aria-current={row.id === openId ? 'page' : undefined}>
                        {row.fileName}
                      </Link>
                    ) : (
                      <span className="font-medium">{row.fileName}</span>
                    )}
                    {(() => {
                      // T-103: being checked for malware, or refused and not stored.
                      const scan = scanLine(row, copy.malware);
                      if (!scan) return null;
                      return (
                        <span className={`block text-xs ${scan.alert ? 'text-red-700' : 'text-muted-foreground'}`} role={scan.alert ? 'alert' : 'status'}>
                          {scan.text}
                        </span>
                      );
                    })()}
                    {row.source && row.source.state !== 'CURRENT' ? (
                      <span className="ml-2 text-xs text-muted-foreground">{row.source.state === 'REMOVED' ? copy.removed : copy.older}</span>
                    ) : null}
                    {row.intake?.sourcePath ? <span className="block text-xs text-muted-foreground">{row.intake.sourcePath}</span> : null}
                    {(() => {
                      // T-121: reading the document's images, said plainly; a failure offers Read again.
                      const line = visionLine(row.vision);
                      if (!line) return null;
                      return (
                        <span className="block text-xs text-muted-foreground" role="status">
                          {line.text}
                          {line.retry ? (
                            <Button type="button" variant="link" size="sm" className="ml-1 h-auto p-0 text-xs" onClick={() => void readImagesAgain(dealId, row.id).then(() => router.refresh())}>
                              {copy.readAgain}
                            </Button>
                          ) : null}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-2 py-2">
                    <Badge variant={category.tone} title={category.title}>
                      {category.label}
                    </Badge>
                    {writer && importTargetOf(row) ? (
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="ml-1 h-auto p-0 text-xs"
                        disabled={running === `import:${row.id}`}
                        onClick={() => {
                          setRunning(`import:${row.id}`);
                          void importDocument(dealId, row.id, importTargetOf(row) as string).then((result) => {
                            setRunning(null);
                            setNote(result.message);
                          });
                        }}
                      >
                        {running === `import:${row.id}` ? copy.reading : copy.importData}
                      </Button>
                    ) : null}
                  </td>
                  <td className="px-2 py-2 text-muted-foreground">{kindOf(row.contentType)}</td>
                  <td className="px-2 py-2 tabular-nums">{row.status === 'AVAILABLE' ? fill(copy.pp, { count: row.pageCount }) : '—'}</td>
                  <td className="px-2 py-2 tabular-nums text-muted-foreground">{readerDate(row.createdAt, clock)}</td>
                  <td className="px-2 py-2">
                    <Badge variant={state.tone}>{running === row.id ? copy.extracting : state.label}</Badge>
                  </td>
                  <td className="px-2 py-2 tabular-nums">{row.findings}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </nav>
  );
}
