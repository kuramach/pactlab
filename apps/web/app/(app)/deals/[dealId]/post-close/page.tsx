import type { PostCloseItemView, PostCloseView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, HumanBadge, DateField } from '@pactlab/ui';
import { formatMoney } from '../../../metrics/_lib/format';
import { LEVER_LABELS, type SellerTermsView } from '../../../valuation/_lib/pricing';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet, dealsApi } from '../../_lib/api';
import { isUuidParam } from '../../_lib/filters';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { refreshPostClose, updatePostCloseItem } from './actions';

export const dynamic = 'force-dynamic';

const inputClass = 'w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

const REGISTERS = ['ASSET', 'WATCH', 'ACTION'] as const;

const STATUS_VARIANT = { OPEN: 'draft', DONE: 'calculation', LAPSED: 'danger' } as const;

function ItemRow({ dealId, item, members, canEdit, t }: { dealId: string; item: PostCloseItemView; members: PostCloseView['members']; canEdit: boolean; t: I18n }) {
  const c = t.m.postClose;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={STATUS_VARIANT[item.status]}>{c.statuses[item.status]}</Badge>
        <span className="font-semibold">{item.title}</span>
        <Link href={`/deals/${dealId}/findings/${item.sourceId}`} className="text-xs text-indigo-ink hover:underline">
          {c.item.sourceFinding}
        </Link>
      </div>
      <p className="text-muted-foreground">{item.action}</p>
      <p className="text-xs text-muted-foreground">
        {t.fill(c.item.owner, { name: item.ownerName ?? c.item.notAssigned })}
        {item.dueDate ? t.fill(c.item.due, { date: item.dueDate }) : ''}
        {item.cadence ? t.fill(c.item.reviewed, { cadence: c.cadences[item.cadence as keyof typeof c.cadences] ?? item.cadence.toLowerCase() }) : ''}
        {item.note ? t.fill(c.item.note, { note: item.note }) : ''}
      </p>
      {canEdit ? (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-indigo-ink">{c.item.update}</summary>
          <form action={updatePostCloseItem.bind(null, dealId, item.id)} className="mt-2 grid gap-2 sm:grid-cols-5 sm:items-end">
            <input type="hidden" name="expectedVersion" value={item.version} />
            <label className="flex flex-col gap-1 text-xs font-medium">
              {c.item.status}
              <select name="status" defaultValue={item.status} className={inputClass}>
                <option value="OPEN">{c.item.open}</option>
                <option value="DONE">{c.item.done}</option>
                <option value="LAPSED">{c.item.lapsed}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              {c.item.ownerLabel}
              <select name="ownerUserId" defaultValue={item.ownerUserId ?? ''} className={inputClass}>
                <option value="">—</option>
                {members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              {c.item.dueLabel}
              <DateField name="dueDate" defaultValue={item.dueDate ?? ''} className={inputClass} clock={t.clock} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              {c.item.review}
              <select name="cadence" defaultValue={item.cadence ?? ''} className={inputClass}>
                <option value="">—</option>
                <option value="MONTHLY">{c.item.monthly}</option>
                <option value="QUARTERLY">{c.item.quarterly}</option>
                <option value="ANNUAL">{c.item.annually}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              {c.item.noteLabel}
              <input name="note" defaultValue={item.note ?? ''} maxLength={2000} className={inputClass} />
            </label>
            <div>
              <Button type="submit" size="sm">
                {c.item.save}
              </Button>
            </div>
          </form>
        </details>
      ) : null}
    </li>
  );
}

/** Post-Close: preserve and enhance what was bought. Registers come from diligence, by reference. */
export default async function PostClosePage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.postClose;
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const outcomeParam = (await searchParams)['outcome'];
  const outcome = typeof outcomeParam === 'string' ? outcomeParam : undefined;
  const refreshed = outcome?.match(/^ok-refreshed-(\d+)$/)?.[1];
  const [view, deal, terms] = await Promise.all([apiGet<PostCloseView>(`/v1/deals/${dealId}/post-close`), dealsApi.get(dealId), apiGet<SellerTermsView>(`/v1/deals/${dealId}/terms/proposed`)]);
  // The terms both sides agreed (batch 1), carried into Close.
  const agreed = terms.kind === 'ok' && terms.data.proposed?.agreedAt ? terms.data.proposed : null;
  if (view.kind !== 'ok') return <ApiState result={view} />;
  const closed = deal.kind === 'ok' && deal.data.phase === 'POST';

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          {c.intro}
        </p>
      </div>
      <OutcomeBanner
        outcome={refreshed !== undefined ? 'ok-refreshed' : outcome}
        messages={{ ...c.outcomes, 'ok-refreshed': t.fill(c.refreshed, { count: refreshed ?? 0 }) }}
        t={t}
      />
      {agreed ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start gap-2">
            <div className="mr-auto flex flex-col gap-1.5">
              <CardTitle>{c.agreed.title}</CardTitle>
              <CardDescription>{t.fill(c.agreed.description, { version: agreed.version, date: (agreed.agreedAt ? t.date(agreed.agreedAt) : '') })}</CardDescription>
            </div>
            <HumanBadge>{t.fill(c.agreed.badge, { version: agreed.version })}</HumanBadge>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-border">
                {agreed.terms.map((term) => (
                  <tr key={term.ordinal}>
                    <td className="py-1.5 pr-4 font-medium">{LEVER_LABELS[term.lever]}</td>
                    <td className="py-1.5 pr-4">{formatMoney({ amount: term.amount, currency: term.currency })}</td>
                    <td className="py-1.5 text-muted-foreground">{term.sellerNote || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
      {!closed ? (
        <EmptyState title={c.notClosed.title} description={c.notClosed.description} />
      ) : (
        <>
          {view.data.canEdit ? (
            <form action={refreshPostClose.bind(null, dealId)}>
              <Button type="submit" size="sm" variant="outline">
                {c.refresh}
              </Button>
            </form>
          ) : null}
          {REGISTERS.map((kind) => {
            const register = c.registers[kind];
            const items = view.data.items.filter((item) => item.kind === kind);
            return (
              <Card key={kind} aria-labelledby={`register-${kind}`}>
                <CardHeader>
                  <CardTitle id={`register-${kind}`}>{register.title}</CardTitle>
                  <CardDescription>{register.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  {items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{c.none}</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {items.map((item) => (
                        <ItemRow key={item.id} dealId={dealId} item={item} members={view.data.members} canEdit={view.data.canEdit} t={t} />
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}
