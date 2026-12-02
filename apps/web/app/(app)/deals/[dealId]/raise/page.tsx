import type { OfferView, VentureSettingsView } from '@pactlab/contracts';
import { COUNTERPARTY_LABELS, COUNTERPARTY_TYPES, OFFER_STATUSES, ROUND_LABELS, ROUND_TYPES } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, DateField, type DateFieldClock } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { isUuidParam } from '../../_lib/filters';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { addOffer, saveRound, setOfferStatus } from './actions';

export const dynamic = 'force-dynamic';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

interface Scenario {
  pricePerShare: string;
  postMoney: string;
  poolIncrease: string;
  newInvestorShares: string;
  founders: { before: string; after: string };
  poolShuffle: { statement: string };
  conversions: { securityId: string; basis: string; shares: string; mfnFrom: string | null }[];
  notes: string[];
}
interface Compared {
  currency: string | null;
  offers: { offer: OfferView; scenario: Scenario | null; missing: string[]; terms: { liquidationPreference: string; standardPreference: boolean; board: string | null; proRata: string | null; mfn: string | null } }[];
  note: string;
}
interface Readiness {
  counterparty: string;
  items: { id: string; label: string; why: string; present: boolean; evidence: string | null }[];
  present: number;
  total: number;
  complete: boolean;
}

const pct = (fraction: string | null) => (fraction === null ? '' : String(Number(fraction) * 100).replace(/\.0+$/, ''));

