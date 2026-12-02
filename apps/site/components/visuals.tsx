import type { IconName } from '../lib/icons';
import { site } from '../lib/i18n/catalog';
import type { Locale } from '../lib/i18n/locales';
import { fill } from '../lib/i18n/localize';
import { isIndustryScreen, SCREEN_WIDTHS, screenFile, screenShot, type ScreenId } from '../lib/screens';
import { Icon } from './icon';

/**
 * The site's visual section patterns (T-214h, docs/ui-patterns.md): show, then say. Each one carries a section's
 * point, and the words under it are a caption.
 */

const [SMALL, LARGE] = SCREEN_WIDTHS;

/** A screen's alt text, caption and callouts in the reader's language. */
export function screenWords(id: ScreenId, locale: Locale, name = '') {
  const screens = site(locale).ui.visuals.screens;
  if (!isIndustryScreen(id)) return screens[id];
  const words = screens.industry;
  return { alt: fill(words.alt, { name }), caption: fill(words.caption, { name }), callouts: words.callouts };
}

/**
 * Screen + caption: a real Pactlab screen on synthetic data, in the reader's language, framed, with numbered callouts
 * and a one-line caption. The image keeps its size before it loads (no layout shift) and loads lazily unless it is
 * the page's first picture (`priority`).
 */
export function ScreenFigure({ id, locale, priority = false, tone = 'light', name = '' }: { id: ScreenId; locale: Locale; priority?: boolean; tone?: 'light' | 'dark'; /** The industry, for an industry's screen. */ name?: string }) {
  const shot = screenShot(id, locale);
  const words = screenWords(id, locale, name);
  const dark = tone === 'dark';
  const srcSet = (format: 'avif' | 'webp') => `${screenFile(id, locale, SMALL, format)} ${SMALL}w, ${screenFile(id, locale, LARGE, format)} ${LARGE}w`;
  const sizes = '(min-width: 1024px) 560px, calc(100vw - 48px)';
  return (
    <figure className="flex flex-col gap-3" data-screen={id}>
      <div className={`overflow-hidden rounded-2xl border bg-white ${dark ? 'border-white/10 shadow-2xl shadow-black/30' : 'border-navy/10 shadow-xl shadow-navy/10'}`}>
        <div aria-hidden="true" className={`flex gap-1.5 px-4 py-2.5 ${dark ? 'bg-mist' : 'bg-navy'}`}>
          <span className={`h-2.5 w-2.5 rounded-full ${dark ? 'bg-navy/20' : 'bg-white/40'}`} />
          <span className={`h-2.5 w-2.5 rounded-full ${dark ? 'bg-navy/20' : 'bg-white/40'}`} />
          <span className={`h-2.5 w-2.5 rounded-full ${dark ? 'bg-navy/20' : 'bg-white/40'}`} />
        </div>
        <div className="relative">
          <picture>
            <source type="image/avif" srcSet={srcSet('avif')} sizes={sizes} />
            <source type="image/webp" srcSet={srcSet('webp')} sizes={sizes} />
            <img
              src={screenFile(id, locale, SMALL, 'png')}
              alt={words.alt}
              width={shot.width / 2}
              height={shot.height / 2}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={priority ? 'high' : 'auto'}
              className="block h-auto w-full"
            />
          </picture>
          {shot.callouts.map(([x, y], index) => (
            <span
              key={`${x}-${y}`}
              aria-hidden="true"
              className="absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-indigo text-xs font-extrabold text-navy shadow-md ring-2 ring-white"
              style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            >
              {index + 1}
            </span>
          ))}
        </div>
      </div>
      <figcaption className={`flex flex-col gap-2 text-sm ${dark ? 'text-white/75' : 'text-slate-text'}`}>
        <span>
          {words.caption} {site(locale).ui.visuals.realScreen}
        </span>
        <ol className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-x-5">
          {words.callouts.map((callout, index) => (
            <li key={callout} className="flex items-center gap-2">
              <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo text-xs font-extrabold text-navy">
                {index + 1}
              </span>
              <span className={dark ? 'text-white' : 'text-navy'}>{callout}</span>
            </li>
          ))}
        </ol>
      </figcaption>
    </figure>
  );
}

/** Icon row: three to five points, each an icon and a short label, in place of a list of paragraphs. */
export function IconRow({ items, tone = 'light', narrow = false }: { items: readonly { icon: IconName; label: string }[]; tone?: 'light' | 'dark'; /** In half a page's width: two columns at most. */ narrow?: boolean }) {
  const dark = tone === 'dark';
  const columns = narrow ? 'sm:grid-cols-2' : ({ 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4', 5: 'sm:grid-cols-3 lg:grid-cols-5' }[items.length] ?? 'sm:grid-cols-3');
  return (
    <ul className={`grid gap-4 ${columns}`}>
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-3 sm:flex-col sm:items-start sm:gap-3">
          <span className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${dark ? 'bg-indigo/15 text-indigo' : 'bg-indigo/10 text-indigo-ink'}`}>
            <Icon name={item.icon} className="h-5 w-5" />
          </span>
          <span className={`font-semibold leading-snug ${dark ? 'text-white' : 'text-navy'}`}>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

interface Side {
  readonly label: string;
  readonly icon: IconName;
  readonly text: string;
}

/**
 * Before/after: two statements side by side with an arrow, the second highlighted. "What the seller said" next to
 * "what the records show" (`saidShows`), or what a finding rests on next to what it becomes.
 */
export function BeforeAfter({ before, after }: { before: Side; after: Side }) {
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-stretch">
      <div className="flex flex-col gap-2 rounded-2xl border border-navy/10 bg-white p-6">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-text">
          <Icon name={before.icon} className="h-4 w-4" />
          {before.label}
        </span>
        <p className="text-lg font-semibold leading-snug text-navy">{before.text}</p>
      </div>
      <span aria-hidden="true" className="flex items-center justify-center text-2xl font-extrabold text-indigo md:px-1">
        <span className="md:hidden">↓</span>
        <span className="hidden md:inline">→</span>
      </span>
      <div className="flex flex-col gap-2 rounded-2xl border-2 border-indigo bg-mist p-6">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-indigo-ink">
          <Icon name={after.icon} className="h-4 w-4" />
          {after.label}
        </span>
        <p className="text-lg font-semibold leading-snug text-navy">{after.text}</p>
      </div>
    </div>
  );
}

/** The said-against-shown labels, in the reader's language. */
export function saidShows(locale: Locale, said: string, shows: string): { before: Side; after: Side } {
  const words = site(locale).ui.visuals.beforeAfter;
  return { before: { label: words.said, icon: 'MessageSquareQuote', text: said }, after: { label: words.shows, icon: 'FileCheck', text: shows } };
}

/** Big number: one figure and a one-line label. */
export function BigNumbers({ items, tone = 'light' }: { items: readonly { figure: string; label: string }[]; tone?: 'light' | 'dark' }) {
  const dark = tone === 'dark';
  return (
    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <li key={item.label} className="flex flex-col gap-1">
          <span className={`text-3xl font-extrabold tracking-tight ${dark ? 'text-white' : 'text-navy'}`}>{item.figure}</span>
          <span className={`text-sm ${dark ? 'text-white/75' : 'text-slate-text'}`}>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
