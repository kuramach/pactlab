import type { ReactNode } from 'react';
import type { Crumb } from '../lib/seo';
import { Breadcrumbs } from './breadcrumbs';
import { DemoButton } from './cta';
import type { IconName } from '../lib/content';
import type { Locale } from '../lib/i18n/locales';
import { Icon } from './icon';

/** Navy page header shared by inner pages. */
export function PageHero({
  eyebrow,
  title,
  body,
  icon,
  crumbs,
  children,
  action = children === undefined || children === null,
  locale = 'en',
  visual,
  mark,
}: {
  eyebrow: string;
  title: string;
  body: string;
  icon?: IconName;
  /** Breadcrumb trail ending with this page; omitted on top-level pages. */
  crumbs?: readonly Crumb[];
  children?: ReactNode;
  /**
   * The page's main action above the fold (T-214c, item 10): the pilot request. On by default for a
   * hero with no action of its own; a page whose children carry one leaves it off.
   */
  action?: boolean;
  locale?: Locale;
  /** The page's first picture (T-214h): a product screen or a diagram beside the words, so the page shows before it says. */
  visual?: ReactNode;
  /** A product identity shown above the eyebrow (the Rinse lockup, T-211). */
  mark?: ReactNode;
}) {
  const words = (
    <>

        {mark}
        {crumbs ? <Breadcrumbs crumbs={crumbs} tone="dark" locale={locale} /> : null}
        <p className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-indigo">
          {icon ? <Icon name={icon} className="h-4 w-4" /> : null}
          {eyebrow}
        </p>
        <h1 className="max-w-3xl text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">{title}</h1>
        <p className="max-w-2xl text-lg leading-relaxed text-white/80">{body}</p>
        {children}
        {action ? (
          <div className="flex flex-wrap items-center gap-4">
            <DemoButton locale={locale} />
          </div>
        ) : null}
    </>
  );
  return (
    <section className="bg-navy text-white">
      {visual ? (
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-6 py-16 md:py-20 lg:grid-cols-[1fr_1.1fr]">
          <div className="flex flex-col gap-5">{words}</div>
          <div>{visual}</div>
        </div>
      ) : (
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-6 py-16 md:py-20">{words}</div>
      )}
    </section>
  );
}

export function Section({
  id,
  title,
  body,
  tone = 'white',
  children,
}: {
  id?: string;
  title: string;
  body?: string;
  tone?: 'white' | 'mist' | 'cloud' | 'navy';
  /** Optional: a short block may be a heading and a paragraph only. */
  children?: ReactNode;
}) {
  const background = { white: 'bg-card', mist: 'bg-mist', cloud: 'bg-cloud', navy: 'bg-navy text-white' }[tone];
  return (
    <section id={id} className={background}>
      <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
        <h2 className="max-w-3xl text-3xl font-extrabold tracking-tight">{title}</h2>
        {body ? (
          <p className={`mt-3 max-w-2xl text-lg leading-relaxed ${tone === 'navy' ? 'text-white/80' : 'text-slate-text'}`}>{body}</p>
        ) : null}
        {children ? <div className="mt-10">{children}</div> : null}
      </div>
    </section>
  );
}
