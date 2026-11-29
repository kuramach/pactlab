'use client';

import { Badge, Button, buttonVariants } from '@pactlab/ui';
import { useActionState, useState } from 'react';
import { sources } from '../../../../../../messages/en/sources';
import { Slots } from '../../../_lib/slots';
import { LookbackField } from '../lookback-field';
import { connectGitHub, syncNow, type ConnectState } from './actions';

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

const STATUS_VARIANT = { PASS: 'calculation', FAIL: 'danger', SKIPPED: 'neutral' } as const;

export function ConnectGitHubForm({ dealId, installUrl, copy = sources.github.form, lookbackCopy = sources.lookback }: { dealId: string; installUrl: string | null; copy?: typeof sources.github.form; lookbackCopy?: typeof sources.lookback }) {
  const [method, setMethod] = useState<'APP' | 'TOKEN'>(installUrl ? 'APP' : 'TOKEN');
  const [state, action, pending] = useActionState<ConnectState, FormData>(connectGitHub.bind(null, dealId), { kind: 'idle' });

  if (state.kind === 'connected') {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          <span className="font-medium">{state.name}</span>{' '}
          {state.validation.ok ? copy.isConnected : copy.addedFailed}
        </p>
        <ul className="flex flex-col gap-2 text-sm">
          {state.validation.checks.map((check) => (
            <li key={check.name} className="flex items-start gap-3">
              <Badge variant={STATUS_VARIANT[check.status]}>{copy.status[check.status]}</Badge>
              <span>
                <span className="font-medium">{copy.checks[check.name]}</span> — {check.detail}
              </span>
            </li>
          ))}
        </ul>
        <form action={syncNow.bind(null, dealId, state.connectionId)}>
          <Button type="submit" disabled={!state.validation.ok}>
            {copy.syncNow}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      {state.kind === 'error' ? (
        <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {state.message}
        </p>
      ) : null}
      <input type="hidden" name="method" value={method} />
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">{copy.howToConnect}</legend>
        <label className="flex cursor-pointer flex-col gap-1 rounded-lg border border-border p-3 text-sm has-[:checked]:border-indigo-ink has-[:checked]:bg-muted">
          <span className="flex items-center gap-2 font-medium">
            <input type="radio" checked={method === 'APP'} disabled={!installUrl} onChange={() => setMethod('APP')} />
            {copy.app}
            <Badge variant="calculation">{copy.recommended}</Badge>
          </span>
          <span className="text-muted-foreground">
            {copy.appNote}
          </span>
        </label>
        <label className="flex cursor-pointer flex-col gap-1 rounded-lg border border-border p-3 text-sm has-[:checked]:border-indigo-ink has-[:checked]:bg-muted">
          <span className="flex items-center gap-2 font-medium">
            <input type="radio" checked={method === 'TOKEN'} onChange={() => setMethod('TOKEN')} />
            {copy.token}
          </span>
          <span className="text-muted-foreground">{copy.tokenNote}</span>
        </label>
      </fieldset>

      {method === 'APP' && installUrl ? (
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
          <li>
            <Slots
              text={copy.askAdmin}
              slots={{
                link: (
                  <a href={installUrl} target="_blank" rel="noreferrer" className={buttonVariants({ size: 'sm', variant: 'outline' })}>
                    {copy.installApp}
                  </a>
                ),
              }}
            />
          </li>
          <li>{copy.enterRepo}</li>
        </ol>
      ) : null}
      {method === 'TOKEN' ? (
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground">
          <li>{copy.tokenStep1}</li>
          <li>{copy.tokenStep2}</li>
          <li>{copy.tokenStep3}</li>
        </ol>
      ) : null}

      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.repository}
        <input name="repository" placeholder={copy.repositoryPlaceholder} required className={inputClass} autoComplete="off" />
      </label>
      <LookbackField copy={lookbackCopy} />
      {method === 'TOKEN' ? (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {copy.fineToken}
          <input name="token" type="password" required className={inputClass} autoComplete="off" spellCheck={false} />
          <span className="text-xs font-normal text-muted-foreground">
            {copy.tokenStored}
          </span>
        </label>
      ) : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? copy.connecting : copy.connect}
        </Button>
      </div>
    </form>
  );
}
