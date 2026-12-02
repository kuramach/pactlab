import Link from 'next/link';
import { ConnectorList } from '../components/connector-list';
import { CtaBand } from '../components/cta';
import { TrustLadderDiagram } from '../components/diagrams';
import { IconTile } from '../components/icon';
import { PageHero, Section } from '../components/page-hero';
import { IconRow, ScreenFigure } from '../components/visuals';
import { hasScreen } from '../lib/screens';
import { connectorGroups } from '../lib/connectors';
import { site } from '../lib/i18n/catalog';
import { localeHref, type Locale } from '../lib/i18n/locales';
import type { IconName } from '../lib/icons';
import { absolute, jsonLdScript, pageMetadata } from '../lib/seo';

const SELLER_ICONS = ['Plug', 'KeyRound', 'EyeOff', 'Repeat'] as const satisfies readonly IconName[];
const BUYER_ICONS = ['Database', 'BadgeCheck', 'ArrowLeftRight'] as const satisfies readonly IconName[];
const STEP_ICONS = ['Plug', 'Link2', 'FileCheck', 'ScanSearch', 'Lock'] as const satisfies readonly IconName[];

export function connectorsMetadata(locale: Locale) {
  const words = site(locale).ui.connectors;
  return pageMetadata({ title: words.metaTitle, description: words.metaDescription, path: '/connectors', locale });
}

/** Every connector as a schema.org ItemList, in the page's order. */
export function connectorsItemList(locale: Locale) {
  const groups = connectorGroups(locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: site(locale).ui.connectors.listTitle,
    url: absolute(localeHref(locale, '/connectors')),
    itemListElement: groups
      .flatMap((group) => group.rows.map((row) => ({ name: row.name, description: `${group.title}: ${row.proves}` })))
      .map((item, index) => ({ '@type': 'ListItem', position: index + 1, ...item })),
  };
}

/**
 * The connectors page (T-201, T-214i): what connectors are, why they matter to the seller and the buyer, the five-step
 * flow, then every connector Pactlab supports, by category, from the shared catalog (`@pactlab/ui/connectors`).
 */
export function ConnectorsPage({ locale }: { locale: Locale }) {
  const { content, ui } = site(locale);
  const words = ui.connectors;
  const withIcons = (items: readonly { title: string }[], icons: readonly IconName[]) => items.map((item, index) => ({ label: item.title, icon: icons[index] ?? 'FileCheck' }));
  return (
    <>
      <PageHero eyebrow={words.eyebrow} title={words.title} body={words.body} icon="Plug" locale={locale} visual={hasScreen('rent-roll') ? <ScreenFigure id="rent-roll" locale={locale} tone="dark" priority /> : undefined} />
      <Section title={words.whatTitle} body={words.whatBody}>
        <TrustLadderDiagram locale={locale} />
      </Section>
      <Section title={words.sellerTitle} tone="mist">
        <IconRow items={withIcons(words.seller, SELLER_ICONS)} />
      </Section>
      <Section title={words.buyerTitle}>
        <IconRow items={withIcons(words.buyer, BUYER_ICONS)} />
      </Section>
      <Section title={words.flowTitle} body={words.flowBody} tone="mist">
        <ol className="grid gap-4 md:grid-cols-5">
          {words.steps.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-3 rounded-2xl border border-navy/10 bg-white p-6">
              <div className="flex items-center gap-3">
                <IconTile name={STEP_ICONS[index] ?? 'FileCheck'} />
                <span className="text-xs font-bold uppercase tracking-widest text-indigo-ink">{String(index + 1).padStart(2, '0')}</span>
              </div>
              <h3 className="text-lg font-bold text-navy">{step.title}</h3>
              <p className="text-sm leading-relaxed text-slate-text">{step.body}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section id="all-connectors" title={words.listTitle} body={words.listBody}>
        <ConnectorList groups={connectorGroups(locale)} labels={{ filterLabel: words.filterLabel, all: words.all, methods: words.methods, statuses: words.statuses }} />
        <p className="mt-8 max-w-3xl text-slate-text">
          {words.exportsNote}{' '}
          <Link href={localeHref(locale, '/rinse')} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
            {ui.industry.rinseLink}
          </Link>
        </p>
      </Section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(connectorsItemList(locale)) }} />
      <CtaBand title={content.pilot.title} body={content.pilot.body} locale={locale} />
    </>
  );
}