function Field({ label, name, defaultValue, hint, type = 'text', clock }: { label: string; name: string; defaultValue?: string | number | null; hint?: string; type?: string; clock?: DateFieldClock }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {type === 'date' && clock ? (
        <DateField name={name} defaultValue={defaultValue == null ? '' : String(defaultValue)} className={inputClass} autoComplete="off" clock={clock} />
      ) : (
        <input name={name} type={type} defaultValue={defaultValue ?? ''} className={inputClass} autoComplete="off" />
      )}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

/**
 * Venture Raise (T-083), founder-side: the round you are raising, every
 * investor's offer side by side through the round model, what each kind of
 * investor will ask for, and the investor view you can share.
 */
export default async function RaisePage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.raise;
  const statusLabels: Readonly<Record<string, string>> = c.statuses;
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const query = await searchParams;
  const outcome = typeof query['outcome'] === 'string' ? query['outcome'] : undefined;
  const counterparty = typeof query['counterparty'] === 'string' && (COUNTERPARTY_TYPES as readonly string[]).includes(query['counterparty']) ? query['counterparty'] : null;
  const settings = await apiGet<{ settings: VentureSettingsView | null; canEdit: boolean }>(`/v1/deals/${dealId}/venture/settings`);
  if (settings.kind !== 'ok') return <ApiState result={settings} />;
  const [offers, compared, readiness] = await Promise.all([
    apiGet<{ items: OfferView[]; canEdit: boolean }>(`/v1/deals/${dealId}/venture/offers`),
    apiGet<Compared>(`/v1/deals/${dealId}/venture/offers/compare`),
    apiGet<Readiness>(`/v1/deals/${dealId}/venture/readiness${counterparty ? `?counterparty=${counterparty}` : ''}`),
  ]);
  const round = settings.data.settings;
  const canEdit = settings.data.canEdit;
  const currency = round?.currency ?? 'USD';

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          {c.intro.split('{view}')[0]}
          <strong>{c.investorViewWord}</strong>
          {c.intro.split('{view}')[1]}
        </p>
      </div>
      <OutcomeBanner outcome={outcome} messages={c.outcomes} t={t} />

      <Card>
        <CardHeader>
          <CardTitle>{c.round.title}</CardTitle>
          <CardDescription>{c.round.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveRound.bind(null, dealId)} className="grid gap-4 sm:grid-cols-3">
            <input type="hidden" name="expectedVersion" value={round?.version ?? ''} />
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.round.round}
              <select name="roundType" defaultValue={round?.roundType ?? 'SEED_PRICED'} className={inputClass}>
                {ROUND_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {ROUND_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
            <Field label={c.round.currency} name="currency" defaultValue={currency} hint={c.round.currencyHint} />
            <Field label={c.round.ask} name="targetPreMoney" defaultValue={round?.targetPreMoney} />
            <Field label={c.round.raising} name="raiseAmount" defaultValue={round?.raiseAmount} />
            <Field label={c.round.poolTarget} name="poolTargetPct" defaultValue={round ? pct(round.poolTargetPct) : '10'} />
            <div className="flex items-end">
              <Button type="submit" disabled={!canEdit}>
                {c.round.save}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.compare.title}</CardTitle>
          <CardDescription>{compared.kind === 'ok' ? compared.data.note : c.compare.fallbackNote}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          {compared.kind !== 'ok' ? (
            <ApiState result={compared} />
          ) : compared.data.offers.length === 0 ? (
            <p className="text-muted-foreground">{c.compare.none}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{c.compare.investor}</th>
                    <th className="py-2 pr-3 font-medium">{c.compare.preMoneyAmount}</th>
                    <th className="py-2 pr-3 font-medium">{c.compare.pricePerShare}</th>
                    <th className="py-2 pr-3 font-medium">{c.compare.foundersAfter}</th>
                    <th className="py-2 font-medium">{c.compare.whatTermsDo}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border align-top">
                  {compared.data.offers.map(({ offer, scenario, missing, terms }) => (
                    <tr key={offer.id}>
                      <td className="py-2 pr-3">
                        <span className="font-medium">{offer.investorName}</span>
                        <span className="block text-xs text-muted-foreground">
                          {COUNTERPARTY_LABELS[offer.counterpartyType]} · {statusLabels[offer.status]}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">
                        {offer.preMoney ?? '—'} · {offer.amount ?? '—'} {compared.data.currency ?? ''}
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">{scenario?.pricePerShare ?? '—'}</td>
                      <td className="py-2 pr-3">
                        {scenario ? (
                          <>
                            <b>{scenario.founders.after}%</b>
                            <span className="block text-xs text-muted-foreground">{t.fill(c.compare.from, { percent: scenario.founders.before })}</span>
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">{t.fill(c.compare.needs, { missing: missing.join(c.compare.needsJoin) })}</span>
                        )}
                      </td>
                      <td className="py-2 text-xs">
                        {scenario ? <p>{scenario.poolShuffle.statement}</p> : null}
                        {scenario?.conversions.length ? (
                          <p className="mt-1">
                            {scenario.conversions.map((entry) => `${t.fill(c.compare.converts, { security: entry.securityId, basis: (c.basis as Readonly<Record<string, string>>)[entry.basis] ?? '', shares: entry.shares })}${entry.mfnFrom ? t.fill(c.compare.mfn, { from: entry.mfnFrom }) : ''}`).join('; ')}.
                          </p>
                        ) : null}
                        <p className="mt-1">
                          {terms.standardPreference ? null : <Badge variant="draft">{c.compare.aboveBaseline}</Badge>} {terms.liquidationPreference}
                        </p>
                        {[terms.board, terms.proRata, terms.mfn].filter(Boolean).map((line) => (
                          <p key={line} className="mt-1">
                            {line}
                          </p>
                        ))}
                        <Link href={`/deals/${dealId}/raise/investor-view?offerId=${offer.id}`} className="mt-1 inline-block font-semibold text-indigo-ink hover:underline">
                          {t.fill(c.compare.investorViewFor, { name: offer.investorName })}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.offers.title}</CardTitle>
          <CardDescription>{c.offers.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          {offers.kind === 'ok'
            ? offers.data.items.map((offer) => (
                <form key={offer.id} action={setOfferStatus.bind(null, dealId, { ...offer })} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                  <span className="min-w-0 flex-1 font-medium">{offer.investorName}</span>
                  <select name="status" defaultValue={offer.status} aria-label={t.fill(c.offers.statusOf, { name: offer.investorName })} className="rounded-md border border-border bg-background px-2 py-1">
                    {OFFER_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {statusLabels[status]}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="outline" type="submit" disabled={!canEdit}>
                    {c.offers.update}
                  </Button>
                </form>
              ))
            : null}
          <form action={addOffer.bind(null, dealId)} className="grid gap-4 rounded-lg border border-dashed border-border p-4 sm:grid-cols-3">
            <Field label={c.offers.investorName} name="investorName" />
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.offers.investorType}
              <select name="counterpartyType" defaultValue="VC" className={inputClass}>
                {COUNTERPARTY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {COUNTERPARTY_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.offers.status}
              <select name="status" defaultValue="TERM_SHEET" className={inputClass}>
                {OFFER_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
              </select>
            </label>
            <Field label={t.fill(c.offers.preMoney, { currency })} name="preMoney" />
            <Field label={t.fill(c.offers.amount, { currency })} name="amount" />
            <Field label={c.offers.poolTarget} name="poolTargetPct" hint={c.offers.poolHint} />
            <Field label={c.offers.liquidation} name="liquidationMultiple" defaultValue="1" />
            <Field label={c.offers.boardSeats} name="investorBoardSeats" />
            <Field label={c.offers.receivedOn} name="receivedOn" type="date" clock={t.clock} />
            <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="participating" /> {c.offers.participating}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="proRata" /> {c.offers.proRata}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="mfn" /> {c.offers.mfnLabel}
              </label>
              <Button type="submit" disabled={!canEdit}>
                {c.offers.record}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{c.readiness.title}</CardTitle>
          <CardDescription>
            {t.fill(c.readiness.description, { investor: readiness.kind === 'ok' ? (COUNTERPARTY_LABELS[readiness.data.counterparty as keyof typeof COUNTERPARTY_LABELS]?.toLowerCase() ?? '') : c.readiness.thisInvestor })}{' '}
            {COUNTERPARTY_TYPES.map((type) => (
              <Link key={type} href={`/deals/${dealId}/raise?counterparty=${type}`} className="mr-2 font-semibold text-indigo-ink hover:underline">
                {COUNTERPARTY_LABELS[type]}
              </Link>
            ))}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {readiness.kind !== 'ok' ? (
            <ApiState result={readiness} />
          ) : (
            <>
              <p className="mb-3 font-medium">
                {t.fill(c.readiness.count, { present: readiness.data.present, total: readiness.data.total })}
                {readiness.data.complete ? c.readiness.complete : ''}
              </p>
              <ul className="flex flex-col gap-2">
                {readiness.data.items.map((item) => (
                  <li key={item.id} className="flex items-start gap-2">
                    <Badge variant={item.present ? 'calculation' : 'draft'}>{item.present ? c.readiness.ready : c.readiness.missing}</Badge>
                    <span>
                      <span className="font-medium">{item.label}</span>
                      <span className="block text-xs text-muted-foreground">{item.present ? item.evidence : item.why}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-4">
            {c.readiness.claims.split('{link}')[0]}
            <Link href={`/deals/${dealId}/claims`} className="font-semibold text-indigo-ink hover:underline">
              {c.readiness.claimsRegister}
            </Link>
            {c.readiness.claims.split('{link}')[1]}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
