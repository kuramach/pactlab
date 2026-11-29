import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import type { I18n } from '../../../lib/i18n';
import { APP_LOCALE_NAMES, isOfferedLocale, offeredLocales } from '../../../lib/i18n/locales';
import { setLanguage, setOrganizationLanguage } from './language-actions';

/**
 * Settings → Language (T-172, T-172b): each language named in itself. The person's choice is stored on them, or
 * left to the organization's default; owners and admins set that default beside it.
 */
export function LanguageCard({
  t,
  outcome,
  chosen,
  organization,
}: {
  t: I18n;
  outcome: string | undefined;
  /** The person's stored choice, else this device's; null follows the organization. */
  chosen: string | null;
  /** The active organization, its default, and whether this person may change it. */
  organization: { name: string; defaultLocale: string | null; canEdit: boolean } | null;
}) {
  const words = t.m.settings.language;
  const organizationDefault = isOfferedLocale(organization?.defaultLocale) ? organization.defaultLocale : 'en';
  const notice =
    outcome === 'language-saved' ? words.saved : outcome === 'language-organization-saved' ? words.organization.saved : outcome === 'language-failed' || outcome === 'language-invalid' ? words.failed : null;
  return (
    <Card id="language">
      <CardHeader>
        <CardTitle>{words.title}</CardTitle>
        <CardDescription>{words.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {notice ? (
          <p
            role={notice === words.failed ? 'alert' : 'status'}
            className={notice === words.failed ? 'rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950' : 'rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900'}
          >
            {notice}
          </p>
        ) : null}
        <form action={setLanguage} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 font-medium">
            {words.label}
            <select name="locale" defaultValue={isOfferedLocale(chosen) ? chosen : ''} className="rounded-md border border-border bg-background px-2 py-1">
              {organization ? <option value="">{t.fill(words.followOrganization, { language: APP_LOCALE_NAMES[organizationDefault] })}</option> : null}
              {offeredLocales().map((locale) => (
                <option key={locale} value={locale} lang={locale}>
                  {APP_LOCALE_NAMES[locale]}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" variant="outline">
            {words.save}
          </Button>
        </form>
        <p className="text-muted-foreground">{words.followsYou}</p>
        {organization?.canEdit ? (
          <form action={setOrganizationLanguage} className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 font-medium">
                {words.organization.label}
                <select name="locale" defaultValue={organizationDefault} className="rounded-md border border-border bg-background px-2 py-1">
                  {offeredLocales().map((locale) => (
                    <option key={locale} value={locale} lang={locale}>
                      {APP_LOCALE_NAMES[locale]}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" size="sm" variant="outline">
                {words.organization.save}
              </Button>
            </div>
            <p className="text-muted-foreground">{t.fill(words.organization.hint, { organization: organization.name })}</p>
          </form>
        ) : null}
        <p className="text-muted-foreground">{words.pilot}</p>
      </CardContent>
    </Card>
  );
}
