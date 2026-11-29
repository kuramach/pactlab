'use client';

import { Button, fill } from '@pactlab/ui';
import { useActionState, useState } from 'react';
import type { Messages } from '../../lib/i18n';
import { Rich } from '../(app)/developers/_lib/code';
import { demoLinks, shareDemo, type DemoLinksState, type DemoShareState } from './demo-actions';

type Copy = Messages['admin']['demo'];

const field = 'rounded-md border border-border bg-background px-2 py-1';

function CopyLink({ label, url, copy }: { label: string; url: string; copy: Copy }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <input readOnly value={url} aria-label={label} className={`${field} w-full max-w-xl font-mono text-xs`} onFocus={(event) => event.currentTarget.select()} />
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(url).then(() => setCopied(true));
          }}
        >
          {copied ? copy.copied : copy.copy}
        </Button>
      </div>
    </div>
  );
}

function CopyText({ label, text, copy }: { label: string; text: string; copy: Copy }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium">{label}</span>
      <textarea readOnly value={text} aria-label={label} rows={8} className={`${field} w-full max-w-2xl font-mono text-xs`} />
      <div>
        <Button type="button" size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>
          {copied ? copy.copied : copy.copyInvite}
        </Button>
      </div>
    </div>
  );
}

/** Share a demo (T-113): who it is for and how long; the two links are shown here once. */
export function DemoShareForm({ copy }: { copy: Copy }) {
  const [state, action, pending] = useActionState<DemoShareState, FormData>(shareDemo, { kind: 'idle' });
  return (
    <div className="flex flex-col gap-4 text-sm">
      <form action={action} className="flex flex-wrap items-end gap-3" aria-label={copy.share}>
        <label className="flex flex-col gap-1 font-medium">
          {copy.sharedWith}
          <input name="sharedWith" required maxLength={200} placeholder={copy.sharedWithPlaceholder} className={`${field} w-72`} />
        </label>
        <label className="flex flex-col gap-1 font-medium">
          {copy.theirName}
          <input name="recipientName" maxLength={120} placeholder={copy.theirNamePlaceholder} className={`${field} w-40`} />
        </label>
        <label className="flex flex-col gap-1 font-medium">
          {copy.emailTo}
          <input name="recipientEmail" type="email" maxLength={320} placeholder={copy.emailPlaceholder} className={`${field} w-64`} />
        </label>
        <label className="flex flex-col gap-1 font-medium">
          {copy.duration}
          <select name="hours" defaultValue="72" className={field}>
            <option value="24">{copy.oneDay}</option>
            <option value="72">{copy.threeDays}</option>
            <option value="168">{copy.oneWeek}</option>
          </select>
        </label>
        <label className="flex w-full flex-col gap-1 font-medium">
          {copy.note}
          <textarea name="note" rows={2} maxLength={1000} placeholder={copy.notePlaceholder} className={`${field} w-full max-w-2xl`} />
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? copy.sharing : copy.share}
        </Button>
      </form>
      {state.kind === 'error' ? (
        <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2">
          {state.message}
        </p>
      ) : null}
      {state.kind === 'shared' ? (
        <div role="status" className="flex flex-col gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-emerald-950">
          <p>
            <Rich text={fill(copy.sharedUntil, { slot: state.slot, name: `<strong>${state.sharedWith}</strong>`, until: new Date(state.endsAt).toUTCString() })} />
          </p>
          <p className="font-semibold">
            {state.emailed === 'SENT'
              ? fill(copy.emailed, { email: state.recipientEmail ?? '' })
              : state.emailed === 'FAILED'
                ? copy.emailFailed
                : state.emailed === 'NO_SENDER'
                  ? copy.noSender
                  : copy.notEmailed}
          </p>
          <CopyLink label={copy.buyerLink} url={state.buyerUrl} copy={copy} />
          <CopyLink label={copy.sellerLink} url={state.sellerUrl} copy={copy} />
          <CopyText label={copy.inviteText} text={`${state.inviteText.subject}\n\n${state.inviteText.body}`} copy={copy} />
        </div>
      ) : null}
    </div>
  );
}

/** A shared demo's links again, on request (audited); the same copy panel as at share time. */
export function DemoLinks({ shareId, copy }: { shareId: string; copy: Copy }) {
  const [state, action, pending] = useActionState<DemoLinksState, FormData>(demoLinks.bind(null, shareId), { kind: 'idle' });
  return (
    <div className="flex flex-col gap-2 text-sm">
      <form action={action}>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? copy.opening : state.kind === 'links' ? copy.refreshLinks : copy.links}
        </Button>
      </form>
      {state.kind === 'error' ? (
        <p role="alert" className="max-w-sm rounded-md border border-border bg-muted px-3 py-2">
          {state.message}
        </p>
      ) : null}
      {state.kind === 'links' ? (
        <div role="status" className="flex min-w-[20rem] flex-col gap-3 rounded-md border border-border bg-muted/40 p-3">
          <CopyLink label={copy.buyerLink} url={state.buyerUrl} copy={copy} />
          <CopyLink label={copy.sellerLink} url={state.sellerUrl} copy={copy} />
          <CopyText label={copy.inviteText} text={`${state.inviteText.subject}\n\n${state.inviteText.body}`} copy={copy} />
        </div>
      ) : null}
    </div>
  );
}
