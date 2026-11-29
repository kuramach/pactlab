import type { BenchmarkView } from '@pactlab/contracts';
import type { Finding } from '@pactlab/domain';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Glossed, IconTile, Term } from '@pactlab/ui';
import { BadgeCheck, Calculator, Compass, Landmark, ShieldAlert, Wallet } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EN, type I18n } from '../../../../lib/i18n';
import { fractionToPercent } from '../../valuation/_lib/form';
import { BASIS_LABELS, ENTERED_BRIDGE_KINDS, describeGap, type ScenarioView } from '../../valuation/_lib/view';
import { WaterfallChart } from '../../_lib/charts';
import { ConfirmedValue } from './confirmed-value';
import { Slots } from './slots';
import { MultipleContextLine } from './multiple-context';
import type { DealViewer } from './viewer';

const EQUITY_STEPS = new Set(['CASH', 'CASH_ITEM', 'DEBT', 'DEBT_ITEM', 'DEBT_LIKE_ITEMS', 'DEBT_LIKE_ITEM', 'WORKING_CAPITAL']);

const pct = (fraction: string) => `${fractionToPercent(fraction)}%`;

function Step({ label, icon, title, children }: { label: string; icon: ReactNode; title: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <div className="flex flex-col items-center">
        <IconTile accent="indigo">{icon}</IconTile>
        <span aria-hidden className="mt-1 w-px flex-1 bg-indigo/20" />
      </div>
      <div className="flex flex-col gap-1 pb-5">
        <span className="text-xs font-bold uppercase tracking-widest text-indigo-ink">{label}</span>
        <span className="font-bold">{title}</span>
        <div className="text-sm leading-relaxed text-slate-text">{children}</div>
      </div>
    </li>
  );
}

/**
 * How Sextant reached its value, and why it differs from the asking price:
 * the method and its inputs, the bridge to equity where the price is quoted
 * on equity, each accepted risk with its range and basis, and who ran and
 * approved it. Every figure comes from the stored run; nothing is recomputed
 * here.
 */
