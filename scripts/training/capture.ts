// Training visuals (T-090): every shot of a video, 1920×1080 PNG.
//   node scripts/training/capture.ts <video> [segment ...]
// Cards are drawn from the brand template (navy #081127, indigo #6978ff, Manrope). Screens are the real
// app, signed in to a synthetic demo organization through a shared-demo link (ADR 0028), never a customer's:
//   TRAINING_APP_URL         the app, e.g. https://app.stage.pactlab.ai or http://localhost:3000
//   TRAINING_DEMO_LINK       a shared-demo buyer link (Admin console -> Demos -> Share a demo), or
//   TRAINING_STORAGE_STATE   a Playwright storage state already signed in to a demo organization
//   TRAINING_PRODUCT_VERSION the release the app runs (tag or commit); recorded with the captures
// Capture is read-only: shots navigate and fill forms but never submit (videoProblems refuses write clicks).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isSyntheticPact, videoProblems, type Card, type Locator, type Segment, type Video } from '../../training/pipeline/core.ts';

const ROOT = new URL('../..', import.meta.url).pathname;
// Playwright is installed for the e2e suite; capture uses the same copy and browser.
const { chromium } = createRequire(join(ROOT, 'apps/e2e/package.json'))('@playwright/test') as typeof import('@playwright/test');
type Page = import('@playwright/test').Page;

const [id, ...only] = process.argv.slice(2);
if (!id || !/^[a-z0-9-]+$/.test(id)) {
  console.error('usage: node scripts/training/capture.ts <video> [segment ...]');
  process.exit(2);
}
const video = JSON.parse(readFileSync(join(ROOT, 'training', id, 'video.json'), 'utf8')) as Video;
const problems = videoProblems(video);
if (problems.length) {
  console.error(`${id}/video.json has problems:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
const wanted = (segment: Segment) => only.length === 0 || only.includes(segment.id);
const screens = video.segments.filter((segment) => segment.shot.kind === 'screen' && wanted(segment));
const cards = video.segments.filter((segment) => segment.shot.kind === 'card' && wanted(segment));

const VIEWPORT = { width: 1600, height: 900 };
const SCALE = 1.2; // 1600×900 CSS pixels at 1.2 = 1920×1080: app text stays legible at 1080p.
const out = (kind: 'captures' | 'cards') => {
  const dir = join(ROOT, 'training', id, kind);
  mkdirSync(dir, { recursive: true });
  return dir;
};

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const logo = readFileSync(join(ROOT, 'apps/site/public/brand/pactlab-logo-light.svg'), 'utf8');

/** One card, in the site identity. Every card in the series comes from this template. */
function cardHtml(card: Card): string {
  const items = card.items ?? [];
  const body = card.body ? `<p class="body">${escape(card.body)}</p>` : '';
  const content = {
    title: `<p class="eyebrow">${escape(card.eyebrow ?? '')}</p><h1 class="big">${escape(card.heading)}</h1>${body}`,
    statement: `<p class="eyebrow">${escape(card.eyebrow ?? '')}</p><h1>${escape(card.heading)}</h1>${body}`,
    loop: `<p class="eyebrow">${escape(card.eyebrow ?? '')}</p><h1>${escape(card.heading)}</h1><ol class="loop">${items.map((item) => `<li>${escape(item)}</li>`).join('')}</ol>`,
    steps: `<p class="eyebrow">${escape(card.eyebrow ?? '')}</p><h1>${escape(card.heading)}</h1><ol class="steps">${items.map((item) => `<li>${escape(item)}</li>`).join('')}</ol>`,
    end: `<p class="eyebrow">${escape(card.eyebrow ?? '')}</p><h1>${escape(card.heading)}</h1>${body}<p class="url">pactlab.ai/training</p>`,
  }[card.layout];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 1920px; height: 1080px; }
  body { background: radial-gradient(circle at 85% 15%, rgba(105,120,255,.28), transparent 45%), #081127; color: #fff;
    font-family: Manrope, sans-serif; padding: 120px 160px; display: flex; flex-direction: column; justify-content: center; gap: 36px; position: relative; }
  .logo { position: absolute; top: 72px; left: 160px; height: 56px; }
  .logo svg { height: 56px; width: auto; }
  .eyebrow { color: #6978ff; font-weight: 700; font-size: 30px; letter-spacing: .14em; text-transform: uppercase; }
  h1 { font-weight: 800; font-size: 84px; line-height: 1.08; letter-spacing: -.02em; max-width: 1500px; }
  h1.big { font-size: 112px; }
  .body { font-size: 40px; line-height: 1.4; color: rgba(255,255,255,.8); max-width: 1400px; }
  .url { font-size: 32px; color: #6978ff; font-weight: 700; margin-top: 24px; }
  ol { list-style: none; padding: 0; counter-reset: step; }
  .loop { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px 56px; margin-top: 24px; }
  .loop li { position: relative; border: 2px solid rgba(105,120,255,.7); border-radius: 20px; padding: 30px 34px; font-size: 38px; font-weight: 700; background: rgba(105,120,255,.08); counter-increment: step; }
  .loop li::before { content: counter(step); color: #6978ff; margin-right: 18px; }
  .loop li:not(:nth-child(3n)):not(:last-child)::after { content: '→'; position: absolute; right: -46px; top: 50%; transform: translateY(-50%); color: #6978ff; font-size: 40px; }
  .steps { display: flex; flex-direction: column; gap: 22px; margin-top: 16px; }
  .steps li { counter-increment: step; font-size: 42px; line-height: 1.3; color: rgba(255,255,255,.92); display: flex; gap: 28px; }
  .steps li::before { content: counter(step); flex: none; width: 64px; height: 64px; border-radius: 50%; background: #6978ff; color: #081127; font-weight: 800; display: grid; place-items: center; font-size: 34px; }
  </style></head><body><div class="logo">${logo}</div>${content}</body></html>`;
}

/** Manrope must be installed on this Mac (fonts.google.com/specimen/Manrope): a fallback face fails the series identity. */
async function requireManrope(page: Page) {
  await page.setContent('<p>x</p>');
  const installed = await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return false;
    const width = (font: string) => ((context.font = `700 64px ${font}`), context.measureText('Pactlab diligence 0123').width);
    return width('Manrope, monospace') !== width('monospace') && width('Manrope, serif') !== width('serif');
  });
  if (!installed) throw new Error('Manrope is not installed. Install it from fonts.google.com/specimen/Manrope, then run again.');
}

