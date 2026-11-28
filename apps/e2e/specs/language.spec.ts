import { expect, test, type Page } from '@playwright/test';
import { startPact } from '../support/deals';
import { AUTH_DIR } from '../support/env';

/**
 * The German pilot journey (T-172b, ADR 0064): a person sets German in Settings → Language, the pact home and
 * Findings read in German, the choice follows them to another device, and English is back on the next page.
 * The language is stored on the shared deal lead, so the spec always leaves them in English.
 */

/** Settings → Language, in the language the page is in now. */
interface LanguageWords {
  readonly label: string;
  readonly save: string;
  readonly saved: string;
}
const ENGLISH: LanguageWords = { label: 'Language', save: 'Save language', saved: 'Language saved.' };
const GERMAN: LanguageWords = { label: 'Sprache', save: 'Sprache speichern', saved: 'Sprache gespeichert.' };

async function chooseLanguage(page: Page, words: LanguageWords, language: 'Deutsch' | 'English') {
  await page.goto('/settings#language');
  await page.getByLabel(words.label).selectOption({ label: language });
  await page.getByRole('button', { name: words.save, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: language === 'Deutsch' ? GERMAN.saved : ENGLISH.saved })).toBeVisible();
}

test.afterEach(async ({ page }) => {
  // Whatever happened above, the deal lead reads English in every later spec.
  await page.goto('/settings#language');
  await page.getByLabel(ENGLISH.label).or(page.getByLabel(GERMAN.label)).selectOption('en');
  await page.getByRole('button', { name: ENGLISH.save, exact: true }).or(page.getByRole('button', { name: GERMAN.save, exact: true })).click();
  await expect(page.getByRole('status').filter({ hasText: ENGLISH.saved })).toBeVisible();
});

test('a person reads the pact home and Findings in German on every device, and back in English at once', { tag: '@regression' }, async ({ page, browser }) => {
  const dealId = await startPact(page, 'Software & SaaS');

  await page.goto(`/deals/${dealId}`);
  await expect(page.getByRole('navigation', { name: 'Deal sections' })).toBeVisible();

  await chooseLanguage(page, ENGLISH, 'Deutsch');

  // The pact home: its header tabs and its own content.
  await page.goto(`/deals/${dealId}`);
  const tabs = page.getByRole('navigation', { name: 'Deal-Bereiche' });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Überblick' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Bewertung' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Bereiche unter Überblick' }).getByRole('link', { name: 'Zusammenfassung' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Due Diligence' })).toBeVisible();

  // Findings: the register, its empty state.
  await page.goto(`/deals/${dealId}/findings`);
  await expect(page.getByRole('heading', { name: 'Befunde', exact: true }).first()).toBeVisible();
  await expect(page.getByText('Keine Befunde', { exact: true })).toBeVisible();

  // Another device for the same person, without this browser's cookie: the language is stored on the person.
  const other = await browser.newContext({ storageState: `${AUTH_DIR}/lead.json` });
  const otherPage = await other.newPage();
  await otherPage.goto(`/deals/${dealId}/findings`);
  await expect(otherPage.getByText('Keine Befunde', { exact: true })).toBeVisible();
  await other.close();

  // Back to English, on the very next page.
  await chooseLanguage(page, GERMAN, 'English');
  await page.goto(`/deals/${dealId}/findings`);
  await expect(page.getByText('No findings', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Deal sections' })).toBeVisible();
});
