import { Badge, Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, EmptyState, IconTile, Term, DateField, DataTable, TBody, Tr, Td, THead, Th } from '@pactlab/ui';
import { Handshake, Landmark, Wallet } from 'lucide-react';
import { WaterfallChart } from '../../../_lib/charts';
import Link from 'next/link';
import { Slots } from '../../_lib/slots';
import { RunLenses } from '../../_lib/active-lenses';
import { getI18n } from '../../../../../lib/i18n/server';
import { EN, type I18n } from '../../../../../lib/i18n';
import { apiGet, dealsApi } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { BENCHMARK_OUTCOMES, MultipleContext, MultipleContextLine } from '../../_lib/multiple-context';
import { ANCHOR_OUTCOMES, NegotiationAnchors } from '../../_lib/negotiation-anchors';
import type { AnchorsView, BalanceSheetItemView, BalanceSheetView, BenchmarkView } from '@pactlab/contracts';
import { BALANCE_SHEET_OUTCOMES, BalanceSheetCard } from './balance-sheet-card';
import { PnlBasisCard, type PnlBasisView } from './pnl-basis-card';
import { citationHref } from '../../../documents/_lib/view';
import { ApiState } from '../../_lib/states';
import { ConfirmedValue } from '../../_lib/confirmed-value';
import { can, dealViewer, type DealViewer } from '../../_lib/viewer';
import { decideSubmission, recordAskingPrice, runScenario, submitScenario } from './actions';
import { PricingPanel } from './pricing-panel';
import { setScenarioCase } from './pricing-actions';
import { CASE_LABELS } from '../../../valuation/_lib/pricing';
import { formatDecimal, formatMoney, formatRatio } from '../../../metrics/_lib/format';
import {
  BASIS_LABELS,
  describeGap,
  SOURCE_LABELS,
  type AskingComparisonView,
  describeStaleReason,
  freshness,
  isRateVariable,
  isSubtotal,
  parseDealParam,
  SENSITIVITY_LABELS,
  statusVariant,
  type ScenarioView,
  type ValuationResultView,
  ENTERED_BRIDGE_KINDS,
} from '../../../valuation/_lib/view';
import { SourceWithdrawnNotice } from '../../_lib/source-withdrawn';

function axisValue(variable: string, value: string): string {
  return isRateVariable(variable) ? formatRatio(value) : formatDecimal(value);
}

function Bridge({ dealId, result, items, t }: { dealId: string; result: ValuationResultView; items: ReadonlyMap<string, BalanceSheetItemView>; t: I18n }) {
  const c = t.m.valuation.page;
  const hasItems = result.bridge.lines.some((line) => line.balanceSheetItemId);
  return (
    <DataTable label={c.scenario.bridge}>
      <TBody>
        {result.bridge.lines
          // With cited items, typed amounts of zero are noise.
          .filter((line) => !(hasItems && ENTERED_BRIDGE_KINDS.has(line.kind) && /^-?0(\.0+)?$/.test(line.amount.amount)))
          .map((line, index) => {
            const item = line.balanceSheetItemId ? items.get(line.balanceSheetItemId) : undefined;
            return (
          <Tr key={`${line.kind}-${index}`} className={isSubtotal(line) ? 'font-medium' : ''}>
            <Td>
              {line.balanceSheetItemId ? <span className="pl-3 text-muted-foreground">↳ </span> : null}
              {line.label}
              {line.balanceSheetItemId ? (
                item ? (
                  <Link href={citationHref(dealId, item.citation)} title={`“${item.citation.quote}”`} className="ml-2">
                    <Badge variant={item.citationValid ? 'evidence' : 'danger'}>
                      {t.fill(c.page, { name: item.citation.documentName ?? c.document, page: item.citation.pageNumber })}
                    </Badge>
                  </Link>
                ) : (
                  <Badge variant="danger" className="ml-2">
                    {c.itemWithdrawn}
                  </Badge>
                )
              ) : ENTERED_BRIDGE_KINDS.has(line.kind) && !/^-?0(\.0+)?$/.test(line.amount.amount) ? (
                <Badge variant="draft" className="ml-2" title={c.noEvidenceTitle}>
                  {c.noEvidence}
                </Badge>
              ) : null}
              {line.findingId ? (
                <>
                  {' '}
                  {/* Back to the finding this line came from (T-213g, item 26). */}
                  <Link href={`/deals/${dealId}/findings/${line.findingId}`} className="text-muted-foreground hover:underline">
                    <Badge variant="reviewed">{c.acceptedFinding}</Badge>
                  </Link>
                </>
              ) : null}
            </Td>
            <Td numeric className="font-mono">{formatMoney(line.amount)}</Td>
          </Tr>
            );
          })}
      </TBody>
    </DataTable>
  );
}

