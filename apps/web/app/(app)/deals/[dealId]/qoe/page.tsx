import { QOE_ADJUSTMENT_CATEGORIES, QOE_CATEGORY_REGISTRY, QOE_COMPONENT_REGISTRY, QOE_VERIFICATION_LABELS, QOE_WORKING_CAPITAL_COMPONENTS, type QoeVerificationStatus, formatAmount } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { apiGet } from '../../_lib/api';
import { Slots } from '../../_lib/slots';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { addEntry, addPegTerm, decideAddBack, raisePnlConflicts } from './actions';

interface Cite {
  documentId: string;
  pageNumber: number;
  quote: string;
}
interface AddBack {
  entryKey: string;
  version: number;
  period: string;
  category: string;
  label: string;
  claimed: string;
  sellerRationale: string | null;
  status: QoeVerificationStatus;
  verified: string | null;
  verificationCitation: Cite | null;
  recurrence: 'RECURRING' | 'ONE_OFF';
  inclusion: 'INCLUDE' | 'EXCLUDE' | null;
  decisionReason: string | null;
  findingId: string | null;
  citation: Cite;
  counts: boolean;
  counted: string;
  treatment: string;
}
interface PnlFile {
  uploadId: string;
  fileName: string;
}
interface QoeView {
  disclaimer: string;
  engineVersion: string;
  currency: string;
  canEdit: boolean;
  canDecide: boolean;
  importedPnl: { readerVersion: string; ebitdaBasis: string; periods: number; files: PnlFile[] };
  conflicts: { period: string; imported: string; filed: string; difference: string; findingId: string | null }[];
  schedule: {
    period: string;
    pnl: { revenue: string; costOfRevenue: string; operatingExpenses: string; ebitda: string; rolledUpFrom: string[] | null; sources: { evidenceId: string }[] } | null;
    pnlFiles: PnlFile[];
    reportedEbitda: { amount: string; source: 'IMPORTED_PNL' | 'FILED_STATEMENT' | 'BOTH' } | null;
    conflict: { imported: string; filed: string; difference: string } | null;
    reported: { label: string; amount: string; citation: Cite } | null;
    adjustments: { entryKey: string; category: string; label: string; amount: string; rationale: string | null; findingId: string | null; citation: Cite }[];
    addBacks: AddBack[];
    totals: { adjustments: string; addBacksCounted: string; addBacksClaimed: string; addBacksExcluded: string };
    adjustedEbitda: string | null;
    sellerAdjustedEbitda: string | null;
    flags: string[];
  }[];
  register: AddBack[];
  workingCapital: {
    currency: string;
    periods: { periodEnd: string; currentAssets: string; currentLiabilities: string; netWorkingCapital: string }[];
    average: string | null;
    low: { periodEnd: string; amount: string } | null;
    high: { periodEnd: string; amount: string } | null;
    drivers: { component: string; label: string; range: string; firstToLast: string }[];
    peg: { amount: string; derivation: string } | null;
    pegUnavailable: string | null;
  };
  entries: { entryKey: string; citation: { documentId: string; documentName: string | null; valid: boolean } }[];
}

const STATUS_TONE = { VERIFIED: 'reviewed', PARTIALLY_VERIFIED: 'draft', UNVERIFIED: 'danger' } as const;
/** Thousands separators on a decimal string, without passing money through a float. */
const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';

/**
 * Quality of earnings (T-135): the adjusted-EBITDA schedule, the seller's add-back register and
 * the working-capital analysis with its proposed peg. Platform-prepared analysis for the buyer
 * and their advisors; every figure cites its page and the arithmetic is deterministic.
 */
