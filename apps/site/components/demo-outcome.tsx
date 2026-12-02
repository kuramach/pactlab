'use client';

import { useEffect, useState } from 'react';

type Outcome = 'received' | 'check' | 'retry';
const BY_PARAM: Record<string, Outcome> = { '1': 'received', check: 'check', retry: 'retry' };

/**
 * After the app takes a Book a demo request it sends the visitor back with `?sent=1` (received),
 * `?sent=check` (a field to fix) or `?sent=retry` (Pactlab could not be reached); the static page says so.
 */
export function DemoOutcome({ messages }: { messages: Record<Outcome, string> }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  useEffect(() => {
    setOutcome(BY_PARAM[new URLSearchParams(window.location.search).get('sent') ?? ''] ?? null);
  }, []);
  if (!outcome) return null;
  return (
    <p
      role={outcome === 'received' ? 'status' : 'alert'}
      className={`mb-6 rounded-lg border p-4 font-semibold ${outcome === 'received' ? 'border-foreground/10 bg-card text-foreground' : 'border-amber-500/40 bg-amber-50 text-foreground'}`}
    >
      {messages[outcome]}
    </p>
  );
}
