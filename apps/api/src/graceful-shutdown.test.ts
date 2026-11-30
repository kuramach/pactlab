import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { describe, expect, it } from 'vitest';
import { closeConnectionsWhenDraining } from './common/graceful-shutdown';

/**
 * Graceful drains (T-205, ADR 0079): on SIGTERM, Nest's shutdown hooks (`enableShutdownHooks`, app.ts) close the
 * Fastify server the API runs on. A request already in flight finishes; a new one is answered 503 while it
 * closes, which the load balancer has stopped sending anyway. The same adapter and close path as app.ts.
 */
let release: () => void = () => undefined;

@Controller('slow')
class SlowController {
  @Get()
  async slow(): Promise<{ done: true }> {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return { done: true };
  }
}

@Controller('quick')
class QuickController {
  @Get()
  quick(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [SlowController, QuickController] })
class DrainModule {}

describe('the API drains on shutdown (T-205)', () => {
  it('finishes a request in flight, refuses new ones while closing, and exits as soon as it is answered', async () => {
    const adapter = new FastifyAdapter({ logger: false });
    closeConnectionsWhenDraining(adapter.getInstance());
    const app = await NestFactory.create<NestFastifyApplication>(DrainModule, adapter, { logger: false });
    app.enableShutdownHooks();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.getHttpServer().address() as { port: number };
    const base = `http://127.0.0.1:${address.port}`;

    const inFlight = fetch(`${base}/slow`).then(async (response) => ({ status: response.status, connection: response.headers.get('connection'), body: await response.json() }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const closing = app.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const during = await fetch(`${base}/quick`, { signal: AbortSignal.timeout(1000) }).then((response) => response.status).catch((e: unknown) => (e instanceof Error && e.name === 'TimeoutError' ? 'hung' : 'refused'));
    release();
    expect(await inFlight).toEqual({ status: 200, connection: 'close', body: { done: true } });
    // The kept-alive connection closes after its answer, so the server exits at once, not after 72 s.
    await closing;
    // Closing: 503 on a kept-alive connection, or the listener already closed to new connections.
    expect([503, 'refused']).toContain(during);
  });
});
