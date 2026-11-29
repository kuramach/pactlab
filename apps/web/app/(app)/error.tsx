'use client';

import { Button } from '@pactlab/ui';
import { useEffect, useState } from 'react';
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
  useEffect(() => {
    void fileBugReport({
      trigger: 'FRONTEND_EXCEPTION',
      title: 'A page failed to load',
      severity: 'HIGH',
      dealId: /^\/deals\/([0-9a-f-]{36})/.exec(window.location.pathname)?.[1] ?? '',
      context: { ...pageContext(), error: { name: error.name, message: error.digest ? `digest ${error.digest}` : error.message.slice(0, 2000), ...(error.stack ? { stack: error.stack.slice(0, 8000) } : {}) } },
    }).then((result) => setReference(result.ok ? result.reference : null));
  }, [error]);
  return (
    <div role="alert" className="flex max-w-xl flex-col gap-3 rounded-2xl border border-border p-6">
      <h2 className="text-lg font-semibold">{copy.title}</h2>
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
