'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiSend } from '../deals/_lib/api';
import { APP_LOCALE_COOKIE, APP_LOCALE_COOKIE_MAX_AGE, isOfferedLocale } from '../../../lib/i18n/locales';

/**
 * The reader's language (T-172, T-172b): stored on the person through the API, so it follows them across devices,
 * and on this device, so signed-out pages read it too. An empty choice follows the organization's default and
 * clears the device's. Only a language that is offered is stored; anything else is refused. Never a security
 * decision: the API reads nothing from it.
 */
export async function setLanguage(formData: FormData): Promise<void> {
  const value = formData.get('locale');
  if (value !== '' && !isOfferedLocale(value)) redirect('/settings/preferences?outcome=language-invalid#language');
  const locale = value === '' ? null : value;
  const result = await apiSend('PUT', '/v1/me/locale', { locale });
  if (result.kind !== 'ok') redirect('/settings/preferences?outcome=language-failed#language');
  const store = await cookies();
  if (locale === null) store.delete(APP_LOCALE_COOKIE);
  else store.set(APP_LOCALE_COOKIE, locale, { path: '/', maxAge: APP_LOCALE_COOKIE_MAX_AGE, sameSite: 'lax', secure: process.env['NODE_ENV'] === 'production', httpOnly: true });
  redirect('/settings/preferences?outcome=language-saved#language');
}

/** The organization's default (T-172b), for members who have not chosen; owners and admins only, the API re-checks. */
export async function setOrganizationLanguage(formData: FormData): Promise<void> {
  const value = formData.get('locale');
  if (!isOfferedLocale(value)) redirect('/settings/preferences?outcome=language-invalid#language');
  const result = await apiSend('PUT', '/v1/organization/locale', { locale: value });
  redirect(`/settings/preferences?outcome=${result.kind === 'ok' ? 'language-organization-saved' : 'language-failed'}#language`);
}
