'use client';

import { Button } from '@pactlab/ui';
import { unstable_isUnrecognizedActionError } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { Release } from '../../../lib/release';
import { isStaleActionError, parseRelease, releaseChanged, VERSION_POLL_MS } from '../../../lib/version-skew';
import type { Messages } from '../../../lib/i18n';

export type VersionBannerCopy = Messages['notices']['newVersion'];
export type VersionState = 'current' | 'ready' | 'updated';

/** The banner itself, so it can be rendered and tested without a browser. Never reloads by itself. */
export function VersionNotice({ state, copy, onRefresh }: { state: VersionState; copy: VersionBannerCopy; onRefresh: () => void }) {
  if (state === 'current') return null;
  return (
    <aside role="status" aria-label={copy.label} className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      <span className="font-semibold">{state === 'updated' ? copy.updated : copy.ready}</span>{' '}
      <Button size="sm" variant="outline" type="button" onClick={onRefresh}>
        {copy.refresh}
      </Button>{' '}
      <span className="text-xs">{copy.note}</span>
    </aside>
  );
}

/**
 * Hot deploys (T-205): every few minutes, while the tab is visible, ask the API which release runs
 * (`/health`, cheap); when it changed since the page loaded, show the banner. A Server Action from an
 * earlier release says "Pactlab was updated: refresh" instead of failing the page.
 */
export function VersionBanner({ loadedOn, apiOrigin, copy }: { loadedOn: Release | null; apiOrigin: string; copy: VersionBannerCopy }) {
  const [state, setState] = useState<VersionState>('current');
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        const response = await fetch(new URL('/health', apiOrigin), { cache: 'no-store' });
        if (!response.ok) return;
        const now = parseRelease(await response.json());
        if (releaseChanged(loadedOn, now)) setState((current) => (current === 'current' ? 'ready' : current));
      } catch {
        // silent-ok: the next poll tries again; nothing the person needs to know.
      }
    };
    const timer = window.setInterval(() => void check(), VERSION_POLL_MS);
    const onVisible = () => void check();
    const onRejection = (event: PromiseRejectionEvent) => {
      if (isStaleActionError(event.reason, unstable_isUnrecognizedActionError)) {
        event.preventDefault();
        setState('updated');
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [loadedOn, apiOrigin]);
  return <VersionNotice state={state} copy={copy} onRefresh={() => window.location.reload()} />;
}
