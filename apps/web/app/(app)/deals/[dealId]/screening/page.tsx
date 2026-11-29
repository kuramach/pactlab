import Link from 'next/link';
import type { ScreeningView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { notFound } from 'next/navigation';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { isUuidParam } from '../../_lib/filters';
import { OutcomeBanner } from '../../_lib/outcome';
import { Slots } from '../../_lib/slots';
import { ApiState } from '../../_lib/states';
import { formatMoney } from '../../../metrics/_lib/format';
import { decideScreening, saveScreening } from './actions';

export const dynamic = 'force-dynamic';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/** Where the asking price sits against the screening range: a coarse sanity read, never the price bridge. */
function sanity(view: ScreeningView, c: I18n['m']['screening']['sanity']): string | null {
  if (!view.askingPrice || view.valueLow === null || view.valueHigh === null) return null;
  const ask = Number(view.askingPrice.amount);
  if (ask < Number(view.valueLow)) return c.below;
  if (ask > Number(view.valueHigh)) return c.above;
  return c.inside;
}

/** Pre-Diligence: is this deal worth diligence at all? Screening-grade only. */
export default async function ScreeningPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.screening;
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const outcome = (await searchParams)['outcome'];
  const [result, regulatory] = await Promise.all([
    apiGet<ScreeningView>(`/v1/deals/${dealId}/screening`),
    apiGet<{ clearance: { band: 'GO' | 'GO_WITH_REMEDY_PRICED' | 'NO_GO'; reasons: string[] }; inputs: { sites: number } }>(`/v1/deals/${dealId}/regulatory`),
  ]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const read = sanity(view, c.sanity);
  const currency = view.headlineCurrency ?? view.askingPrice?.currency ?? 'USD';

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          <Slots text={c.description} slots={{ grade: <strong>{c.grade}</strong> }} />
        </p>
      </div>
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} />
      {regulatory.kind === 'ok' && regulatory.data.inputs.sites > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.clearance.title}</CardTitle>
            <CardDescription>
              {regulatory.data.clearance.band === 'GO'
                ? c.clearance.go
                : regulatory.data.clearance.band === 'GO_WITH_REMEDY_PRICED'
                  ? c.clearance.remedy
                    : c.clearance.noGo}{' '}
              <Link href={`/deals/${dealId}/regulatory`} className="underline">
                {c.clearance.link}
              </Link>
            </CardDescription>
          </CardHeader>
          {regulatory.data.clearance.reasons.length > 0 ? (
            <CardContent className="text-sm">
              <ul className="list-disc pl-5">
                {regulatory.data.clearance.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </CardContent>
          ) : null}
        </Card>
      ) : null}

      {view.verdict ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {c.verdict.title} <Badge variant={view.verdict === 'GO' ? 'calculation' : view.verdict === 'NO_GO' ? 'danger' : 'draft'}>{c.verdictLabels[view.verdict]}</Badge>
            </CardTitle>
            <CardDescription>
              {t.fill(c.verdict.line, { who: view.decidedByName ? t.fill(c.verdict.by, { name: view.decidedByName }) : c.verdict.decided, on: view.decidedAt ? t.fill(c.verdict.on, { date: view.decidedAt.slice(0, 10) }) : '', rationale: view.rationale ?? '' })}
            </CardDescription>
          </CardHeader>
          {view.gaps ? <CardContent className="text-sm">{t.fill(c.verdict.gaps, { gaps: view.gaps })}</CardContent> : null}
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{c.intake.title}</CardTitle>
          <CardDescription>{c.intake.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveScreening.bind(null, dealId)} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="expectedVersion" value={view.version} />
            <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
              {c.intake.notes}
              <textarea name="intakeNotes" rows={4} defaultValue={view.intakeNotes ?? ''} disabled={!view.canEdit} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.intake.revenue}
              <input name="headlineRevenue" inputMode="decimal" defaultValue={view.headlineRevenue ?? ''} disabled={!view.canEdit} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.intake.currency}
              <input name="headlineCurrency" maxLength={3} defaultValue={currency} disabled={!view.canEdit} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.intake.low}
              <input name="valueLow" inputMode="decimal" defaultValue={view.valueLow ?? ''} disabled={!view.canEdit} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.intake.high}
              <input name="valueHigh" inputMode="decimal" defaultValue={view.valueHigh ?? ''} disabled={!view.canEdit} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
              {c.intake.redFlags}
              <textarea
                name="redFlags"
                rows={4}
                defaultValue={view.redFlags.map((flag) => flag.text).join('\n')}
                disabled={!view.canEdit}
                placeholder={c.intake.redFlagsPlaceholder}
                className={inputClass}
              />
              <span className="text-xs font-normal text-muted-foreground">{c.intake.redFlagsHelp}</span>
            </label>
            {view.canEdit ? (
              <div>
                <Button type="submit" size="sm">
                  {c.intake.save}
                </Button>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.range.title}</CardTitle>
          <CardDescription>{c.range.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm" data-numeric>
          <span>{t.fill(c.range.asking, { price: view.askingPrice ? formatMoney({ amount: view.askingPrice.amount, currency: view.askingPrice.currency }) : c.range.unknown })}</span>
          <span>{t.fill(c.range.yours, { range: view.valueLow !== null && view.valueHigh !== null ? `${formatMoney({ amount: view.valueLow, currency })} – ${formatMoney({ amount: view.valueHigh, currency })}` : c.range.notSet })}</span>
          {read ? <strong>{read}</strong> : null}
        </CardContent>
      </Card>

      {view.canDecide ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.decide.title}</CardTitle>
            <CardDescription>{c.decide.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={decideScreening.bind(null, dealId)} className="flex flex-col gap-3">
              <fieldset className="grid gap-2 sm:grid-cols-3">
                <legend className="sr-only">{c.decide.title}</legend>
                {(Object.keys(c.verdictLabels) as (keyof typeof c.verdictLabels)[]).map((verdict) => (
                  <label key={verdict} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border p-3 text-sm has-[:checked]:border-indigo-ink has-[:checked]:bg-muted">
                    <input type="radio" name="verdict" value={verdict} required /> {c.verdictLabels[verdict]}
                  </label>
                ))}
              </fieldset>
              <label className="flex flex-col gap-1 text-sm font-medium">
                {c.decide.rationale}
                <textarea name="rationale" required minLength={3} rows={2} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                {c.decide.gaps}
                <input name="gaps" className={inputClass} />
              </label>
              <div>
                <Button type="submit" size="sm">
                  {c.decide.record}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : view.stage !== 'SCREENING' ? (
        <p className="text-sm text-muted-foreground">{c.decide.left}</p>
      ) : null}
    </div>
  );
}
