import type { LoiSectionView, LoiStatusView, LoiView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, DateField } from '@pactlab/ui';
import { FileSignature } from 'lucide-react';
import Link from 'next/link';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { SigningPanel } from '../../_lib/signing-panel';
import { declineLoi, draftLoi, fixtureSignLoi, saveLoiFields, sendLoi, setLoiRequired, signLoi } from './actions';

export const dynamic = 'force-dynamic';

const STATUS_VARIANT: Record<LoiStatusView, 'neutral' | 'draft' | 'calculation' | 'danger'> = { DRAFT: 'neutral', SENT: 'draft', COUNTERSIGNED: 'calculation', DECLINED: 'danger', EXPIRED: 'danger' };
const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

function Part({ title, note, sections, tone }: { title: string; note: string; sections: readonly LoiSectionView[]; tone: 'muted' | 'strong' }) {
  return (
    <section aria-label={title} className={`flex flex-col gap-3 rounded-lg border p-4 ${tone === 'strong' ? 'border-indigo/40 bg-indigo/5' : 'border-border'}`}>
      <div>
        <h3 className="font-bold text-foreground">{title}</h3>
        <p className="text-xs text-muted-foreground">{note}</p>
      </div>
      {sections.map((section) => (
        <div key={section.heading}>
          <p className="text-sm font-semibold">{section.heading}</p>
          {section.lines.map((line) => (
            <p key={line} className={`text-sm ${line.includes('[to be filled]') ? 'rounded bg-amber-50 px-1 text-amber-900' : 'text-slate-text'}`}>
              {line}
            </p>
          ))}
        </div>
      ))}
    </section>
  );
}

/**
 * The letter of intent (T-119): generated from the agreed terms, with the non-binding economics and
 * the binding provisions side by side, then signed by the buyer and countersigned by the seller.
 */
