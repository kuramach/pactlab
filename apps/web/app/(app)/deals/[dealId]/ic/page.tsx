import type { IcStateView, IcView, PactLensesView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Notice } from '@pactlab/ui';
import { Gavel } from 'lucide-react';
import Link from 'next/link';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { ActiveLenses } from '../../_lib/active-lenses';
import { addressCondition, clearCondition, decideIc, setIcRequirement, submitToIc } from './actions';

export const dynamic = 'force-dynamic';

const STATE_VARIANT: Record<IcStateView, 'neutral' | 'draft' | 'calculation' | 'danger' | 'reviewed'> = { NONE: 'neutral', SUBMITTED: 'draft', APPROVED: 'calculation', CONDITIONS_OPEN: 'reviewed', DECLINED: 'danger' };
const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * The investment committee (T-118): the deal team submits an IC pack, a committee member decides
 * it, conditions are worked off, and — when required — signing waits for approval. Buyer side only.
 */
export default async function IcPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.ic;
  const when = (iso: string) => t.dateTime(iso);
  const { dealId } = await params;
  const outcome = (await searchParams)['outcome'];
  const [result, criticals, lenses] = await Promise.all([
    apiGet<IcView>(`/v1/deals/${dealId}/ic`),
    // Deal Criticals (T-179): a Bad on an org standard is a policy breach the committee sees before it decides.
    apiGet<{ rows: { key: string; words: string | null; structureText: string | null; evaluation: { policyBreach: boolean; rationale: string; findingId: string | null } | null }[] }>(`/v1/deals/${dealId}/criticals`),
    // The lens selection (T-218): which optional analyses this pact runs, and any override's reason.
    apiGet<PactLensesView>(`/v1/deals/${dealId}/lenses`),
  ]);
  const breaches = criticals.kind === 'ok' ? criticals.data.rows.filter((row) => row.evaluation?.policyBreach) : [];
  if (result.kind === 'forbidden') return <EmptyState title={c.notAvailable.title} description={c.notAvailable.description} />;
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const latest = view.submissions[0];
  return (
    <div className="flex flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />
      {breaches.length > 0 ? (
        <div role="alert" className="flex flex-col gap-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          <strong>
            {t.plural(breaches.length, c.breach.title)}
          </strong>
          <ul className="list-disc pl-5">
            {breaches.map((row) => (
              <li key={row.key}>
                {row.words ?? row.structureText} ({row.structureText}). {row.evaluation?.rationale}
              </li>
            ))}
          </ul>
          <Link className="w-fit underline" href={`/deals/${dealId}/criticals`}>
            {c.breach.see}
          </Link>
        </div>
      ) : null}
      {lenses.kind === 'ok' ? <ActiveLenses view={lenses.data} t={t} /> : null}
      {view.closingFlags.length > 0 ? (
        <Notice
          tone="warning"
          title={t.plural(view.closingFlags.length, c.closingFlags.title)}
          action={
            <Link className="underline" href={`/deals/${dealId}/confirmation`}>
              {c.closingFlags.see}
            </Link>
          }
        >
          <ul className="list-disc pl-5">
            {view.closingFlags.map((flag, index) => (
              <li key={`${flag.kind}:${index}`}>
                {flag.kind === 'WAIVED'
                  ? t.fill(c.closingFlags.waived, { name: flag.byName ?? '', when: when(flag.at ?? ''), title: flag.title, reason: flag.reason ?? '' })
                  : t.fill(c.closingFlags.unconfirmed, { title: flag.title, reason: flag.reason ?? '' })}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start gap-3">
          <Gavel aria-hidden className="mt-0.5 h-5 w-5 text-indigo-ink" />
          <div className="mr-auto flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2">
              {c.header.title} <Badge variant={STATE_VARIANT[view.state]}>{c.states[view.state]}</Badge>
            </CardTitle>
            <CardDescription>
              {view.required ? c.header.required : c.header.notRequired} {c.header.sellerNever}
            </CardDescription>
          </div>
          {view.canSubmit ? (
            <form action={submitToIc.bind(null, dealId)}>
              <Button type="submit">{view.submissions.length > 0 ? c.header.submitRevised : c.header.submit}</Button>
            </form>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          <div>
            <span className="font-semibold">{c.header.committee}</span>
            {view.committee.length > 0
              ? view.committee.map((member) => (member.source === 'PACT' ? t.fill(c.header.thisPact, { name: member.name }) : member.name)).join(', ')
              : c.header.noOne}
          </div>
          {view.canSetRequirement ? (
            <form action={setIcRequirement.bind(null, dealId)} className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 font-medium">
                {c.header.approvalBefore}
                <select name="required" defaultValue={view.requirement.pact === null ? 'org' : view.requirement.pact ? 'yes' : 'no'} className={field}>
                  <option value="org">{t.fill(c.header.followOrg, { state: view.requirement.organization ? c.header.orgRequired : c.header.orgNotRequired })}</option>
                  <option value="yes">{c.header.requiredPact}</option>
                  <option value="no">{c.header.notRequiredPact}</option>
                </select>
              </label>
              <Button type="submit" variant="outline" size="sm">
                {c.header.save}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>

      {latest && view.canDecide ? (
        <Card>
          <CardHeader>
            <CardTitle>{t.fill(c.decide.title, { version: latest.version })}</CardTitle>
            <CardDescription>
              {c.decide.readFirst.split('{pack}')[0]}
              {latest.reportStatus === 'READY' ? <a className="text-indigo-ink underline" href={`/reports/${latest.reportId}/pdf`}>{c.decide.download}</a> : c.decide.generating}
              {c.decide.readFirst.split('{pack}')[1]}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={decideIc.bind(null, dealId, latest.id)} className="flex flex-col gap-3 text-sm" aria-label={c.decide.aria}>
              <fieldset className="flex flex-wrap gap-4">
                <legend className="sr-only">{c.decide.legend}</legend>
                {(['APPROVE', 'APPROVE_WITH_CONDITIONS', 'DECLINE'] as const).map((decision) => (
                  <label key={decision} className="flex items-center gap-2">
                    <input type="radio" name="decision" value={decision} required /> {c.decisions[decision]}
                  </label>
                ))}
              </fieldset>
              <label className="flex flex-col gap-1 font-medium">
                {c.decide.why}
                <textarea name="note" required minLength={3} rows={3} className={field} />
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {c.decide.conditions}
                <textarea name="conditions" rows={3} className={field} />
              </label>
              <div>
                <Button type="submit">{c.decide.record}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{c.record.title}</CardTitle>
          <CardDescription>{c.record.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          {view.submissions.length === 0 ? <EmptyState title={c.record.none} description={c.record.noneNote} /> : null}
          {view.submissions.map((submission) => (
            <div key={submission.id} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t.fill(c.record.pack, { version: submission.version })}</span>
                <span className="text-muted-foreground">
                  {submission.submittedByName ? t.fill(c.record.submittedBy, { when: when(submission.submittedAt), name: submission.submittedByName }) : t.fill(c.record.submitted, { when: when(submission.submittedAt) })}
                </span>
                {submission.reportStatus === 'READY' ? (
                  <a className="text-indigo-ink underline" href={`/reports/${submission.reportId}/pdf`}>
                    {c.record.download}
                  </a>
                ) : null}
              </div>
              {submission.decision ? (
                <p className="mt-2">
                  <Badge variant={submission.decision.decision === 'DECLINE' ? 'danger' : 'calculation'}>{c.decisions[submission.decision.decision]}</Badge>{' '}
                  {submission.decision.decidedByName
                    ? t.fill(c.record.decidedBy, { when: when(submission.decision.decidedAt), name: submission.decision.decidedByName, note: submission.decision.note })
                    : t.fill(c.record.decided, { when: when(submission.decision.decidedAt), note: submission.decision.note })}
                </p>
              ) : (
                <p className="mt-2 text-muted-foreground">{c.record.awaiting}</p>
              )}
              {submission.conditions.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-2" aria-label={t.fill(c.record.conditionsOn, { version: submission.version })}>
                  {submission.conditions.map((condition) => (
                    <li key={condition.id} className="flex flex-wrap items-center gap-2">
                      <Badge variant={condition.status === 'OPEN' ? 'draft' : 'calculation'}>{c.conditionStates[condition.status]}</Badge>
                      <span className="mr-auto">{condition.text}</span>
                      {condition.status === 'OPEN' && view.canAddress ? (
                        <form action={addressCondition.bind(null, dealId, condition.id)} className="flex items-center gap-2">
                          <input name="note" placeholder={c.record.how} className={`${field} w-56`} />
                          <Button type="submit" size="sm" variant="outline">
                            {c.record.markAddressed}
                          </Button>
                        </form>
                      ) : null}
                      {condition.status !== 'CLEARED' && view.canClear ? (
                        <form action={clearCondition.bind(null, dealId, condition.id)}>
                          <Button type="submit" size="sm" variant="ghost">
                            {c.record.clear}
                          </Button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
