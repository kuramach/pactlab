import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PROVIDER_BRANDS, PROVIDER_IDS, providerText, type ProviderBrand } from './brands';
import { ProviderButton, providerButtonLook } from './provider-button';

const rows = Object.values(PROVIDER_BRANDS) as readonly ProviderBrand[];

describe('PROVIDER_BRANDS (T-203)', () => {
  it('every row names its guidelines (https) and the date checked, and its id is its key', () => {
    for (const [key, row] of Object.entries(PROVIDER_BRANDS) as [string, ProviderBrand][]) {
      expect(row.id).toBe(key);
      expect(row.guidelines, key).toMatch(/^https:\/\//);
      expect(row.checked, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(row.note.length, key).toBeGreaterThan(10);
    }
  });

  it('unconfirmed guidance uses the neutral style, and says so', () => {
    for (const row of rows.filter((entry) => !entry.confirmed)) {
      expect(row.style, row.id).toBe('neutral');
      expect(row.buttons, row.id).toHaveLength(0);
      expect(row.note, row.id).toMatch(/guidelines not confirmed/i);
    }
  });

  it('a published button that is not stored yet says where it is to come from', () => {
    for (const button of rows.flatMap((row) => row.buttons)) {
      expect(button.asset.from).toMatch(/^https:\/\//);
      if (!button.asset.stored) expect(button.asset.note).toMatch(/to be stored/);
    }
  });

  it('logos are the owner’s drawings, never one of ours', () => {
    for (const row of rows) {
      for (const mark of [row.mark, ...row.buttons.map((button) => button.mark)]) {
        if (mark) expect(mark.source, row.id).toMatch(/simple-icons 16\.35\.0|learn\.microsoft\.com/);
      }
    }
  });

  it('uses the provider’s own localized wording, else its English', () => {
    const line = PROVIDER_BRANDS.line.buttons[0].text;
    expect(providerText(line, 'ja')).toBe('LINEでログイン');
    expect(providerText(line, 'de')).toBe('Log in with LINE');
    expect(providerText(PROVIDER_BRANDS.slack.buttons[0].text, 'fr')).toBe('Add to Slack');
  });
});

describe('ProviderButton (T-203)', () => {
  it('draws the provider’s published button, with Pactlab’s words in the accessible name', () => {
    const html = renderToStaticMarkup(<ProviderButton provider="teams" action="sign-in" label="Connect Microsoft Teams" />);
    expect(html).toContain('Sign in with Microsoft');
    expect(html).toContain('aria-label="Sign in with Microsoft: Connect Microsoft Teams"');
    expect(html).toContain('data-look="official"');
    expect(html).toContain('#F25022');
    expect(html).toContain('type="button"');
  });

  it('Add to Slack keeps its own name; the provider’s dark variant on a dark surface', () => {
    const html = renderToStaticMarkup(<ProviderButton provider="slack" action="install" label="Add to Slack" theme="dark" />);
    expect(html).toContain('>Add to Slack<');
    expect(html).not.toContain('aria-label');
    expect(html).toContain('background-color:#4A154B');
  });

  it('logo-and-colour providers are in their colour with their mark; others neutral with Pactlab’s words', () => {
    const github = renderToStaticMarkup(<ProviderButton provider="github" action="connect" label="Connect GitHub" />);
    expect(github).toContain('data-look="brand"');
    expect(github).toContain('background-color:#181717');
    expect(github).toContain('data-mark="provider"');
    const netsuite = renderToStaticMarkup(<ProviderButton provider="netsuite" action="connect" label="Connect NetSuite" />);
    expect(netsuite).toContain('data-look="neutral"');
    expect(netsuite).toContain('>Connect NetSuite<');
    expect(netsuite).not.toContain('data-mark');
  });

  it('renders a link when given an href, and keeps visible focus', () => {
    const html = renderToStaticMarkup(<ProviderButton provider="github" action="connect" label="Connect GitHub" href="/x" />);
    expect(html).toMatch(/^<a /);
    expect(html).toContain('href="/x"');
    expect(html).toContain('focus-visible:ring-2');
  });

  it('every provider renders for every action', () => {
    for (const id of PROVIDER_IDS) for (const action of ['connect', 'sign-in', 'install', 'open'] as const) expect(providerButtonLook(id, action, 'x').text.length).toBeGreaterThan(0);
  });
});
