import type { LeadMagnet, LeadSegment } from '@pactlab/domain';
import { magnetDocument } from '@pactlab/domain';
import { siteConfig } from '../lib/config';

const field = 'mt-1 w-full rounded-lg border border-foreground/20 bg-card px-3 py-2 text-foreground';
const label = 'block text-sm font-semibold text-foreground';

/**
 * The guide request form (T-088): a plain form that posts to the app's /guides/request (the static site
 * cannot call the API), which emails a confirmation link that is also the download. While marketing is
 * off (MARKETING_ENABLED unset) the form is not shown and the page says the guide is not open yet.
 */
export function GuideForm({ segment, magnet }: { segment: LeadSegment; magnet: LeadMagnet }) {
  const action = siteConfig().guideRequestUrl;
  const guide = magnetDocument(magnet);
  if (!action) {
    return <p className="max-w-2xl text-slate-text">{`${guide.title} is not open for requests yet. Until it is, you can try a sample deal on synthetic data with no sign-up.`}</p>;
  }
  return (
    <form method="post" action={action} className="grid max-w-2xl gap-4 sm:grid-cols-2">
      <input type="hidden" name="segment" value={segment} />
      <input type="hidden" name="magnet" value={magnet} />
      <label className={label}>
        Your name (optional)
        <input className={field} name="name" maxLength={120} autoComplete="name" />
      </label>
      <label className={label}>
        Work email
        <input className={field} name="email" type="email" required maxLength={254} autoComplete="email" />
      </label>
      {/* Never shown: filled only by bots, and dropped. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      <p className="text-sm text-slate-text sm:col-span-2">We’ll email the guide and a short series (5 emails over about 3 weeks). Unsubscribe any time.</p>
      <button type="submit" className="inline-flex items-center justify-center rounded-lg bg-navy px-5 py-3 font-bold text-white dark:ring-1 dark:ring-white/25 hover:bg-navy/90 sm:col-span-2 sm:justify-self-start">
        Email me the guide
      </button>
    </form>
  );
}
