import { publicAiRoutingSchema, type PublicAiJob, type PublicAiRouting } from '@pactlab/contracts';
import { formatDate } from '@pactlab/domain';
import stored from './ai-routing.json';
import { site } from './i18n/catalog';
import { fill } from './i18n/localize';
import { HTML_LANG, type Locale } from './i18n/locales';
import type { IconName } from './icons';

/**
 * How Pactlab routes AI (T-214k), as the site's build read it from the routing registry and the model scorecard
 * (scripts/ai-routing.ts). A test fails when this file and the registry disagree, so it is never out of date.
 */
export const AI_ROUTING: PublicAiRouting = publicAiRoutingSchema.parse(stored);

export const ROUTING_INPUTS = ['documents', 'scans', 'spreadsheets', 'questions'] as const;
export const ROUTING_OUTPUTS = ['filed', 'findings', 'answers'] as const;
export type RoutingInput = (typeof ROUTING_INPUTS)[number];
export type RoutingOutput = (typeof ROUTING_OUTPUTS)[number];

/** What each kind of work reads and hands on, for the diagram (the app's routing view draws the same flow per registry job). */
export const JOB_FLOWS = {
  sorting: { from: ['documents'], to: 'filed' },
  images: { from: ['scans'], to: 'filed' },
  extraction: { from: ['documents', 'spreadsheets'], to: 'findings' },
  contract_checks: { from: ['documents'], to: 'findings' },
  deep_review: { from: ['documents'], to: 'findings' },
  cited_answers: { from: ['questions'], to: 'answers' },
  quick_tasks: { from: ['questions'], to: 'answers' },
} as const satisfies Record<PublicAiJob, { from: readonly RoutingInput[]; to: RoutingOutput }>;

/** The diagram's order, top to bottom (fewest crossing lines); only jobs the registry has are drawn. */
export const DIAGRAM_ORDER = Object.keys(JOB_FLOWS) as PublicAiJob[];
export const routedJobs = (routing: PublicAiRouting = AI_ROUTING): PublicAiJob[] => DIAGRAM_ORDER.filter((id) => routing.jobs.some((job) => job.id === id));

export const AI_ROUTING_PATH = '/product/ai';

const list = (locale: Locale, items: readonly string[]) => new Intl.ListFormat(HTML_LANG[locale], { type: 'conjunction' }).format(items);

/**
 * Every sentence the page derives from the routing registry (T-214k), in one language: the date of the latest review,
 * the model families, where the models run, and the questions with those facts filled in. Nothing here is typed by hand.
 */
export function aiRoutingWords(locale: Locale, routing: PublicAiRouting = AI_ROUTING) {
  const words = site(locale).ui.aiPage;
  const families = list(locale, routing.families);
  const data: { icon: IconName; label: string }[] = [
    { icon: 'Database', label: routing.claudeRunsOn === 'AWS_BEDROCK' ? words.data.bedrock : words.data.anthropic },
    ...(routing.otherProviders.length ? [{ icon: 'FileLock' as const, label: fill(words.data.others, { providers: list(locale, routing.otherProviders) }) }] : []),
    { icon: 'EyeOff', label: words.data.training },
    ...(routing.usDataResidency ? [{ icon: 'Landmark' as const, label: words.data.us }] : []),
    { icon: 'UserMinus', label: words.data.people },
  ];
  return {
    reviewed: fill(words.monthly, { date: formatDate(routing.scorecardDate, { locale: HTML_LANG[locale], style: 'long' }) }),
    families: fill(words.families, { families }),
    data,
    questions: words.questions.map((item) => ({ q: item.q, a: fill(item.a, { families }) })),
  };
}


/** The page in one paragraph, for llms.txt: the same derived facts, in English. */
export function aiRoutingSummary(routing: PublicAiRouting = AI_ROUTING): string {
  const words = site('en').ui.aiPage;
  const derived = aiRoutingWords('en', routing);
  const jobs = routedJobs(routing).map((id) => words.jobs[id].title.toLowerCase());
  return [
    `${words.title} Pactlab routes ${jobs.length} kinds of AI work (${list('en', jobs)}); ${routing.jobs.every((job) => job.fallback) ? 'every one has a fallback model' : 'most have a fallback model'}, and a person decides every finding.`,
    'A model earns a job through public benchmarks for that job, Pactlab’s own evaluation on synthetic deals, and pass-or-fail gates (no data retention, a data-processing agreement, US data residency, the exact model variant tested).',
    ...derived.data.map((item) => item.label),
    derived.reviewed,
    derived.families,
  ].join(' ');
}
