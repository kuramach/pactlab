import { cookies } from 'next/headers';
import { cache } from 'react';
import { getSessionContext } from '../session';
import { i18nFor, type I18n } from './index';
import { validTimeZone } from '@pactlab/ui';
import { APP_LOCALE_COOKIE, APP_TIME_ZONE_COOKIE, resolveLocale } from './locales';

/**
 * The reader's i18n for this request (ADR 0064, T-172b): the language stored on the person (it follows them across
 * devices), else the one chosen on this device (signed-out pages, or a person who has stored none), else their
 * organization's default, else English. The person and organization come from `GET /v1/me`, already read for the
 * request's session. Dates and times are shown in the reader's time zone, as their browser reports it (T-213e).
 */
export const getI18n = cache(async (): Promise<I18n> => {
  const [store, session] = await Promise.all([cookies(), getSessionContext()]);
  const signedIn = session.kind === 'signed-in';
  return i18nFor(
    resolveLocale({
      user: signedIn ? session.locale : null,
      device: store.get(APP_LOCALE_COOKIE)?.value,
      organization: signedIn ? session.organization?.defaultLocale : null,
    }),
    validTimeZone(store.get(APP_TIME_ZONE_COOKIE)?.value),
  );
});

/** The language chosen on this device, if any (Settings shows it while the person has stored none). */
export async function deviceLocale(): Promise<string | null> {
  return (await cookies()).get(APP_LOCALE_COOKIE)?.value ?? null;
}
