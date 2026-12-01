import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { en } from '../../../../../../messages/en';
import { BuildiumConnect, BuildiumKeyForm } from './buildium-connect';

vi.mock('./actions', () => ({ connectBuildium: vi.fn() }));

const words = en.verifiedSources.buildium;
const dealId = '01890000-0000-7000-8000-000000000001';

/** Connect Buildium (T-201b): the provider's button, then the key form with a masked secret and the guide. */
describe('Connect Buildium', () => {
  it('starts as the Buildium button', () => {
    const html = renderToStaticMarkup(<BuildiumConnect dealId={dealId} words={words} locale="en" />);
    expect(html).toContain('Connect Buildium');
    expect(html).not.toContain('name="clientSecret"');
  });

  it('asks for the client ID and a masked secret, never prefilled, with where to find them', () => {
    const html = renderToStaticMarkup(<BuildiumKeyForm dealId={dealId} words={words} onCancel={() => undefined} />);
    expect(html).toMatch(/<input[^>]*name="clientId"[^>]*>/);
    const secret = /<input[^>]*name="clientSecret"[^>]*>/.exec(html)?.[0] ?? '';
    expect(secret).toContain('type="password"');
    expect(secret).toMatch(/autocomplete="off"/i);
    expect(secret).not.toContain('value=');
    expect(html).toContain('Settings → Developer Tools');
    expect(html).toContain('Create API Key');
    expect(html).toContain('read-only (View)');
    expect(html).toContain('Premium plan');
  });
});
