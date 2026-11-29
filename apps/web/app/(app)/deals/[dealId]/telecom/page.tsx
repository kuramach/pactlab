import { Badge, Button, Card, CardContent, CardHeader, CardTitle, type SectionAccent } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { Slots } from '../../_lib/slots';
import { ApiState } from '../../_lib/states';
import { percentOf } from '../fintech/format';
import { runChecks } from './actions';

interface Source {
  documentId: string;
  documentName: string | null;
  pageNumber: number;
  quote: string;
}
type ClaimStatus = 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED' | 'WITHIN_TOLERANCE';
type AgreementState = 'ENDS_BEFORE_CLOSING' | 'ENDS_IN_WINDOW' | 'RENEWS' | 'ENDS_LATER' | 'NO_END';
interface TelecomView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canRunChecks: boolean;
  conventions: string[];
  documentsRead: boolean;
  subscribers: {
    latestMonth: string | null;
    movementRows: number;
    trailing: { from: string; to: string; missing: string[]; opening: string; adds: string; disconnects: string; closing: string; netAdditions: string; revenue: string | null; churn: string | null; arpu: string | null } | null;
    years: { year: string; closing: string; churn: string | null; arpu: string | null; revenue: string | null }[];
  };
  claims: { key: string; label: string; status: ClaimStatus; stated: string; annual: boolean; measured: string | null; source: Source | null }[];
  rights: {
    windowMonths: number;
    materialShare: string;
    from: { date: string; basis: 'EXPECTED_CLOSING' | 'ANALYSIS_DATE'; source: Source | null } | null;
    windowEnd: string | null;
    revenue: { from: string; to: string; total: string | null } | null;
    agreements: {
      agreementId: string;
      counterparty: string;
      kind: string;
      flow: string;
      annualValue: string | null;
      share: string | null;
      material: boolean;
      endsOn: string | null;
      registerEndsOn: string | null;
      endBasis: 'DOCUMENT' | 'REGISTER' | null;
      state: AgreementState;
      stateLabel: string;
      monthsAfter: number | null;
      renews: boolean | null;
      source: Source | null;
      renewalSource: Source | null;
    }[];
    agreementsTotal: number;
  };
  concentration: {
    threshold: string;
    streams: { stream: string; label: string; from: string; to: string; missing: string[]; total: string | null; counterparties: { counterparty: string; amount: string | null; share: string | null; rows: number }[]; counterpartiesTotal: number }[];
  };
  squeeze: { arpuFlat: boolean; years: { year: string; arpu: string | null; contentPerSubscriber: string | null; content: string | null; pnlRevenue: string | null; capex: string | null; capexIntensity: string | null }[] };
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
const CLAIM_BADGE = { VERIFIED: 'reviewed', CONTRADICTED: 'danger', UNVERIFIED: 'draft', WITHIN_TOLERANCE: 'draft' } as const;
const STATE_BADGE = { ENDS_BEFORE_CLOSING: 'danger', ENDS_IN_WINDOW: 'danger', RENEWS: 'reviewed', ENDS_LATER: 'reviewed', NO_END: 'draft' } as const;
const outcomeMessage = (outcome: string | undefined, t: I18n): Record<string, string> => {
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  if (checks) return { [checks[0]]: t.plural(Number(checks[1]), t.m.telecom.checksRan) };
  return {};
};

/**
 * Telecom and media (T-168): subscriber claims, rights windows and revenue concentration — subscribers,
 * churn and ARPU from the subscriber movements export against the deck's claims; the rights and carriage
 * register against the expected closing; advertising and affiliate revenue by counterparty; content cost
 * per subscriber and capex against ARPU; and the P&L across every imported year. Read-only; the checks run
 * into Findings. Documents, dates and arithmetic only; the buyer's own side.
 */
