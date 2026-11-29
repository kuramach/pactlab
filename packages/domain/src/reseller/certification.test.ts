import { describe, expect, it } from 'vitest';
import {
  allModulesWatched,
  attemptExpired,
  attributesNewCustomers,
  candidateQuestions,
  decideAttribution,
  drawExam,
  examBankProblems,
  examEligibility,
  gradeExam,
  passMark,
  unlockedModules,
  type ExamBank,
  type ExamQuestion,
  type Random,
} from './index';

/** A synthetic bank shaped like the content of record: 6 A, 7 B, 9 C, 8 D; draw 25 with ≥5 B and ≥5 D. */
const question = (section: string, n: number): ExamQuestion => ({ id: `${section}${n}`, section, prompt: `${section}${n}?`, options: ['w', 'x', 'y', 'z'], answer: n % 4 });
const BANK: ExamBank = {
  version: 1,
  title: 'Synthetic',
  administration: { draw: 25, passPercent: 80, timeLimitMinutes: 30, cooldownHours: 24, strata: [{ section: 'B', min: 5 }, { section: 'D', min: 5 }], remainder: ['A', 'C'] },
  sections: [
    { id: 'A', title: 'Product basics', module: 1 },
    { id: 'B', title: 'Pricing', module: 2 },
    { id: 'C', title: 'Referrals and commissions', module: 3 },
    { id: 'D', title: 'Rules of the road', module: 4 },
  ],
  questions: [
    ...Array.from({ length: 6 }, (_, i) => question('A', i + 1)),
    ...Array.from({ length: 7 }, (_, i) => question('B', i + 1)),
    ...Array.from({ length: 9 }, (_, i) => question('C', i + 1)),
    ...Array.from({ length: 8 }, (_, i) => question('D', i + 1)),
  ],
};

/** A seeded generator, so draws are reproducible in tests. */
function seeded(seed: number): Random {
  let state = seed >>> 0;
  return (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % n;
  };
}

/** The candidate's correct pick: where the right option landed in the shown order. */
const correctAnswers = (bank: ExamBank, draw: ReturnType<typeof drawExam>) =>
  Object.fromEntries(draw.map((d) => [d.questionId, d.options.indexOf(bank.questions.find((q) => q.id === d.questionId)!.answer)]));

describe('training modules', () => {
  it('unlock in sequence: module 3 stays locked until module 2 is watched; re-watching never locks', () => {
    expect(unlockedModules(new Set())).toEqual([1]);
    expect(unlockedModules(new Set([1]))).toEqual([1, 2]);
    expect(unlockedModules(new Set([1, 3]))).toEqual([1, 2]);
    expect(unlockedModules(new Set([1, 2, 3, 4]))).toEqual([1, 2, 3, 4]);
    expect(allModulesWatched(new Set([1, 2, 3]))).toBe(false);
    expect(allModulesWatched(new Set([1, 2, 3, 4]))).toBe(true);
  });
});

describe('the bank', () => {
  it('validates, and names what is wrong', () => {
    expect(examBankProblems(BANK)).toEqual([]);
    expect(examBankProblems({ ...BANK, questions: BANK.questions.filter((q) => q.section !== 'D' || q.id === 'D1') })).toEqual(expect.arrayContaining(['stratum D: needs 5 questions, has 1']));
    expect(examBankProblems({ ...BANK, questions: [{ ...BANK.questions[0]!, answer: 4 }, ...BANK.questions.slice(1)] })).toEqual(expect.arrayContaining(['A1: answer must point at an option']));
  });

  it('passes at 80%: 20 of 25', () => expect(passMark(BANK)).toBe(20));
});

describe('drawing', () => {
  it('draws 25, at least 5 pricing and 5 scenarios, the rest from A and C; fresh draws differ', () => {
    const seen = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const draw = drawExam(BANK, seeded(seed));
      expect(draw).toHaveLength(25);
      expect(new Set(draw.map((d) => d.questionId)).size).toBe(25);
      const count = (s: string) => draw.filter((d) => d.questionId.startsWith(s)).length;
      expect(count('B')).toBeGreaterThanOrEqual(5);
      expect(count('D')).toBeGreaterThanOrEqual(5);
      for (const d of draw) expect([...d.options].sort()).toEqual([0, 1, 2, 3]);
      seen.add(draw.map((d) => `${d.questionId}:${d.options.join('')}`).join('|'));
    }
    expect(seen.size).toBe(8);
  });

  it('fills from the strata leftovers when the remainder runs short', () => {
    const lean: ExamBank = { ...BANK, questions: BANK.questions.filter((q) => q.section !== 'C') };
    const draw = drawExam(lean, seeded(9));
    // 21 questions in A, B and D for a draw of 25: every one is drawn.
    expect(draw).toHaveLength(21);
  });

  it("shows the candidate prompts and options in the drawn order, never the answer", () => {
    const draw = drawExam(BANK, seeded(3));
    const shown = candidateQuestions(BANK, draw);
    expect(shown).toHaveLength(25);
    expect(JSON.stringify(shown)).not.toContain('answer');
    expect(Object.keys(shown[0]!).sort()).toEqual(['options', 'prompt', 'questionId', 'section', 'sectionTitle']);
  });
});

