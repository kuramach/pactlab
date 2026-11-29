'use client';

import type { ImportMappingBody, ImportPreviewView, ImportProgressView, UploadDetailView } from '@pactlab/contracts';
import { AMOUNT_UNITS, DATE_FORMATS, guessLayout, layoutProblems, namesOnly, NUMBER_FORMATS, PERIOD_COLUMN, PNL_KINDS, reshapeTable, VALUE_COLUMN, type ImportMapping, type PnlKind, formatDate, formatNumber } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { sources } from '../../../../../../../messages/en/sources';
import { Slots } from '../../../../_lib/slots';
import { choiceOf, cleanMapping, definitionFor, importedUrl, sourceFromChoice, unmappedRequired } from '../_lib/mapping-form';
import { GuidancePanel } from './guidance-panel';
import { ReadingCard, readingFacts } from './reading-card';
import { cancelUpload, chooseHeaderRow, chooseSheet, importProgressOf, importWithMapping, previewMapping, readFresh } from '../actions';

const inputClass =
  'w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

const NUMBER_LABELS: Record<(typeof NUMBER_FORMATS)[number], string> = {
  DOT_DECIMAL: '1,234.56',
  COMMA_DECIMAL: '1.234,56',
};
const DELIMITER_LABELS: Record<string, string> = { ',': 'comma-separated', ';': 'semicolon-separated', '\t': 'tab-separated' };
const POLL_MS = 2_000;

const SYNTHETIC = new Set([PERIOD_COLUMN, VALUE_COLUMN]);

/** A preview row in a few words, for choosing the header: "Row 3: Unit # · Bldg · Occupancy…". */
const rowLabel = (cells: readonly string[], index: number) => {
  const text = cells.filter(Boolean).slice(0, 4).join(' · ');
  return `Row ${index + 1}: ${text.length > 60 ? `${text.slice(0, 60)}…` : text || '(blank)'}`;
};

/** How the file was read, in words: “Excel workbook, sheet Loans” or “semicolon-separated text, Windows-1252”. */
export function describeRead(read: ReadInfo): string {
  if (read.format === 'XLSX') return `Excel workbook, sheet “${read.sheet ?? ''}”`;
  const separated = DELIMITER_LABELS[read.delimiter ?? ','] ?? 'comma-separated';
  return `${separated} text${read.encoding === 'WINDOWS-1252' ? ', Windows-1252 (Western European) characters' : ''}`;
}

type ReadInfo = Pick<UploadDetailView, 'format' | 'encoding' | 'delimiter' | 'sheet' | 'sheets'>;


/**
 * Step 2 and 3: confirm how each column maps to the import target's fields —
 * the standard invoice line for billing, or a pack extract such as a loan tape
 * or rent roll (ADR 0010) — check the result on every row, then import. The
 * server decides every step.
 */
