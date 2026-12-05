import { describe, expect, it } from 'vitest';
import { configuredConnectors, publicConnectorStatusSchema } from './connector-status';

describe('the public connector status (T-214j)', () => {
  it('carries only ids, a yes or no each, and the switches', () => {
    const status = publicConnectorStatusSchema.parse({ connectors: [{ id: 'telegram', configured: true }, { id: 'github', configured: false }], switches: { buildiumLive: false } });
    expect([...configuredConnectors(status)]).toEqual(['telegram']);
  });

  it('refuses anything that could carry secret material', () => {
    const base = { connectors: [{ id: 'slack', configured: true }], switches: { buildiumLive: false } };
    expect(publicConnectorStatusSchema.safeParse({ ...base, connectors: [{ id: 'slack', configured: true, secret: 'pactlab/prod/messaging/slack' }] }).success).toBe(false);
    expect(publicConnectorStatusSchema.safeParse({ ...base, env: { SLACK_CLIENT_ID: 'x' } }).success).toBe(false);
    expect(publicConnectorStatusSchema.safeParse({ ...base, connectors: [{ id: 'slack', configured: 'xoxb-123' }] }).success).toBe(false);
    expect(publicConnectorStatusSchema.safeParse({ ...base, connectors: [{ id: 'SLACK_CLIENT_SECRET', configured: true }] }).success).toBe(false);
  });
});
