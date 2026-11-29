import { describe, expect, it } from 'vitest';
import { csvCell } from './leads.service';
import { marketingSettings } from './marketing-config';

const origins = { webOrigin: 'https://app.pactlab.ai', apiOrigin: 'https://app.pactlab.ai' };

describe('marketing switches (T-088)', () => {
  it('is off unless MARKETING_ENABLED=on, with no postal address and the site beside the app', () => {
    expect(marketingSettings({}, origins)).toEqual({ capture: false, postalAddress: null, siteOrigin: 'https://pactlab.ai', apiOrigin: 'https://app.pactlab.ai', scheduled: true });
    expect(marketingSettings({ MARKETING_ENABLED: 'off', MARKETING_POSTAL_ADDRESS: ' ' }, origins).capture).toBe(false);
    expect(marketingSettings({ MARKETING_ENABLED: 'on', MARKETING_POSTAL_ADDRESS: '100 Example Street, Dallas, TX 75201', SITE_ORIGIN: 'https://dev.pactlab.ai/' }, origins)).toMatchObject({
      capture: true,
      postalAddress: '100 Example Street, Dallas, TX 75201',
      siteOrigin: 'https://dev.pactlab.ai',
    });
  });

  it('stops startup on a value it does not understand', () => {
    expect(() => marketingSettings({ MARKETING_ENABLED: 'yes' }, origins)).toThrow();
    expect(() => marketingSettings({ MARKETING_POSTAL_ADDRESS: 'short' }, origins)).toThrow();
    expect(() => marketingSettings({ MARKETING_POSTAL_ADDRESS: 'Line one\nLine two of the address' }, origins)).toThrow();
  });

  it('quotes CSV cells and never lets a name become a spreadsheet formula', () => {
    expect(csvCell('Ann "A" Example')).toBe('"Ann ""A"" Example"');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+1')).toBe('"\'+1"');
  });
});
