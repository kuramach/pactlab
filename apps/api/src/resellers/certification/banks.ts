import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { examBankProblems, type ExamBank } from '@pactlab/domain';

/**
 * The exam question banks (T-191): structured content in the repo, one file per version (`banks/v<N>.json`),
 * seeded from docs/reseller/certification-content.md. A bank file is content, not code: a new version is a
 * new file, published from the operator console. A published bank is never edited (its hash is recorded).
 * Read by the API only: no bank with its answers is ever sent to a candidate's session.
 */
const DIRECTORY = resolve(import.meta.dirname, 'banks');

/** The digest of a bank's content (key order as written, whitespace aside): what publication records. */
export const bankSha256 = (bank: ExamBank): string => createHash('sha256').update(JSON.stringify(bank)).digest('hex');

export function loadBanks(directory = DIRECTORY): Map<number, ExamBank> {
  const banks = new Map<number, ExamBank>();
  for (const file of readdirSync(directory).filter((name) => /^v\d+\.json$/.test(name)).sort()) {
    const bank = JSON.parse(readFileSync(resolve(directory, file), 'utf8')) as ExamBank;
    const problems = examBankProblems(bank);
    if (problems.length > 0) throw new Error(`exam bank ${file}: ${problems.join('; ')}`);
    if (`v${bank.version}.json` !== file) throw new Error(`exam bank ${file}: version ${bank.version} does not match its file name`);
    banks.set(bank.version, bank);
  }
  return banks;
}
