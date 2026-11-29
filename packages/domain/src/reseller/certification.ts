/**
 * Reseller certification (T-191): the tutorial modules, the exam and the gate. Deterministic and pure:
 * the bank (with its answers) is passed in by the server, never imported where a candidate's session runs;
 * a draw is a list of question ids and option orders; grading reads the bank and the draw, never the
 * candidate's copy of either. Only `CERTIFIED` activates commerce (link, code, kit, new attribution).
 */

export type CertificationState = 'IN_TRAINING' | 'CERTIFIED' | 'RECERT_REQUIRED' | 'REVOKED';

/** Only a certified reseller (an exemption also sets CERTIFIED) attributes new customers. */
export const attributesNewCustomers = (state: CertificationState): boolean => state === 'CERTIFIED';

export const TRAINING_MODULES = [1, 2, 3, 4] as const;
export type TrainingModule = (typeof TRAINING_MODULES)[number];

/** Module N+1 unlocks once module N is watched; module 1 is always open. Re-watching never locks. */
export function unlockedModules(watched: ReadonlySet<number>): TrainingModule[] {
  const open: TrainingModule[] = [];
  for (const module of TRAINING_MODULES) {
    if (module === 1 || watched.has(module - 1)) open.push(module);
    else break;
  }
  return open;
}

export const allModulesWatched = (watched: ReadonlySet<number>): boolean => TRAINING_MODULES.every((module) => watched.has(module));

// --- The bank --------------------------------------------------------------------------------------

export interface ExamSection {
  readonly id: string;
  readonly title: string;
  /** The tutorial module to restudy when a question of this section is missed. */
  readonly module: number;
}

export interface ExamQuestion {
  readonly id: string;
  readonly section: string;
  readonly prompt: string;
  readonly options: readonly string[];
  /** Index into `options` of the one correct option. Server-side only. */
  readonly answer: number;
  readonly rationale?: string;
}

export interface ExamAdministration {
  readonly draw: number;
  readonly passPercent: number;
  readonly timeLimitMinutes: number;
  readonly cooldownHours: number;
  /** At least `min` questions from each listed section. */
  readonly strata: readonly { readonly section: string; readonly min: number }[];
  /** Where the rest of the draw comes from; when these run short, the strata's leftovers fill in. */
  readonly remainder: readonly string[];
}

export interface ExamBank {
  readonly version: number;
  readonly title: string;
  readonly administration: ExamAdministration;
  readonly sections: readonly ExamSection[];
  readonly questions: readonly ExamQuestion[];
}

/** Everything wrong with a bank; empty when it can be published. */
export function examBankProblems(bank: ExamBank): string[] {
  const problems: string[] = [];
  const a = bank.administration;
  if (!Number.isInteger(bank.version) || bank.version < 1) problems.push('version must be a positive integer');
  if (!Number.isInteger(a.draw) || a.draw < 1) problems.push('draw must be a positive integer');
  if (!(a.passPercent > 0 && a.passPercent <= 100)) problems.push('passPercent must be in (0, 100]');
  if (!(a.timeLimitMinutes > 0)) problems.push('timeLimitMinutes must be positive');
  if (!(a.cooldownHours >= 0)) problems.push('cooldownHours must not be negative');
  const sections = new Set(bank.sections.map((section) => section.id));
  if (sections.size !== bank.sections.length) problems.push('section ids must be unique');
  const ids = new Set<string>();
  for (const question of bank.questions) {
    if (ids.has(question.id)) problems.push(`${question.id}: duplicate id`);
    ids.add(question.id);
    if (!sections.has(question.section)) problems.push(`${question.id}: unknown section ${question.section}`);
    if (question.options.length < 2) problems.push(`${question.id}: needs at least two options`);
    if (new Set(question.options).size !== question.options.length) problems.push(`${question.id}: options must differ`);
    if (!Number.isInteger(question.answer) || question.answer < 0 || question.answer >= question.options.length) problems.push(`${question.id}: answer must point at an option`);
  }
  const count = (section: string) => bank.questions.filter((question) => question.section === section).length;
  let minimum = 0;
  for (const stratum of a.strata) {
    if (!sections.has(stratum.section)) problems.push(`stratum ${stratum.section}: unknown section`);
    if (count(stratum.section) < stratum.min) problems.push(`stratum ${stratum.section}: needs ${stratum.min} questions, has ${count(stratum.section)}`);
    minimum += stratum.min;
  }
  for (const section of a.remainder) if (!sections.has(section)) problems.push(`remainder ${section}: unknown section`);
  if (minimum > a.draw) problems.push('the strata need more questions than the draw holds');
  const pool = new Set([...a.strata.map((s) => s.section), ...a.remainder]);
  if (bank.questions.filter((q) => pool.has(q.section)).length < a.draw) problems.push('not enough questions to draw from');
  return problems;
}

/** The pass mark in questions: 80% of 25 is 20. */
export const passMark = (bank: ExamBank): number => Math.ceil((bank.administration.draw * bank.administration.passPercent) / 100 - 1e-9);

// --- Drawing ---------------------------------------------------------------------------------------

/** One drawn question: its id and the order its options are shown in (indices into the bank's options). */
export interface DrawnQuestion {
  readonly questionId: string;
  readonly options: readonly number[];
}

