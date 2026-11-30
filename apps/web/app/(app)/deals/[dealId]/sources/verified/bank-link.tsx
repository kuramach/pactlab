'use client';

import { ProviderButton } from '@pactlab/ui';
import { useState } from 'react';
import { completeBankLink, startBankLink } from './actions';

/**
 * Plaid Link (T-200d): the seller signs in at their bank in Plaid's own window, over this page. Every name
 * below is from Plaid's Link web reference (plaid.com/docs/link/web, read 2026-11-29): the script must be
 * loaded from cdn.plaid.com, `Plaid.create({ token, onSuccess(public_token, metadata), onExit })`, then
 * `open()`. The Link token is fetched for this one opening; the public token goes straight back to the API,
 * which exchanges it server side. Neither is stored in the browser.
 */
interface PlaidHandler {
  open(): void;
  destroy(): void;
}
type PlaidWindow = Window & { Plaid?: { create(options: { token: string; onSuccess: (publicToken: string) => void; onExit: () => void }): PlaidHandler } };

const SCRIPT = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';

function loadScript(): Promise<void> {
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
  if (existing?.dataset['loaded'] === 'true') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', () => {
      script.dataset['loaded'] = 'true';
      resolve();
    });
    script.addEventListener('error', () => reject(new Error('Plaid could not load.')));
    if (!existing) {
      script.src = SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

export function BankLinkButton({ dealId, label, busyLabel, failedLabel, locale }: { dealId: string; label: string; busyLabel: string; failedLabel: string; locale: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function open() {
    setBusy(true);
    setFailed(false);
    try {
      // The API refuses here, before the bank sign-in, when the pact is already at its cap: that outcome is a redirect.
      const started = await startBankLink(dealId);
      await loadScript();
      const plaid = (window as PlaidWindow).Plaid;
      if (!plaid) throw new Error('Plaid could not load.');
      const handler = plaid.create({
        token: started.linkToken,
        onSuccess: (publicToken) => {
          handler.destroy();
          void completeBankLink(dealId, publicToken);
        },
        onExit: () => {
          handler.destroy();
          setBusy(false);
        },
      });
      handler.open();
    } catch {
      // handled: the person sees that Plaid could not open and can try again; nothing was connected.
      setBusy(false);
      setFailed(true);
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <div>
        <ProviderButton type="button" provider="plaid" action="connect" label={busy ? busyLabel : label} locale={locale} onClick={() => void open()} disabled={busy} />
      </div>
      {failed ? <p className="text-sm text-amber-900">{failedLabel}</p> : null}
    </div>
  );
}
