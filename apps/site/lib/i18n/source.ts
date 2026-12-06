import { ALL_FAQS, ALL_GUIDES, COMPARISONS } from '../answers';
import { CASE_STUDIES, type CaseStudy } from '../cases';
import * as content from '../content';
import type { Industry } from '../content';
import { INDUSTRY_STORIES } from '../industry-stories';
import { en as enUi } from '../../messages/en/ui';
import { SEGMENT_PAGES, segmentMagnet, type SegmentPage } from '../segments';

/** What a module page shows (T-214l). */
export type ModuleView = Pick<content.ProductModule, 'name' | 'summary' | 'question' | 'intro' | 'features' | 'output'>;
const moduleView = ({ name, summary, question, intro, features, output }: content.ProductModule): ModuleView => ({ name, summary, question, intro, features, output });

/** What an audience page shows (T-214l): its words, and the English guide's title. */
export type SegmentView = Pick<SegmentPage, 'eyebrow' | 'title' | 'body' | 'description' | 'painTitle' | 'pains' | 'truthTitle' | 'truths' | 'magnetPitch'> & { readonly guideTitle: string };
const segmentView = (page: SegmentPage): SegmentView => ({
  eyebrow: page.eyebrow,
  title: page.title,
  body: page.body,
  description: page.description,
  painTitle: page.painTitle,
  pains: page.pains,
  truthTitle: page.truthTitle,
  truths: page.truths,
  magnetPitch: page.magnetPitch,
  guideTitle: segmentMagnet(page).title,
});

/**
 * The English source of every page that exists in every language (ADR 0057).
 * Only what the translated pages show is here (pricing and the sample deals are
 * interface words, in messages/); the API, legal and Academy pages stay in English.
 */
export const CONTENT_SOURCE = {
  tagline: content.TAGLINE,
  descriptor: content.DESCRIPTOR,
  positioning: content.POSITIONING,
  story: content.STORY,
  flow: content.FLOW,
  principles: content.PRINCIPLES,
  sources: content.SOURCES,
  modelRouting: content.MODEL_ROUTING,
  pilot: { title: content.PILOT.title, body: content.PILOT.body },
  /** The security page (T-214f2): the hero, the facts table and its copy button. */
  security: content.SECURITY,
  industryCore: content.INDUSTRY_CORE,
  plannedNote: content.PLANNED_NOTE,
  announcement: content.ANNOUNCEMENT,
  nameStory: content.NAME_STORY,
  founder: content.FOUNDER,
  nav: content.NAV,
  resources: content.RESOURCES,
  /** The module pages, in full (T-214l): name and one-liner for menus and cards, then the page's question, features and output. */
  modules: Object.fromEntries(content.MODULES.map((module) => [module.slug, moduleView(module)])) as Readonly<Record<string, ModuleView>>,
  /** The audience pages (T-088; every language since T-214l). The guide they offer is written in English. */
  segments: Object.fromEntries(SEGMENT_PAGES.map((page) => [page.slug, segmentView(page)])) as Readonly<Record<string, SegmentView>>,
  pactCards: Object.fromEntries(content.PACT_CARDS.map((card) => [card.id, { name: card.name, line: card.line }])) as Readonly<
    Record<string, { readonly name: string; readonly line: string }>
  >,
};
export type ContentSource = typeof CONTENT_SOURCE;

/** What an industry page shows; the pack definition behind it is English (it feeds the app, not the page). */
export type IndustryView = Pick<Industry, 'name' | 'summary' | 'dealShape' | 'questions' | 'transfers' | 'adds' | 'vocabulary'>;
export const industryView = ({ name, summary, dealShape, questions, transfers, adds, vocabulary }: Industry): IndustryView => ({
  name,
  summary,
  dealShape,
  questions,
  transfers,
  adds,
  ...(vocabulary ? { vocabulary } : {}),
});

/** A case study in every language (T-214l): its story and lessons; the sources it cites are listed as published. */
export type CaseView = Omit<CaseStudy, 'slug' | 'number' | 'sources' | 'status'> & { readonly standing: CaseStudy['status'] };
/** `status` is a structural key in catalogs, so where a case stands travels as `standing`. */
export const caseView = ({ slug: _slug, number: _number, sources: _sources, status, ...view }: CaseStudy): CaseView => ({ ...view, standing: status });

const bySlug = <T extends { readonly slug: string }, V>(items: readonly T[], view: (item: T) => V) =>
  Object.fromEntries(items.map((item) => [item.slug, view(item)])) as Readonly<Record<string, V>>;

/** The English source in catalog form: what every translation is checked against. */
export const SOURCE_CATALOG = {
  ui: enUi,
  content: CONTENT_SOURCE,
  industries: bySlug(content.INDUSTRIES, industryView),
  stories: INDUSTRY_STORIES,
  faqs: bySlug(ALL_FAQS, (page) => page),
  guides: bySlug(ALL_GUIDES, (guide) => guide),
  comparisons: bySlug(COMPARISONS, (comparison) => comparison),
  cases: bySlug(CASE_STUDIES, caseView),
} as const;

