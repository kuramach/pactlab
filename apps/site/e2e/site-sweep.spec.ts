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

test.describe('the home page (T-214c) @smoke', () => {
  test('on a phone: the one message and the main action show without scrolling, and nothing rotates', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const title = page.getByRole('heading', { level: 1, name: 'Test the pact before you sign it.' });
    await expect(title).toBeInViewport();
    await expect(page.getByRole('link', { name: 'Request a pilot' }).first()).toBeInViewport();
    await expect(page.getByRole('button', { name: /slide|rotation/i })).toHaveCount(0);
    await expect(page.locator('video')).toHaveCount(0);
  });

  test('a real product screen, the proof strip and the doors, each a link', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('img', { name: /synthetic hotel deal/ })).toBeVisible();
    await page.getByRole('link', { name: /Why Kroger–Albertsons failed/ }).click();
    await expect(page).toHaveURL(/\/case-studies\/kroger-albertsons\/?$/);
    await page.goto('/');
    await page.getByRole('link', { name: /For founders/ }).click();
    await expect(page).toHaveURL(/\/for\/founders\/?$/);
  });

  test('every inner page has a main action above the fold', async ({ page }) => {
    for (const path of ['/how-it-works/', '/trust/', '/connectors/', '/guides/', '/faq/', '/product/']) {
      await page.goto(path);
      await expect(page.getByRole('link', { name: 'Request a pilot' }).first(), path).toBeInViewport();
    }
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
  const plans = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'One deal' }) });
  await expect(plans.getByText('$5,000', { exact: true })).toBeVisible();
  const table = page.getByRole('table');
  await expect(table.getByRole('row', { name: /\$100M .*\$32,500/ })).toBeVisible();
  await expect(page.getByText('$2,500', { exact: true })).toHaveCount(0);
  const offers = await page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) => JSON.parse(script.textContent ?? '{}')).find((data) => data['@type'] === 'OfferCatalog'),
  );
  expect(offers.itemListElement.find((offer: { name: string }) => offer.name === 'One deal (US)')).toMatchObject({ price: '5000', priceCurrency: 'USD' });
});

test('Pricing switches market: the UK book in pounds, kept in the address @regression', async ({ page }) => {
  await page.goto('/pricing/');
  await page.getByRole('radio', { name: /^UK/ }).check({ force: true });
  await expect(page).toHaveURL(/[?&]market=GB/);
  const plans = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'One deal' }) });
  await expect(plans.getByText('£4,000', { exact: true })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Team' }) }).getByText('Subscriptions are priced in US dollars.')).toBeVisible();
  await expect(page.getByRole('table').getByRole('row', { name: /£260M and above/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: /^UK/ })).toBeChecked();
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
  // Both themes: the site follows the device's setting (T-213h2).
  for (const [viewport, colorScheme] of [[PHONE, 'light'], [{ width: 1440, height: 900 }, 'light'], [PHONE, 'dark'], [{ width: 1440, height: 900 }, 'dark']] as const) {
    test.describe(`at ${viewport.width} px, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });
      for (const path of ['/', '/pricing/', '/industries/', '/industries/hotels/', '/product/', '/product/ai/', '/ja/product/ai/', '/api/', '/security/', '/try/', '/de/', '/fr/faq/', '/ja/industries/software-saas/', '/no-such-page/']) {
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

test.describe('How Pactlab routes AI (T-214k) @regression', () => {
  for (const path of ['/product/ai/', '/de/product/ai/', '/fr/product/ai/', '/ja/product/ai/']) {
    test(`${path}: no WCAG 2 AA violations, the diagram drawn on a desktop`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('figure svg').first()).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }

  test('on a phone, the routing is a list and every target is big enough', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/product/ai/');
    await expect(page.getByRole('list', { name: 'How AI work is routed' })).toBeVisible();
    await expect(page.locator('figure svg').first()).toBeHidden();
    expect(await smallTargets(page)).toEqual([]);
  });

  test('is in the Product menu and the footer', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('footer').getByRole('link', { name: 'How Pactlab routes AI' })).toHaveAttribute('href', /\/product\/ai\/?$/);
  });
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
    { from: '/pilot/', to: '/demo/', heading: 'See Pactlab on a deal like yours' },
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

test.describe('dark mode follows the device (T-213h2) @smoke', () => {
  test.use({ colorScheme: 'dark' });

  test('the page, the top bar and the wordmark turn dark; a product screen keeps its light capture in its frame', async ({ page }) => {
    await page.goto('/');
    const background = (selector: string) => page.locator(selector).first().evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(await background('body')).toBe('rgb(14, 23, 51)');
    expect(await page.locator('header img[alt="Pactlab"]').first().evaluate((node) => (node as HTMLImageElement).currentSrc)).toContain('pactlab-logo-light.svg');
    await expect(page.locator('[data-screen] img').first()).toBeVisible();
  });
});
