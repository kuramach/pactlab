import { COMPARISONS, FAQS, GUIDES } from './answers';
import { FLOW, INDUSTRIES, MODEL_ROUTING, MODULES, PLANS, PRICING, PRINCIPLES, SOURCES, SECURITY } from './content';
import { RELEASED_INDUSTRY_SLUGS } from './industry-stories';
import { landedLensesFor } from './lenses';
import { RINSE_HELP } from './rinse';
import { SEGMENT_PAGES } from './segments';
import { en as enUi } from '../messages/en/ui';
import { absolute } from './seo';

/**
 * The site's published knowledge as help articles (T-175): what the chat assistant answers from. The site
 * stays the source; `packages/ai/src/support/site-corpus.generated.ts` is this, written out, and
 * `support-corpus.test.ts` fails when the two drift (run it with UPDATE_SUPPORT_CORPUS=1 to rewrite).
 * Released pages only, whatever the build's preview setting.
 */
export interface SiteArticle {
  readonly id: string;
  readonly kind: 'GUIDE' | 'FAQ' | 'PRODUCT' | 'HOW_IT_WORKS' | 'INDUSTRY' | 'PRICING' | 'TRUST';
  readonly locale: 'en';
  readonly title: string;
  readonly url: string;
  readonly text: string;
}