export default async function QoePage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { dealId } = await params;
  const t = await getI18n();
  const c = t.m.qoe;
  const outcome = (await searchParams)['outcome'];
  const [result, documents] = await Promise.all([
    apiGet<QoeView>(`/v1/deals/${dealId}/qoe`),
    apiGet<{ items: { id: string; fileName: string }[] }>(`/v1/deals/${dealId}/documents?limit=100&sort=uploaded&dir=desc`),
  ]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const docs = documents.kind === 'ok' ? documents.data.items : [];
  const source = (citation: Cite) => {
    const entry = view.entries.find((candidate) => candidate.citation.documentId === citation.documentId);
    return (
      <span className="text-muted-foreground">
        <Link className="underline" href={`/deals/${dealId}/documents?documentId=${citation.documentId}&page=${citation.pageNumber}`}>
          {t.fill(c.sourceLabel, { name: entry?.citation.documentName ?? c.document, page: citation.pageNumber })}
        </Link>
        : “{citation.quote}”{entry && !entry.citation.valid ? <Badge variant="danger">{c.quoteGone}</Badge> : null}
      </span>
    );
  };
  const finding = (id: string | null) => (id ? <Link className="text-xs underline" href={`/deals/${dealId}/findings/${id}`}>{c.findingLink}</Link> : null);
  const imported = (period: QoeView['schedule'][number]) => (
    <span className="text-muted-foreground">
      <Badge variant="evidence">{c.importedPnl}</Badge>{' '}
      {period.pnlFiles.map((file, index) => (
        <span key={file.uploadId}>
          {index ? ', ' : ''}
          <Link className="underline" href={`/deals/${dealId}/sources/upload/${file.uploadId}`}>
            {file.fileName}
          </Link>
        </span>
      ))}
      {t.fill(c.rowsCount, { count: period.pnl?.sources.length ?? 0 })}
      {period.pnl?.rolledUpFrom ? t.fill(c.rolledUp, { from: period.pnl.rolledUpFrom[0] ?? '', to: period.pnl.rolledUpFrom.at(-1) ?? '' }) : ''}
    </span>
  );
  const unraised = view.conflicts.filter((conflict) => !conflict.findingId);

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.bannerStrong}</strong> {t.fill(c.bannerRest, { disclaimer: view.disclaimer, version: view.engineVersion })}
      </p>

      <Section title={c.schedule.title}>
        {view.schedule.length === 0 ? <p className="text-muted-foreground"><Slots text={c.schedule.nothing} slots={{ link: <Link className="underline" href={`/deals/${dealId}/sources/upload`}>{c.schedule.sources}</Link> }} /></p> : null}
        {view.importedPnl.periods > 0 ? <p className="text-muted-foreground">{t.fill(c.schedule.basis, { version: view.importedPnl.readerVersion, basis: view.importedPnl.ebitdaBasis })}</p> : null}
        {view.conflicts.length > 0 ? (
          <div role="alert" className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
            <p>
              <Slots text={t.fill(c.schedule.conflict, { periods: view.conflicts.map((conflict) => conflict.period).join(', ') })} slots={{ strong: <strong>{c.schedule.conflictStrong}</strong> }} />
            </p>
            {unraised.length > 0 && view.canEdit ? (
              <form action={raisePnlConflicts.bind(null, dealId)}>
                <Button type="submit" size="sm" variant="outline">
                  {unraised.length === 1 ? c.schedule.raiseOne : c.schedule.raiseMany}
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}
        {view.schedule.map((period) => (
          <div key={period.period} className="flex flex-col gap-2">
            <h3 className="font-medium">{period.period}</h3>
            <table className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1">{c.schedule.line}</th>
                  <th className="py-1 text-right">{c.schedule.amount}</th>
                  <th className="py-1 pl-4">{c.schedule.source}</th>
                </tr>
              </thead>
              <tbody>
                {period.pnl ? (
                  <>
                    <Row cells={[c.schedule.revenue, money(period.pnl.revenue), imported(period)]} />
                    <Row cells={[c.schedule.costOfRevenue, money(period.pnl.costOfRevenue), imported(period)]} />
                    <Row cells={[c.schedule.operatingExpenses, money(period.pnl.operatingExpenses), imported(period)]} />
                    <Row cells={[<>{c.schedule.ebitdaImported} <Badge variant="calculation">{c.schedule.calculated}</Badge></>, money(period.pnl.ebitda), imported(period)]} />
                  </>
                ) : null}
                {period.reported ? (
                  <Row
                    cells={[
                      <>
                        {c.schedule.reportedFiled} {period.conflict ? <Badge variant="danger">{t.fill(c.schedule.disagrees, { amount: money(period.conflict.difference) })}</Badge> : null}{' '}
                        {period.conflict ? finding(view.conflicts.find((conflict) => conflict.period === period.period)?.findingId ?? null) : null}
                      </>,
                      money(period.reported.amount),
                      source(period.reported.citation),
                    ]}
                  />
                ) : null}
                {period.adjustments.map((line) => (
                  <Row key={line.entryKey} cells={[<>{t.fill(c.schedule.adjustment, { category: QOE_CATEGORY_REGISTRY[line.category as keyof typeof QOE_CATEGORY_REGISTRY]?.label ?? line.category, label: line.label })} {finding(line.findingId)}</>, money(line.amount), source(line.citation)]} />
                ))}
                {period.addBacks.map((line) => (
                  <Row key={line.entryKey} cells={[<>{t.fill(c.schedule.addBack, { label: line.label })} <Badge variant={STATUS_TONE[line.status]}>{QOE_VERIFICATION_LABELS[line.status]}</Badge> <span className="text-xs text-muted-foreground">{line.treatment}</span></>, money(line.counted), source(line.citation)]} />
                ))}
                <Row cells={[<strong key="a">{c.schedule.adjusted}</strong>, <strong key="b">{money(period.adjustedEbitda)}</strong>, period.reportedEbitda ? t.fill(c.schedule.adjustedBasis, { from: c.reportedFrom[period.reportedEbitda.source] }) : c.schedule.adjustedBasisNone]} />
                <Row cells={[c.schedule.sellerAdjusted, money(period.sellerAdjustedEbitda), c.schedule.sellerNote]} />
              </tbody>
            </table>
            {period.flags.map((flag) => (
              <p key={flag} role="note" className="text-amber-900">
                {flag}
              </p>
            ))}
          </div>
        ))}
      </Section>

      <Section title={c.register.title}>
        <p className="text-muted-foreground">{c.register.intro}</p>
        {view.register.length === 0 ? <p className="text-muted-foreground">{c.register.none}</p> : null}
        {view.register.map((line) => (
          <div key={line.entryKey} className="flex flex-col gap-1 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{line.label}</span>
              <Badge variant={STATUS_TONE[line.status]}>{QOE_VERIFICATION_LABELS[line.status]}</Badge>
              <span className="text-muted-foreground">
                {t.fill(c.register.meta, { period: line.period, recurrence: line.recurrence === 'ONE_OFF' ? c.register.oneOff : c.register.recurring, claimed: money(line.claimed) })}
                {line.verified ? t.fill(c.register.verified, { amount: money(line.verified) }) : ''}
                {t.fill(c.register.counted, { amount: line.counts ? money(line.counted) : c.register.countedNone, treatment: line.treatment })}
              </span>
              {finding(line.findingId)}
            </div>
            {line.sellerRationale ? <p>{t.fill(c.register.rationale, { text: line.sellerRationale })}</p> : null}
            <p><Slots text={c.register.claim} slots={{ source: source(line.citation) }} /></p>
            {line.verificationCitation ? <p><Slots text={c.register.verifiedAgainst} slots={{ source: source(line.verificationCitation) }} /></p> : null}
            {line.decisionReason ? <p>{t.fill(line.inclusion === 'INCLUDE' ? c.register.included : c.register.excluded, { reason: line.decisionReason })}</p> : null}
            {view.canDecide ? (
              <form action={decideAddBack.bind(null, dealId, line.entryKey, line.version)} className="mt-1 flex flex-wrap items-center gap-2">
                <select name="decision" aria-label={t.fill(c.register.decisionOn, { label: line.label })} className={inputClass} defaultValue={line.counts ? 'EXCLUDE' : 'INCLUDE'}>
                  <option value="INCLUDE">{c.register.include}</option>
                  <option value="EXCLUDE">{c.register.exclude}</option>
                </select>
                <input name="reason" required minLength={3} placeholder={c.register.why} aria-label={t.fill(c.register.reasonFor, { label: line.label })} className={`${inputClass} min-w-64 flex-1`} />
                <Button type="submit" size="sm" variant="outline">
                  {c.register.record}
                </Button>
              </form>
            ) : null}
          </div>
        ))}
      </Section>

      <Section title={c.workingCapital.title}>
        {view.workingCapital.periods.length === 0 ? (
          <p className="text-muted-foreground">{c.workingCapital.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1">{c.workingCapital.date}</th>
                  <th className="py-1 text-right">{c.workingCapital.assets}</th>
                  <th className="py-1 text-right">{c.workingCapital.liabilities}</th>
                  <th className="py-1 text-right">{c.workingCapital.net}</th>
                </tr>
              </thead>
              <tbody>
                {view.workingCapital.periods.map((period) => (
                  <Row key={period.periodEnd} cells={[period.periodEnd, money(period.currentAssets), money(period.currentLiabilities), money(period.netWorkingCapital)]} />
                ))}
              </tbody>
            </table>
            <dl className="grid gap-1 sm:grid-cols-[12rem_1fr]">
              <dt className="text-muted-foreground">{c.workingCapital.average}</dt>
              <dd>{money(view.workingCapital.average)}</dd>
              <dt className="text-muted-foreground">{c.workingCapital.seasonal}</dt>
              <dd>{view.workingCapital.low && view.workingCapital.high ? t.fill(c.workingCapital.range, { low: money(view.workingCapital.low.amount), lowDate: view.workingCapital.low.periodEnd, high: money(view.workingCapital.high.amount), highDate: view.workingCapital.high.periodEnd }) : '—'}</dd>
              <dt className="text-muted-foreground">{c.workingCapital.moves}</dt>
              <dd>{view.workingCapital.drivers.slice(0, 3).map((driver) => t.fill(c.workingCapital.swings, { label: driver.label, range: money(driver.range) })).join('; ') || '—'}</dd>
              <dt className="text-muted-foreground">{c.workingCapital.peg}</dt>
              <dd>{view.workingCapital.peg ? <strong>{money(view.workingCapital.peg.amount)}</strong> : view.workingCapital.pegUnavailable}</dd>
            </dl>
            {view.workingCapital.peg ? <p className="text-muted-foreground">{view.workingCapital.peg.derivation}</p> : null}
            {view.workingCapital.peg && view.canEdit ? (
              <form action={addPegTerm.bind(null, dealId)}>
                <Button type="submit" size="sm">
                  {c.workingCapital.addPeg}
                </Button>
                <span className="ml-2 text-xs text-muted-foreground">{c.workingCapital.pegNote}</span>
              </form>
            ) : null}
          </>
        )}
      </Section>

      {view.canEdit ? (
        <Section title={c.record.title}>
          <p className="text-muted-foreground">{t.fill(c.record.intro, { currency: view.currency })}</p>
          {(
            [
              ['REPORTED_EBITDA', c.record.kinds.REPORTED_EBITDA, null],
              ['ADJUSTMENT', c.record.kinds.ADJUSTMENT, QOE_ADJUSTMENT_CATEGORIES.map((category) => [category, QOE_CATEGORY_REGISTRY[category].label] as const)],
              ['ADD_BACK', c.record.kinds.ADD_BACK, QOE_ADJUSTMENT_CATEGORIES.map((category) => [category, QOE_CATEGORY_REGISTRY[category].label] as const)],
              ['WORKING_CAPITAL', c.record.kinds.WORKING_CAPITAL, QOE_WORKING_CAPITAL_COMPONENTS.map((component) => [component, QOE_COMPONENT_REGISTRY[component].label] as const)],
            ] as const
          ).map(([kind, label, categories]) => (
            <details key={kind} className="rounded-md border border-border p-3">
              <summary className="cursor-pointer font-medium">{label}</summary>
              <form action={addEntry.bind(null, dealId, kind)} className="mt-2 grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="currency" value={view.currency} />
                {kind === 'WORKING_CAPITAL' ? <input name="periodEnd" required placeholder={c.record.periodEndPlaceholder} aria-label={c.record.periodEndLabel} className={inputClass} /> : <input name="period" required placeholder={c.record.periodPlaceholder} aria-label={c.record.periodLabel} className={inputClass} />}
                {categories ? (
                  <select name="category" aria-label={t.fill(c.record.categoryLabel, { label })} className={inputClass}>
                    {categories.map(([value, name]) => (
                      <option key={value} value={value}>
                        {name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <input name="label" required placeholder={c.record.labelPlaceholder} aria-label={t.fill(c.record.labelLabel, { label })} className={inputClass} />
                <input name="amount" required placeholder={kind === 'ADD_BACK' ? c.record.amountClaims : c.record.amount} aria-label={t.fill(c.record.amountLabel, { label })} className={inputClass} />
                {kind === 'ADJUSTMENT' || kind === 'ADD_BACK' ? <input name="rationale" required placeholder={kind === 'ADD_BACK' ? c.record.rationaleClaims : c.record.rationaleNorm} aria-label={t.fill(c.record.rationaleLabel, { label })} className={`${inputClass} sm:col-span-2`} /> : null}
                {kind === 'ADD_BACK' ? (
                  <>
                    <select name="recurrence" aria-label={c.record.recurrenceLabel} className={inputClass}>
                      <option value="ONE_OFF">{c.record.oneOff}</option>
                      <option value="RECURRING">{c.record.recurring}</option>
                    </select>
                    <select name="verificationStatus" aria-label={c.record.verificationLabel} className={inputClass} defaultValue="UNVERIFIED">
                      <option value="UNVERIFIED">{c.record.unverified}</option>
                      <option value="PARTIALLY_VERIFIED">{c.record.partially}</option>
                      <option value="VERIFIED">{c.record.verified}</option>
                    </select>
                    <input name="verifiedAmount" placeholder={c.record.verifiedAmount} aria-label={c.record.verifiedAmountLabel} className={inputClass} />
                    <Citation docs={docs} prefix="v-" label={c.record.verificationEvidence} required={false} t={t} />
                  </>
                ) : null}
                <Citation docs={docs} prefix="" label={kind === 'ADD_BACK' ? c.record.whereClaims : c.record.whereStated} required t={t} />
                <div>
                  <Button type="submit" size="sm" variant="outline">
                    {t.fill(c.record.button, { label: t.inText(label) })}
                  </Button>
                </div>
              </form>
            </details>
          ))}
        </Section>
      ) : null}
    </div>
  );
}

function Citation({ docs, prefix, label, required, t }: { docs: { id: string; fileName: string }[]; prefix: string; label: string; required: boolean; t: I18n }) {
  const c = t.m.qoe.citation;
  return (
    <fieldset className="grid gap-2 sm:col-span-2 sm:grid-cols-[1fr_6rem_2fr]">
      <legend className="mb-1 text-xs text-muted-foreground">{label}</legend>
      <select name={`${prefix}documentId`} required={required} aria-label={t.fill(c.documentLabel, { label })} className={inputClass}>
        {required ? null : <option value="">—</option>}
        {docs.map((document) => (
          <option key={document.id} value={document.id}>
            {document.fileName}
          </option>
        ))}
      </select>
      <input name={`${prefix}pageNumber`} defaultValue="1" aria-label={t.fill(c.pageLabel, { label })} className={inputClass} />
      <input name={`${prefix}quote`} required={required} placeholder={c.passagePlaceholder} aria-label={t.fill(c.passageLabel, { label })} className={inputClass} />
    </fieldset>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  );
}

function Row({ cells }: { cells: readonly ReactNode[] }) {
  return (
    <tr className="border-t border-border align-top">
      {cells.map((cell, index) => (
        <td key={index} className={`py-1 ${index === 1 ? 'text-right tabular-nums' : index > 1 ? 'pl-4' : ''}`}>
          {cell}
        </td>
      ))}
    </tr>
  );
}
