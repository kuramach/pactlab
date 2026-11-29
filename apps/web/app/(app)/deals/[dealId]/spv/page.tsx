import type { Page } from '@pactlab/contracts';
import { ACCREDITATION_STATUS_LABELS, ACCREDITATION_STATUSES, type AccreditationStatus, formatAmount } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../../../_components/pager';
import { formatRatio } from '../../../metrics/_lib/format';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { Slots } from '../../_lib/slots';
import { ApiState } from '../../_lib/states';
import { dealViewer } from '../../_lib/viewer';
import { addSeat, inviteInvestor, publish, runChecks, saveVehicle, updateAccreditation, withdrawSeat } from './actions';

interface Citation {
  documentId: string;
  documentName: string | null;
  pageNumber: number;
  quote: string;
}
interface RoundCheck {
  version: string;
  currency: string | null;
  preRoundShares: string;
  pricePerShare: string | null;
  conversions: { securityId: string; instrument: string; principal: string; cap: string | null; discount: string | null; mfnFrom: string | null; price: string; basis: string; shares: string; proRata: boolean }[];
  conversionShares: string;
  newShares: string | null;
  roundSize: { stated: string | null; recomputed: string | null; ties: boolean | null };
  preMoney: { stated: string | null; recomputed: string | null; ties: boolean | null };
  postRoundShares: { stated: string | null; recomputed: string | null; difference: string | null; ties: boolean | null };
  explainedBy: string[] | null;
  postMoney: string | null;
  proRata: { securityId: string; holderRef: string; instrument: string }[];
  conventions: string[];
}
interface Economics {
  version: string;
  currency: string | null;
  commitments: string;
  managementFeeRate: string | null;
  managementFeeYears: string | null;
  carryRate: string | null;
  feeAmount: string | null;
  expenseAmount: string | null;
  invested: string | null;
  feeLoad: string | null;
  organizerCommitment: string | null;
  comparisons: { term: string; label: string; agreement: string | null; summary: string | null; matches: boolean | null }[];
  conventions: string[];
}
interface Scenarios {
  assumptions: { downside: string | null; base: string | null; upside: string | null };
  items: { scenario: string; exitMultiple: string; exitValue: string; vehicleShares: string; ownership: string; proceeds: string; carry: string; netToInvestors: string; netMultiple: string; label: string }[];
  unavailable: string | null;
}
type Claim = { statement: string; status: string; rationale: string | null };
interface InvestorContent {
  meta: { vehicleName: string; company: string; currency: string; guardrail: string; scenarioLabel: string; noInventedFigures: string; sections: Record<string, string> };
  claims: Claim[];
  capTable: RoundCheck;
  economics: Economics;
  scenarios: Scenarios;
}
interface SpvView {
  guardrail: string;
  noInventedFigures: string;
  scenarioLabel: string;
  canEdit: boolean;
  canPublish: boolean;
  currency: string;
  company: string;
  vehicle: { vehicleName: string; downside: string | null; base: string | null; upside: string | null } | null;
  documents: { documentId: string; documentName: string | null; kind: string }[];
  round: { check: RoundCheck; citations: { preMoney: Citation | null; postRoundShares: Citation | null } };
  claims: Claim[];
  economics: Economics;
  scenarios: Scenarios;
  sideLetters: { documentId: string; documentName: string | null; investorRef: string | null; effects: { kind: string; economic: boolean; value: string | null; citation: Citation | null }[]; disclosed: boolean }[];
  offering: { exemption: string | null; exemptionLabel: string | null; exemptionCitation: Citation | null; formD: Citation | null; seats: number; seatsSufficient: number | null };
  published: { version: number; publishedAt: string; contentSha256: string } | null;
}
interface Seat {
  id: string;
  label: string;
  reference: string;
  commitment: string | null;
  currency: string;
  status: string;
  accreditationStatus: AccreditationStatus;
  accreditationLabel: string;
  accreditationProvider: string | null;
  accreditationUrl: string | null;
  accreditationEvidence: string | null;
  sufficient: boolean | null;
  member: 'NONE' | 'INVITED' | 'JOINED';
}
interface Mine {
  guardrail: string;
  seat: { reference: string; label: string; commitment: string | null; currency: string; status: string; accreditationLabel: string; accreditationProvider: string | null };
  view: { version: number; publishedAt: string; contentSha256: string; content: InvestorContent } | null;
}

