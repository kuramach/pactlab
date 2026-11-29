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
interface Period {
  label: string;
  from: string;
  to: string;
  missing: string[];
  claims: string;
  denied: string;
  billed: string | null;
  collected: string | null;
  denialRate: string | null;
  collectionRate: string | null;
  daysInAr: string | null;
  rows: number;
  byClass: { payerClass: string; label: string; collected: string | null; share: string | null; claimShare: string | null; yieldPerClaim: string | null }[];
}
type CredentialState = 'EXPIRED' | 'NEAR_EXPIRY' | 'PENDING' | 'ACTIVE' | 'NO_EXPIRY';
interface HealthcareView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canRunChecks: boolean;
  analysisDate: string | null;
  collections: { remittanceRows: number; payers: number; trailing: Period | null; years: Period[]; partialYears: string[] };
  claims: { title: string; status: 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED'; statement: string; rationale: string; source: Source | null }[];
  clinicians: { from: string; to: string; missing: string[]; total: string | null; threshold: string; count: number; shown: number; items: { providerRef: string; collected: string | null; share: string | null; covenant: Source | null }[] } | null;
  credentials: {
    nearExpiryDays: number;
    total: number;
    active: number;
    exceptions: { evidenceId: string; providerRef: string; credentialRef: string; kindLabel: string; jurisdiction: string; issuer: string; registerStatus: string; registerExpiresOn: string | null; expiresOn: string | null; state: CredentialState; registerDiffers: boolean; collectedAfter: { months: number; collected: string | null } | null; source: Source | null }[];
    unlicensed: string[];
  };
  contracts: { windowDays: number; registerRows: number; payers: { payer: string; payerClass: string; collected: string | null; share: string | null; contractId: string | null; expiresOn: string | null; autoRenews: boolean | null; state: 'EXPIRED' | 'EXPIRING' | 'CURRENT' | 'RENEWS' | 'NO_EXPIRY' | 'MISSING'; daysToExpiry: number | null }[] };
  compliance: { codingAuditStaleDays: number; kinds: { kind: string; label: string; present: boolean; documents: { documentId: string; documentName: string | null; date: string | null; recognisedBy: 'HEADING' | 'CATEGORY'; source: Source | null }[] }[] };
  reconciliation: { tolerance: string; years: { year: string; collected: string | null; pnlPatientRevenue: string | null; difference: string; relative: string | null; accounts: string[]; reconciles: boolean | null }[] };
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
  if (checks) return { [checks[0]]: t.plural(Number(checks[1]), t.m.healthcare.checksRan) };
  return {};
};

/**
 * Healthcare services (T-160): multi-site provider diligence — collections, denials, days in AR and the
 * payer mix recomputed from the remittance export, the deck's claims against them, every clinician's
 * licences, clinician concentration against the non-compete schedule, the payer contract register,
 * compliance evidence as present or absent, and the P&L across every imported year. Read-only; the
 * checks run into Findings. Documents, dates and arithmetic only; the buyer's own side.
 */
