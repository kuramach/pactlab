import type { BrandKitView } from '@pactlab/contracts';
import { BRAND_FONT_LABELS, BRAND_FONTS, PACTLAB_BRAND } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, FileDrop } from '@pactlab/ui';
import { CopyButton } from '../_lib/copy-button';
import { BrandFetchWait } from './brand-refresh';
import { apiGet } from '../deals/_lib/api';
import { serverEnv } from '../../../lib/env';
import { getI18n } from '../../../lib/i18n/server';
import type { I18n } from '../../../lib/i18n';
import { applyBrandDraft, fetchBrandAgain, revertBrand, saveBrandKit, saveBrandWebsite, uploadBrandLogo } from './brand-actions';

const OUTCOME_TONES: Record<string, 'ok' | 'error'> = {
  fetched: 'ok',
  applied: 'ok',
  saved: 'ok',
  reverted: 'ok',
  'website-invalid': 'error',
  'logo-missing': 'error',
  'logo-too-large': 'error',
  'logo-type': 'error',
  'fetch-failed': 'error',
  error: 'error',
};
const OUTCOME_KEYS: Record<string, keyof I18n['m']['appSettings']['brand']['outcomes']> = {
  fetched: 'fetched',
  applied: 'applied',
  saved: 'saved',
  reverted: 'reverted',
  'website-invalid': 'websiteInvalid',
  'logo-missing': 'logoMissing',
  'logo-too-large': 'logoTooLarge',
  'logo-type': 'logoType',
  'fetch-failed': 'fetchFailed',
  error: 'error',
};

const SOURCE_KEYS: Record<BrandKitView['source'], 'default' | 'extracted' | 'edited'> = { DEFAULT: 'default', EXTRACTED: 'extracted', EDITED: 'edited' };

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/** A link as a field's placeholder: a format, not copy. */
const URL_EXAMPLE = 'https://example.com';

function Swatch({ color, label, none }: { color: string | null; label: string; none: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span aria-hidden className="h-5 w-5 rounded border border-border" style={{ background: color ?? 'transparent' }} />
      {label}: {color ?? none}
    </span>
  );
}

/**
 * Settings → Brand (T-123): your logo, colors and font across Pactlab, drafted from your website
 * and reviewed by an owner or admin. Members see the current kit.
 */
