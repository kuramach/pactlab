import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, HumanBadge, DateField } from '@pactlab/ui';
import Link from 'next/link';
import { SigningPanel } from '../../_lib/signing-panel';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { dealViewer } from '../../_lib/viewer';
import { formatMoney } from '../../../metrics/_lib/format';
import { parseDealParam } from '../../../valuation/_lib/view';
import { addItem, closeDeal, declineTerms, disputePayment, fixtureSign, nameSignatory, recordPayment, sendForSignature, signOff, tickItem } from './actions';

// Per-user: reads the session.
export const dynamic = 'force-dynamic';

type Side = 'BUYER' | 'SELLER';

interface CloseView {
  me: { side: Side | null };
  signatories: Record<Side, { userId: string; name: string } | null>;
  candidates: Record<Side, { userId: string; name: string }[]>;
  agreed: {
    batchId: string;
    version: number;
    agreedAt: string;
    declinedAt: string | null;
    signoffs: { side: Side; name: string; method: 'IN_APP' | 'ESIGN'; signedAt: string }[];
    envelope: { id: string; provider: 'FIXTURE' | 'DOCUSIGN' | 'BOLDSIGN'; providerLabel: string; status: string; reason: string | null; sentAt: string; signedBy: Side[] } | null;
  } | null;
  items: {
    id: string;
    kind: 'CONDITION' | 'FUNDS';
    title: string;
    ownerSide: Side;
    amount: string | null;
    currency: string | null;
    paid: { on: string; reference: string; by: string; proofDocumentId: string | null } | null;
    dispute: { note: string; at: string } | null;
    done: { by: string; at: string } | null;
  }[];
  esign: { provider: 'FIXTURE' | 'DOCUSIGN' | 'BOLDSIGN' | null; label: string | null; note: string | null };
  financing: { headline: string; escrow: string | null; contingency: { amount: string; currency: string; dueOn: string | null; met: boolean } | null } | null;
  missing: string[];
  closed: { at: string; buyer: string; seller: string } | null;
  /** Who signs and is paid as the seller (T-122): a trust and its trustee, once a transfer completed. */
  sellerOfRecord: { name: string; trusteeName: string } | null;
  /** The seller's own closing items (T-122), present only for the seller's party. */
  sellerOnly?: { noteRepayment: { principal: string | null; currency: string | null; repaid: { on: string; amount: string; currency: string; reference: string } | null } };
}

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

