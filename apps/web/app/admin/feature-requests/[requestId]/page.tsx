import type { FeatureRequestDetailView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../(app)/deals/_lib/api';
import { CopyButton } from '../../../(app)/_lib/copy-button';
import { approveFeatureRequest, askFeatureRequest, linkFeatureRequestTask, mergeFeatureRequest, rejectFeatureRequest, reopenFeatureRequest, shipFeatureRequest, startFeatureRequest } from '../../feature-request-actions';
import { detail as words, queue, STATUS_LABELS } from '../../feature-request-copy';

export const dynamic = 'force-dynamic';

const field = 'rounded-md border border-border bg-background px-2 py-1.5 text-sm';
const OPEN = ['SUBMITTED', 'IN_TRIAGE', 'NEEDS_INFO'];
const CONTEXTS = ['light', 'standard', 'deep'];
const MODELS = ['sonnet', 'opus'];

export default async function FeatureRequestPage({ params, searchParams }: { params: Promise<{ requestId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { requestId } = await params;
  const outcome = (await searchParams)['outcome'];
  const result = await apiGet<FeatureRequestDetailView>(`/v1/admin/feature-requests/${encodeURIComponent(requestId)}`);
  if (result.kind !== 'ok') notFound();
  const request = result.data;
  const isOpen = OPEN.includes(request.status);
  const draft = request.approvedTask ?? request.proposedTask;
  const where = request.surface === 'SITE' ? queue.site : queue.app;
  return (
    <div className="flex flex-col gap-4">
      <Link href="/admin?tab=requests" className="text-sm text-muted-foreground hover:underline">{words.back}</Link>
      <h1 className="text-xl font-bold"><span className="font-mono">{request.reference}</span> {request.title}</h1>
      {typeof outcome === 'string' && words.outcomes[outcome] ? <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{words.outcomes[outcome]}</p> : null}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="draft">{STATUS_LABELS[request.status] ?? request.status}</Badge>
        <span className="text-muted-foreground">{request.supporters} {request.supporters === 1 ? words.requester : words.requesters} · {where} · {request.page} · {request.locale} · {request.createdAt.slice(0, 10)}</span>
        {request.taskId ? <span className="font-mono text-xs">{request.taskId}</span> : null}
      </div>

      {request.similar && request.status !== 'MERGED' ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <p>{words.similar(request.similar.reference, STATUS_LABELS[request.similar.status] ?? request.similar.status, request.similar.reason)}</p>
            {isOpen ? (
              <form action={mergeFeatureRequest.bind(null, request.id, request.similar.id)}>
                <Button size="sm" variant="outline" type="submit">{words.mergeInto(request.similar.reference)}</Button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">{words.wordsTitle}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p className="whitespace-pre-wrap">{request.description}</p>
            {request.infoQuestion ? <p><strong>{words.ourQuestion}</strong> {request.infoQuestion}</p> : null}
            {request.infoReply ? <p><strong>{words.theirAnswer}</strong> {request.infoReply}</p> : null}
            {request.decisionReason ? <p><strong>{words.declineReason}</strong> {request.decisionReason}</p> : null}
            <details className="text-xs text-muted-foreground">
              <summary>{words.excerpt}</summary>
              <ul className="mt-1 list-disc pl-4">{(request.excerpt as { role: string; text: string }[]).map((turn, index) => <li key={index}>{turn.role === 'user' ? words.roleUser : words.roleAssistant}: {turn.text}</li>)}</ul>
            </details>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">{words.requestersTitle}</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm" aria-label={words.requestersTitle}>
              {request.requesters.map((who, index) => (
                <li key={index} className="py-1.5">{who.email ?? words.signedInUser} · {who.organizationName ?? words.siteVisitor}<span className="text-xs text-muted-foreground"> · {who.locale} · {who.askedAt.slice(0, 10)}</span></li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {isOpen ? (
        <Card>
          <CardHeader><CardTitle className="text-base">{words.triage}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {request.status === 'SUBMITTED' || request.status === 'NEEDS_INFO' ? <form action={startFeatureRequest.bind(null, request.id)}><Button size="sm" variant="outline" type="submit">{words.startTriage}</Button></form> : null}
            <form action={rejectFeatureRequest.bind(null, request.id)} className="flex flex-wrap items-end gap-2 text-sm" aria-label={words.declineForm}>
              <label className="flex min-w-72 flex-1 flex-col gap-1 font-medium">{words.reasonLabel}<input name="reason" maxLength={500} className={field} /></label>
              <Button size="sm" variant="outline" type="submit">{words.decline}</Button>
            </form>
            {request.status !== 'NEEDS_INFO' ? (
              <form action={askFeatureRequest.bind(null, request.id)} className="flex flex-wrap items-end gap-2 text-sm" aria-label={words.askForm}>
                <label className="flex min-w-72 flex-1 flex-col gap-1 font-medium">{words.askLabel}<input name="question" required minLength={3} maxLength={1000} className={field} /></label>
                <Button size="sm" variant="outline" type="submit">{words.requestInfo}</Button>
              </form>
            ) : (
              <form action={reopenFeatureRequest.bind(null, request.id)} className="flex flex-wrap items-end gap-2 text-sm" aria-label={words.reopenForm}>
                <label className="flex min-w-72 flex-1 flex-col gap-1 font-medium">{words.reopenLabel}<input name="reply" maxLength={2000} className={field} /></label>
                <Button size="sm" variant="outline" type="submit">{words.reopen}</Button>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      {isOpen || request.status === 'APPROVAL_PENDING' ? (
        <Card>
          <CardHeader><CardTitle className="text-base">{words.approveTitle}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">{words.approveHint}</p>
            <form action={approveFeatureRequest.bind(null, request.id)} className="grid gap-3 text-sm sm:grid-cols-4" aria-label={words.approveForm}>
              <label className="flex flex-col gap-1 font-medium">{words.model}<select name="model" defaultValue={draft.model} className={field}>{MODELS.map((value) => <option key={value}>{value}</option>)}</select></label>
              <label className="flex flex-col gap-1 font-medium">{words.context}<select name="context" defaultValue={draft.context} className={field}>{CONTEXTS.map((value) => <option key={value}>{value}</option>)}</select></label>
              <label className="flex flex-col gap-1 font-medium">{words.lane}<input name="lane" defaultValue={draft.lane} required pattern="[a-z][a-z\-]{0,20}" className={field} /></label>
              <label className="flex flex-col gap-1 font-medium">{words.needs}<input name="needs" defaultValue={draft.needs.join(' ')} placeholder={words.needsPlaceholder} className={field} /></label>
              <label className="flex flex-col gap-1 font-medium sm:col-span-4">{words.touches}<input name="touches" defaultValue={draft.touches.join(' ')} required className={`${field} font-mono`} /></label>
              <Button size="sm" type="submit" className="sm:w-fit">{request.status === 'APPROVAL_PENDING' ? words.saveEdits : words.approve}</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {request.approvalIssue ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle className="text-base">{words.fileTitle}</CardTitle><CopyButton text={request.approvalIssue.issueBody} label={words.copyIssue} /></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p>{words.fileHint}</p>
            {request.approvalIssue.issueUrl ? <a href={request.approvalIssue.issueUrl} target="_blank" rel="noreferrer" className="w-fit rounded-md bg-navy px-3 py-1.5 text-white">{words.openIssue}</a> : <p className="text-muted-foreground">{words.noRepository}</p>}
            <form action={linkFeatureRequestTask.bind(null, request.id)} className="flex flex-wrap items-end gap-2" aria-label={words.recordForm}>
              <label className="flex flex-col gap-1 font-medium">{words.recordLabel}<input name="taskId" placeholder={words.taskPlaceholder} pattern="[Tt]-\d{3,5}[a-z]?" className={field} /></label>
              <Button size="sm" variant="outline" type="submit">{words.record}</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {request.status === 'APPROVED' || request.status === 'SHIPPED' ? (
        <Card>
          <CardHeader><CardTitle className="text-base">{words.releaseTitle}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p><span className="font-mono">{request.taskId}</span> ({request.taskFile})</p>
            <form action={shipFeatureRequest.bind(null, request.id)} className="grid gap-3 sm:grid-cols-2" aria-label={words.releaseForm}>
              <label className="flex flex-col gap-1 font-medium">{words.prLink}<input name="prUrl" type="url" defaultValue={request.prUrl ?? ''} className={field} /></label>
              <label className="flex flex-col gap-1 font-medium">{words.whatsNewLink}<input name="whatsNewUrl" type="url" defaultValue={request.whatsNewUrl ?? ''} className={field} /></label>
              <label className="flex items-center gap-2"><input type="checkbox" name="shipped" defaultChecked={request.status === 'SHIPPED'} /> {words.shipped}</label>
              <Button size="sm" type="submit" className="sm:w-fit">{words.save}</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
