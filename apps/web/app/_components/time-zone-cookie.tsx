'use client';

import { browserTimeZone } from '@pactlab/ui';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { APP_LOCALE_COOKIE_MAX_AGE, APP_TIME_ZONE_COOKIE } from '../../lib/i18n/locales';

/**
 * Tells the server the reader's time zone (T-213e, review item 19), so dates and times are shown in it. The browser
 * reports the zone; it is kept in a cookie and the page is drawn again once, the first time it is learned or when
 * the reader travels. Renders nothing.
 */
export function TimeZoneCookie({ current }: { current: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const zone = browserTimeZone();
    if (zone === current) return;
    document.cookie = `${APP_TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=${APP_LOCALE_COOKIE_MAX_AGE}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
    router.refresh();
  }, [current, router]);
  return null;
}
