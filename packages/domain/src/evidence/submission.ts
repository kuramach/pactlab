import { applyMapping, mappedEvidence, recordIdOf, type FieldSource, type ImportMapping } from '../imports/mapping';
import { IMPORT_TARGET_DEFINITIONS, peopleColumnProblems, type TargetDefinition } from '../imports/targets';
import type { NormalizedEvidence } from './types';

/**
 * Candidate evidence an external agent submits through Pactlab's MCP server (T-084, `submit_evidence`).
 * The agent sends one record of a known evidence type, as that type's canonical fields; the import
 * pipeline's own transforms read every value (ADR 0042), so a submission is normalized exactly like a
 * row of the standard template. It is never documentary or system evidence: it carries trust level 2
 * (T-200's ladder: submitted, not pulled) and the person and client it came through.
 */

/** The connection provider for submissions: one connection per deal, client and person. */
export const EXTERNAL_AGENT_PROVIDER = 'external-agent';
/** `source_system` of submitted evidence, shown on the Evidence page. */
export const EXTERNAL_AGENT_SOURCE_SYSTEM = 'mcp-agent';
/** T-200's trust ladder: 2 is a submitted record (an upload or an agent), never a system pull. */
export const SUBMITTED_EVIDENCE_TRUST_LEVEL = 2;

/** Canonical keys the agent's optional citation is kept under, next to the type's own fields. */
export const SUBMISSION_CITATION_FIELDS = { url: 'citation_url', document: 'citation_document', quote: 'citation_quote' } as const;

export type SubmissionRefusal =
  | 'UNKNOWN_EVIDENCE_TYPE'
  | 'PEOPLE_DATA'
  | 'SOURCE_CODE'
  | 'INVALID_PAYLOAD';

export type SubmissionDefinition =
  | { readonly kind: 'ok'; readonly definition: TargetDefinition }
  | { readonly kind: 'refused'; readonly code: SubmissionRefusal; readonly message: string };

const byEvidenceType = new Map(Object.values(IMPORT_TARGET_DEFINITIONS).map((definition) => [definition.evidenceType, definition]));

/**
 * The schema a submitted type is validated against: its import target's fields. Types that describe
 * people at all (aggregates or pseudonymous references included) and line-by-line statements, whose
 * line kinds a person confirms, are not open to agents (rule 7, ADR 0042).
 */
export function submissionDefinition(evidenceType: string): SubmissionDefinition {
  const definition = byEvidenceType.get(evidenceType);
  if (!definition || definition.lineItems)
    return { kind: 'refused', code: 'UNKNOWN_EVIDENCE_TYPE', message: `"${evidenceType.slice(0, 100)}" is not an evidence type Pactlab accepts from an agent.` };
  if (definition.people !== 'NONE')
    return { kind: 'refused', code: 'PEOPLE_DATA', message: `"${evidenceType}" describes people; it is accepted only as an import a person reviews, never from an agent.` };
  return { kind: 'ok', definition };
}

/** Evidence types an agent may submit, before the valuation direction check. */
export function submittableEvidenceTypes(): string[] {
  return [...byEvidenceType.keys()].filter((type) => submissionDefinition(type).kind === 'ok').sort();
}

