import type { Page, StructuringEventView, StructuringStepView, StructuringView } from '@pactlab/contracts';
import { ADVISOR_CAPACITIES, STRUCTURING_REFERENCES } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, FileDrop } from '@pactlab/ui';
import { Landmark } from 'lucide-react';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { keepParams, Pager, pageApiQuery, pagerLinks, readPage } from '../../../../_components/pager';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { attachDocument, endSeat, openTrack, recordBurnReserve, recordEntry, seatAdvisor } from './actions';

export const dynamic = 'force-dynamic';

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const label = 'flex flex-col gap-1 text-xs font-medium';
const WINDOW_VARIANT = { OPEN: 'calculation', AT_RISK: 'draft', CLOSED: 'danger' } as const satisfies Record<StructuringView['window']['window'], 'calculation' | 'draft' | 'danger'>;
const REFERENCE_VARIANT = { SETTLED: 'reviewed', AUTHORITY: 'evidence', PRACTITIONER: 'neutral' } as const;

/** The notice every structuring surface carries (T-122). */
function Notice({ text }: { text: string }) {
  return (
    <p role="note" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950">
      {text}
    </p>
  );
}

/** The fields a step's "done" record holds, by the kind of record the step keeps. */
function RecordFields({ step, currency, t }: { step: StructuringStepView; currency: string; t: I18n }) {
  const f = t.m.structuring.fields;
  if (step.record === 'NOTE_TERMS')
    return (
      <>
        <label className={label}>
          {f.principal}
          <input name="principal" inputMode="decimal" required className={field} />
        </label>
        <label className={label}>
          {f.currency}
          <input name="currency" defaultValue={currency} maxLength={3} required className={field} />
        </label>
        <label className={label}>
          {f.rate}
          <input name="rate" inputMode="decimal" required className={field} />
        </label>
        <label className={label}>
          {f.afr}
          <input name="afr" inputMode="decimal" required className={field} />
        </label>
        <label className={label}>
          {f.schedule}
          <input name="schedule" required className={field} />
        </label>
        <label className={label}>
          {f.noteDate}
          <input name="noteDate" type="date" required className={field} />
        </label>
      </>
    );
  if (step.record === 'TRANSFER')
    return (
      <>
        <label className={label}>
          {f.trustName}
          <input name="trustName" required className={field} />
        </label>
        <label className={label}>
          {f.trusteeName}
          <input name="trusteeName" required className={field} />
        </label>
      </>
    );
  if (step.record === 'REPAYMENT') return <PaymentFields currency={currency} t={t} />;
  return null;
}

function PaymentFields({ currency, t }: { currency: string; t: I18n }) {
  const f = t.m.structuring.fields;
  return (
    <>
      <label className={label}>
        {f.amount}
        <input name="amount" inputMode="decimal" required className={field} />
      </label>
      <label className={label}>
        {f.currency}
        <input name="currency" defaultValue={currency} maxLength={3} required className={field} />
      </label>
      <label className={label}>
        {f.paidOn}
        <input name="paidOn" type="date" required className={field} />
      </label>
      <label className={label}>
        {f.reference}
        <input name="reference" className={field} />
      </label>
    </>
  );
}

