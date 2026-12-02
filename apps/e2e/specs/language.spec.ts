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
const FRENCH: LanguageWords = { label: 'Langue', save: 'Enregistrer la langue', saved: 'Langue enregistrée.' };
const JAPANESE: LanguageWords = { label: '言語', save: '言語を保存', saved: '言語を保存しました。' };
const ALL_WORDS = [ENGLISH, GERMAN, FRENCH, JAPANESE];

async function chooseLanguage(page: Page, words: LanguageWords, language: 'Deutsch' | 'English' | 'Français' | '日本語', saved: string = language === 'Deutsch' ? GERMAN.saved : ENGLISH.saved) {
  await page.goto('/settings/preferences#language');
  await page.getByLabel(words.label).first().selectOption({ label: language });
  await page.getByRole('button', { name: words.save, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: saved })).toBeVisible();
}

test.afterEach(async ({ page }) => {
  // Whatever happened above, the deal lead reads English in every later spec.
  await page.goto('/settings/preferences#language');
  await ALL_WORDS.slice(1).reduce((either, words) => either.or(page.getByLabel(words.label)), page.getByLabel(ENGLISH.label)).first().selectOption('en');
  await ALL_WORDS.slice(1).reduce((either, words) => either.or(page.getByRole('button', { name: words.save, exact: true })), page.getByRole('button', { name: ENGLISH.save, exact: true })).click();
  await expect(page.getByRole('status').filter({ hasText: ENGLISH.saved })).toBeVisible();
});

test('a person reads the pact home and Findings in German on every device, and back in English at once', { tag: '@regression' }, async ({ page, browser }) => {
  const dealId = await startPact(page, 'Software & SaaS');

  await page.goto(`/deals/${dealId}`);
  await expect(page.getByRole('navigation', { name: 'Pact sections' })).toBeVisible();

  await chooseLanguage(page, ENGLISH, 'Deutsch');

  // The pact home: its header tabs and its own content.
  await page.goto(`/deals/${dealId}`);
  const tabs = page.getByRole('navigation', { name: 'Pact-Bereiche' });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Überblick' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Bewertung' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Bereiche unter Überblick' }).getByRole('link', { name: 'Zusammenfassung' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Due Diligence' })).toBeVisible();

  // Findings: the register, its empty state.
  await page.goto(`/deals/${dealId}/findings`);
  await expect(page.getByRole('heading', { name: 'Befunde', exact: true }).first()).toBeVisible();
  await expect(page.getByText('Noch keine Befunde', { exact: true })).toBeVisible();

  // Another device for the same person, without this browser's cookie: the language is stored on the person.
  const other = await browser.newContext({ storageState: `${AUTH_DIR}/lead.json` });
  const otherPage = await other.newPage();
  await otherPage.goto(`/deals/${dealId}/findings`);
  await expect(otherPage.getByText('Noch keine Befunde', { exact: true })).toBeVisible();
  await other.close();

  // Back to English, on the very next page.
  await chooseLanguage(page, GERMAN, 'English');
  await page.goto(`/deals/${dealId}/findings`);
  await expect(page.getByText('No findings yet', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Pact sections' })).toBeVisible();
});

/** The pact home in each other language (T-173): the shell's section tabs read in that language. */
const SMOKE = [
  { words: FRENCH, name: 'Français' as const, tabs: 'Sections du pacte', overview: 'Vue d’ensemble', valuation: 'Valorisation' },
  { words: JAPANESE, name: '日本語' as const, tabs: 'パクトのセクション', overview: '概要', valuation: '評価' },
];
for (const { words, name, tabs, overview, valuation } of SMOKE) {
  test(`the pact home reads in ${name} once the language is chosen`, { tag: '@regression' }, async ({ page }) => {
    const dealId = await startPact(page, 'Software & SaaS');
    await chooseLanguage(page, ENGLISH, name, words.saved);
    await page.goto(`/deals/${dealId}`);
    const nav = page.getByRole('navigation', { name: tabs });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link', { name: overview })).toBeVisible();
    await expect(nav.getByRole('link', { name: valuation })).toBeVisible();
  });
}
