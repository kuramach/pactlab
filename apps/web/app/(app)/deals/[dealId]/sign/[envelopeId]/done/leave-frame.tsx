'use client';

import { useEffect } from 'react';

/** Leaves the signing session's frame, so the pact opens in the whole window again. */
export function LeaveFrame({ href, label, action }: { href: string; label: string; action: string }) {
  useEffect(() => {
    (window.top ?? window).location.assign(href);
  }, [href]);
  return (
    <p className="text-sm">
      {label} <a href={href} target="_top" className="font-semibold text-indigo-ink underline">{action}</a>
    </p>
  );
}
