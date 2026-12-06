import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { BUILDS, buildBoth, ReleaseProxy, SKEW_WEB_ORIGIN, SkewServer } from '../support/version-skew';

/**
 * Hot deploys (T-205b, ADR 0079): a tab opened on one release keeps working when the next one replaces it.
 * The web is built twice (A, then B, B carrying A's page files) and served in turn on one port; see
 * support/version-skew.ts. The lower-level proofs are in apps/web (banner, stale actions) and the carry script's test.
 */
const server = new SkewServer();
const api = new ReleaseProxy();

test.use({ baseURL: SKEW_WEB_ORIGIN });

test.beforeAll(async () => {
  test.setTimeout(600_000);
  await api.start();
  buildBoth();
});

test.afterAll(async () => {
  await server.close();
  await api.stop();
});

/** The deployment id the page's scripts were loaded with: which build the page came from. */
async function deploymentOf(page: Page): Promise<string | null> {
  const src = await page.locator('script[src*="dpl="]').first().getAttribute('src');
  return /[?&]dpl=([^&]+)/.exec(src ?? '')?.[1] ?? null;
}

/** Every page file that failed to load and every uncaught page error: a deploy must cause neither. */
function watchForBreakage(page: Page): string[] {
  const broken: string[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/_next/static/') && response.status() >= 400) broken.push(`${response.status()} ${response.url()}`);
  });
  page.on('pageerror', (error) => broken.push(`${error.name}: ${error.message}`));
  return broken;
}

test('a tab opened before a deploy loads its files, keeps navigating, and its stale action asks for a refresh', { tag: '@regression' }, async ({ context }) => {
  await server.serve('A');
  const browsing = await context.newPage();
  const acting = await context.newPage();
  const loading = await context.newPage();
  const broken = [watchForBreakage(browsing), watchForBreakage(acting), watchForBreakage(loading)];

  for (const page of [browsing, acting]) {
    await page.goto('/pacts/new');
    await expect(page.getByLabel('Pact name')).toBeVisible();
    expect(await deploymentOf(page)).toBe(BUILDS.A);
  }
  // Loading: A's page arrives, and its files are asked for only once B serves (a rolling deploy's race).
  let deployed = () => {};
  const afterDeploy = new Promise<void>((done) => (deployed = done));
  await loading.route('**/_next/static/**', async (route) => {
    await afterDeploy;
    await route.continue();
  });
  // The whole page from A; its scripts block the rest of the load until the deploy.
  expect(await (await loading.goto('/pacts/new', { waitUntil: 'commit' }))?.finished()).toBeNull();

  // Ready to submit on A: the Server Action id in this form is A's.
  await acting.getByRole('radio', { name: /We are selling/ }).check();
  await acting.getByLabel('Pact name').fill(`E2E Skew ${randomUUID().slice(0, 8)}`);
  await acting.getByRole('button', { name: 'Next' }).click();
  await acting.getByLabel('Legal or trading name').fill(`E2E Skew Seller ${randomUUID().slice(0, 8)} (synthetic)`);
  await acting.getByRole('radio', { name: 'Private' }).check();
  await acting.getByRole('radio', { name: /^Software & SaaS/ }).check();
  await acting.getByRole('button', { name: 'Next' }).click();
  // The pack offers a lens, so the wizard has a Lenses step (T-218); the defaults stand.
  await acting.getByRole('button', { name: 'Next' }).click();
  await acting.getByRole('radio', { name: 'Not known yet' }).check();
  await acting.getByRole('button', { name: 'Next' }).click();
  await expect(acting.getByRole('button', { name: 'Start a Pact' })).toBeVisible();
  // A full page load would clear this; a client-side navigation keeps it.
  await browsing.evaluate(() => Object.assign(globalThis, { loadedBeforeDeploy: true }));

  await server.serve('B');
  deployed();

  // Loading: B serves A's files too (carried), so A's page starts and works.
  await loading.waitForLoadState('load');
  expect(await deploymentOf(loading)).toBe(BUILDS.A);
  await loading.getByLabel('Pact name').fill(`E2E Skew ${randomUUID().slice(0, 8)}`);
  await loading.getByRole('button', { name: 'Next' }).click();
  await expect(loading.getByLabel('Legal or trading name')).toBeVisible();

  // Navigating: the router sees another deployment and loads the page from B in full, with no chunk error.
  await browsing.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'My pacts' }).click();
  await expect(browsing).toHaveURL(/\/deals$/);
  await expect.poll(() => deploymentOf(browsing)).toBe(BUILDS.B);
  expect(await browsing.evaluate(() => 'loadedBeforeDeploy' in globalThis)).toBe(false);

  // Acting: B does not know A's action. The person is told Pactlab was updated, with Refresh; not the error page.
  await acting.getByRole('button', { name: 'Start a Pact' }).click();
  await expect(acting.getByRole('heading', { name: 'Pactlab was updated.' })).toBeVisible();
  await expect(acting.getByText('Something went wrong.')).toHaveCount(0);
  await acting.getByRole('button', { name: 'Refresh' }).click();
  await expect.poll(() => deploymentOf(acting)).toBe(BUILDS.B);
  await expect(acting.getByLabel('Pact name')).toBeVisible();

  expect(broken.flat()).toEqual([]);
});

/** A release commit whose short form (the footer's "build 1a2b3c4") is unique to this run. */
const newRelease = () => randomUUID().replaceAll('-', '').slice(0, 12);

test('a new release shows the banner and never reloads the page by itself', { tag: '@regression' }, async ({ page }) => {
  api.sha = newRelease();
  await server.serve('B');
  await page.clock.install();
  await page.goto('/pacts/new');
  // The page was loaded on the release /health reports now.
  await expect(page.getByLabel('Version', { exact: true })).toContainText(`build ${api.sha.slice(0, 7)}`);
  const typed = `Half-typed pact ${randomUUID().slice(0, 8)}`;
  await page.getByLabel('Pact name').fill(typed);

  // The deploy: /health now reports another release. The tab asks every three minutes.
  api.sha = newRelease();
  await page.clock.fastForward('03:01');

  const banner = page.getByRole('complementary', { name: 'A new version of Pactlab' });
  await expect(banner).toContainText('A new version of Pactlab is ready.');
  await expect(banner.getByRole('button', { name: 'Refresh' })).toBeVisible();
  await expect(page.getByLabel('Pact name')).toHaveValue(typed);
});
