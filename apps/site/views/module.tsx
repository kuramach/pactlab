import Link from 'next/link';
import { CtaBand } from '../components/cta';
import { FeatureGrid } from '../components/features';
import { Flow } from '../components/flow';
import { ModuleMark } from '../components/icon';
import { PageHero, Section } from '../components/page-hero';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import { pageMetadata } from '../lib/seo';

/** Where each module sits in the decision loop (the loop's step keys). */
const FLOW_STEPS: Readonly<Record<string, readonly string[]>> = {
  revenue: ['Evidence', 'Finding'],
  technology: ['Evidence', 'Finding'],
  delivery: ['Evidence', 'Finding'],
  documents: ['Evidence', 'Finding'],
  findings: ['Finding', 'Review', 'Assumption'],
  valuation: ['Assumption', 'Valuation', 'Deal terms'],
};

export const moduleParams = () => site('en').modules.map((module) => ({ slug: module.slug }));

const findModule = (locale: Locale, slug: string) => site(locale).modules.find((module) => module.slug === slug);

export function moduleMetadata(locale: Locale, slug: string) {
  const module = findModule(locale, slug);
  return module ? pageMetadata({ title: module.name, description: module.summary, path: `/product/${module.slug}`, locale }) : {};
}

/** A product module's page (every language since T-214l): its question, what it does, what the reviewer gets, and where it sits in the loop. */
export function ModulePage({ locale, slug }: { locale: Locale; slug: string }) {
  const { content, ui, modules } = site(locale);
  const module = findModule(locale, slug);
  if (!module) return null;
  const words = ui.modulePage;
  const others = modules.filter((other) => other.slug !== module.slug);
  return (
    <>
      <PageHero
        eyebrow={module.name}
        title={module.question}
        body={module.intro}
        icon={module.icon}
        locale={locale}
        crumbs={[
          { label: ui.crumbs.home, href: '/' },
          { label: ui.crumbs.product, href: '/product' },
          { label: module.name, href: `/product/${module.slug}` },
        ]}
      />
      <Section title={words.whatItDoes}>
        <FeatureGrid features={module.features} />
      </Section>
      <Section title={words.reviewerGets} tone="mist">
        <p className="max-w-3xl rounded-2xl border-l-4 border-indigo bg-card p-6 text-lg font-semibold">{module.output}</p>
      </Section>
      <Section title={words.inLoop} tone="navy">
        <Flow tone="dark" highlight={FLOW_STEPS[module.slug] ?? []} locale={locale} />
      </Section>
      <Section title={words.others}>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {others.map((other) => (
            <li key={other.slug}>
              <Link href={localeHref(locale, `/product/${other.slug}`)} className="flex h-full flex-col gap-3 rounded-xl border border-foreground/10 p-4 hover:border-indigo">
                <ModuleMark name={other.icon} />
                <span className="text-sm font-semibold">{other.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