function Sensitivity({ grid, t }: { grid: NonNullable<ValuationResultView['sensitivity']>; t: I18n }) {
  return (
    <DataTable label={t.fill(t.m.valuation.page.sensitivityCaption, { rows: SENSITIVITY_LABELS[grid.rowVariable] ?? grid.rowVariable, columns: SENSITIVITY_LABELS[grid.columnVariable] ?? grid.columnVariable })}>
      <caption className="pb-2 text-left text-muted-foreground">
        {t.fill(t.m.valuation.page.sensitivityCaption, { rows: SENSITIVITY_LABELS[grid.rowVariable] ?? grid.rowVariable, columns: SENSITIVITY_LABELS[grid.columnVariable] ?? grid.columnVariable })}
      </caption>
      <THead>
        <Tr>
          <Th />
          {grid.columns.map((column) => (
            <Th numeric key={column}>
              {axisValue(grid.columnVariable, column)}
            </Th>
          ))}
        </Tr>
      </THead>
      <TBody>
        {grid.rows.map((row, rowIndex) => (
          <Tr key={row}>
            <Th>{axisValue(grid.rowVariable, row)}</Th>
            {grid.columns.map((column, columnIndex) => {
              const cell = grid.cells[rowIndex]?.[columnIndex] ?? null;
              return (
                <Td numeric key={column} className="font-mono">
                  {cell ? formatDecimal(cell.amount) : t.m.valuation.page.notAvailable}
                </Td>
              );
            })}
          </Tr>
        ))}
      </TBody>
    </DataTable>
  );
}

const OUTCOMES: Record<string, string> = EN.m.valuation.page.outcomes;

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/** What can be done with a scenario now, by whom. The API re-checks each action. */
function ScenarioActions({ dealId, view, viewer, t }: { dealId: string; view: ScenarioView; viewer: DealViewer; t: I18n }) {
  const c = t.m.valuation.page;
  const { scenario } = view;
  const writer = can.draft(viewer.role);
  const pending = view.submissions.find((submission) => !view.decisions.some((decision) => decision.submissionId === submission.id));
  if (scenario.status === 'DRAFT' && writer) {
    const needsRun = !view.latestRun || view.stale === true;
    return (
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <form action={runScenario.bind(null, dealId, scenario.id, scenario.version)}>
          <Button type="submit" size="sm" variant={needsRun ? 'default' : 'outline'}>
            {view.latestRun ? c.rerun : c.run}
          </Button>
        </form>
        <Link href={`/deals/${dealId}/valuation/${scenario.id}/edit`} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
          {c.editAssumptions}
        </Link>
        <form action={submitScenario.bind(null, dealId, scenario.id, scenario.version)}>
          <Button type="submit" size="sm" variant={needsRun ? 'ghost' : 'default'} disabled={needsRun} title={needsRun ? c.runFirst : undefined}>
            {c.submit}
          </Button>
        </form>
      </div>
    );
  }
  if (scenario.status === 'SUBMITTED' && pending) {
    if (!can.review(viewer.role) || pending.submittedBy === viewer.userId) {
      return (
        <p className="border-t border-border pt-4 text-muted-foreground">
          {t.fill(c.waiting, { name: viewer.name(pending.submittedBy) })}
        </p>
      );
    }
    return (
      <form action={decideSubmission.bind(null, dealId, scenario.id, pending.id)} className="flex flex-col gap-2 border-t border-border pt-4">
        <input type="hidden" name="expectedVersion" value={scenario.version} />
        <span className="font-medium">{c.yourDecision}</span>
        <textarea name="rationale" rows={2} required placeholder={c.rationalePlaceholder} className={inputClass} />
        <div className="flex gap-2">
          <Button type="submit" name="decision" value="APPROVED" size="sm">
            {c.approve}
          </Button>
          <Button type="submit" name="decision" value="REJECTED" size="sm" variant="outline">
            {c.reject}
          </Button>
        </div>
      </form>
    );
  }
  return null;
}

