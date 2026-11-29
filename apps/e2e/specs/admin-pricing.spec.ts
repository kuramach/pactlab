import { spawnSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { REPO, serverEnv } from '../support/env';

const makeOperator = (email: string) => {
  const result = spawnSync('pnpm', ['--silent', 'ops:operator', email], { cwd: REPO, env: serverEnv(), encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
};

const usd = (amount: number) => `USD ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

// Console → Pricing (T-177b; markets T-195): edit the USD fixed fee in a draft, preview it against the live version at the
// sample sizes, publish it, and see it live with its history. That a fresh quote uses it while an earlier quote
// keeps its price is proved through the API (pact-pricing.api.test.ts).
test('an operator edits the USD fixed fee, previews it against the live book and publishes it', { tag: '@regression' }, async ({ page }) => {
  makeOperator('lead@charlie.example');
  // A fee no earlier run used, so the journey proves this run's edit.
  const fee = 5001 + Math.floor(Math.random() * 899);
  await page.goto('/admin?tab=pricing&market=US');
  await expect(page.getByRole('heading', { name: /^Live United States book · version \d+$/ })).toBeVisible();
  // Eight market books (T-195): Germany and France hold distinct euro books.
  const markets = page.getByRole('navigation', { name: 'Markets' });
  await expect(markets.getByRole('link')).toHaveText([/^United States USD · v\d+$/, /^United Kingdom GBP · v\d+$/, /^Germany EUR · v\d+$/, /^France EUR · v\d+$/, /^Japan JPY · v\d+$/, /^India INR · v\d+$/, /^Canada CAD · v\d+$/, /^Australia AUD · v\d+$/]);

  // An open draft left by an interrupted run is discarded first; then a draft from the live version.
  await expect(page.getByRole('button', { name: /^(Start a draft from v\d+|Discard draft)$/ })).toBeVisible();
  if ((await page.getByRole('button', { name: 'Discard draft' }).count()) > 0) {
    await page.getByRole('button', { name: 'Discard draft' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Draft discarded.' })).toBeVisible();
  }
  await page.getByRole('button', { name: /^Start a draft from v\d+$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft started.' })).toBeVisible();

  // Edit → preview: the draft and the live version side by side at $10M to $500M.
  const draft = page.getByRole('form', { name: 'Draft United States book' });
  await draft.getByLabel('Fixed fee (USD)').fill(String(fee));
  await draft.getByRole('button', { name: 'Save and preview' }).click();
  const preview = page.getByRole('table', { name: 'Preview' });
  await expect(preview.getByRole('row')).toHaveCount(8);
  const row = preview.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'USD 100M' }) });
  // $100M: 5 bps on the first $25M and 2 bps on the next $75M = $27,500 of variable.
  await expect(row.getByRole('cell').nth(3)).toHaveText(usd(fee));
  await expect(row.getByRole('cell').nth(5)).toHaveText(usd(fee + 27_500));

  // Publish now: it is the live book, and the history says what changed.
  await page.getByRole('form', { name: /^Publish United States v\d+$/ }).getByRole('button', { name: /^Publish v\d+$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Published.' })).toBeVisible();
  await expect(page.getByLabel('Live United States book', { exact: true })).toContainText(usd(fee));
  const history = page.getByRole('table', { name: 'United States version history' });
  const newest = history.getByRole('row').nth(1);
  await expect(newest).toContainText('live');
  await expect(newest).toContainText('Fixed fee:');
  await expect(newest).toContainText(`→ ${usd(fee)}`);
  await expect(page.getByRole('button', { name: /^Start a draft from v\d+$/ })).toBeVisible();
});
