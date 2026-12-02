import { APPEARANCE_COOKIE, PACTLAB_TAGLINE, themeAttribute } from '@pactlab/ui';
import type { Metadata } from 'next';
import { Inter, Manrope, Source_Serif_4 } from 'next/font/google';
import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { APP_TIME_ZONE_COOKIE } from '../lib/i18n/locales';
import { getI18n } from '../lib/i18n/server';
import { TimeZoneCookie } from './_components/time-zone-cookie';
import './globals.css';

// Brand typeface. Self-hosted at build time by next/font; no runtime request to Google.
const manrope = Manrope({ subsets: ['latin'], display: 'swap', variable: '--font-manrope' });
// The other fonts an organization's brand kit may choose (T-123); loaded only where used.
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter', preload: false });
const sourceSerif = Source_Serif_4({ subsets: ['latin'], display: 'swap', variable: '--font-source-serif', preload: false });

export const metadata: Metadata = {
  icons: {
    icon: [
      { url: '/brand/favicon.svg', type: 'image/svg+xml' },
      { url: '/brand/favicon-32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: '/brand/apple-touch-icon.png',
  },
  title: { default: 'Pactlab', template: '%s · Pactlab' },
  description: PACTLAB_TAGLINE,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The reader's language (T-172), so assistive technology reads German text as German.
  const [{ lang }, store] = await Promise.all([getI18n(), cookies()]);
  return (
    // Light or dark (T-213h): the person's choice on this device; with none, the stylesheet follows the device.
    <html lang={lang} data-theme={themeAttribute(store.get(APPEARANCE_COOKIE)?.value)} className={`${manrope.variable} ${inter.variable} ${sourceSerif.variable}`}>
      <body className="bg-background font-sans text-foreground antialiased">
        <TimeZoneCookie current={store.get(APP_TIME_ZONE_COOKIE)?.value ?? null} />
        {children}
      </body>
    </html>
  );
}
