import { Badge, Button, Card, CardContent, CardHeader, CardTitle, DateField } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { Slots } from '../../_lib/slots';
import { ApiState } from '../../_lib/states';
import { addEntry, addScenario, proposeFindings } from './actions';
import { formatAmount, formatNumber } from '@pactlab/domain';

interface RegFinding {
  check: string;
  phase: 'PRE' | 'DILIGENCE';
  title: string;
  description: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
}

interface PackageRow {
  id: string;
  label: string;
  kind: 'REVISION' | 'SCENARIO';
  remedyBuyer: string;
  sites: number;
  presumedBefore: number;
  residualCount: number;
  residualPresumed: string[];
  unusedHeadroom: number | null;
  coherence: { score: number };
  divestedEarnings: string;
  remedyCost: string | null;
  defects: { check: string; title: string; severity: RegFinding['severity'] }[];
  verdict: 'RESOLVES' | 'RESOLVES_WITH_DEFECTS' | 'LEAVES_OVERLAP';
}

const VERDICT_TONE: Record<PackageRow['verdict'], 'reviewed' | 'draft' | 'danger'> = { RESOLVES: 'reviewed', RESOLVES_WITH_DEFECTS: 'draft', LEAVES_OVERLAP: 'danger' };

interface RegulatoryView {
  pack: { id: string; label: string };
  depth: 'FULL' | 'LIGHT';
  authorities: { name: string; scope: string; theoryOfHarm: string }[];
  inputs: { sites: number; packageSites: number; packageRevision: number | null; terms: boolean; buyer: boolean; feedbackRounds: number; revisions: number; commitments: number };
  clearance: { band: 'GO' | 'GO_WITH_REMEDY_PRICED' | 'NO_GO'; reasons: string[] };
  markets: { overlapping: number; presumed: number; top: { market: string; hhiBefore: number; hhiAfter: number; delta: number; mergedShare: string; firmsAfter: number; presumed: boolean }[] };
  coherence: { score: number; banners: number; distributionCovered: string; systemsCovered: string; patchworkRegions: string[] } | null;
  certainty: { elapsedDays: number; daysToOutsideDate: number; feeExposure: { ACQUIRER: string; TARGET: string }; divestitureCap: number; outsideDate: string; effortsStandard: string; currency: string } | null;
  commitments: { id: string; text: string; grade: 'VERIFIABLE' | 'PARTIAL' | 'UNVERIFIABLE' }[];
  posture: {
    summary: { signals: number; tightening: number; holding: number; loosening: number; latest: string | null; lean: 'TIGHTENING' | 'HOLDING' | 'LOOSENING' | 'MIXED' | null };
    signals: { id: string; date: string; authority: string; scope: string; direction: 'TIGHTENING' | 'HOLDING' | 'LOOSENING'; signal: string; citation: { documentId: string; pageNumber: number } }[];
  };
  findings: RegFinding[];
  packages: PackageRow[];
  revisionsAvailable: number[];
  entries: { id: string; kind: string; citation: { documentId: string; pageNumber: number; quote: string }; createdAt: string }[];
}

