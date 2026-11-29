'use client';

import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { useActionState, useState } from 'react';
import { valuation } from '../../../../../messages/en/valuation';
import { fractionToPercent, MAX_PAYER_ROWS, MAX_YEARS, type ScenarioValues } from '../../../valuation/_lib/form';
import type { ScenarioFormState } from './actions';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

export interface CitedItem {
  id: string;
  kind: 'CASH' | 'DEBT' | 'DEBT_LIKE';
  label: string;
  amount: string;
  source: string;
  citationValid: boolean;
}

export interface AcceptedFinding {
  id: string;
  title: string;
  price: string;
}

function Field({ label, name, defaultValue, hint, suffix }: { label: string; name: string; defaultValue?: string; hint?: string; suffix?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <span className="flex items-center gap-2">
        <input name={name} defaultValue={defaultValue ?? ''} inputMode="decimal" className={inputClass} autoComplete="off" />
        {suffix ? <span className="text-muted-foreground">{suffix}</span> : null}
      </span>
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export type ScenarioMethod = ScenarioValues['assumptions']['method'];

/** Scenario inputs. Rates are entered as percents; the server converts them to fractions without floating point. */
export function ScenarioForm({
  multipleHint,
  action,
  name,
  values,
  currency,
  takePrivate,
  accepted,
  items = [],
  submitLabel,
  methods = ['ARR_MULTIPLE', 'DCF'],
  methodLabels = {},
  fromPnl = null,
  copy = valuation.scenarioForm,
}: {
  action: (state: ScenarioFormState, data: FormData) => Promise<ScenarioFormState>;
  name: string;
  values: ScenarioValues | null;
  currency: string;
  takePrivate: boolean;
  accepted: readonly AcceptedFinding[];
  /** Active cash, debt and debt-like items on the deal, each backed by a document quote. */
  items?: readonly CitedItem[];
  submitLabel: string;
  /** Where comparable multiples sit, so the multiple is chosen with context. */
  multipleHint?: string;
  /** The valuation methods the deal's industry pack offers, first one the default. */
  methods?: readonly ScenarioMethod[];
  /** How the pack names a core method (e.g. a royalty multiple runs as the revenue multiple). Labels only. */
  methodLabels?: Readonly<Partial<Record<ScenarioMethod, { label: string; help: string; input: string }>>>;
  /** Trailing figures read from the imported P&L, offered as a new scenario's starting values (T-149). */
  fromPnl?: { revenue: string; ebitda: string; source: string } | null;
  copy?: typeof valuation.scenarioForm;
}) {
  const METHOD_TEXT = copy.methods;
  const [state, formAction, pending] = useActionState(action, { error: null });
  const assumptions = values?.assumptions;
  const [method, setMethod] = useState<ScenarioMethod>(assumptions?.method ?? methods[0] ?? 'ARR_MULTIPLE');
  const noi = assumptions?.method === 'NOI_CAP_RATE' ? assumptions : null;
  const payerMix = assumptions?.method === 'PAYER_MIX_EBITDA' ? assumptions : null;
  const dcf = assumptions?.method === 'DCF' ? assumptions : null;
  const [yearCount, setYearCount] = useState(dcf?.years.length ?? 5);
  const [terminalKind, setTerminalKind] = useState<'GORDON' | 'EXIT_MULTIPLE'>(dcf?.terminal.kind ?? 'GORDON');
  const [lboEnabled, setLboEnabled] = useState(takePrivate || values?.lbo != null);
  const pct = (value: string | undefined) => (value === undefined ? undefined : fractionToPercent(value));
  const links = new Map(values?.findingLinks.map((link) => [link.findingId, link.point]) ?? []);

  return (
    <form action={formAction} className="flex flex-col gap-6">
      {state.error ? (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {state.error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{copy.method}</CardTitle>
          <CardDescription>{copy.allAmounts.replace('{currency}', currency)}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm font-medium">
            {copy.name}
            <input name="name" defaultValue={name} required maxLength={200} className={inputClass} readOnly={values !== null} />
          </label>
          {values === null ? (
            <label className="flex flex-col gap-1 text-sm font-medium">
              {copy.case}
              <select name="scenarioCase" defaultValue="" className={inputClass}>
                <option value="">{copy.noCase}</option>
                <option value="DOWNSIDE">{copy.downside}</option>
                <option value="BASE">{copy.base}</option>
                <option value="UPSIDE">{copy.upside}</option>
              </select>
              <span className="text-xs font-normal text-muted-foreground">{copy.caseHint}</span>
            </label>
          ) : null}
          <input type="hidden" name="method" value={method} />
          <div className="grid gap-2 sm:grid-cols-2">
            {[...new Set([...methods, ...(assumptions ? [assumptions.method] : [])])].map((option) => (
              <label key={option} className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm ${method === option ? 'border-indigo-ink bg-muted' : 'border-border'}`}>
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" checked={method === option} onChange={() => setMethod(option)} />
                  {(methodLabels[option] ?? METHOD_TEXT[option]).label}
                </span>
                <span className="text-muted-foreground">{(methodLabels[option] ?? METHOD_TEXT[option]).help}</span>
              </label>
            ))}
          </div>

          {method === 'ROUND_PRE_MONEY' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={copy.preMoney} name="preMoney" defaultValue={assumptions?.method === 'ROUND_PRE_MONEY' ? assumptions.preMoney : ''} hint={copy.preMoneyHint} />
            </div>
          ) : method === 'PAYER_MIX_EBITDA' ? (
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={copy.reportedEbitda} name="ebitda" defaultValue={payerMix?.ebitda ?? fromPnl?.ebitda ?? ''} hint={fromPnl ? fromPnl.source : copy.reportedEbitdaHint} />
                <Field label={copy.netPatientRevenue} name="netRevenue" defaultValue={payerMix?.netRevenue ?? ''} hint={copy.netPatientRevenueHint} />
                <Field label={copy.ebitdaMultiple} name="ebitdaMultiple" defaultValue={payerMix?.multiple ?? ''} suffix="×" />
              </div>
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium">{copy.payer}</th>
                    <th className="py-1 pr-3 font-medium">{copy.payerShare}</th>
                    <th className="py-1 font-medium">{copy.payerRate}</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: MAX_PAYER_ROWS }, (_, index) => (
                    <tr key={index}>
                      <td className="py-1 pr-3">
                        <input name={`payer_${index + 1}`} defaultValue={payerMix?.payers[index]?.payer ?? ''} aria-label={copy.payerN.replace('{n}', String(index + 1))} className={inputClass} autoComplete="off" />
                      </td>
                      <td className="py-1 pr-3">
                        <input name={`payerShare_${index + 1}`} defaultValue={pct(payerMix?.payers[index]?.share)} aria-label={copy.payerNShare.replace('{n}', String(index + 1))} inputMode="decimal" className={inputClass} />
                      </td>
                      <td className="py-1">
                        <input name={`payerRate_${index + 1}`} defaultValue={pct(payerMix?.payers[index]?.rateChange)} aria-label={copy.payerNRate.replace('{n}', String(index + 1))} inputMode="decimal" className={inputClass} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-muted-foreground">{copy.payerNote}</p>
            </div>
          ) : method === 'NOI_CAP_RATE' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={copy.noi} name="noi" defaultValue={noi?.noi ?? ''} hint={copy.noiHint} />
              <Field label={copy.capRate} name="capRate" defaultValue={pct(noi?.capRate)} suffix="%" />
            </div>
          ) : method === 'ARR_MULTIPLE' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={methodLabels.ARR_MULTIPLE?.input ?? copy.arr} name="arr" defaultValue={assumptions?.method === 'ARR_MULTIPLE' ? assumptions.arr : ''} hint={methodLabels.ARR_MULTIPLE ? undefined : copy.arrHint} />
              <Field label={methodLabels.ARR_MULTIPLE ? copy.multiple : copy.arrMultiple} name="multiple" defaultValue={assumptions?.method === 'ARR_MULTIPLE' ? assumptions.multiple : ''} suffix="×" hint={multipleHint} />
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={copy.baseRevenue} name="baseRevenue" defaultValue={dcf?.baseRevenue ?? fromPnl?.revenue} {...(fromPnl ? { hint: fromPnl.source } : {})} />
                <Field label={copy.discountRate} name="discountRate" defaultValue={pct(dcf?.discountRate)} suffix="%" />
              </div>
              <input type="hidden" name="yearCount" value={yearCount} />
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium">{copy.year}</th>
                    <th className="py-1 pr-3 font-medium">{copy.revenueGrowth}</th>
                    <th className="py-1 font-medium">{copy.fcfMargin}</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: yearCount }, (_, index) => (
                    <tr key={index}>
                      <td className="py-1 pr-3 font-medium">{index + 1}</td>
                      <td className="py-1 pr-3">
                        <input name={`growth_${index + 1}`} defaultValue={pct(dcf?.years[index]?.growth)} inputMode="decimal" className={inputClass} />
                      </td>
                      <td className="py-1">
                        <input name={`margin_${index + 1}`} defaultValue={pct(dcf?.years[index]?.fcfMargin)} inputMode="decimal" className={inputClass} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={yearCount >= MAX_YEARS} onClick={() => setYearCount((count) => Math.min(count + 1, MAX_YEARS))}>
                  {copy.addYear}
                </Button>
                <Button size="sm" variant="ghost" disabled={yearCount <= 1} onClick={() => setYearCount((count) => Math.max(count - 1, 1))}>
                  {copy.removeYear}
                </Button>
              </div>
              <input type="hidden" name="terminalKind" value={terminalKind} />
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm font-medium">
                  {copy.terminalValue}
                  <select value={terminalKind} onChange={(event) => setTerminalKind(event.target.value as 'GORDON' | 'EXIT_MULTIPLE')} className={inputClass}>
                    <option value="GORDON">{copy.perpetualGrowth}</option>
                    <option value="EXIT_MULTIPLE">{copy.exitRevenueMultiple}</option>
                  </select>
                </label>
                {terminalKind === 'GORDON' ? (
                  <Field label={copy.terminalGrowth} name="terminalGrowth" defaultValue={dcf?.terminal.kind === 'GORDON' ? pct(dcf.terminal.growth) : ''} suffix="%" />
                ) : (
                  <Field label={copy.exitRevenueMultiple} name="terminalMultiple" defaultValue={dcf?.terminal.kind === 'EXIT_MULTIPLE' ? dcf.terminal.revenueMultiple : ''} suffix="×" />
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{copy.bridge}</CardTitle>
          <CardDescription>
            {copy.bridgeDescription}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 text-sm">
            <span className="font-medium">{copy.citedItems}</span>
            {items.length === 0 ? (
              <p className="text-muted-foreground">{copy.noCitedItems}</p>
            ) : (
              items.map((item) => (
                <label key={item.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                  <input type="checkbox" name={`item_${item.id}`} defaultChecked={values ? (values.balanceSheetLinks ?? []).includes(item.id) : true} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{item.label}</span>
                    <span className="text-xs text-muted-foreground">
                      {item.source}
                      {item.citationValid ? '' : copy.sourceGone}
                    </span>
                  </span>
                  <span className="font-mono text-xs">
                    {copy.equityEffect.replace('{amount}', item.amount).replace('{sign}', copy.kindSigns[item.kind])}
                  </span>
                </label>
              ))
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={copy.cash} name="cash" defaultValue={values?.bridge.cash ?? '0'} hint={copy.cashHint} />
            <Field label={copy.debt} name="debt" defaultValue={values?.bridge.debt ?? '0'} hint={copy.debtHint} />
            <Field label={copy.debtLike} name="debtLikeItems" defaultValue={values?.bridge.debtLikeItems ?? '0'} />
            <Field label={copy.workingCapital} name="workingCapitalAdjustment" defaultValue={values?.bridge.workingCapitalAdjustment ?? '0'} hint={copy.workingCapitalHint} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{copy.pricedRisks}</CardTitle>
          <CardDescription>{copy.pricedRisksDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {accepted.length === 0 ? (
            <p className="text-muted-foreground">{copy.noPricedFindings}</p>
          ) : (
            accepted.map((finding) => (
              <label key={finding.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                <span className="flex flex-col">
                  <span className="font-medium">{finding.title}</span>
                  <span className="font-mono text-xs text-muted-foreground">{finding.price}</span>
                </span>
                <select name={`link_${finding.id}`} defaultValue={links.get(finding.id) ?? ''} className="rounded-md border border-border bg-background px-2 py-1">
                  <option value="">{copy.notApplied}</option>
                  <option value="LOW">{copy.lowEnd}</option>
                  <option value="MID">{copy.midpoint}</option>
                  <option value="HIGH">{copy.highEnd}</option>
                </select>
              </label>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{copy.lbo}</CardTitle>
          <CardDescription>{takePrivate ? copy.lboRequired : copy.lboOptional}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="lboEnabled" checked={lboEnabled} disabled={takePrivate} onChange={(event) => setLboEnabled(event.target.checked)} />
            {copy.includeLbo}
          </label>
          {takePrivate ? <input type="hidden" name="lboEnabled" value="on" /> : null}
          {lboEnabled ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={copy.entryEbitda} name="entryEbitda" defaultValue={values?.lbo?.entryEbitda ?? fromPnl?.ebitda} {...(fromPnl ? { hint: fromPnl.source } : {})} />
              <Field label={copy.leverage} name="leverageMultiple" defaultValue={values?.lbo?.leverageMultiple} suffix={copy.leverageSuffix} />
              <Field label={copy.debtRepaid} name="debtRepaid" defaultValue={values?.lbo?.debtRepaid} />
              <Field label={copy.exitEbitda} name="exitEbitda" defaultValue={values?.lbo?.exitEbitda} />
              <Field label={copy.exitMultiple} name="exitMultiple" defaultValue={values?.lbo?.exitMultiple} suffix="×" />
              <Field label={copy.holdPeriod} name="holdYears" defaultValue={values?.lbo ? String(values.lbo.holdYears) : '5'} suffix={copy.years} />
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? copy.saving : submitLabel}
        </Button>
      </div>
    </form>
  );
}
