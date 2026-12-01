'use client';

import { Button } from '@pactlab/ui';
import { browserSupportsWebAuthn, browserSupportsWebAuthnAutofill, startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Fingerprint } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { TRUST_FIELD_ID } from '../../lib/device-label';
import type { Messages } from '../../lib/i18n';
import { completePasskeySignIn, passkeySignInOptions } from './passkey-actions';

export type PasskeySignInCopy = Messages['auth']['login']['passkey'];

/**
 * "Sign in with a passkey" (T-108), plus the browser's passkey suggestions on the email
 * field (autofill). Face ID, Touch ID, Windows Hello, or a phone over the browser's QR code.
 * Shown only where the browser supports passkeys.
 */
export function PasskeySignIn({ returnTo, copy, trust }: { returnTo: string; copy: PasskeySignInCopy; trust?: ReactNode }) {
  const router = useRouter();
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(autofill: boolean) {
    const started = await passkeySignInOptions();
    if (!started) {
      if (!autofill) setFailed(true);
      return;
    }
    let response;
    try {
      response = await startAuthentication({ optionsJSON: started.options as unknown as PublicKeyCredentialRequestOptionsJSON, useBrowserAutofill: autofill });
    } catch {
      // Cancelled, timed out, or replaced by the other way in: nothing to say for autofill.
      if (!autofill) setFailed(true);
      return;
    }
    setBusy(true);
    const trust = (document.getElementById(TRUST_FIELD_ID) as HTMLSelectElement | null)?.value;
    const next = await completePasskeySignIn(started.challengeId, response, returnTo, trust);
    if (next) {
      router.replace(next);
      router.refresh();
      return;
    }
    setBusy(false);
    setFailed(true);
  }

  useEffect(() => {
    if (!browserSupportsWebAuthn()) return;
    setSupported(true);
    void browserSupportsWebAuthnAutofill().then((autofill) => {
      if (autofill) void run(true);
    });
    // Once per page load (autofill); the button starts its own ceremony.
  }, []);

  if (!supported) return null;
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={() => {
          setFailed(false);
          void run(false);
        }}
      >
        <Fingerprint className="h-4 w-4" aria-hidden /> {busy ? copy.busy : copy.button}
      </Button>
      {/* The email path asks after the code; a passkey has no second step, so the choice sits folded here. */}
      {trust ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">{copy.trust}</summary>
          <div className="pt-2">{trust}</div>
        </details>
      ) : null}
      {failed ? (
        <p role="alert" className="text-sm text-muted-foreground">
          {copy.failed}
        </p>
      ) : null}
    </div>
  );
}
