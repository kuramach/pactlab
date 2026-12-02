import { AiBadge, Badge, Button, Card, CardContent, CardHeader, CardTitle, HumanBadge, DateField } from '@pactlab/ui';
import Link from 'next/link';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { apiGet } from '../../_lib/api';
import { can, type DealViewer } from '../../_lib/viewer';
import { formatMoney } from '../../../metrics/_lib/format';
import { PersonaCard, PersonaIcon } from '../../../valuation/_lib/persona-card';
import {
  CASE_LABELS,
  DECISION_LABELS,
  formatDelta,
  latestByPersona,
  LEVER_LABELS,
  pricingMessage,
  type EvaluationView,
  type PricingView,
  type TermBatchView,
  type TermLever,
} from '../../../valuation/_lib/pricing';
import { acceptCounters, addFinancingContingency, adoptEvaluation, draftBrief, draftTerms, evaluateAs, proposeTerms, saveSellerNotes, setPactPersona } from './pricing-actions';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/** The result of the last action, shown inside the section it came from (batch 1: never only at the top of the page). */
function Notice({ outcome, section }: { outcome: string | undefined; section: 'evaluate' | 'terms' | 'brief' }) {
  const message = pricingMessage(outcome, section);
  if (!message) return null;
  return (
    <p role={message.tone === 'ok' ? 'status' : 'alert'} className={`rounded-md border px-3 py-2 text-sm ${message.tone === 'ok' ? 'border-teal/40 bg-teal/10' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
      {message.text}
    </p>
  );
}

const leverTotal = (evaluation: EvaluationView, lever: TermLever) =>
  evaluation.termMix.lines.filter((line) => line.lever === lever).reduce((total, line) => total + Number(line.amount.amount), 0);

function Delta({ value, t }: { value: string | undefined; t: I18n }) {
  const text = formatDelta(value);
  return text === 'same' ? null : <span className="block text-xs text-muted-foreground">{t.fill(t.m.valuation.pricing.vsActive, { delta: text })}</span>;
}

function Compare({ dealId, view, writer, t }: { dealId: string; view: PricingView; writer: boolean; t: I18n }) {
  const c = t.m.valuation.pricing;
  const columns = latestByPersona(view.evaluations, view.persona.options.map((option) => option.persona));
  if (columns.length === 0) return <p className="text-sm text-muted-foreground">{c.noEvaluation}</p>;
  const option = (persona: string) => view.persona.options.find((entry) => entry.persona === persona);
  const levers = [...new Set(columns.flatMap((column) => column.termMix.lines.map((line) => line.lever)))];
  const rows: { label: string; value: (evaluation: EvaluationView) => string; delta: (evaluation: EvaluationView) => string | undefined; strong?: boolean }[] = [
    { label: c.price, value: (e) => formatMoney(e.termMix.price), delta: (e) => e.deltaToActive?.price, strong: true },
    { label: c.holdbacks, value: (e) => formatMoney(e.termMix.holdbacks), delta: (e) => e.deltaToActive?.holdbacks },
    { label: c.earnout, value: (e) => formatMoney(e.termMix.earnout), delta: (e) => e.deltaToActive?.earnout },
    { label: c.sellerNote, value: (e) => formatMoney(e.termMix.sellerFinancing), delta: (e) => e.deltaToActive?.sellerFinancing },
    { label: c.cashAtClose, value: (e) => formatMoney(e.termMix.cashAtClose), delta: (e) => e.deltaToActive?.cashAtClose, strong: true },
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left">
            <th className="py-2 pr-4 font-medium text-muted-foreground">{c.compare}</th>
            {columns.map((column) => {
              const persona = option(column.persona);
              return (
                <th key={column.id} className="py-2 pr-4 align-bottom">
                  <span className="flex items-center gap-2 font-semibold">
                    {persona ? <PersonaIcon icon={persona.icon} className="h-4 w-4" /> : null}
                    {column.personaLabel}
                  </span>
                  <span className="block text-xs font-normal text-muted-foreground">
                    {column.cases.map((entry) => CASE_LABELS[entry.case]).join(' · ')} · {t.date(column.createdAt)}
                  </span>
                  {view.active?.evaluationId === column.id ? (
                    <HumanBadge className="mt-1">{c.adopted}</HumanBadge>
                  ) : writer ? (
                    <form action={adoptEvaluation.bind(null, dealId, column.id)} className="mt-1">
                      <Button size="sm" variant="outline" type="submit">
                        {c.adopt}
                      </Button>
                    </form>
                  ) : null}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => (
            <tr key={row.label} className={row.strong ? 'font-medium' : ''}>
              <td className="py-1.5 pr-4">{row.label}</td>
              {columns.map((column) => (
                <td key={column.id} className="py-1.5 pr-4">
                  {row.value(column)}
                  <Delta value={row.delta(column)} t={t} />
                </td>
              ))}
            </tr>
          ))}
          {levers.map((lever) => (
            <tr key={lever} className="text-muted-foreground">
              <td className="py-1.5 pr-4 pl-3">↳ {LEVER_LABELS[lever]}</td>
              {columns.map((column) => (
                <td key={column.id} className="py-1.5 pr-4">
                  {leverTotal(column, lever) > 0 ? formatMoney({ amount: leverTotal(column, lever).toFixed(2), currency: column.termMix.currency }) : '—'}
                  <Delta value={column.deltaToActive?.levers[lever]} t={t} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The seller's latest answer to one term, as the buyer sees it. */
function SellerAnswer({ response, currency, t }: { response: TermBatchView['terms'][number]['response']; currency: string; t: I18n }) {
  if (!response) return <span className="text-xs text-muted-foreground">{t.m.valuation.pricing.noAnswer}</span>;
  return (
    <span className="flex flex-col gap-0.5 text-xs">
      <span>
        <Badge variant={response.decision === 'ACCEPT' ? 'reviewed' : response.decision === 'REJECT' ? 'danger' : 'draft'}>{DECISION_LABELS[response.decision]}</Badge>
        {response.counterAmount ? <span className="ml-2 font-medium">{formatMoney({ amount: response.counterAmount, currency })}</span> : null}
      </span>
      {response.note ? <span className="text-muted-foreground">“{response.note}”</span> : null}
    </span>
  );
}

function Terms({ dealId, view, writer, titles, outcome, t }: { dealId: string; view: PricingView; writer: boolean; titles: ReadonlyMap<string, string>; outcome: string | undefined; t: I18n }) {
  const c = t.m.valuation.pricing;
  const latest: TermBatchView | undefined = view.batches[0];
  const proposed = view.batches.find((batch) => batch.proposedAt);
  const agreed = view.batches.find((batch) => batch.agreedAt);
  const countered = proposed && !proposed.agreedAt && proposed.terms.some((term) => term.response?.decision === 'COUNTER');
  return (
    <section id="pricing-terms" className="flex scroll-mt-24 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-bold">{c.proposedTerms}</h3>
        {agreed ? (
          <Link href={`/deals/${dealId}/closing`}>
            <HumanBadge>{t.fill(c.agreed, { version: agreed.version })}</HumanBadge>
          </Link>
        ) : proposed ? <Badge variant="evidence">{t.fill(c.sellerSees, { version: proposed.version })}</Badge> : <Badge variant="draft">{c.nothingProposed}</Badge>}
      </div>
      <Notice outcome={outcome} section="terms" />
      {view.sellerSeesOtherPricing && !agreed ? (
        <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {t.fill(c.staleSeller, { version: proposed?.version ?? '' })}
        </p>
      ) : null}

      {proposed?.initiatedBySide === 'SELLER' && !proposed.agreedAt ? (
        <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {t.fill(c.sellerProposed, { version: proposed.version })}{' '}
          <Link href={`/deals/${dealId}/terms`} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
            {c.answerIt}
          </Link>
        </p>
      ) : proposed && (proposed === latest || !latest || latest.proposedAt) ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            {t.fill(c.proposedOn, { version: proposed.version, date: (proposed.proposedAt ? t.date(proposed.proposedAt) : '') })}
            {proposed.agreedAt ? t.fill(c.agreedOn, { date: t.date(proposed.agreedAt) }) : ''}
            {c.sellerAnswers}
          </p>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-border">
              {proposed.terms.map((term) => (
                <tr key={term.ordinal}>
                  <td className="w-48 py-2 pr-3 font-medium">{LEVER_LABELS[term.lever]}</td>
                  <td className="w-40 py-2 pr-3">{formatMoney({ amount: term.amount, currency: term.currency })}</td>
                  <td className="py-2">
                    <SellerAnswer response={term.response} currency={term.currency} t={t} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {writer && countered ? (
            <form action={acceptCounters.bind(null, dealId, proposed.id)}>
              <Button size="sm" type="submit">
                {t.fill(c.acceptCounters, { version: (latest?.version ?? proposed.version) + 1 })}
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}

      {latest && !latest.proposedAt && writer && !latest.terms.some((term) => term.lever === 'FINANCING_CONTINGENCY') ? (
        // Certainty of close, not price (T-117): never priced, never in the term mix; the seller answers it like any term.
        <details className="rounded-lg border border-dashed border-border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">{c.addContingency}</summary>
          <form action={addFinancingContingency.bind(null, dealId, latest.id)} className="mt-3 grid gap-2 sm:grid-cols-[10rem_10rem_1fr_auto]">
            <input name="amount" inputMode="decimal" required placeholder={t.fill(c.financedAmount, { currency: latest.currency })} aria-label={c.financedAmountLabel} className={inputClass} />
            <DateField name="dueOn" required aria-label={c.inPlaceBy} className={inputClass} clock={t.clock} />
            <input name="note" maxLength={1000} placeholder={c.contingencyNote} aria-label={c.noteForSeller} className={inputClass} />
            <Button size="sm" variant="outline" type="submit">{c.add}</Button>
          </form>
        </details>
      ) : null}
      {latest && !latest.proposedAt ? (
        <form action={saveSellerNotes.bind(null, dealId, latest.id)} className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{t.fill(c.draftNote, { version: latest.version })}</p>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-border">
              {latest.terms.map((term) => (
                <tr key={term.ordinal}>
                  <td className="w-48 py-2 pr-3 font-medium">{LEVER_LABELS[term.lever]}</td>
                  <td className="w-40 py-2 pr-3">
                    {formatMoney({ amount: term.amount, currency: term.currency })}
                    {term.dueOn ? <span className="block text-xs text-muted-foreground">{t.fill(c.inPlace, { date: term.dueOn })}</span> : null}
                  </td>
                  <td className="py-2">
                    <input name={`note-${term.ordinal}`} defaultValue={term.sellerNote} maxLength={1000} placeholder={c.noteOptional} className={inputClass} disabled={!writer} />
                    {term.findingId ? <span className="mt-1 block text-xs text-muted-foreground">{t.fill(c.carries, { title: titles.get(term.findingId) ?? c.findingFallback })}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {writer ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" type="submit" formAction={proposeTerms.bind(null, dealId, latest.id)}>
                {t.fill(c.propose, { version: latest.version })}
              </Button>
              <Button size="sm" variant="outline" type="submit">
                {c.saveNotes}
              </Button>
            </div>
          ) : null}
        </form>
      ) : writer && view.active && !agreed ? (
        <form action={draftTerms.bind(null, dealId)}>
          <Button size="sm" variant="outline" type="submit">
            {c.draftTerms}
          </Button>
        </form>
      ) : null}
    </section>
  );
}

function Brief({ dealId, view, writer, titles, outcome, aiEnabled, t }: { dealId: string; view: PricingView; writer: boolean; titles: ReadonlyMap<string, string>; outcome: string | undefined; aiEnabled: boolean; t: I18n }) {
  const c = t.m.valuation.pricing;
  if (!view.active) return null;
  return (
    <section id="pricing-brief" className="flex scroll-mt-24 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-bold">{c.briefTitle}</h3>
        <AiBadge>{c.aiBadge}</AiBadge>
        {writer ? (
          <form action={draftBrief.bind(null, dealId, view.active.evaluationId)}>
            <Button size="sm" variant="outline" type="submit" disabled={!aiEnabled} title={aiEnabled ? undefined : c.aiOffTitle}>
              {view.brief ? c.redraft : c.draftBrief}
            </Button>
          </form>
        ) : null}
      </div>
      <Notice outcome={outcome} section="brief" />
      {!aiEnabled ? <p className="text-sm text-muted-foreground">{c.aiOff}</p> : null}
      {view.brief ? (
        <ol className="flex flex-col gap-3 text-sm">
          {view.brief.sections.map((section, index) => (
            <li key={index} className="flex flex-col gap-1">
              <span className="font-semibold">{section.heading}</span>
              <span>{section.body}</span>
              <span className="flex flex-wrap gap-1">
                {section.citedFindingIds.map((id) => (
                  <Link key={id} href={`/deals/${dealId}/findings/${id}`}>
                    <Badge variant="reviewed">{titles.get(id) ?? c.findingFallback}</Badge>
                  </Link>
                ))}
              </span>
            </li>
          ))}
        </ol>
      ) : aiEnabled ? (
        <p className="text-sm text-muted-foreground">{c.briefHint}</p>
      ) : null}
    </section>
  );
}

/**
 * Buyer personas (T-105): price the same accepted findings through another
 * lens in one action, compare against the active pricing, adopt one, propose
 * versioned terms, see the seller's answers, and draft the brief. Buyer-only.
 */
export async function PricingPanel({ dealId, viewer, outcome }: { dealId: string; viewer: DealViewer; outcome: string | undefined }) {
  const t = await getI18n();
  const c = t.m.valuation.pricing;
  const [result, ai] = await Promise.all([apiGet<PricingView>(`/v1/deals/${encodeURIComponent(dealId)}/pricing`), apiGet<{ enabled: boolean }>('/v1/ai/status')]);
  if (result.kind !== 'ok') return null;
  const view = result.data;
  // The titles of just the findings these terms carry: a lookup by id (T-126).
  const carried = [...new Set(JSON.stringify(view).match(/"findingId":"[0-9a-f-]{36}"/g)?.map((entry) => entry.slice(13, -1)) ?? [])].slice(0, 100);
  const accepted = carried.length > 0 ? await apiGet<{ items: { id: string; title: string }[] }>(`/v1/deals/${encodeURIComponent(dealId)}/findings?ids=${carried.join(',')}&limit=100`) : null;
  const writer = can.draft(viewer.role);
  const titles = new Map((accepted?.kind === 'ok' ? accepted.data.items : []).map((finding) => [finding.id, finding.title]));
  const label = (persona: string) => view.persona.options.find((option) => option.persona === persona)?.label ?? persona;
  const active = view.evaluations.find((evaluation) => evaluation.id === view.active?.evaluationId);

  return (
    <Card id="pricing" className="scroll-mt-24">
      <CardHeader className="flex flex-row flex-wrap items-center gap-2">
        <CardTitle className="mr-auto">{t.fill(c.pricedAs, { persona: active ? active.personaLabel : label(view.persona.effective) })}</CardTitle>
        <Badge variant="neutral">{c.buyerOnly}</Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-6 text-sm">
        <p className="text-muted-foreground">
          {c.intro}
        </p>
        <Notice outcome={outcome} section="evaluate" />
        {writer ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">{c.chooseHint}</p>
            <div className="grid gap-3 md:grid-cols-3">
              {view.persona.options.map((option) => {
                const chosen = option.persona === view.persona.effective;
                return (
                  <form key={option.persona} action={setPactPersona.bind(null, dealId)} className="relative h-full">
                    {/* The whole card selects the persona for this pact (batch 2); Evaluate sits above it as its own action. */}
                    <button
                      type="submit"
                      name="persona"
                      value={option.persona}
                      aria-pressed={chosen}
                      aria-label={t.fill(chosen ? c.isPersona : c.usePersona, { label: option.label })}
                      className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <div className="pointer-events-none relative h-full">
                      <PersonaCard
                        option={option}
                        selected={chosen}
                        control={chosen ? <Badge variant="neutral">{c.thisPact}</Badge> : undefined}
                        footer={
                          <Button size="sm" variant={chosen ? 'default' : 'outline'} type="submit" name="persona" value={option.persona} formAction={evaluateAs.bind(null, dealId)} className="pointer-events-auto relative z-10">
                            {t.fill(c.evaluateAs, { label: option.label })}
                          </Button>
                        }
                      />
                    </div>
                  </form>
                );
              })}
            </div>
            {view.persona.pact ? (
              <form action={setPactPersona.bind(null, dealId)}>
                <Button type="submit" name="persona" value="" variant="link" size="sm">
                  {t.fill(c.useDefault, { label: label(view.persona.organizationDefault ?? 'VALUE_INVESTOR') })}
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}

        <Compare dealId={dealId} view={view} writer={writer} t={t} />
        <Terms dealId={dealId} view={view} writer={writer} titles={titles} outcome={outcome} t={t} />
        <Brief dealId={dealId} view={view} writer={writer} titles={titles} outcome={outcome} aiEnabled={ai.kind === 'ok' ? ai.data.enabled : false} t={t} />
      </CardContent>
    </Card>
  );
}
