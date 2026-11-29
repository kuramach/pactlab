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
import { formatAmount } from '@pactlab/domain';

interface Source {
  documentId: string;
  documentName: string | null;
  pageNumber: number;
  quote: string;
}
type ClaimStatus = 'VERIFIED' | 'CONTRADICTED' | 'UNVERIFIED';
type Aspect = 'PHASE' | 'TIMELINE' | 'STATUS';
type ObligationState = 'IN_MODEL' | 'OMITTED' | 'UNDERSTATED' | 'RATE_UNDERSTATED';
type ObligationKind = 'milestone' | 'royalty' | 'licence_fee';
interface PharmaView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canRunChecks: boolean;
  claims: {
    programmes: number;
    registeredTrials: number;
    aspects: Record<Aspect, string>;
    count: number;
    items: { programme: string; aspect: Aspect; statement: string; status: ClaimStatus; rationale: string; sources: (Source | null)[] }[];
    trials: { registryId: string; programme: string; phase: string; status: string; startDate: string | null; primaryCompletion: string | null }[];
  };
  patents: {
    hold: { from: string; basis: 'EXPECTED_CLOSING' | 'ANALYSIS_DATE'; closingSource: Source | null; years: number; yearsStated: boolean; to: string } | null;
    count: number;
    estate: { family: string; product: string; jurisdiction: string; type: string; core: boolean; scheduleExpiry: string | null; expiry: string | null; basis: 'DOCUMENT' | 'SCHEDULE'; source: Source | null }[];
    cliffs: { product: string; coreBasis: boolean; cliff: string | null; jurisdiction: string | null; state: 'IN_HOLD' | 'AFTER_HOLD' | 'BEFORE_CLOSING' | 'NO_DATE'; monthsAfterClosing: number | null; yearsOfHoldAfter: string | null; revenue: { annual: string | null; currency: string | null; from: string; to: string; lines: number } | null }[];
  };
  obligations: {
    modelImported: boolean;
    kinds: Record<ObligationKind, string>;
    states: Record<ObligationState, string>;
    count: number;
    checks: { kind: ObligationKind; payee: string; trigger: string | null; amount: string | null; currency: string | null; rate: string | null; source: Source | null; state: ObligationState | null; model: { obligationId: string; amount: string | null; rate: string | null; expected: string | null } | null; gap: string | null; expected: { programme: string; milestone: string; expected: string } | null }[];
    unmatched: { obligationId: string; counterparty: string; kind: string; trigger: string | null; amount: string | null; rate: string | null }[];
  };
  dependence: {
    manufacturing: { product: string; singleSource: boolean; sole: Source | null; secondSource: { inPlace: boolean; source: Source | null } | null }[];
    scientistThreshold: string;
    scientists: number;
    concentrated: { scientistRef: string; function: string; programmesLed: string; programmeShare: string | null; patentFamilies: string; familyShare: string | null; retention: Source | null }[];
  };
  burn: {
    flatTolerance: string;
    flat: boolean | null;
    change: string | null;
    years: { year: string; amount: string | null; lines: number; files: { uploadId: string; fileName: string }[] }[];
    accelerations: { from: string; to: string; source: Source | null }[];
  };
  trend: { years: { year: string; revenue: string; revenueGrowth: string | null; grossMargin: string | null; operatingMargin: string | null; ratios: { key: string; label: string; amount: string; ratio: string | null }[] }[]; partialYears: string[] };
}

const STATUS_BADGE = { VERIFIED: 'evidence', CONTRADICTED: 'danger', UNVERIFIED: 'draft' } as const satisfies Record<ClaimStatus, 'evidence' | 'danger' | 'draft'>;
const outcomeMessage = (outcome: string | undefined, t: I18n): Record<string, string> => {
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  return checks ? { [checks[0]]: t.plural(Number(checks[1]), t.m.pharma.checksRan) } : {};
};

