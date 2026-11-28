import { Catch, HttpException, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { ProblemDetails } from '@pactlab/contracts';
import type { Logger } from '@pactlab/observability';
import type { FastifyReply, FastifyRequest } from 'fastify';

const CODES: Record<number, string> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
};

/**
 * A 413, 415 or 422 may name the rule it failed (e.g. LEGACY_EXCEL), and a 503
 * the reason a dependency is unavailable (e.g. AI_ACCESS), and a 429 which limit it hit
 * (e.g. RINSE_AI_RATE_LIMITED), as a stable upper-case code — never a message.
 */
const CODED = new Set([413, 415, 422, 429, 503]);
/** A 403 to an API token says why (T-128): none of these reveals anything about a pact. */
const API_FORBIDDEN = new Set(['NOT_AVAILABLE_TO_API', 'INSUFFICIENT_SCOPE', 'API_DISABLED']);
function ruleCode(exception: unknown, status: number): string | null {
  if (!(CODED.has(status) || status === 403) || !(exception instanceof HttpException)) return null;
  const response = exception.getResponse();
  const code = typeof response === 'object' && response !== null ? (response as { code?: unknown }).code : null;
  if (status === 403) return typeof code === 'string' && API_FORBIDDEN.has(code) ? code : null;
  return typeof code === 'string' && /^[A-Z][A-Z_]{2,40}$/.test(code) ? code : null;
}

/**
 * What a database error was, for the error log (T-187b): Prisma's code (P2010 a raw query failed,
 * P2028 a transaction timed out) and, for a raw query, Postgres's SQLSTATE. Only fixed-shape codes:
 * never the message, the parameters or the data, which can carry pact content.
 */
type DatabaseErrorFields = { prismaCode?: string; dbCode?: string; dbErrorKind?: string; txTimeoutMs?: number; txTimeTakenMs?: number };
export function databaseErrorFields(exception: unknown): DatabaseErrorFields {
  if (!(exception instanceof Error) || !exception.name.startsWith('PrismaClient')) return {};
  const { code, meta } = exception as { code?: unknown; meta?: unknown };
  const fields: DatabaseErrorFields = {};
  if (typeof code === 'string' && /^P\d{4}$/.test(code)) fields.prismaCode = code;
  const details = typeof meta === 'object' && meta !== null ? (meta as Record<string, unknown>) : {};
  // A driver-adapter error nests its own { kind, originalCode } under driverAdapterError.cause.
  const adapter = (details['driverAdapterError'] as { cause?: Record<string, unknown> } | undefined)?.cause ?? {};
  const sqlState = [details['code'], adapter['originalCode'], adapter['code']].find((value) => typeof value === 'string' && /^[0-9A-Z]{5}$/.test(value));
  if (typeof sqlState === 'string') fields.dbCode = sqlState;
  if (typeof adapter['kind'] === 'string' && /^[A-Za-z]{1,40}$/.test(adapter['kind'])) fields.dbErrorKind = adapter['kind'];
  // An expired interactive transaction (P2028) says how long it was allowed and how long it took.
  if (typeof details['timeout'] === 'number') fields.txTimeoutMs = details['timeout'];
  if (typeof details['timeTaken'] === 'number') fields.txTimeTakenMs = details['timeTaken'];
  return fields;
}

/** RFC 9457 problem details with stable codes; internals never leak to clients. */
/** Called for every 5xx so it can be filed as a bug (T-072); must not throw. */
export type ServerErrorReporter = (input: { request: FastifyRequest; exception: unknown }) => void;

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  constructor(
    private readonly logger: Logger,
    private readonly reportServerError: ServerErrorReporter | null = null,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    if (status >= 500) {
      this.logger.error({ requestId: request.id, errorName: exception instanceof Error ? exception.name : 'unknown', ...databaseErrorFields(exception) }, 'request failed');
      this.reportServerError?.({ request, exception });
    }
    const body: ProblemDetails = {
      type: 'about:blank',
      title: status >= 500 ? 'Internal Server Error' : (HttpStatus[status] ?? 'Error').replaceAll('_', ' '),
      status,
      code: ruleCode(exception, status) ?? CODES[status] ?? (status >= 500 ? 'INTERNAL' : 'ERROR'),
      requestId: request.id,
    };
    void reply.status(status).header('content-type', 'application/problem+json').send(body);
  }
}
