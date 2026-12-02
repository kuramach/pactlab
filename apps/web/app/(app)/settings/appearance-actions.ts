'use server';

import { APPEARANCE_COOKIE, APPEARANCE_COOKIE_MAX_AGE, isAppearance } from '@pactlab/ui';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

/**
 * Appearance (T-213h, review item 28): light, dark, or the device's setting, kept on this device. Presentation only:
 * nothing on the server reads it but the page's own `data-theme`.
 */
export async function setAppearance(formData: FormData): Promise<void> {
  const value = formData.get('appearance');
  if (!isAppearance(value)) redirect('/settings/preferences?outcome=appearance-failed#appearance');
  const store = await cookies();
  if (value === 'system') store.delete(APPEARANCE_COOKIE);
  else store.set(APPEARANCE_COOKIE, value, { path: '/', maxAge: APPEARANCE_COOKIE_MAX_AGE, sameSite: 'lax', secure: process.env['NODE_ENV'] === 'production', httpOnly: true });
  redirect('/settings/preferences?outcome=appearance-saved#appearance');
}