/**
 * Pharma and biotech (T-163): the pipeline's phase, timeline and status claims against the registry
 * records and correspondence supplied; the patent estate and each product's cliff against the hold after
 * closing; the agreements' milestones, royalties and fees against the seller's model; single-source
 * manufacturing and key-scientist concentration; R&D by imported year against a timeline brought forward.
 * Read-only; the checks run into Findings. Documents, dates and consistency, never scientific judgment.
 */
export default async function PharmaPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.pharma;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const result = await apiGet<PharmaView>(`/v1/deals/${dealId}/pharma`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null, currency: string | null = view.currency) => (value === null ? '—' : formatAmount(value, currency ?? view.currency, { fraction: 'trim' }));
  const cite = (source: Source | null) =>
    source ? (
      <Link className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
        {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
      </Link>
    ) : null;
  const { claims, patents, obligations, dependence, burn, trend } = view;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.claims.title} accent="indigo">
        {claims.programmes === 0 ? (
          <p className="text-muted-foreground">{c.claims.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.claims.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.claims.claim}</th>
                  <th scope="col">{c.claims.status}</th>
                  <th scope="col">{c.claims.evidence}</th>
                </tr>
              </thead>
              <tbody>
                {claims.items.map((claim) => (
                  <tr key={`${claim.programme}:${claim.aspect}`} className="border-t border-border align-top">
                    <td>
                      <span className="text-xs text-muted-foreground">{claims.aspects[claim.aspect]}</span>
                      <br />
                      {claim.statement}
                    </td>
                    <td>
                      <Badge variant={STATUS_BADGE[claim.status]}>{c.statuses[claim.status]}</Badge>
                    </td>
                    <td>
                      {claim.rationale}
                      {claim.sources.filter((source): source is Source => source !== null).map((source) => (
                        <span key={`${source.documentId}:${source.pageNumber}:${source.quote}`} className="block text-xs">
                          <Slots text={c.quoted} slots={{ quote: source.quote, source: cite(source) }} />
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-muted-foreground">
              {t.fill(c.claims.footer, { programmes: t.plural(claims.programmes, c.claims.programmes), records: t.plural(claims.registeredTrials, c.claims.records), hint: claims.registeredTrials === 0 ? c.claims.importHint : '' })}
            </p>
          </>
        )}
      </Section>

      <Section title={c.patents.title} accent="plum">
        {patents.count === 0 ? (
          <p className="text-muted-foreground">{c.patents.none}</p>
        ) : (
          <>
            <p>
              {patents.hold ? (
                <Slots
                  text={c.patents.hold}
                  slots={{
                    years: String(patents.hold.years),
                    from: patents.hold.from,
                    to: patents.hold.to,
                    basis: patents.hold.basis === 'EXPECTED_CLOSING' ? <Slots text={c.patents.fromClosing} slots={{ source: cite(patents.hold.closingSource) }} /> : c.patents.fromBilling,
                    stated: patents.hold.yearsStated ? c.patents.statedYes : c.patents.statedNo,
                  }}
                />
              ) : (
                c.patents.noHold
              )}
            </p>
            <table className="w-full text-left">
              <caption className="sr-only">{c.patents.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.patents.product}</th>
                  <th scope="col">{c.patents.firstEnds}</th>
                  <th scope="col" className="text-right">{c.patents.monthsAfter}</th>
                  <th scope="col" className="text-right">{c.patents.revenue}</th>
                  <th scope="col">{c.patents.againstHold}</th>
                </tr>
              </thead>
              <tbody>
                {patents.cliffs.map((cliff) => (
                  <tr key={cliff.product} className="border-t border-border">
                    <td>{cliff.product}</td>
                    <td>
                      {cliff.cliff ?? '—'} {cliff.jurisdiction ? t.fill(c.patents.cliffWhere, { jurisdiction: cliff.jurisdiction, basis: cliff.coreBasis ? c.patents.coreBasis : c.patents.latestListed }) : ''}
                    </td>
                    <td className="text-right" data-numeric>{cliff.monthsAfterClosing ?? '—'}</td>
                    <td className="text-right" data-numeric>{cliff.revenue ? money(cliff.revenue.annual, cliff.revenue.currency) : '—'}</td>
                    <td>{cliff.state === 'IN_HOLD' ? <Badge variant="danger">{c.patents.states[cliff.state]}</Badge> : c.patents.states[cliff.state]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="flex flex-col gap-1 text-xs">
              {patents.estate.map((entry) => (
                <li key={`${entry.family}:${entry.jurisdiction}`}>
                  <Slots
                    text={c.patents.estate}
                    slots={{
                      family: entry.family,
                      jurisdiction: entry.jurisdiction,
                      product: entry.product,
                      type: entry.type,
                      expiry: entry.expiry ?? c.patents.notStated,
                      basis:
                        entry.basis === 'DOCUMENT' ? (
                          <Slots
                            text={c.patents.patentRecord}
                            slots={{ differs: entry.scheduleExpiry && entry.scheduleExpiry !== entry.expiry ? t.fill(c.patents.scheduleSays, { date: entry.scheduleExpiry }) : '', source: cite(entry.source) }}
                          />
                        ) : (
                          c.patents.scheduleOnly
                        ),
                    }}
                  />
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">{c.patents.note}</p>
          </>
        )}
      </Section>

      <Section title={c.obligations.title} accent="bronze">
        {obligations.count === 0 ? (
          <p className="text-muted-foreground">{c.obligations.none}</p>
        ) : (
          <>
            {!obligations.modelImported ? <p className="text-muted-foreground">{c.obligations.noModel}</p> : null}
            <table className="w-full text-left">
              <caption className="sr-only">{c.obligations.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.obligations.stated}</th>
                  <th scope="col">{c.obligations.model}</th>
                </tr>
              </thead>
              <tbody>
                {obligations.checks.map((check) => (
                  <tr key={`${check.kind}:${check.payee}:${check.trigger ?? ''}:${check.amount ?? check.rate ?? ''}`} className="border-t border-border align-top">
                    <td>
                      <Slots
                        text={c.obligations.line}
                        slots={{
                          kind: <strong>{c.obligations.kinds[check.kind]}</strong>,
                          payee: check.payee,
                          what:
                            check.kind === 'royalty'
                              ? t.fill(c.obligations.royalty, { rate: percentOf(check.rate, 2), trigger: check.trigger ?? c.obligations.netSales })
                              : t.fill(c.obligations.fixed, { amount: money(check.amount, check.currency), when: check.trigger ? t.fill(c.obligations.on, { trigger: check.trigger }) : c.obligations.aYear }),
                        }}
                      />
                      {check.expected ? <span className="block text-xs">{t.fill(c.obligations.expects, { programme: check.expected.programme, milestone: check.expected.milestone, expected: check.expected.expected })}</span> : null}
                      {check.source ? <span className="block text-xs">
                          <Slots text={c.quoted} slots={{ quote: check.source.quote, source: cite(check.source) }} />
                        </span> : null}
                    </td>
                    <td>
                      {check.state === null ? '—' : check.state === 'IN_MODEL' ? <Badge variant="evidence">{c.obligations.states.IN_MODEL}</Badge> : <Badge variant="danger">{c.obligations.states[check.state]}</Badge>}
                      {check.model ? <span className="block text-xs">{check.model.obligationId}: {check.kind === 'royalty' ? percentOf(check.model.rate, 2) : money(check.model.amount)}</span> : null}
                      {check.gap ? <span className="block text-xs">{t.fill(c.obligations.gap, { amount: money(check.gap, check.currency) })}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {obligations.unmatched.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {t.fill(c.obligations.unmatched, { list: obligations.unmatched.map((row) => t.fill(c.obligations.unmatchedItem, { id: row.obligationId, counterparty: row.counterparty, kind: row.kind })).join('; ') })}
              </p>
            ) : null}
          </>
        )}
      </Section>

      <Section title={c.dependence.title} accent="teal">
        {dependence.manufacturing.length === 0 ? (
          <p className="text-muted-foreground">{c.dependence.noManufacturing}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {dependence.manufacturing.map((entry) => (
              <li key={entry.product}>
                {entry.singleSource ? <Badge variant="danger">{c.dependence.singleSource}</Badge> : <Badge variant="evidence">{c.dependence.secondSource}</Badge>} <strong>{entry.product}</strong>: <Slots text={c.quoted} slots={{ quote: entry.sole?.quote ?? '', source: cite(entry.sole) }} />
                {entry.secondSource ? (
                  <>
                    {' '}
                    — <Slots text={c.quoted} slots={{ quote: entry.secondSource.source?.quote ?? '', source: cite(entry.secondSource.source) }} />
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {dependence.scientists === 0 ? (
          <p className="text-muted-foreground">{c.dependence.noRoster}</p>
        ) : dependence.concentrated.length === 0 ? (
          <p>{t.fill(c.dependence.noneConcentrated, { threshold: percentOf(dependence.scientistThreshold, 0) })}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {dependence.concentrated.map((entry) => (
              <li key={entry.scientistRef}>
                <Slots
                  text={c.dependence.concentrated}
                  slots={{
                    scientist: <strong>{entry.scientistRef}</strong>,
                    function: entry.function,
                    programmes: t.plural(Number(entry.programmesLed), c.dependence.programmes),
                    programmeShare: percentOf(entry.programmeShare, 0),
                    families: t.plural(Number(entry.patentFamilies), c.dependence.families),
                    familyShare: percentOf(entry.familyShare, 0),
                  }}
                />{' '}
                {entry.retention ? (
                  <>
                    <Badge variant="evidence">{c.dependence.retention}</Badge> <Slots text={c.quoted} slots={{ quote: entry.retention.quote, source: cite(entry.retention) }} />
                  </>
                ) : (
                  <Badge variant="danger">{c.dependence.noRetention}</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{c.dependence.note}</p>
      </Section>

      <Section title={c.burn.title} accent="moss">
        {burn.years.length === 0 ? (
          <p className="text-muted-foreground">{c.burn.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-3">
              {burn.years.map((year) => (
                <Figure key={year.year} label={t.fill(c.burn.label, { year: year.year, files: year.files[0] ? t.fill(c.burn.files, { names: year.files.map((file) => file.fileName).join(', ') }) : '' })} value={money(year.amount)} />
              ))}
            </dl>
            <p>
              {burn.flat === null ? (
                c.burn.oneYear
              ) : burn.flat ? (
                <Slots text={c.burn.flat} slots={{ badge: <Badge variant="draft">{c.burn.flatBadge}</Badge>, tolerance: percentOf(burn.flatTolerance, 0), change: percentOf(burn.change, 1) }} />
              ) : (
                t.fill(c.burn.moved, { change: percentOf(burn.change, 1) })
              )}
            </p>
            {burn.accelerations.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {burn.accelerations.map((entry) => (
                  <li key={`${entry.from}:${entry.to}:${entry.source?.quote ?? ''}`}>
                    <Slots text={c.burn.broughtForward} slots={{ from: entry.from, to: entry.to, quoted: <Slots text={c.quoted} slots={{ quote: entry.source?.quote ?? '', source: cite(entry.source) }} /> }} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">{c.burn.noAcceleration}</p>
            )}
            {trend.years.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {t.fill(c.burn.trend, {
                  years: trend.years.map((year) => t.fill(c.burn.trendYear, { year: year.year, revenue: money(year.revenue), growth: year.revenueGrowth ? t.fill(c.burn.trendGrowth, { growth: percentOf(year.revenueGrowth, 1) }) : '', margin: percentOf(year.grossMargin, 1) })).join('; '),
                  partial: trend.partialYears.length ? t.fill(c.burn.partial, { years: trend.partialYears.join(', ') }) : '',
                })}
              </p>
            ) : null}
          </>
        )}
      </Section>

      {view.canRunChecks ? (
        <Section title={c.checks.title} accent="slate">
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