function Signatories({ dealId, view, t }: { dealId: string; view: CloseView; t: I18n }) {
  const c = t.m.closing;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(['BUYER', 'SELLER'] as const).map((side) => {
        const current = view.signatories[side];
        const editable = view.me.side === side && !view.agreed?.signoffs.some((signoff) => signoff.side === side);
        return (
          <div key={side} className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
            <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{t.fill(c.signatories.signatory, { side: c.sides[side] })}</span>
            <span className="font-semibold">{current?.name ?? c.signatories.notNamed}</span>
            {editable ? (
              <form action={nameSignatory.bind(null, dealId, side)} className="flex gap-2">
                <select name="userId" defaultValue={current?.userId ?? ''} className={inputClass} aria-label={t.fill(c.signatories.signatory, { side: c.sides[side] })}>
                  <option value="" disabled>
                    {c.signatories.choose}
                  </option>
                  {view.candidates[side].map((candidate) => (
                    <option key={candidate.userId} value={candidate.userId}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
                <Button type="submit" size="sm" variant="outline">
                  {c.signatories.name}
                </Button>
              </form>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function Signing({ dealId, view, t }: { dealId: string; view: CloseView; t: I18n }) {
  const c = t.m.closing;
  const agreed = view.agreed;
  if (!agreed || agreed.declinedAt) {
    return (
      <p className="text-sm text-muted-foreground">
        {c.signing.noneYet.split('{link}')[0]}
        <Link href={`/deals/${dealId}/terms`} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
          {c.signing.proposedTerms}
        </Link>
        {c.signing.noneYet.split('{link}')[1]}
      </p>
    );
  }
  const me = view.me.side;
  const iAmSignatory = me !== null && view.signatories[me] !== null && agreed.signoffs.every((signoff) => signoff.side !== me);
  const sent = agreed.envelope?.status === 'SENT' || agreed.envelope?.status === 'DELIVERED';
  const started = agreed.signoffs.length > 0 || sent;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        {t.fill(c.signing.agreedVersion, { version: agreed.version, date: t.date(agreed.agreedAt) })}{' '}
        <a href={`/deals/${dealId}/closing/term-sheet/${agreed.batchId}`} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
          {c.signing.downloadTermSheet}
        </a>
      </p>
      <ul className="flex flex-wrap gap-2">
        {(['BUYER', 'SELLER'] as const).map((side) => {
          const signed = agreed.signoffs.find((signoff) => signoff.side === side);
          return (
            <li key={side}>
              {signed ? (
                <HumanBadge>
                  {t.fill(c.signing.signed, { side: c.sides[side], name: signed.name, method: signed.method === 'ESIGN' ? c.signing.methodEsign : c.signing.methodInApp })}
                </HumanBadge>
              ) : (
                <Badge variant="draft">{t.fill(c.signing.toSign, { side: c.sides[side] })}</Badge>
              )}
            </li>
          );
        })}
      </ul>
      {sent ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <span>
            {t.fill(c.signing.outFor, { provider: agreed.envelope?.providerLabel ?? '', date: agreed.envelope ? t.date(agreed.envelope.sentAt) : '' })}
            {agreed.envelope?.signedBy.length ? t.fill(c.signing.signedSoFar, { sides: agreed.envelope.signedBy.map((side) => c.sides[side]).join(', ') }) : ''}
          </span>
          {agreed.envelope?.provider === 'FIXTURE' && iAmSignatory && me && !agreed.envelope.signedBy.includes(me) ? (
            <form action={fixtureSign.bind(null, dealId, agreed.batchId)}>
              <Button type="submit" size="sm">
                {c.signing.signTest}
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}
      {!sent && agreed.signoffs.length < 2 ? (
        <div className="flex flex-wrap items-end gap-3">
          {me === 'BUYER' && !started && view.esign.provider ? (
            <form action={sendForSignature.bind(null, dealId, agreed.batchId)} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                {c.signing.attach}
                <input name="agreementDocumentId" placeholder={c.signing.documentId} className={inputClass} />
              </label>
              <Button type="submit">{t.fill(c.signing.sendEsign, { provider: view.esign.label ?? '' })}</Button>
            </form>
          ) : null}
          {iAmSignatory ? (
            <form action={signOff.bind(null, dealId, agreed.batchId)}>
              <Button type="submit" variant="outline">
                {c.signing.signOff}
              </Button>
            </form>
          ) : null}
          {iAmSignatory && !started ? (
            <form action={declineTerms.bind(null, dealId, agreed.batchId)}>
              <Button type="submit" variant="ghost">
                {c.signing.decline}
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Checklist({ dealId, view, t }: { dealId: string; view: CloseView; t: I18n }) {
  const c = t.m.closing;
  const me = view.me.side;
  return (
    <div className="flex flex-col gap-3 text-sm">
      {view.items.length === 0 ? <p className="text-muted-foreground">{c.checklist.empty}</p> : null}
      <ul className="flex flex-col divide-y divide-border">
        {view.items.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {item.done ? <HumanBadge>{c.checklist.done}</HumanBadge> : <Badge variant="draft">{item.kind === 'FUNDS' ? (item.paid ? c.checklist.sellerConfirm : c.checklist.buyerPay) : t.fill(c.checklist.toTick, { side: c.sides[item.ownerSide] })}</Badge>}
              <span className="font-semibold">{item.title}</span>
              {item.kind === 'FUNDS' && item.amount && item.currency ? <span>{formatMoney({ amount: item.amount, currency: item.currency })}</span> : null}
            </div>
            {item.kind === 'FUNDS' && view.sellerOfRecord ? <span className="text-xs text-muted-foreground">{t.fill(t.m.structuring.closing.payee, { trust: view.sellerOfRecord.name })}</span> : null}
            {item.paid ? (
              <span className="text-xs text-muted-foreground">
                {t.fill(c.checklist.paid, { date: item.paid.on, reference: item.paid.reference, name: item.paid.by })}
              </span>
            ) : null}
            {item.dispute ? <span className="text-xs text-amber-800">{t.fill(c.checklist.notReceived, { note: item.dispute.note })}</span> : null}
            {item.done ? (
              <span className="text-xs text-muted-foreground">
                {t.fill(item.kind === 'FUNDS' ? c.checklist.receiptConfirmed : c.checklist.ticked, { name: item.done.by, date: t.date(item.done.at) })}
              </span>
            ) : item.kind === 'FUNDS' ? (
              me === 'BUYER' && !item.paid ? (
                <form action={recordPayment.bind(null, dealId, item.id)} className="grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
                  <DateField name="paidOn" required className={inputClass} aria-label={c.checklist.paymentDate} clock={t.clock} />
                  <input name="reference" required maxLength={120} placeholder={c.checklist.paymentReferencePlaceholder} className={inputClass} aria-label={c.checklist.paymentReference} />
                  <Button type="submit" size="sm">
                    {c.checklist.recordPayment}
                  </Button>
                </form>
              ) : me === 'SELLER' && item.paid ? (
                <div className="flex flex-wrap items-start gap-2">
                  <form action={tickItem.bind(null, dealId, item.id)}>
                    <Button type="submit" size="sm">
                      {c.checklist.confirmReceived}
                    </Button>
                  </form>
                  <form action={disputePayment.bind(null, dealId, item.id)} className="flex flex-wrap gap-2">
                    <input name="note" required minLength={3} maxLength={1000} placeholder={c.checklist.missingPlaceholder} className={inputClass} aria-label={c.checklist.whyNot} />
                    <Button type="submit" size="sm" variant="outline">
                      {c.checklist.notReceivedButton}
                    </Button>
                  </form>
                </div>
              ) : null
            ) : me === item.ownerSide ? (
              <form action={tickItem.bind(null, dealId, item.id)}>
                <Button type="submit" size="sm" variant="outline">
                  {c.checklist.tick}
                </Button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
      {me ? (
        <details className="rounded-lg border border-dashed border-border p-3">
          <summary className="cursor-pointer font-semibold">{c.checklist.add}</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <form action={addItem.bind(null, dealId)} className="flex flex-col gap-2">
              <input type="hidden" name="kind" value="CONDITION" />
              <span className="font-medium">{c.checklist.condition}</span>
              <input name="title" required minLength={2} maxLength={200} placeholder={c.checklist.conditionPlaceholder} className={inputClass} />
              <select name="ownerSide" defaultValue={me} className={inputClass} aria-label={c.checklist.whoTicks}>
                <option value="BUYER">{c.checklist.buyerTicks}</option>
                <option value="SELLER">{c.checklist.sellerTicks}</option>
              </select>
              <Button type="submit" size="sm" variant="outline" className="self-start">
                {c.checklist.addCondition}
              </Button>
            </form>
            <form action={addItem.bind(null, dealId)} className="flex flex-col gap-2">
              <input type="hidden" name="kind" value="FUNDS" />
              <span className="font-medium">{c.checklist.funds}</span>
              <span className="text-xs text-muted-foreground">{c.checklist.fundsNote}</span>
              <input name="title" maxLength={200} placeholder={c.checklist.fundsPlaceholder} className={inputClass} />
              <div className="flex gap-2">
                <input name="amount" required inputMode="decimal" placeholder={c.checklist.amount} className={inputClass} />
                <input name="currency" defaultValue="USD" maxLength={3} className={`${inputClass} w-24`} aria-label={c.checklist.currency} />
              </div>
              <Button type="submit" size="sm" variant="outline" className="self-start">
                {c.checklist.addFunds}
              </Button>
            </form>
          </div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * Closing (T-107): who signs for each side, the agreed version's sign-off (in
 * Pactlab or by e-signature from the buyer's own DocuSign), the checklist both
 * sides work, with the funds transfer, and the close itself once all is done.
 */
export default async function ClosingPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.closing;
  const dealId = parseDealParam((await params).dealId);
  const outcome = (await searchParams)['outcome'];
  if (!dealId) return <EmptyState title={c.chooseDeal.title} description={c.chooseDeal.description} />;
  const [result, viewer] = await Promise.all([apiGet<CloseView>(`/v1/deals/${encodeURIComponent(dealId)}/close`), dealViewer(dealId)]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const isLead = viewer?.role === 'DEAL_LEAD';
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />
      {view.closed ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center gap-2">
            <CardTitle className="mr-auto">{c.closed.title}</CardTitle>
            <HumanBadge>{t.fill(c.closed.badge, { date: t.date(view.closed.at) })}</HumanBadge>
          </CardHeader>
          <CardContent className="text-sm">
            {t.fill(c.closed.signedBy, { buyer: view.closed.buyer, seller: view.closed.seller })}{' '}
            <Link href={`/deals/${dealId}/post-close`} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
              {c.closed.postClose}
            </Link>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{c.signatories.title}</CardTitle>
          <CardDescription>{c.signatories.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {view.sellerOfRecord ? <p className="text-sm">{t.fill(t.m.structuring.closing.sellerOfRecord, { trust: view.sellerOfRecord.name, trustee: view.sellerOfRecord.trusteeName })}</p> : null}
          <Signatories dealId={dealId} view={view} t={t} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-2">
          <div className="mr-auto flex flex-col gap-1.5">
            <CardTitle>{c.signing.title}</CardTitle>
            <CardDescription>{c.signing.description}</CardDescription>
            {view.esign.note ? <p className="text-sm text-amber-900">{view.esign.note}</p> : null}
          </div>
          {view.esign.provider === 'FIXTURE' ? (
            <Badge variant="neutral" title={c.signing.testTitle}>
              {c.signing.testBadge}
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Signing dealId={dealId} view={view} t={t} />
          <SigningPanel dealId={dealId} subject="TERMS" />
        </CardContent>
      </Card>
      {view.sellerOnly ? (
        // The seller's own closing items (T-122): only the seller's party gets them; separate from the price and terms.
        <Card>
          <CardHeader>
            <CardTitle>{t.m.structuring.closing.ownTitle}</CardTitle>
            <CardDescription>{t.m.structuring.closing.ownDescription}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            <p role="note" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 font-medium text-amber-950">
              {t.m.structuring.notice}
            </p>
            <p className="font-semibold">{t.m.structuring.closing.noteRepayment}</p>
            {view.sellerOnly.noteRepayment.principal && view.sellerOnly.noteRepayment.currency ? (
              <p className="text-muted-foreground">{t.fill(t.m.structuring.closing.principal, { amount: t.money({ amount: view.sellerOnly.noteRepayment.principal, currency: view.sellerOnly.noteRepayment.currency }) })}</p>
            ) : null}
            <p>
              {view.sellerOnly.noteRepayment.repaid
                ? t.fill(t.m.structuring.closing.repaid, { amount: t.money({ amount: view.sellerOnly.noteRepayment.repaid.amount, currency: view.sellerOnly.noteRepayment.repaid.currency }), on: view.sellerOnly.noteRepayment.repaid.on, reference: view.sellerOnly.noteRepayment.repaid.reference })
                : t.m.structuring.closing.notRepaid}
            </p>
          </CardContent>
        </Card>
      ) : null}
      {view.financing ? (
        // Buyer financing (T-117): the contingency and the earnest money, ahead of the funds transfer.
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center gap-2">
            <CardTitle className="mr-auto">{c.financing.title}</CardTitle>
            <Link href={`/deals/${dealId}/financing`} className="text-sm underline underline-offset-4">
              {c.financing.open}
            </Link>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>
              <Badge variant="neutral">{view.financing.headline}</Badge> <span className="text-xs text-muted-foreground">{c.financing.buyerProvided}</span>
            </p>
            {view.financing.contingency ? (
              <p>
                {t.fill(c.financing.contingency, { amount: formatMoney({ amount: view.financing.contingency.amount, currency: view.financing.contingency.currency }), date: view.financing.contingency.dueOn ?? c.financing.agreedDate })}
                {view.financing.contingency.met ? <HumanBadge>{c.financing.met}</HumanBadge> : <Badge variant="draft">{c.financing.openBadge}</Badge>}
              </p>
            ) : null}
            {view.financing.escrow ? <p>{view.financing.escrow}</p> : null}
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{c.checklist.title}</CardTitle>
          <CardDescription>{c.checklist.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Checklist dealId={dealId} view={view} t={t} />
        </CardContent>
      </Card>
      {!view.closed ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.close.title}</CardTitle>
            <CardDescription>{c.close.description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {view.missing.length > 0 ? (
              <ul className="list-disc pl-5 text-muted-foreground">
                {view.missing.map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
            ) : (
              <p>{c.close.allIn}</p>
            )}
            {isLead ? (
              <form action={closeDeal.bind(null, dealId)}>
                <Button type="submit" disabled={view.missing.length > 0}>
                  {c.close.title}
                </Button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
