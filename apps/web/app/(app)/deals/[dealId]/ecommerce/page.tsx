import { Badge, Button, Card, CardContent, CardHeader, CardTitle, type SectionAccent } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { percentOf } from '../fintech/format';
import { runChecks } from './actions';
import { formatAmount } from '@pactlab/domain';

interface Source {
  documentId: string;
  documentName: string | null;
  pageNumber: number;
  quote: string;
}
interface EcommerceView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canRunChecks: boolean;
  conventions: string[];
  channels: {
    latestMonth: string | null;
    orderRows: number;
    trailing: { from: string; to: string; missing: string[]; net: string | null; gross: string | null; orders: string; returnRate: string | null; contributionMargin: string | null } | null;
    byChannel: { channel: string; platformLabel: string | null; net: string | null; share: string | null; contributionMargin: string | null; returnRate: string | null }[];
  };
  accounts: { account: string; channel: string | null; platformLabel: string | null; net: string | null; share: string | null; material: boolean; owner: 'COMPANY' | 'PERSONAL' | 'UNSTATED'; ownerLabel: string; source: Source | null }[];
  materialShare: string;
  unitEconomics: {
    cohortValue: { horizon: number; cohorts: string[]; ordersPerCustomer: string; from: string; to: string; netOrderValue: string | null; grossOrderValue: string | null; contributionMargin: string | null; ltvContribution: string | null; ltvGross: string | null } | null;
    paid: { from: string; to: string; missing: string[]; spend: string | null; newCustomers: string; cac: string | null } | null;
    ltvToCac: string | null;
  };
  claims: { title: string; status: 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED'; statement: string; rationale: string; source: Source | null }[];
  years: { year: string; net: string | null; returnRate: string | null; contributionMargin: string | null; newCustomers: string; marketing: string | null; cac: string | null }[];
  reconciliation: { tolerance: string; years: { year: string; exportsNet: string | null; pnlRevenue: string | null; difference: string; relative: string | null; accounts: string[]; reconciles: boolean | null }[] };
  inventory: {
    asOf: string;
    lots: number;
    value: string | null;
    agedValue: string | null;
    agedShare: string | null;
    agedDays: number;
    bands: { key: string; label: string; value: string; lots: number }[];
    agedLots: { evidenceId: string; sku: string; location: string; units: string; value: string | null; receivedOn: string; ageDays: number }[];
    agedLotsTotal: number;
  } | null;
  agedLotsShown: number;
  trend: {
    version: string;
    partialYears: string[];
    conventions: string[];
    years: { year: string; basis: 'STATED' | 'ROLLED_UP'; revenue: string; revenueGrowth: string | null; grossMargin: string | null; operatingMargin: string | null; ratios: { key: string; label: string; amount: string; ratio: string | null }[]; lines: number; files: { uploadId: string; fileName: string }[] }[];
  };
}

const grouped = (value: string | null) => {
  if (value === null) return '—';
  const negative = value.startsWith('-');
  const [whole = '', fraction] = value.replace('-', '').split('.');
  return `${negative ? '−' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction && /[1-9]/.test(fraction) ? `.${fraction.slice(0, 2)}` : ''}`;
};
const CLAIM_BADGE = { VERIFIED: 'reviewed', CONTRADICTED: 'danger', UNVERIFIED: 'draft' } as const;
const outcomeMessage = (outcome: string | undefined, t: I18n): Record<string, string> => {
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  if (checks) return { [checks[0]]: t.plural(Number(checks[1]), t.m.ecommerce.checksRan) };
  return {};
};

/**
 * E-commerce and DTC (T-164): channel economics, cohort value and platform dependence — revenue by
 * channel and account recomputed from the exports and reconciled to the P&L, lifetime value on a
 * contribution basis against the deck, who each platform account is registered to, stock age, and
 * acquisition cost and contribution across every imported year. Read-only; the checks run into
 * Findings. Exports and documents only; the buyer's own side.
 */
