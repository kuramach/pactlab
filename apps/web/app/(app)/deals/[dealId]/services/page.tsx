import { Badge, Button, Card, CardContent, CardHeader, CardTitle, type SectionAccent } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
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
interface Share {
  key: string;
  billed: string | null;
  share: string | null;
  rows: number;
}
interface ServicesView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canRunChecks: boolean;
  conventions: string[];
  fees: {
    latestMonth: string | null;
    billingRows: number;
    trailing: { from: string; to: string; missing: string[]; billed: string | null; standard: string | null; collected: string | null; hoursWorked: string; hoursBilled: string; realization: string | null; collection: string | null } | null;
    utilization: { from: string; to: string; months: number; available: string; billable: string; rate: string | null } | null;
    recurringShare: string | null;
    byEngagement: (Share & { label: string })[];
  };
  clients: Share[];
  clientsTotal: number;
  feeEarners: Share[];
  feeEarnersTotal: number;
  sharesShown: number;
  claims: { title: string; status: 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED'; statement: string; rationale: string; source: Source | null }[];
  partners: (Share & { clients: number; rainmaker: boolean; coverage: 'COVERED' | 'STATED_NONE' | 'NOT_IN_EVIDENCE'; coverageLabel: string; source: Source | null })[];
  partnerBasis: 'RELATIONSHIP_PARTNER' | 'FEE_EARNER';
  rainmakerShare: string;
  documentsRead: boolean;
  years: { year: string; billed: string | null; standard: string | null; realization: string | null; collection: string | null }[];
  reconciliation: { tolerance: string; years: { year: string; exportsBilled: string | null; pnlRevenue: string | null; difference: string; relative: string | null; accounts: string[]; reconciles: boolean | null }[] };
  ageing: { ledger: string; label: string; years: { year: string; asOf: string; total: string; over90: string; over90Share: string | null; bands: { band: string; label: string; amount: string }[] }[] }[];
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
const outcomeMessage = (t: I18n, outcome: string | undefined): Record<string, string> => {
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  return checks ? { [checks[0]]: t.plural(Number(checks[1]), t.m.services.checksRan) } : {};
};

/**
 * IT and professional services (T-167): utilization, realization and the people the fees depend on —
 * fees, realization and collection from the time-and-billing export, reconciled to the P&L by year; fees
 * by client, fee-earner and partner book against the deck's ceilings; the recurring split; WIP and debtor
 * ageing by year; the covenant register against each rainmaker; and the P&L across every imported year.
 * Read-only; the checks run into Findings. Documents and arithmetic only, fee-earners by pseudonymous
 * reference; the buyer's own side.
 */
export default async function ServicesPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.services;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const result = await apiGet<ServicesView>(`/v1/deals/${dealId}/services`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const cite = (source: Source) => (
    <Link className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
      {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
    </Link>
  );
  const trailing = view.fees.trailing;
  const usage = view.fees.utilization;
  const shareTable = (caption: string, heading: string, rows: Share[], total: number) => (
    <>
      <table className="w-full text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col">{heading}</th>
            <th scope="col" className="text-right">{c.fees.feesBilledShort}</th>
            <th scope="col" className="text-right">{c.concentration.share}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-t border-border">
              <td>{row.key}</td>
              <td className="text-right" data-numeric>{money(row.billed)}</td>
              <td className="text-right" data-numeric>{percentOf(row.share, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {total > rows.length ? <p className="text-muted-foreground">{t.fill(c.concentration.showing, { count: rows.length, total })}</p> : null}
    </>
  );

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(t, outcome)} t={t} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.fees.title} accent="indigo">
        {!trailing ? (
          <p className="text-muted-foreground">{c.fees.noExport}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Figure label={t.fill(c.fees.feesBilled, { from: trailing.from, to: trailing.to })} value={money(trailing.billed)} />
              <Figure label={c.fees.realization} value={percentOf(trailing.realization, 1)} />
              <Figure label={c.fees.collection} value={percentOf(trailing.collection, 1)} />
              <Figure label={c.fees.utilization} value={usage ? percentOf(usage.rate, 1) : '—'} />
            </dl>
            <p className="text-muted-foreground">
              {t.fill(c.fees.from, { rows: view.fees.billingRows, worked: grouped(trailing.hoursWorked), billed: grouped(trailing.hoursBilled), standard: money(trailing.standard) })}
              {trailing.missing.length ? t.fill(c.fees.missingMonths, { months: trailing.missing.join(', ') }) : ''}
              {usage ? t.fill(c.fees.utilizationLine, { billable: grouped(usage.billable), available: grouped(usage.available), from: usage.from, to: usage.to }) : c.fees.noTimesheets}
            </p>
          </>
        )}
        {view.years.length === 0 ? (
          <p className="text-muted-foreground">{c.fees.noYear}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.fees.byYearCaption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.fees.year}</th>
                <th scope="col" className="text-right">{c.fees.feesBilledShort}</th>
                <th scope="col" className="text-right">{c.fees.standardValue}</th>
                <th scope="col" className="text-right">{c.fees.realizationShort}</th>
                <th scope="col" className="text-right">{c.fees.collectionShort}</th>
              </tr>
            </thead>
            <tbody>
              {view.years.map((year) => (
                <tr key={year.year} className="border-t border-border">
                  <td>{year.year}</td>
                  <td className="text-right" data-numeric>{money(year.billed)}</td>
                  <td className="text-right" data-numeric>{money(year.standard)}</td>
                  <td className="text-right" data-numeric>{percentOf(year.realization, 1)}</td>
                  <td className="text-right" data-numeric>{percentOf(year.collection, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {view.reconciliation.years.length ? (
          <ul className="flex flex-col gap-1">
            {view.reconciliation.years.map((year) => (
              <li key={year.year}>
                {year.reconciles ? <Badge variant="reviewed">{c.fees.reconciles}</Badge> : <Badge variant="danger">{c.fees.doesNotReconcile}</Badge>} {t.fill(c.fees.reconcileLine, { year: year.year, pnl: money(year.pnlRevenue), accounts: year.accounts.join(', '), exports: money(year.exportsBilled) })}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{c.fees.noReconcile}</p>
        )}
      </Section>

      <Section title={c.concentration.title} accent="violet">
        {view.clients.length === 0 ? (
          <p className="text-muted-foreground">{c.concentration.none}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">{shareTable(c.concentration.clientCaption, c.concentration.client, view.clients, view.clientsTotal)}</div>
            <div className="flex flex-col gap-2">{shareTable(c.concentration.earnerCaption, c.concentration.earner, view.feeEarners, view.feeEarnersTotal)}</div>
          </div>
        )}
        {view.claims.length === 0 ? (
          <p className="text-muted-foreground">{c.concentration.noClaims}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.claims.map((claim) => (
              <li key={claim.title} className="rounded-lg border border-border p-3">
                <p>
                  <Badge variant={CLAIM_BADGE[claim.status]}>{c.concentration.claimStatus[claim.status]}</Badge> “{claim.statement}” {claim.source ? <>({cite(claim.source)})</> : null}
                </p>
                <p className="text-muted-foreground">{claim.rationale}</p>
              </li>
            ))}
          </ul>
        )}
        {view.fees.byEngagement.length ? (
          <p>
            {c.concentration.recurring.split('{share}')[0]}
            <strong>{percentOf(view.fees.recurringShare, 1)}</strong>
            {t.fill(c.concentration.recurring.split('{share}')[1] ?? '', { entries: view.fees.byEngagement.map((entry) => `${entry.label} ${money(entry.billed)} (${percentOf(entry.share, 1)})`).join(', ') })}
          </p>
        ) : null}
      </Section>

      <Section title={c.rainmakers.title} accent="cobalt">
        <p className="text-muted-foreground">
          {view.partnerBasis === 'RELATIONSHIP_PARTNER' ? c.rainmakers.basisPartner : c.rainmakers.basisEarner} {t.fill(c.rainmakers.explainer, { share: percentOf(view.rainmakerShare, 0) })}
        </p>
        {!view.documentsRead ? <p className="text-muted-foreground">{c.rainmakers.noDocuments}</p> : null}
        {view.partners.length === 0 ? (
          <p className="text-muted-foreground">{c.rainmakers.none}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.rainmakers.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.rainmakers.reference}</th>
                <th scope="col" className="text-right">{c.rainmakers.clients}</th>
                <th scope="col" className="text-right">{c.rainmakers.shareOfFees}</th>
                <th scope="col">{c.rainmakers.covenant}</th>
              </tr>
            </thead>
            <tbody>
              {view.partners.map((partner) => (
                <tr key={partner.key} className="border-t border-border align-top">
                  <td>
                    {partner.key} {partner.rainmaker ? <Badge variant="draft">{c.rainmakers.revenueCarrying}</Badge> : null}
                  </td>
                  <td className="text-right" data-numeric>{partner.clients}</td>
                  <td className="text-right" data-numeric>{percentOf(partner.share, 1)}</td>
                  <td>
                    {partner.coverage === 'COVERED' ? partner.coverageLabel : <Badge variant={partner.rainmaker ? 'danger' : 'draft'}>{partner.coverageLabel}</Badge>} {partner.source ? <span className="text-xs">({cite(partner.source)})</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={c.ageing.title} accent="teal">
        {view.ageing.length === 0 ? (
          <p className="text-muted-foreground">{c.ageing.none}</p>
        ) : (
          view.ageing.map((ledger) => (
            <table key={ledger.ledger} className="w-full text-left">
              <caption className="text-left font-semibold">{ledger.label}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.ageing.report}</th>
                  {ledger.years[0]?.bands.map((band) => (
                    <th key={band.band} scope="col" className="text-right">
                      {band.label}
                    </th>
                  ))}
                  <th scope="col" className="text-right">{c.ageing.over90}</th>
                </tr>
              </thead>
              <tbody>
                {ledger.years.map((year) => (
                  <tr key={year.asOf} className="border-t border-border">
                    <td>{year.asOf}</td>
                    {year.bands.map((band) => (
                      <td key={band.band} className="text-right" data-numeric>{money(band.amount)}</td>
                    ))}
                    <td className="text-right" data-numeric>
                      {money(year.over90)} ({percentOf(year.over90Share, 1)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))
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
                  <th scope="col">{c.fees.year}</th>
                  <th scope="col" className="text-right">{c.pnl.revenue}</th>
                  <th scope="col" className="text-right">{c.pnl.growth}</th>
                  <th scope="col" className="text-right">{c.pnl.grossMargin}</th>
                  <th scope="col" className="text-right">{c.pnl.operatingMargin}</th>
                  {view.trend.years[0]?.ratios.map((ratio) => (
                    <th key={ratio.key} scope="col" className="text-right">
                      {t.fill(c.pnl.overRevenue, { label: ratio.label })}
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
        <Conventions label={c.howComputed} items={[...view.conventions, ...view.trend.conventions]} />
      </Section>

      {view.canRunChecks ? (
        <Section title={c.checks.title} accent="moss">
          <p className="text-muted-foreground">
            {c.checks.description}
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

function Conventions({ label, items }: { label: string; items: readonly string[] }) {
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
