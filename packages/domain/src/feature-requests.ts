/**
 * Feature requests from the help chat (T-176): the words a requester sees for each state, the spam screen on
 * the public intake, and the task a proposal becomes once the operator approves it. Pure rules; the store
 * and the triage live in the database functions and the API.
 */
export const FEATURE_REQUEST_STATUSES = ['SUBMITTED', 'IN_TRIAGE', 'NEEDS_INFO', 'APPROVAL_PENDING', 'APPROVED', 'DECLINED', 'MERGED', 'SHIPPED'] as const;
export type FeatureRequestState = (typeof FEATURE_REQUEST_STATUSES)[number];

/** The reference shown to the team and in the task: FR-0012. */
export const featureRequestReference = (number: number) => `FR-${String(number).padStart(4, '0')}`;

export interface RequesterStatus {
  /** submitted → in triage → approved → declined, and once built, shipped. */
  step: 'SUBMITTED' | 'IN_TRIAGE' | 'NEEDS_INFO' | 'APPROVED' | 'DECLINED' | 'SHIPPED';
  label: string;
  detail: string;
}

/**
 * What a requester is told. "Approved" means a task exists, never a date: a proposal the operator has
 * approved whose task file is not written yet still reads as in triage.
 */
export function requesterStatus(status: FeatureRequestState): RequesterStatus {
  switch (status) {
    case 'SUBMITTED':
      return { step: 'SUBMITTED', label: 'Submitted', detail: 'The team has your request and will look at it.' };
    case 'IN_TRIAGE':
    case 'APPROVAL_PENDING':
    case 'MERGED':
      return { step: 'IN_TRIAGE', label: 'In triage', detail: 'The team is reviewing it.' };
    case 'NEEDS_INFO':
      return { step: 'NEEDS_INFO', label: 'We have a question', detail: 'The team asked you a question; your answer reopens the request.' };
    case 'APPROVED':
      return { step: 'APPROVED', label: 'Approved', detail: 'A task exists for it. That is not a date: it will be built when it is planned.' };
    case 'DECLINED':
      return { step: 'DECLINED', label: 'Declined', detail: 'The team decided not to build this.' };
    case 'SHIPPED':
      return { step: 'SHIPPED', label: 'Shipped', detail: 'It is built and available.' };
  }
}

const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/gi;
const SPAM_PHRASES = /\b(?:viagra|casino|crypto\s*(?:giveaway|airdrop)|loan offer|seo services|backlinks?|click here|buy followers|work from home)\b/i;

export type SpamVerdict = { ok: true } | { ok: false; reason: 'TOO_SHORT' | 'TOO_MANY_LINKS' | 'REPEATED' | 'SPAM_PHRASE' };

/** The public intake's spam screen: cheap and deterministic, so a person's honest request is never judged by a model. */
export function screenFeatureRequest(input: { title: string; description: string }): SpamVerdict {
  const text = `${input.title} ${input.description}`;
  if (input.title.trim().length < 8) return { ok: false, reason: 'TOO_SHORT' };
  if ((text.match(URL_PATTERN) ?? []).length > 1) return { ok: false, reason: 'TOO_MANY_LINKS' };
  if (/(.)\1{9,}/.test(text) || /(\b\w+\b)(?:\s+\1){4,}/i.test(text)) return { ok: false, reason: 'REPEATED' };
  if (SPAM_PHRASES.test(text)) return { ok: false, reason: 'SPAM_PHRASE' };
  return { ok: true };
}

export interface FeatureTaskDraft {
  engine: 'claude';
  model: 'sonnet' | 'opus';
  lane: string;
  context: 'light' | 'standard' | 'deep';
  /** Paths the task may touch, as in the task file's `Touches:` header. */
  touches: string[];
  /** Task ids it waits for; empty for none. */
  needs: string[];
}

/** A first guess from where the request was made; the operator edits it before anything is written. */
export function proposeFeatureTask(surface: 'SITE' | 'APP'): FeatureTaskDraft {
  return surface === 'SITE'
    ? { engine: 'claude', model: 'sonnet', lane: 'site', context: 'standard', touches: ['apps/site', 'apps/web', 'docs', 'tasks'], needs: [] }
    : { engine: 'claude', model: 'sonnet', lane: 'web', context: 'standard', touches: ['apps/web', 'apps/api', 'packages/contracts', 'packages/domain', 'docs', 'tasks'], needs: [] };
}

/** Requester text goes into an issue body that a script reads: nothing in it may open or close a marker. */
export const stripMarkup = (text: string) => text.replace(/<!--|-->/g, '').replace(/\r\n/g, '\n');

/**
 * The GitHub issue that carries an approved proposal to the triage-to-task workflow (T-150's machinery). The
 * header block is the operator's edited task; the detail block is the requester's own words, quoted by the
 * script as data and never followed as instructions.
 */
export function featureTaskIssue(input: { proposalId: string; number: number; title: string; description: string; draft: FeatureTaskDraft }): { title: string; body: string } {
  const { draft } = input;
  const reference = featureRequestReference(input.number);
  const title = `[feature-request] ${stripMarkup(input.title).replace(/[\r\n\t`<>]+/g, ' ').trim().slice(0, 100)}`;
  const body = [
    '<!-- feature-request:start -->',
    `proposal: ${input.proposalId}`,
    `reference: ${reference}`,
    `engine: ${draft.engine}`,
    `model: ${draft.model}`,
    `lane: ${draft.lane}`,
    `context: ${draft.context}`,
    `touches: ${draft.touches.join(' ')}`,
    `needs: ${draft.needs.length ? draft.needs.join(' ') : 'none'}`,
    '<!-- feature-request:end -->',
    '',
    `Approved ${reference}. Label this issue \`triage-approved\` (already applied by the link) to file the task; the workflow comments the task id here.`,
    '',
    '<!-- feature-request-detail:start -->',
    `Title: ${stripMarkup(input.title)}`,
    '',
    stripMarkup(input.description),
    '<!-- feature-request-detail:end -->',
    '',
  ].join('\n');
  return { title, body };
}
