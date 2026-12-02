import { describe, expect, it } from 'vitest';
import { carryQuery, pageForAnchor, pageForQuery } from './legacy';
import { settingsPage } from './settings-nav';

describe('Settings in three pages (T-213d)', () => {
  it('sends an old card anchor to the page the card moved to', () => {
    for (const anchor of ['deal-style', 'brand', 'investment-committee', 'signing', 'docusign', 'chat-apps', 'document-sources', 'api-access']) expect(pageForAnchor(anchor), anchor).toBe('/settings/organization');
    for (const anchor of ['billing', 'partner-code']) expect(pageForAnchor(anchor), anchor).toBe('/settings/billing');
    for (const anchor of ['language', 'sign-in', 'devices', 'connected-apps', 'notifications', 'profile', 'guide']) expect(pageForAnchor(anchor), anchor).toBeNull();
  });

  it('sends an old outcome to the page its card moved to, and keeps the query', () => {
    expect(pageForQuery({ billing: 'returned' })).toBe('/settings/billing');
    expect(pageForQuery({ partner: 'OK' })).toBe('/settings/billing');
    expect(pageForQuery({ outcome: 'docusign-connected' })).toBe('/settings/organization');
    expect(pageForQuery({ outcome: 'chat-slack-installed' })).toBe('/settings/organization');
    expect(pageForQuery({ outcome: 'document-source-connected' })).toBe('/settings/organization');
    expect(pageForQuery({ outcome: 'persona-saved' })).toBe('/settings/organization');
    expect(pageForQuery({ signing: 'signing-saved' })).toBe('/settings/organization');
    expect(pageForQuery({ brand: 'applied' })).toBe('/settings/organization');
    expect(pageForQuery({ outcome: 'language-saved' })).toBeNull();
    expect(pageForQuery({})).toBeNull();
    expect(carryQuery({ billing: 'returned', x: ['a', 'b'], y: undefined })).toBe('?billing=returned&x=a&x=b');
    expect(carryQuery({})).toBe('');
  });

  it('marks the page a path sits under', () => {
    expect(settingsPage('/settings')).toBe('you');
    expect(settingsPage('/settings/profile')).toBe('you');
    expect(settingsPage('/settings/notifications')).toBe('you');
    expect(settingsPage('/settings/bug-reports/123')).toBe('you');
    expect(settingsPage('/settings/organization')).toBe('organization');
    expect(settingsPage('/settings/criticals')).toBe('organization');
    expect(settingsPage('/settings/ai-models')).toBe('organization');
    expect(settingsPage('/settings/controls')).toBe('organization');
    expect(settingsPage('/settings/billing')).toBe('billing');
  });
});
