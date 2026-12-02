import { Badge, Button, Card, CardContent, CardHeader, CardTitle, type SectionAccent, DataTable, THead, Tr, Th, TBody, Td } from '@pactlab/ui';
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
      <DataTable label={caption}>
        <THead>
          <Tr>
            <Th>{heading}</Th>
            <Th numeric>{c.fees.feesBilledShort}</Th>
            <Th numeric>{c.concentration.share}</Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map((row) => (
            <Tr key={row.key}>
              <Td>{row.key}</Td>
              <Td numeric>{money(row.billed)}</Td>
              <Td numeric>{percentOf(row.share, 1)}</Td>
            </Tr>
          ))}
        </TBody>
      </DataTable>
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
          <DataTable label={c.fees.byYearCaption}>
            <THead>
              <Tr>
                <Th>{c.fees.year}</Th>
                <Th numeric>{c.fees.feesBilledShort}</Th>
                <Th numeric>{c.fees.standardValue}</Th>
                <Th numeric>{c.fees.realizationShort}</Th>
                <Th numeric>{c.fees.collectionShort}</Th>
              </Tr>
            </THead>
            <TBody>
              {view.years.map((year) => (
                <Tr key={year.year}>
                  <Td>{year.year}</Td>
                  <Td numeric>{money(year.billed)}</Td>
                  <Td numeric>{money(year.standard)}</Td>
                  <Td numeric>{percentOf(year.realization, 1)}</Td>
                  <Td numeric>{percentOf(year.collection, 1)}</Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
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
          <DataTable label={c.rainmakers.caption}>
            <THead>
              <Tr>
                <Th>{c.rainmakers.reference}</Th>
                <Th numeric>{c.rainmakers.clients}</Th>
                <Th numeric>{c.rainmakers.shareOfFees}</Th>
                <Th>{c.rainmakers.covenant}</Th>
              </Tr>
            </THead>
            <TBody>
              {view.partners.map((partner) => (
                <Tr key={partner.key}>
                  <Td>
                    {partner.key} {partner.rainmaker ? <Badge variant="draft">{c.rainmakers.revenueCarrying}</Badge> : null}
                  </Td>
                  <Td numeric>{partner.clients}</Td>
                  <Td numeric>{percentOf(partner.share, 1)}</Td>
                  <Td>
                    {partner.coverage === 'COVERED' ? partner.coverageLabel : <Badge variant={partner.rainmaker ? 'danger' : 'draft'}>{partner.coverageLabel}</Badge>} {partner.source ? <span className="text-xs">({cite(partner.source)})</span> : null}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
        )}
      </Section>

      <Section title={c.ageing.title} accent="teal">
        {view.ageing.length === 0 ? (
          <p className="text-muted-foreground">{c.ageing.none}</p>
        ) : (
          view.ageing.map((ledger) => (
            <DataTable label={ledger.label} key={ledger.ledger}>
              <caption className="text-left font-semibold">{ledger.label}</caption>
              <THead>
                <Tr>
                  <Th>{c.ageing.report}</Th>
                  {ledger.years[0]?.bands.map((band) => (
                    <Th numeric key={band.band}>
                      {band.label}
                    </Th>
                  ))}
                  <Th numeric>{c.ageing.over90}</Th>
                </Tr>
              </THead>
              <TBody>
                {ledger.years.map((year) => (
                  <Tr key={year.asOf}>
                    <Td>{year.asOf}</Td>
                    {year.bands.map((band) => (
                      <Td numeric key={band.band}>{money(band.amount)}</Td>
                    ))}
                    <Td numeric>
                      {money(year.over90)} ({percentOf(year.over90Share, 1)})
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
          ))
        )}
      </Section>

      <Section title={c.pnl.title} accent="plum">
        {view.trend.years.length === 0 ? (
          <p className="text-muted-foreground">{c.pnl.none}</p>
        ) : (
          <>
            <DataTable label={c.pnl.caption}>
              <THead>
                <Tr>
                  <Th>{c.fees.year}</Th>
                  <Th numeric>{c.pnl.revenue}</Th>
                  <Th numeric>{c.pnl.growth}</Th>
                  <Th numeric>{c.pnl.grossMargin}</Th>
                  <Th numeric>{c.pnl.operatingMargin}</Th>
                  {view.trend.years[0]?.ratios.map((ratio) => (
                    <Th numeric key={ratio.key}>
                      {t.fill(c.pnl.overRevenue, { label: ratio.label })}
                    </Th>
                  ))}
                  <Th>{c.pnl.from}</Th>
                </Tr>
              </THead>
              <TBody>
                {view.trend.years.map((year) => (
                  <Tr key={year.year}>
                    <Td>{year.year}</Td>
                    <Td numeric>{money(year.revenue)}</Td>
                    <Td numeric>{percentOf(year.revenueGrowth, 1)}</Td>
                    <Td numeric>{percentOf(year.grossMargin, 1)}</Td>
                    <Td numeric>{percentOf(year.operatingMargin, 1)}</Td>
                    {year.ratios.map((ratio) => (
                      <Td numeric key={ratio.key}>{percentOf(ratio.ratio, 1)}</Td>
                    ))}
                    <Td className="text-muted-foreground">
                      {t.fill(c.pnl.rows, { rows: year.lines, files: year.files.map((file) => file.fileName).join(', ') || c.pnl.noFile })}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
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
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-foreground/10 p-3">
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
