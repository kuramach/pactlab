'use client';

import { useEffect, useState } from 'react';

/** After the app records an application it sends the visitor back with `?applied=1`; the static page says so. */
export function ResellerReceived({ message }: { message: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(new URLSearchParams(window.location.search).get('applied') === '1');
  }, []);
  if (!shown) return null;
  return (
    <p role="status" className="mb-6 rounded-lg border border-foreground/10 bg-card p-4 font-semibold text-foreground">
      {message}
    </p>
  );
}
