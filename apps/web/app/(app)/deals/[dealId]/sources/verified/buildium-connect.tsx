'use client';

import { Button, ProviderButton } from '@pactlab/ui';
import { useState } from 'react';
import { connectBuildium } from './actions';

export interface BuildiumConnectWords {
  readonly connect: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly guideTitle: string;
  readonly guide: { readonly step1: string; readonly step2: string; readonly step3: string; readonly step4: string };
  readonly premium: string;
  readonly submit: string;
  readonly cancel: string;
}

/**
 * Connect Buildium (T-201b): the provider's button opens a form for the read-only API key. The secret field is
 * masked and never filled back; the API checks the key at once and keeps it only in the credential store.
 */
export function BuildiumConnect({ dealId, words, locale }: { dealId: string; words: BuildiumConnectWords; locale: string }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <div>
        <ProviderButton type="button" provider="buildium" action="connect" label={words.connect} locale={locale} onClick={() => setOpen(true)} />
      </div>
    );
  return <BuildiumKeyForm dealId={dealId} words={words} onCancel={() => setOpen(false)} />;
}

/** The key form itself: client ID, the masked secret and the "where to find this" guide. */
export function BuildiumKeyForm({ dealId, words, onCancel }: { dealId: string; words: BuildiumConnectWords; onCancel: () => void }) {
  return (
    <form action={connectBuildium.bind(null, dealId)} className="flex max-w-lg flex-col gap-3 rounded-lg border border-border p-3" aria-label={words.connect}>
      <label className="flex flex-col gap-1">
        <span className="font-medium">{words.clientId}</span>
        <input name="clientId" required autoComplete="off" spellCheck={false} maxLength={200} className="rounded-md border border-border px-2 py-1 font-mono" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-medium">{words.clientSecret}</span>
        <input name="clientSecret" type="password" required autoComplete="off" spellCheck={false} maxLength={200} className="rounded-md border border-border px-2 py-1 font-mono" />
      </label>
      <details className="text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">{words.guideTitle}</summary>
        <ol className="mt-2 list-decimal pl-5">
          {[words.guide.step1, words.guide.step2, words.guide.step3, words.guide.step4].map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-2">{words.premium}</p>
      </details>
      <div className="flex gap-2">
        <Button type="submit" size="sm">
          {words.submit}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          {words.cancel}
        </Button>
      </div>
    </form>
  );
}