/** `random(n)` returns an integer in [0, n). */
export type Random = (n: number) => number;

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = random(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/**
 * A fresh stratified draw: the strata's minimums first, then the remainder sections, then (only if those
 * run short) the strata's leftovers. Question order and each question's option order are shuffled.
 */
export function drawExam(bank: ExamBank, random: Random): DrawnQuestion[] {
  const a = bank.administration;
  const bySection = (section: string) => shuffled(bank.questions.filter((q) => q.section === section), random);
  const chosen: ExamQuestion[] = [];
  const leftovers: ExamQuestion[] = [];
  for (const stratum of a.strata) {
    const pool = bySection(stratum.section);
    chosen.push(...pool.slice(0, stratum.min));
    leftovers.push(...pool.slice(stratum.min));
  }
  const taken = new Set(chosen.map((q) => q.id));
  const remainder = shuffled(bank.questions.filter((q) => a.remainder.includes(q.section) && !taken.has(q.id)), random);
  const rest = [...remainder, ...shuffled(leftovers.filter((q) => !a.remainder.includes(q.section)), random)];
  chosen.push(...rest.slice(0, a.draw - chosen.length));
  return shuffled(chosen, random).map((question) => ({ questionId: question.id, options: shuffled(question.options.map((_, index) => index), random) }));
}

/** What the candidate sees of a draw: prompts and options in the drawn order. Never the answer. */
export interface CandidateQuestion {
  readonly questionId: string;
  readonly section: string;
  readonly sectionTitle: string;
  readonly prompt: string;
  readonly options: readonly string[];
}

export function candidateQuestions(bank: ExamBank, draw: readonly DrawnQuestion[]): CandidateQuestion[] {
  const questions = new Map(bank.questions.map((q) => [q.id, q]));
  const titles = new Map(bank.sections.map((s) => [s.id, s.title]));
  return draw.flatMap((drawn) => {
    const question = questions.get(drawn.questionId);
    if (!question) return [];
    return [{ questionId: question.id, section: question.section, sectionTitle: titles.get(question.section) ?? question.section, prompt: question.prompt, options: drawn.options.map((index) => question.options[index] ?? '') }];
  });
}

// --- Grading ---------------------------------------------------------------------------------------

/** The candidate's answers: question id → the index of the option as it was shown to them. */
export type ExamAnswers = Readonly<Record<string, number>>;

export interface ExamResult {
  readonly score: number;
  readonly total: number;
  readonly passMark: number;
  readonly passed: boolean;
  /** Sections with a missed question, in the bank's order, with the module to re-watch. No answers. */
  readonly restudy: readonly { readonly section: string; readonly title: string; readonly module: number }[];
}

/**
 * Grades a submitted draw. A question scores only when exactly the correct option was chosen (all or
 * nothing: there is no partial credit, which is what the pricing section's compute questions require).
 * An unanswered question, or an answer to a question that was not drawn, scores nothing.
 */
export function gradeExam(bank: ExamBank, draw: readonly DrawnQuestion[], answers: ExamAnswers, options: { expired?: boolean } = {}): ExamResult {
  const questions = new Map(bank.questions.map((q) => [q.id, q]));
  const missed = new Set<string>();
  let score = 0;
  for (const drawn of draw) {
    const question = questions.get(drawn.questionId);
    if (!question) continue;
    const shown = answers[drawn.questionId];
    const picked = typeof shown === 'number' && Number.isInteger(shown) ? drawn.options[shown] : undefined;
    if (picked !== undefined && picked === question.answer) score += 1;
    else missed.add(question.section);
  }
  const mark = passMark(bank);
  const restudy = bank.sections.filter((section) => missed.has(section.id)).map((section) => ({ section: section.id, title: section.title, module: section.module }));
  return { score, total: draw.length, passMark: mark, passed: !options.expired && score >= mark, restudy };
}

// --- Eligibility -----------------------------------------------------------------------------------

export type ExamRefusal = 'MODULES_INCOMPLETE' | 'COOLDOWN' | 'ALREADY_CERTIFIED' | 'REVOKED' | 'NO_EXAM_PUBLISHED';

/** Whether the reseller may start a fresh attempt now; a failed attempt starts a cooldown. */
export function examEligibility(input: {
  state: CertificationState;
  certifiedVersion: number | null;
  currentVersion: number | null;
  watched: ReadonlySet<number>;
  lastFailedAt: Date | null;
  cooldownHours: number;
  now: Date;
}): { ok: true } | { ok: false; refusal: ExamRefusal; retryAt: Date | null } {
  if (input.currentVersion === null) return { ok: false, refusal: 'NO_EXAM_PUBLISHED', retryAt: null };
  if (input.state === 'REVOKED') return { ok: false, refusal: 'REVOKED', retryAt: null };
  if (input.state === 'CERTIFIED' && input.certifiedVersion === input.currentVersion) return { ok: false, refusal: 'ALREADY_CERTIFIED', retryAt: null };
  if (!allModulesWatched(input.watched)) return { ok: false, refusal: 'MODULES_INCOMPLETE', retryAt: null };
  if (input.lastFailedAt) {
    const retryAt = new Date(input.lastFailedAt.getTime() + input.cooldownHours * 3_600_000);
    if (input.now < retryAt) return { ok: false, refusal: 'COOLDOWN', retryAt };
  }
  return { ok: true };
}

/** Answers arriving after the limit (plus a minute's grace for the network) do not count. */
export const ATTEMPT_GRACE_MS = 60_000;
export const attemptExpired = (deadline: Date, at: Date): boolean => at.getTime() > deadline.getTime() + ATTEMPT_GRACE_MS;
