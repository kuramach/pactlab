import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { WEB_VITALS_BUDGET, WEB_VITALS_PAGES } from '../lib/web-vitals';

/** T-214 slice a (items 17–20, 24): the fixes the site review asked for, on a phone and a desktop. */
const PHONE = { width: 390, height: 844 };

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error('not on screen');
  return found;
}

/** Links and buttons under WCAG 2.2's 24 × 24 px minimum (2.5.8), as the review measured them; links in a sentence are exempt. */
function smallTargets(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('a[href], button')]
      .filter((node) => {
        if (node.offsetParent === null || node.classList.contains('sr-only')) return false;
        if (getComputedStyle(node).display === 'inline' && node.closest('p, li')) return false;
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.width < 24 || box.height < 24);
      })
      .map((node) => (node.textContent ?? node.getAttribute('aria-label') ?? '').trim()),
  );
}

test.describe('on a phone @regression', () => {
  test.use({ viewport: PHONE });

  for (const path of ['/', '/pricing/', '/industries/hotels/', '/api/', '/de/', '/ja/industries/multifamily/']) {
    test(`${path}: every link and button is at least 24 px, and nothing scrolls sideways`, async ({ page }) => {
      await page.goto(path);
      expect(await smallTargets(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    });
  }

  test('the chat button is a round icon in the reader’s language, and the footer’s last line stays clear of it', async ({ page }) => {
    await page.goto('/de/');
    const button = page.getByRole('button', { name: 'Fragen zu Pactlab' });
    await expect(button).toBeVisible();
    const buttonBox = await box(button);
    expect(buttonBox.width).toBeLessThanOrEqual(56);
    const legal = page.getByRole('navigation', { name: /recht|legal/i }).getByRole('link').last();
    await legal.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = await box(legal);
    const clear = await box(button);
    const overlaps = last.x + last.width > clear.x && last.y + last.height > clear.y;
    expect(overlaps).toBe(false);
  });
});

test('a missing page offers the five main pages @smoke', async ({ page }) => {
  const response = await page.goto('/no-such-page/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  const main = page.getByRole('navigation', { name: 'Main pages' });
  for (const name of ['Product', 'Industries', 'Pricing', 'Security', 'Sample deals']) await expect(main.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible();
  await main.getByRole('link', { name: /^Pricing/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Priced per deal. Unlimited users.' })).toBeVisible();
});

test('Pricing quotes the price book, not a typed price @smoke', async ({ page }) => {
  await page.goto('/pricing/');
  await expect(page.getByText('$5,000', { exact: true })).toBeVisible();
  await expect(page.getByText('A $100M deal: $32,500 in all')).toBeVisible();
  await expect(page.getByText('$2,500', { exact: true })).toHaveCount(1); // the SSO add-on's setup fee only
  const offers = await page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) => JSON.parse(script.textContent ?? '{}')).find((data) => data['@type'] === 'OfferCatalog'),
  );
  expect(offers.itemListElement.find((offer: { name: string }) => offer.name === 'Pact (US)')).toMatchObject({ price: '5000', priceCurrency: 'USD' });
});

test.describe('the speed budget, in the lab, on a phone @regression', () => {
  test.use({ viewport: PHONE });
  for (const path of WEB_VITALS_PAGES) {
    test(`${path}: layout shift and largest paint within budget`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'load' });
      const vitals = await page.evaluate(
        () =>
          new Promise<{ lcp: number; cls: number }>((done) => {
            let lcp = 0;
            let cls = 0;
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) lcp = entry.startTime;
            }).observe({ type: 'largest-contentful-paint', buffered: true });
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!entry.hadRecentInput) cls += entry.value;
            }).observe({ type: 'layout-shift', buffered: true });
            // Two frames after load: what was going to paint or shift has.
            requestAnimationFrame(() => requestAnimationFrame(() => done({ lcp, cls })));
          }),
      );
      expect(vitals.lcp).toBeLessThan(WEB_VITALS_BUDGET.lcpMs);
      expect(vitals.cls).toBeLessThan(WEB_VITALS_BUDGET.cls);
    });
  }
});

test.describe('colour contrast, by axe (WCAG 2 AA) @regression', () => {
  for (const viewport of [PHONE, { width: 1440, height: 900 }]) {
    test.describe(`at ${viewport.width} px`, () => {
      test.use({ viewport });
      for (const path of ['/', '/pricing/', '/industries/', '/industries/hotels/', '/product/', '/api/', '/security/', '/try/', '/de/', '/fr/faq/', '/ja/industries/software-saas/', '/no-such-page/']) {
        test(path, async ({ page }) => {
          await page.goto(path);
          // Contrast is read on what settles: a slide fading in (600 ms) blends its colours while it moves.
          await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0);
          const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
          const failures = results.violations.flatMap((violation) => violation.nodes.map((node) => `${node.target.join(' ')}: ${node.any[0]?.message ?? violation.help}`));
          expect(failures).toEqual([]);
        });
      }
    });
  }
});

test.describe('navigation and moved pages (T-214b) @smoke', () => {
  test('the top bar has five sections, Log in and one Book a demo button; Resources opens a menu', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const bar = page.getByRole('navigation', { name: 'Primary' });
    for (const name of ['Pricing', 'Security']) await expect(bar.getByRole('link', { name, exact: true })).toBeVisible();
    for (const name of ['Product', 'Industries', 'Resources']) await expect(bar.getByText(name, { exact: true }).first()).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Book a demo', exact: true })).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Sign up', exact: true })).toHaveCount(0);
    await bar.getByText('Resources', { exact: true }).first().click();
    await bar.getByRole('link', { name: /^Sample deals/ }).click();
    await expect(page).toHaveURL('/try/');
  });

  test('the footer is in five groups', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    for (const name of ['Product', 'Industries', 'Company', 'Resources', 'Legal']) await expect(footer.getByRole('navigation', { name, exact: true })).toBeVisible();
  });

  for (const { from, to, heading } of [
    { from: '/how-it-works/', to: '/product/', heading: 'How Pactlab works' },
    { from: '/trust/', to: '/security/', heading: 'Built for confidential deals' },
    { from: '/pilot/', to: '/demo/', heading: 'See your next deal in Pactlab.' },
    { from: '/about/vision/', to: '/about/', heading: 'An excellent business, at the right price. Then keep what you paid for.' },
    { from: '/de/how-it-works/', to: '/de/product/', heading: 'So funktioniert Pactlab' },
  ]) {
    test(`${from} moves permanently to ${to}`, async ({ page }) => {
      const response = await page.request.get(from, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(response.headers()['location']).toBe(to);
      await page.goto(from);
      await expect(page).toHaveURL(to);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    });
  }
});
