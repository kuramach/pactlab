import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { publicConnectorStatusSchema } from '@pactlab/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// The site and the app read the catalog from @pactlab/ui; the API takes no dependency on it, so the test reads its source.
import { CREDENTIAL_CONNECTORS } from '../../../../packages/ui/src/components/provider-button/catalog';
import { CONNECTOR_KEYS, publicConnectorStatus } from './connector-keys';
import { ConnectorStatusModule } from './connector-status.module';

/** Every variable in the map, set to a value no response may ever contain. */
const SECRET_VALUE = 'xoxb-never-in-a-response';
const allLoaded = Object.fromEntries(Object.values(CONNECTOR_KEYS).flatMap((keys) => keys.map((key) => [key, SECRET_VALUE])));

describe('the public connector status (T-214j)', () => {
  it('answers for every credential-gated connector the catalog shows, and nothing else', () => {
    expect(Object.keys(CONNECTOR_KEYS).sort()).toEqual([...CREDENTIAL_CONNECTORS].sort());
    expect(Object.keys(CONNECTOR_KEYS)).not.toContain('whatsapp');
  });

  it('a connector is configured when every one of its keys is loaded and none is `unset`', () => {
    const configured = (env: Record<string, string>) => publicConnectorStatus(env, { buildiumLive: false }).connectors.filter((entry) => entry.configured).map((entry) => entry.id);
    // Live, 2026-11-28: Telegram and Slack loaded; every other secret still `unset` as the deploy created it.
    const live = Object.fromEntries(Object.keys(allLoaded).map((key) => [key, 'unset']));
    Object.assign(live, { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_BOT_USERNAME: 'pactlab_bot', TELEGRAM_WEBHOOK_SECRET: 'w', SLACK_CLIENT_ID: 'c', SLACK_CLIENT_SECRET: 's', SLACK_SIGNING_SECRET: 'g' });
    expect(configured(live).sort()).toEqual(['slack', 'telegram']);
    // One part missing, blank or `unset` is not configured.
    expect(configured({ ...live, SLACK_SIGNING_SECRET: 'unset' })).toEqual(['telegram']);
    expect(configured({ ...live, TELEGRAM_WEBHOOK_SECRET: ' ' })).toEqual(['slack']);
    expect(configured({})).toEqual([]);
    // Jira waits on Atlassian, not on a key: never configured here.
    expect(configured(allLoaded)).not.toContain('jira');
    expect(publicConnectorStatus({}, { buildiumLive: true }).switches).toEqual({ buildiumLive: true });
  });

  describe('GET /v1/public/connectors/status', () => {
    let app: NestFastifyApplication;
    beforeAll(async () => {
      app = await NestFactory.create<NestFastifyApplication>(ConnectorStatusModule.register(publicConnectorStatus(allLoaded, { buildiumLive: false })), new FastifyAdapter(), { logger: false });
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });
    afterAll(async () => {
      await app?.close();
    });

    it('needs no sign-in, is cached, and carries no secret material: ids and yes or no only', async () => {
      const response = await app.inject({ method: 'GET', url: '/v1/public/connectors/status', headers: { 'x-pactlab-client-ip': '203.0.113.1' } });
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('public, max-age=300');
      const body = response.json();
      expect(publicConnectorStatusSchema.parse(body)).toEqual(body);
      for (const entry of body.connectors) expect(Object.keys(entry).sort()).toEqual(['configured', 'id']);
      expect(response.body).not.toContain(SECRET_VALUE);
      for (const key of Object.keys(allLoaded)) expect(response.body).not.toContain(key);
      expect(response.body).not.toMatch(/pactlab\/|arn:|secret/i);
    });

    it('is rate-limited per client address', async () => {
      const read = (ip: string) => app.inject({ method: 'GET', url: '/v1/public/connectors/status', headers: { 'x-pactlab-client-ip': ip } });
      const codes = [];
      for (let i = 0; i < 31; i += 1) codes.push((await read('203.0.113.9')).statusCode);
      expect(codes.slice(0, 30).every((code) => code === 200)).toBe(true);
      expect(codes[30]).toBe(429);
      expect((await read('203.0.113.10')).statusCode).toBe(200);
    });
  });
});
