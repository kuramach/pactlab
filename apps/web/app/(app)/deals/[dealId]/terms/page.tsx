import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, HumanBadge, DateField } from '@pactlab/ui';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { formatMoney } from '../../../metrics/_lib/format';
import { DECISION_LABELS, LEVER_LABELS, type SellerTermsView } from '../../../valuation/_lib/pricing';
import { parseDealParam } from '../../../valuation/_lib/view';
import Link from 'next/link';
import { acceptAllTerms, acceptCounters, draftOwnTerms, proposeOwnTerms, respondToTerms } from './actions';

// Per-user: reads the session.
export const dynamic = 'force-dynamic';

const DRAFT_LEVERS = ['PURCHASE_PRICE', 'ESCROW', 'INDEMNITY', 'EARNOUT', 'SELLER_FINANCING', 'PRICE_REDUCTION', 'REMEDIATION_COST', 'RETENTION', 'FINANCING_CONTINGENCY', 'WORKING_CAPITAL_PEG'] as const;

/** The seller's own version (T-107): a draft to check and propose, or a form to write one. */
function SellerVersion({ dealId, view, open, t }: { dealId: string; view: SellerTermsView; open: boolean; t: I18n }) {
  const c = t.m.terms.draft;
  if (view.side !== 'SELLER') return null;
  if (view.draft) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t.fill(c.title, { version: view.draft.version })}</CardTitle>
          <CardDescription>{c.onlyYours}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-border">
              {view.draft.terms.map((term) => (
                <tr key={term.ordinal}>
                  <td className="py-2 pr-4 font-medium">{LEVER_LABELS[term.lever]}</td>
                  <td className="py-2 pr-4">{formatMoney({ amount: term.amount, currency: term.currency })}</td>
                  <td className="py-2 text-muted-foreground">{term.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <form action={proposeOwnTerms.bind(null, dealId, view.draft.id)}>
            <Button type="submit">{t.fill(c.propose, { version: view.draft.version })}</Button>
          </form>
        </CardContent>
      </Card>
    );
  }
  if (open && view.proposed?.initiatedBySide === 'SELLER') return null;
  const currency = view.proposed?.currency ?? 'USD';
  return (
    <details className="rounded-xl border border-dashed border-border p-4">
      <summary className="cursor-pointer font-semibold">{c.summary}</summary>
      <form action={draftOwnTerms.bind(null, dealId)} className="mt-4 flex flex-col gap-3 text-sm">
        <input type="hidden" name="currency" value={currency} />
        <p className="text-muted-foreground">{t.fill(c.intro, { currency })}</p>
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="grid gap-2 sm:grid-cols-[12rem_10rem_1fr]">
            <select name={`lever-${row}`} defaultValue={row === 0 ? 'PURCHASE_PRICE' : DRAFT_LEVERS[row] ?? 'ESCROW'} className={inputClass} aria-label={t.fill(c.termN, { n: row + 1 })} disabled={row === 0}>
              {DRAFT_LEVERS.map((lever) => (
                <option key={lever} value={lever}>
                  {LEVER_LABELS[lever]}
                </option>
              ))}
            </select>
            {row === 0 ? <input type="hidden" name="lever-0" value="PURCHASE_PRICE" /> : null}
            <input name={`amount-${row}`} inputMode="decimal" required={row === 0} placeholder={row === 0 ? c.purchasePrice : c.amountOptional} className={inputClass} aria-label={t.fill(c.amountFor, { n: row + 1 })} />
            <input name={`note-${row}`} maxLength={1000} placeholder={c.noteOptional} className={inputClass} aria-label={t.fill(c.noteFor, { n: row + 1 })} />
            {row > 0 ? <DateField name={`due-${row}`} className={inputClass} wrapperClassName="sm:col-start-2" aria-label={t.fill(c.financingBy, { n: row + 1 })} clock={t.clock} /> : null}
          </div>
        ))}
        <div>
          <Button type="submit" variant="outline">
            {c.submit}
          </Button>
        </div>
      </form>
    </details>
  );
}

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * The terms the buyer proposed (T-105), as everyone on the pact sees them, and
 * where the seller answers (batch 1): accept, reject or counter each term.
 * Nothing about how the terms were priced reaches this page.
 */
