import { OFFERING_EXEMPTION_LABELS, OFFERING_EXEMPTIONS, OFFERING_ITEM_KINDS, OFFERING_KIND_REGISTRY, OFFERING_SOURCE_LABELS, OFFERING_SOURCES, type OfferingItemKind, type OfferingSource, formatAmount } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { Slots } from '../../_lib/slots';
import { ApiState } from '../../_lib/states';
import { addItem, decideItem, readDocument, runChecks, saveOffering } from './actions';

type ClaimStatus = 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED';
interface Item {
  id: string;
  kind: OfferingItemKind;
  group: 'TERM' | 'CLAIM';
  kindLabel: string;
  source: OfferingSource;
  sourceLabel: string;
  label: string | null;
  value: string | null;
  hurdle: string | null;
  status: 'PROPOSED' | 'CONFIRMED' | 'REJECTED';
  origin: 'AI' | 'PERSON';
  citation: { documentId: string; documentName: string | null; pageNumber: number; quote: string; valid: boolean };
  check: { status: ClaimStatus; rationale: string } | null;
}
interface Returns {
  irr: string | null;
  equityMultiple: string;
  averageCashOnCash: string;
  contributed: string;
  distributed: string;
}
interface Scenario {
  scenario: 'DOWNSIDE' | 'BASE' | 'UPSIDE';
  noiGrowthPct: string;
  exitCapPct: string;
  result: { version: string; limitedPartners: Returns; fees: { total: string }; sponsor: { promote: string }; sale: { salePrice: string }; conventions: string[] } | null;
  error: string | null;
}
type Offering = Record<'purchasePrice' | 'loanAmount' | 'interestRatePct' | 'equityRaise' | 'sellingCostsPct' | 'downsideNoiGrowthPct' | 'baseNoiGrowthPct' | 'upsideNoiGrowthPct' | 'downsideExitCapPct' | 'baseExitCapPct' | 'upsideExitCapPct', string> & {
  currency: string;
  holdYears: number;
  noiYear1: string | null;
  exemption: string;
};
interface SyndicationView {
  guardrail: string;
  scenarioLabel: string;
  currency: string;
  canEdit: boolean;
  offering: Offering | null;
  documents: { id: string; fileName: string; category: string | null; source: OfferingSource | null }[];
  items: Item[];
  trackRecord: { evidenceId: string; deal: string; units: string | null; status: string | null; acquiredOn: string | null; exitedOn: string | null; projectedIrrPct: string | null; actualIrrPct: string | null; projectedMultiple: string | null; actualMultiple: string | null }[];
  waterfall: { scenarios: Scenario[]; missing: string[]; unmodelled: string[]; noi: string | null; noiSource: 'ENTERED' | 'T12' | null; unavailable: string | null };
  checks: { pending: { key: string; title: string }[] };
}

const outcomeMessage = (outcome: string | undefined, t: I18n): Record<string, string> => {
  const c = t.m.syndication;
  const read = outcome?.match(/^ok-read-(\d+)-(\d+)$/);
  if (read) return { [read[0]]: t.plural(Number(read[1]), c.readDone, { dropped: read[2] !== '0' ? t.fill(c.dropped, { count: read[2] ?? '0' }) : '' }) };
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  if (checks) return { [checks[0]]: t.plural(Number(checks[1]), c.checksRan) };
  return c.outcomes;
};
const CLAIM_TONE = { VERIFIED: 'reviewed', CONTRADICTED: 'danger', UNVERIFIED: 'draft' } as const;
const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';
const figure = (item: Pick<Item, 'kind' | 'value' | 'hurdle'>, t: I18n) => {
  const c = t.m.syndication.figure;
  if (item.value === null) return '—';
  const unit = OFFERING_KIND_REGISTRY[item.kind].unit === 'MULTIPLE' ? c.multiple : c.percent;
  return OFFERING_KIND_REGISTRY[item.kind].tier ? t.fill(c.tier, { value: item.value, tail: item.hurdle === null ? c.thereafter : t.fill(c.untilHurdle, { hurdle: item.hurdle }) }) : t.fill(unit, { value: item.value });
};

/**
 * Multifamily syndication, the sponsor's side (T-106): the offering, the terms and claims read from
 * the PPM, operating agreement and deck (AI proposes, the sponsor confirms), the track record and
 * the waterfall recomputed from the agreement. Diligence support only; never shown to the seller.
 */