const BAND_TONE: Record<RegulatoryView['clearance']['band'], 'reviewed' | 'draft' | 'danger'> = { GO: 'reviewed', GO_WITH_REMEDY_PRICED: 'draft', NO_GO: 'danger' };
const TONE = { LOW: 'neutral', MEDIUM: 'draft', HIGH: 'danger', CRITICAL: 'danger' } as const;
const pct = (value: string) => `${(Number(value) * 100).toFixed(1)}%`;
/** Thousands separators on a decimal string, without passing money through a float. */
const grouped = (value: string) => {
  const [whole = '', fraction] = value.split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction ? `.${fraction}` : ''}`;
};
const money = (currency: string, value: string) => formatAmount(value, currency, { fraction: 'trim' });
const ENTRY_FIELDS = [
  ['TERMS', ['signedOn', 'outsideDate', 'effortsStandard', 'divestitureCap', 'currency', 'fee', 'feePayer', 'ebitdaMultiple']],
  ['BUYER', ['name', 'retailSitesOperated', 'yearsOperatingRetail', 'precedentYear', 'precedentNote', 'precedentSource']],
  ['FEEDBACK', ['round', 'date', 'regulator', 'topic', 'substance']],
  ['REVISION', ['revision', 'date', 'addresses']],
  ['COMMITMENT', ['text', 'measurement', 'enforcementParty', 'durationMonths']],
  ['POSTURE', ['date', 'authority', 'scope', 'direction', 'signal']],
] as const;
/** A catalog word for a code the API sends as text, or the code spelled out when it is one the catalog has not met. */
const scopeLabel = (c: I18n['m']['regulatory'], scope: string) => (c.scope as Record<string, string>)[scope] ?? scope.replaceAll('_', ' ').toLowerCase();
const effortsLabel = (c: I18n['m']['regulatory'], standard: string) => (c.efforts as Record<string, string>)[standard] ?? standard.replaceAll('_', ' ').toLowerCase();
const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';
/** Entry fields that hold a calendar date: typed with the shared date field, read back in the reader's language. */
const DATE_FIELDS: ReadonlySet<string> = new Set(['date', 'signedOn', 'outsideDate']);

/**
 * Regulatory & deal certainty (T-091): the Pre-screen (who can block this
 * deal, local-market concentration, labor), the remedy workbench, the
 * covenant countdown and pledge quality. Risk surfacing — never a probability
 * of clearance, and not legal advice. Every check shows what it read.
 */
export default async function RegulatoryPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.regulatory;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = search['outcome'];
  // The cited-document picker: the newest 100, or the matches of a search when the pact has more (T-126).
  const docQuery = typeof search['doc'] === 'string' ? search['doc'].trim().slice(0, 200) : '';
  const [result, documents] = await Promise.all([
    apiGet<RegulatoryView>(`/v1/deals/${dealId}/regulatory`),
    apiGet<{ items: { id: string; fileName: string; pageCount: number }[]; total: number }>(`/v1/deals/${dealId}/documents?limit=100&sort=uploaded&dir=desc${docQuery ? `&q=${encodeURIComponent(docQuery)}` : ''}`),
  ]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const proposed = typeof outcome === 'string' ? /^ok-proposed-(\d+)-(\d+)$/.exec(outcome) : null;
  const band = { label: c.band[view.clearance.band].label, detail: c.band[view.clearance.band].detail, tone: BAND_TONE[view.clearance.band] };
  const pre = view.findings.filter((finding) => finding.phase === 'PRE');
  const diligence = view.findings.filter((finding) => finding.phase === 'DILIGENCE');
  const docs = documents.kind === 'ok' ? documents.data.items : [];
  const docTotal = documents.kind === 'ok' ? documents.data.total : 0;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner
        outcome={proposed ? 'ok-proposed' : typeof outcome === 'string' ? outcome : undefined}
        messages={{ ...c.outcomes, 'ok-proposed': t.fill(c.proposed, { created: proposed?.[1] ?? 0, existing: proposed?.[2] ?? 0 }) }}
      />

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>{c.clearance.title}</CardTitle>
          <form action={proposeFindings.bind(null, dealId)}>
            <Button type="submit" size="sm" disabled={view.findings.length === 0 && !view.certainty}>
              {c.clearance.addToRegister}
            </Button>
          </form>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={band.tone}>{band.label}</Badge>
            <span className="text-muted-foreground">{band.detail}</span>
          </div>
          {view.clearance.reasons.length > 0 ? (
            <ul className="list-disc pl-5">
              {view.clearance.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : null}
          <p className="text-xs text-muted-foreground">
            <Slots
              text={c.clearance.note}
              slots={{
                link: (
                  <Link href={`/deals/${dealId}/screening`} className="underline">
                    {c.clearance.link}
                  </Link>
                ),
              }}
            />
          </p>
        </CardContent>
      </Card>

      <Section title={t.fill(view.depth === 'LIGHT' ? c.blockers.titleLight : c.blockers.title, { pack: view.pack.label })}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {view.authorities.map((authority) => (
            <li key={authority.name} className="rounded-md border border-border p-3">
              <div className="font-medium">{authority.name}</div>
              <div className="text-xs text-muted-foreground">{authority.scope}</div>
              <div className="mt-1 text-xs">{t.fill(c.blockers.theory, { theory: authority.theoryOfHarm })}</div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={c.inputs.title}>
        <ul className="grid gap-1 sm:grid-cols-2">
          <Input t={t} done={view.inputs.sites > 0} label={t.fill(c.inputs.footprint, { count: formatNumber(view.inputs.sites) })} hint={<Link href={`/deals/${dealId}/sources`} className="underline">{c.inputs.footprintHint}</Link>} />
          <Input t={t} done={view.inputs.packageSites > 0} label={t.fill(c.inputs.package, { count: view.inputs.packageSites, revision: view.inputs.packageRevision ? t.fill(c.inputs.packageRevision, { revision: view.inputs.packageRevision }) : '' })} hint={<Link href={`/deals/${dealId}/sources`} className="underline">{c.inputs.packageHint}</Link>} />
          <Input t={t} done={view.inputs.terms} label={c.inputs.terms} hint={c.inputs.termsHint} />
          <Input t={t} done={view.inputs.buyer} label={c.inputs.buyer} hint={c.inputs.addBelow} />
          <Input t={t} done={view.inputs.feedbackRounds > 0} label={t.fill(c.inputs.feedback, { rounds: view.inputs.feedbackRounds, revisions: view.inputs.revisions })} hint={c.inputs.addBelow} />
          <Input t={t} done={view.inputs.commitments > 0} label={t.fill(c.inputs.pledges, { count: view.inputs.commitments })} hint={c.inputs.addBelow} />
        </ul>
      </Section>

      {view.depth === 'FULL' ? (
        <Section title={t.fill(c.prescreen.title, { presumed: view.markets.presumed, overlapping: view.markets.overlapping })}>
          <Findings items={pre} empty={c.prescreen.empty} t={t} />
          {view.markets.top.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium">{c.prescreen.market}</th>
                    <th className="py-1 pr-3 font-medium">{c.prescreen.hhi}</th>
                    <th className="py-1 pr-3 font-medium">{c.prescreen.change}</th>
                    <th className="py-1 pr-3 font-medium">{c.prescreen.share}</th>
                    <th className="py-1 pr-3 font-medium">{c.prescreen.firms}</th>
                    <th className="py-1 pr-3 font-medium">{c.prescreen.presumption}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.markets.top.map((market) => (
                    <tr key={market.market} className="border-t border-border">
                      <td className="py-1 pr-3">{market.market}</td>
                      <td className="py-1 pr-3 tabular-nums">
                        {formatNumber(market.hhiBefore)} → {formatNumber(market.hhiAfter)}
                      </td>
                      <td className="py-1 pr-3 tabular-nums">+{formatNumber(market.delta)}</td>
                      <td className="py-1 pr-3 tabular-nums">{pct(market.mergedShare)}</td>
                      <td className="py-1 pr-3 tabular-nums">{market.firmsAfter}</td>
                      <td className="py-1 pr-3">{market.presumed ? <Badge variant="danger">{c.prescreen.met}</Badge> : <Badge variant="neutral">{c.prescreen.notMet}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-muted-foreground">{c.prescreen.source}</p>
            </div>
          ) : null}
        </Section>
      ) : null}

      <Section id="posture" title={c.posture.title}>
        {view.posture.signals.length === 0 ? (
          <p className="text-muted-foreground">{c.posture.empty}</p>
        ) : (
          <>
            <p>
              {t.fill(c.posture.summary, { signals: view.posture.summary.signals, tightening: view.posture.summary.tightening, holding: view.posture.summary.holding, loosening: view.posture.summary.loosening, latest: view.posture.summary.latest ? t.fill(c.posture.latest, { date: view.posture.summary.latest }) : '' })}
            </p>
            <ul className="flex flex-col gap-2">
              {view.posture.signals.map((signal) => (
                <li key={signal.id} className="rounded-md border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {signal.date} · {signal.authority}
                    </span>
                    <Badge variant={signal.direction === 'TIGHTENING' ? 'danger' : signal.direction === 'LOOSENING' ? 'reviewed' : 'neutral'}>{c.direction[signal.direction]}</Badge>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {signal.signal} <span className="text-xs">{t.fill(c.posture.detail, { scope: scopeLabel(c, signal.scope), page: signal.citation.pageNumber })}</span>
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          <Slots
            text={c.posture.note}
            slots={{
              link: (
                <Link href={`/deals/${dealId}/foresight`} className="underline">
                  {c.posture.link}
                </Link>
              ),
            }}
          />
        </p>
      </Section>

      <Section title={c.workbench.title}>
        <Findings items={diligence} empty={c.workbench.empty} t={t} />
        {view.coherence ? (
          <p className="text-xs text-muted-foreground">
            {t.fill(c.workbench.coherence, { score: view.coherence.score, banners: view.coherence.banners, distribution: pct(view.coherence.distributionCovered), systems: pct(view.coherence.systemsCovered), patchwork: view.coherence.patchworkRegions.length > 0 ? t.fill(c.workbench.patchwork, { regions: view.coherence.patchworkRegions.join(', ') }) : '' })}
          </p>
        ) : null}
      </Section>

      {view.depth === 'FULL' && view.inputs.sites > 0 ? (
        <Section id="packages" title={c.packages.title}>
          {view.packages.length === 0 ? (
            <p className="text-muted-foreground">{c.packages.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium" scope="col">
                      {c.packages.package}
                    </th>
                    {view.packages.map((row) => (
                      <th key={row.id} scope="col" className="py-1 pr-3 align-bottom font-medium text-foreground">
                        {row.label}
                        <div className="text-xs font-normal text-muted-foreground">{row.kind === 'REVISION' ? c.packages.revision : c.packages.scenario}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <Row label={c.packages.verdict} cells={view.packages.map((row) => <Badge key={row.id} variant={VERDICT_TONE[row.verdict]}>{c.verdict[row.verdict]}</Badge>)} />
                  <Row label={c.packages.sites} cells={view.packages.map((row) => formatNumber(row.sites))} />
                  <Row label={c.packages.buyer} cells={view.packages.map((row) => row.remedyBuyer || '—')} />
                  <Row
                    label={c.packages.left}
                    cells={view.packages.map((row) => (
                      <span key={row.id} title={row.residualPresumed.join(', ')}>
                        {t.fill(c.packages.leftOf, { left: row.residualCount, before: row.presumedBefore })}
                      </span>
                    ))}
                  />
                  <Row label={c.packages.cap} cells={view.packages.map((row) => (row.unusedHeadroom === null ? '—' : row.unusedHeadroom < 0 ? t.fill(c.packages.overCap, { count: -row.unusedHeadroom }) : t.fill(c.packages.unusedSites, { count: row.unusedHeadroom })))} />
                  <Row label={c.packages.coherence} cells={view.packages.map((row) => `${row.coherence.score}/100`)} />
                  <Row label={c.packages.earnings} cells={view.packages.map((row) => (view.certainty ? money(view.certainty.currency, row.divestedEarnings) : grouped(row.divestedEarnings)))} />
                  <Row label={c.packages.cost} cells={view.packages.map((row) => (row.remedyCost === null ? c.packages.addMultiple : view.certainty ? money(view.certainty.currency, row.remedyCost) : grouped(row.remedyCost)))} />
                  <Row
                    label={c.packages.defects}
                    cells={view.packages.map((row) =>
                      row.defects.length === 0 ? (
                        c.packages.none
                      ) : (
                        <ul key={row.id} className="flex flex-col gap-1">
                          {row.defects.map((defect) => (
                            <li key={defect.check}>
                              <Badge variant={TONE[defect.severity]}>{c.severity[defect.severity]}</Badge> {defect.title}
                            </li>
                          ))}
                        </ul>
                      ),
                    )}
                  />
                  <Row
                    label={c.packages.forRegulator}
                    cells={view.packages.map((row) => (
                      <form key={row.id} method="post" action={`/deals/${dealId}/regulatory/export`} className="flex flex-col items-start gap-1">
                        <input type="hidden" name="packageId" value={row.id} />
                        <label className="flex items-center gap-1 text-xs">
                          <input type="checkbox" name="acknowledged" required /> {c.packages.leaves}
                        </label>
                        <Button type="submit" size="sm" variant="outline">
                          {c.packages.export}
                        </Button>
                      </form>
                    ))}
                  />
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {c.packages.note}
          </p>
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer font-medium">{c.build.title}</summary>
            <form action={addScenario.bind(null, dealId)} className="mt-2 grid gap-2 sm:grid-cols-2">
              <input name="name" required maxLength={120} placeholder={c.build.name} aria-label={c.build.nameAria} className={inputClass} />
              <select name="baseRevision" aria-label={c.build.startFrom} className={inputClass} defaultValue={String(view.revisionsAvailable.at(-1) ?? '')}>
                <option value="">{c.build.nothing}</option>
                {view.revisionsAvailable.map((revision) => (
                  <option key={revision} value={revision}>
                    {t.fill(c.build.fromRevision, { revision })}
                  </option>
                ))}
              </select>
              <input name="remedyBuyer" placeholder={c.build.buyer} aria-label={c.build.buyerAria} className={inputClass} />
              <select name="divestingParty" aria-label={c.build.partyAria} className={inputClass} defaultValue="TARGET">
                <option value="TARGET">{c.build.target}</option>
                <option value="ACQUIRER">{c.build.acquirer}</option>
              </select>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="addResidualMarkets" /> {c.build.residual}
              </label>
              <textarea name="addMarkets" rows={3} placeholder={c.build.markets} aria-label={c.build.marketsAria} className={inputClass} />
              <div className="flex flex-col gap-2">
                <textarea name="addSites" rows={1} placeholder={c.build.addSites} aria-label={c.build.addSitesAria} className={inputClass} />
                <textarea name="removeSites" rows={1} placeholder={c.build.removeSites} aria-label={c.build.removeSitesAria} className={inputClass} />
              </div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="transferOperations" defaultChecked /> {c.build.transfer}
              </label>
              <div>
                <Button type="submit" size="sm" variant="outline">
                  {c.build.save}
                </Button>
              </div>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">{c.build.note}</p>
          </details>
        </Section>
      ) : null}

      {view.certainty ? (
        <Section title={c.certainty.title}>
          <dl className="grid gap-3 sm:grid-cols-4">
            <Stat label={c.certainty.age} value={t.fill(c.certainty.days, { count: view.certainty.elapsedDays })} />
            <Stat
              label={c.certainty.outside}
              value={t.fill(c.certainty.outsideValue, {
                date: view.certainty.outsideDate,
                when: view.certainty.daysToOutsideDate >= 0 ? t.fill(c.certainty.left, { count: view.certainty.daysToOutsideDate }) : t.fill(c.certainty.past, { count: -view.certainty.daysToOutsideDate }),
              })}
            />
            <Stat label={c.certainty.cap} value={t.fill(c.certainty.capValue, { cap: view.certainty.divestitureCap, offered: view.inputs.packageSites })} />
            <Stat label={c.certainty.fee} value={money(view.certainty.currency, view.certainty.feeExposure.ACQUIRER)} />
          </dl>
          <p className="text-xs text-muted-foreground">{t.fill(c.certainty.note, { standard: effortsLabel(c, view.certainty.effortsStandard) })}</p>
        </Section>
      ) : null}

      {view.commitments.length > 0 ? (
        <Section title={c.pledges.title}>
          <ul className="flex flex-col gap-1">
            {view.commitments.map((commitment) => (
              <li key={commitment.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{commitment.text}</span>
                <Badge variant={commitment.grade === 'VERIFIABLE' ? 'reviewed' : commitment.grade === 'PARTIAL' ? 'draft' : 'danger'}>{c.grade[commitment.grade]}</Badge>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{c.pledges.note}</p>
        </Section>
      ) : null}

      <Section title={c.entry.title}>
        <p className="text-xs text-muted-foreground">{c.entry.note}</p>
        {docTotal > docs.length || docQuery ? (
          <form method="get" role="search" className="flex flex-wrap items-end gap-2 text-xs">
            <input name="doc" defaultValue={docQuery} maxLength={200} placeholder={c.entry.find} aria-label={c.entry.find} className={inputClass} />
            <Button type="submit" size="sm" variant="outline">
              {c.entry.search}
            </Button>
            <span className="text-muted-foreground">{docQuery ? t.fill(c.entry.matching, { count: docTotal }) : t.fill(c.entry.showing, { shown: docs.length, total: docTotal })}</span>
          </form>
        ) : null}
        {ENTRY_FIELDS.map(([kind, names]) => {
          const form = c.entry.forms[kind];
          const fields = form.fields as Record<string, string>;
          return (
            <details key={kind} className="rounded-md border border-border p-3">
              <summary className="cursor-pointer font-medium">{form.label}</summary>
              <form action={addEntry.bind(null, dealId, kind)} className="mt-2 grid gap-2 sm:grid-cols-2">
                {names.map((name) =>
                  DATE_FIELDS.has(name) ? (
                    <DateField key={name} name={name} aria-label={fields[name]} className={inputClass} clock={t.clock} />
                  ) : (
                    <input key={name} name={name} placeholder={fields[name]} aria-label={fields[name]} className={inputClass} />
                  ),
                )}
                <select name="documentId" required aria-label={c.entry.documentAria} className={inputClass}>
                  {docs.map((document) => (
                    <option key={document.id} value={document.id}>
                      {document.fileName}
                    </option>
                  ))}
                </select>
                <input name="pageNumber" placeholder={c.entry.page} defaultValue="1" aria-label={c.entry.pageAria} className={inputClass} />
                <input name="quote" required placeholder={c.entry.passage} aria-label={c.entry.passageAria} className={`${inputClass} sm:col-span-2`} />
                <div>
                  <Button type="submit" size="sm" variant="outline">
                    {t.fill(c.entry.add, { kind: t.inText(form.label) })}
                  </Button>
                </div>
              </form>
            </details>
          );
        })}
      </Section>
    </div>
  );
}

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <Card id={id}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  );
}

function Row({ label, cells }: { label: string; cells: readonly ReactNode[] }) {
  return (
    <tr className="border-t border-border align-top">
      <th scope="row" className="py-2 pr-3 text-xs font-medium text-muted-foreground">
        {label}
      </th>
      {cells.map((cell, index) => (
        <td key={index} className="py-2 pr-3 tabular-nums">
          {cell}
        </td>
      ))}
    </tr>
  );
}

function Findings({ items, empty, t }: { items: readonly RegFinding[]; empty: string; t: I18n }) {
  if (items.length === 0) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((finding) => (
        <li key={`${finding.check}:${finding.title}`} className="rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{finding.title}</span>
            <Badge variant={TONE[finding.severity]}>{t.m.regulatory.severity[finding.severity]}</Badge>
          </div>
          <p className="mt-1 text-muted-foreground">{finding.description}</p>
        </li>
      ))}
    </ul>
  );
}

function Input({ done, label, hint, t }: { done: boolean; label: string; hint: ReactNode; t: I18n }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
      <span>{label}</span>
      <span className="flex items-center gap-2 text-xs">
        {done ? null : <span className="text-muted-foreground">{hint}</span>}
        <Badge variant={done ? 'reviewed' : 'neutral'}>{done ? t.m.regulatory.inputs.in : t.m.regulatory.inputs.missing}</Badge>
      </span>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
