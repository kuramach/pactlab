import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { MAX_UPLOAD_BYTES } from '@pactlab/contracts';
import { AppModule, type AppDependencies } from './app.module';
import { HttpException } from '@nestjs/common';
import { AdminService } from './admin/admin.service';
import type { AuthenticatedRequest } from './auth/auth.guard';
import { ProblemDetailsFilter } from './common/problem-details.filter';
import { closeConnectionsWhenDraining } from './common/graceful-shutdown';

export async function createApp(
  deps: AppDependencies,
  /** `onRoute`: every route as it is registered (the large-data benchmark enumerates the GET routes, T-204). */
  options: { webOrigin?: string; onRoute?: (route: { method: string | string[]; url: string }) => void } = {},
): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    // Request IDs are server-generated; client-supplied values are not trusted.
    genReqId: () => randomUUID(),
    bodyLimit: 1_048_576,
    logger: false,
  });
  // Graceful drains (T-205): while shutting down for a release, answered connections close, so the task exits promptly.
  closeConnectionsWhenDraining(adapter.getInstance());
  // Import uploads (CSV, TSV or Excel) arrive as the raw file with their own, larger limit; every other body stays at 1 MB.
  adapter
    .getInstance()
    .addContentTypeParser(
      ['text/csv', 'text/tab-separated-values', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
      { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES },
      (_request, body, done) => {
        done(null, body);
      },
    );
  // E-signature (T-107), Stripe (T-087) and SES-via-SNS (T-109, sent as text/plain) webhooks are read raw, as a buffer.
  // Telegram and WhatsApp (T-180): Meta signs the raw body. Slack signs the raw body too; Teams (T-181) is read raw and parsed once.
  const RAW_WEBHOOKS = new Set([
    '/v1/webhooks/signing/docusign',
    '/v1/webhooks/signing/boldsign',
    '/v1/webhooks/stripe',
    '/v1/email-events/sns',
    // GuardDuty scan events via SNS (T-103), verified like SES events.
    '/v1/malware-scans/sns',
    '/v1/webhooks/telegram',
    '/v1/webhooks/whatsapp',
    // LINE (T-182) signs the raw body (`x-line-signature`).
    '/v1/webhooks/line',
    '/v1/webhooks/slack/events',
    '/v1/webhooks/slack/interactions',
    '/v1/webhooks/teams/messages',
  ]);
  adapter.getInstance().addHook('onRequest', async (request) => {
    if (request.method === 'POST' && RAW_WEBHOOKS.has(request.url.split('?')[0] ?? '')) request.headers['content-type'] = 'application/octet-stream';
    // RFC 8058 one-click unsubscribe (T-088): mail apps POST a form body; the token is in the path, so the body is read raw and ignored.
    if (request.method === 'POST' && /^\/v1\/leads\/unsubscribe\/[^/?]+$/.test(request.url.split('?')[0] ?? '')) request.headers['content-type'] = 'application/octet-stream';
  });
  // Document uploads (PDF and Word up to 10 MB, sent as base64 JSON) get a larger limit on that route only.
  adapter.getInstance().addHook('onRoute', (route) => {
    options.onRoute?.({ method: route.method, url: route.url });
    if (route.method === 'POST' && /^\/v1\/deals\/:dealId\/documents\/?$/.test(route.url)) route.bodyLimit = 15 * 1_048_576;
    // Financing documents (T-117): PDF up to 10 MB, base64 in JSON.
    if (route.method === 'POST' && route.url === '/v1/deals/:dealId/financing/documents') route.bodyLimit = 15 * 1_048_576;
    // Bug reports may carry a masked screenshot of the app view (≤ 1 MB, base64 in JSON).
    if (route.method === 'POST' && route.url === '/v1/bug-reports') route.bodyLimit = 2 * 1_048_576;
    // Public deal-page pictures (≤ 5 MB, base64 in JSON).
    if (route.method === 'POST' && route.url === '/v1/deals/:dealId/listing/media/images') route.bodyLimit = 8 * 1_048_576;
    // A spoken Foresight question: about a minute of 16 kHz PCM, base64 in JSON.
    if (route.method === 'POST' && route.url === '/v1/deals/:dealId/foresight/voice-questions') route.bodyLimit = 4 * 1_048_576;
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.register(deps), adapter, { logger: false });
  // Unexpected server errors (5xx) become deduplicated bug reports (T-072). Expected
  // unavailability (a dependency down, 503 with a code) is reported only once it is logged.
  const bugs = app.get(AdminService, { strict: false });
  app.useGlobalFilters(
    new ProblemDetailsFilter(deps.logger, ({ request, exception }) => {
      const tenant = (request as AuthenticatedRequest).tenant;
      if (!tenant || (exception instanceof HttpException && exception.getStatus() === 503)) return;
      void bugs.fileServerError({
        organizationId: tenant.organizationId,
        userId: tenant.userId,
        route: `${request.method} ${request.routeOptions?.url ?? request.url.split('?')[0] ?? ''}`,
        errorName: exception instanceof Error ? exception.name : 'Unknown',
        stack: exception instanceof Error ? (exception.stack ?? null) : null,
        requestId: String(request.id),
      });
    }),
  );
  if (options.webOrigin) app.enableCors({ origin: options.webOrigin, credentials: true });
  app.enableShutdownHooks();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
