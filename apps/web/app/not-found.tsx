import { buttonVariants, PactlabLogo } from '@pactlab/ui';
import Link from 'next/link';
import { getI18n } from '../lib/i18n/server';

/** Unknown address: always a way back to Home and My deals. */
export default async function NotFound() {
  const c = (await getI18n()).m.auth.notFound;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-muted p-6 text-center">
      <Link href="/" aria-label={c.homeLabel}>
        <PactlabLogo />
      </Link>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-indigo-ink">404</p>
        <h1 className="text-title font-extrabold tracking-tight">{c.title}</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {c.description}
        </p>
      </div>
      <div className="flex gap-3">
        <Link href="/" className={buttonVariants()}>
          {c.goHome}
        </Link>
        <Link href="/deals" className={buttonVariants({ variant: 'outline' })}>
          {c.myDeals}
        </Link>
      </div>
    </main>
  );
}
