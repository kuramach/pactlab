import { asApp } from './auth-role';
import type { PrismaClient } from './client';
import { after, ask, callOps, opsPage, type SqlExecutor } from './ops';
import type { PageRequest, PageResult } from './pagination';

/**
 * Marketing leads (T-088, ADR 0077): people who asked the website for a guide. Not tenants: every read and
 * write runs through `app_lead_*` SECURITY DEFINER functions (owned by pactlab_public) called as
 * `pactlab_app` with no tenant context, and operators read through `app_ops_leads_*`. Only hashes of
 * tokens, addresses and client addresses are passed in for lookups.
 */
export interface LeadFileInput {
  id: string;
  email: string;
  emailHash: string;
  name: string | null;
  segment: string;
  magnet: string;
  sourcePath: string | null;
  ipHash: string;
  confirmTokenHash: string;
  unsubscribeTokenHash: string;
}

export interface DueLead {
  id: string;
  email: string;
  name: string | null;
  segment: string;
  magnet: string;
  /** Emails already sent in the series. */
  step: number;
  confirmedAt: Date;
}

export interface LeadCountRow {
  segment: string;
  magnet: string;
  step: number;
  confirmed: boolean;
  unsubscribed: boolean;
  leads: number;
}

export interface LeadExportRow {
  id: string;
  email: string;
  name: string | null;
  segment: string;
  magnet: string;
  step: number;
  createdAt: Date;
  confirmedAt: Date;
  lastSentAt: Date | null;
}

const date = (value: unknown) => new Date(value as string);

export const leads = {
  /** Record a request for a guide (or refresh an earlier one). False when rate limited: callers answer the same either way. */
  async file(prisma: PrismaClient, input: LeadFileInput): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app_lead_file(${input.id}::uuid, ${input.email}, ${input.emailHash}, ${input.name}, ${input.segment}, ${input.magnet}, ${input.sourcePath},
                             ${input.ipHash}, ${input.confirmTokenHash}, ${input.unsubscribeTokenHash}) AS ok`,
    );
    return row?.ok === true;
  },

  /** Confirm an address; the guide it asked for, or null for an unknown or expired link. */
  async confirm(prisma: PrismaClient, tokenHash: string, startNurture: boolean): Promise<{ magnet: string; segment: string } | null> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ magnet: string; segment: string }[]>`SELECT * FROM app_lead_confirm(${tokenHash}, ${startNurture})`);
    return row ? { magnet: row.magnet, segment: row.segment } : null;
  },

  /** Unsubscribe; true when the link is known (also when already unsubscribed). */
  async unsubscribe(prisma: PrismaClient, tokenHash: string): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_lead_unsubscribe(${tokenHash}) AS ok`);
    return row?.ok === true;
  },

  /** Lease up to `limit` leads whose next nurture email is due. */
  async claimDue(prisma: PrismaClient, limit: number, leaseSeconds: number): Promise<DueLead[]> {
    const rows = await asApp(prisma, (tx) => tx.$queryRaw<Record<string, unknown>[]>`SELECT * FROM app_lead_claim_due(${limit}::int, ${leaseSeconds}::int)`);
    return rows.map((row) => ({
      id: String(row['id']),
      email: String(row['email']),
      name: (row['name'] as string | null) ?? null,
      segment: String(row['segment']),
      magnet: String(row['magnet']),
      step: Number(row['nurture_step']),
      confirmedAt: date(row['confirmed_at']),
    }));
  },

  /** Record that email `step` went out; `next` is when the following one is due (null: the series is done). */
  async advance(prisma: PrismaClient, id: string, step: number, next: Date | null): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_lead_advance(${id}::uuid, ${step}::int, ${next}::timestamptz) AS ok`);
    return row?.ok === true;
  },

  /** End a lead's series without sending. */
  async stop(prisma: PrismaClient, id: string): Promise<void> {
    await asApp(prisma, (tx) => tx.$executeRaw`SELECT app_lead_stop(${id}::uuid)`);
  },

  /** Retention housekeeping; how many leads were deleted or lost their address. */
  async purge(prisma: PrismaClient): Promise<number> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ n: number }[]>`SELECT app_lead_purge() AS n`);
    return Number(row?.n ?? 0);
  },
};

export const leadOps = {
  /** Lead counts by segment, guide and step (a bounded set of groups); operators only. */
  async counts(sql: SqlExecutor, actor: string): Promise<LeadCountRow[]> {
    const rows = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_leads_summary($1::uuid)', [actor]);
    return rows.map((row) => ({
      segment: String(row['segment']),
      magnet: String(row['magnet']),
      step: Number(row['nurture_step']),
      confirmed: row['confirmed'] === true,
      unsubscribed: row['unsubscribed'] === true,
      leads: Number(row['leads']),
    }));
  },

  /** Audit an export of the leads, in the operator's own organization's trail. */
  async recordExport(sql: SqlExecutor, actor: string, organizationId: string): Promise<void> {
    await callOps(sql, 'SELECT true AS ok FROM app_ops_require($1::uuid) r, app_ops_audit($1::uuid, $2::uuid, $3, $4, NULL) a', [actor, organizationId, 'operator.leads_exported', 'marketing_leads']);
  },

  /** Confirmed leads with an address, oldest first, a page at a time; operators only. */
  async exportPage(sql: SqlExecutor, actor: string, request: PageRequest): Promise<PageResult<LeadExportRow>> {
    const [afterAt, afterId] = after(request, 'time');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_leads_export_page($1::uuid, $2::timestamptz, $3::uuid, $4::int)', [actor, afterAt, afterId, ask(request)]);
    return opsPage(found, request, (row) => date(row['created_at']), (row) => String(row['id']), (row) => ({
      id: String(row['id']),
      email: String(row['email']),
      name: (row['name'] as string | null) ?? null,
      segment: String(row['segment']),
      magnet: String(row['magnet']),
      step: Number(row['nurture_step']),
      createdAt: date(row['created_at']),
      confirmedAt: date(row['confirmed_at']),
      lastSentAt: row['last_sent_at'] ? date(row['last_sent_at']) : null,
    }));
  },
};
