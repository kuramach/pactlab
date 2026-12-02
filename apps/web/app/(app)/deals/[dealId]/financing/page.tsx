import type { FinancingPlanView, FinancingView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, FileDrop } from '@pactlab/ui';
import { Landmark } from 'lucide-react';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { FinancingPosture, money, PURPOSE_LABELS, TRANCHE_KIND_LABELS, TRANCHE_STATUS_LABELS, TrancheTable } from '../../_lib/financing';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { addTranche, attachDocument, confirmDeposit, disputeDeposit, recordDeposit, recordDisposition, removeTranche, saveEscrow, savePlan, shareDocument, updateTranche } from './actions';
import { pactCurrency } from '../../_lib/pact-currency';

export const dynamic = 'force-dynamic';

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const KINDS = Object.keys(TRANCHE_KIND_LABELS) as (keyof typeof TRANCHE_KIND_LABELS)[];
const STATUSES = Object.keys(TRANCHE_STATUS_LABELS) as (keyof typeof TRANCHE_STATUS_LABELS)[];

function TrancheFields({ values, currency, t }: { values?: FinancingPlanView['tranches'][number]; currency: string; t: I18n }) {
  const c = t.m.financing.tranche;
  return (
    <div className="grid gap-2 sm:grid-cols-6">
      <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">
        {c.source}
        <select name="kind" defaultValue={values?.kind ?? 'CASH'} className={field}>
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {TRANCHE_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">
        {c.amount}
        <input name="amount" inputMode="decimal" required defaultValue={values?.amount ?? ''} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">
        {c.currency}
        <input name="currency" maxLength={3} defaultValue={values?.currency ?? currency} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">
        {c.status}
        <select name="status" defaultValue={values?.status ?? 'EXPLORING'} className={field}>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {TRANCHE_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-3">
        {c.label}
        <input name="label" maxLength={120} defaultValue={values?.label ?? ''} className={field} placeholder={c.labelPlaceholder} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-3">
        {c.note}
        <input name="buyerNote" maxLength={2000} defaultValue={values?.buyerNote ?? ''} className={field} placeholder={c.notePlaceholder} />
      </label>
    </div>
  );
}

function Documents({ dealId, plan, side, canEdit, t }: { dealId: string; plan: FinancingPlanView; side: 'BUYER' | 'SELLER'; canEdit: boolean; t: I18n }) {
  const c = t.m.financing.documents;
  const tranche = (id: string | null) => plan.tranches.find((entry) => entry.id === id);
  return (
    <div className="flex flex-col gap-2">
      {plan.documents.length === 0 ? <p className="text-sm text-muted-foreground">{side === 'SELLER' ? c.noneSeller : c.none}</p> : null}
      <ul className="divide-y divide-border">
        {plan.documents.map((document) => (
          <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              <a href={`/deals/${dealId}/financing/documents/${document.id}`} className="font-medium underline underline-offset-4">
                {document.fileName}
              </a>{' '}
              <span className="text-muted-foreground">
                {PURPOSE_LABELS[document.purpose]}
                {(() => {
                  const backed = tranche(document.trancheId);
                  return backed ? ` · ${TRANCHE_KIND_LABELS[backed.kind]}` : '';
                })()}
              </span>
            </span>
            {side === 'BUYER' ? (
              <span className="flex items-center gap-2">
                <Badge variant={document.shared ? 'calculation' : 'neutral'}>{document.shared ? c.shared : c.yourSideOnly}</Badge>
                {canEdit ? (
                  <form action={shareDocument.bind(null, dealId, document.id, !document.shared)}>
                    <Button type="submit" size="sm" variant="ghost">
                      {document.shared ? c.stopSharing : c.share}
                    </Button>
                  </form>
                ) : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {side === 'BUYER' && canEdit ? (
        <form action={attachDocument.bind(null, dealId)} className="grid gap-2 rounded-lg border border-dashed border-border p-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium">
            {c.whatItIs}
            <select name="purpose" defaultValue="COMMITMENT_LETTER" className={field}>
              {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            {c.backs}
            <select name="trancheId" defaultValue="" className={field}>
              <option value="">{c.wholePlan}</option>
              {plan.tranches.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {TRANCHE_KIND_LABELS[entry.kind]} · {money(entry.amount, entry.currency)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-col gap-1 text-xs font-medium">
            {c.pdf}
            <FileDrop name="file" accept="application/pdf" required compact formats={['PDF']} label={c.pdf} copy={t.m.common.fileDrop} />
          </div>
          <div className="flex items-end">
            <Button type="submit" size="sm" variant="outline">
              {c.attach}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-4">{c.note}</p>
        </form>
      ) : null}
    </div>
  );
}

function Escrow({ dealId, plan, side, canEdit, currency, t }: { dealId: string; plan: FinancingPlanView; side: 'BUYER' | 'SELLER'; canEdit: boolean; currency: string; t: I18n }) {
  const c = t.m.financing.escrow;
  const holders = t.m.financing.holders;
  const escrow = plan.escrow;
  const shared = plan.documents.filter((document) => document.shared);
  const editable = side === 'BUYER' && canEdit && (!escrow || escrow.status === 'COMMITTED' || escrow.status === 'NOT_COMMITTED');
  return (
    <div className="flex flex-col gap-3 text-sm">
      {escrow ? (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <div><dt className="text-xs text-muted-foreground">{c.amount}</dt><dd>{money(escrow.amount, escrow.currency)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">{c.heldBy}</dt><dd>{escrow.holderName} ({holders[escrow.holderKind]})</dd></div>
          <div><dt className="text-xs text-muted-foreground">{c.depositDue}</dt><dd>{escrow.depositDueOn ?? '—'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">{c.goesHardDt}</dt><dd>{escrow.hardOn ?? '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">{c.refundConditions}</dt><dd>{escrow.refundConditions || '—'}</dd></div>
          {escrow.deposit ? (
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">{c.deposit}</dt>
              <dd>
                {t.fill(c.recorded, { date: escrow.deposit.on, reference: escrow.deposit.reference })}
                {escrow.deposit.proofDocumentId ? (
                  <>
                    {' '}·{' '}
                    <a href={`/deals/${dealId}/financing/documents/${escrow.deposit.proofDocumentId}`} className="underline underline-offset-4">
                      {c.proof}
                    </a>
                  </>
                ) : null}{' '}
                · {escrow.confirmed ? c.confirmed : c.awaiting}
              </dd>
            </div>
          ) : null}
          {escrow.dispute ? <p role="note" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-950 sm:col-span-2">{t.fill(c.disputed, { note: escrow.dispute.note })}</p> : null}
        </dl>
      ) : (
        <p className="text-muted-foreground">{side === 'SELLER' ? c.noneSeller : c.none}</p>
      )}

      {editable ? (
        <form action={saveEscrow.bind(null, dealId)} className="grid gap-2 rounded-lg border border-dashed border-border p-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium">{c.amount}<input name="amount" inputMode="decimal" required defaultValue={escrow?.amount ?? ''} className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium">{t.m.financing.tranche.currency}<input name="currency" maxLength={3} defaultValue={escrow?.currency ?? currency} className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            {c.heldBy}
            <select name="holderKind" defaultValue={escrow?.holderKind ?? 'TITLE_COMPANY'} className={field}>
              {Object.entries(holders).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">{c.holderName}<input name="holderName" required defaultValue={escrow?.holderName ?? ''} className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium">{c.depositDue}<input name="depositDueOn" type="date" defaultValue={escrow?.depositDueOn ?? ''} className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium">{c.goesHardOn}<input name="hardOn" type="date" defaultValue={escrow?.hardOn ?? ''} className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">{c.refundConditions}<input name="refundConditions" defaultValue={escrow?.refundConditions ?? ''} className={field} /></label>
          <div className="sm:col-span-4"><Button type="submit" size="sm" variant="outline">{escrow ? c.save : c.commit}</Button></div>
          <p className="text-xs text-muted-foreground sm:col-span-4">{c.formNote}</p>
        </form>
      ) : null}

      {side === 'BUYER' && canEdit && escrow?.status === 'COMMITTED' ? (
        <form action={recordDeposit.bind(null, dealId)} className="grid gap-2 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium">{c.depositedOn}<input name="depositedOn" type="date" required className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium">{c.reference}<input name="reference" required className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            {c.proofShared}
            <select name="proofDocumentId" defaultValue="" className={field}>
              <option value="">{c.proofNone}</option>
              {shared.map((document) => (<option key={document.id} value={document.id}>{document.fileName}</option>))}
            </select>
          </label>
          <div className="flex items-end"><Button type="submit" size="sm">{c.record}</Button></div>
        </form>
      ) : null}

      {side === 'SELLER' && plan.id && escrow?.status === 'DEPOSITED' && !escrow.confirmed ? (
        <div className="flex flex-wrap items-end gap-3">
          <form action={confirmDeposit.bind(null, dealId, plan.id)}><Button type="submit" size="sm">{c.confirm}</Button></form>
          <form action={disputeDeposit.bind(null, dealId, plan.id)} className="flex items-end gap-2">
            <label className="flex flex-col gap-1 text-xs font-medium">{c.disputeWhy}<input name="note" required minLength={3} className={field} /></label>
            <Button type="submit" size="sm" variant="outline">{c.dispute}</Button>
          </form>
        </div>
      ) : null}

      {escrow?.status === 'DEPOSITED' && escrow.confirmed && (side === 'SELLER' || canEdit) ? (
        <div className="flex flex-wrap gap-2">
          <form action={recordDisposition.bind(null, dealId, side === 'SELLER' ? plan.id : null, 'APPLIED_AT_CLOSE')}><Button type="submit" size="sm" variant="outline">{c.appliedAtClose}</Button></form>
          {side === 'SELLER' ? (
            <form action={recordDisposition.bind(null, dealId, plan.id, 'RELEASED_TO_SELLER')}><Button type="submit" size="sm" variant="ghost">{c.releasedToUs}</Button></form>
          ) : (
            <form action={recordDisposition.bind(null, dealId, null, 'REFUNDED_TO_BUYER')}><Button type="submit" size="sm" variant="ghost">{c.refundedToUs}</Button></form>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Buyer financing (T-117, ADR 0033): how the buyer funds the deal. The buyer keeps the plan; the
 * seller sees structure, status, coverage and the documents the buyer shares — nothing else. On a
 * seller-led pact each bidder keeps their own, and the seller compares them.
 */
export default async function FinancingPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<{ outcome?: string }> }) {
  const t = await getI18n();
  const c = t.m.financing;
  const { dealId } = await params;
  const { outcome } = await searchParams;
  const [result, currency] = await Promise.all([apiGet<FinancingView>(`/v1/deals/${dealId}/financing`), pactCurrency(dealId)]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const { side, canEdit, plans } = result.data;
  if (!side) return <EmptyState icon={<Landmark />} title={c.page.title} description={c.page.notInvolved} />;

  return (
    <div className="flex flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={c.outcomes} t={t} />
      {side === 'SELLER' && plans.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.page.biddersTitle}</CardTitle>
            <CardDescription>{c.page.biddersDescription}</CardDescription>
          </CardHeader>
          <CardContent>
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted-foreground"><tr><th className="py-2 pr-4">{c.page.bidder}</th><th className="py-2 pr-4">{c.page.posture}</th><th className="py-2">{c.page.coverage}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {plans.map((plan) => (
                  <tr key={plan.bidId ?? 'plan'}>
                    <td className="py-2 pr-4 font-medium">{plan.firmName}</td>
                    <td className="py-2 pr-4"><FinancingPosture posture={plan.posture} compact /></td>
                    <td className="py-2">{plan.posture.coverage.against ? t.fill(c.page.coverageOf, { total: money(plan.posture.coverage.total, plan.posture.coverage.currency), price: money(plan.posture.coverage.against.price, plan.posture.coverage.currency) }) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      {plans.map((plan) => (
        <Card key={plan.bidId ?? 'plan'}>
          <CardHeader>
            <CardTitle>{side === 'BUYER' ? c.page.howYouFund : plan.firmName ? t.fill(c.page.howTheyFund, { firm: plan.firmName }) : c.page.howBuyerFunds}</CardTitle>
            <CardDescription>
              {side === 'BUYER'
                ? c.page.buyerDescription
                : c.page.sellerDescription}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <FinancingPosture posture={plan.posture} />
            {side === 'BUYER' && canEdit ? (
              <div className="flex flex-col gap-3">
                {plan.tranches.map((tranche) => (
                  <div key={tranche.id} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                    <form action={updateTranche.bind(null, dealId, tranche.id)} className="flex flex-col gap-2">
                      <TrancheFields values={tranche} currency={currency} t={t} />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="submit" size="sm" variant="outline">{c.page.save}</Button>
                        {tranche.needsDocument && !tranche.documented ? <span className="text-xs text-amber-900">{c.page.needsDocument}</span> : null}
                      </div>
                    </form>
                    <form action={removeTranche.bind(null, dealId, tranche.id)}><Button type="submit" size="sm" variant="ghost">{c.page.remove}</Button></form>
                  </div>
                ))}
                <form action={addTranche.bind(null, dealId)} className="flex flex-col gap-2 rounded-lg border border-dashed border-border p-3">
                  <p className="text-sm font-semibold">{c.page.addSource}</p>
                  <TrancheFields currency={currency} t={t} />
                  <div><Button type="submit" size="sm">{c.page.add}</Button></div>
                </form>
                <form action={savePlan.bind(null, dealId)} className="grid gap-2 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-xs font-medium">{c.page.commitmentBy}<input name="commitmentExpectedBy" type="date" defaultValue={plan.commitmentExpectedBy ?? ''} className={field} /></label>
                  <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">{c.page.privateNote}<input name="buyerNote" defaultValue={plan.buyerNote ?? ''} className={field} /></label>
                  <div><Button type="submit" size="sm" variant="outline">{c.page.save}</Button></div>
                </form>
              </div>
            ) : (
              <>
                <TrancheTable plan={plan} />
                {plan.commitmentExpectedBy ? <p className="text-sm text-slate-text">{t.fill(c.page.commitmentLine, { date: plan.commitmentExpectedBy })}</p> : null}
              </>
            )}
            <section aria-label={c.documents.title} className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-navy">{c.documents.title}</h3>
              <Documents dealId={dealId} plan={plan} side={side} canEdit={canEdit} t={t} />
            </section>
            <section aria-label={c.escrow.title} className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-navy">{c.escrow.title}</h3>
              <Escrow dealId={dealId} plan={plan} side={side} canEdit={canEdit} currency={currency} t={t} />
            </section>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