const locate = (page: Page, target: Locator) => {
  if (target.role) return page.getByRole(target.role as Parameters<Page['getByRole']>[0], target.name ? { name: target.name, exact: true } : {}).first();
  if (target.label) return page.getByLabel(target.label, { exact: true }).first();
  return page.getByText(target.text ?? '', { exact: true }).first();
};

/** An indigo outline around each callout target, drawn into the page so it is captured with the screen. */
async function drawCallouts(page: Page, segment: Segment) {
  if (segment.shot.kind !== 'screen') return;
  for (const callout of segment.shot.callouts ?? []) {
    const box = await locate(page, callout.target).boundingBox();
    if (!box) throw new Error(`${segment.id}: callout target ${JSON.stringify(callout.target)} is not on screen`);
    await page.evaluate(
      ({ box, note }) => {
        const pad = 8;
        const ring = document.createElement('div');
        ring.setAttribute('data-training-callout', '');
        Object.assign(ring.style, {
          position: 'fixed', left: `${box.x - pad}px`, top: `${box.y - pad}px`, width: `${box.width + pad * 2}px`, height: `${box.height + pad * 2}px`,
          border: '4px solid #6978ff', borderRadius: '12px', boxShadow: '0 0 0 9999px rgba(8,17,39,.18), 0 0 24px rgba(105,120,255,.55)', zIndex: '2147483647', pointerEvents: 'none',
        });
        if (note) {
          const label = document.createElement('span');
          label.textContent = note;
          Object.assign(label.style, { position: 'absolute', left: '0', top: '100%', marginTop: '10px', background: '#081127', color: '#fff', font: '700 15px Manrope, sans-serif', padding: '6px 10px', borderRadius: '8px', whiteSpace: 'nowrap' });
          ring.appendChild(label);
        }
        document.body.appendChild(ring);
      },
      { box, note: callout.note ?? null },
    );
  }
}

