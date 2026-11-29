'use client';

import { Button } from '@pactlab/ui';

/** Print or save as PDF: the shareable form of the investor view. */
export function PrintButton({ label }: { label: string }) {
  return (
    <Button type="button" variant="outline" onClick={() => window.print()} className="print:hidden">
      {label}
    </Button>
  );
}