export default async function SyndicationPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.syndication;
  const { dealId } = await params;
  const raw = (await searchParams)['outcome'];
  const outcome = typeof raw === 'string' ? raw : undefined;
  const result = await apiGet<SyndicationView>(`/v1/deals/${dealId}/syndication`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const proposed = view.items.filter((item) => item.status === 'PROPOSED');
  const decided = view.items.filter((item) => item.status !== 'PROPOSED');
  const base = view.waterfall.scenarios.find((scenario) => scenario.scenario === 'BASE');
  const stated = (kind: OfferingItemKind) => view.items.filter((item) => item.kind === kind && item.status === 'CONFIRMED');
  const source = (item: Item) => (
    <span className="text-muted-foreground">
      <Link className="underline" href={`/deals/${dealId}/documents?documentId=${item.citation.documentId}&page=${item.citation.pageNumber}`}>
        {t.fill(c.page, { name: item.citation.documentName ?? item.sourceLabel, page: item.citation.pageNumber })}
      </Link>
      : “{item.citation.quote}” {item.citation.valid ? null : <Badge variant="danger">{c.quoteGone}</Badge>}
    </span>
  );
  const offering = view.offering;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {c.visibility}
      </p>

      <Section title={c.offering.title}>
        {view.canEdit ? (
          <form action={saveOffering.bind(null, dealId)} className="grid gap-2 sm:grid-cols-3">
            <input type="hidden" name="currency" value={offering?.currency ?? view.currency} />
            <Field label={t.fill(c.offering.purchasePrice, { currency: view.currency })} name="purchasePrice" value={offering?.purchasePrice} />
            <Field label={t.fill(c.offering.loan, { currency: view.currency })} name="loanAmount" value={offering?.loanAmount} />
            <Field label={c.offering.interest} name="interestRatePct" value={offering?.interestRatePct} />
            <Field label={t.fill(c.offering.equity, { currency: view.currency })} name="equityRaise" value={offering?.equityRaise} />
            <Field label={c.offering.hold} name="holdYears" value={offering ? String(offering.holdYears) : undefined} />
            <Field label={c.offering.sellingCosts} name="sellingCostsPct" value={offering?.sellingCostsPct} />
            <Field label={t.fill(c.offering.noi, { currency: view.currency })} name="noiYear1" value={offering?.noiYear1 ?? undefined} required={false} />
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {c.offering.exemption}
              <select name="exemption" defaultValue={offering?.exemption ?? 'RULE_506B'} className={inputClass}>
                {OFFERING_EXEMPTIONS.map((exemption) => (
                  <option key={exemption} value={exemption}>
                    {OFFERING_EXEMPTION_LABELS[exemption]}
                  </option>
                ))}
              </select>
            </label>
            <span />
            {(['downside', 'base', 'upside'] as const).map((path) => (
              <fieldset key={path} className="grid grid-cols-2 gap-2 rounded-md border border-border p-2">
                <legend className="px-1 text-xs text-muted-foreground">{t.fill(c.offering.path, { name: c.scenarioNames[path.toUpperCase() as keyof typeof c.scenarioNames] })}</legend>
                <Field label={c.offering.noiGrowth} name={`${path}NoiGrowthPct`} value={offering?.[`${path}NoiGrowthPct`]} />
                <Field label={c.offering.exitCap} name={`${path}ExitCapPct`} value={offering?.[`${path}ExitCapPct`]} />
              </fieldset>
            ))}
            <div className="sm:col-span-3">
              <Button type="submit" size="sm">
                {c.offering.save}
              </Button>
            </div>
          </form>
        ) : offering ? (
          <p>
            {t.fill(c.offering.summary, { price: money(offering.purchasePrice), loan: money(offering.loanAmount), equity: money(offering.equityRaise), years: offering.holdYears })}
          </p>
        ) : (
          <p className="text-muted-foreground">{c.offering.none}</p>
        )}
      </Section>

      <Section title={c.read.title}>
        <p className="text-muted-foreground">{c.read.body}</p>
        {view.documents.length === 0 ? <p className="text-muted-foreground">{c.read.none}</p> : null}
        <ul className="flex flex-col gap-2">
          {view.documents.map((document) => (
            <li key={document.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-64">{document.fileName}</span>
              {view.canEdit ? (
                <form action={readDocument.bind(null, dealId, document.id)} className="flex items-center gap-2">
                  <select name="source" defaultValue={document.source ?? 'PPM'} aria-label={t.fill(c.read.whatIs, { name: document.fileName })} className={inputClass}>
                    {OFFERING_SOURCES.map((value) => (
                      <option key={value} value={value}>
                        {OFFERING_SOURCE_LABELS[value]}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" size="sm" variant="outline">
                    {c.read.button}
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t.fill(c.toConfirm.title, { count: proposed.length })}>
        {proposed.length === 0 ? <p className="text-muted-foreground">{c.toConfirm.none}</p> : null}
        {proposed.map((item) => (
          <div key={item.id} className="flex flex-col gap-1 border-t border-border pt-2">
            <div>
              <Badge variant="draft">{c.toConfirm.aiProposed}</Badge> <strong>{item.kindLabel}</strong>
              {item.label ? `: ${item.label}` : ''} — {figure(item, t)} <span className="text-xs text-muted-foreground">({item.sourceLabel})</span>
            </div>
            {source(item)}
            {view.canEdit ? (
              <form action={decideItem.bind(null, dealId, item.id)} className="flex flex-wrap items-center gap-2">
                <input name="value" defaultValue={item.value ?? ''} aria-label={t.fill(c.toConfirm.figureLabel, { kind: item.kindLabel })} className={`${inputClass} w-24`} />
                {OFFERING_KIND_REGISTRY[item.kind].tier ? <input name="hurdle" defaultValue={item.hurdle ?? ''} placeholder={c.toConfirm.hurdlePlaceholder} aria-label={t.fill(c.toConfirm.hurdleLabel, { kind: item.kindLabel })} className={`${inputClass} w-40`} /> : null}
                <input name="note" placeholder={c.toConfirm.notePlaceholder} aria-label={c.toConfirm.note} className={`${inputClass} w-64`} />
                <Button type="submit" size="sm" name="decision" value="CONFIRM">
                  {c.toConfirm.confirm}
                </Button>
                <Button type="submit" size="sm" variant="outline" name="decision" value="REJECT">
                  {c.toConfirm.reject}
                </Button>
              </form>
            ) : null}
          </div>
        ))}
      </Section>

      <Section title={c.waterfall.title}>
        {view.waterfall.unavailable ? (
          <p className="text-muted-foreground">{view.waterfall.unavailable}</p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {t.fill(c.waterfall.intro, {
                label: view.scenarioLabel,
                version: base?.result?.version ?? c.waterfall.theWaterfall,
                noi: money(view.waterfall.noi),
                basis: view.waterfall.noiSource === 'T12' ? c.waterfall.fromT12 : c.waterfall.asEntered,
                unmodelled: view.waterfall.unmodelled.length > 0 ? t.fill(c.waterfall.unmodelled, { list: view.waterfall.unmodelled.join(', ') }) : '',
              })}
            </p>
            <table className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1">{c.waterfall.investorReturn}</th>
                  <th className="py-1">{c.waterfall.stated}</th>
                  {view.waterfall.scenarios.map((scenario) => (
                    <th key={scenario.scenario} className="py-1 text-right">
                      {t.fill(c.waterfall.scenario, { name: c.scenarioNames[scenario.scenario], growth: scenario.noiGrowthPct, cap: scenario.exitCapPct })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    [c.waterfall.irr, 'PROJECTED_IRR', (r: Returns) => (r.irr === null ? '—' : t.fill(c.figure.percent, { value: r.irr }))],
                    [c.waterfall.multiple, 'EQUITY_MULTIPLE', (r: Returns) => t.fill(c.figure.multiple, { value: r.equityMultiple })],
                    [c.waterfall.cashOnCash, 'CASH_ON_CASH', (r: Returns) => t.fill(c.figure.percent, { value: r.averageCashOnCash })],
                  ] as const
                ).map(([label, kind, show]) => (
                  <tr key={kind} className="border-t border-border align-top">
                    <td className="py-1">{label}</td>
                    <td className="py-1">
                      {stated(kind).length === 0
                        ? '—'
                        : stated(kind).map((item) => (
                            <div key={item.id}>
                              {figure(item, t)} ({item.sourceLabel}) {item.check ? <Badge variant={CLAIM_TONE[item.check.status]}>{c.statuses[item.check.status]}</Badge> : null}
                            </div>
                          ))}
                    </td>
                    {view.waterfall.scenarios.map((scenario) => (
                      <td key={scenario.scenario} className="py-1 text-right tabular-nums">
                        {scenario.result ? show(scenario.result.limitedPartners) : <span className="text-muted-foreground">{scenario.error}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {base?.result ? (
              <details className="text-xs">
                <summary className="cursor-pointer">{c.waterfall.conventions}</summary>
                <ul className="mt-1 list-disc pl-5">
                  {base.result.conventions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
        {view.canEdit ? (
          <form action={runChecks.bind(null, dealId)}>
            <Button type="submit" size="sm">
              {c.waterfall.run}
            </Button>
          </form>
        ) : null}
        {view.checks.pending.length > 0 ? (
          <p className="text-muted-foreground">
            <Slots
              text={c.waterfall.pending}
              slots={{
                titles: view.checks.pending.map((check) => check.title).join('; '),
                link: (
                  <Link className="underline" href={`/deals/${dealId}/findings`}>
                    {c.waterfall.findings}
                  </Link>
                ),
              }}
            />
          </p>
        ) : null}
      </Section>

      <Section title={c.track.title}>
        {view.trackRecord.length === 0 ? (
          <p className="text-muted-foreground">{c.track.none}</p>
        ) : (
          <table className="w-full text-left">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1">{c.track.priorDeal}</th>
                <th className="py-1">{c.track.status}</th>
                <th className="py-1 text-right">{c.track.projectedIrr}</th>
                <th className="py-1 text-right">{c.track.actualIrr}</th>
                <th className="py-1 text-right">{c.track.projectedMultiple}</th>
                <th className="py-1 text-right">{c.track.actualMultiple}</th>
              </tr>
            </thead>
            <tbody>
              {view.trackRecord.map((row) => (
                <tr key={row.evidenceId} className="border-t border-border">
                  <td className="py-1">
                    <Link className="underline" href={`/deals/${dealId}/evidence/${row.evidenceId}`}>
                      {row.deal}
                    </Link>
                  </td>
                  <td className="py-1">{row.status ?? '—'}</td>
                  <td className="py-1 text-right tabular-nums">{row.projectedIrrPct ? t.fill(c.figure.percent, { value: row.projectedIrrPct }) : '—'}</td>
                  <td className="py-1 text-right tabular-nums">{row.actualIrrPct ? t.fill(c.figure.percent, { value: row.actualIrrPct }) : <span className="text-muted-foreground">{c.track.notDocumented}</span>}</td>
                  <td className="py-1 text-right tabular-nums">{row.projectedMultiple ? t.fill(c.figure.multiple, { value: row.projectedMultiple }) : '—'}</td>
                  <td className="py-1 text-right tabular-nums">{row.actualMultiple ? t.fill(c.figure.multiple, { value: row.actualMultiple }) : <span className="text-muted-foreground">{c.track.notDocumented}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={c.terms.title}>
        {decided.length === 0 ? <p className="text-muted-foreground">{c.terms.none}</p> : null}
        {(['TERM', 'CLAIM'] as const).map((group) => {
          const rows = decided.filter((item) => item.group === group);
          if (rows.length === 0) return null;
          return (
            <table key={group} className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1">{group === 'TERM' ? c.terms.term : c.terms.claim}</th>
                  <th className="py-1">{c.terms.figure}</th>
                  <th className="py-1">{c.terms.where}</th>
                  <th className="py-1">{c.terms.status}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id} className="border-t border-border align-top">
                    <td className="py-1">
                      {item.kindLabel}
                      {item.label ? `: ${item.label}` : ''}
                    </td>
                    <td className="py-1">{figure(item, t)}</td>
                    <td className="py-1">{source(item)}</td>
                    <td className="py-1">
                      {item.status === 'REJECTED' ? <Badge variant="neutral">{c.terms.rejected}</Badge> : item.check ? <Badge variant={CLAIM_TONE[item.check.status]}>{c.statuses[item.check.status]}</Badge> : <Badge variant="calculation">{c.terms.confirmed}</Badge>}
                      {item.check && item.status !== 'REJECTED' ? <div className="text-xs text-muted-foreground">{item.check.rationale}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}
      </Section>

      {view.canEdit ? (
        <Section title={c.manual.title}>
          <form action={addItem.bind(null, dealId)} className="grid gap-2 sm:grid-cols-3">
            <select name="kind" aria-label={c.manual.kind} className={inputClass}>
              {OFFERING_ITEM_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {OFFERING_KIND_REGISTRY[kind].label}
                </option>
              ))}
            </select>
            <select name="source" aria-label={c.manual.sourceDocument} className={inputClass}>
              {OFFERING_SOURCES.map((value) => (
                <option key={value} value={value}>
                  {OFFERING_SOURCE_LABELS[value]}
                </option>
              ))}
            </select>
            <input name="label" placeholder={c.manual.namePlaceholder} aria-label={c.manual.name} className={inputClass} />
            <input name="value" placeholder={c.manual.figurePlaceholder} aria-label={c.manual.figure} className={inputClass} />
            <input name="hurdle" placeholder={c.manual.hurdlePlaceholder} aria-label={c.manual.hurdle} className={inputClass} />
            <span />
            <select name="documentId" required aria-label={c.manual.document} className={inputClass}>
              {view.documents.map((document) => (
                <option key={document.id} value={document.id}>
                  {document.fileName}
                </option>
              ))}
            </select>
            <input name="pageNumber" type="number" min={1} required placeholder={c.manual.pageLabel} aria-label={c.manual.pageLabel} className={inputClass} />
            <input name="quote" required placeholder={c.manual.quotePlaceholder} aria-label={c.manual.quote} className={inputClass} />
            <div className="sm:col-span-3">
              <Button type="submit" size="sm" variant="outline">
                {c.manual.record}
              </Button>
            </div>
          </form>
        </Section>
      ) : null}
    </div>
  );
}

function Field({ label, name, value, required = true }: { label: string; name: string; value: string | undefined; required?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <input name={name} defaultValue={value ?? ''} required={required} className={inputClass} />
    </label>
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