describe('grading', () => {
  const draw = drawExam(BANK, seeded(11));
  const right = correctAnswers(BANK, draw);

  it('a perfect paper passes; 20 right passes; 19 fails', () => {
    expect(gradeExam(BANK, draw, right)).toMatchObject({ score: 25, total: 25, passed: true, restudy: [] });
    const wrongOne = (answers: Record<string, number>, id: string) => ({ ...answers, [id]: (answers[id]! + 1) % 4 });
    let answers: Record<string, number> = right;
    for (const d of draw.slice(0, 5)) answers = wrongOne(answers, d.questionId);
    expect(gradeExam(BANK, draw, answers)).toMatchObject({ score: 20, passed: true });
    answers = wrongOne(answers, draw[5]!.questionId);
    expect(gradeExam(BANK, draw, answers)).toMatchObject({ score: 19, passed: false });
  });

  it('pricing scores all or nothing; unanswered and undrawn answers score nothing; sections to restudy name modules only', () => {
    const pricing = draw.find((d) => d.questionId.startsWith('B'))!;
    const skipped = draw.find((d) => d.questionId.startsWith('D'))!.questionId;
    const answers = { ...Object.fromEntries(Object.entries(right).filter(([id]) => id !== skipped)), [pricing.questionId]: (right[pricing.questionId]! + 2) % 4, ZZ9: 0 };
    const result = gradeExam(BANK, draw, answers);
    expect(result.score).toBe(23);
    expect(result.restudy).toEqual([{ section: 'B', title: 'Pricing', module: 2 }, { section: 'D', title: 'Rules of the road', module: 4 }]);
    expect(JSON.stringify(result)).not.toMatch(/answer|"options"/);
  });

  it('an expired attempt never passes', () => {
    expect(gradeExam(BANK, draw, right, { expired: true })).toMatchObject({ score: 25, passed: false });
    const deadline = new Date('2026-11-28T10:30:00Z');
    expect(attemptExpired(deadline, new Date('2026-11-28T10:30:30Z'))).toBe(false);
    expect(attemptExpired(deadline, new Date('2026-11-28T10:31:01Z'))).toBe(true);
  });
});

describe('eligibility and the gate', () => {
  const now = new Date('2026-11-28T12:00:00Z');
  const base = { state: 'IN_TRAINING' as const, certifiedVersion: null, currentVersion: 1, watched: new Set([1, 2, 3, 4]), lastFailedAt: null, cooldownHours: 24, now };

  it('needs every module; a failure starts a 24-hour cooldown; certified on the current version cannot retake', () => {
    expect(examEligibility(base)).toEqual({ ok: true });
    expect(examEligibility({ ...base, watched: new Set([1, 2, 3]) })).toMatchObject({ ok: false, refusal: 'MODULES_INCOMPLETE' });
    const failed = new Date('2026-11-28T09:00:00Z');
    expect(examEligibility({ ...base, lastFailedAt: failed })).toEqual({ ok: false, refusal: 'COOLDOWN', retryAt: new Date('2026-11-29T09:00:00Z') });
    expect(examEligibility({ ...base, lastFailedAt: failed, now: new Date('2026-11-29T09:00:00Z') })).toEqual({ ok: true });
    expect(examEligibility({ ...base, state: 'CERTIFIED', certifiedVersion: 1 })).toMatchObject({ refusal: 'ALREADY_CERTIFIED' });
    expect(examEligibility({ ...base, state: 'RECERT_REQUIRED', certifiedVersion: 1, currentVersion: 2 })).toEqual({ ok: true });
    expect(examEligibility({ ...base, state: 'REVOKED' })).toMatchObject({ refusal: 'REVOKED' });
  });

  it('only CERTIFIED attributes new customers', () => {
    expect(['IN_TRAINING', 'CERTIFIED', 'RECERT_REQUIRED', 'REVOKED'].filter((state) => attributesNewCustomers(state as 'CERTIFIED'))).toEqual(['CERTIFIED']);
  });

  it("a paused reseller's live registration tags nobody, and nobody else's code takes the prospect", () => {
    const customer = { organizationId: 'org-c', emailDomain: 'prospect.example', ownerUserIds: ['u-c'], at: new Date('2026-11-10T00:00:00Z') };
    const registration = { id: 'reg-1', resellerId: 'r-1', status: 'APPROVED' as const, prospectDomain: 'prospect.example', approvedAt: new Date('2026-11-01T00:00:00Z'), expiresAt: new Date('2027-01-30T00:00:00Z'), active: false };
    const principals = (resellerId: string) => ({ resellerId, userIds: [], organizationIds: [] });
    expect(decideAttribution({ existing: null, code: null, registrations: [registration], customer, principals })).toEqual({ outcome: 'NONE', flag: null });
    expect(decideAttribution({ existing: null, code: { resellerId: 'r-2', valid: true, via: 'CODE' }, registrations: [registration], customer, principals })).toEqual({ outcome: 'NONE', flag: 'REGISTERED_ELSEWHERE' });
    expect(decideAttribution({ existing: null, code: null, registrations: [{ ...registration, active: true }], customer, principals })).toMatchObject({ outcome: 'TAGGED', resellerId: 'r-1' });
  });
});
