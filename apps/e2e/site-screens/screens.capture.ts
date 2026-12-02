import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { demoFile, startPact, type Seller } from '../support/deals';
import { API_ORIGIN, MAIL_DIR, REPO } from '../support/env';
import { importPackExtract } from '../support/imports';
import { latestCode } from '../support/mail';
import { frame, signInOnce, writeRawShot } from './frame';

/**
 * The site's product screens (T-214h): each one a real screen of the app on synthetic data, set up through the
 * app as a person would, then framed in every language by ./frame.ts. The ids are the site's (apps/site/lib/screens.ts);
 * a screen the site uses must come from here. `SCREENS_ONLY=hotel,rinse` re-runs only those steps; the rest of the
 * folder stays as it was.
 */
const ONLY = (process.env['SCREENS_ONLY'] ?? '').split(',').map((name) => name.trim()).filter(Boolean);
const failures: string[] = [];

let current: Page | null = null;

/** A step that takes longer than this is stopped and reported, so one stuck screen never holds up the rest. */
const STEP_LIMIT = 6 * 60_000;

async function step(name: string, run: () => Promise<void>): Promise<void> {
  if (ONLY.length > 0 && !ONLY.includes(name)) return;
  process.stderr.write(`[site-screens] ${name}…\n`);
  try {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([run(), new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error(`took longer than ${STEP_LIMIT / 60_000} minutes`)), STEP_LIMIT)))]).finally(() => clearTimeout(timer));
  } catch (error) {
    if (process.env['SCREENS_DEBUG'] && current) await current.screenshot({ path: `${process.env['SCREENS_DEBUG']}/${name}.png`, fullPage: true }).catch(() => undefined);
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    failures.push(`${name}: ${reason}`);
    process.stderr.write(`[site-screens] ${name} skipped: ${reason}\n`);
  }
}

const main = (page: Page) => page.locator('main');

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
    }, { timeout: 15_000 })
    .toBe(true);
  return new URL(link).pathname;
}

async function joinAs(browser: Browser, link: string, address: string, name: string, company: string): Promise<Page> {
  const guest = await freshPage(browser);
  await guest.goto(link);
  const signup = Date.now() - 1_000;
  await guest.getByLabel('Your name').fill(name);
  await guest.getByLabel('Your company').fill(company);
  await guest.getByRole('button', { name: 'Create account', exact: true }).click();
  await guest.getByLabel('6-digit code').fill(await latestCode(address, signup));
  await guest.getByRole('button', { name: 'Create account and join' }).click();
  await expect(guest).not.toHaveURL(/\/invite\//);
  return guest;
}

async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, timezoneId: 'UTC', locale: 'en-US' });
  return context.newPage();
}