export default async function TelecomPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.telecom;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const result = await apiGet<TelecomView>(`/v1/deals/${dealId}/telecom`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : `${view.currency} ${grouped(value)}`);
  const cite = (source: Source) => (
    <Link className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
      {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
    </Link>
  );
  const claimFigure = (key: string, value: string | null) => (value === null ? '—' : key === 'SUBSCRIBERS' ? grouped(value) : key === 'CHURN' ? percentOf(value, 2) : money(value));
  const trailing = view.subscribers.trailing;
  const rights = view.rights;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.subscribers.title} accent="indigo">
        {!trailing ? (
          <p className="text-muted-foreground">{c.subscribers.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Figure label={t.fill(c.subscribers.closing, { date: trailing.to })} value={grouped(trailing.closing)} />
              <Figure label={c.subscribers.churn} value={percentOf(trailing.churn, 2)} />
              <Figure label={c.subscribers.arpu} value={money(trailing.arpu)} />
              <Figure label={c.subscribers.net} value={grouped(trailing.netAdditions)} />
            </dl>
            <p className="text-muted-foreground">
              {t.fill(c.subscribers.from, { rows: view.subscribers.movementRows, from: trailing.from, to: trailing.to, adds: grouped(trailing.adds), disconnects: grouped(trailing.disconnects), opening: grouped(trailing.opening), revenue: money(trailing.revenue), missing: trailing.missing.length ? t.fill(c.missingMonths, { months: trailing.missing.join(', ') }) : '' })}
            </p>
          </>
        )}
        {view.subscribers.years.length === 0 ? (
          <p className="text-muted-foreground">{c.subscribers.noYears}</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">{c.subscribers.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.subscribers.year}</th>
                <th scope="col" className="text-right">{c.subscribers.closingColumn}</th>
                <th scope="col" className="text-right">{c.subscribers.churnColumn}</th>
                <th scope="col" className="text-right">{c.subscribers.arpuColumn}</th>
                <th scope="col" className="text-right">{c.subscribers.revenue}</th>
              </tr>
            </thead>
            <tbody>
              {view.subscribers.years.map((year) => (
                <tr key={year.year} className="border-t border-border">
                  <td>{year.year}</td>
                  <td className="text-right" data-numeric>{grouped(year.closing)}</td>
                  <td className="text-right" data-numeric>{percentOf(year.churn, 2)}</td>
                  <td className="text-right" data-numeric>{money(year.arpu)}</td>
                  <td className="text-right" data-numeric>{money(year.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={c.claims.title} accent="violet">
        {view.claims.length === 0 ? (
          <p className="text-muted-foreground">{view.documentsRead ? c.claims.noneRead : c.claims.noneUnread}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.claims.map((claim) => (
              <li key={claim.key} className="rounded-lg border border-border p-3">
                <p>
                  <Slots
                    text={c.claims.line}
                    slots={{
                      badge: <Badge variant={CLAIM_BADGE[claim.status]}>{c.claims.words[claim.status]}</Badge>,
                      label: claim.label,
                      stated: claimFigure(claim.key, claim.stated),
                      annual: claim.annual ? c.claims.annual : '',
                      measured: claimFigure(claim.key, claim.measured),
                      source: claim.source ? <Slots text={c.claims.quoted} slots={{ quote: claim.source.quote, source: cite(claim.source) }} /> : '',
                    }}
                  />
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={c.rights.title} accent="cobalt">
        <p className="text-muted-foreground">
          {rights.from
            ? t.fill(c.rights.measuredFrom, { basis: rights.from.basis === 'EXPECTED_CLOSING' ? c.rights.expectedClosing : c.rights.latestMonth, date: rights.from.date, end: rights.windowEnd ?? '' })
            : c.rights.noMeasure}
          {t.fill(c.rights.material, { share: percentOf(rights.materialShare, 0), revenue: rights.revenue ? t.fill(c.rights.revenue, { total: money(rights.revenue.total), from: rights.revenue.from, to: rights.revenue.to }) : '' })}
          {rights.from?.source ? (
            <>
              {' '}
              <Slots text={c.claims.quoted} slots={{ quote: rights.from.source.quote, source: cite(rights.from.source) }} />
            </>
          ) : null}
        </p>
        {!view.documentsRead ? <p className="text-muted-foreground">{c.rights.noDocuments}</p> : null}
        {rights.agreements.length === 0 ? (
          <p className="text-muted-foreground">{c.rights.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.rights.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.rights.agreement}</th>
                  <th scope="col">{c.rights.kind}</th>
                  <th scope="col" className="text-right">{c.rights.annualValue}</th>
                  <th scope="col" className="text-right">{c.rights.ofRevenue}</th>
                  <th scope="col">{c.rights.ends}</th>
                  <th scope="col">{c.rights.againstClosing}</th>
                </tr>
              </thead>
              <tbody>
                {rights.agreements.map((agreement) => (
                  <tr key={agreement.agreementId} className="border-t border-border align-top">
                    <td>
                      {agreement.agreementId} · {agreement.counterparty} {agreement.material ? <Badge variant="draft">{c.rights.materialBadge}</Badge> : null}
                    </td>
                    <td>
                      {agreement.kind}
                      <span className="block text-xs text-muted-foreground">{agreement.flow}</span>
                    </td>
                    <td className="text-right" data-numeric>{money(agreement.annualValue)}</td>
                    <td className="text-right" data-numeric>{percentOf(agreement.share, 1)}</td>
                    <td>
                      {agreement.endsOn ?? '—'}
                      {agreement.endBasis === 'DOCUMENT' && agreement.source ? (
                        <span className="block text-xs text-muted-foreground">
                          <Slots
                            text={c.rights.from}
                            slots={{ source: cite(agreement.source), register: agreement.registerEndsOn && agreement.registerEndsOn !== agreement.endsOn ? t.fill(c.rights.registerSays, { date: agreement.registerEndsOn }) : '' }}
                          />
                        </span>
                      ) : agreement.endBasis === 'REGISTER' ? (
                        <span className="block text-xs text-muted-foreground">{c.rights.fromRegister}</span>
                      ) : null}
                    </td>
                    <td>
                      <Badge variant={STATE_BADGE[agreement.state]}>{agreement.stateLabel}</Badge>
                      {agreement.monthsAfter !== null && agreement.state === 'ENDS_IN_WINDOW' ? <span className="block text-xs text-muted-foreground">{t.fill(c.rights.monthsAfter, { count: agreement.monthsAfter })}</span> : null}
                      {agreement.renewalSource ? <span className="block text-xs text-muted-foreground"><Slots text={c.rights.renewal} slots={{ source: cite(agreement.renewalSource) }} /></span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rights.agreementsTotal > rights.agreements.length ? <p className="text-muted-foreground">{t.fill(c.rights.showing, { shown: rights.agreements.length, total: rights.agreementsTotal })}</p> : null}
          </>
        )}
      </Section>

      <Section title={c.concentration.title} accent="teal">
        {view.concentration.streams.length === 0 ? (
          <p className="text-muted-foreground">{c.concentration.none}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {view.concentration.streams.map((stream) => (
              <div key={stream.stream} className="flex flex-col gap-2">
                <table className="w-full text-left">
                  <caption className="text-left text-xs text-muted-foreground">
                    {t.fill(c.concentration.caption, { label: stream.label, from: stream.from, to: stream.to, total: money(stream.total), missing: stream.missing.length ? t.fill(c.concentration.captionMissing, { months: stream.missing.join(', ') }) : '' })}
                  </caption>
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      <th scope="col">{c.concentration.counterparty}</th>
                      <th scope="col" className="text-right">{c.concentration.revenue}</th>
                      <th scope="col" className="text-right">{c.concentration.share}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stream.counterparties.map((entry) => (
                      <tr key={entry.counterparty} className="border-t border-border">
                        <td>
                          {entry.counterparty} {entry.share && Number(entry.share) >= Number(view.concentration.threshold) ? <Badge variant="danger">{c.concentration.dominant}</Badge> : null}
                        </td>
                        <td className="text-right" data-numeric>{money(entry.amount)}</td>
                        <td className="text-right" data-numeric>{percentOf(entry.share, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {stream.counterpartiesTotal > stream.counterparties.length ? <p className="text-muted-foreground">{t.fill(c.concentration.showing, { shown: stream.counterparties.length, total: stream.counterpartiesTotal })}</p> : null}
              </div>
            ))}
          </div>
        )}
        <p className="text-muted-foreground">{t.fill(c.concentration.note, { threshold: percentOf(view.concentration.threshold, 0) })}</p>
      </Section>

      <Section title={c.squeeze.title} accent="bronze">
        {view.squeeze.years.length === 0 ? (
          <p className="text-muted-foreground">{c.squeeze.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.squeeze.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.squeeze.year}</th>
                  <th scope="col" className="text-right">{c.squeeze.arpu}</th>
                  <th scope="col" className="text-right">{c.squeeze.content}</th>
                  <th scope="col" className="text-right">{c.squeeze.capex}</th>
                  <th scope="col" className="text-right">{c.squeeze.intensity}</th>
                </tr>
              </thead>
              <tbody>
                {view.squeeze.years.map((year) => (
                  <tr key={year.year} className="border-t border-border">
                    <td>{year.year}</td>
                    <td className="text-right" data-numeric>{money(year.arpu)}</td>
                    <td className="text-right" data-numeric>{money(year.contentPerSubscriber)}</td>
                    <td className="text-right" data-numeric>{money(year.capex)}</td>
                    <td className="text-right" data-numeric>{percentOf(year.capexIntensity, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-muted-foreground">{view.squeeze.arpuFlat ? c.squeeze.flat : c.squeeze.rose}</p>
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
