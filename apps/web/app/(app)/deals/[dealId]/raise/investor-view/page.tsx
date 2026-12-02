import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../../lib/i18n/server';
import { apiGet } from '../../../_lib/api';
import { isUuidParam } from '../../../_lib/filters';
import { ApiState } from '../../../_lib/states';
import { PrintButton } from './print-button';
import { formatAmount } from '@pactlab/domain';

export const dynamic = 'force-dynamic';

interface InvestorView {
  company: string;
  round: { roundType: string; currency: string; raiseAmount: string } | null;
  offer: { investorName: string; preMoney: string | null; amount: string | null; liquidationMultiple: string; participating: boolean } | null;
  verifiedClaims: { statement: string; evidenceCount: number }[];
  revenue: { month: string; currency: string; mrr: string; arr: string } | null;
  capTable: { sharesOutstanding: string; byHolderType: { holderType: string; shares: string; percent: string }[]; convertingInstruments: number; convertingPrincipal: string } | null;
  dataRoom: { item: string; evidence: string | null }[];
  excludes: string;
}

/**
 * The investor view (T-083): the one page meant to leave the founder's side.
 * It shows only what the API allow-lists — verified claims, billed revenue,
 * the cap table by holder type and the data room — never a finding.
 */
export default async function InvestorViewPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.raise.investorView;
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const offerId = (await searchParams)['offerId'];
  const query = typeof offerId === 'string' && isUuidParam(offerId) ? `?offerId=${offerId}` : '';
  const result = await apiGet<InvestorView>(`/v1/deals/${dealId}/venture/investor-view${query}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/deals/${dealId}/raise`} className="text-sm font-semibold text-indigo-ink hover:underline">
          {c.back}
        </Link>
        <PrintButton label={c.print} />
      </div>
      <div className="rounded-lg border border-teal/40 bg-teal/10 px-4 py-3 text-sm print:hidden">
        <Badge variant="calculation">{c.safe}</Badge> {view.excludes}
      </div>
      <div>
        <h2 className="text-section font-bold tracking-tight">{view.company}</h2>
        {view.offer ? <p className="text-sm text-muted-foreground">{t.fill(c.preparedFor, { name: view.offer.investorName })}</p> : null}
      </div>

      {view.offer || view.round ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.roundTitle}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {view.round ? (
              <p>
                {t.fill(c.raising, { amount: formatAmount(view.round.raiseAmount, view.round.currency) })}
              </p>
            ) : null}
            {view.offer ? (
              <p>
                {t.fill(c.terms, { preMoney: view.offer.preMoney ?? '—', amount: view.offer.amount ?? '—', multiple: view.offer.liquidationMultiple, preference: view.offer.participating ? c.participating : c.nonParticipating })}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{c.verifiedTitle}</CardTitle>
          <CardDescription>{c.verifiedDescription}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {view.verifiedClaims.length === 0 ? <p className="text-muted-foreground">{c.noClaims}</p> : null}
          <ul className="flex flex-col gap-1">
            {view.verifiedClaims.map((claim) => (
              <li key={claim.statement}>
                “{claim.statement}” <span className="text-xs text-muted-foreground">{t.fill(c.records, { count: claim.evidenceCount })}</span>
              </li>
            ))}
          </ul>
          {view.revenue ? (
            <p className="mt-3">
              {t.fill(c.revenue, { month: view.revenue.month, mrr: formatAmount(view.revenue.mrr, view.revenue.currency), arr: formatAmount(view.revenue.arr, view.revenue.currency) })}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {view.capTable ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.capTitle}</CardTitle>
            <CardDescription>{t.fill(c.capDescription, { shares: view.capTable.sharesOutstanding })}</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            <ul className="flex flex-col gap-1">
              {view.capTable.byHolderType.map((entry) => (
                <li key={entry.holderType}>
                  <span className="capitalize">{entry.holderType}</span>: {entry.shares} ({entry.percent}%)
                </li>
              ))}
            </ul>
            <p className="mt-2">
              {t.fill(c.converting, { count: view.capTable.convertingInstruments, principal: view.capTable.convertingPrincipal })}
            </p>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{c.dataRoom}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          <ul className="flex flex-col gap-1">
            {view.dataRoom.map((entry) => (
              <li key={entry.item}>
                {entry.item} <span className="text-xs text-muted-foreground">{entry.evidence}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