export default async function LoiPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const day = (iso: string | null) => (iso ? t.date(iso) : '—');
  const c = t.m.loi;
  const { dealId } = await params;
  const outcome = (await searchParams)['outcome'];
  const result = await apiGet<LoiView>(`/v1/deals/${dealId}/loi`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const current = view.current;
  return (
    <div className="flex flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-3">
          <FileSignature aria-hidden className="mt-0.5 h-5 w-5 text-indigo-ink" />
          <div className="mr-auto flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2">
              {c.header.title} {current ? <Badge variant={STATUS_VARIANT[current.status]}>{t.fill(c.versionStatus, { version: current.version, status: c.statuses[current.status] })}</Badge> : null}
            </CardTitle>
            <CardDescription>
              {c.header.description} <span className="font-semibold">{c.header.notLegal}</span>
            </CardDescription>
          </div>
          {view.canDraft ? (
            <form action={draftLoi.bind(null, dealId)}>
              <Button type="submit">{current ? c.header.draftNew : c.header.draftFromTerms}</Button>
            </form>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {view.agreedTermsVersion === null ? (
            <p>
              {c.header.agreeFirst.split('{link}')[0]}
              <Link className="text-indigo-ink underline" href={`/deals/${dealId}/terms`}>
                {c.header.proposedTerms}
              </Link>
              {c.header.agreeFirst.split('{link}')[1]}
            </p>
          ) : (
            <p className="text-muted-foreground">{t.fill(c.header.quotes, { version: view.agreedTermsVersion, buyer: view.signatories.BUYER ?? c.header.notNamed, seller: view.signatories.SELLER ?? c.header.notNamed })}</p>
          )}
          {view.exclusivity ? (
            <p className={view.exclusivity.ended ? 'font-semibold text-rose' : 'font-semibold'}>
              {view.exclusivity.ended ? t.fill(c.header.exclusivityEnded, { date: day(view.exclusivity.endsAt) }) : t.fill(c.header.exclusivityRuns, { date: day(view.exclusivity.endsAt), days: view.exclusivity.daysLeft })}
            </p>
          ) : null}
          {view.canSetRequirement ? (
            <form action={setLoiRequired.bind(null, dealId, !view.required)} className="flex items-center gap-3">
              <span>{view.required ? c.header.requiredLong : c.header.optional}</span>
              <Button type="submit" size="sm" variant="outline">
                {view.required ? c.header.makeOptional : c.header.require}
              </Button>
            </form>
          ) : view.required ? (
            <p>{c.header.requiredLong}</p>
          ) : null}
        </CardContent>
      </Card>

      {current?.canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.values.title}</CardTitle>
            <CardDescription>{c.values.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={saveLoiFields.bind(null, dealId, current.id)} className="grid gap-3 text-sm sm:grid-cols-2" aria-label={c.values.aria}>
              <label className="flex flex-col gap-1 font-medium">
                {c.values.governingLaw}
                <input name="governingLaw" defaultValue={current.fields.governingLaw} placeholder={c.values.governingLawPlaceholder} className={field} />
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {c.values.exclusivity}
                <input name="exclusivityDays" type="number" min={1} max={365} defaultValue={current.fields.exclusivityDays} className={field} />
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {c.values.diligence}
                <input name="diligenceDays" type="number" min={1} max={365} defaultValue={current.fields.diligenceDays} className={field} />
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {c.values.targetDate}
                <DateField name="targetSigningDate" defaultValue={current.fields.targetSigningDate ?? ''} className={field} clock={t.clock} />
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {c.values.responseDays}
                <input name="responseDays" type="number" min={1} max={60} defaultValue={current.fields.responseDays} className={field} />
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {c.values.expenses}
                <input name="expenses" defaultValue={current.fields.expenses} className={field} />
              </label>
              <label className="flex flex-col gap-1 font-medium sm:col-span-2">
                {c.values.conditions}
                <textarea name="conditions" rows={3} defaultValue={current.fields.conditions.join('\n')} className={field} />
              </label>
              <div>
                <Button type="submit" variant="outline">
                  {c.values.save}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {current ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start gap-3">
            <div className="mr-auto flex flex-col gap-1">
              <CardTitle>{current.status === 'DRAFT' ? c.letter.willRead : c.letter.asSent}</CardTitle>
              <CardDescription>{current.content.parties}</CardDescription>
            </div>
            {current.hasPdf ? (
              <a className="text-sm font-semibold text-indigo-ink underline" href={`/deals/${dealId}/loi/${current.id}/pdf`}>
                {c.letter.downloadPdf}
              </a>
            ) : null}
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <Part title={c.letter.nonBinding} note={c.letter.nonBindingNote} sections={current.content.nonBinding} tone="muted" />
              <Part title={c.letter.binding} note={c.letter.bindingNote} sections={current.content.binding} tone="strong" />
            </div>
            <p className="text-sm font-semibold">{current.content.signatureNote}</p>
            <p className="text-xs text-muted-foreground">{current.content.notice}</p>
            <SigningPanel dealId={dealId} subject="LOI" />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {current.canSend ? (
                <>
                  <form action={sendLoi.bind(null, dealId, current.id, 'IN_APP')}>
                    <Button type="submit" disabled={current.content.unfilled.length > 0}>
                      {c.letter.sendInApp}
                    </Button>
                  </form>
                  <form action={sendLoi.bind(null, dealId, current.id, 'ESIGN')}>
                    <Button type="submit" variant="outline" disabled={current.content.unfilled.length > 0}>
                      {c.letter.sendEsign}
                    </Button>
                  </form>
                  {current.content.unfilled.length > 0 ? <span className="text-amber-900">{c.letter.fillLaw}</span> : null}
                </>
              ) : null}
              {current.status !== 'DRAFT' ? (
                <span>
                  {t.fill(c.letter.parties, {
                    buyer: current.signedBy.BUYER ? t.fill(c.letter.signedBy, { name: current.signedBy.BUYER }) : c.letter.notSigned,
                    seller: current.signedBy.SELLER ? t.fill(c.letter.countersignedBy, { name: current.signedBy.SELLER }) : c.letter.notSigned,
                  })}
                  {current.status === 'SENT' && current.respondBy ? t.fill(c.letter.answerBy, { date: day(current.respondBy) }) : ''}
                </span>
              ) : null}
              {current.canSign ? (
                <form action={signLoi.bind(null, dealId, current.id)}>
                  <Button type="submit">{current.signedBy.BUYER ? c.letter.countersign : c.letter.sign}</Button>
                </form>
              ) : null}
              {current.canFixtureSign ? (
                <form action={fixtureSignLoi.bind(null, dealId, current.id)}>
                  <Button type="submit" variant="outline">
                    {c.letter.signTest}
                  </Button>
                </form>
              ) : null}
              {current.canDecline ? (
                <form action={declineLoi.bind(null, dealId, current.id)}>
                  <Button type="submit" variant="ghost">
                    {c.letter.decline}
                  </Button>
                </form>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : view.agreedTermsVersion !== null && !view.canDraft ? (
        <EmptyState title={c.none.title} description={c.none.description} />
      ) : null}

      {view.versions.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.earlier.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {view.versions.slice(1).map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{`v${row.version}`}</span>
                  <Badge variant={STATUS_VARIANT[row.status]}>{c.statuses[row.status]}</Badge>
                  <span className="text-muted-foreground">{t.fill(c.earlier.sent, { date: day(row.sentAt) })}</span>
                  {row.hasPdf ? (
                    <a className="text-indigo-ink underline" href={`/deals/${dealId}/loi/${row.id}/pdf`}>
                      {c.earlier.pdf}
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
