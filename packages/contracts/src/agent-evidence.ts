import { z } from 'zod';
import { uuidSchema } from './common';

/**
 * `submit_evidence` (T-084): one candidate record an external agent submits through Pactlab's MCP
 * server. The payload is the evidence type's canonical fields as strings (decimals as strings, never
 * numbers: rule 3); it is then read by that type's own schema. Everything is capped.
 */
export const SUBMIT_EVIDENCE_CAPS = {
  /** Fields in one record (the widest import target has fewer). */
  fields: 40,
  /** Characters in one field value. */
  value: 500,
  /** Characters in the whole payload, as JSON. */
  payload: 8_000,
  quote: 1_000,
  url: 2_000,
  document: 200,
} as const;

const fieldName = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/, 'Field names are the type’s canonical names, such as amount or period_start');

export const submitEvidenceCitationSchema = z
  .strictObject({
    url: z
      .url({ protocol: /^https$/, error: 'A citation URL is https' })
      .max(SUBMIT_EVIDENCE_CAPS.url)
      .optional(),
    document: z.string().trim().min(1).max(SUBMIT_EVIDENCE_CAPS.document).optional(),
    quote: z.string().trim().min(1).max(SUBMIT_EVIDENCE_CAPS.quote).optional(),
  })
  .refine((citation) => citation.url !== undefined || citation.document !== undefined, 'A citation names a URL or a document reference')
  .describe('Where the record comes from: an https URL or a document reference, and optionally the exact quote.');

export const submitEvidenceInputSchema = z.strictObject({
  dealId: uuidSchema,
  evidenceType: z.string().trim().min(1).max(100),
  payload: z
    .record(fieldName, z.string().max(SUBMIT_EVIDENCE_CAPS.value).nullable())
    .refine((payload) => Object.keys(payload).length >= 1, 'The payload has at least one field')
    .refine((payload) => Object.keys(payload).length <= SUBMIT_EVIDENCE_CAPS.fields, `At most ${SUBMIT_EVIDENCE_CAPS.fields} fields`)
    .refine((payload) => JSON.stringify(payload).length <= SUBMIT_EVIDENCE_CAPS.payload, `The payload is at most ${SUBMIT_EVIDENCE_CAPS.payload} characters`),
  citation: submitEvidenceCitationSchema.optional(),
});
export type SubmitEvidenceInput = z.infer<typeof submitEvidenceInputSchema>;

/** What the agent hears back: the evidence it now is, and that a person decides anything that follows. */
export interface SubmitEvidenceResult {
  readonly evidenceId: string;
  readonly evidenceType: string;
  readonly recordId: string;
  /** UNCHANGED: the same record was submitted before; nothing new was stored. */
  readonly outcome: 'CREATED' | 'UNCHANGED';
  readonly trustLevel: number;
  readonly label: string;
  readonly visibility: 'BUYER_ONLY' | 'SHARED';
}
