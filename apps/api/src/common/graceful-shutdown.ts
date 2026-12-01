import type { FastifyInstance } from 'fastify';

/**
 * Graceful drains (T-205, ADR 0079). On SIGTERM Nest's shutdown hooks close Fastify: new requests get 503 and those in
 * flight finish. Node closes only the connections idle at that moment, so a kept-alive connection whose request was in
 * flight would hold the close open for Fastify's keep-alive timeout (72 s), past the task's stopTimeout. Once closing,
 * every response says `Connection: close`, so the server exits as soon as its last request is answered.
 */
export function closeConnectionsWhenDraining(instance: FastifyInstance): void {
  let draining = false;
  instance.addHook('preClose', (done) => {
    draining = true;
    done();
  });
  instance.addHook('onSend', (_request, reply, payload, done) => {
    if (draining) reply.header('connection', 'close');
    done(null, payload);
  });
}