export default async function HealthcarePage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.healthcare;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const result = await apiGet<HealthcareView>(`/v1/deals/${dealId}/healthcare`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const cite = (source: Source) => (
    <Link className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
      {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
    </Link>
  );
  const trailing = view.collections.trailing;
  const latestYear = view.collections.years.at(-1);

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.collections.title} accent="indigo">
        {!trailing ? (
          <p className="text-muted-foreground">{c.collections.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Figure label={t.fill(c.collections.collected, { from: trailing.from, to: trailing.to })} value={money(trailing.collected)} />
              <Figure label={c.collections.collectionRate} value={percentOf(trailing.collectionRate, 1)} />
              <Figure label={c.collections.denialRate} value={percentOf(trailing.denialRate, 1)} />
              <Figure label={c.collections.daysInAr} value={trailing.daysInAr ?? '—'} />
            </dl>
            <p className="text-muted-foreground">
              {t.fill(c.collections.from, { rows: view.collections.remittanceRows, payers: view.collections.payers, missing: trailing.missing.length ? t.fill(c.collections.missing, { months: trailing.missing.join(', ') }) : '' })}
            </p>
            {view.collections.years.length ? (
              <table className="w-full text-left">
                <caption className="sr-only">{c.collections.caption}</caption>
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th scope="col">{c.collections.year}</th>
                    <th scope="col" className="text-right">{c.collections.billed}</th>
                    <th scope="col" className="text-right">{c.collections.collectedColumn}</th>
                    <th scope="col" className="text-right">{c.collections.claims}</th>
                    <th scope="col" className="text-right">{c.collections.denied}</th>
                    <th scope="col" className="text-right">{c.collections.denialRate}</th>
                    <th scope="col" className="text-right">{c.collections.daysAtYearEnd}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.collections.years.map((year) => (
                    <tr key={year.label} className="border-t border-border">
                      <td>{year.label}</td>
                      <td className="text-right" data-numeric>{money(year.billed)}</td>
                      <td className="text-right" data-numeric>{money(year.collected)}</td>
                      <td className="text-right" data-numeric>{grouped(year.claims)}</td>
                      <td className="text-right" data-numeric>{grouped(year.denied)}</td>
                      <td className="text-right" data-numeric>{percentOf(year.denialRate, 1)}</td>
                      <td className="text-right" data-numeric>{year.daysInAr ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {view.collections.partialYears.length ? <p className="text-muted-foreground">{t.fill(c.collections.partial, { years: view.collections.partialYears.join(', ') })}</p> : null}
          </>
        )}
      </Section>

      <Section title={c.mix.title} accent="cobalt">
        {view.collections.years.length === 0 ? (
          <p className="text-muted-foreground">{c.mix.none}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.mix.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.mix.payerClass}</th>
                {view.collections.years.map((year) => (
                  <th key={year.label} scope="col" className="text-right">
                    {t.fill(c.mix.claimShare, { year: year.label })}
                  </th>
                ))}
                <th scope="col" className="text-right">{t.fill(c.mix.collectionShare, { year: latestYear?.label ?? '' })}</th>
                <th scope="col" className="text-right">{t.fill(c.mix.perClaim, { year: latestYear?.label ?? '' })}</th>
              </tr>
            </thead>
            <tbody>
              {(latestYear?.byClass ?? []).map((entry) => (
                <tr key={entry.payerClass} className="border-t border-border">
                  <td>{entry.label}</td>
                  {view.collections.years.map((year) => (
                    <td key={year.label} className="text-right" data-numeric>
                      {percentOf(year.byClass.find((other) => other.payerClass === entry.payerClass)?.claimShare ?? null, 1)}
                    </td>
                  ))}
                  <td className="text-right" data-numeric>{percentOf(entry.share, 1)}</td>
                  <td className="text-right" data-numeric>{money(entry.yieldPerClaim)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={c.claims.title} accent="teal">
        {view.claims.length === 0 ? (
          <p className="text-muted-foreground">{c.claims.none}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.claims.map((claim) => (
              <li key={claim.title} className="rounded-lg border border-border p-3">
                <p>
                  <Badge variant={CLAIM_BADGE[claim.status]}>{c.claims.status[claim.status]}</Badge> “{claim.statement}” {claim.source ? <>({cite(claim.source)})</> : null}
                </p>
                <p className="text-muted-foreground">{claim.rationale}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={c.credentials.title} accent="violet">
        <p className="text-muted-foreground">
          {t.fill(c.credentials.status, { date: view.analysisDate ?? c.credentials.noDate, days: view.credentials.nearExpiryDays, active: view.credentials.active, total: view.credentials.total })}
        </p>
        {view.credentials.total === 0 ? <p className="text-muted-foreground">{c.credentials.none}</p> : null}
        {view.credentials.exceptions.length ? (
          <table className="w-full text-left">
            <caption className="sr-only">{c.credentials.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.credentials.clinician}</th>
                <th scope="col">{c.credentials.credential}</th>
                <th scope="col">{c.credentials.register}</th>
                <th scope="col">{c.credentials.expires}</th>
                <th scope="col">{c.credentials.statusColumn}</th>
                <th scope="col" className="text-right">{c.credentials.collectedAfter}</th>
              </tr>
            </thead>
            <tbody>
              {view.credentials.exceptions.map((entry) => (
                <tr key={entry.evidenceId} className="border-t border-border align-top">
                  <td>{entry.providerRef}</td>
                  <td>
                    {entry.jurisdiction} {entry.kindLabel.toLowerCase()} <span className="block text-xs text-muted-foreground">{entry.issuer}</span>
                  </td>
                  <td>
                    {entry.registerStatus}
                    {entry.registerExpiresOn ? t.fill(c.credentials.registerTo, { date: entry.registerExpiresOn }) : ''}
                  </td>
                  <td>
                    {entry.expiresOn ?? '—'} {entry.source ? <span className="text-xs">({cite(entry.source)})</span> : null}
                    {entry.registerDiffers ? <span className="block text-xs text-muted-foreground">{c.credentials.differs}</span> : null}
                  </td>
                  <td>{entry.state === 'EXPIRED' ? <Badge variant="danger">{c.credentials.states[entry.state]}</Badge> : <Badge variant="draft">{c.credentials.states[entry.state]}</Badge>}</td>
                  <td className="text-right" data-numeric>
                    {entry.collectedAfter ? t.fill(entry.collectedAfter.months === 1 ? c.credentials.over : c.credentials.overOther, { amount: money(entry.collectedAfter.collected), count: entry.collectedAfter.months }) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : view.credentials.total ? (
          <p className="text-muted-foreground">{c.credentials.allActive}</p>
        ) : null}
        {view.credentials.unlicensed.length ? <p>{t.fill(c.credentials.unlicensed, { list: view.credentials.unlicensed.join(', ') })}</p> : null}
      </Section>

      <Section title={c.clinicians.title} accent="plum">
        {!view.clinicians ? (
          <p className="text-muted-foreground">{c.clinicians.none}</p>
        ) : (
          <>
            <p className="text-muted-foreground">
              {t.fill(c.clinicians.body, { total: money(view.clinicians.total), from: view.clinicians.from, to: view.clinicians.to, threshold: percentOf(view.clinicians.threshold, 0) })}
              {view.clinicians.count > view.clinicians.shown ? t.fill(c.clinicians.largest, { shown: view.clinicians.shown, count: view.clinicians.count }) : ''}
            </p>
            <table className="w-full text-left">
              <caption className="sr-only">{c.clinicians.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.clinicians.clinician}</th>
                  <th scope="col" className="text-right">{c.clinicians.collected}</th>
                  <th scope="col" className="text-right">{c.clinicians.share}</th>
                  <th scope="col">{c.clinicians.covenant}</th>
                </tr>
              </thead>
              <tbody>
                {view.clinicians.items.map((item) => (
                  <tr key={item.providerRef} className="border-t border-border">
                    <td>{item.providerRef}</td>
                    <td className="text-right" data-numeric>{money(item.collected)}</td>
                    <td className="text-right" data-numeric>{percentOf(item.share, 1)}</td>
                    <td>{item.covenant ? cite(item.covenant) : <span className="text-muted-foreground">{c.clinicians.noCovenant}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Section>

      <Section title={c.contracts.title} accent="bronze">
        {view.contracts.registerRows === 0 ? (
          <p className="text-muted-foreground">{c.contracts.none}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.contracts.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.contracts.payer}</th>
                <th scope="col" className="text-right">{c.contracts.share}</th>
                <th scope="col">{c.contracts.contract}</th>
                <th scope="col">{c.contracts.ends}</th>
                <th scope="col">{c.contracts.status}</th>
              </tr>
            </thead>
            <tbody>
              {view.contracts.payers.map((payer) => (
                <tr key={payer.payer} className="border-t border-border">
                  <td>{payer.payer}</td>
                  <td className="text-right" data-numeric>{percentOf(payer.share, 1)}</td>
                  <td>{payer.contractId ?? '—'}</td>
                  <td>{payer.expiresOn ?? '—'}</td>
                  <td>{payer.state === 'EXPIRED' || payer.state === 'MISSING' ? <Badge variant="danger">{c.contracts.states[payer.state]}</Badge> : payer.state === 'EXPIRING' ? <Badge variant="draft">{c.contracts.states[payer.state]}</Badge> : c.contracts.states[payer.state]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-xs text-muted-foreground">{t.fill(c.contracts.note, { days: view.contracts.windowDays })}</p>
      </Section>

      <Section title={c.compliance.title} accent="slate">
        <ul className="flex flex-col gap-2">
          {view.compliance.kinds.map((entry) => (
            <li key={entry.kind}>
              {entry.present ? <Badge variant="evidence">{c.compliance.onFile}</Badge> : <Badge variant="danger">{c.compliance.notInEvidence}</Badge>} <strong>{entry.label}</strong>
              {entry.documents.length ? (
                <ul className="ml-5 list-disc text-muted-foreground">
                  {entry.documents.map((document) => (
                    <li key={document.documentId}>
                      {document.source ? cite(document.source) : (document.documentName ?? c.document)}
                      {document.date ? t.fill(c.compliance.dated, { date: document.date }) : ''}
                      {document.recognisedBy === 'CATEGORY' ? c.compliance.filedUnder : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-muted-foreground">{c.compliance.absent}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">{t.fill(c.compliance.note, { days: view.compliance.codingAuditStaleDays })}</p>
      </Section>

      <Section title={c.pnl.title} accent="moss">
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
                {year.reconciles ? <Badge variant="reviewed">{c.pnl.reconciles}</Badge> : <Badge variant="danger">{c.pnl.doesNotReconcile}</Badge>}{' '}
                {t.fill(c.pnl.reconciliation, { year: year.year, pnl: money(year.pnlPatientRevenue), accounts: year.accounts.join(', '), collected: money(year.collected) })}
              </li>
            ))}
          </ul>
        ) : null}
        <Conventions label={c.conventions} items={view.trend.conventions} />
      </Section>

      {view.canRunChecks ? (
        <Section title={c.checks.title} accent="indigo">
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