const VERDICT_VARIANT = { BELOW: 'danger', AT: 'calculation', ABOVE: 'calculation' } as const;

/** Asking vs Sextant for one scenario: before and after the accepted priced risks. */
function AskingRow({ dealId, comparison, t }: { dealId: string; comparison: AskingComparisonView | null; t: I18n }) {
  const c = t.m.valuation.page;
  if (!comparison) return null;
  if (!comparison.comparable) {
    return (
      <p className="rounded-md border border-border px-3 py-2 text-muted-foreground">
        {c.differentCurrency}
      </p>
    );
  }
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-indigo/30 bg-secondary/60 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{c.askingVsSextant}</h3>
        <span className="text-xs text-muted-foreground">
          {t.fill(c.askingVersion, { version: comparison.askingVersion, amount: formatMoney(comparison.asking), basis: BASIS_LABELS[comparison.basis] })}
        </span>
      </div>
      <dl className="grid gap-4 sm:grid-cols-2" data-numeric>
        {(
          [
            [c.beforeRisks, comparison.beforeRisks],
            [c.afterRisks, comparison.afterRisks],
          ] as const
        ).map(([label, side]) => (
          <div key={label} className="flex flex-col gap-1">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-mono text-lg">{formatMoney(side.value)}</dd>
            <dd className="flex flex-wrap items-center gap-2">
              <Badge variant={VERDICT_VARIANT[side.verdict]}>{describeGap(side)}</Badge>
              <span className="font-mono text-muted-foreground">{formatMoney(side.gap)}</span>
            </dd>
          </div>
        ))}
      </dl>
      {comparison.riskAdjustments.length > 0 || comparison.holdbacks.length > 0 ? (
        <ul className="flex flex-col gap-1 text-muted-foreground">
          {comparison.riskAdjustments.map((line) => (
            <li key={`price-${line.findingId}`}>
              <Link href={`/deals/${dealId}/findings/${line.findingId}`} className="text-indigo-ink hover:underline">
                {line.label}
              </Link>{' '}
              <Slots text={c.offThePrice} slots={{ amount: <span className="font-mono">{formatMoney(line.amount)}</span> }} />
            </li>
          ))}
          {comparison.holdbacks.map((line) => (
            <li key={`hold-${line.findingId}`}>
              <Link href={`/deals/${dealId}/findings/${line.findingId}`} className="text-indigo-ink hover:underline">
                {line.label}
              </Link>{' '}
              <Slots text={c.heldBack} slots={{ amount: <span className="font-mono">{formatMoney(line.amount)}</span> }} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{c.noPricedRisks}</p>
      )}
    </section>
  );
}

/** The seller's price with its history, and recording a revision. */
async function AskingPanel({ dealId, viewer, currency, t }: { dealId: string; viewer: DealViewer; currency: string; t: I18n }) {
  const c = t.m.valuation.page.asking;
  const asking = await dealsApi.askingPrice(dealId);
  if (asking.kind !== 'ok') return null;
  const { current, history } = asking.data;
  const writer = can.draft(viewer.role);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>{c.title}</CardTitle>
          {current ? (
            <p className="font-mono text-2xl font-semibold" data-numeric>
              {formatMoney({ amount: current.amount, currency: current.currency })}{' '}
              <span className="font-sans text-sm font-normal text-muted-foreground">{BASIS_LABELS[current.basis]}</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{c.none}</p>
          )}
          {current ? (
            <p className="text-sm text-muted-foreground">
              {`v${current.version}`} · {SOURCE_LABELS[current.source]}
              {current.quotedOn ? t.fill(c.quoted, { date: current.quotedOn }) : ''}
              {current.earnOutAmount ? t.fill(c.earnOut, { amount: formatMoney({ amount: current.earnOutAmount, currency: current.currency }) }) : ''}
              {current.note ? ` · ${current.note}` : ''}
            </p>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-6 text-sm lg:grid-cols-2">
        <div className="flex flex-col gap-2">
          <span className="font-medium">{c.history}</span>
          {history.length === 0 ? (
            <p className="text-muted-foreground">{c.historyEmpty}</p>
          ) : (
            <ol className="flex flex-col gap-1">
              {history.map((entry) => (
                <li key={entry.version} className="flex flex-wrap gap-2">
                  <span className="font-mono">{`v${entry.version}`}</span>
                  <span className="font-mono">{formatMoney({ amount: entry.amount, currency: entry.currency })}</span>
                  <span className="text-muted-foreground">
                    {t.fill(c.recordedBy, { source: SOURCE_LABELS[entry.source] ?? entry.source, name: viewer.name(entry.recordedBy), date: t.date(entry.recordedAt) })}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        {writer ? (
          <form action={recordAskingPrice.bind(null, dealId)} className="flex flex-col gap-2">
            <span className="font-medium">{current ? c.recordRevised : c.recordFirst}</span>
            <div className="grid grid-cols-[2fr_1fr] gap-2">
              <input name="amount" required inputMode="decimal" placeholder="25,000,000" defaultValue={current?.amount ?? ''} className={inputClass} />
              <input name="currency" required maxLength={3} defaultValue={current?.currency ?? currency} className={`${inputClass} uppercase`} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select name="basis" defaultValue={current?.basis ?? 'ENTERPRISE_VALUE'} className={inputClass}>
                <option value="ENTERPRISE_VALUE">{c.enterpriseValue}</option>
                <option value="EQUITY_VALUE">{c.equityValue}</option>
              </select>
              <select name="source" defaultValue={current?.source ?? 'MANAGEMENT'} className={inputClass}>
                {Object.entries(SOURCE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <DateField name="quotedOn" className={inputClass} aria-label={c.dateQuoted} clock={t.clock} />
              <input name="earnOutAmount" inputMode="decimal" placeholder={c.earnOutPlaceholder} className={inputClass} />
            </div>
            <input name="note" maxLength={500} placeholder={c.notePlaceholder} className={inputClass} />
            <div>
              <Button type="submit" size="sm">
                {c.save}
              </Button>
            </div>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ScenarioCard({
  dealId,
  view,
  viewer,
  benchmark,
  items,
  t,
}: {
  dealId: string;
  view: ScenarioView;
  viewer: DealViewer;
  benchmark: BenchmarkView | null;
  items: ReadonlyMap<string, BalanceSheetItemView>;
  t: I18n;
}) {
  const c = t.m.valuation.page.scenario;
  const { scenario, latestRun } = view;
  const result = latestRun?.result;
  const fresh = freshness(view);
  return (
    // A finding's "Where it lands" links here (T-213g, item 26).
    <Card id={`scenario-${scenario.id}`} className="scroll-mt-4">
      <CardHeader className="flex flex-row flex-wrap items-center gap-2">
        <CardTitle className="mr-auto">{scenario.name}</CardTitle>
        {can.draft(viewer.role) ? (
          <form action={setScenarioCase.bind(null, dealId, scenario.id)} className="flex items-center gap-1" title={c.caseTitle}>
            <select name="scenarioCase" defaultValue={scenario.scenarioCase ?? ''} className="rounded-md border border-border bg-background px-2 py-1 text-xs" aria-label={c.caseLabel}>
              <option value="">{c.noCase}</option>
              {(['DOWNSIDE', 'BASE', 'UPSIDE'] as const).map((value) => (
                <option key={value} value={value}>
                  {CASE_LABELS[value]}
                </option>
              ))}
            </select>
            <Button size="sm" variant="ghost" type="submit">
              {c.set}
            </Button>
          </form>
        ) : scenario.scenarioCase ? (
          <Badge variant="neutral">{CASE_LABELS[scenario.scenarioCase]}</Badge>
        ) : null}
        <Badge variant={statusVariant(scenario.status)}>{scenario.status.toLowerCase()}</Badge>
        <Badge variant={fresh.variant}>{fresh.label}</Badge>
        {latestRun ? (
          <a href={`/deals/${dealId}/valuation/${scenario.id}/export.xlsx`} download className={buttonVariants({ variant: 'outline', size: 'sm' })} title={t.m.valuation.page.exportExcelTitle}>
            {t.m.valuation.page.exportExcel}
          </a>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="text-muted-foreground">
          {result?.method.method === 'DCF' ? (
            <>
              <Term term="DCF" /> ·{' '}
            </>
          ) : result?.method.method === 'NOI_CAP_RATE' ? (
            <>{c.noiCapRate} · </>
          ) : result?.method.method === 'PAYER_MIX_EBITDA' ? (
            <>{c.payerMix} · </>
          ) : result?.method.method === 'ROUND_PRE_MONEY' ? (
            <>{c.roundAtAsk} · </>
          ) : result ? (
            <>
              <Term term="ARR" /> {c.multipleSuffix} ·{' '}
            </>
          ) : null}
          {scenario.transactionType.replaceAll('_', ' ').toLowerCase()} · {scenario.currency} · {t.fill(c.assumptions, { version: scenario.assumptionVersion })}
          {latestRun ? t.fill(c.lastRun, { version: latestRun.assumptionVersion }) : ''}
        </div>
        {latestRun && latestRun.lensSelection !== undefined && (latestRun.lensSelection === null || latestRun.lensSelection.lenses.length > 0) ? <RunLenses stamp={latestRun.lensSelection} t={t} /> : null}

        <AskingRow dealId={dealId} comparison={view.askingComparison} t={t} />
        <ConfirmedValue dealId={dealId} ledger={view.confirmedValue} />
        {benchmark ? (
          <div className="rounded-lg bg-mist px-3 py-2">
            <MultipleContextLine benchmark={benchmark} />
          </div>
        ) : null}

        <SourceWithdrawnNotice dealId={dealId} flags={view.sourceWithdrawn} subject={c.subjectLatestRun} />
        {view.staleReasons.length > 0 ? (
          <ul className="list-disc pl-5 text-red-800">
            {view.staleReasons.map((reason, index) => (
              <li key={`${reason.kind}-${index}`}>{describeStaleReason(reason)}</li>
            ))}
          </ul>
        ) : null}

        {!result ? (
          <EmptyState
            title={c.notRun}
            description={c.notRunDescription}
          />
        ) : (
          <>
            <div className="flex flex-wrap gap-6">
              <div className="flex items-center gap-3">
                <IconTile accent="indigo">
                  <Landmark />
                </IconTile>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-text">
                    <Slots text={c.enterpriseValue} slots={{ ev: <Term term="EV" /> }} />
                  </div>
                  <div className="font-mono text-xl font-bold">{formatMoney(result.enterpriseValue)}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <IconTile accent="teal">
                  <Handshake />
                </IconTile>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-text">{c.equityPurchasePrice}</div>
                  <div className="font-mono text-xl font-bold">{formatMoney(result.bridge.equityPurchasePrice)}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <IconTile accent="amber">
                  <Wallet />
                </IconTile>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-text">{c.cashAtClose}</div>
                  <div className="font-mono text-xl font-bold">{formatMoney(result.bridge.cashAtClose)}</div>
                </div>
              </div>
              <div className="self-end">
                <Badge variant="calculation">
                  {result.engineVersion} · {result.inputHash.slice(0, 12)}
                </Badge>
              </div>
            </div>

            <section className="flex flex-col gap-2">
              <h3 className="font-bold">{c.bridge}</h3>
              <WaterfallChart
                label={c.bridgeChart}
                currency={result.enterpriseValue.currency}
                steps={result.bridge.lines.map((line) => ({
                  name: line.label,
                  amount: line.amount.amount,
                  kind: isSubtotal(line) ? 'total' : 'step',
                }))}
                reference={
                  view.askingComparison?.comparable
                    ? { name: c.bridgeAsking, amount: view.askingComparison.asking.amount }
                    : null
                }
              />
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">{c.showBridgeLines}</summary>
                <Bridge dealId={dealId} result={result} items={items} t={t} />
              </details>
            </section>

            {result.sensitivity ? <Sensitivity grid={result.sensitivity} t={t} /> : null}

            {result.lbo ? (
              <section className="flex flex-wrap gap-6">
                <h3 className="w-full font-bold">
                  <Slots text={c.sponsorReturns} slots={{ lbo: <Term term="LBO" /> }} />
                </h3>
                <div>{t.fill(c.entryEquity, { amount: formatMoney(result.lbo.entryEquity) })}</div>
                <div>{t.fill(c.exitEquity, { amount: formatMoney(result.lbo.exitEquity) })}</div>
                <div>
                  <Term term="MOIC" /> {result.lbo.moic ? `${result.lbo.moic}x` : c.notApplicable}
                </div>
                <div>
                  <Term term="IRR" /> {formatRatio(result.lbo.irr)}
                </div>
              </section>
            ) : null}

            {result.accretionDilution ? (
              <section className="flex flex-wrap gap-6">
                <h3 className="w-full font-medium">{c.accretion}</h3>
                <div>{t.fill(c.newShares, { count: formatDecimal(result.accretionDilution.newSharesIssued) })}</div>
                <div>{t.fill(c.standaloneEps, { value: result.accretionDilution.standaloneEps })}</div>
                <div>{t.fill(c.proFormaEps, { value: result.accretionDilution.proFormaEps })}</div>
                <div>
                  {t.fill(result.accretionDilution.accretive ? c.accretive : c.dilutive, { value: formatRatio(result.accretionDilution.accretion) })}
                </div>
              </section>
            ) : null}
          </>
        )}

        <ScenarioActions dealId={dealId} view={view} viewer={viewer} t={t} />

        {view.submissions.length > 0 ? (
          <section className="flex flex-col gap-1">
            <h3 className="font-medium">{c.frozen}</h3>
            <ul className="flex flex-col gap-1">
              {view.submissions.map((submission) => {
                const decision = view.decisions.find((d) => d.submissionId === submission.id);
                return (
                  <li key={submission.id}>
                    <span className="font-mono">{`sha256 ${submission.digest.slice(0, 16)}`}</span>{' '}
                    <span className="text-muted-foreground">
                      {t.fill(c.submittedBy, { name: viewer.name(submission.submittedBy), date: t.date(submission.submittedAt) })}
                    </span>{' '}
                    {decision ? (
                      <Badge variant={decision.decision === 'APPROVED' ? 'reviewed' : 'danger'}>
                        {decision.decision.toLowerCase()}
                      </Badge>
                    ) : (
                      <Badge variant="draft">{c.awaiting}</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * Valuation scenarios for a deal: deterministic engine results, the
 * purchase-price bridge with accepted-finding adjustments, stale state and
 * frozen submissions. Runs, submissions and approvals go through the API.
 */
export default async function ValuationPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getI18n();
  const c = t.m.valuation.page;
  const outcome = (await searchParams)['outcome'];
  const dealId = parseDealParam((await params).dealId);
  const [result, viewer, deal] = dealId
    ? await Promise.all([
        apiGet<{ items: ScenarioView[] }>(`/v1/deals/${encodeURIComponent(dealId)}/valuation/scenarios`),
        dealViewer(dealId),
        dealsApi.get(dealId),
      ])
    : [null, null, null];
  const currency = deal?.kind === 'ok' ? (deal.data.baseCurrency ?? 'USD') : 'USD';
  // Comparables context per scenario that has run; the first approved (else first run) leads.
  const runs = result?.kind === 'ok' ? result.data.items.filter((view) => view.latestRun) : [];
  const benchmarks = new Map<string, BenchmarkView>();
  if (dealId) {
    const fetched = await Promise.all(
      runs.map((view) => apiGet<BenchmarkView>(`/v1/deals/${encodeURIComponent(dealId)}/benchmark?scenarioId=${view.scenario.id}`)),
    );
    fetched.forEach((entry, index) => {
      const id = runs[index]?.scenario.id;
      if (id && entry.kind === 'ok') benchmarks.set(id, entry.data);
    });
  }
  const lead = runs.find((view) => view.scenario.status === 'APPROVED') ?? runs[0];
  const leadBenchmark = lead ? benchmarks.get(lead.scenario.id) : undefined;
  const [anchors, sheet, pnl] =
    dealId && result?.kind === 'ok'
      ? await Promise.all([
          apiGet<AnchorsView>(`/v1/deals/${encodeURIComponent(dealId)}/anchors`),
          apiGet<BalanceSheetView>(`/v1/deals/${encodeURIComponent(dealId)}/balance-sheet-items`),
          apiGet<PnlBasisView>(`/v1/deals/${encodeURIComponent(dealId)}/valuation/pnl-basis`),
        ])
      : [null, null, null];
  const items = new Map((sheet?.kind === 'ok' ? sheet.data.items : []).map((item) => [item.id, item]));

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
          <p className="text-sm text-muted-foreground">
            {c.description}
          </p>
        </div>
        {dealId && viewer && can.draft(viewer.role) ? (
          <Link href={`/deals/${dealId}/valuation/new`} className={buttonVariants({ size: 'sm' })}>
            {c.newScenario}
          </Link>
        ) : null}
      </div>

      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={{ ...BENCHMARK_OUTCOMES, ...ANCHOR_OUTCOMES, ...BALANCE_SHEET_OUTCOMES, ...OUTCOMES, 'ok-case': c.caseSaved }} />

      {dealId && viewer ? <AskingPanel dealId={dealId} viewer={viewer} currency={currency} t={t} /> : null}

      {dealId && pnl?.kind === 'ok' ? <PnlBasisCard dealId={dealId} view={pnl.data} t={t} /> : null}

      {dealId && sheet?.kind === 'ok' ? <BalanceSheetCard dealId={dealId} view={sheet.data} currency={currency} t={t} /> : null}

      {dealId && leadBenchmark ? <MultipleContext dealId={dealId} benchmark={leadBenchmark} returnTo={`/deals/${dealId}/valuation`} /> : null}

      {/* Anchors only once there's an asking price to argue against (T-213b item 14); anchors already recorded stay visible. */}
      {dealId && anchors?.kind === 'ok' && (anchors.data.items.length > 0 || (anchors.data.canEdit && anchors.data.asking !== null)) ? (
        <NegotiationAnchors dealId={dealId} view={anchors.data} returnTo={`/deals/${dealId}/valuation`} />
      ) : null}

      {dealId && viewer && result?.kind === 'ok' && result.data.items.length > 0 ? <PricingPanel dealId={dealId} viewer={viewer} outcome={typeof outcome === 'string' ? outcome : undefined} /> : null}

      {!dealId || !viewer ? (
        <EmptyState
          title={c.chooseDeal}
          description={c.chooseDealDescription}
        />
      ) : result && result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : !result || result.data.items.length === 0 ? (
        <EmptyState
          title={c.noScenarios}
          description={c.noScenariosDescription}
        />
      ) : (
        result.data.items.map((view) => (
          <ScenarioCard key={view.scenario.id} dealId={dealId} view={view} viewer={viewer} benchmark={benchmarks.get(view.scenario.id) ?? null} items={items} t={t} />
        ))
      )}
    </div>
  );
}
