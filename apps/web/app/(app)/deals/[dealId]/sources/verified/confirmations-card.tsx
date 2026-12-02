import type { ThirdPartyConfirmationsList, ThirdPartyConfirmationView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, DateField, EmptyState } from '@pactlab/ui';
import Link from 'next/link';
import type { I18n } from '../../../../../../lib/i18n';
import { Pager, type PagerLinks } from '../../../../../_components/pager';
import { consentConfirmation, proposeConfirmation, sendConfirmation, withdrawConfirmation } from './actions';

const STATUS_VARIANT = { PROPOSED: 'draft', CONSENTED: 'draft', REFUSED: 'danger', SENT: 'calculation', ANSWERED: 'reviewed', EXPIRED: 'neutral', WITHDRAWN: 'neutral' } as const;
const FIELD = 'rounded-md border border-border px-2 py-1 text-sm';
const LABEL = 'flex flex-col gap-1 text-xs font-medium';

/**
 * Independent confirmations (T-200h, ADR 0078 §3e): the buyer proposes and sends, the seller consents, the
 * counterparty answers on its own form. What each side sees is the API's: the seller never gets the address
 * or the answer. This card shows what the API returns.
 */
export function ConfirmationsCard({ dealId, list, links, seller, t }: { dealId: string; list: ThirdPartyConfirmationsList; links: PagerLinks; seller: boolean; t: I18n }) {
  const c = t.m.verifiedSources.confirmations;
  return (
    <Card id="confirmations">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{seller ? `${c.help} ${c.sellerHelp}` : c.help}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {list.canPropose && !list.canEmail ? <p className="text-muted-foreground">{c.noEmail}</p> : null}
        {list.items.length === 0 ? (
          <EmptyState title={c.empty} description={c.emptyNote} />
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {list.items.map((item) => (
              <Row key={item.id} dealId={dealId} item={item} t={t} />
            ))}
          </ul>
        )}
        <Pager label={c.pager} base={`/deals/${dealId}/sources/verified`} links={links} t={t} />
        {list.canPropose ? <Propose dealId={dealId} t={t} /> : null}
      </CardContent>
    </Card>
  );
}

function Row({ dealId, item, t }: { dealId: string; item: ThirdPartyConfirmationView; t: I18n }) {
  const c = t.m.verifiedSources.confirmations;
  const amount = t.amount(item.statedAmount, item.currency);
  return (
    <li className="flex flex-col gap-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{t.fill(c.row, { counterparty: item.counterpartyName, kind: c.kind[item.kind] })}</span>
        <Badge variant={STATUS_VARIANT[item.status]}>{c.status[item.status]}</Badge>
      </div>
      <p className="text-muted-foreground">
        {item.kind === 'BANK_BALANCE'
          ? t.fill(c.askedBalance, { amount, date: item.asOf ? t.date(item.asOf) : '' })
          : t.fill(c.askedRevenue, { amount, start: item.periodStart ? t.date(item.periodStart) : '', end: item.periodEnd ? t.date(item.periodEnd) : '' })}
        {item.status === 'SENT' && item.expiresAt ? ` · ${t.fill(c.expiresOn, { date: t.date(item.expiresAt) })}` : ''}
      </p>
      {item.counterpartyEmail ? <p className="text-xs text-muted-foreground">{t.fill(c.address, { email: item.counterpartyEmail, source: item.contactSource ?? '' })}</p> : null}
      {item.answer ? (
        <div className="flex flex-col gap-1 rounded-md border border-border bg-muted/40 px-3 py-2">
          <span className="font-medium">{c.answer[item.answer.value]}</span>
          {item.answer.amount ? <span>{t.fill(c.theirFigure, { amount: t.amount(item.answer.amount, item.currency) })}</span> : null}
          {item.answer.note ? <span>{t.fill(c.note, { note: item.answer.note })}</span> : null}
          {item.answer.evidenceItemId ? (
            <span className="flex flex-wrap items-center gap-2">
              <Badge variant="evidence">{c.evidence}</Badge>
              <Link href={`/deals/${dealId}/evidence/${item.answer.evidenceItemId}`} className="font-medium text-indigo-ink hover:underline">
                {c.openEvidence}
              </Link>
            </span>
          ) : null}
        </div>
      ) : null}
      {item.events.length > 0 ? (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">{c.trailTitle}</summary>
          <ul className="mt-1 flex flex-col gap-0.5">
            {item.events.map((event) => (
              <li key={`${event.event}-${event.at}`}>
                {t.fill(c.eventRow, { event: c.event[event.event as keyof typeof c.event] ?? event.event, date: t.dateTime(event.at) })}
                {event.byCounterparty ? ` · ${c.byCounterparty}` : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {item.canConsent ? (
          <>
            <form action={consentConfirmation.bind(null, dealId, item.id, 'CONSENT')}>
              <Button type="submit" size="sm">
                {c.consent}
              </Button>
            </form>
            <form action={consentConfirmation.bind(null, dealId, item.id, 'REFUSE')}>
              <Button type="submit" variant="outline" size="sm">
                {c.refuse}
              </Button>
            </form>
          </>
        ) : null}
        {item.canSend ? (
          <form action={sendConfirmation.bind(null, dealId, item.id)}>
            <Button type="submit" size="sm">
              {c.send}
            </Button>
          </form>
        ) : null}
        {item.canWithdraw ? (
          <form action={withdrawConfirmation.bind(null, dealId, item.id)}>
            <Button type="submit" variant="ghost" size="sm">
              {c.withdraw}
            </Button>
          </form>
        ) : null}
      </div>
    </li>
  );
}

function Propose({ dealId, t }: { dealId: string; t: I18n }) {
  const c = t.m.verifiedSources.confirmations;
  return (
    <form action={proposeConfirmation.bind(null, dealId)} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
      <span className="font-medium sm:col-span-2">{c.proposeTitle}</span>
      <label className={LABEL}>
        {c.fieldKind}
        <select name="kind" className={FIELD} defaultValue="BANK_BALANCE">
          <option value="BANK_BALANCE">{c.kind.BANK_BALANCE}</option>
          <option value="CUSTOMER_REVENUE">{c.kind.CUSTOMER_REVENUE}</option>
        </select>
      </label>
      <label className={LABEL}>
        {c.fieldCounterparty}
        <input name="counterpartyName" required maxLength={200} className={FIELD} />
      </label>
      <label className={LABEL}>
        {c.fieldEmail}
        <input name="counterpartyEmail" type="email" required maxLength={320} className={FIELD} />
      </label>
      <label className={LABEL}>
        {c.fieldSource}
        <input name="contactSource" required minLength={3} maxLength={300} className={FIELD} />
      </label>
      <label className={LABEL}>
        {c.fieldAmount}
        <input name="statedAmount" required inputMode="decimal" className={FIELD} />
      </label>
      <label className={LABEL}>
        {c.fieldCurrency}
        <input name="currency" required minLength={3} maxLength={3} className={FIELD} />
      </label>
      <label className={LABEL}>
        {c.fieldAsOf}
        <DateField name="asOf" className={FIELD} clock={t.clock} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={LABEL}>
          {c.fieldStart}
          <DateField name="periodStart" className={FIELD} clock={t.clock} />
        </label>
        <label className={LABEL}>
          {c.fieldEnd}
          <DateField name="periodEnd" className={FIELD} clock={t.clock} />
        </label>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm">
          {c.propose}
        </Button>
      </div>
    </form>
  );
}
