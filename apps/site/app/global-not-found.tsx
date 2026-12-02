import type { Metadata } from 'next';
import Link from 'next/link';
import { NAV, RESOURCES } from '../lib/content';
import { LOCALE_NAMES, localeHref, PUBLISHED_LOCALES } from '../lib/i18n/locales';
import './globals.css';

/**
 * The site's 404 (out/404/index.html, served by CloudFront for any missing
 * key). Each language has its own root layout (T-171), so the 404 is
 * self-contained. It is a way on, not a dead end (T-214 item 20): the five
 * main pages, and every published language's home page.
 */
export const metadata: Metadata = { title: 'Page not found · Pactlab', robots: { index: false, follow: false } };

/** The main pages a lost visitor most likely wanted, in the top bar's words. */
const MAIN = ['/product', '/industries', '/pricing', '/security', '/try'] as const;
const MAIN_LINKS = MAIN.map((href) => [...NAV, ...RESOURCES].find((item) => item.href === href) ?? { href, label: href });

export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body className="bg-card font-sans text-foreground antialiased">
        <main className="mx-auto flex min-h-screen max-w-2xl flex-col items-start justify-center gap-6 px-6 py-12">
          <picture>
            <source media="(prefers-color-scheme: dark)" srcSet="/brand/pactlab-logo-light.svg" />
            <img src="/brand/pactlab-logo.svg" alt="Pactlab" width={157} height={60} />
          </picture>
          <h1 className="text-4xl font-extrabold tracking-tight">Page not found</h1>
          <p className="text-lg text-slate-text">The page you asked for is not here. One of these may be what you were looking for.</p>
          <nav aria-label="Main pages">
            <ul className="flex flex-col gap-1">
              {MAIN_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="inline-flex min-h-11 items-center text-lg font-semibold text-indigo-ink underline-offset-4 hover:underline">
                    {link.label} →
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/" className="inline-flex items-center rounded-lg bg-navy px-5 py-3 font-bold text-white dark:ring-1 dark:ring-white/25 hover:bg-indigo hover:text-navy">
              Pactlab home
            </Link>
            {PUBLISHED_LOCALES.filter((locale) => locale !== 'en').map((locale) => (
              <Link key={locale} href={localeHref(locale, '/')} lang={locale} className="inline-flex min-h-11 items-center font-semibold text-slate-text underline-offset-4 hover:underline">
                {LOCALE_NAMES[locale]}
              </Link>
            ))}
          </div>
        </main>
      </body>
    </html>
  );
}