function StepCard({ dealId, track, step, view, t }: { dealId: string; track: string; step: StructuringStepView; view: StructuringView; t: I18n }) {
  const s = t.m.structuring;
  const words = s.steps[step.key as keyof typeof s.steps];
  const when = (iso: string) => t.fill(s.utc, { when: iso.replace('T', ' ').slice(0, 16) });
  const hidden = (
    <>
      <input type="hidden" name="track" value={track} />
      <input type="hidden" name="step" value={step.key} />
    </>
  );
  const details = step.details;
  return (
    <li className="flex flex-col gap-3 border-b border-border pb-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{words.title}</span>
        <Badge variant={step.done ? 'calculation' : 'neutral'}>{step.done ? s.step.done : s.step.notDone}</Badge>
        {step.done && step.confirmer ? <Badge variant={step.confirmed ? 'reviewed' : 'draft'}>{step.confirmed ? s.step.confirmed : s.step.awaiting}</Badge> : null}
        {step.lateForWindow ? <Badge variant="danger">{s.step.late}</Badge> : null}
      </div>
      <p className="text-muted-foreground">{words.hint}</p>
      <p className="text-xs text-muted-foreground">
        {t.fill(s.step.owner, { owner: s.capacities[step.owner] })} · {step.confirmer ? t.fill(s.step.confirmer, { confirmer: s.capacities[step.confirmer] }) : s.step.noConfirmer}
      </p>
      {details && step.record === 'NOTE_TERMS' ? (
        <p>
          {t.money({ amount: details['principal'] ?? '0', currency: details['currency'] ?? view.pactCurrency })} · {t.fill(s.fields.rateBesideAfr, { rate: details['rate'] ?? '', afr: details['afr'] ?? '' })} · {details['schedule']}
        </p>
      ) : null}
      {details && step.record === 'TRANSFER' ? <p>{t.fill(s.sellerOfRecord.trust, { trust: details['trustName'] ?? '', trustee: details['trusteeName'] ?? '' })}</p> : null}
      {details && step.record === 'REPAYMENT' ? <p>{t.fill(s.closing.repaid, { amount: t.money({ amount: details['amount'] ?? '0', currency: details['currency'] ?? view.pactCurrency }), on: details['paidOn'] ?? '', reference: details['reference'] ?? '' })}</p> : null}

      {step.evidence ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium">{s.step.documents}</p>
          {step.documents.length === 0 ? (
            <p className="text-muted-foreground">{s.step.noDocuments}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {step.documents.map((document) => (
                <li key={document.id}>
                  <a className="underline" href={`/deals/${dealId}/structuring/documents/${document.id}`}>
                    {document.fileName}
                  </a>{' '}
                  <span className="text-muted-foreground">
                    · {document.uploadedBy} · {when(document.uploadedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <form action={attachDocument.bind(null, dealId)} className="flex flex-wrap items-end gap-2">
            {hidden}
            <div className={label}>
              {s.step.attach}
              <FileDrop name="file" accept="application/pdf" required compact formats={['PDF']} label={s.step.attach} copy={t.m.common.fileDrop} />
            </div>
            <Button type="submit" size="sm" variant="outline">
              {s.step.attachButton}
            </Button>
          </form>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        {!step.done ? (
          <form action={recordEntry.bind(null, dealId)} className="grid gap-2 sm:grid-cols-3">
            {hidden}
            <input type="hidden" name="kind" value="DONE" />
            <RecordFields step={step} currency={view.pactCurrency} t={t} />
            <label className={`${label} sm:col-span-2`}>
              {s.step.note}
              <input name="note" className={field} />
            </label>
            <div className="flex items-end">
              <Button type="submit" size="sm">
                {s.step.markDone}
              </Button>
            </div>
          </form>
        ) : (
          <>
            {step.canConfirm ? (
              <form action={recordEntry.bind(null, dealId)} className="flex items-end gap-2">
                {hidden}
                <input type="hidden" name="kind" value="CONFIRMED" />
                <label className={label}>
                  {s.step.note}
                  <input name="note" className={field} />
                </label>
                <Button type="submit" size="sm">
                  {s.step.confirm}
                </Button>
              </form>
            ) : null}
            <form action={recordEntry.bind(null, dealId)}>
              {hidden}
              <input type="hidden" name="kind" value="REOPENED" />
              <Button type="submit" size="sm" variant="ghost">
                {s.step.reopen}
              </Button>
            </form>
          </>
        )}
      </div>

      {step.record === 'PAYMENTS' ? (
        <form action={recordEntry.bind(null, dealId)} className="grid gap-2 sm:grid-cols-5">
          {hidden}
          <input type="hidden" name="kind" value="PAYMENT" />
          <PaymentFields currency={view.pactCurrency} t={t} />
          <div className="flex items-end">
            <Button type="submit" size="sm" variant="outline">
              {s.fields.recordPayment}
            </Button>
          </div>
        </form>
      ) : null}

      <form action={recordEntry.bind(null, dealId)} className="flex flex-wrap items-end gap-2">
        {hidden}
        <input type="hidden" name="kind" value="NOTE" />
        <label className={label}>
          {s.step.note}
          <input name="note" required className={field} />
        </label>
        <Button type="submit" size="sm" variant="outline">
          {s.step.addNote}
        </Button>
      </form>

      {step.entries.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-xs font-medium">{s.step.history}</summary>
          <ul className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
            {step.entries.map((entry) => (
              <li key={entry.id}>
                {t.fill(s.step.entry, { kind: s.step.kinds[entry.kind], name: entry.by, capacity: s.capacities[entry.capacity], when: when(entry.at) })}
                {entry.note ? ` · ${entry.note}` : ''}
                {entry.kind === 'PAYMENT' && entry.details ? ` · ${t.money({ amount: entry.details['amount'] ?? '0', currency: entry.details['currency'] ?? view.pactCurrency })} · ${entry.details['paidOn'] ?? ''}` : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

/**
 * Seller pre-sale structuring readiness (T-122): the structuring window, the strategy tracks worked as a
 * checklist with evidence and advisor confirmations, the advisor seats, the CPA's tax-burn reserve and the
 * seller of record. The seller's party only; Pactlab gives no tax or legal advice.
 */
export default async function StructuringPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const s = t.m.structuring;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = search['outcome'];
  const position = readPage(search, 'trail');
  const [result, trail] = await Promise.all([apiGet<StructuringView>(`/v1/deals/${dealId}/structuring`), apiGet<Page<StructuringEventView>>(`/v1/deals/${dealId}/structuring/events?${pageApiQuery(position)}`)]);
  if (result.kind === 'forbidden' || result.kind === 'not-found') return <EmptyState title={s.notAvailable.title} description={s.notAvailable.description} />;
  if (result.kind !== 'ok') return <ApiState result={result} t={t} />;
  const view = result.data;
  const when = (iso: string) => t.fill(s.utc, { when: iso.replace('T', ' ').slice(0, 16) });
  const windowState = view.window;

  return (
    <div className="flex flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={s.outcomes} t={t} />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-3">
          <Landmark aria-hidden className="mt-0.5 h-5 w-5 text-indigo-ink" />
          <div className="mr-auto flex flex-col gap-1">
            <CardTitle>{s.header.title}</CardTitle>
            <CardDescription>
              {s.header.description} {s.header.buyerNever}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <Notice text={s.notice} />
          <p>{t.fill(s.header.youAre, { capacity: s.capacities[view.me.capacity] })}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.window.title}</CardTitle>
          <CardDescription>{s.window.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={WINDOW_VARIANT[windowState.window]}>{s.window.states[windowState.window]}</Badge>
            <span>{t.fill(s.window.explain[windowState.window], { when: windowState.since ? when(windowState.since) : '' })}</span>
          </div>
          {windowState.changes.length > 0 ? (
            <div>
              <p className="text-xs font-medium">{s.window.changes}</p>
              <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                {windowState.changes.map((change) => (
                  <li key={change.recordedAt}>
                    {change.from
                      ? t.fill(s.window.changeFrom, { from: s.window.states[change.from], to: s.window.states[change.to], recorded: when(change.recordedAt) })
                      : t.fill(s.window.change, { to: s.window.states[change.to], recorded: when(change.recordedAt) })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <Notice text={s.notice} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.tracks.title}</CardTitle>
          <CardDescription>{s.tracks.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6 text-sm">
          <Notice text={s.notice} />
          {view.tracks.map((track) => {
            const done = track.steps.filter((step) => step.done).length;
            const confirmed = track.steps.filter((step) => step.done && step.confirmed).length;
            return (
              <section key={track.key} aria-label={s.tracks.names[track.key]} className="flex flex-col gap-3 rounded-md border border-border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{s.tracks.names[track.key]}</h3>
                  {track.primary ? <Badge variant="evidence">{s.tracks.primary}</Badge> : null}
                </div>
                <p className="text-muted-foreground">{s.tracks.descriptions[track.key]}</p>
                {track.opened ? (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {t.fill(s.tracks.openedBy, { when: when(track.opened.at), name: track.opened.by })} {t.fill(s.tracks.progress, { done: t.number(String(done)), total: t.number(String(track.steps.length)), confirmed: t.number(String(confirmed)) })}
                    </p>
                    <ul className="flex flex-col gap-4">
                      {track.steps.map((step) => (
                        <StepCard key={step.key} dealId={dealId} track={track.key} step={step} view={view} t={t} />
                      ))}
                    </ul>
                  </>
                ) : (
                  <form action={openTrack.bind(null, dealId)}>
                    <input type="hidden" name="track" value={track.key} />
                    <Button type="submit" size="sm" variant={track.primary ? 'default' : 'outline'}>
                      {s.tracks.open}
                    </Button>
                  </form>
                )}
              </section>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.advisors.title}</CardTitle>
          <CardDescription>{s.advisors.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {view.advisors.length === 0 ? (
            <p className="text-muted-foreground">{s.advisors.empty}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {view.advisors.map((advisor) => (
                <li key={advisor.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{advisor.name}</span>
                  <Badge variant="reviewed">{s.capacities[advisor.capacity]}</Badge>
                  {view.canSeat ? (
                    <form action={endSeat.bind(null, dealId, advisor.id)}>
                      <Button type="submit" size="sm" variant="ghost">
                        {s.advisors.end}
                      </Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {view.canSeat ? (
            view.candidates.length > 0 ? (
              <form action={seatAdvisor.bind(null, dealId)} className="flex flex-wrap items-end gap-2">
                <label className={label}>
                  {s.advisors.person}
                  <select name="userId" className={field}>
                    {view.candidates.map((candidate) => (
                      <option key={candidate.userId} value={candidate.userId}>
                        {candidate.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  {s.advisors.capacity}
                  <select name="capacity" className={field}>
                    {ADVISOR_CAPACITIES.map((capacity) => (
                      <option key={capacity} value={capacity}>
                        {s.capacities[capacity]}
                      </option>
                    ))}
                  </select>
                </label>
                <Button type="submit" size="sm">
                  {s.advisors.seat}
                </Button>
              </form>
            ) : (
              <p className="text-muted-foreground">{s.advisors.noCandidates}</p>
            )
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.burn.title}</CardTitle>
          <CardDescription>{s.burn.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>
            {view.burnReserve
              ? t.fill(s.burn.current, { amount: t.money({ amount: view.burnReserve.amount, currency: view.burnReserve.currency }), when: when(view.burnReserve.at), name: view.burnReserve.by, capacity: s.capacities[view.burnReserve.capacity] })
              : s.burn.none}
          </p>
          <form action={recordBurnReserve.bind(null, dealId)} className="grid gap-2 sm:grid-cols-4">
            <label className={label}>
              {s.fields.amount}
              <input name="amount" inputMode="decimal" required className={field} />
            </label>
            <label className={label}>
              {s.fields.currency}
              <input name="currency" defaultValue={view.pactCurrency} maxLength={3} required className={field} />
            </label>
            <label className={label}>
              {s.step.note}
              <input name="note" className={field} />
            </label>
            <div className="flex items-end">
              <Button type="submit" size="sm" variant="outline">
                {s.burn.save}
              </Button>
            </div>
          </form>
          <Notice text={s.notice} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.sellerOfRecord.title}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          <p>{view.sellerOfRecord ? t.fill(s.sellerOfRecord.trust, { trust: view.sellerOfRecord.name, trustee: view.sellerOfRecord.trusteeName }) : s.sellerOfRecord.original}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.references.title}</CardTitle>
          <CardDescription>{s.references.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <Notice text={s.notice} />
          <ul className="flex flex-col gap-2">
            {STRUCTURING_REFERENCES.map((reference) => (
              <li key={reference.key} className="flex flex-wrap items-center gap-2">
                <Badge variant={REFERENCE_VARIANT[reference.kind]}>{s.references.kinds[reference.kind]}</Badge>
                {reference.citation ? <span className="font-medium">{reference.citation}</span> : null}
                <span>{s.references.items[reference.key]}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.trail.title}</CardTitle>
          <CardDescription>{s.trail.description}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {trail.kind === 'ok' && trail.data.items.length > 0 ? (
            <>
              <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                {trail.data.items.map((event) => (
                  <li key={event.id}>
                    {when(event.at)} · {event.by} · {event.action}
                  </li>
                ))}
              </ul>
              <Pager label={s.trail.title} base={`/deals/${dealId}/structuring`} links={pagerLinks({ ...trail.data, itemCount: trail.data.items.length }, position, keepParams(search), 'trail', t)} t={t} />
            </>
          ) : (
            <p className="text-muted-foreground">{s.trail.empty}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
