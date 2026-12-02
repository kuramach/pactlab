'use client';

import { Badge, Button, fill } from '@pactlab/ui';
import { documents } from '../../../../../messages/en/documents';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CopyButton } from '../../../_lib/copy-button';
import { citationHref } from '../../../documents/_lib/view';
import { categorizeDocument, requestFromSeller } from './actions';
import { sortDocument } from './sorting';

export interface ChecklistItemView {
  readonly id: string;
  readonly label: string;
  readonly need: 'REQUIRED' | 'OPTIONAL';
  readonly state: 'RECEIVED' | 'PARTIAL' | 'CONNECTED' | 'MISSING';
  readonly documentIds: readonly string[];
  readonly connections: readonly string[];
  readonly connectable: readonly string[];
  readonly missingFor: readonly string[];
}

export interface NeedsYouView {
  readonly documentId: string;
  readonly fileName: string;
  readonly state: 'NEEDS_YOU' | 'NOT_READ';
  readonly category: string | null;
  readonly question: string | null;
  readonly reason: string | null;
  readonly confidence: number | null;
}

export interface IntakeView {
  readonly pack: { readonly id: string; readonly label: string };
  readonly checklist: readonly ChecklistItemView[];
  readonly request: string;
  readonly needsYou: readonly NeedsYouView[];
  readonly unclassified: readonly string[];
  readonly refiled: readonly {
    readonly documentId: string;
    readonly fileName: string;
    readonly from: string;
    readonly to: string | null;
    readonly recheck: { readonly draftFindings: number; readonly acceptedFindings: number; readonly balanceSheetItems: number };
  }[];
  readonly removedAtSource: readonly { readonly documentId: string; readonly fileName: string }[];
  readonly categories: readonly { readonly id: string; readonly label: string; readonly route: string }[];
}

const PROVIDER_LABEL: Readonly<Record<string, string>> = { github: 'GitHub', jira: 'Jira', stripe: 'Stripe' };
const provider = (id: string) => PROVIDER_LABEL[id] ?? id;

const STATE_TONE: Record<ChecklistItemView['state'], 'reviewed' | 'calculation' | 'draft' | 'neutral'> = { RECEIVED: 'reviewed', PARTIAL: 'draft', CONNECTED: 'calculation', MISSING: 'draft' };

/**
 * Intake (T-098), in two parts since T-213d. `review` (on Documents): new files sorted as soon as a buyer opens the
 * page, the files the AI was unsure about with their question and a one-click answer, re-filed and removed files.
 * `checklist` (on Sources, with every other way evidence arrives): what this pact expects, whether each is
 * received, connected or missing, and the request list for what is missing, ready to send to the counterparty.
 */