export function SextantExplanation({
  dealId,
  view,
  viewer,
  findings,
  benchmark = null,
  t = EN,
}: {
  dealId: string;
  view: ScenarioView;
  viewer: DealViewer;
  findings: readonly Pick<Finding, 'id' | 'title'>[];
  /** Comparables context for the multiple, when the viewer may see it. */
  benchmark?: BenchmarkView | null;
  t?: I18n;
}) {
  const c = t.m.dealsHub.sextant;
  const run = view.latestRun;
  const comparison = view.askingComparison;
  if (!run || !comparison?.comparable) return null;
  const { result } = run;
  const currency = comparison.asking.currency;
  const money = (amount: string, code: string = currency) => t.money({ amount, currency: code });
  const formatMoney = (value: Parameters<typeof t.money>[0]) => t.money(value);
  const stepLabel = (n: number) => t.fill(c.step, { n });
  const bold = (node: ReactNode) => <b>{node}</b>;
  const titles = new Map(findings.map((finding) => [finding.id, finding.title]));
  const adjustments = run.inputs?.adjustments ?? [];
  const priced = comparison.riskAdjustments;
  const approval = view.decisions.find((decision) => decision.decision === 'APPROVED');
  const equityBasis = comparison.basis === 'EQUITY_VALUE';
  let step = 0;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start gap-3">
        <IconTile accent="navy">
          <Compass />
        </IconTile>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>
            {t.fill(c.description, { scenario: view.scenario.name, value: money(comparison.afterRisks.value.amount), basis: BASIS_LABELS[comparison.basis], gap: describeGap(comparison.afterRisks), asking: money(comparison.asking.amount) })}
          </CardDescription>
        </div>
        <Link href={`/deals/${dealId}/valuation`} className="text-sm font-bold text-indigo-ink hover:underline">
          {c.openValuation}
        </Link>
      </CardHeader>
      <CardContent className="grid gap-8 lg:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold">{c.waterfallTitle}</span>
          <WaterfallChart
            label={c.waterfallLabel}
            currency={currency}
            height={300}
            steps={[
              { name: c.askingPrice, amount: comparison.asking.amount, kind: 'total' },
              { name: equityBasis ? c.valuationBridge : c.valuation, amount: comparison.beforeRisks.gap.amount, kind: 'step' },
              ...priced.map((line) => ({ name: titles.get(line.findingId) ?? line.label, amount: line.amount.amount, kind: 'step' as const })),
              { name: c.sextant, amount: comparison.afterRisks.value.amount, kind: 'total' },
            ]}
          />
          <dl className="grid grid-cols-2 gap-3 text-sm" data-numeric>
            <div className="rounded-xl bg-mist p-3">
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{c.valuationVsAsk}</dt>
              <dd className="font-mono font-bold">{money(comparison.beforeRisks.gap.amount, currency)}</dd>
              <dd className="text-xs text-muted-foreground">{t.fill(c.beforeRisk, { gap: describeGap(comparison.beforeRisks) })}</dd>
            </div>
            <div className="rounded-xl bg-mist p-3">
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{c.totalGap}</dt>
              <dd className="font-mono font-bold">{money(comparison.afterRisks.gap.amount, currency)}</dd>
              <dd className="text-xs text-muted-foreground">
                {t.fill(c.afterRisks, { gap: describeGap(comparison.afterRisks), what: priced.length === 0 ? c.noReductions : t.plural(priced.length, c.reductions) })}
              </dd>
            </div>
          </dl>
        </div>

        <ol className="flex flex-col">
          <Step label={stepLabel(++step)} icon={<Calculator />} title={<Slots text={c.valueBusiness} slots={{ method: result.method.method === 'DCF' ? <Term term="DCF" /> : result.method.method === 'NOI_CAP_RATE' ? c.noiCap : result.method.method === 'PAYER_MIX_EBITDA' ? c.payerMix : result.method.method === 'ROUND_PRE_MONEY' ? c.roundAtAsk : <Slots text={c.arrMultiple} slots={{ arr: <Term term="ARR" /> }} /> }} />}>
            {run.inputs?.assumptions.method === 'ARR_MULTIPLE' ? (
              <p>
                <Slots
                  text={c.arrText}
                  slots={{
                    arr: (
                      <Link href={`/deals/${dealId}/finances`} className="font-semibold text-indigo-ink hover:underline">
                        <Term term="ARR" /> {money(run.inputs.assumptions.arr)}
                      </Link>
                    ),
                    multiple: bold(`${run.inputs.assumptions.multiple}×`),
                    ev: bold(formatMoney(result.enterpriseValue)),
                    perTurn: money(run.inputs.assumptions.arr),
                  }}
                />
              </p>
            ) : null}
            {benchmark && run.inputs?.assumptions.method === 'ARR_MULTIPLE' && benchmark.scenario?.id === view.scenario.id ? (
              <MultipleContextLine benchmark={benchmark} t={t} />
            ) : null}
            {run.inputs?.assumptions.method === 'NOI_CAP_RATE' ? (
              <p>
                <Slots
                  text={c.noiText}
                  slots={{
                    noi: (
                      <Link href={`/deals/${dealId}/finances`} className="font-semibold text-indigo-ink hover:underline">
                        {money(run.inputs.assumptions.noi)}
                      </Link>
                    ),
                    rate: bold(pct(run.inputs.assumptions.capRate)),
                    ev: bold(formatMoney(result.enterpriseValue)),
                  }}
                />
              </p>
            ) : null}
            {run.inputs?.assumptions.method === 'PAYER_MIX_EBITDA' && result.method.method === 'PAYER_MIX_EBITDA' ? (
              <p>
                <Slots
                  text={c.payerText}
                  slots={{
                    reported: bold(formatMoney(result.method.reportedEbitda)),
                    payers:
                      result.method.payers.length > 0
                        ? t.fill(c.payersAdjusted, {
                            list: result.method.payers.map((payer) => t.fill(c.payerItem, { payer: payer.payer, share: pct(payer.share), change: pct(payer.rateChange), effect: formatMoney(payer.ebitdaEffect) })).join('; '),
                          })
                        : '',
                    adjusted: bold(formatMoney(result.method.adjustedEbitda)),
                    multiple: bold(`${result.method.multiple}×`),
                    ev: bold(formatMoney(result.enterpriseValue)),
                  }}
                />
              </p>
            ) : null}
            {run.inputs?.assumptions.method === 'ROUND_PRE_MONEY' ? (
              <p>
                <Slots text={c.roundText} slots={{ preMoney: bold(money(run.inputs.assumptions.preMoney)) }} />
              </p>
            ) : null}
            {run.inputs?.assumptions.method === 'ARR_MULTIPLE' || run.inputs?.assumptions.method === 'NOI_CAP_RATE' || run.inputs?.assumptions.method === 'PAYER_MIX_EBITDA' || run.inputs?.assumptions.method === 'ROUND_PRE_MONEY' ? null : run.inputs?.assumptions.method === 'DCF' ? (
              <p>
                <Slots
                  text={c.dcfText}
                  slots={{
                    base: bold(money(run.inputs.assumptions.baseRevenue)),
                    years: run.inputs.assumptions.years.length,
                    growth: run.inputs.assumptions.years.map((year) => pct(year.growth)).join(', '),
                    margins: run.inputs.assumptions.years.map((year) => pct(year.fcfMargin)).join(', '),
                    rate: bold(pct(run.inputs.assumptions.discountRate)),
                    terminal:
                      run.inputs.assumptions.terminal.kind === 'GORDON'
                        ? t.fill(c.terminalGrowth, { growth: pct(run.inputs.assumptions.terminal.growth) })
                        : t.fill(c.terminalMultiple, { multiple: run.inputs.assumptions.terminal.revenueMultiple }),
                    ev: bold(formatMoney(result.enterpriseValue)),
                    tail: result.method.method === 'DCF' ? t.fill(c.dcfTail, { value: formatMoney(result.method.presentValueOfTerminal) }) : '.',
                  }}
                />
              </p>
            ) : (
              <p>{t.fill(c.evOnly, { ev: formatMoney(result.enterpriseValue) })}</p>
            )}
          </Step>

          {equityBasis ? (
            <Step label={stepLabel(++step)} icon={<Landmark />} title={c.bridgeTitle}>
              <p>{c.bridgeIntro}</p>
              <ul className="mt-1 flex flex-col gap-0.5">
                {result.bridge.lines
                  // Typed amounts of zero add nothing; cited items and the working capital always show.
                  .filter((line) => EQUITY_STEPS.has(line.kind) && !(ENTERED_BRIDGE_KINDS.has(line.kind) && /^-?0(\.0+)?$/.test(line.amount.amount)))
                  .map((line, index) => (
                    <li key={`${line.kind}-${index}`} className="flex justify-between gap-4">
                      <span>
                        {line.label}
                        {line.balanceSheetItemId ? (
                          <Badge variant="evidence" className="ml-2">
                            {c.cited}
                          </Badge>
                        ) : ENTERED_BRIDGE_KINDS.has(line.kind) ? (
                          <Badge variant="draft" className="ml-2">
                            {c.noEvidence}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="font-mono">{formatMoney(line.amount)}</span>
                    </li>
                  ))}
              </ul>
              <p className="mt-1">
                <Slots text={c.equityBefore} slots={{ value: bold(comparison.beforeRisks.value.amount && money(comparison.beforeRisks.value.amount)) }} />
              </p>
            </Step>
          ) : null}

          <Step label={stepLabel(++step)} icon={<ShieldAlert />} title={c.risksTitle}>
            {adjustments.filter((adjustment) => adjustment.type !== 'ESCROW').length === 0 ? (
              <p>{c.noRisks}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {adjustments
                  .filter((adjustment) => adjustment.type !== 'ESCROW')
                  .map((adjustment) => {
                    const line = priced.find((entry) => entry.findingId === adjustment.findingId);
                    return (
                      <li key={adjustment.findingId} className="rounded-xl border border-navy/10 p-3">
                        <Link href={`/deals/${dealId}/findings/${adjustment.findingId}`} className="font-semibold text-indigo-ink hover:underline">
                          {titles.get(adjustment.findingId) ?? c.acceptedFinding}
                        </Link>
                        <div>
                          <Slots
                            text={c.riskLine}
                            slots={{
                              type: (c.riskLabels as Record<string, string>)[adjustment.type] ?? adjustment.type,
                              low: money(adjustment.low, adjustment.currency),
                              high: money(adjustment.high, adjustment.currency),
                              point: c.points[adjustment.point],
                              result: line ? (
                                <>
                                  {' '}= <b className="font-mono">{formatMoney(line.amount)}</b>
                                </>
                              ) : null,
                            }}
                          />
                        </div>
                        <div className="text-xs">
                          <Glossed text={t.fill(c.basis, { basis: adjustment.basis })} />
                        </div>
                      </li>
                    );
                  })}
              </ul>
            )}
            {comparison.holdbacks.length > 0 ? (
              <p className="mt-2 flex items-start gap-2">
                <Wallet aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
                <span>
                  {t.fill(comparison.holdbacks.length === 1 ? c.heldBackOne : c.heldBackMany, {
                    list: comparison.holdbacks.map((line) => `${titles.get(line.findingId) ?? line.label}: ${money(line.amount.amount.replace(/^-/, ''))}`).join('; '),
                  })}
                </span>
              </p>
            ) : null}
          </Step>

          {view.confirmedValue && view.confirmedValue.items.length > 0 ? (
            <li className="mb-5 ml-14">
              <ConfirmedValue dealId={dealId} ledger={view.confirmedValue} t={t} />
            </li>
          ) : null}

          <Step label={stepLabel(step + 1)} icon={<BadgeCheck />} title={c.checkedTitle}>
            <p>
              <Slots
                text={c.ranBy}
                slots={{
                  name: viewer.name(run.ranBy),
                  date: run.ranAt.slice(0, 10),
                  version: run.assumptionVersion,
                  engine: <span className="font-mono">{result.engineVersion}</span>,
                }}
              />{' '}
              {approval
                ? t.fill(c.approvedBy, { name: approval.decidedBy ? viewer.name(approval.decidedBy) : c.aReviewer, date: approval.decidedAt.slice(0, 10), rationale: approval.rationale })
                : c.notApproved}
            </p>
            {view.stale ? (
              <Badge variant="danger" className="mt-2">
                {c.stale}
              </Badge>
            ) : null}
          </Step>
        </ol>
      </CardContent>
    </Card>
  );
}