async function pactPath(page: Page, base: string, name: string, cache: Map<string, string>) {
  if (!isSyntheticPact(name)) throw new Error(`"${name}" is not a synthetic demo pact`);
  const known = cache.get(name);
  if (known) return known;
  await page.goto(new URL('/deals', base).toString());
  const link = page.getByRole('link', { name, exact: true }).first();
  await link.waitFor({ state: 'visible' });
  const href = await link.getAttribute('href');
  const match = href?.match(/\/deals\/([0-9a-f-]{36})/);
  if (!match?.[1]) throw new Error(`could not find the pact "${name}" on My deals: is this a demo organization?`);
  cache.set(name, match[1]);
  return match[1];
}

async function captureScreens(base: string) {
  const browser = await chromium.launch();
  const storageState = process.env['TRAINING_STORAGE_STATE'];
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-US', ...(storageState ? { storageState } : {}) });
  const page = await context.newPage();
  const link = process.env['TRAINING_DEMO_LINK'];
  if (link) {
    if (new URL(link).origin !== new URL(base).origin || !/^\/demo\/[A-Za-z0-9_-]{43}$/.test(new URL(link).pathname)) throw new Error('TRAINING_DEMO_LINK must be a shared-demo link on TRAINING_APP_URL');
    await page.goto(link);
    await page.waitForURL(/\/deals/);
  } else if (!storageState) throw new Error('Set TRAINING_DEMO_LINK (a shared-demo buyer link) or TRAINING_STORAGE_STATE.');

  const pacts = new Map<string, string>();
  const dir = out('captures');
  for (const segment of screens) {
    const shot = segment.shot;
    if (shot.kind !== 'screen') continue;
    const path = shot.pact ? shot.path.replace('{pact}', await pactPath(page, base, shot.pact, pacts)) : shot.path;
    await page.goto(new URL(path, base).toString());
    await page.locator('main').first().waitFor({ state: 'visible' });
    for (const action of shot.actions ?? []) {
      if ('fill' in action) await page.getByLabel(action.fill.label, { exact: true }).first().fill(action.fill.value);
      else if ('check' in action) await page.getByLabel(action.check.label).first().check();
      else await locate(page, action.click).click();
    }
    // The help launcher and dev overlays are not part of the product being taught.
    await page.addStyleTag({ content: 'nextjs-portal, [data-help-launcher], [data-sonner-toaster] { display: none !important; }' });
    if (shot.focus) {
      const focus = locate(page, shot.focus);
      await focus.waitFor({ state: 'visible' });
      await focus.evaluate((element) => {
        element.scrollIntoView({ block: 'start' });
        window.scrollBy(0, -140);
      });
    }
    for (const callout of shot.callouts ?? []) await locate(page, callout.target).waitFor({ state: 'visible' });
    await drawCallouts(page, segment);
    await page.screenshot({ path: join(dir, `${segment.id}.png`), animations: 'disabled', caret: 'hide' });
    console.log(`captured ${segment.id}`);
  }
  await browser.close();
}

async function drawCards() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await requireManrope(page);
  const dir = out('cards');
  for (const segment of cards) {
    if (segment.shot.kind !== 'card') continue;
    await page.setContent(cardHtml(segment.shot.card), { waitUntil: 'load' });
    await page.screenshot({ path: join(dir, `${segment.id}.png`) });
    console.log(`drew ${segment.id}`);
  }
  await browser.close();
}

try {
  await drawCards();
  if (screens.length) {
    const base = process.env['TRAINING_APP_URL'];
    if (!base) throw new Error('Set TRAINING_APP_URL to the app the screens are captured from.');
    await captureScreens(base);
    const productVersion = process.env['TRAINING_PRODUCT_VERSION'] ?? `local ${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()}`;
    // Where and against what the screens were taken, for the re-render list; never the link or a session.
    writeFileSync(join(out('captures'), 'manifest.json'), `${JSON.stringify({ app: new URL(base).host, productVersion, capturedAt: new Date().toISOString(), segments: screens.map((segment) => segment.id) }, null, 2)}\n`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