const lines = (...parts: (string | readonly string[] | undefined)[]) => parts.flat().filter((part): part is string => Boolean(part)).join('\n');
const features = (items: readonly { title: string; body: string }[]) => items.map((item) => `${item.title}: ${item.body}`);
/** Help ids are `<kind>:<lowercase slug>`. */
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function siteSupportArticles(): SiteArticle[] {
  const articles: SiteArticle[] = [];
  const rinse = enUi.rinse;
  const add = (article: Omit<SiteArticle, 'locale'>) => articles.push({ ...article, locale: 'en' });

  add({
    id: 'how-it-works:loop',
    kind: 'HOW_IT_WORKS',
    title: 'How Pactlab works: evidence in, defensible terms out',
    url: absolute('/product'),
    text: lines(
      'Pactlab connects the deal’s sources, drafts the findings, and leaves every decision to a named person — keeping the chain of evidence intact from first record to final term.',
      `${SOURCES.title}. ${SOURCES.body}`,
      features(SOURCES.items),
      'The loop, the same for every deal and every industry:',
      FLOW.map((step) => `${step.step} — ${step.title}: ${step.body}`),
      `${PRINCIPLES.title} ${PRINCIPLES.body}`,
      features(PRINCIPLES.items),
    ),
  });
  add({ id: 'how-it-works:model-routing', kind: 'HOW_IT_WORKS', title: MODEL_ROUTING.title, url: absolute('/product'), text: lines(MODEL_ROUTING.body, MODEL_ROUTING.providers, features(MODEL_ROUTING.items), MODEL_ROUTING.howItWorks.body) });

  for (const module of MODULES) {
    add({ id: `product:${module.slug}`, kind: 'PRODUCT', title: module.name, url: absolute(`/product/${module.slug}`), text: lines(module.summary, module.question, module.intro, features(module.features), `What you get: ${module.output}`) });
  }
  for (const guide of GUIDES) {
    add({
      id: `guide:${guide.slug}`,
      kind: 'GUIDE',
      title: guide.title,
      url: absolute(`/guides/${guide.slug}`),
      text: lines(guide.intro, guide.sections.map((section) => lines(section.heading, section.body, section.points))),
    });
  }
  for (const page of FAQS) {
    page.items.forEach((item, index) => add({ id: `faq:${page.slug}-${index + 1}`, kind: 'FAQ', title: item.q, url: absolute(`/faq/${page.slug}`), text: item.a }));
  }
  for (const comparison of COMPARISONS) {
    add({ id: `guide:compare-${comparison.slug}`, kind: 'GUIDE', title: comparison.title, url: absolute(`/compare/${comparison.slug}`), text: lines(comparison.intro, comparison.rows.map((row) => `${row.topic}: ${row.pactlab}`), comparison.conclusion) });
  }
  for (const industry of INDUSTRIES.filter((entry) => RELEASED_INDUSTRY_SLUGS.includes(entry.slug))) {
    add({
      id: `industry:${industry.slug}`,
      kind: 'INDUSTRY',
      title: `${industry.name} in Pactlab`,
      url: absolute(`/industries/${industry.slug}`),
      text: lines(industry.summary, industry.dealShape, industry.questions, features(industry.adds), industry.pack ? [`Evidence: ${industry.pack.evidence.join('; ')}`, `Findings: ${industry.pack.findings.join('; ')}`, `Valuation: ${industry.pack.valuation.join('; ')}`] : undefined),
    });
  }
  const lens = enUi.product;
  add({
    id: 'product:lenses',
    kind: 'PRODUCT',
    title: 'What a lens is, and how you choose which checks run on a deal',
    url: absolute('/product'),
    text: lines(`${lens.lensesTitle}. ${lens.lensesBody}`, lens.lenses.map((item) => item.title)),
  });
  for (const industry of INDUSTRIES.filter((entry) => RELEASED_INDUSTRY_SLUGS.includes(entry.slug))) {
    const landed = landedLensesFor(industry.slug);
    if (landed.length) add({ id: `product:lenses-${industry.slug}`, kind: 'PRODUCT', title: `Lenses for ${industry.name} deals`, url: absolute(`/industries/${industry.slug}`), text: lines(landed.map((item) => `${item.title}: ${item.introduction}`)) });
  }
  add({
    id: 'product:rinse',
    kind: 'PRODUCT',
    title: RINSE_HELP.title,
    url: absolute('/rinse'),
    text: lines(rinse.metaDescription, rinse.body, RINSE_HELP.what, `${rinse.howTitle}: ${rinse.howBody}`, rinse.steps.map((step) => step.title), rinse.featuresTitle, rinse.features.map((feature) => feature.title)),
  });
  add({ id: 'product:rinse-who-and-cost', kind: 'PRODUCT', title: 'Who Pactlab Rinse is for, and what it costs', url: absolute('/rinse'), text: lines(RINSE_HELP.who, rinse.downloadBody, rinse.faqs.filter((item) => item.q === 'Does it cost anything?').map((item) => `${item.q} ${item.a}`)) });
  add({ id: 'product:rinse-download', kind: 'PRODUCT', title: 'Where to download Pactlab Rinse', url: absolute('/rinse'), text: lines(RINSE_HELP.download, rinse.downloadBody, rinse.verify, features(rinse.requirements)) });
  add({ id: 'product:rinse-what-it-does', kind: 'PRODUCT', title: 'What Pactlab Rinse does to a document set', url: absolute('/rinse'), text: lines(RINSE_HELP.does, rinse.faqs.map((item) => `${item.q} ${item.a}`)) });
  add({ id: 'product:rinse-hand-entries', kind: 'PRODUCT', title: 'What happens to data typed in by hand in Pactlab Rinse', url: absolute('/rinse'), text: RINSE_HELP.handEntries });
  add({ id: 'product:rinse-privacy', kind: 'PRODUCT', title: rinse.privacyTitle, url: absolute('/rinse'), text: lines(rinse.privacyBody, RINSE_HELP.noUpload) });
  add({ id: 'product:rinse-into-a-pact', kind: 'PRODUCT', title: 'How a rinsed set gets into a deal', url: absolute('/rinse'), text: RINSE_HELP.intoAPact });
  for (const page of SEGMENT_PAGES) {
    add({ id: `guide:for-${page.slug}`, kind: 'GUIDE', title: page.title, url: absolute(`/for/${page.slug}`), text: lines(page.description, page.body, page.painTitle, features(page.pains), page.truthTitle, features(page.truths)) });
  }
  add({ id: 'pricing:overview', kind: 'PRICING', title: PRICING.title, url: absolute('/pricing'), text: lines(PRICING.body, PRICING.questions.map((item) => `${item.q} ${item.a}`)) });
  for (const plan of PLANS) {
    add({
      id: `pricing:${slug(plan.id)}`,
      kind: 'PRICING',
      title: plan.id === 'pact' ? `The ${plan.name} plan: the price of one deal (a pact in the app)` : `The ${plan.name} plan`,
      url: absolute('/pricing'),
      text: lines(`${plan.name}: ${plan.audience}.`, plan.price ? `${plan.price} ${plan.cadence}.` : `Price: ${plan.cadence}.`, plan.alternatives.length ? `Also: ${plan.alternatives.join('; ')}.` : undefined, plan.includes),
    });
  }
  add({ id: 'trust:overview', kind: 'TRUST', title: SECURITY.title, url: absolute('/security'), text: lines(SECURITY.intro, ...SECURITY.facts.map((fact) => `${fact.label}: ${fact.value}`)) });
  return articles;
}

/** The generated module's source, exactly as committed. */
export function renderSupportCorpusModule(articles: readonly SiteArticle[] = siteSupportArticles()): string {
  return [
    '// Generated from the marketing site by apps/site/lib/support-corpus.ts. Do not edit:',
    '// change the site content, then run `UPDATE_SUPPORT_CORPUS=1 pnpm --filter @pactlab/site test`.',
    "import type { HelpArticle } from './corpus';",
    '',
    `export const SITE_CORPUS: readonly HelpArticle[] = ${JSON.stringify(articles, null, 2)};`,
    '',
  ].join('\n');
}
