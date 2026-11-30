import type { PublicListingView } from '@pactlab/contracts';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PactlabLockup } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EN, type Messages } from '../../../lib/i18n';
import { Teaser } from './teaser';

export type PublicListingCopy = Messages['publicListing'];

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const INTENTS = ['STRATEGIC', 'FINANCIAL', 'INDIVIDUAL', 'ADVISER'] as const;

/** The request-for-access form. Disabled in the seller's preview. */
export function RequestForm({ action, error, disabled = false, c = EN.m.publicListing.form, intents = EN.m.publicListing.intents }: { action?: (form: FormData) => Promise<void>; error?: string; disabled?: boolean; c?: PublicListingCopy['form']; intents?: PublicListingCopy['intents'] }) {
  return (
    <>
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            {error}
          </p>
        ) : null}
        <form action={action} className="flex flex-col gap-3 text-sm">
          <fieldset disabled={disabled} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 font-medium">
              {c.name}
              <input name="name" required maxLength={120} autoComplete="name" className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {c.firm}
              <input name="firm" required maxLength={200} autoComplete="organization" className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {c.email}
              <input name="email" type="email" required maxLength={254} autoComplete="email" className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {c.intent}
              <select name="intent" required defaultValue="" className={inputClass}>
                <option value="" disabled>
                  {c.chooseOne}
                </option>
                {INTENTS.map((value) => (
                  <option key={value} value={value}>
                    {intents[value]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {c.message}
              <textarea name="message" rows={3} maxLength={1000} className={inputClass} />
            </label>
            {/* Left empty by people; filled by bots. */}
            <div aria-hidden className="absolute -left-[9999px]">
              <label>
                {c.website}
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <label className="flex items-start gap-2 font-normal text-muted-foreground">
              <input type="checkbox" name="consent" required className="mt-1" />
              <span>{c.consent}</span>
            </label>
            <Button type="submit">{c.submit}</Button>
          </fieldset>
        </form>
      </CardContent>
    </>
  );
}

/** The public page's layout: the teaser (with pictures and video) beside the request card. */
export function ListingPage({ listing, imageHref, banner, children, c = EN.m.publicListing }: { c?: PublicListingCopy; listing: Omit<PublicListingView, 'slug' | 'indexable' | 'publishedAt'>; imageHref: (id: string) => string; banner?: ReactNode; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-muted/40">
      {banner}
      <header className="border-b border-border bg-white px-4 py-4 sm:px-8">
        <Link href="/" aria-label={c.brand}>
          <PactlabLockup withTagline={false} />
        </Link>
      </header>
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-8 sm:px-8 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardContent className="pt-6">
            <Teaser listing={listing} imageHref={imageHref} c={c.teaser} />
          </CardContent>
        </Card>
        <Card id="request" className="h-fit">
          {children}
        </Card>
      </div>
    </main>
  );
}