export function IntakePanel({
  dealId,
  intake,
  writer,
  aiOn,
  hasSeller,
  part,
  copy = documents.intake,
}: {
  dealId: string;
  intake: IntakeView;
  writer: boolean;
  aiOn: boolean;
  hasSeller: boolean;
  part: 'review' | 'checklist';
  copy?: typeof documents.intake;
}) {
  const router = useRouter();
  const missingRequired = intake.checklist.filter((item) => (item.state === 'MISSING' || item.state === 'PARTIAL') && item.need === 'REQUIRED').length;
  const missing = intake.checklist.filter((item) => item.state === 'MISSING' || item.state === 'PARTIAL');
  const [sorting, setSorting] = useState<number | null>(null);
  const started = useRef(new Set<string>());

  // New files from the seller (or earlier uploads) are sorted as soon as a buyer opens the page.
  useEffect(() => {
    if (part !== 'review' || !aiOn || !writer) return;
    const waiting = intake.unclassified.filter((id) => !started.current.has(id));
    if (waiting.length === 0) return;
    waiting.forEach((id) => started.current.add(id));
    void (async () => {
      setSorting(waiting.length);
      for (const [index, id] of waiting.entries()) {
        await sortDocument(dealId, id);
        setSorting(waiting.length - index - 1);
      }
      setSorting(null);
      router.refresh();
    })();
  }, [part, aiOn, writer, dealId, intake.unclassified, router]);

  if (part === 'review') {
    const nothing = sorting === null && intake.refiled.length === 0 && intake.removedAtSource.length === 0 && intake.needsYou.length === 0 && !(intake.unclassified.length > 0 && !aiOn);
    if (nothing) return null;
    return (
      <div className="flex flex-col gap-4 text-sm">
        {sorting !== null ? (
          <p role="status" className="text-xs text-muted-foreground">
            {fill(copy.sorting, { count: sorting })}
          </p>
        ) : null}

        {intake.refiled.length > 0 ? (
          <section aria-labelledby="refiled" className="flex flex-col gap-1 rounded-md border border-border p-3">
            <h3 id="refiled" className="font-semibold">
              {copy.refiledTitle}
            </h3>
            <ul className="flex flex-col gap-1">
              {intake.refiled.map((entry) => (
                <li key={entry.documentId}>
                  <Link href={citationHref(dealId, { documentId: entry.documentId, pageNumber: 1 })} scroll={false} className="font-medium hover:underline">
                    {entry.fileName}
                  </Link>{' '}
                  {fill(copy.moved, {
                    from: entry.from.toLowerCase(),
                    to: entry.to?.toLowerCase() ?? copy.unsorted,
                    parts: [
                      entry.recheck.draftFindings ? fill(copy.drafts, { count: entry.recheck.draftFindings }) : null,
                      entry.recheck.acceptedFindings ? fill(copy.accepted, { count: entry.recheck.acceptedFindings }) : null,
                      entry.recheck.balanceSheetItems ? fill(copy.balance, { count: entry.recheck.balanceSheetItems }) : null,
                    ]
                      .filter(Boolean)
                      .join(', '),
                  })}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {intake.removedAtSource.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            {fill(copy.removed, { files: intake.removedAtSource.map((entry) => entry.fileName).join(', ') })}
          </p>
        ) : null}

        {intake.needsYou.length > 0 ? (
          <section aria-labelledby="needs-you" className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50/60 p-3">
            <h3 id="needs-you" className="font-semibold">
              {fill(intake.needsYou.length === 1 ? copy.needsYouOne : copy.needsYouMany, { count: intake.needsYou.length })}
            </h3>
            <ul className="flex flex-col divide-y divide-amber-200">
              {intake.needsYou.map((item) => (
                <NeedsYouRow key={item.documentId} dealId={dealId} item={item} categories={intake.categories} writer={writer} copy={copy} />
              ))}
            </ul>
          </section>
        ) : null}

        {intake.unclassified.length > 0 && !aiOn ? <p className="text-xs text-muted-foreground">{fill(copy.unsortedNote, { count: intake.unclassified.length })}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <section aria-labelledby="checklist" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="checklist" className="font-semibold">
            {fill(copy.checklist, { pack: intake.pack.label })}
            {missingRequired > 0 ? <span className="ml-2 font-normal text-muted-foreground">{fill(copy.missingRequired, { count: missingRequired })}</span> : null}
          </h3>
          {missing.length > 0 ? (
            <span className="flex flex-wrap items-center gap-2">
              {writer && hasSeller ? <RequestButton dealId={dealId} items={missing.map((item) => item.id)} copy={copy} /> : null}
              <CopyButton text={intake.request} label={copy.copyRequest} />
            </span>
          ) : null}
        </div>
        <ul className="grid gap-1 sm:grid-cols-2">
          {intake.checklist.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
              <span>
                {item.label}
                {item.need === 'OPTIONAL' ? <span className="ml-1 text-xs text-muted-foreground">{copy.optional}</span> : null}
              </span>
              <span className="flex items-center gap-2 text-xs">
                {item.state === 'RECEIVED' && item.documentIds[0] ? (
                  <Link href={citationHref(dealId, { documentId: item.documentIds[0], pageNumber: 1 })} scroll={false} className="text-muted-foreground hover:underline">
                    {fill(item.documentIds.length === 1 ? copy.fileOne : copy.fileMany, { count: item.documentIds.length })}
                  </Link>
                ) : null}
                {item.state === 'CONNECTED' ? <span className="text-muted-foreground">{item.connections.map(provider).join(', ')}</span> : null}
                {item.missingFor.length > 0 ? (
                  <span className="text-muted-foreground" title={item.missingFor.join(', ')}>
                    {fill(copy.noneYet, { names: item.missingFor.slice(0, 3).join(', ') })}
                    {item.missingFor.length > 3 ? fill(copy.more, { count: item.missingFor.length - 3 }) : ''}
                  </span>
                ) : null}
                {item.state === 'MISSING' && item.connectable.length > 0 ? (
                  <Link href={`/deals/${dealId}/sources`} className="text-indigo-ink hover:underline">
                    {fill(copy.connect, { providers: item.connectable.map(provider).join(copy.or) })}
                  </Link>
                ) : null}
                <Badge variant={STATE_TONE[item.state]}>{copy.states[item.state]}</Badge>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function NeedsYouRow({ dealId, item, categories, writer, copy }: { dealId: string; item: NeedsYouView; categories: IntakeView['categories']; writer: boolean; copy: typeof documents.intake }) {
  const router = useRouter();
  const [category, setCategory] = useState(item.category ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const file = async () => {
    setSaving(true);
    setError(null);
    const result = await categorizeDocument(dealId, item.documentId, category).catch(() => ({ kind: 'error' as const, message: copy.notSaved }));
    setSaving(false);
    if (result.kind === 'error') setError(result.message);
    else router.refresh();
  };

  return (
    <li className="flex flex-col gap-2 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link href={citationHref(dealId, { documentId: item.documentId, pageNumber: 1 })} scroll={false} className="font-medium hover:underline">
          {item.fileName}
        </Link>
        {item.confidence !== null && item.category ? (
          <span className="text-xs text-muted-foreground">{fill(copy.bestGuess, { category: categories.find((c) => c.id === item.category)?.label ?? item.category, percent: Math.round(item.confidence * 100) })}</span>
        ) : null}
      </div>
      <p>{item.question}</p>
      {item.reason ? <p className="text-xs text-muted-foreground">{fill(copy.why, { reason: item.reason })}</p> : null}
      {writer ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label={fill(copy.whatIs, { file: item.fileName })}
            className="rounded-md border border-border bg-background px-2 py-1"
          >
            <option value="" disabled>
              {copy.choose}
            </option>
            {categories.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <Button type="button" size="sm" disabled={!category || saving} onClick={() => void file()}>
            {saving ? copy.saving : copy.fileIt}
          </Button>
          {error ? <span className="text-xs text-red-700">{error}</span> : null}
        </div>
      ) : null}
    </li>
  );
}

function RequestButton({ dealId, items, copy }: { dealId: string; items: readonly string[]; copy: typeof documents.intake }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  if (state === 'sent') return <span className="text-xs text-muted-foreground">{copy.requestSent}</span>;
  if (!open) {
    return (
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        {copy.askSeller}
      </Button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input value={note} onChange={(event) => setNote(event.target.value)} placeholder={copy.notePlaceholder} aria-label={copy.noteAria} className="w-64 rounded-md border border-border bg-background px-2 py-1 text-xs" />
      <Button
        type="button"
        size="sm"
        disabled={state === 'sending'}
        onClick={() => {
          setState('sending');
          void requestFromSeller(dealId, items, note).then((result) => {
            if (result.kind === 'error') {
              setError(result.message);
              setState('idle');
            } else {
              setState('sent');
              router.refresh();
            }
          });
        }}
      >
        {state === 'sending' ? copy.sending : fill(items.length === 1 ? copy.sendOne : copy.sendMany, { count: items.length })}
      </Button>
      {error ? <span className="text-xs text-red-700">{error}</span> : null}
    </span>
  );
}
