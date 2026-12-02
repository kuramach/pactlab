import { expect, test } from '@playwright/test';
import { startPact } from '../support/deals';

/**
 * Light and dark (T-213h, review item 28): Pactlab follows the device until the person chooses in Settings → You →
 * Appearance. The choice is kept on this device only (a cookie), so it never reaches another spec's browser.
 */
test('a person chooses dark, the pact draws on the dark tokens, and "Same as this device" follows the device again', { tag: '@regression' }, async ({ page }) => {
  const dealId = await startPact(page, 'Software & SaaS');
  const body = page.locator('body');
  const DARK = 'rgb(5, 11, 28)';
  const LIGHT = 'rgb(255, 255, 255)';

  // No choice: the device decides.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`/deals/${dealId}`);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(body).toHaveCSS('background-color', DARK);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(body).toHaveCSS('background-color', LIGHT);

  // Dark, chosen: it wins over a light device. An old link to the card lands on Preferences (T-213i).
  await page.goto('/settings#appearance');
  await expect(page).toHaveURL(/\/settings\/preferences#appearance$/);
  await page.getByLabel('Appearance').selectOption({ label: 'Dark' });
  await page.getByRole('button', { name: 'Save appearance', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Appearance saved.' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto(`/deals/${dealId}`);
  await expect(page.getByRole('navigation', { name: 'Pact sections' })).toBeVisible();
  await expect(body).toHaveCSS('background-color', DARK);

  // Back to the device's setting.
  await page.goto('/settings/preferences#appearance');
  await page.getByLabel('Appearance').selectOption({ label: 'Same as this device' });
  await page.getByRole('button', { name: 'Save appearance', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Appearance saved.' })).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(body).toHaveCSS('background-color', LIGHT);
});
