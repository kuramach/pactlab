import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { demoFile, startPact } from '../support/deals';
import { API_ORIGIN, MAIL_DIR, REPO, serverEnv } from '../support/env';
import { importPackExtract } from '../support/imports';
import { LEAD, REVIEWER, signIn } from '../support/login';
import { latestCode } from '../support/mail';
import { settle, shoot, visit, writeManifest } from './camera';

/**
 * The UX review walk (T-213): every screen we can reach on synthetic data, as each role, photographed
 * by ./camera.ts. Re-run it before and after a UX slice and compare the folders. It changes nothing
 * outside its own e2e database; every pact it starts is synthetic.
 */

const SEED_PACT = '01900000-0000-7000-8000-00000000c003';

/** `UX_ONLY=rinse,operator` re-runs only those steps (sign-in always runs); the rest of the folder stays. */
const ONLY = (process.env['UX_ONLY'] ?? '').split(',').map((name) => name.trim()).filter(Boolean);

/** Run one step; a failure is noted and the walk goes on, so one broken screen never hides the rest. */
async function step(name: string, run: () => Promise<void>): Promise<void> {
  if (ONLY.length > 0 && !ONLY.includes(name)) return;
  try {
    await run();
  } catch (error) {
    process.stderr.write(`[ux-review] ${name} skipped: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}\n`);
  }
}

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

/** Every section of a pact this viewer is offered: each top tab, then the sections under it. */
async function pactSections(page: Page, dealId: string): Promise<string[]> {
  const base = `/deals/${dealId}`;
  const own = (href: string | null): href is string => href !== null && (href === base || new RegExp(`^${base}/[a-z-]+$`).test(href));
  await page.goto(base);
  await settle(page);
  const tabs = (await page.getByRole('navigation').locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href')))).filter(own);
  const sections = new Set<string>([base, ...tabs]);
  for (const tab of tabs) {
    await page.goto(tab);
    await settle(page);
    for (const href of (await page.getByRole('navigation').locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href')))).filter(own)) sections.add(href);
  }
  return [...sections];
}

/** Photograph every section of a pact as one role. */
async function walkPact(page: Page, role: string, dealId: string, label: string): Promise<void> {
  for (const path of await pactSections(page, dealId)) {
    const section = path.split('/')[3] ?? 'overview';
    await visit(page, role, `${label} ${section}`, path);
  }
}

/** A signed-out browser of its own. */
async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, timezoneId: 'UTC', locale: 'en-US' });
  return context.newPage();
}