export default async function ProposedTermsPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.terms;
  const dealId = parseDealParam((await params).dealId);
  const outcome = (await searchParams)['outcome'];
  if (!dealId) return <EmptyState title={c.chooseDeal.title} description={c.chooseDeal.description} />;
  const result = await apiGet<SellerTermsView>(`/v1/deals/${encodeURIComponent(dealId)}/terms/proposed`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const proposed = result.data.proposed;
  const view = result.data;
  if (!proposed) {
    return (
      <div className="flex max-w-5xl flex-col gap-4">
        <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />
        <EmptyState title={c.none.title} description={c.none.description} />
        <SellerVersion dealId={dealId} view={view} open={false} t={t} />
      </div>
    );
  }
  const open = proposed.canRespond;
  const live = !proposed.agreedAt && !proposed.declinedAt;
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-2">
          <div className="mr-auto flex flex-col gap-1.5">
            <CardTitle>{c.proposed.title}</CardTitle>
            <CardDescription>
              {t.fill(c.proposed.versionBy, { version: proposed.version, side: c.sideNames[proposed.initiatedBySide], date: t.date(proposed.proposedAt) })}{' '}
              {proposed.declinedAt
                ? c.proposed.declined
                : proposed.agreedAt
                  ? t.fill(c.proposed.agreedOn, { date: t.date(proposed.agreedAt) })
                  : open
                    ? t.fill(c.proposed.open, { side: c.sideNamesCapital[proposed.initiatedBySide] })
                    : t.fill(c.proposed.waiting, { side: c.sideNamesCapital[proposed.initiatedBySide === 'BUYER' ? 'SELLER' : 'BUYER'] })}
            </CardDescription>
          </div>
          {proposed.agreedAt ? <HumanBadge>{t.fill(c.proposed.agreedBadge, { version: proposed.version })}</HumanBadge> : <Badge variant="evidence">{`v${proposed.version}`}</Badge>}
        </CardHeader>
        <CardContent>
          <form action={respondToTerms.bind(null, dealId)} className="flex flex-col gap-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{c.proposed.term}</th>
                  <th className="py-2 pr-4 font-medium">{c.proposed.amount}</th>
                  <th className="py-2 pr-4 font-medium">{c.proposed.note}</th>
                  <th className="py-2 font-medium">{open ? c.proposed.yourAnswer : c.proposed.answer}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border align-top">
                {proposed.terms.map((term) => (
                  <tr key={term.ordinal}>
                    <td className="py-3 pr-4 font-medium">{LEVER_LABELS[term.lever]}</td>
                    <td className="py-3 pr-4">
                      {formatMoney({ amount: term.amount, currency: term.currency })}
                      {term.dueOn ? <span className="block text-xs text-muted-foreground">{t.fill(c.proposed.financingBy, { date: term.dueOn })}</span> : null}
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground">{term.sellerNote || '—'}</td>
                    <td className="py-3">
                      {term.response ? (
                        <p className="mb-2 text-xs">
                          <Badge variant={term.response.decision === 'ACCEPT' ? 'reviewed' : term.response.decision === 'REJECT' ? 'danger' : 'draft'}>{DECISION_LABELS[term.response.decision]}</Badge>
                          {term.response.counterAmount ? <span className="ml-2 font-medium">{formatMoney({ amount: term.response.counterAmount, currency: term.currency })}</span> : null}
                          {term.response.note ? <span className="ml-2 text-muted-foreground">“{term.response.note}”</span> : null}
                        </p>
                      ) : null}
                      {open ? (
                        <fieldset className="flex flex-col gap-2">
                          <legend className="sr-only">{t.fill(c.proposed.answerFor, { term: LEVER_LABELS[term.lever] })}</legend>
                          <div className="flex flex-wrap gap-3">
                            {(['ACCEPT', 'REJECT', 'COUNTER'] as const).map((decision) => (
                              <label key={decision} className="flex items-center gap-1.5">
                                <input type="radio" name={`decision-${term.ordinal}`} value={decision} className="h-4 w-4 accent-foreground" />
                                {decision === 'ACCEPT' ? c.proposed.accept : decision === 'REJECT' ? c.proposed.reject : c.proposed.counter}
                              </label>
                            ))}
                          </div>
                          <input name={`counter-${term.ordinal}`} inputMode="decimal" placeholder={t.fill(c.proposed.counterAmount, { currency: term.currency })} className={inputClass} />
                          <input name={`note-${term.ordinal}`} maxLength={1000} placeholder={t.fill(c.proposed.noteFor, { side: c.sideNames[proposed.initiatedBySide] })} className={inputClass} />
                        </fieldset>
                      ) : !term.response ? (
                        <span className="text-xs text-muted-foreground">{c.proposed.noAnswer}</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {open ? (
              <div className="flex flex-wrap gap-2">
                <Button type="submit">{c.proposed.send}</Button>
                <Button type="submit" variant="outline" formAction={acceptAllTerms.bind(null, dealId, proposed.terms.map((term) => term.ordinal))}>
                  {c.proposed.acceptAll}
                </Button>
              </div>
            ) : null}
          </form>
          {proposed.canAcceptCounters ? (
            <form action={acceptCounters.bind(null, dealId, proposed.id)} className="mt-4">
              <Button type="submit">{c.proposed.acceptCounters}</Button>
            </form>
          ) : null}
          {proposed.agreedAt && !proposed.declinedAt ? (
            <Link href={`/deals/${dealId}/closing`} className="mt-4 inline-block font-semibold text-indigo-ink underline-offset-4 hover:underline">
              {c.proposed.signAndClose}
            </Link>
          ) : null}
        </CardContent>
      </Card>
      {!live || proposed.initiatedBySide === 'BUYER' ? <SellerVersion dealId={dealId} view={view} open={live} t={t} /> : null}
    </div>
  );
}