type Copy = I18n['m']['spv'];

const outcomeMessage = (outcome: string | undefined, t: I18n): Record<string, string> => {
  const c = t.m.spv;
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  if (checks) return { [checks[0]]: t.plural(Number(checks[1]), c.checksRan) };
  const published = outcome?.match(/^ok-published-(\d+)$/);
  if (published) return { [published[0]]: t.fill(c.published, { version: published[1] ?? '' }) };
  return c.outcomes;
};
const grouped = (value: string | null) => {
  if (value === null) return '—';
  const [whole = '', fraction] = value.replace('-', '').split('.');
  return `${value.startsWith('-') ? '−' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction && /[1-9]/.test(fraction) ? `.${fraction.replace(/0+$/, '')}` : ''}`;
};
const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';
const CLAIM_BADGE: Record<string, 'reviewed' | 'danger' | 'draft'> = { VERIFIED: 'reviewed', CONTRADICTED: 'danger', UNVERIFIED: 'draft' };
const tie = (ties: boolean | null, c: Copy['round']) => (ties === null ? <Badge variant="draft">{c.notStated}</Badge> : ties ? <Badge variant="reviewed">{c.ties}</Badge> : <Badge variant="danger">{c.doesNotTie}</Badge>);

/**
 * Startup equity SPV (T-141). The organizer sees the round verification, the claims register, the
 * vehicle economics, side letters, investor seats and the investor view; an investor sees only
 * their own seat and the latest published view. Diligence support only.
 */