/** A seller-led sale of this seller type: the seller's own side holds the pact, so it may connect its own systems. */
async function startSale(page: Page, seller: Seller): Promise<string> {
  const tag = randomUUID().slice(0, 8);
  await page.goto('/pacts/new');
  await page.getByRole('radio', { name: /We are selling/ }).check();
  await page.getByLabel('Pact name').fill(`Sale ${tag} (synthetic)`);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Legal or trading name').fill(`Seller ${tag} (synthetic)`);
  await page.getByRole('radio', { name: 'Private' }).check();
  await page.getByRole('radio', { name: new RegExp(`^${seller.replace(/[&]/g, '\\$&')}(?! syndication)`, 'i') }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('radio', { name: 'Not known yet' }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start a Pact' }).click();
  await expect(page).toHaveURL(/\/deals\/[0-9a-f-]{36}\/bidders$/);
  return /\/deals\/([0-9a-f-]{36})\//.exec(page.url())?.[1] ?? '';
}

/** Call the API as the signed-in person: the web app's session token is the API's bearer token. */
async function api(page: Page, method: 'GET' | 'POST', path: string): Promise<unknown> {
  const token = (await page.context().cookies()).find((cookie) => cookie.name === 'pactlab_session')?.value ?? '';
  const response = await page.request.fetch(`${API_ORIGIN}${path}`, { timeout: 90_000, method, headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID(), 'content-type': 'application/json' }, data: method === 'POST' ? {} : undefined });
  if (!response.ok()) throw new Error(`${method} ${path}: ${response.status()} ${(await response.text()).slice(0, 200)}`);
  return response.json();
}



/**
 * Each industry's extracts, read into the industry's own figures, in the order the demo's README imports them (the
 * hotel and multifamily screens are taken above; Software & SaaS reads a billing export, below).
 */
const INDUSTRY_IMPORTS: readonly (readonly [string, Seller, readonly (readonly [string, string])[]])[] = [
  ['fintech', 'Fintech', [['Processor volume', 'processor-volume.csv']]],
  ['healthcare', 'Healthcare & health tech', [['Claims summary', 'claims-summary.csv']]],
  ['small-clinics', 'Small clinics', [['Patient volume', 'patient-volume.csv']]],
  ['hospitals', 'Hospitals', [['Census', 'census.csv']]],
  ['commercial-property', 'Commercial property', [['Commercial rent roll', 'rent-roll.csv']]],
  ['telecom-media', 'Telecom & media', [['Subscribers by month', 'subscribers-by-month.csv']]],
  ['professional-services', 'Professional services', [['Timesheets summary', 'timesheets-summary.csv']]],
  ['pharma-biotech', 'Pharma & biotech', [['Patent schedule', 'patent-schedule.csv']]],
  ['ecommerce-dtc', 'E-commerce & DTC', [['Orders by channel', 'channel-orders.csv']]],
  ['music-rights', 'Music rights', [['Works register', 'works-register.csv'], ['Writer splits', 'writer-splits.csv'], ['Chain of title', 'chain-of-title.csv'], ['Royalty statements', 'royalty-statements.csv']]],
  ['energy-generation', 'Energy generation & rights', [['Plant register', 'plant-register.csv'], ['Interest register', 'interest-register.csv'], ['Lease schedule', 'lease-schedule.csv'], ['Production history', 'production-history.csv'], ['Liability schedule', 'liability-schedule.csv']]],
  ['startup-spv', 'Startup equity SPV', [['Cap table', 'cap-table.csv'], ['Monthly financials', 'monthly-financials.csv']]],
];

/** A demo extract's data rows: its lines, less the header. */
const rowsOf = (path: string) => readFileSync(path, 'utf8').trim().split('\n').length - 1;

/** The industry screen's frame: the pack's figures on Finances, with the first of them. */
const industryFrame = (slug: string, pact: string) => ({
  id: `industry-${slug}`,
  path: `/deals/${pact}/finances`,
  focus: (p: Page) => main(p).locator('h3').first(),
  callouts: [(p: Page) => main(p).locator('h3').first(), (p: Page) => main(p).locator('h3').first().locator('xpath=following::*[contains(@class,"grid")][1]/*[1]')],
});

test('site screens: the product, framed in every language', async ({ page, browser }) => {
  current = page;
  await signInOnce(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  // The one-time passkey offer sits above every page until it is answered.
  await page.goto('/');
  // The one-time prompts (a passkey, the brand kit) are answered so they sit above no screen.
  for (let i = 0; i < 3; i += 1) {
    const notNow = page.getByRole('button', { name: 'Not now' }).first();
    if (!(await notNow.isVisible())) break;
    await notNow.click();
    await page.waitForLoadState('load');
  }

  // A hotel with its STR benchmark and operating history: a finding, its evidence, the price.
  let hotel = '';
  await step('hotel', async () => {
    hotel = await startPact(page, 'Hotels & hospitality');
    await importPackExtract(page, hotel, 'STR benchmark', demoFile('hotels', 'USD', 'str-benchmark.csv'), 12);
    await importPackExtract(page, hotel, 'Operating history', demoFile('hotels', 'USD', 'operating-history.csv'), 69);
    await page.goto(`/deals/${hotel}/findings`);
    const detail = (await page.getByRole('link', { name: 'RevPAR trailing the competitive set' }).first().getAttribute('href')) ?? '';
    await frame(browser, page, {
      id: 'finding-citation',
      path: detail,
      focus: (p) => main(p).locator('h2').first(),
      offset: { y: -44 },
      callouts: [(p) => main(p).locator('h2').first(), (p) => main(p).locator('#evidence a').first(), (p) => main(p).locator('h2').first().locator('xpath=preceding-sibling::div[1]/*[last()]')],
    });
    await page.goto(detail);
    const evidence = (await main(page).locator('#evidence a').first().getAttribute('href')) ?? '';
    process.stderr.write(`[site-screens] hotel ${hotel} evidence ${evidence}\n`);
    await frame(browser, page, {
      id: 'evidence-trail',
      path: evidence,
      focus: (p) => main(p).locator('h3').first(),
      callouts: [(p) => main(p).locator('h3').first().locator('xpath=following::li[1]'), (p) => main(p).locator('h3').first().locator('xpath=following::li[4]'), (p) => main(p).locator('h3').first().locator('xpath=following::li[5]')],
    });
    await frame(browser, page, {
      id: 'industry-hotels',
      path: `/deals/${hotel}/finances`,
      focus: (p) => main(p).locator('h3').first(),
      callouts: [(p) => main(p).locator('h3').first(), (p) => main(p).locator('h3').first().locator('xpath=following::*[contains(@class,"grid")][1]/*[1]')],
    });
  });

  // The price: a scenario on the hotel, run, with its bridge.
  await step('valuation', async () => {
    await page.goto(`/deals/${hotel}/valuation/new`);
    await page.getByLabel('Scenario name').fill('Base case (synthetic)');
    await page.getByText('NOI ÷ cap rate', { exact: true }).click();
    await page.locator('input[name="noi"]').fill('4200000');
    await page.locator('input[name="capRate"]').fill('7.25');
    await page.locator('input[name="cash"]').fill('650000');
    await page.locator('input[name="debt"]').fill('2100000');
    await page.getByRole('button', { name: 'Create scenario' }).click();
    await page.getByRole('button', { name: 'Run', exact: true }).first().click();
    await expect(main(page).getByText('Purchase-price bridge').first()).toBeVisible();
    const scenario = `/deals/${hotel}/valuation`;
    await frame(browser, page, {
      id: 'valuation-bridge',
      path: scenario,
      focus: (p) => main(p).locator('h3', { hasText: 'Purchase-price bridge' }),
      offset: { y: -60 },
      callouts: [(p) => main(p).locator('h3', { hasText: 'Purchase-price bridge' }), (p) => main(p).locator('h3', { hasText: 'Purchase-price bridge' }).locator('xpath=following::*[name()="svg"][1]')],
    });
    await frame(browser, page, {
      id: 'excel-export',
      path: scenario,
      focus: (p) => main(p).getByRole('link', { name: 'Export to Excel' }),
      offset: { x: -480 },
      callouts: [(p) => main(p).getByRole('link', { name: 'Export to Excel' })],
    });
  });

  // The confirmation pass before close.
  await step('confirmation', async () => {
    await page.goto(`/deals/${hotel}/confirmation`);
    await page.getByRole('button', { name: 'Run the confirmation pass' }).click();
    await expect(main(page).getByText('Material figures').first()).toBeVisible();
    await frame(browser, page, {
      id: 'confirmation-pass',
      path: `/deals/${hotel}/confirmation`,
      focus: (p) => main(p).getByText('Material figures').first(),
      callouts: [(p) => main(p).getByText('Material figures').first(), (p) => main(p).getByText('Closing checklist').first()],
    });
  });

  // The seller's own books, read straight from its accounting system: the cooked twin, and what forensics drafts.
  await step('verified', async () => {
    const sale = await startSale(page, 'Software & SaaS');
    await page.goto(`/deals/${sale}/sources/verified`);
    await page.getByRole('button', { name: 'Connect Northwind (cooked books)' }).click();
    await expect(page.getByText('Connected. Pactlab pulled the records from QuickBooks.')).toBeVisible({ timeout: 60_000 });
    await frame(browser, page, {
      id: 'trust-badge',
      path: `/deals/${sale}/sources/verified`,
      focus: (p) => main(p).getByText(/^Level 4/).first(),
      offset: { y: -80, x: -40 },
      callouts: [(p) => main(p).getByText(/^Level 4/).first(), (p) => main(p).getByText('Where the data came from').first()],
    });
  });

  // A multifamily buyer-led pact: the seller (a guest) connects its property-management system; the buyer sees the
  // rent roll stage by stage, pulled server to server (level 4), and what forensics drafts from it.
  await step('rent-roll', async () => {
    const pact = await startPact(page, 'Multifamily');
    const seller = `site-seller-${Date.now()}@gmail.com`;
    await page.goto(`/deals/${pact}/team`);
    const sent = Date.now() - 1_000;
    await page.getByLabel('Email').fill(seller);
    await page.getByLabel('Side and role').selectOption('SELLER:TARGET_CONTRIBUTOR');
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByText('Invitation sent.')).toBeVisible();
    process.stderr.write('[site-screens] rent-roll: seller invited\n');
    const guest = await joinAs(browser, await inviteLink(seller, sent), seller, 'Sam Seller', 'Briarwood Holdings (synthetic)');
    try {
      process.stderr.write('[site-screens] rent-roll: seller signed up\n');
      current = guest;
      await guest.goto(`/deals/${pact}/sources/verified`);
      // One pull at a time: the books first, read in full before the rent roll is connected.
      await guest.getByRole('button', { name: 'Connect Northwind (cooked books)' }).click();
      await expect(guest.getByText('Connected. Pactlab pulled the records from QuickBooks.')).toBeVisible({ timeout: 60_000 });
      await expect
        .poll(async () => {
          await page.goto(`/deals/${pact}/sources/verified`);
          return main(page).locator('h3', { hasText: 'Staged view' }).count();
        }, { timeout: 180_000, intervals: [5_000] })
        .toBe(1);
      await guest.goto(`/deals/${pact}/sources/verified`);
      await guest.getByRole('button', { name: 'Connect Briarwood (planted defects)' }).click();
      await expect(main(guest).locator('h3', { hasText: 'Buildium (verified source)' })).toBeVisible({ timeout: 120_000 });
      const sources = (await api(page, 'GET', `/v1/deals/${pact}/verified-sources`)) as { items: { id: string; provider: string }[] };
      const books = sources.items.find((item) => item.provider === 'quickbooks')?.id;
      if (!books) throw new Error('the books should be connected');
      await api(page, 'POST', `/v1/deals/${pact}/verified-sources/${books}/forensics`);
      process.stderr.write('[site-screens] rent-roll: forensics run\n');
      const verified = `/deals/${pact}/sources/verified`;
      await frame(browser, page, {
        id: 'rent-roll',
        path: verified,
        focus: (p) => main(p).locator('h3', { hasText: 'Buildium (verified source)' }),
        callouts: [(p) => main(p).locator('h3', { hasText: 'Buildium (verified source)' }).getByText(/^Level 4/), (p) => main(p).locator('h3', { hasText: 'Buildium (verified source)' }).locator('xpath=following::*[starts-with(normalize-space(.), "Last pull")][1]')],
      });
      const staged = `${verified}?source=${books}`;
      // The first staged view after a pull can take a while to assemble.
      await page.goto(staged);
      await expect(main(page).locator('h3', { hasText: 'Staged view' })).toBeVisible({ timeout: 120_000 });
      await frame(browser, page, {
        id: 'disclosure-before-nda',
        path: staged,
        focus: (p) => main(p).locator('h3', { hasText: 'Staged view' }),
        callouts: [(p) => main(p).locator('h3', { hasText: 'Staged view' }), (p) => main(p).locator('h2', { hasText: 'Revenue by year' })],
      });
      await frame(browser, page, {
        id: 'forensics',
        path: `/deals/${pact}/findings`,
        focus: (p) => main(p).locator('a[id^="finding-title-"]').first(),
        offset: { y: -60, x: -40 },
        callouts: [(p) => main(p).locator('a[id^="finding-title-"]').nth(0), (p) => main(p).locator('a[id^="finding-title-"]').nth(1)],
      });
      await guest.goto(staged);
      await guest.getByLabel('Signed on').fill('2026-11-20');
      await guest.getByRole('button', { name: 'Record the NDA' }).click();
      await expect(guest.getByText(/NDA recorded/)).toBeVisible();
      await frame(browser, page, {
        id: 'disclosure-after-nda',
        path: staged,
        focus: (p) => main(p).locator('h3', { hasText: 'Staged view' }),
        callouts: [(p) => main(p).locator('h3', { hasText: 'Staged view' }), (p) => main(p).locator('h2', { hasText: 'Customers' }).last()],
      });
    } finally {
      current = page;
      await guest.context().close();
    }
  });

  // Rinse, the seller's desktop bench: the real window and engine, with the desktop shell stood in for (as T-213's walk).
  // The window is English only (December 2026), so every language shows the English window.
  await step('rinse', async () => {
    const desktop = resolve(REPO, 'apps/desktop');
    const built = spawnSync('pnpm', ['build:renderer'], { cwd: desktop, encoding: 'utf8' });
    if (built.status !== 0) throw new Error(`build:renderer failed: ${built.stderr}`);
    const engine = spawn('pnpm', ['exec', 'tsx', 'src/engine/sidecar-main.ts'], {
      cwd: desktop,
      env: { ...process.env, PACTLAB_RINSE_DATA: mkdtempSync(join(tmpdir(), 'rinse-site-')), PACTLAB_ORIGIN: API_ORIGIN },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const dist = join(desktop, 'dist');
    const server = createServer((request, response) => {
      const name = (request.url ?? '/').split('?')[0] === '/' ? 'index.html' : (request.url ?? '').split('?')[0]?.replace(/^\/+/, '') ?? '';
      const types: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
      try {
        response.writeHead(200, { 'content-type': types[name.split('.').pop() ?? ''] ?? 'application/octet-stream' });
        response.end(readFileSync(join(dist, name.replace(/\.\./g, ''))));
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce' });
    try {
      const rinse = await context.newPage();
      await rinse.exposeFunction('__rinseWrite', (line: string) => void engine.stdin.write(line.endsWith('\n') ? line : `${line}\n`));
      engine.stdout.setEncoding('utf8');
      engine.stdout.on('data', (chunk: string) => void rinse.evaluate((text) => (globalThis as unknown as { __rinseEmit: (t: string) => void }).__rinseEmit(text), chunk).catch(() => undefined));
      await rinse.addInitScript(() => {
        const listeners: ((line: string) => void)[] = [];
        const w = globalThis as unknown as Record<string, unknown>;
        w['__rinseEmit'] = (text: string) => listeners.forEach((listener) => listener(text));
        w['__TAURI__'] = {
          shell: {
            Command: { sidecar: () => ({ stdout: { on: (_: string, listener: (line: string) => void) => listeners.push(listener) }, on: () => undefined, spawn: async () => ({ write: async (line: string) => (w['__rinseWrite'] as (l: string) => Promise<void>)(line) }) }) },
            open: async () => undefined,
          },
          dialog: { open: async () => null },
          path: { resolveResource: async (path: string) => path, resourceDir: async () => '' },
        };
      });
      await rinse.goto(`${origin}/`);
      await expect(rinse.getByText(/Starting Pactlab Rinse/)).toHaveCount(0, { timeout: 60_000 });
      await rinse.evaluate('document.fonts.ready');
      const heading = await rinse.locator('h1, h2').first().boundingBox();
      const button = await rinse.getByRole('heading').nth(1).boundingBox();
      if (!heading || !button) throw new Error('the Rinse window has no heading or button');
      const x = Math.max(0, Math.round(heading.x - 72));
      const y = Math.max(0, Math.round(heading.y - 24));
      const png = await rinse.screenshot({ type: 'png', clip: { x, y, width: 800, height: 500 } });
      const at = (box: { x: number; y: number; width: number; height: number }): [number, number] => [Math.round(((box.x + Math.min(box.width, 160) / 2 - x) / 800) * 1000) / 1000, Math.round(((box.y + box.height / 2 - y) / 500) * 1000) / 1000];
      writeRawShot('rinse-window', png, [at(heading), at(button)], '(Pactlab Rinse, first open)');
    } finally {
      await context.close();
      engine.kill();
      server.close();
    }
  });

  // Software & SaaS: the demo's billing export, read through the standard invoice-line template, then its recurring
  // revenue by year (the figures card holds the years side by side, so the callout is the ARR row, not a grid).
  await step('industry-software-saas', async () => {
    const pact = await startPact(page, 'Software & SaaS');
    const path = demoFile('software-saas', 'USD', 'invoice-lines.csv');
    const rows = rowsOf(path);
    await page.goto(`/deals/${pact}/sources/upload`);
    await page.getByRole('radio', { name: /Pactlab standard template/ }).check();
    await page.locator('input[type="file"]').setInputFiles(path);
    await page.getByRole('button', { name: 'Upload and map columns' }).click();
    await page.getByRole('button', { name: 'Check every row' }).click();
    await page.getByRole('button', { name: `Import ${rows} lines` }).click();
    await expect(page.getByRole('status')).toContainText(`Invoice lines imported: ${rows} new records`, { timeout: 120_000 });
    await page.goto(`/deals/${pact}/sources`);
    await page.getByRole('link', { name: 'Upload profit and loss (P&L)', exact: true }).click({ timeout: 20_000 });
    await page.locator('input[type="file"]').setInputFiles(demoFile('software-saas', 'USD', 'pnl.csv'));
    await page.getByRole('button', { name: 'Upload and map columns' }).click();
    // The reading the AI proposed (years across the columns, each line's kind) is confirmed as it stands, as a person would.
    await page.getByRole('button', { name: 'Yes, that’s right' }).click();
    await page.getByRole('button', { name: 'Check every row' }).click();
    await page.getByRole('button', { name: /^Import \d+ rows$/ }).click();
    await expect(page.getByRole('status')).toContainText('imported', { timeout: 120_000 });
    await frame(browser, page, {
      ...industryFrame('software-saas', pact),
      callouts: [(p) => main(p).locator('h3').first(), (p) => main(p).locator('h3').first().locator('xpath=following::tr[contains(., "ARR")][1]/td[1]')],
    });
  });

  // A founder's raise: the cap table imported, the round set, two investors' offers compared through the round model.
  await step('raise-offers', async () => {
    const pact = await startPact(page, 'Venture Raise');
    const path = demoFile('venture-raise', 'USD', 'cap-table.csv');
    await importPackExtract(page, pact, 'Cap table', path, rowsOf(path));
    await page.goto(`/deals/${pact}/raise`);
    await page.getByLabel('Your ask (pre-money)').fill('10,000,000');
    await page.getByLabel('Raising').fill('2,000,000');
    await page.getByRole('button', { name: 'Save round' }).click();
    await expect(page.getByRole('status')).toContainText('Round saved.');
    for (const [name, type, preMoney, amount] of [
      ['Harborline Ventures (synthetic)', 'VC', '10000000', '2000000'],
      ['Northfield Angels (synthetic)', 'ANGEL', '8000000', '1000000'],
    ] as const) {
      await page.getByLabel('Investor (firm or fund)').fill(name);
      await page.getByLabel('Investor type').selectOption(type);
      await page.getByLabel('Pre-money (USD)').fill(preMoney);
      await page.getByLabel('Amount (USD)').fill(amount);
      await page.getByRole('button', { name: 'Record offer' }).click();
      await expect(page.getByRole('status')).toContainText('Offer recorded.');
    }
    const offers = (p: Page) => main(p).getByText('Offers side by side', { exact: true });
    await frame(browser, page, {
      id: 'raise-offers',
      path: `/deals/${pact}/raise`,
      focus: offers,
      callouts: [(p) => main(p).locator('table').first().locator('tbody tr').first().locator('td').nth(3), (p) => main(p).locator('table').first().locator('tbody tr').first().locator('td').nth(4)],
    });
  });

  // Each industry's own screen, from its synthetic demo: its extracts imported, then the figures Pactlab reads from them.
  for (const [slug, seller, files] of INDUSTRY_IMPORTS) {
    await step(`industry-${slug}`, async () => {
      const pact = await startPact(page, seller);
      for (const [label, file] of files) {
        const path = demoFile(slug, 'USD', file);
        await importPackExtract(page, pact, label, path, rowsOf(path));
      }
      await frame(browser, page, industryFrame(slug, pact));
    });
  }

  if (failures.length > 0) process.stderr.write(`[site-screens] not taken:\n  ${failures.join('\n  ')}\n`);
});
