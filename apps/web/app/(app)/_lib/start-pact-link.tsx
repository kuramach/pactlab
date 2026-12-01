'use client';

import { buttonVariants } from '@pactlab/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** The top bar's Start a Pact: everywhere but the home, which has its own, so a page never shows two (T-213c). */
export function StartPactLink({ label }: { label: string }) {
  if (usePathname() === '/') return null;
  return (
    <Link href="/pacts/new" className={`${buttonVariants({ size: 'sm' })} hidden whitespace-nowrap sm:inline-flex`}>
      <Plus aria-hidden className="h-4 w-4" />
      {label}
    </Link>
  );
}