/** Accept an emailed invitation as a new person, through the real sign-up. */
async function joinAs(browser: Browser, link: string, address: string, name: string, company: string): Promise<Page> {
  const guest = await freshPage(browser);
  await guest.goto(link);
  await shoot(guest, 'signed-out', `invitation ${name}`, { reload: false });
  const signup = Date.now() - 1_000;
  await guest.getByLabel('Your name').fill(name);
  await guest.getByLabel('Your company').fill(company);
  await guest.getByRole('button', { name: 'Create account', exact: true }).click();
  await guest.getByLabel('6-digit code').fill(await latestCode(address, signup));
  await guest.getByRole('button', { name: 'Create account and join' }).click();
  await expect(guest).not.toHaveURL(/\/invite\//);
  return guest;
}

test('UX review: every screen, every role we can reach', async ({ page, browser }) => {
  // Signed out: the first impression.
  await step('signed-out', async () => {
    const out = await freshPage(browser);
    await visit(out, 'signed-out', 'login', '/login');
    await visit(out, 'signed-out', 'login re-auth', '/login?reauth=1');
    await visit(out, 'signed-out', 'signup', '/signup');
    await visit(out, 'signed-out', 'invite expired or unknown', `/invite/${'x'.repeat(43)}`);
    await visit(out, 'signed-out', 'listing not found', '/listings/pl-unknown000');
    await visit(out, 'signed-out', 'demo link unknown', `/demo/${'x'.repeat(43)}`);
    await visit(out, 'signed-out', 'help assistant', '/assistant');
    await visit(out, 'signed-out', 'page not found', '/no-such-page');
    // The code step of sign-in.
    await out.goto('/login');
    await out.getByLabel('Email', { exact: true }).fill(LEAD);
    await out.getByRole('button', { name: 'Email me a sign-in code' }).click();
    await expect(out.getByLabel('6-digit code')).toBeVisible();
    await shoot(out, 'signed-out', 'login code step', { reload: false });
    await out.context().close();
  });

  await signIn(page, LEAD);
  const lead = 'deal-lead';

  // The deal lead's shell: everything outside a pact.
  await step('lead shell', async () => {
    for (const [title, path] of [
      ['home', '/'],
      ['my pacts', '/deals'],
      ['start a pact step 1', '/pacts/new'],
      ['comparables', '/comparables'],
      ['reports', '/reports'],
      ['audit', '/audit'],
      ['notifications', '/notifications'],
      ['settings', '/settings'],
      ['settings preferences', '/settings/preferences'],
      ['settings security', '/settings/security'],
      ['settings help', '/settings/help'],
      ['settings organization', '/settings/organization'],
      ['settings billing', '/settings/billing'],
      ['settings profile', '/settings/profile'],
      ['settings notifications', '/settings/notifications'],
      ['settings controls', '/settings/controls'],
      ['settings deal criticals', '/settings/criticals'],
      ['settings document sources', '/settings/document-sources'],
      ['settings verified sources', '/settings/verified-sources'],
      ['settings bug reports', '/settings/bug-reports'],
      ['settings feature requests', '/settings/feature-requests'],
      ['developers api', '/developers/api'],
      ['developers mcp', '/developers/mcp'],
      ['partner portal', '/reseller'],
      ['design system', '/design-system'],
      ['pact not found', `/deals/${randomUUID()}`],
    ] as const) {
      await visit(page, lead, title, path);
    }
  });

  // The wizard, step by step.
  await step('wizard', async () => {
    await page.goto('/pacts/new');
    await page.getByLabel('Pact name').fill('UX review pact (synthetic)');
    await page.getByRole('button', { name: 'Next' }).click();
    await shoot(page, lead, 'start a pact step 2 buyer', { reload: false });
    await page.getByLabel('Legal or trading name').fill('UX Buyer (synthetic)');
    await page.getByRole('radio', { name: 'Private' }).check();
    await page.getByRole('button', { name: 'Next' }).click();
    await shoot(page, lead, 'start a pact step 3 seller', { reload: false });
  });

  // The seeded pact as Charlie's deal lead.
  await step('seed pact', () => walkPact(page, lead, SEED_PACT, 'seed pact'));

  // A brand-new pact: every empty state.
  let empty = '';
  await step('empty pact', async () => {
    empty = await startPact(page, 'Software & SaaS');
    await shoot(page, lead, 'new pact first landing', { reload: false });
    await walkPact(page, lead, empty, 'empty saas pact');
  });

  // A pact with evidence: a hotel with its STR benchmark and operating history imported.
  let hotel = '';
  await step('hotel pact', async () => {
    hotel = await startPact(page, 'Hotels & hospitality');
    await importPackExtract(page, hotel, 'STR benchmark', demoFile('hotels', 'USD', 'str-benchmark.csv'), 12);
    await importPackExtract(page, hotel, 'Operating history', demoFile('hotels', 'USD', 'operating-history.csv'), 69);
    await walkPact(page, lead, hotel, 'hotel pact');
    await page.goto(`/deals/${hotel}/findings`);
    const detail = await page.getByRole('link', { name: 'RevPAR trailing the competitive set' }).first().getAttribute('href');
    if (detail) await visit(page, lead, 'hotel pact finding detail', detail);
    await page.goto(`/deals/${hotel}/sources`);
    await page.getByRole('link', { name: 'Upload operating history', exact: true }).click();
    await settle(page);
    await shoot(page, lead, 'hotel pact import upload step');
    // Uploaded and not yet confirmed: Review lists it among the imports waiting for a person (T-213g2).
    await page.locator('input[type="file"]').setInputFiles(demoFile('hotels', 'USD', 'operating-history.csv'));
    await page.getByRole('button', { name: 'Upload and map columns' }).click();
    await expect(page.getByText('2. Map columns to the operating history')).toBeVisible();
    await visit(page, lead, 'hotel pact review waiting import', `/deals/${hotel}/documents`);
  });

  // The seller, invited into the empty buyer-led pact as a guest.
  await step('seller guest', async () => {
    const seller = `ux-seller-${Date.now()}@gmail.com`;
    await page.goto(`/deals/${empty}/team`);
    const sent = Date.now() - 1_000;
    await page.getByLabel('Email').fill(seller);
    await page.getByLabel('Side and role').selectOption('SELLER:TARGET_CONTRIBUTOR');
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByText('Invitation sent.')).toBeVisible();
    const guest = await joinAs(browser, await inviteLink(seller, sent), seller, 'Sam Seller', 'Loopwise (synthetic)');
    await visit(guest, 'seller-guest', 'home', '/');
    await visit(guest, 'seller-guest', 'my pacts', '/deals');
    await walkPact(guest, 'seller-guest', empty, 'pact');
    await visit(guest, 'seller-guest', 'valuation refused', `/deals/${empty}/valuation`);
    // Settings without an organization of their own (T-213i): You's four short pages.
    for (const [title, path] of [['settings', '/settings'], ['settings preferences', '/settings/preferences'], ['settings security', '/settings/security'], ['settings help', '/settings/help']] as const) await visit(guest, 'seller-guest', title, path);
    await guest.context().close();
  });

  // A seller-led sale, and a bidder before and after the NDA.
  await step('seller-led sale', async () => {
    const tag = randomUUID().slice(0, 8);
    await page.goto('/pacts/new');
    await page.getByRole('radio', { name: /We are selling/ }).check();
    await page.getByLabel('Pact name').fill(`UX Sale ${tag}`);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByLabel('Legal or trading name').fill(`UX Seller ${tag} (synthetic)`);
    await page.getByRole('radio', { name: 'Private' }).check();
    await page.getByRole('radio', { name: /^Software & SaaS/ }).check();
    await page.getByRole('button', { name: 'Next' }).click();
    // The pack offers a lens, so the wizard has a Lenses step (T-218); the defaults stand.
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('radio', { name: 'Not known yet' }).check();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Start a Pact' }).click();
    await expect(page).toHaveURL(/\/deals\/[0-9a-f-]{36}\/bidders$/);
    const sale = /\/deals\/([0-9a-f-]{36})\//.exec(page.url())?.[1] ?? '';
    await page.getByLabel(/Shared summary/).fill('Workflow software for logistics firms (synthetic). ARR 7.6m.');
    await page.getByLabel(/^NDA/).fill('Mutual NDA (synthetic): keep everything confidential.');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Saved\. Bidders see the shared view/)).toBeVisible();
    await page.getByLabel('Bidding firm').fill('Harbor Capital (synthetic)');
    await page.getByRole('button', { name: 'Add bidder' }).click();
    await expect(page.getByText('Bidder added.')).toBeVisible();
    const bidder = `ux-bidder-${Date.now()}@gmail.com`;
    const sent = Date.now() - 1_000;
    await page.getByLabel('Invite someone from Harbor Capital (synthetic)').fill(bidder);
    await page.getByRole('button', { name: 'Invite', exact: true }).click();
    await expect(page.getByText(/Invitation sent/)).toBeVisible();
    await walkPact(page, 'seller-led-seller', sale, 'sale');

    const guest = await joinAs(browser, await inviteLink(bidder, sent), bidder, 'Blair Bidder', 'Harbor Capital (synthetic)');
    await settle(guest);
    await shoot(guest, 'bidder', 'bid before NDA');
    await guest.getByRole('button', { name: 'I accept the NDA' }).click();
    await expect(guest.getByText(/Workflow software for logistics/)).toBeVisible();
    await shoot(guest, 'bidder', 'bid after NDA');
    await visit(guest, 'bidder', 'home', '/');
    await visit(guest, 'bidder', 'sellers side refused', `/deals/${sale}/bidders`);
    await guest.context().close();
  });

  // The reviewer: the second person on Charlie's pacts.
  await step('reviewer', async () => {
    const reviewer = await freshPage(browser);
    await signIn(reviewer, REVIEWER);
    await visit(reviewer, 'reviewer', 'home', '/');
    await visit(reviewer, 'reviewer', 'my pacts', '/deals');
    if (hotel) await visit(reviewer, 'reviewer', 'hotel pact findings', `/deals/${hotel}/findings`);
    await reviewer.context().close();
  });

  // The operator console: Charlie's lead made a platform operator for the rest of the walk.
  await step('operator', async () => {
    const result = spawnSync('pnpm', ['--silent', 'ops:operator', LEAD], { cwd: REPO, env: serverEnv(), encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`ops:operator failed: ${result.stderr}`);
    for (const tab of ['approvals', 'organizations', 'users', 'health', 'audit', 'bugs', 'requests', 'resellers', 'leads', 'promo', 'pricing', 'demos', 'cost', 'models']) {
      await visit(page, 'operator', `console ${tab}`, `/admin?tab=${tab}`);
    }
  });

  // Rinse, the seller's desktop bench: the real window and engine, with the desktop shell stood in for.
  await step('rinse', async () => {
    const desktop = resolve(REPO, 'apps/desktop');
    const built = spawnSync('pnpm', ['build:renderer'], { cwd: desktop, encoding: 'utf8' });
    if (built.status !== 0) throw new Error(`build:renderer failed: ${built.stderr}`);
    const engine = spawn('pnpm', ['exec', 'tsx', 'src/engine/sidecar-main.ts'], {
      cwd: desktop,
      env: { ...process.env, PACTLAB_RINSE_DATA: mkdtempSync(join(tmpdir(), 'rinse-ux-')), PACTLAB_ORIGIN: API_ORIGIN },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    // Served over http: browsers refuse module scripts from file://.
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
    try {
      const rinse = await freshPage(browser);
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
      await settle(rinse);
      // The engine (tsx) takes a moment to start; the window says so until it answers.
      await expect(rinse.getByText(/Starting Pactlab Rinse/)).toHaveCount(0, { timeout: 60_000 });
      await shoot(rinse, 'rinse', 'first open signed out', { reload: false });
      await rinse.context().close();
    } finally {
      engine.kill();
      server.close();
    }
  });

  writeManifest();
});
