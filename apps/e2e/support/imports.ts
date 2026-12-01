import { expect, type Page } from '@playwright/test';

/** A label as the app writes it inside a sentence: lower-cased, keeping acronyms ("AML alerts", "CAM reconciliation"; T-213b). */
const inText = (label: string) => label.replace(/\S+/g, (word) => (/\p{Lu}/u.test(word.replace(/^\P{L}*\p{L}/u, '')) ? word : word.toLowerCase()));

/** Upload a pack extract from Sources and import it with the suggested mapping. */
export async function importPackExtract(page: Page, dealId: string, label: string, file: string, rows: number): Promise<void> {
  await page.goto(`/deals/${dealId}/sources`);
  await page.getByRole('link', { name: `Upload ${inText(label)}`, exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(file);
  await page.getByRole('button', { name: 'Upload and map columns' }).click();
  await expect(page.getByText(`2. Map columns to the ${inText(label)}`)).toBeVisible();
  await page.getByRole('button', { name: 'Check every row' }).click();
  await expect(page.getByText(`${rows} of ${rows} rows are ready to import`)).toBeVisible();
  await page.getByRole('button', { name: `Import ${rows} rows` }).click();
  // A large extract (thousands of rows) can take well over the default 15 seconds on a CI runner.
  await expect(page.getByRole('status')).toContainText(`${label} imported: ${rows.toLocaleString('en-US')} new records`, { timeout: 120_000 });
}