export async function BrandCard({ outcome, since }: { outcome?: string | undefined; since?: string | undefined }) {
  const result = await apiGet<BrandKitView>('/v1/organization/brand');
  if (result.kind !== 'ok') return null;
  const kit = result.data;
  const t = await getI18n();
  const c = t.m.appSettings.brand;
  // After "Save and fetch" or "Fetch again": wait for suggestions newer than the request, then say how it went.
  const waiting = outcome === 'fetching' && Boolean(since) && !(kit.draft && kit.draft.extractedAt >= (since ?? ''));
  const finished = outcome === 'fetching' && !waiting;
  const failedFetch = finished && Boolean(kit.draft?.notes.some((note) => note.startsWith('Reading the website did not finish') || note.startsWith('The website could not be read') || note.startsWith('The website answered')));
  const outcomeKey = finished ? (failedFetch ? 'fetch-failed' : 'fetched') : outcome && outcome !== 'fetching' ? outcome : undefined;
  const messageKey = outcomeKey ? OUTCOME_KEYS[outcomeKey] : undefined;
  const message = outcomeKey && messageKey ? { tone: OUTCOME_TONES[outcomeKey], text: c.outcomes[messageKey] } : undefined;
  const signInLink = `${serverEnv().APP_BASE_URL ?? ''}/login/${kit.slug}`;
  return (
    <Card id="brand" section="brand">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {c.title} <Badge variant="neutral">{c.sources[SOURCE_KEYS[kit.source]]}</Badge>
        </CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6 text-sm">
        {waiting ? <BrandFetchWait /> : null}
        {message ? (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className="rounded-md border border-border bg-muted px-3 py-2">
            {message.text}
          </p>
        ) : null}

        <section aria-label={c.current} className="flex flex-wrap items-center gap-6 rounded-lg border border-border p-4">
          {kit.hasLogo ? (
            <span className={kit.logoLight ? 'inline-flex rounded-lg bg-navy px-3 py-2' : 'inline-flex'}>
              <img src={`/brand-logo?v=${encodeURIComponent(kit.version)}`} alt={t.fill(c.logoAlt, { name: kit.organizationName })} className="h-10 w-auto max-w-[12rem] object-contain" />
            </span>
          ) : (
            <span className="text-muted-foreground">{c.noLogo}</span>
          )}
          <Swatch color={kit.accentColor ?? PACTLAB_BRAND.accentColor} label={c.accent} none={c.none} />
          <span>{c.font} {BRAND_FONT_LABELS[kit.font]}</span>
          {kit.accentAdjusted ? <span className="text-muted-foreground">{t.fill(c.accentAdjusted, { color: kit.accentReadable ?? '' })}</span> : null}
        </section>

        {kit.canEdit ? (
          <>
            <form action={saveBrandWebsite} className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 font-medium">
                {c.website}
                <input name="websiteUrl" type="text" inputMode="url" defaultValue={kit.websiteUrl ?? ''} placeholder={URL_EXAMPLE} className={inputClass} />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" variant="outline">
                  {c.saveFetch}
                </Button>
                {kit.websiteUrl ? (
                  <Button type="submit" size="sm" variant="ghost" formAction={fetchBrandAgain}>
                    {c.fetchAgain}
                  </Button>
                ) : null}
              </div>
            </form>

            {kit.draft ? (
              <section aria-label={c.suggestedLabel} className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-4">
                <p className="font-semibold">{t.fill(c.suggestedFrom, { url: kit.draft.websiteUrl })}</p>
                <div className="flex flex-wrap items-center gap-6">
                  {kit.draft.hasLogo ? (
                    <span className={kit.draft.logoLight ? 'inline-flex rounded-lg bg-navy px-3 py-2' : 'inline-flex'}>
                      <img src={`/brand-logo?which=draft&v=${encodeURIComponent(kit.draft.extractedAt)}`} alt={c.suggestedLogo} className="h-10 w-auto max-w-[12rem] object-contain" />
                    </span>
                  ) : null}
                  <Swatch color={kit.draft.accentColor} label={c.accent} none={c.none} />
                  <span>{c.font} {BRAND_FONT_LABELS[kit.draft.font]}</span>
                </div>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {kit.draft.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
                <form action={applyBrandDraft}>
                  <Button type="submit" size="sm">
                    {c.apply}
                  </Button>
                </form>
              </section>
            ) : null}

            <form action={uploadBrandLogo} className="flex flex-col gap-2">
              <span className="font-medium">{c.uploadLabel}</span>
              <FileDrop name="logo" accept="image/png,image/jpeg,image/svg+xml" compact formats={['PNG', 'JPEG', 'SVG']} label={c.uploadLabel} copy={t.m.common.fileDrop} />
              <div>
                <Button type="submit" size="sm" variant="outline">
                  {c.upload}
                </Button>
              </div>
            </form>

            <form action={saveBrandKit} className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-6">
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="useAccent" defaultChecked={kit.accentColor !== null} />
                  {c.accentColor}
                  <input type="color" name="accentColor" defaultValue={kit.accentColor ?? PACTLAB_BRAND.accentColor} aria-label={c.accentColor} />
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="usePrimary" defaultChecked={kit.primaryColor !== null} />
                  {c.primaryColor}
                  <input type="color" name="primaryColor" defaultValue={kit.primaryColor ?? PACTLAB_BRAND.primaryColor} aria-label={c.primaryColorLabel} />
                </label>
                <label className="flex items-center gap-2">
                  {c.fontLabel}
                  <select name="font" defaultValue={kit.font} className="rounded-md border border-border bg-background px-2 py-1">
                    {BRAND_FONTS.map((font) => (
                      <option key={font} value={font}>
                        {BRAND_FONT_LABELS[font]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" variant="outline">
                  {c.saveColors}
                </Button>
                {kit.source !== 'DEFAULT' ? (
                  <Button type="submit" size="sm" variant="ghost" formAction={revertBrand}>
                    {c.revert}
                  </Button>
                ) : null}
              </div>
            </form>
          </>
        ) : (
          <p className="text-muted-foreground">{c.adminOnly}</p>
        )}

        {kit.source !== 'DEFAULT' ? (
          <section aria-label={c.signInPage} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-4">
            <span>
              {c.signInPage}: <span className="font-mono text-xs">{signInLink}</span>
            </span>
            <CopyButton text={signInLink} label={c.copyLink} />
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
