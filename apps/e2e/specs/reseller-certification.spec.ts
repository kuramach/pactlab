import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { MAIL_DIR, MIGRATION_URL, REPO, serverEnv, WEB_ORIGIN } from '../support/env';
import { LEAD, signIn } from '../support/login';

interface Bank {
  questions: { id: string; prompt: string; options: string[]; answer: number }[];
}
const bank = JSON.parse(readFileSync(join(REPO, 'apps/api/src/resellers/certification/banks/v1.json'), 'utf8')) as Bank;

const makeOperator = (email: string) => {
  const result = spawnSync('pnpm', ['--silent', 'ops:operator', email], { cwd: REPO, env: serverEnv(), encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
};

/** The approval email's portal link for an address. */
async function claimLink(address: string, after: number): Promise<string> {
  let link = '';
  await expect
    .poll(() => {
      for (const name of readdirSync(MAIL_DIR).filter((file) => file.endsWith('.txt'))) {
        const path = join(MAIL_DIR, name);
        if (statSync(path).mtimeMs < after) continue;
        const text = readFileSync(path, 'utf8');
        if (/^To: (.+)$/m.exec(text)?.[1]?.trim().toLowerCase() !== address) continue;
        link = /(https?:\/\/\S+\/reseller\/claim\?token=[A-Za-z0-9_-]+)/.exec(text)?.[1] ?? '';
        if (link) return true;
      }
      return false;
    }, { message: `a portal link for ${address}`, timeout: 15_000 })
    .toBe(true);
  return link;
}

/** Answers the paper by option text: right, or the first option that is not right. */
async function answerPaper(page: Page, right: boolean) {
  const questions = page.getByRole('form', { name: 'Certification exam' }).getByRole('group');
  await expect(questions).toHaveCount(25);
  for (let n = 0; n < 25; n += 1) {
    const group = questions.nth(n);
    const legend = await group.locator('legend').innerText();
    const question = bank.questions.find((q) => legend.includes(q.prompt));
    expect(question, legend).toBeDefined();
    if (!question) return;
    const pick = right ? question.options[question.answer] : question.options.find((_, index) => index !== question.answer);
    await group.getByLabel(pick ?? '', { exact: true }).check();
  }
  await page.getByRole('button', { name: 'Submit answers' }).click();
}

/** Whether visiting the referral link carries the partner code into sign-up. */
async function linkCarriesCode(page: Page, code: string): Promise<boolean> {
  const response = await page.request.get(`${WEB_ORIGIN}/r/${code}`, { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  return (response.headers()['set-cookie'] ?? '').includes(`pactlab_partner=${code}`);
}

// T-191: a reseller trains (modules in sequence), fails, is refused inside the cooldown, passes a fresh draw,
// and only then does their referral link resolve.
test('a reseller trains, fails, waits out the cooldown, passes, and their link activates', { tag: '@regression' }, async ({ page, browser }) => {
  test.setTimeout(180_000);
  makeOperator(LEAD);
  const run = randomUUID().slice(0, 8);
  const email = `partner-${run}@partner-${run}.example`;
  const firm = `Partner ${run} (synthetic)`;
  const db = new pg.Client({ connectionString: MIGRATION_URL });
  await db.connect();
  try {
    // The reseller's own Pactlab account (synthetic), then their public application.
    const organizationId = randomUUID();
    const userId = randomUUID();
    await db.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', now())`, [organizationId, firm, `partner-${run}`]);
    await db.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [userId, `pactlab|${userId}`, firm, email]);
    await db.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [randomUUID(), organizationId, userId]);
    // The application is seeded as the public form stores it, with this run's own client hash: the form allows
    // 10 a day per client address, and every e2e run comes from localhost (T-093).
    await db.query(
      `INSERT INTO reseller_applications (id, firm_name, contact_name, email, partner_type, country, language, payout_country, message, ip_hash)
       VALUES ($1, $2, $3, $4, 'ADVISORY', 'US', 'en', 'US', '', $5)`,
      [randomUUID(), firm, `Partner ${run}`, email, createHash('sha256').update(`e2e-${run}`).digest('hex')],
    );

    // The operator approves it in the console.
    const approved = Date.now() - 1_000;
    await page.goto('/admin?tab=resellers&status=SUBMITTED');
    await page.getByRole('table', { name: 'Reseller applications' }).getByRole('row').filter({ hasText: firm }).getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Decision recorded' })).toBeVisible();
    const link = await claimLink(email, approved);

    // The reseller, in their own browser, opens their portal: in training.
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const partner = await context.newPage();
    await signIn(partner, email);
    await partner.goto(link);
    await partner.getByRole('button', { name: 'Open my portal' }).click();
    await expect(partner).toHaveURL(/\/reseller$/);
    await expect(partner.getByText('In training', { exact: true })).toBeVisible();
    await expect(partner.getByText('Your link and code activate when you pass the certification exam.', { exact: false })).toBeVisible();
    const code = (await partner.locator('code').first().innerText()).trim();
    expect(await linkCarriesCode(partner, code)).toBe(false);

    // Modules in sequence: module 3 stays locked until module 2 is watched.
    const module = (n: number) => partner.getByRole('listitem', { name: new RegExp(`^Module ${n}:`) });
    await expect(module(2)).toContainText('Unlocks when module 1 is watched.');
    for (const n of [1, 2, 3, 4]) {
      if (n === 2) await expect(module(3)).toContainText('Unlocks when module 2 is watched.');
      await module(n).getByRole('button', { name: 'Mark as watched' }).click();
      await expect(module(n).getByText('Watched', { exact: true })).toBeVisible();
    }

    // Attempt 1: not passed; a retake is refused inside 24 hours.
    await partner.getByRole('button', { name: 'Start the exam' }).click();
    await expect(partner).toHaveURL(/\/reseller\/exam\//);
    await answerPaper(partner, false);
    await expect(partner.getByRole('alert').filter({ hasText: 'Not passed this time' })).toBeVisible();
    await expect(partner.getByRole('status').filter({ hasText: 'You can retake the exam from' })).toBeVisible();
    await expect(partner.getByRole('button', { name: 'Retake the exam' })).toHaveCount(0);
    expect(await linkCarriesCode(partner, code)).toBe(false);

    // A day passes (the attempt's record is moved back 25 hours, as a clock would).
    await db.query(
      `UPDATE reseller_exam_attempts SET started_at = started_at - interval '25 hours', deadline_at = deadline_at - interval '25 hours', finished_at = finished_at - interval '25 hours'
        WHERE reseller_id = (SELECT reseller_id FROM reseller_members WHERE user_id = $1)`,
      [userId],
    );
    await partner.reload();

    // Attempt 2, a fresh draw: passed. The link resolves from now on, and the certificate is there.
    await partner.getByRole('button', { name: 'Retake the exam' }).click();
    await answerPaper(partner, true);
    await expect(partner.getByRole('status').filter({ hasText: 'You passed.' })).toBeVisible();
    await expect(partner.getByText('Certified', { exact: true })).toBeVisible();
    await expect(partner.getByRole('link', { name: 'Download your certificate' })).toBeVisible();
    await expect(partner.getByRole('link', { name: 'Pactlab logo (PNG)' })).toBeVisible();
    expect(await linkCarriesCode(partner, code)).toBe(true);
    await context.close();
  } finally {
    await db.end();
  }
});
