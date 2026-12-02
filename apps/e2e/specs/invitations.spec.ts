import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { startPact } from '../support/deals';
import { MAIL_DIR } from '../support/env';
import { latestCode } from '../support/mail';

/** The newest invitation link emailed to an address. */
async function inviteLink(address: string, after: number): Promise<string> {
  let link = '';
  await expect
    .poll(() => {
      for (const name of readdirSync(MAIL_DIR).filter((file) => file.endsWith('.txt'))) {
        const path = join(MAIL_DIR, name);
        if (statSync(path).mtimeMs < after) continue;
        const text = readFileSync(path, 'utf8');
        if (/^To: (.+)$/m.exec(text)?.[1]?.trim().toLowerCase() !== address) continue;
        link = /(https?:\/\/\S+\/invite\/[A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? '';
        if (link) return true;
      }
      return false;
    }, { message: `an invitation for ${address}`, timeout: 15_000 })
    .toBe(true);
  return link;
}

// T-094 B12: the lead invites a seller by email; the seller creates their own account, accepts, and sees only that pact.
test('a seller invited by email joins one pact as a guest, from their own account', { tag: '@smoke' }, async ({ page, browser }) => {
  const dealId = await startPact(page, 'Software & SaaS');
  const seller = `seller-${Date.now()}@gmail.com`;
  await page.goto(`/deals/${dealId}/team`);
  const sent = Date.now() - 1_000;
  await page.getByLabel('Email').fill(seller);
  await page.getByLabel('Side and role').selectOption('SELLER:TARGET_CONTRIBUTOR');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText('Invitation sent.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Invitations' }).getByText(seller)).toBeVisible();
  const link = new URL(await inviteLink(seller, sent));

  // The seller, signed out, in their own browser.
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guest = await context.newPage();
  await guest.goto(link.pathname);
  await expect(guest.getByText(/You join this pact only/)).toBeVisible();
  const signup = Date.now() - 1_000;
  await guest.getByLabel('Your name').fill('Sam Seller');
  await guest.getByLabel('Your company').fill('Loopwise (synthetic)');
  // One code (batch 1): it creates the account, signs in and accepts the invitation.
  await guest.getByRole('button', { name: 'Create account', exact: true }).click();
  await guest.getByLabel('6-digit code').fill(await latestCode(seller, signup));
  await guest.getByRole('button', { name: 'Create account and join' }).click();
  await expect(guest).toHaveURL(new RegExp(`/deals/${dealId}$`));
  // The guest's own organization is shown as theirs; the host only as the one they are a guest of (T-213a).
  await expect(guest.getByRole('link', { name: /Loopwise \(synthetic\)/ }).first()).toBeVisible();
  await expect(guest.getByText(/^Guest of /).first()).toBeVisible();

  // The seller's summary (T-213c): what the buyer asked for and one next step, never the buyer's analysis.
  await expect(guest.getByRole('heading', { name: 'What the buyer has asked you for' })).toBeVisible();
  await expect(guest.getByRole('region', { name: 'Next step' })).toContainText('Share your first documents with the buyer');
  await expect(guest.getByText(/You are a guest on .*’s pact/)).toBeVisible();
  await expect(guest.getByText(/Sextant/)).toHaveCount(0);
  // Only tabs the seller can open (T-213c): no Findings or Scenarios, so no "No access" dead end.
  await guest.goto(`/deals/${dealId}/documents`);
  // Documents is the Evidence area's Review step (T-213g); the seller opens no other Diligence section.
  await expect(guest.getByRole('navigation', { name: 'Evidence steps' }).getByRole('link', { name: /Review/ })).toHaveAttribute('aria-current', 'step');
  await expect(guest.getByRole('navigation', { name: /sections/ }).getByRole('link', { name: 'Findings', exact: true })).toHaveCount(0);
  await expect(guest.getByRole('navigation', { name: /sections/ }).getByRole('link', { name: 'Finances', exact: true })).toHaveCount(0);

  // Seller side: no buyer-only valuation even by its address, and no other deals of the inviting organization.
  await guest.goto(`/deals/${dealId}/valuation`);
  await expect(guest.getByText('No access')).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Start a Pact' })).toHaveCount(0);
  await expect(guest.getByRole('link', { name: 'Comparables' })).toHaveCount(0);
  await guest.goto('/deals');
  // Exactly one pact listed: the one they were invited to.
  await expect(guest.getByRole('row').filter({ hasText: /E2E Software & SaaS/ })).toHaveCount(1);
  await expect(guest.getByRole('link', { name: 'Start a Pact' })).toHaveCount(0);
  await context.close();

  // The lead sees the seller on the team, on the seller side.
  await page.goto(`/deals/${dealId}/team`);
  await expect(page.getByText('Sam Seller')).toBeVisible();
  await expect(page.getByText('Seller side').first()).toBeVisible();
});
