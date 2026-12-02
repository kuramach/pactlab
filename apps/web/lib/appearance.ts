import { APPEARANCE_COOKIE, isAppearance, type Appearance } from '@pactlab/ui';
import { cookies } from 'next/headers';

/** This device's appearance (T-213h): the stored choice, else the device's own setting. */
export async function deviceAppearance(): Promise<Appearance> {
  const value = (await cookies()).get(APPEARANCE_COOKIE)?.value;
  return isAppearance(value) ? value : 'system';
}
