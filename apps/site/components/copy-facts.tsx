'use client';

import { useState } from 'react';

/** Copies a facts table as plain text, one "Area: fact" line per row, for a reviewer's questionnaire. */
export function CopyFacts({ text, label, copied }: { text: string; label: string; copied: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setDone(true);
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex min-h-11 items-center rounded-lg border border-foreground/20 px-4 font-semibold text-foreground hover:border-indigo hover:text-indigo-ink"
    >
      <span aria-live="polite">{done ? copied : label}</span>
    </button>
  );
}