const CODE_MARKERS = [
  /^\s*(import|export)\s.+\bfrom\s+['"]/m,
  /^\s*#include\s*[<"]/m,
  /^\s*(def|fn|func)\s+\w+\s*\(/m,
  /^\s*(public|private|protected)?\s*(static\s+)?(class|interface|struct)\s+\w+[^\n]*\{/m,
  /\bfunction\s*\w*\s*\([^)]*\)\s*\{/,
  /\([^)]*\)\s*=>\s*[{(]/,
  /^\s*(const|let|var)\s+\w+\s*=.*;\s*$/m,
  /<\?php|<script\b|#!\/\S+/,
  /\b(SELECT|INSERT|UPDATE|DELETE)\b[^\n]+\b(FROM|INTO|SET)\b[^\n]+;/i,
];

/** Text that reads like source code (rule 5): refused, never stored. */
export function looksLikeSourceCode(text: string): boolean {
  if (CODE_MARKERS.some((marker) => marker.test(text))) return true;
  const lines = text.split('\n');
  // Several lines ending in code punctuation is a snippet, whatever the language.
  return lines.length >= 3 && lines.filter((line) => /[;{}]\s*$/.test(line)).length >= 3;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/;

export interface SubmissionInput {
  readonly payload: Readonly<Record<string, string | null>>;
  readonly citation?: { readonly url?: string | undefined; readonly document?: string | undefined; readonly quote?: string | undefined } | undefined;
}

export type NormalizedSubmission =
  | { readonly kind: 'ok'; readonly record: NormalizedEvidence }
  | { readonly kind: 'refused'; readonly code: SubmissionRefusal; readonly message: string };

/**
 * One submitted record through the standard pipeline: the payload is read as one row of the type's
 * standard template (ISO dates, dot decimals, major units, the pact's currency unless the type
 * carries one), with the same refusals as an import, plus source code and contact data in values.
 */
export function normalizeSubmission(
  definition: TargetDefinition,
  input: SubmissionInput,
  context: { readonly pactCurrency: string; readonly site: string },
): NormalizedSubmission {
  const refuse = (code: SubmissionRefusal, message: string): NormalizedSubmission => ({ kind: 'refused', code, message });
  const known = new Set(definition.fields.map((field) => field.name));
  const unknown = Object.keys(input.payload).filter((name) => !known.has(name));
  if (unknown.length > 0)
    return refuse('INVALID_PAYLOAD', `Not a field of ${definition.evidenceType}: ${unknown.slice(0, 5).map((name) => `"${name.slice(0, 60)}"`).join(', ')}. Its fields: ${[...known].join(', ')}.`);
  const people = peopleColumnProblems({ ...definition, refusesPeopleColumns: true }, Object.keys(input.payload));
  if (people.length > 0) return refuse('PEOPLE_DATA', people[0] ?? 'People data is not accepted.');

  const texts = [...Object.values(input.payload), input.citation?.quote, input.citation?.document].filter((value): value is string => typeof value === 'string');
  if (texts.some(looksLikeSourceCode)) return refuse('SOURCE_CODE', 'That reads like source code. Pactlab never stores source code: send the finding-level facts only.');
  if (texts.some((value) => EMAIL.test(value) || PHONE.test(value)))
    return refuse('PEOPLE_DATA', 'That carries contact details (an email address or phone number). Pactlab takes no people data from agents.');
  if (Object.values(input.payload).some((value) => typeof value === 'string' && /[\r\n]/.test(value)))
    return refuse('INVALID_PAYLOAD', 'Each field is a single line.');

  const fields: Record<string, FieldSource> = {};
  for (const field of definition.fields) fields[field.name] = input.payload[field.name] == null ? { kind: 'none' } : { kind: 'column', column: field.name };
  const header = definition.fields.map((field) => field.name);
  const cells = header.map((name) => input.payload[name] ?? '');
  const mapping: ImportMapping = {
    target: definition.target,
    fields,
    dateFormat: 'YYYY-MM-DD',
    numberFormat: 'DOT_DECIMAL',
    amountUnit: 'MAJOR',
    negateAmounts: false,
    currency: context.pactCurrency,
  };
  const mapped = applyMapping({ header, rows: [{ cells, text: JSON.stringify(input.payload) }] }, mapping, definition.evidenceType, definition);
  const row = mapped.rows[0];
  if (!row || mapped.issues.length > 0)
    return refuse('INVALID_PAYLOAD', mapped.issues.map((issue) => issue.detail).slice(0, 5).join('; ') || `Not a valid ${definition.evidenceType} record.`);
  const recordId = recordIdOf(definition, row.canonical);
  if (!recordId) return refuse('INVALID_PAYLOAD', 'The record has no id.');

  const cited = input.citation ?? {};
  const canonical: Record<string, string | null> = {
    ...row.canonical,
    ...(cited.url ? { [SUBMISSION_CITATION_FIELDS.url]: cited.url } : {}),
    ...(cited.document ? { [SUBMISSION_CITATION_FIELDS.document]: cited.document } : {}),
    ...(cited.quote ? { [SUBMISSION_CITATION_FIELDS.quote]: cited.quote } : {}),
  };
  const [evidence] = mappedEvidence({ rows: [{ row: 1, canonical }], issues: [] }, { target: definition.target, sourceSystem: EXTERNAL_AGENT_SOURCE_SYSTEM, dataset: definition.evidenceType }, definition).records;
  if (!evidence) return refuse('INVALID_PAYLOAD', `Not a valid ${definition.evidenceType} record.`);
  return {
    kind: 'ok',
    record: {
      ...evidence,
      sourceRecordId: recordId,
      // The record as the agent's client sent it: which client, which type, which record.
      locator: { kind: 'provider_record', system: EXTERNAL_AGENT_SOURCE_SYSTEM, site: context.site.slice(0, 200), resource: definition.evidenceType, id: recordId },
    },
  };
}

/** How submitted evidence is labelled wherever it is shown. */
export function submittedEvidenceLabel(person: string, client: string): string {
  return `Submitted through MCP by ${person.trim() || 'a person'} via ${client.trim() || 'a connected app'}`.slice(0, 200);
}
