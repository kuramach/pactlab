import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { examBankProblems } from '@pactlab/domain';
import { describe, expect, it } from 'vitest';
import { bankSha256, loadBanks } from './banks';

const repo = resolve(import.meta.dirname, '../../../../..');

/** T-191: the bank is the content of record, and a published bank never changes under its recorded digest. */
describe('exam banks', () => {
  const banks = loadBanks();
  const v1 = banks.get(1)!;

  it('version 1 is valid and matches the content of record question for question', () => {
    expect(examBankProblems(v1)).toEqual([]);
    const record = readFileSync(resolve(repo, 'docs/reseller/certification-content.md'), 'utf8');
    const bank = record.split('## Exam question bank')[1]!.split('## Exam administration')[0]!;
    const ids = [...bank.matchAll(/^([A-D]\d+)\. (.+)$/gm)];
    expect(v1.questions.map((q) => q.id)).toEqual(ids.map((m) => m[1]));
    for (const [, id, prompt] of ids) {
      const question = v1.questions.find((q) => q.id === id)!;
      expect(question.prompt).toBe(prompt!.trim());
      const block = bank.split(`${id}. `)[1]!.split(/\n[A-D]\d+\. /)[0]!;
      const options = [...block.matchAll(/^- [a-d]\) (.*)$/gm)].map((m) => m[1]!);
      expect(question.options).toEqual(options.map((o) => o.replace(/ ✓$/, '')));
      expect(question.answer).toBe(options.findIndex((o) => o.endsWith(' ✓')));
    }
    // The administration rules the document sets.
    expect(v1.administration).toEqual({ draw: 25, passPercent: 80, timeLimitMinutes: 30, cooldownHours: 24, strata: [{ section: 'B', min: 5 }, { section: 'D', min: 5 }], remainder: ['A', 'C'] });
  });

  it("version 1's digest is the one the migration published", () => {
    const migration = readFileSync(resolve(repo, 'packages/db/prisma/migrations/20270204000000_reseller_certification/migration.sql'), 'utf8');
    expect(migration).toContain(`VALUES (1, '${bankSha256(v1)}')`);
  });
});
