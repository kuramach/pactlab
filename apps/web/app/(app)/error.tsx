'use client';

import { Button } from '@pactlab/ui';
import { unstable_isUnrecognizedActionError } from 'next/navigation';
import { useEffect, useState } from 'react';
import { isStaleActionError } from '../../lib/version-skew';
import { useAppErrorCopy } from './_lib/error-copy';
import { fileBugReport } from './_lib/bugs/actions';
import { OPEN_BUG_REPORT_EVENT } from './_lib/bugs/bug-reporter';
import { pageContext } from './_lib/bugs/capture';

/**
 * A page that failed to render (T-072): the error is filed automatically and
 * the person sees a plain message with the reference — never a stack trace.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const copy = useAppErrorCopy();
  const [reference, setReference] = useState<string | null>(null);
  // A Server Action from an earlier release (T-205): Pactlab was updated under the tab. Not a bug; never reloads by itself.
  const stale = isStaleActionError(error, unstable_isUnrecognizedActionError);
  useEffect(() => {
    if (stale) return;
    void fileBugReport({
      trigger: 'FRONTEND_EXCEPTION',
      title: 'A page failed to load',
      severity: 'HIGH',
      dealId: /^\/deals\/([0-9a-f-]{36})/.exec(window.location.pathname)?.[1] ?? '',
      context: { ...pageContext(), error: { name: error.name, message: error.digest ? `digest ${error.digest}` : error.message.slice(0, 2000), ...(error.stack ? { stack: error.stack.slice(0, 8000) } : {}) } },
    }).then((result) => setReference(result.ok ? result.reference : null));
  }, [error, stale]);
  if (stale) {
    return (
      <div role="alert" className="flex max-w-xl flex-col gap-3 rounded-2xl border border-border p-6">
        <h2 className="text-section font-bold tracking-tight">{copy.updatedTitle}</h2>
        <p className="text-sm text-muted-foreground">{copy.updatedBody}</p>
        <div className="flex gap-2">
          <Button size="sm" type="button" onClick={() => window.location.reload()}>
            {copy.refresh}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div role="alert" className="flex max-w-xl flex-col gap-3 rounded-2xl border border-border p-6">
      <h2 className="text-section font-bold tracking-tight">{copy.title}</h2>
      <p className="text-sm text-muted-foreground">
        {copy.logged}{reference ? <> — {copy.reference} <strong>{reference}</strong></> : null}{copy.keepWorking}
      </p>
      <div className="flex gap-2">
        <Button size="sm" type="button" onClick={reset}>
          {copy.tryAgain}
        </Button>
        <Button variant="outline" size="sm"
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent(OPEN_BUG_REPORT_EVENT, { detail: { name: error.name, message: error.message } }))}
        >
          {copy.tellUs}
        </Button>
      </div>
    </div>
  );
}
