import { PUBLIC_AI_JOBS, PUBLIC_MODEL_FAMILIES, publicAiRoutingSchema, type PublicAiJob, type PublicAiRouting } from '@pactlab/contracts';
import { JOB_MODEL_MAP, JOB_TYPES, type JobDefinition, type JobType } from './jobs';
import { DEFAULT_MODEL_ROUTES, type ModelAlias, type ModelRoute } from './models';

/**
 * The routing registry in public words (T-214k), for the marketing site's "How Pactlab routes AI" page: which kinds of
 * work exist, whether each has a fallback, where the Claude lane runs and which model families the registry ships.
 * Read when the site is built, so the page can only say what the registry holds. No model ID, key or price leaves.
 */

/** The kind of work each registry job is, in the page's words. A new job type fails the build until it is placed. */
export const PUBLIC_JOB_OF = {
  deep_review: 'deep_review',
  contract_scrub: 'contract_checks',
  // Reading a spreadsheet's layout is how its figures are found; code reads every value (ADR 0042).
  extraction: 'extraction',
  import_mapping: 'extraction',
  classification: 'sorting',
  document_qa: 'cited_answers',
  vision: 'images',
  support_chat: 'quick_tasks',
} as const satisfies Record<JobType, PublicAiJob>;

/**
 * Where the monthly review starts for each kind of work (docs/model-scorecard.md, "Sources"): the boards are named and
 * linked, never quoted. The monthly refresh (docs/agent/scorecard-refresh.md) keeps this list in step with the doc.
 */
export const PUBLIC_BOARDS: readonly { readonly name: string; readonly url: string; readonly jobs: readonly PublicAiJob[] }[] = [
  { name: 'legalbenchmarks.ai', url: 'https://legalbenchmarks.ai/leaderboard/models', jobs: ['deep_review', 'extraction', 'quick_tasks'] },
  { name: 'Harvey LAB-AA (Artificial Analysis)', url: 'https://artificialanalysis.ai/evaluations/harvey-lab-aa', jobs: ['deep_review'] },
  { name: 'Vals AI legal benchmarks', url: 'https://www.vals.ai', jobs: ['sorting', 'cited_answers'] },
  { name: 'Artificial Analysis leaderboards', url: 'https://artificialanalysis.ai/leaderboards/models', jobs: ['cited_answers'] },
  { name: 'BenchLM multimodal & grounded', url: 'https://benchlm.ai/multimodal-grounded', jobs: ['images'] },
];

const FAMILY_OF = { claude: 'Claude', openai: 'GPT', google: 'Gemini' } as const;
const OTHER_PROVIDER = { openai: 'OpenAI', google: 'Google' } as const;

const familyOf = (lane: JobDefinition['lanes'][number]) => (lane.kind === 'claude' ? FAMILY_OF.claude : lane.provider === 'openai' ? FAMILY_OF.openai : lane.provider === 'google' ? FAMILY_OF.google : FAMILY_OF.claude);

export interface PublicRoutingInput {
  /** The scorecard's date, as `scorecardDate` reads it from docs/model-scorecard.md. */
  readonly scorecardDate: string;
  readonly jobs?: Readonly<Record<JobType, JobDefinition>>;
  /** The Claude routes the registry ships (Bedrock US inference profiles unless a route says otherwise). */
  readonly claudeRoutes?: Readonly<Record<ModelAlias, ModelRoute>>;
}

export function publicAiRouting({ scorecardDate, jobs = JOB_MODEL_MAP, claudeRoutes = DEFAULT_MODEL_ROUTES }: PublicRoutingInput): PublicAiRouting {
  const byPublic = new Map<PublicAiJob, JobDefinition[]>();
  for (const job of JOB_TYPES) byPublic.set(PUBLIC_JOB_OF[job], [...(byPublic.get(PUBLIC_JOB_OF[job]) ?? []), jobs[job]]);
  const lanes = JOB_TYPES.flatMap((job) => jobs[job].lanes);
  const routes = Object.values(claudeRoutes);
  const onBedrock = routes.every((route) => (route.provider ?? 'bedrock') === 'bedrock');
  const others = new Set(lanes.flatMap((lane) => (lane.kind === 'model' && (lane.provider === 'openai' || lane.provider === 'google') ? [OTHER_PROVIDER[lane.provider]] : [])));
  const families = new Set(lanes.map(familyOf));
  return publicAiRoutingSchema.parse({
    scorecardDate,
    // A job has a fallback when every registry job behind it lists a second lane.
    jobs: PUBLIC_AI_JOBS.filter((id) => byPublic.has(id)).map((id) => ({ id, fallback: (byPublic.get(id) ?? []).every((definition) => definition.lanes.length > 1) })),
    claudeRunsOn: onBedrock ? 'AWS_BEDROCK' : 'ANTHROPIC_API',
    usDataResidency: onBedrock && routes.every((route) => route.modelId.startsWith('us.')),
    otherProviders: (['OpenAI', 'Google'] as const).filter((provider) => others.has(provider)),
    families: PUBLIC_MODEL_FAMILIES.filter((family) => families.has(family)),
    boards: PUBLIC_BOARDS.filter((board) => board.jobs.some((job) => byPublic.has(job))),
  });
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The scorecard's date line (`**Date:** December 2, 2026 · …`) as `2026-12-02`; throws when the doc has none. */
export function scorecardDate(markdown: string): string {
  const match = /\*\*Date:\*\*\s+([A-Z][a-z]+) (\d{1,2}), (\d{4})/.exec(markdown);
  const month = match ? MONTHS.indexOf(match[1] as string) + 1 : 0;
  if (!match || month === 0) throw new Error('docs/model-scorecard.md has no "**Date:** Month D, YYYY" line');
  return `${match[3]}-${String(month).padStart(2, '0')}-${String(match[2]).padStart(2, '0')}`;
}