export default async function EcommercePage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.ecommerce;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const result = await apiGet<EcommerceView>(`/v1/deals/${dealId}/ecommerce`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const cite = (source: Source) => (
    <Link className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
      {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
    </Link>
  );
  const trailing = view.channels.trailing;
  const value = view.unitEconomics.cohortValue;
  const paid = view.unitEconomics.paid;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.channels.title} accent="indigo">
        {!trailing ? (
          <p className="text-muted-foreground">{c.channels.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Figure label={t.fill(c.channels.net, { from: trailing.from, to: trailing.to })} value={money(trailing.net)} />
              <Figure label={c.channels.gross} value={money(trailing.gross)} />
              <Figure label={c.channels.contribution} value={percentOf(trailing.contributionMargin, 1)} />
              <Figure label={c.channels.returns} value={percentOf(trailing.returnRate, 1)} />
            </dl>
            <table className="w-full text-left">
              <caption className="sr-only">{c.channels.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.channels.channel}</th>
                  <th scope="col">{c.channels.type}</th>
                  <th scope="col" className="text-right">{c.channels.netSales}</th>
                  <th scope="col" className="text-right">{c.channels.share}</th>
                  <th scope="col" className="text-right">{c.channels.contributionMargin}</th>
                  <th scope="col" className="text-right">{c.channels.returnRate}</th>
                </tr>
              </thead>
              <tbody>
                {view.channels.byChannel.map((channel) => (
                  <tr key={channel.channel} className="border-t border-border">
                    <td>{channel.channel}</td>
                    <td>{channel.platformLabel ?? '—'}</td>
                    <td className="text-right" data-numeric>{money(channel.net)}</td>
                    <td className="text-right" data-numeric>{percentOf(channel.share, 1)}</td>
                    <td className="text-right" data-numeric>{percentOf(channel.contributionMargin, 1)}</td>
                    <td className="text-right" data-numeric>{percentOf(channel.returnRate, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-muted-foreground">
              {t.fill(c.channels.from, { rows: view.channels.orderRows, orders: grouped(trailing.orders), missing: trailing.missing.length ? t.fill(c.missingMonths, { months: trailing.missing.join(', ') }) : '' })}
            </p>
          </>
        )}
        {view.reconciliation.years.length ? (
          <ul className="flex flex-col gap-1">
            {view.reconciliation.years.map((year) => (
              <li key={year.year}>
                {year.reconciles ? <Badge variant="reviewed">{c.channels.reconciles}</Badge> : <Badge variant="danger">{c.channels.doesNotReconcile}</Badge>}{' '}
                {t.fill(c.channels.reconciliation, { year: year.year, pnl: money(year.pnlRevenue), accounts: year.accounts.join(', '), exports: money(year.exportsNet) })}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{c.channels.noReconciliation}</p>
        )}
      </Section>

      <Section title={c.accounts.title} accent="violet">
        <p className="text-muted-foreground">{t.fill(c.accounts.body, { share: percentOf(view.materialShare, 0) })}</p>
        {view.accounts.length === 0 ? (
          <p className="text-muted-foreground">{c.accounts.none}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.accounts.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.accounts.account}</th>
                <th scope="col" className="text-right">{c.accounts.shareOfNet}</th>
                <th scope="col">{c.accounts.registeredTo}</th>
              </tr>
            </thead>
            <tbody>
              {view.accounts.map((account) => (
                <tr key={account.account} className="border-t border-border align-top">
                  <td>
                    {account.channel ?? c.accounts.notInExport} <span className="text-xs text-muted-foreground">{account.account}</span>
                  </td>
                  <td className="text-right" data-numeric>{percentOf(account.share, 1)}</td>
                  <td>
                    {account.owner === 'PERSONAL' ? <Badge variant={account.material ? 'danger' : 'draft'}>{account.ownerLabel}</Badge> : account.owner === 'UNSTATED' ? <span className="text-muted-foreground">{account.ownerLabel}</span> : account.ownerLabel}{' '}
                    {account.source ? <span className="text-xs">({cite(account.source)})</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={c.cohort.title} accent="cobalt">
        {value ? (
          <dl className="grid gap-3 sm:grid-cols-4">
            <Figure label={t.fill(c.cohort.ordersPerCustomer, { horizon: value.horizon })} value={grouped(value.ordersPerCustomer)} />
            <Figure label={c.cohort.contribution} value={percentOf(value.contributionMargin, 1)} />
            <Figure label={t.fill(c.cohort.ltv, { horizon: value.horizon })} value={money(value.ltvContribution)} />
            <Figure label={c.cohort.ltvGross} value={money(value.ltvGross)} />
          </dl>
        ) : (
          <p className="text-muted-foreground">{c.cohort.none}</p>
        )}
        {value ? (
          <p className="text-muted-foreground">
            {t.fill(c.cohort.from, { count: value.cohorts.length, horizon: value.horizon, cohorts: value.cohorts.join(', '), from: value.from, to: value.to, net: money(value.netOrderValue), gross: money(value.grossOrderValue) })}
          </p>
        ) : null}
        {paid ? (
          <p>
            {t.fill(c.cohort.paid, { cac: money(paid.cac), spend: money(paid.spend), customers: grouped(paid.newCustomers), from: paid.from, to: paid.to, ltvToCac: view.unitEconomics.ltvToCac ? t.fill(c.cohort.ltvToCac, { ratio: view.unitEconomics.ltvToCac }) : '' })}
            {paid.missing.length ? t.fill(c.missingMonths, { months: paid.missing.join(', ') }) : ''}
          </p>
        ) : (
          <p className="text-muted-foreground">{c.cohort.noAds}</p>
        )}
        {view.claims.length === 0 ? (
          <p className="text-muted-foreground">{c.cohort.noClaims}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.claims.map((claim) => (
              <li key={claim.title} className="rounded-lg border border-border p-3">
                <p>
                  <Badge variant={CLAIM_BADGE[claim.status]}>{c.cohort.status[claim.status]}</Badge> “{claim.statement}” {claim.source ? <>({cite(claim.source)})</> : null}
                </p>
                <p className="text-muted-foreground">{claim.rationale}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={c.years.title} accent="teal">
        {view.years.length === 0 ? (
          <p className="text-muted-foreground">{c.years.none}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.years.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.years.year}</th>
                <th scope="col" className="text-right">{c.years.net}</th>
                <th scope="col" className="text-right">{c.years.returnRate}</th>
                <th scope="col" className="text-right">{c.years.contribution}</th>
                <th scope="col" className="text-right">{c.years.newCustomers}</th>
                <th scope="col" className="text-right">{c.years.advertising}</th>
                <th scope="col" className="text-right">{c.years.cac}</th>
              </tr>
            </thead>
            <tbody>
              {view.years.map((year) => (
                <tr key={year.year} className="border-t border-border">
                  <td>{year.year}</td>
                  <td className="text-right" data-numeric>{money(year.net)}</td>
                  <td className="text-right" data-numeric>{percentOf(year.returnRate, 1)}</td>
                  <td className="text-right" data-numeric>{percentOf(year.contributionMargin, 1)}</td>
                  <td className="text-right" data-numeric>{grouped(year.newCustomers)}</td>
                  <td className="text-right" data-numeric>{money(year.marketing)}</td>
                  <td className="text-right" data-numeric>{money(year.cac)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {view.years.some((year) => year.cac === null) ? <p className="text-muted-foreground">{c.years.needsPnl}</p> : null}
      </Section>

      <Section title={c.stock.title} accent="slate">
        {!view.inventory ? (
          <p className="text-muted-foreground">{c.stock.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-3">
              <Figure label={t.fill(c.stock.atCost, { date: view.inventory.asOf })} value={money(view.inventory.value)} />
              <Figure label={t.fill(c.stock.older, { days: view.inventory.agedDays })} value={money(view.inventory.agedValue)} />
              <Figure label={c.stock.agedShare} value={percentOf(view.inventory.agedShare, 1)} />
            </dl>
            <p className="text-muted-foreground">
              {t.fill(c.stock.summary, { lots: view.inventory.lots, bands: view.inventory.bands.map((band) => t.fill(c.stock.band, { label: band.label, value: money(band.value), lots: band.lots })).join(', ') })}
            </p>
            {view.inventory.agedLots.length ? (
              <table className="w-full text-left">
                <caption className="sr-only">{t.fill(c.stock.caption, { shown: view.agedLotsShown })}</caption>
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th scope="col">{c.stock.sku}</th>
                    <th scope="col">{c.stock.location}</th>
                    <th scope="col" className="text-right">{c.stock.units}</th>
                    <th scope="col" className="text-right">{c.stock.value}</th>
                    <th scope="col">{c.stock.received}</th>
                    <th scope="col" className="text-right">{c.stock.days}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.inventory.agedLots.map((lot) => (
                    <tr key={lot.evidenceId} className="border-t border-border">
                      <td>{lot.sku}</td>
                      <td>{lot.location || '—'}</td>
                      <td className="text-right" data-numeric>{grouped(lot.units)}</td>
                      <td className="text-right" data-numeric>{money(lot.value)}</td>
                      <td>{lot.receivedOn}</td>
                      <td className="text-right" data-numeric>{lot.ageDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {view.inventory.agedLotsTotal > view.inventory.agedLots.length ? <p className="text-muted-foreground">{t.fill(c.stock.showing, { shown: view.inventory.agedLots.length, total: view.inventory.agedLotsTotal })}</p> : null}
          </>
        )}
      </Section>

      <Section title={c.pnl.title} accent="plum">
        {view.trend.years.length === 0 ? (
          <p className="text-muted-foreground">{c.pnl.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.pnl.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.pnl.year}</th>
                  <th scope="col" className="text-right">{c.pnl.revenue}</th>
                  <th scope="col" className="text-right">{c.pnl.growth}</th>
                  <th scope="col" className="text-right">{c.pnl.grossMargin}</th>
                  <th scope="col" className="text-right">{c.pnl.operatingMargin}</th>
                  {view.trend.years[0]?.ratios.map((ratio) => (
                    <th key={ratio.key} scope="col" className="text-right">
                      {t.fill(c.pnl.ratio, { label: ratio.label })}
                    </th>
                  ))}
                  <th scope="col">{c.pnl.from}</th>
                </tr>
              </thead>
              <tbody>
                {view.trend.years.map((year) => (
                  <tr key={year.year} className="border-t border-border">
                    <td>{year.year}</td>
                    <td className="text-right" data-numeric>{money(year.revenue)}</td>
                    <td className="text-right" data-numeric>{percentOf(year.revenueGrowth, 1)}</td>
                    <td className="text-right" data-numeric>{percentOf(year.grossMargin, 1)}</td>
                    <td className="text-right" data-numeric>{percentOf(year.operatingMargin, 1)}</td>
                    {year.ratios.map((ratio) => (
                      <td key={ratio.key} className="text-right" data-numeric>{percentOf(ratio.ratio, 1)}</td>
                    ))}
                    <td className="text-xs text-muted-foreground">
                      {t.fill(c.pnl.rows, { rows: year.lines, files: year.files.map((file) => file.fileName).join(', ') || c.pnl.noFile })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {view.trend.years.length === 1 ? <p className="text-muted-foreground">{c.pnl.oneYear}</p> : null}
            {view.trend.partialYears.length ? <p className="text-muted-foreground">{t.fill(c.pnl.partial, { years: view.trend.partialYears.join(', ') })}</p> : null}
          </>
        )}
        <Conventions label={c.conventions} items={[...view.conventions, ...view.trend.conventions]} />
      </Section>

      {view.canRunChecks ? (
        <Section title={c.checks.title} accent="moss">
          <p className="text-muted-foreground">
            {c.checks.body}
          </p>
          <form action={runChecks.bind(null, dealId)}>
            <Button type="submit">{c.checks.run}</Button>
          </form>
        </Section>
      ) : null}
    </div>
  );
}

function Section({ title, accent, children }: { title: string; accent: SectionAccent; children: ReactNode }) {
  return (
    <Card accent={accent}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-navy/10 p-3">
      <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{label}</dt>
      <dd className="text-xl font-extrabold tracking-tight" data-numeric>
        {value}
      </dd>
    </div>
  );
}

function Conventions({ items, label }: { items: readonly string[]; label: string }) {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">{label}</summary>
      <ul className="mt-1 list-disc pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  );
}
