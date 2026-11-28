import { z } from 'zod';
import { WORKING_LANGUAGES, type WorkingLanguage } from './deals';

/**
 * The reader's language (T-172b, ADR 0064): the person's own and their organization's default, from the same
 * launch set as a pact's working language. Null clears it: the person then follows the organization, and the
 * organization English.
 */
export const APP_LANGUAGES = WORKING_LANGUAGES;
export type AppLanguage = WorkingLanguage;
export const appLanguageSchema = z.enum(APP_LANGUAGES);

/** `PUT /v1/me/locale` and `PUT /v1/organization/locale`. */
export const setLocaleBodySchema = z.object({ locale: appLanguageSchema.nullable() }).strict();
export type SetLocaleBody = z.infer<typeof setLocaleBodySchema>;

export interface MyLocaleView {
  readonly locale: AppLanguage | null;
}

export interface OrganizationLocaleView {
  readonly defaultLocale: AppLanguage | null;
}
