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
    <p role="status" className="mb-6 rounded-lg border border-navy/10 bg-white p-4 font-semibold text-navy">
      {message}
    </p>
  );
}