export function MappingEditor({
  dealId,
  uploadId,
  header,
  sample,
  suggested,
  read,
  assist = null,
  guidance = null,
  headerRow = null,
  preview: grid = [],
  rowCount = null,
  copy = sources.mapping,
  readingCopy = sources.reading,
  guidanceCopy = sources.guidance,
}: {
  dealId: string;
  uploadId: string;
  header: string[];
  sample: string[][];
  suggested: ImportMappingBody;
  /** How the API read the file; absent for older callers (treated as CSV). */
  read?: ReadInfo;
  /** What the mapping assistant filled in and asks (Kumar, 2026-11-21); null for older uploads. */
  assist?: UploadDetailView['assist'];
  /** What the person told the AI about the file (T-152), quoted back and editable. */
  guidance?: UploadDetailView['guidance'];
  /** The header's row among the sheet's first rows, and those rows, for moving the header. */
  headerRow?: number | null;
  preview?: string[][];
  /** Rows below the header, for saying how the file was read. */
  rowCount?: number | null;
  copy?: typeof sources.mapping;
  readingCopy?: typeof sources.reading;
  guidanceCopy?: typeof sources.guidance;
}) {
  const KIND_LABELS = copy.kinds;
  const UNIT_LABELS = copy.units;
  const PHASE_LABELS = copy.phases;
  const ISSUE_TEXT: Record<string, string> = copy.issues;
  const fill = (message: string, values: Record<string, string | number>) => message.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
  const router = useRouter();
  const [mapping, setMapping] = useState<ImportMapping>(suggested as ImportMapping);
  const [preview, setPreview] = useState<ImportPreviewView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // A background import (large files): the run to follow, and its last progress.
  const [runId, setRunId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ImportProgressView | null>(null);
  // The upload's own target decides the fields: never assume billing.
  const definition = definitionFor(mapping);
  const billing = definition.target === 'BILLING_INVOICE_LINE';
  const hasMoney = definition.fields.some((field) => field.kind === 'money');
  const missing = unmappedRequired(mapping, definition);
  // The table the fields map from: the file's columns, or (months across) the reshaped ones.
  const shaped = useMemo(() => {
    const table = { header, rows: sample.map((cells) => ({ cells, text: '' })) };
    return layoutProblems(definition, header, mapping.layout).length === 0 ? reshapeTable(table, mapping.layout) : table;
  }, [definition, header, sample, mapping.layout]);
  const columns = shaped.header;
  const months = definition.fields.some((field) => field.name === 'month');
  const across = mapping.layout && mapping.layout.kind !== 'ROWS' ? mapping.layout : null;
  const guessed = useMemo(() => (months && !across ? guessLayout(definition, header) : null), [definition, header, months, across]);
  // The assistant's questions, answered by mapping the field or by saying it is not in the file.
  const [settled, setSettled] = useState<Set<number>>(new Set());
  const questions = (assist?.questions ?? []).map((question, index) => ({
    ...question,
    index,
    open: !settled.has(index) && (question.field === null || (mapping.fields[question.field]?.kind ?? 'none') === 'none'),
  }));
  const openQuestions = questions.filter((question) => question.open);
  const matchedCount = definition.fields.filter((field) => (mapping.fields[field.name]?.kind ?? 'none') !== 'none').length;
  const matchedAll = missing.length === 0 && openQuestions.length === 0;
  // "Not quite, let me explain" (and "Explain in your own words" on a question) opens the guidance, in the person's words.
  const [explain, setExplain] = useState(0);
  // A file in the standard format imports as it is (Kumar, 2026-11-25: "If the format is exactly as we asked for, we
  // are good"): no card to confirm. A new format is read and talked through first.
  const needsReading = assist !== null && (assist.source === 'AI' || assist.note !== null || questions.length > 0 || missing.length > 0);
  const facts = readingFacts({
    definition,
    headerRow,
    header,
    rowCount,
    layout: suggested.layout as ImportMapping['layout'],
    lineKinds: suggested.lineKinds as ImportMapping['lineKinds'],
    matched: Object.values(suggested.fields).filter((source) => source !== undefined && source.kind !== 'none').length,
    questions: questions.length,
  });
  const unsure = new Set(assist?.unsureLines ?? []);
  const accounts = useMemo(() => {
    if (!definition.lineItems) return [];
    const source = mapping.fields['account'];
    const at = source?.kind === 'column' ? shaped.header.indexOf(source.column) : -1;
    const seen = [...Object.keys(mapping.lineKinds ?? {}), ...(at >= 0 ? shaped.rows.map((row) => (row.cells[at] ?? '').trim()) : [])];
    return [...new Set(seen.filter(Boolean))];
  }, [definition.lineItems, mapping.fields, mapping.lineKinds, shaped]);

  const update = (next: ImportMapping) => {
    setMapping(next);
    setPreview(null);
    setMessage(null);
  };
  const columnSample = (choice: string) => {
    const index = choice.startsWith('column:') ? columns.indexOf(choice.slice(7)) : -1;
    return index < 0 ? '' : shaped.rows.map((row) => row.cells[index] ?? '').filter(Boolean).slice(0, 3).join(' · ');
  };
  const moveHeader = (row: number) =>
    startTransition(async () => {
      const result = await chooseHeaderRow(dealId, uploadId, row);
      if (result.message) setMessage(result.message);
      else router.refresh();
    });
  // Months across, switched on or off by a person: the month (and a statement's amount and lines) follow.
  const setAcross = (on: boolean) => {
    if (on) {
      const read = namesOnly(definition, headerRow ?? 1, header, {}, null);
      update({ ...mapping, layout: read.layout, fields: { ...mapping.fields, ...read.fields } });
      return;
    }
    const fields = Object.fromEntries(
      Object.entries(mapping.fields).map(([name, source]) => [name, source.kind === 'column' && (SYNTHETIC.has(source.column) || !header.includes(source.column)) ? { kind: 'none' as const } : source]),
    );
    const { layout: _layout, ...rest } = mapping;
    update({ ...rest, fields });
  };
  const setKind = (account: string, kind: PnlKind | '') => {
    const rest = Object.fromEntries(Object.entries(mapping.lineKinds ?? {}).filter(([name]) => name !== account));
    update({ ...mapping, lineKinds: kind ? { ...rest, [account]: kind } : rest });
  };

  // The lines to look at first: ones Pactlab was unsure of, without a kind, or a total the check found off.
  const lineAccounts = [...new Set([...accounts, ...(preview?.unclassified ?? [])])];
  const needsLook = (account: string) => unsure.has(account) || !mapping.lineKinds?.[account] || (preview?.unclassified ?? []).includes(account);
  const lineRows = (list: readonly string[]) =>
    list.length === 0 ? null : (
      <table className="w-full text-left text-sm">
        <tbody className="divide-y divide-border">
          {list.map((account) => {
            const kind = mapping.lineKinds?.[account] ?? '';
            return (
              <tr key={account} className={needsLook(account) ? 'bg-amber-50' : undefined}>
                <td className="py-1 pr-3">{account}</td>
                <td className="py-1">
                  <select aria-label={fill(copy.kindOfLine, { account })} className={inputClass} value={kind} onChange={(event) => setKind(account, event.target.value as PnlKind | '')}>
                    <option value="">{copy.chooseKind}</option>
                    {PNL_KINDS.map((option) => (
                      <option key={option} value={option}>
                        {KIND_LABELS[option]}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  const check = () =>
    startTransition(async () => {
      const result = await previewMapping(dealId, uploadId, cleanMapping(mapping));
      if (result.kind === 'ok') setPreview(result.preview);
      else setMessage(result.kind === 'error' ? result.message : null);
    });
  const runImport = () =>
    startTransition(async () => {
      const result = await importWithMapping(dealId, uploadId, cleanMapping(mapping));
      if (result.kind === 'background') setRunId(result.runId);
      else setMessage(result.message);
    });
  const pickSheet = (sheet: string) =>
    startTransition(async () => {
      const result = await chooseSheet(dealId, uploadId, sheet);
      if (result.message) setMessage(result.message);
      else router.refresh();
    });

  // Follow a background import until it finishes; leaving the page does not stop it.
  useEffect(() => {
    if (!runId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const next = await importProgressOf(dealId, runId);
      if (stopped) return;
      if (next) setProgress(next);
      if (next?.status === 'SUCCEEDED') {
        router.push(importedUrl(dealId, mapping.target, next, false, uploadId));
        return;
      }
      if (next?.status === 'FAILED') {
        setMessage(copy.importFailed);
        setRunId(null);
        return;
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId, dealId, mapping.target, router]);
  const cancel = () =>
    startTransition(async () => {
      const result = await cancelUpload(dealId, uploadId);
      setMessage(result.message);
    });
  const ready = preview !== null && preview.problems.length === 0 && preview.validRows > 0 && openQuestions.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{fill(copy.title, { what: billing ? copy.standardInvoiceLine : definition.label.toLowerCase() })}</CardTitle>
          <CardDescription>
            {billing ? copy.descriptionBilling : copy.descriptionOther}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {read ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span>{fill(copy.readAs, { how: describeRead(read) })}</span>
              {read.format === 'XLSX' && read.sheets.length > 1 ? (
                <label className="flex items-center gap-2 font-medium text-foreground">
                  {copy.sheet}
                  <select
                    aria-label={copy.sheet}
                    className={`${inputClass} w-auto`}
                    value={read.sheet ?? ''}
                    disabled={pending || runId !== null}
                    onChange={(event) => pickSheet(event.target.value)}
                  >
                    {read.sheets.map((sheet) => (
                      <option key={sheet}>{sheet}</option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          ) : null}
          {assist ? (
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
              {assist.source === 'AI' ? (
                <span>
                  <Slots text={copy.aiRead} slots={{ badge: <Badge variant="evidence">{copy.ai}</Badge> }} />
                </span>
              ) : null}
              {assist.source === 'FORMAT' && assist.format ? (
                <span className="flex flex-wrap items-center gap-2">
                  <span>
                    <Slots
                      text={fill(copy.formatRead, { date: formatDate(assist.format.confirmedAt, { locale: 'en-GB' }) })}
                      slots={{ file: <span className="font-medium">{assist.format.fileName}</span> }}
                    />
                    {assist.unsureLines.length > 0 ? (assist.unsureLines.length === 1 ? copy.unsureOne : fill(copy.unsureMany, { count: assist.unsureLines.length })) : ''}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending || runId !== null}
                    onClick={() =>
                      startTransition(async () => {
                        const result = await readFresh(dealId, uploadId);
                        if (result.message) setMessage(result.message);
                        else router.refresh();
                      })
                    }
                  >
                    {copy.readFresh}
                  </Button>
                </span>
              ) : null}
              {assist.note ? <span className="text-muted-foreground">{assist.note}</span> : null}
            </div>
          ) : null}
          {grid.length > 0 && !billing && needsReading ? <ReadingCard facts={facts} reading={assist?.reading ?? null} onExplain={() => setExplain((n) => n + 1)} copy={readingCopy} /> : null}
          {grid.length > 0 && !billing ? <GuidancePanel key={explain} dealId={dealId} uploadId={uploadId} guidance={guidance} grid={grid} disabled={pending || runId !== null} explaining={explain > 0} copy={guidanceCopy} /> : null}
          {openQuestions.length > 0 ? (
            <section aria-label={copy.needsYouAria} className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-950">
              <span className="font-medium">{copy.needsYou}</span>
              {openQuestions.map((question) => {
                const field = question.field ? definition.fields.find((entry) => entry.name === question.field) : null;
                return (
                  <div key={question.index} className="flex flex-col gap-2">
                    <span>{question.question}</span>
                    <div className="flex flex-wrap gap-2">
                      {field
                        ? question.options.map((option) => (
                            <Button
                              key={option}
                              size="sm"
                              variant="outline"
                              onClick={() => update({ ...mapping, fields: { ...mapping.fields, [field.name]: { kind: 'column', column: option } } })}
                            >
                              {option}
                            </Button>
                          ))
                        : null}
                      <Button size="sm" variant="outline" onClick={() => setSettled(new Set([...settled, question.index]))}>
                        {field ? (field.required ? copy.pickBelow : copy.notInFile) : copy.understood}
                      </Button>
                      {grid.length > 0 && !billing ? (
                        <Button size="sm" variant="outline" onClick={() => setExplain((n) => n + 1)}>
                          {copy.explain}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </section>
          ) : null}
          {grid.length > 1 || across || guessed?.kind !== 'ROWS' ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {grid.length > 1 ? (
                <label className="flex items-center gap-2 font-medium">
                  {copy.namesOn}
                  <select
                    aria-label={copy.headerRow}
                    className={`${inputClass} w-auto max-w-md`}
                    value={headerRow ?? 1}
                    disabled={pending || runId !== null}
                    onChange={(event) => moveHeader(Number(event.target.value))}
                  >
                    {grid.slice(0, 30).map((cells, index) => (
                      <option key={index} value={index + 1}>
                        {rowLabel(cells, index)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {across ? (
                <span className="flex flex-wrap items-center gap-2">
                  {fill(copy.monthsAcross, { from: across.periods[0]?.column ?? '', to: across.periods.at(-1)?.column ?? '', count: across.periods.length })}
                  <Button size="sm" variant="outline" onClick={() => setAcross(false)}>
                    {copy.oneRowPerRecord}
                  </Button>
                </span>
              ) : guessed && guessed.kind !== 'ROWS' ? (
                <Button size="sm" variant="outline" onClick={() => setAcross(true)}>
                  {copy.monthsAcrossButton}
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {copy.dateFormat}
              <select
                className={inputClass}
                value={mapping.dateFormat}
                onChange={(event) => update({ ...mapping, dateFormat: event.target.value as ImportMapping['dateFormat'] })}
              >
                {DATE_FORMATS.map((format) => (
                  <option key={format}>{format}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {copy.numberFormat}
              <select
                className={inputClass}
                value={mapping.numberFormat}
                onChange={(event) => update({ ...mapping, numberFormat: event.target.value as ImportMapping['numberFormat'] })}
              >
                {NUMBER_FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {NUMBER_LABELS[format]}
                  </option>
                ))}
              </select>
            </label>
            {hasMoney ? (
            <label className="flex flex-col gap-1 text-sm font-medium">
              {copy.amountsAre}
              <select
                className={inputClass}
                value={mapping.amountUnit}
                onChange={(event) => update({ ...mapping, amountUnit: event.target.value as ImportMapping['amountUnit'] })}
              >
                {AMOUNT_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {UNIT_LABELS[unit]}
                  </option>
                ))}
              </select>
            </label>
            ) : null}
          </div>
          {billing ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={mapping.negateAmounts}
              onChange={(event) => update({ ...mapping, negateAmounts: event.target.checked })}
            />
            {copy.creditNotes}
          </label>
          ) : null}

          {/* Once every field is matched and nothing is asked, the matching folds away (Kumar, 2026-11-25: "make it simple"). */}
          <details key={matchedAll ? 'matched' : 'open'} open={!matchedAll} className="rounded-lg border border-border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">
              {matchedAll ? fill(copy.matchedAll, { matched: matchedCount, total: definition.fields.length }) : copy.howRead}
            </summary>
          <table className="mt-2 w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-medium">{copy.whatNeeds}</th>
                <th className="py-2 pr-3 font-medium">{copy.columnInFile}</th>
                <th className="py-2 font-medium">{copy.example}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {definition.fields.map((field) => {
                const source = mapping.fields[field.name];
                const choice = choiceOf(source);
                return (
                  <tr key={field.name} className="align-top">
                    <td className="py-2 pr-3">
                      <span className="font-medium">{field.label}</span>
                      {field.required ? <span className="ml-1 text-red-700">*</span> : null}
                      {(assist?.picks[field.name]?.by === 'AI' || assist?.picks[field.name]?.by === 'GUIDED') && choiceOf(source) === choiceOf(suggested.fields[field.name]) ? (
                        <Badge variant={assist.picks[field.name]?.by === 'GUIDED' ? 'reviewed' : 'evidence'} className="ml-2" title={assist.picks[field.name]?.reason ?? undefined}>
                          {assist.picks[field.name]?.by === 'GUIDED' ? copy.guidedByYou : copy.ai}
                        </Badge>
                      ) : null}
                      <span className="block text-xs text-muted-foreground">{field.hint}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <select
                        aria-label={fill(copy.sourceFor, { label: field.label })}
                        className={inputClass}
                        value={choice}
                        onChange={(event) =>
                          update({ ...mapping, fields: { ...mapping.fields, [field.name]: sourceFromChoice(event.target.value, source) } })
                        }
                      >
                        <option value="none">{copy.notInThisFile}</option>
                        {columns.map((column) => (
                          <option key={column} value={`column:${column}`}>
                            {column === PERIOD_COLUMN ? copy.periodsAcross : column === VALUE_COLUMN ? copy.figureUnder : column}
                          </option>
                        ))}
                        {field.name === definition.recordIdField ? null : <option value="constant">{copy.fixedValue}</option>}
                      </select>
                      {source?.kind === 'constant' ? (
                        <input
                          aria-label={fill(copy.fixedValueFor, { label: field.label })}
                          className={`${inputClass} mt-1`}
                          value={source.value}
                          onChange={(event) =>
                            update({ ...mapping, fields: { ...mapping.fields, [field.name]: { kind: 'constant', value: event.target.value } } })
                          }
                        />
                      ) : null}
                    </td>
                    <td className="py-2 font-mono text-xs text-muted-foreground">
                      {source?.kind === 'constant' ? source.value : columnSample(choice)}
                      {(assist?.picks[field.name]?.by === 'AI' || assist?.picks[field.name]?.by === 'GUIDED') && assist.picks[field.name]?.reason && choiceOf(source) === choiceOf(suggested.fields[field.name]) ? (
                        <span className="block font-sans">{assist.picks[field.name]?.reason}</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </details>
          {definition.lineItems && accounts.length > 0 ? (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">{copy.whatEachLine}</span>
              <span className="text-xs text-muted-foreground">
                {copy.lineNote}
              </span>
              {lineRows(lineAccounts.filter(needsLook))}
              {lineAccounts.some((account) => !needsLook(account)) ? (
                <details className="rounded-lg border border-border px-3 py-2">
                  <summary className="cursor-pointer text-sm">
                    {fill(lineAccounts.some(needsLook) ? copy.otherSure : copy.allSure, { count: lineAccounts.filter((account) => !needsLook(account)).length })}
                  </summary>
                  {lineRows(lineAccounts.filter((account) => !needsLook(account)))}
                </details>
              ) : null}
            </div>
          ) : null}
          {missing.length > 0 ? (
            <p className="text-sm text-muted-foreground">{fill(copy.beforeChecking, { fields: missing.join(', ') })}</p>
          ) : null}
          <div>
            <Button onClick={check} disabled={pending || missing.length > 0}>
              {pending && !preview ? copy.checking : copy.checkRows}
            </Button>
            {openQuestions.length > 0 ? <span className="ml-3 text-xs text-muted-foreground">{copy.answerQuestions}</span> : null}
          </div>
        </CardContent>
      </Card>

      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle>{copy.validation}</CardTitle>
            <CardDescription>
              {fill(billing ? copy.readyLines : copy.readyRows, { valid: preview.validRows, total: preview.rowCount })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            {/* T-170: a pact's amounts live in its own currency; nothing is converted, so the file must be in it. */}
            {!billing && preview.currency ? (
              <div className="flex flex-col gap-2">
                <p>
                  <Slots
                    text={fill(copy.amountsRead, { detected: preview.currency.detected.length > 0 ? fill(copy.fileShows, { codes: preview.currency.detected.join(copy.codesJoin) }) : '' })}
                    slots={{ currency: <span className="font-medium">{preview.currency.pact}</span> }}
                  />
                </p>
                {preview.currency.question || preview.currency.declared ? (
                  <label className="flex flex-wrap items-center gap-2">
                    <span>{preview.currency.question ?? copy.currencyQuestion}</span>
                    <select
                      aria-label={copy.currencyAria}
                      className="rounded-md border border-border bg-background px-2 py-1"
                      value={mapping.currency ?? ''}
                      onChange={(event) => update({ ...mapping, ...(event.target.value ? { currency: event.target.value } : { currency: undefined }) })}
                    >
                      <option value="">{copy.choose}</option>
                      {[...new Set([preview.currency.pact, ...preview.currency.detected])].map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            ) : null}
            {preview.problems.length > 0 ? (
              <ul role="alert" className="list-disc pl-5 text-red-800">
                {preview.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : null}
            {preview.tieOut.length > 0 ? (
              <div className="flex flex-col gap-2">
                <span className="font-medium">{copy.tieOutTitle}</span>
                <ul className="flex flex-col gap-1" data-numeric>
                  {preview.tieOut.map((gap) => (
                    <li key={`${gap.account}|${gap.month}`}>
                      <Slots
                        text={fill(copy.tieOutGap, { account: gap.account, month: gap.month })}
                        slots={{ stated: <span className="font-mono">{gap.stated}</span>, computed: <span className="font-mono">{gap.computed}</span> }}
                      />
                    </li>
                  ))}
                </ul>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={mapping.acceptTieOutGaps ?? false} onChange={(event) => update({ ...mapping, acceptTieOutGaps: event.target.checked })} />
                  {copy.acceptTieOut}
                </label>
              </div>
            ) : null}
            {preview.totals.length > 0 ? (
              <dl className="flex flex-wrap gap-4" data-numeric>
                {preview.totals.map((total) => (
                  <div key={total.currency} className="rounded-lg border border-border px-3 py-2">
                    <dt className="text-xs text-muted-foreground">
                      {fill(copy.totalLines, { currency: total.currency, lines: total.lines })}
                    </dt>
                    <dd className="font-mono text-base">{total.amount}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {preview.issues.length > 0 ? (
              <div className="flex flex-col gap-1">
                <span className="font-medium">{copy.skipped}</span>
                <ul className="flex flex-col gap-1">
                  {preview.issues.map((issue) => (
                    <li key={issue.code}>
                      <Badge variant="draft">{issue.count}</Badge> {ISSUE_TEXT[issue.code] ?? issue.code}
                      {issue.rows.length > 0 ? <span className="text-muted-foreground">{fill(copy.skippedRows, { rows: issue.rows.join(', ') })}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {preview.emptyFields.length > 0 ? (
              <p className="text-muted-foreground">
                {fill(copy.emptyOn, {
                  fields: preview.emptyFields
                    .map((entry) => `${definition.fields.find((field) => field.name === entry.field)?.label ?? entry.field} (${entry.rows})`)
                    .join(', '),
                })}
                {billing ? copy.emptyBilling : copy.emptyOther}
              </p>
            ) : null}
            {preview.sample.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="text-muted-foreground">
                    <tr>
                      {definition.fields.map((field) => (
                        <th key={field.name} className="whitespace-nowrap py-1 pr-3 font-medium">
                          {field.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sample.map((row, index) => (
                      <tr key={index} className="border-t border-border">
                        {definition.fields.map((field) => (
                          <td key={field.name} className="whitespace-nowrap py-1 pr-3">
                            {row[field.name] ?? '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {runId ? (
              <div role="status" aria-label={copy.progress} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <span className="font-medium">{PHASE_LABELS[progress?.phase ?? 'QUEUED']}</span>
                <progress className="h-2 w-full" max={progress?.total ?? preview.validRows} value={progress?.processed ?? 0} />
                <span className="text-xs text-muted-foreground" data-numeric>
                  {fill(copy.progressText, { done: formatNumber(progress?.processed ?? 0), total: formatNumber(progress?.total ?? preview.validRows), unit: billing ? copy.lines : copy.rows })}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <Button onClick={runImport} disabled={!ready || pending}>
                  {pending ? copy.importing : fill(copy.importN, { count: preview.validRows, unit: billing ? copy.lines : copy.rows })}
                </Button>
                <span className="text-xs text-muted-foreground">{copy.twice}</span>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border px-4 py-3 text-sm">
        <span className="text-muted-foreground">{copy.wrongFile}</span>
        <Button variant="outline" size="sm" onClick={cancel} disabled={pending || runId !== null}>
          {copy.cancelUpload}
        </Button>
      </div>

      {message ? (
        <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {message}
        </p>
      ) : null}
    </div>
  );
}
