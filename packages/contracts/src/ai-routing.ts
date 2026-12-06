import { z } from 'zod';

/**
 * How Pactlab routes AI, for the public "How Pactlab routes AI" page (T-214k): read from the routing registry
 * (`@pactlab/ai`, `publicAiRouting`) and the model scorecard's date when the site is built. Plain words only: never
 * a model ID, a key, a price, a score or a provider account. The strict schema refuses anything more.
 */
export const PUBLIC_AI_JOBS = ['deep_review', 'contract_checks', 'extraction', 'sorting', 'cited_answers', 'images', 'quick_tasks'] as const;
export const publicAiJobSchema = z.enum(PUBLIC_AI_JOBS);
export type PublicAiJob = z.infer<typeof publicAiJobSchema>;

/** Model families as the providers name them, never a version or an ID. */
export const PUBLIC_MODEL_FAMILIES = ['Claude', 'GPT', 'Gemini'] as const;

export const publicAiRoutingSchema = z.strictObject({
  /** The model scorecard's date (docs/model-scorecard.md): the latest monthly review. */
  scorecardDate: z.iso.date(),
  /** Every kind of AI work, in the registry's order, and whether a second model stands behind it. */
  jobs: z.array(z.strictObject({ id: publicAiJobSchema, fallback: z.boolean() })).min(1).max(PUBLIC_AI_JOBS.length),
  /** Where the Claude lane every job keeps runs. */
  claudeRunsOn: z.enum(['AWS_BEDROCK', 'ANTHROPIC_API']),
  /** True when every Claude route is a US inference profile. */
  usDataResidency: z.boolean(),
  /** Providers outside the Claude lane that some job may use once their data terms are recorded. */
  otherProviders: z.array(z.enum(['OpenAI', 'Google'])).max(2),
  families: z.array(z.enum(PUBLIC_MODEL_FAMILIES)).min(1).max(PUBLIC_MODEL_FAMILIES.length),
  /** The public boards the monthly review starts from: named and linked, never a score. */
  boards: z.array(z.strictObject({ name: z.string().min(2).max(80), url: z.url({ protocol: /^https$/ }), jobs: z.array(publicAiJobSchema).min(1) })).max(12),
});
export type PublicAiRouting = z.infer<typeof publicAiRoutingSchema>;