export default async function SpvPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.spv;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const viewer = await dealViewer(dealId);
  if (viewer.role === 'INVESTOR') return <InvestorPage dealId={dealId} t={t} />;

  const seatsAt = readPage(search, 'seats');
  const preview = search['preview'] === '1';
  const [result, seats, previewResult] = await Promise.all([
    apiGet<SpvView>(`/v1/deals/${dealId}/spv`),
    apiGet<Page<Seat>>(`/v1/deals/${dealId}/spv/seats?${pageApiQuery(seatsAt, 25)}`),
    preview ? apiGet<InvestorContent>(`/v1/deals/${dealId}/spv/investor-view/preview`) : Promise.resolve(null),
  ]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const base = `/deals/${dealId}/spv`;
  const cite = (citation: Citation | null) =>
    citation ? (
      <span className="text-muted-foreground">
        <Link className="underline" href={`/deals/${dealId}/documents?documentId=${citation.documentId}&page=${citation.pageNumber}`}>
          {citation.documentName ?? c.document} {t.fill(c.page, { page: citation.pageNumber })}
        </Link>
        : “{citation.quote}”
      </span>
    ) : null;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.vehicle.title}>
        {view.canEdit ? (
          <form action={saveVehicle.bind(null, dealId)} className="grid gap-2 sm:grid-cols-5">
            <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">
              {c.vehicle.name}
              <input name="vehicleName" required defaultValue={view.vehicle?.vehicleName ?? ''} className={inputClass} />
            </label>
            {(['downside', 'base', 'upside'] as const).map((key) => (
              <label key={key} className="flex flex-col gap-1 text-xs font-medium">
                {c.vehicle.exitLabels[key]}
                <input name={`${key}Multiple`} defaultValue={view.vehicle?.[key] ?? ''} inputMode="decimal" placeholder={c.vehicle.exitPlaceholder} className={inputClass} />
              </label>
            ))}
            <div className="sm:col-span-5">
              <Button type="submit" size="sm">
                {c.vehicle.save}
              </Button>
            </div>
          </form>
        ) : (
          <p>{view.vehicle?.vehicleName ?? c.vehicle.notNamed}</p>
        )}
        <p className="text-xs text-muted-foreground">{c.vehicle.note}</p>
        {view.canEdit ? (
          <form action={runChecks.bind(null, dealId)}>
            <Button type="submit" size="sm" variant="outline">
              {c.vehicle.runChecks}
            </Button>
          </form>
        ) : null}
      </Section>

      <RoundSection c={c} t={t} check={view.round.check} money={money} citations={<>{cite(view.round.citations.postRoundShares)}</>} />
      <ClaimsSection c={c.claims} claims={view.claims} />
      <EconomicsSection conventions={c.conventions} c={c.economics} economics={view.economics} money={money} />
      <ScenariosSection c={c.scenarios} scenarios={view.scenarios} money={money} label={view.scenarioLabel} />

      <Section title={c.sideLetters.title}>
        {view.sideLetters.length === 0 ? (
          <p className="text-muted-foreground">{c.sideLetters.none}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.sideLetters.map((letter) => (
              <li key={letter.documentId} className="rounded-md border border-border p-2">
                <p>
                  <strong>{letter.investorRef ?? c.sideLetters.anInvestor}</strong> — {letter.documentName ?? c.sideLetters.sideLetter} {letter.disclosed ? <Badge variant="reviewed">{c.sideLetters.disclosed}</Badge> : letter.effects.some((effect) => effect.economic) ? <Badge variant="danger">{c.sideLetters.notDisclosed}</Badge> : null}
                </p>
                <ul className="list-disc pl-5">
                  {letter.effects.map((effect) => (
                    <li key={effect.kind}>
                      {effect.kind.toLowerCase().replaceAll('_', ' ')}
                      {effect.economic ? ` ${c.sideLetters.economic}` : ''}: {cite(effect.citation)}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{c.sideLetters.note}</p>
      </Section>

      <Section title={c.offering.title}>
        <p>
          {view.offering.exemptionLabel ? (
            <>
              <strong>{view.offering.exemptionLabel}</strong> {cite(view.offering.exemptionCitation)}
            </>
          ) : (
            c.offering.noExemption
          )}
        </p>
        <p>{view.offering.formD ? <>{c.offering.formD} {cite(view.offering.formD)}</> : <Badge variant="danger">{c.offering.noFormD}</Badge>}</p>
        {view.offering.seatsSufficient !== null ? (
          <p>
            {t.plural(view.offering.seats, c.offering.sufficient, { sufficient: view.offering.seatsSufficient })}
          </p>
        ) : null}
      </Section>

      <Section title={c.seats.title}>
        {seats.kind !== 'ok' ? (
          <ApiState result={seats} />
        ) : seats.data.items.length === 0 ? (
          <p className="text-muted-foreground">{c.seats.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.seats.title}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.seats.investor}</th>
                  <th scope="col" className="text-right">{c.seats.commitment}</th>
                  <th scope="col">{c.seats.accreditation}</th>
                  <th scope="col">{c.seats.onThePact}</th>
                </tr>
              </thead>
              <tbody>
                {seats.data.items.map((seat) => (
                  <tr key={seat.id} className="border-t border-border align-top">
                    <td>
                      {seat.label} <span className="text-xs text-muted-foreground">{seat.reference}</span> {seat.status === 'WITHDRAWN' ? <Badge variant="draft">{c.seats.withdrawn}</Badge> : null}
                    </td>
                    <td className="text-right" data-numeric>{seat.commitment ? formatAmount(seat.commitment, seat.currency, { fraction: 'trim' }) : '—'}</td>
                    <td>
                      {seat.accreditationLabel} {seat.sufficient === false ? <Badge variant="danger">{c.seats.notEnough}</Badge> : null}
                      {seat.accreditationUrl ? (
                        <>
                          {' '}
                          <a className="underline" href={seat.accreditationUrl} rel="noreferrer noopener" target="_blank">
                            {seat.accreditationProvider ?? c.seats.verification}
                          </a>
                        </>
                      ) : null}
                      {view.canEdit && seat.status === 'ACTIVE' ? (
                        <details>
                          <summary className="cursor-pointer text-xs">{c.seats.record}</summary>
                          <form action={updateAccreditation.bind(null, dealId, seat.id)} className="mt-1 flex flex-col gap-1">
                            <select name="accreditationStatus" aria-label={c.seats.accreditationStatus} defaultValue={seat.accreditationStatus} className={inputClass}>
                              {ACCREDITATION_STATUSES.map((status) => (
                                <option key={status} value={status}>
                                  {ACCREDITATION_STATUS_LABELS[status]}
                                </option>
                              ))}
                            </select>
                            <input name="accreditationProvider" aria-label={c.seats.provider} placeholder={c.seats.provider} defaultValue={seat.accreditationProvider ?? ''} className={inputClass} />
                            <input name="accreditationUrl" aria-label={c.seats.url} placeholder={c.seats.urlPlaceholder} defaultValue={seat.accreditationUrl ?? ''} className={inputClass} />
                            <input name="accreditationEvidence" aria-label={c.seats.evidence} placeholder={c.seats.evidencePlaceholder} defaultValue={seat.accreditationEvidence ?? ''} className={inputClass} />
                            <Button type="submit" size="sm" variant="outline">
                              {c.seats.recordButton}
                            </Button>
                          </form>
                        </details>
                      ) : null}
                    </td>
                    <td>
                      {c.seats.member[seat.member]}
                      {view.canEdit && seat.status === 'ACTIVE' ? (
                        <>
                          <form action={inviteInvestor.bind(null, dealId, seat.id)} className="mt-1 flex gap-1">
                            <input name="email" type="email" required aria-label={t.fill(c.seats.inviteTo, { reference: seat.reference })} placeholder={c.seats.email} className={inputClass} />
                            <Button type="submit" size="sm" variant="outline">
                              {c.seats.invite}
                            </Button>
                          </form>
                          <form action={withdrawSeat.bind(null, dealId, seat.id)} className="mt-1">
                            <Button type="submit" size="sm" variant="ghost">
                              {c.seats.withdraw}
                            </Button>
                          </form>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager label={c.seats.pages} base={base} links={pagerLinks({ ...seats.data, itemCount: seats.data.items.length }, seatsAt, keepParams(search), 'seats')} />
          </>
        )}
        {view.canEdit ? (
          <form action={addSeat.bind(null, dealId)} className="grid gap-2 sm:grid-cols-5">
            <input name="label" required aria-label={c.seats.investorName} placeholder={c.seats.investorPlaceholder} className={`${inputClass} sm:col-span-2`} />
            <input name="reference" required aria-label={c.seats.reference} placeholder={c.seats.referencePlaceholder} className={inputClass} />
            <input name="commitment" aria-label={c.seats.commitment} placeholder={t.fill(c.seats.commitmentPlaceholder, { currency: view.currency })} inputMode="decimal" className={inputClass} />
            <select name="accreditationStatus" aria-label={c.seats.accreditationStatus} className={inputClass}>
              {ACCREDITATION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {ACCREDITATION_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
            <div className="sm:col-span-5">
              <Button type="submit" size="sm">
                {c.seats.add}
              </Button>
            </div>
          </form>
        ) : null}
      </Section>

      <Section title={c.investorView.title}>
        <p>
          {c.investorView.body}{' '}
          {view.published ? t.fill(c.investorView.published, { version: view.published.version, date: view.published.publishedAt.slice(0, 10) }) : c.investorView.notPublished}
        </p>
        <div className="flex gap-2">
          <Link className="text-sm underline" href={preview ? base : `${base}?preview=1`}>
            {preview ? c.investorView.hidePreview : c.investorView.preview}
          </Link>
          {view.canPublish ? (
            <form action={publish.bind(null, dealId)}>
              <Button type="submit" size="sm">
                {t.fill(c.investorView.publish, { version: (view.published?.version ?? 0) + 1 })}
              </Button>
            </form>
          ) : null}
        </div>
        {previewResult ? previewResult.kind === 'ok' ? <InvestorSections c={c} t={t} content={previewResult.data} /> : <ApiState result={previewResult} /> : null}
      </Section>
    </div>
  );
}

/** An investor's own page: their seat, and the latest published view (nothing else of the pact). */
async function InvestorPage({ dealId, t }: { dealId: string; t: I18n }) {
  const c = t.m.spv;
  const result = await apiGet<Mine>(`/v1/deals/${dealId}/spv/mine`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const { seat, view, guardrail } = result.data;
  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {guardrail}
      </p>
      <Section title={c.mine.title}>
        <p>
          <Slots
            text={c.mine.seat}
            slots={{
              label: seat.label,
              reference: <span className="text-xs text-muted-foreground">{seat.reference}</span>,
              commitment: seat.commitment ? formatAmount(seat.commitment, seat.currency, { fraction: 'trim' }) : c.mine.notRecorded,
              accreditation: seat.accreditationLabel,
              provider: seat.accreditationProvider ? ` (${seat.accreditationProvider})` : '',
            }}
          />
        </p>
      </Section>
      {view ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t.fill(c.mine.version, { version: view.version, date: view.publishedAt.slice(0, 10), vehicle: view.content.meta.vehicleName })}
          </p>
          <InvestorSections c={c} t={t} content={view.content} />
        </>
      ) : (
        <p className="text-muted-foreground">{c.mine.notPublished}</p>
      )}
    </div>
  );
}

function InvestorSections({ content, c, t }: { content: InvestorContent; c: Copy; t: I18n }) {
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, content.meta.currency, { fraction: 'trim' }));
  return (
    <div className="flex flex-col gap-4">
      <ClaimsSection c={c.claims} claims={content.claims} />
      <RoundSection c={c} t={t} check={content.capTable} money={money} citations={null} />
      <EconomicsSection conventions={c.conventions} c={c.economics} economics={content.economics} money={money} />
      <ScenariosSection c={c.scenarios} scenarios={content.scenarios} money={money} label={content.meta.scenarioLabel} />
    </div>
  );
}

function RoundSection({ check, money, citations, c: all, t }: { check: RoundCheck; money: (value: string | null) => string; citations: ReactNode; c: Copy; t: I18n }) {
  const c = all.round;
  return (
    <Section title={c.title}>
      {check.pricePerShare === null ? (
        <p className="text-muted-foreground">{c.none}</p>
      ) : (
        <>
          <table className="w-full text-left">
            <caption className="sr-only">{c.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.figure}</th>
                <th scope="col" className="text-right">{c.stated}</th>
                <th scope="col" className="text-right">{c.recomputed}</th>
                <th scope="col">{c.check}</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-border">
                <td>{c.preMoney}</td>
                <td className="text-right" data-numeric>{money(check.preMoney.stated)}</td>
                <td className="text-right" data-numeric>{money(check.preMoney.recomputed)}</td>
                <td>{tie(check.preMoney.ties, c)}</td>
              </tr>
              <tr className="border-t border-border">
                <td>{c.roundSize}</td>
                <td className="text-right" data-numeric>{money(check.roundSize.stated)}</td>
                <td className="text-right" data-numeric>{money(check.roundSize.recomputed)}</td>
                <td>{tie(check.roundSize.ties, c)}</td>
              </tr>
              <tr className="border-t border-border">
                <td>{c.postShares}</td>
                <td className="text-right" data-numeric>{grouped(check.postRoundShares.stated)}</td>
                <td className="text-right" data-numeric>{grouped(check.postRoundShares.recomputed)}</td>
                <td>
                  {tie(check.postRoundShares.ties, c)} {check.explainedBy ? <span className="text-xs">{t.fill(c.offBy, { names: check.explainedBy.join(all.listAnd) })}</span> : null}
                </td>
              </tr>
            </tbody>
          </table>
          {citations}
          {check.conversions.length ? (
            <table className="w-full text-left">
              <caption className="text-left text-xs font-bold uppercase tracking-wide text-muted-foreground">{c.conversions}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.instrument}</th>
                  <th scope="col" className="text-right">{c.principal}</th>
                  <th scope="col">{c.terms}</th>
                  <th scope="col" className="text-right">{c.price}</th>
                  <th scope="col" className="text-right">{c.shares}</th>
                  <th scope="col">{c.proRata}</th>
                </tr>
              </thead>
              <tbody>
                {check.conversions.map((entry) => (
                  <tr key={entry.securityId} className="border-t border-border">
                    <td>{entry.securityId}</td>
                    <td className="text-right" data-numeric>{money(entry.principal)}</td>
                    <td>
                      {t.fill(c.convertsOn, {
                        terms: [entry.cap ? t.fill(c.cap, { amount: money(entry.cap) }) : null, entry.discount ? t.fill(c.discount, { ratio: formatRatio(entry.discount) }) : null, entry.mfnFrom ? t.fill(c.mfn, { from: entry.mfnFrom }) : null].filter(Boolean).join(', ') || '—',
                        basis: c.bases[entry.basis === 'CAP' ? 'CAP' : entry.basis === 'DISCOUNT' ? 'DISCOUNT' : 'ROUND'],
                      })}
                    </td>
                    <td className="text-right" data-numeric>{entry.price}</td>
                    <td className="text-right" data-numeric>{grouped(entry.shares)}</td>
                    <td>{entry.proRata ? c.yes : c.no}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <Conventions label={all.conventions} items={check.conventions} />
        </>
      )}
    </Section>
  );
}

function ClaimsSection({ claims, c }: { claims: Claim[]; c: Copy['claims'] }) {
  return (
    <Section title={c.title}>
      {claims.length === 0 ? (
        <p className="text-muted-foreground">{c.none}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {claims.map((claim) => (
            <li key={claim.statement}>
              <Badge variant={CLAIM_BADGE[claim.status] ?? 'draft'}>{(c.status as Record<string, string>)[claim.status] ?? claim.status.toLowerCase()}</Badge> “{claim.statement}” <span className="text-muted-foreground">{claim.rationale}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function EconomicsSection({ economics, money, c, conventions }: { economics: Economics; money: (value: string | null) => string; c: Copy['economics']; conventions: string }) {
  return (
    <Section title={c.title}>
      <dl className="grid gap-3 sm:grid-cols-5">
        <Figure label={c.commitments} value={money(economics.commitments)} />
        <Figure label={c.managementFee} value={money(economics.feeAmount)} />
        <Figure label={c.expenses} value={money(economics.expenseAmount)} />
        <Figure label={c.invested} value={money(economics.invested)} />
        <Figure label={c.feeLoad} value={formatRatio(economics.feeLoad)} />
      </dl>
      <table className="w-full text-left">
        <caption className="sr-only">{c.caption}</caption>
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col">{c.term}</th>
            <th scope="col">{c.agreement}</th>
            <th scope="col">{c.summary}</th>
            <th scope="col">{c.check}</th>
          </tr>
        </thead>
        <tbody>
          {economics.comparisons.map((comparison) => (
            <tr key={comparison.term} className="border-t border-border">
              <td>{comparison.label}</td>
              <td>{comparison.agreement ?? '—'}</td>
              <td>{comparison.summary ?? '—'}</td>
              <td>{comparison.matches === null ? <Badge variant="draft">{c.notStated}</Badge> : comparison.matches ? <Badge variant="reviewed">{c.matches}</Badge> : <Badge variant="danger">{c.differs}</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Conventions label={conventions} items={economics.conventions} />
    </Section>
  );
}

function ScenariosSection({ scenarios, money, label, c }: { scenarios: Scenarios; money: (value: string | null) => string; label: string; c: Copy['scenarios'] }) {
  return (
    <Section title={c.title}>
      <p className="text-xs">
        <Badge variant="calculation">{label}</Badge>
      </p>
      {scenarios.unavailable ? (
        <p className="text-muted-foreground">{scenarios.unavailable}</p>
      ) : (
        <table className="w-full text-left">
          <caption className="sr-only">{c.caption}</caption>
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col">{c.scenario}</th>
              <th scope="col" className="text-right">{c.exit}</th>
              <th scope="col" className="text-right">{c.share}</th>
              <th scope="col" className="text-right">{c.proceeds}</th>
              <th scope="col" className="text-right">{c.carry}</th>
              <th scope="col" className="text-right">{c.net}</th>
              <th scope="col" className="text-right">{c.netMultiple}</th>
            </tr>
          </thead>
          <tbody>
            {scenarios.items.map((item) => (
              <tr key={item.scenario} className="border-t border-border">
                <td>{(c.names as Record<string, string>)[item.scenario] ?? item.scenario.charAt(0) + item.scenario.slice(1).toLowerCase()}</td>
                <td className="text-right" data-numeric>{item.exitMultiple}×</td>
                <td className="text-right" data-numeric>{formatRatio(item.ownership)}</td>
                <td className="text-right" data-numeric>{money(item.proceeds)}</td>
                <td className="text-right" data-numeric>{money(item.carry)}</td>
                <td className="text-right" data-numeric>{money(item.netToInvestors)}</td>
                <td className="text-right" data-numeric>{item.netMultiple}×</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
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
