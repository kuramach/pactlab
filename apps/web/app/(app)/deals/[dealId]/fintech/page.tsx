import { Badge, Button, Card, CardContent, CardHeader, CardTitle, type SectionAccent } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { runChecks } from './actions';
import { percentOf } from './format';
import { formatAmount } from '@pactlab/domain';

interface Source {
  documentId: string;
  documentName: string | null;
  pageNumber: number;
  quote: string;
}
interface Window {
  from: string;
  to: string;
  missing: string[];
  volume: string | null;
  transactions: string;
  netRevenue: string | null;
  takeRate: string | null;
  rows: number;
}
interface FintechView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canRunChecks: boolean;
  analysisDate: string | null;
  volume: { latestMonth: string | null; processors: string[]; processorRows: number; trailing: Window | null; prior: Window | null; growth: string | null };
  claims: { title: string; status: 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED'; statement: string; rationale: string; source: Source | null }[];
  thresholds: { measure: 'CHARGEBACK' | 'FRAUD'; basis: 'COUNT' | 'VOLUME'; limit: string; latestQuarter: string | null; latestRate: string | null; breached: boolean | null; source: Source }[];
  quarters: { quarter: string; volume: string | null; transactions: string; chargebacks: string; chargebackRate: string | null; fraudLosses: string | null; fraudRate: string | null }[];
  quartersShown: number;
  licences: { evidenceId: string; licenceId: string; kindLabel: string; jurisdiction: string; authority: string; registerStatus: string; registerExpiresOn: string | null; expiresOn: string | null; state: 'LAPSED' | 'NEAR_EXPIRY' | 'PENDING' | 'ACTIVE' | 'NO_EXPIRY'; registerDiffers: boolean; source: Source | null }[];
  nearExpiryDays: number;
  compliance: { kind: string; label: string; present: boolean; documents: { documentId: string; documentName: string | null; date: string | null; consentOrder: boolean; recognisedBy: 'HEADING' | 'CATEGORY'; source: Source | null }[] }[];
  reconciliation: { tolerance: string; years: { year: string; processorNetRevenue: string | null; pnlPaymentsRevenue: string | null; difference: string; relative: string | null; accounts: string[]; reconciles: boolean | null }[] };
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
  return checks ? { [checks[0]]: t.plural(Number(checks[1]), t.m.fintech.checksRan) } : {};
};

/**
 * Fintech (T-159): payments and lending economics checked against processor and licence evidence —
 * volume and take rate recomputed from the processor exports, the deck's claims against them, loss
 * rates against the thresholds the documents state, the licence and sponsor register, compliance
 * evidence as present or absent, and the P&L across every imported year. Read-only; the checks run
 * into Findings. Diligence support only; the buyer's own side.
 */
