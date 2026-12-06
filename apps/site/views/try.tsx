import Link from 'next/link';
import { CtaBand, SignUpLink } from '../components/cta';
import { Icon, IconTile } from '../components/icon';
import { PageHero, Section } from '../components/page-hero';
import { site } from '../lib/i18n/catalog';
import { fill } from '../lib/i18n/localize';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { pageMetadata, shortTitle } from '../lib/seo';
import { findTryPack, TRY_PACKS, trySteps, type TryPack } from '../lib/try';

/** A sample deal's name in the reader's language: its industry's name. */
const packName = (locale: Locale, pack: TryPack) => site(locale).industries.find((industry) => industry.slug === pack.slug)?.name ?? pack.name;

export function tryMetadata(locale: Locale) {
  const words = site(locale).ui.tryPage;
  return pageMetadata({ title: words.metaTitle, description: words.description, path: '/try', locale });
}

/** The sample deals (every language since T-214l): pick one, then follow its steps. */
export function TryPage({ locale }: { locale: Locale }) {
  const words = site(locale).ui.tryPage;
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.description} icon="Database" locale={locale} />
      <Section title={words.pickTitle} body={words.pickBody}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {TRY_PACKS.map((pack) => (
            <li key={pack.slug}>
              <Link href={localeHref(locale, `/try/${pack.slug}`)} className="flex h-full flex-col gap-2 rounded-2xl border border-foreground/10 bg-card p-6 hover:border-indigo">
                <span className="text-lg font-extrabold text-foreground">{packName(locale, pack)}</span>
                <span className="text-sm text-slate-text">{fill(pack.extracts.length === 1 ? words.cardOne : words.cardOther, { count: pack.extracts.length })}</span>
                <span className="mt-auto inline-flex items-center gap-1 text-sm font-semibold text-indigo-ink">
                  {words.walk} <Icon name="ArrowLeftRight" className="h-4 w-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

export const tryPackParams = () => TRY_PACKS.map((pack) => ({ slug: pack.slug }));

export function tryPackMetadata(locale: Locale, slug: string) {
  const pack = findTryPack(slug);
  if (!pack) return {};
  const words = site(locale).ui.tryPage;
  const name = packName(locale, pack);
  return pageMetadata({ title: shortTitle(fill(words.packMetaTitle, { name }), fill(words.packMetaTitleShort, { name })), description: fill(words.packMetaDescription, { name }), path: `/try/${pack.slug}`, locale });
}

const download = 'inline-flex items-center rounded-lg border border-foreground/25 px-4 py-2 text-sm font-bold text-foreground hover:border-foreground';

/** One sample deal: its files, then the steps from an empty account to terms. */
export function TryPackPage({ locale, slug }: { locale: Locale; slug: string }) {
  const pack = findTryPack(slug);
  if (!pack) return null;
  const { content, ui } = site(locale);
  const words = ui.tryPage;
  const name = packName(locale, pack);
  const steps = trySteps(pack, words.steps);
  return (
    <>
      <PageHero
        eyebrow={words.eyebrow}
        title={fill(words.packTitle, { name })}
        body={words.packBody}
        icon="Database"
        locale={locale}
        crumbs={[
          { label: ui.crumbs.try, href: '/try' },
          { label: name, href: `/try/${pack.slug}` },
        ]}
      >
        {/* One way in for a layman (T-214d, item 15): the sample deal's files open in the browser, no account needed. */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <a href={pack.folderUrl} className="inline-flex items-center rounded-lg bg-indigo px-5 py-3 font-bold text-navy hover:bg-indigo-soft">
              {words.open}
            </a>
            <SignUpLink tone="dark" locale={locale} />
          </div>
          <p className="text-sm text-white/70">{words.openNote}</p>
        </div>
      </PageHero>
      <Section title={words.filesTitle} body={words.filesBody}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <a href={pack.dataRoomUrl} className={download} download>
              {words.dataRoom}
            </a>
            {pack.extracts.map((extract) => (
              <a key={extract.fileName} href={extract.url} className={download} download>
                {fill(words.extract, { label: extract.label, file: extract.fileName })}
              </a>
            ))}
          </div>
        </div>
      </Section>
      <Section title={words.stepsTitle} tone="mist">
        {/* Each step carries its files, its clicks and what you will see: not a StepsDiagram (T-214l). */}
        <ol className="flex flex-col gap-4">
          {steps.map((step, index) => (
            <li key={step.title} className="flex gap-4 rounded-2xl border border-foreground/10 bg-card p-6">
              <IconTile name={step.icon} />
              <div className="flex flex-col gap-2">
                <p className="text-xs font-bold uppercase tracking-widest text-indigo-ink">{fill(words.stepLabel, { number: index + 1, where: step.where })}</p>
                <h3 className="text-lg font-extrabold text-foreground">{step.title}</h3>
                <ul className="list-disc pl-5 text-sm text-slate-text">
                  {step.do.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className="text-sm">
                  <span className="font-semibold">{words.youWillSee}</span>
                  {step.see}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
