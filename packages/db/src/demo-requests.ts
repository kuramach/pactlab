import { asApp } from './auth-role';
import type { PrismaClient } from './client';
import { after, ask, callOps, opsPage, type SqlExecutor } from './ops';
import type { PageRequest, PageResult } from './pagination';

/**
 * Book a demo requests from the website (T-214g). Not tenants: every write runs through `app_demo_request_*`
 * SECURITY DEFINER functions (owned by pactlab_public) called as `pactlab_app` with no tenant context, and
 * operators read through `app_ops_demo_requests_page`. Only hashes of the address and client address are
 * passed for the rate limits.
 */
export interface DemoRequestFileInput {
  id: string;
  email: string;
  emailHash: string;
  name: string;
  company: string;
  role: string;
  industry: string | null;
  note: string | null;
  locale: string;
  ipHash: string;
}

export interface DemoRequestRow {
  id: string;
  email: string;
  name: string;
  company: string;
  role: string;
  industry: string | null;
  note: string | null;
  locale: string;
  notifiedAt: Date | null;
  createdAt: Date;
}

const date = (value: unknown) => new Date(value as string);

export const demoRequests = {
  /** Record a request. False when rate limited: callers answer the visitor the same either way. */
  async file(prisma: PrismaClient, input: DemoRequestFileInput): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app_demo_request_file(${input.id}::uuid, ${input.email}, ${input.emailHash}, ${input.name}, ${input.company}, ${input.role},
                                     ${input.industry}, ${input.note}, ${input.locale}, ${input.ipHash}) AS ok`,
    );
    return row?.ok === true;
  },

  /** Pactlab was told about this request. */
  async notified(prisma: PrismaClient, id: string): Promise<void> {
    await asApp(prisma, (tx) => tx.$executeRaw`SELECT app_demo_request_notified(${id}::uuid)`);
  },

  /** Retention housekeeping; how many requests were deleted. */
  async purge(prisma: PrismaClient): Promise<number> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ n: number }[]>`SELECT app_demo_request_purge() AS n`);
    return Number(row?.n ?? 0);
  },
};

export const demoRequestOps = {
  /** The requests, newest first, a page at a time; operators only. */
  async page(sql: SqlExecutor, actor: string, request: PageRequest): Promise<PageResult<DemoRequestRow>> {
    const [beforeAt, beforeId] = after(request, 'time');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_demo_requests_page($1::uuid, $2::timestamptz, $3::uuid, $4::int)', [actor, beforeAt, beforeId, ask(request)]);
    return opsPage(found, request, (row) => date(row['created_at']), (row) => String(row['id']), (row) => ({
      id: String(row['id']),
      email: String(row['email']),
      name: String(row['name']),
      company: String(row['company']),
      role: String(row['role']),
      industry: (row['industry'] as string | null) ?? null,
      note: (row['note'] as string | null) ?? null,
      locale: String(row['locale']),
      notifiedAt: row['notified_at'] ? date(row['notified_at']) : null,
      createdAt: date(row['created_at']),
    }));
  },
};
