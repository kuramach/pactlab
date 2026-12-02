import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PROVIDER_BRANDS } from '@pactlab/ui';
import { describe, expect, it } from 'vitest';
import { en } from '../messages/en';

/**
 * One button style everywhere (batch 1): screens use `Button` / `buttonVariants`
 * from @pactlab/ui. These few controls are deliberately custom — the floating
 * bug button, the What’s new and help buttons beside it, filter chips, the quote-line picker, sort headers and menu items.
 */
const ALLOWED: Readonly<Record<string, number>> = {
  'app/(app)/_lib/bugs/bug-reporter.tsx': 1,
  // The help chat's round launcher, beside What's new (T-175).
  'app/(app)/_lib/help-chat-launcher.tsx': 1,
  'app/(app)/_lib/feature-cards/tray.tsx': 1,
  // On a phone, the one "?" button that holds help, What's new and the bug reporter (T-213a).
  'app/(app)/_lib/help-menu.tsx': 1,
  'app/(app)/_lib/topbar.tsx': 1,
  'app/(app)/deals/[dealId]/documents/review-queue.tsx': 1,
  'app/(app)/deals/[dealId]/valuation/balance-sheet-form.tsx': 1,
  // The persona card's whole surface selects it (batch 2).
  'app/(app)/deals/[dealId]/valuation/pricing-panel.tsx': 1,
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === '.next' ? [] : files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

/**
 * Third-party connect buttons (T-203): connecting to, signing in with, installing or opening a provider goes through
 * `ProviderButton`, in the provider's own brand. Every catalog string that connects a provider by name ("Connect
 * Telegram", "Add to Slack", "Connect {provider}") is found from the English catalog; a plain `Button` or a
 * `buttonVariants` link showing one fails here.
 */
const PROVIDER_VERB = /\b(Connect|Add to|Sign in (?:to|with)|Log in with|Install)\b/;

/** Not a provider's connect button, and why: listed deliberately, never to get round the rule. */
const NOT_PROVIDER_BUTTONS: Readonly<Record<string, string>> = {
  // The synthetic test room's Connect is Pactlab's own data room.
  'app/(app)/deals/[dealId]/documents/sources-panel.tsx': 'the synthetic room',
  // Connects Pactlab's synthetic companies, not a provider.
  'app/(app)/deals/[dealId]/sources/synthetic/page.tsx': 'synthetic data',
};

function providerConnectKeys(): Set<string> {
  const names = Object.values(PROVIDER_BRANDS).map((brand) => brand.name.replace(/^Microsoft /, ''));
  const leaves = new Set<string>();
  const walk = (node: unknown, key: string) => {
    if (typeof node === 'string') {
      // Headings, help text and error messages name the action but are not button labels.
      if (/title|description|help|^[A-Z_]+$/i.test(key)) return;
      if (PROVIDER_VERB.test(node) && (names.some((name) => node.toLowerCase().includes(name.toLowerCase())) || /\{(provider|name)\}/.test(node))) leaves.add(key);
    } else if (node && typeof node === 'object') for (const [child, value] of Object.entries(node)) walk(value, child);
  };
  walk(en, '');
  return leaves;
}

describe('provider buttons (T-203)', () => {
  it('a connect action for a known provider renders through ProviderButton, never a plain Button', () => {
    const root = join(__dirname, '..');
    const leaves = [...providerConnectKeys()];
    const offenders: string[] = [];
    for (const file of files(join(root, 'app'))) {
      const path = relative(root, file);
      if (NOT_PROVIDER_BUTTONS[path]) continue;
      const text = readFileSync(file, 'utf8');
      const blocks = [...text.matchAll(/<Button\b[\s\S]*?(?:<\/Button>|\/>)|<(?:a|Link)\b[^>]*buttonVariants[\s\S]*?<\/(?:a|Link)>/g)].map((match) => match[0]);
      for (const block of blocks) {
        const leaf = leaves.find((key) => new RegExp(`\\.${key}\\b`).test(block));
        if (leaf) offenders.push(`${path}: ${leaf}`);
      }
    }
    expect(offenders, 'Use ProviderButton (@pactlab/ui) for third-party connect buttons; see docs/ui-patterns.md').toEqual([]);
  });

  it('the connect buttons named in T-203 are built from it', () => {
    const root = join(__dirname, '..');
    for (const file of [
      'app/(app)/settings/chat-apps-card.tsx',
      'app/(app)/settings/profile/page.tsx',
      'app/(app)/settings/profile/line-card.tsx',
      'app/(app)/settings/document-sources-card.tsx',
      // DocuSign moved to Your organization (T-213d).
      'app/(app)/settings/organization/page.tsx',
      'app/(app)/deals/[dealId]/documents/sources-panel.tsx',
      'app/(app)/deals/[dealId]/sources/github/connect-form.tsx',
      'app/(app)/deals/[dealId]/sources/github/page.tsx',
      // "Connect GitHub API" on Sources (T-213b item 10).
      'app/(app)/deals/[dealId]/sources/page.tsx',
      'app/(app)/deals/[dealId]/sources/verified/page.tsx',
      'app/(app)/reseller/page.tsx',
    ])
      expect(readFileSync(join(root, file), 'utf8'), file).toContain('<ProviderButton');
  });
});

describe('buttons (batch 1)', () => {
  it('uses the shared Button everywhere except the allowed custom controls', () => {
    const root = join(__dirname, '..');
    const found: Record<string, number> = {};
    for (const file of files(join(root, 'app'))) {
      const count = (readFileSync(file, 'utf8').match(/<button\b/g) ?? []).length;
      if (count > 0) found[relative(root, file)] = count;
    }
    expect(found).toEqual(ALLOWED);
  });
});