export default async function FintechPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.fintech;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const result = await apiGet<FintechView>(`/v1/deals/${dealId}/fintech`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const cite = (source: Source) => (
    <Link className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
      {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
    </Link>
  );
  const trailing = view.volume.trailing;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(t, outcome)} t={t} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.volume.title} accent="indigo">
        {!trailing ? (
          <p className="text-muted-foreground">{c.volume.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Figure label={t.fill(c.volume.tpv, { from: trailing.from, to: trailing.to })} value={money(trailing.volume)} />
              <Figure label={c.volume.growth} value={percentOf(view.volume.growth, 1)} />
              <Figure label={c.volume.netRevenue} value={money(trailing.netRevenue)} />
              <Figure label={c.volume.takeRate} value={percentOf(trailing.takeRate, 2)} />
            </dl>
            <p className="text-muted-foreground">
              {t.fill(c.volume.from, { rows: view.volume.processorRows, processors: view.volume.processors.join(', ') || c.volume.noProcessor, transactions: grouped(trailing.transactions) })}
              {trailing.missing.length ? t.fill(c.volume.missingMonths, { months: trailing.missing.join(', ') }) : ''}
            </p>
          </>
        )}
      </Section>

      <Section title={c.claims.title} accent="cobalt">
        {view.claims.length === 0 ? (
          <p className="text-muted-foreground">{c.claims.none}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.claims.map((claim) => (
              <li key={claim.title} className="rounded-lg border border-border p-3">
                <p>
                  <Badge variant={CLAIM_BADGE[claim.status]}>{c.claimStatus[claim.status]}</Badge> “{claim.statement}” {claim.source ? <>({cite(claim.source)})</> : null}
                </p>
                <p className="text-muted-foreground">{claim.rationale}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={c.losses.title} accent="teal">
        {view.thresholds.length ? (
          <ul className="flex flex-col gap-1">
            {view.thresholds.map((threshold) => (
              <li key={threshold.measure}>
                {threshold.breached ? <Badge variant="danger">{c.losses.breached}</Badge> : <Badge variant="reviewed">{c.losses.within}</Badge>}{' '}
                {t.fill(c.losses.line.split('{source}')[0] ?? '', { measure: c.losses.measures[threshold.measure], quarter: threshold.latestQuarter ?? '', rate: percentOf(threshold.latestRate, 2), limit: percentOf(threshold.limit, 2), basis: threshold.basis === 'COUNT' ? c.losses.byCount : c.losses.ofVolume })}
                {cite(threshold.source)}
                {c.losses.line.split('{source}')[1]}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{c.losses.none}</p>
        )}
        {view.quarters.length ? (
          <table className="w-full text-left">
            <caption className="sr-only">{t.fill(c.losses.caption, { count: view.quartersShown })}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.losses.quarter}</th>
                <th scope="col" className="text-right">{c.losses.volume}</th>
                <th scope="col" className="text-right">{c.losses.transactions}</th>
                <th scope="col" className="text-right">{c.losses.chargebacks}</th>
                <th scope="col" className="text-right">{c.losses.chargebackRate}</th>
                <th scope="col" className="text-right">{c.losses.fraudRate}</th>
              </tr>
            </thead>
            <tbody>
              {view.quarters.map((quarter) => (
                <tr key={quarter.quarter} className="border-t border-border">
                  <td>{quarter.quarter}</td>
                  <td className="text-right" data-numeric>{money(quarter.volume)}</td>
                  <td className="text-right" data-numeric>{grouped(quarter.transactions)}</td>
                  <td className="text-right" data-numeric>{grouped(quarter.chargebacks)}</td>
                  <td className="text-right" data-numeric>{percentOf(quarter.chargebackRate, 2)}</td>
                  <td className="text-right" data-numeric>{percentOf(quarter.fraudRate, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Section>

      <Section title={c.licences.title} accent="violet">
        <p className="text-muted-foreground">
          {t.fill(c.licences.status, { date: view.analysisDate ?? c.licences.noAnalysisDate, days: view.nearExpiryDays })}
        </p>
        {view.licences.length === 0 ? (
          <p className="text-muted-foreground">{c.licences.none}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.licences.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.licences.licence}</th>
                <th scope="col">{c.licences.issuedBy}</th>
                <th scope="col">{c.licences.register}</th>
                <th scope="col">{c.licences.expires}</th>
                <th scope="col">{c.licences.statusHeading}</th>
              </tr>
            </thead>
            <tbody>
              {view.licences.map((licence) => (
                <tr key={licence.evidenceId} className="border-t border-border align-top">
                  <td>
                    {licence.jurisdiction} {licence.kindLabel.toLowerCase()} <span className="text-xs text-muted-foreground">{licence.licenceId}</span>
                  </td>
                  <td>{licence.authority}</td>
                  <td>
                    {licence.registerStatus}
                    {licence.registerExpiresOn ? t.fill(c.licences.registerTo, { date: licence.registerExpiresOn }) : ''}
                  </td>
                  <td>
                    {licence.expiresOn ?? '—'} {licence.source ? <span className="text-xs">({cite(licence.source)})</span> : null}
                    {licence.registerDiffers ? <span className="block text-xs text-muted-foreground">{c.licences.registerDiffers}</span> : null}
                  </td>
                  <td>{licence.state === 'LAPSED' ? <Badge variant="danger">{c.licences.states[licence.state]}</Badge> : licence.state === 'NEAR_EXPIRY' ? <Badge variant="draft">{c.licences.states[licence.state]}</Badge> : c.licences.states[licence.state]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={c.compliance.title} accent="slate">
        <ul className="flex flex-col gap-2">
          {view.compliance.map((entry) => (
            <li key={entry.kind}>
              {entry.present ? <Badge variant="evidence">{c.compliance.onFile}</Badge> : <Badge variant="danger">{c.compliance.absentBadge}</Badge>} <strong>{entry.label}</strong>
              {entry.documents.length ? (
                <ul className="ml-5 list-disc text-muted-foreground">
                  {entry.documents.map((document) => (
                    <li key={document.documentId}>
                      {document.source ? cite(document.source) : (document.documentName ?? c.document)}
                      {document.date ? t.fill(c.compliance.dated, { date: document.date }) : ''}
                      {document.consentOrder ? c.compliance.consentOrder : ''}
                      {document.recognisedBy === 'CATEGORY' ? c.compliance.category : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-muted-foreground">{c.compliance.absent}</span>
              )}
            </li>
          ))}
        </ul>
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
                      <td key={ratio.key} className="text-right" data-numeric>{percentOf(ratio.ratio, 2)}</td>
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
        {view.reconciliation.years.length ? (
          <ul className="flex flex-col gap-1">
            {view.reconciliation.years.map((year) => (
              <li key={year.year}>
                {year.reconciles ? <Badge variant="reviewed">{c.pnl.reconciles}</Badge> : <Badge variant="danger">{c.pnl.doesNotReconcile}</Badge>} {t.fill(c.pnl.reconcileLine, { year: year.year, pnl: money(year.pnlPaymentsRevenue), accounts: year.accounts.join(', '), processor: money(year.processorNetRevenue) })}
              </li>
            ))}
          </ul>
        ) : null}
        <Conventions label={c.howComputed} items={view.trend.conventions} />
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
