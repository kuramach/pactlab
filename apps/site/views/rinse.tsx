import { CtaBand } from '../components/cta';
import { FeatureGrid } from '../components/features';
import { Icon } from '../components/icon';
import { IconRow, ScreenFigure } from '../components/visuals';
import { hasScreen } from '../lib/screens';
import { PageHero, Section } from '../components/page-hero';
import { Questions } from '../components/sections';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import type { Locale } from '../lib/i18n/locales';
import { formatMegabytes, latestByPlatform, loadRinseReleases, type RinsePlatform, type RinseRelease } from '../lib/rinse';
import { pageMetadata } from '../lib/seo';

const FEATURE_ICONS = ['Lock', 'ScanSearch', 'ListChecks', 'Stamp', 'FileCheck'] as const;
const STEP_ICONS = ['FileStack', 'Sparkles', 'ClipboardCheck'] as const;
const PLATFORM_ORDER = ['macos-arm64', 'macos-x64', 'windows-x64', 'linux-x64'] as const satisfies readonly RinsePlatform[];
const PLATFORM_WORD = { 'macos-arm64': 'macosArm', 'macos-x64': 'macosIntel', 'windows-x64': 'windows', 'linux-x64': 'linux' } as const;

export function rinseMetadata(locale: Locale) {
  const words = site(locale).ui.rinse;
  return {
    ...pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/rinse', locale }),
    // The Rinse mark on this page's tab, in place of the Pactlab flask (T-211).
    icons: {
      icon: [
        { url: '/brand/rinse-favicon-16.png', sizes: '16x16', type: 'image/png' },
        { url: '/brand/rinse-favicon-32.png', sizes: '32x32', type: 'image/png' },
        { url: '/brand/rinse-favicon-48.png', sizes: '48x48', type: 'image/png' },
      ],
      apple: '/brand/rinse-apple-touch-icon.png',
    },
  };
}

export async function RinsePage({ locale, releases }: { locale: Locale; releases?: readonly RinseRelease[] }) {
  const { content, ui } = site(locale);
  const words = ui.rinse;
  const feed = releases ?? (await loadRinseReleases());
  const latest = latestByPlatform(feed);
  const newest = feed[0];
  const features = words.features.map((feature, index) => ({ label: feature.title, icon: FEATURE_ICONS[index] ?? 'FileCheck' }));
  const steps = words.steps.map((step, index) => ({ label: `${index + 1}. ${step.title}`, icon: STEP_ICONS[index] ?? 'Sparkles' }));
  const requirements = words.requirements.map((item) => ({ ...item, icon: 'AppWindow' as const }));
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} icon="Sparkles" locale={locale} mark={<img src="/brand/rinse-logo-horizontal-dark.svg" alt="Pactlab Rinse" width={707} height={236} className="h-16 w-auto self-start md:h-20" />} visual={hasScreen('rinse-window') ? <ScreenFigure id="rinse-window" locale={locale} tone="dark" priority /> : undefined}>
        <a href="#download" className="inline-flex w-fit items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-indigo-soft">
          {words.downloadTitle}
        </a>
      </PageHero>
      <Section title={words.howTitle} body={words.howBody}>
        <IconRow items={steps} />
      </Section>
      <Section title={words.featuresTitle} tone="mist">
        <IconRow items={features} />
      </Section>
      <Section id="download" title={words.downloadTitle} body={words.downloadBody}>
        {newest ? (
          <div className="flex flex-col gap-8">
            <ul className="grid gap-4 md:grid-cols-2">
              {PLATFORM_ORDER.flatMap((platform) => {
                const found = latest[platform];
                if (!found) return [];
                const { asset, release } = found;
                return [
                  <li key={platform} className="flex flex-col gap-3 rounded-2xl border border-foreground/10 bg-card p-6">
                    <h3 className="text-lg font-bold text-foreground">{words.platforms[PLATFORM_WORD[platform]]}</h3>
                    <p className="text-sm text-slate-text">
                      {fill(words.version, { version: release.version })} · {fill(words.released, { date: release.publishedAt.slice(0, 10) })}
                      {asset.sizeBytes ? ` · ${formatMegabytes(asset.sizeBytes)}` : ''}
                    </p>
                    {release.version !== newest.version ? <p className="text-sm text-slate-text">{fill(words.olderRelease, { version: release.version })}</p> : null}
                    <p className="text-sm font-semibold text-foreground">{asset.signed ? words.signed : words.unsigned}</p>
                    {asset.minimumOs ? <p className="text-sm text-slate-text">{fill(words.minimumOs, { os: asset.minimumOs })}</p> : null}
                    <p className="text-xs text-slate-text">
                      {words.checksum}: <code className="break-all font-mono">{asset.sha256}</code>
                    </p>
                    <a
                      href={asset.url}
                      className="mt-auto inline-flex items-center justify-center gap-2 rounded-lg bg-navy px-5 py-3 font-bold text-white dark:ring-1 dark:ring-white/25 hover:bg-navy/90"
                      aria-label={`${words.download}: ${words.platforms[PLATFORM_WORD[platform]]}`}
                    >
                      <Icon name="Download" className="h-4 w-4" />
                      {words.download}
                    </a>
                  </li>,
                ];
              })}
            </ul>
            <p className="text-sm text-slate-text">{words.verify}</p>
            <div>
              <h3 className="text-xl font-bold text-foreground">{words.notesTitle}</h3>
              <p className="mt-1 text-sm text-slate-text">{fill(words.version, { version: newest.version })}</p>
              <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-slate-text">
                {newest.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <div className="max-w-2xl rounded-2xl border border-foreground/10 bg-card p-6">
            <h3 className="text-lg font-bold text-foreground">{words.notYetTitle}</h3>
            <p className="mt-2 text-slate-text">{words.notYetBody}</p>
          </div>
        )}
      </Section>
      <Section title={words.privacyTitle} body={words.privacyBody} tone="navy" />
      <Section title={words.requirementsTitle} tone="mist">
        <FeatureGrid features={requirements} columns={2} />
      </Section>
      <Section title={words.faqTitle}>
        <Questions items={words.faqs} />
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
