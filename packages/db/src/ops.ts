import type { PrismaClient } from './client';
import { APP_DB_ROLE } from './tenant';
import { decodeCursor, encodeCursor, type PageRequest, type PageResult } from './pagination';

/**
 * Operator-only access across organizations (T-072): thin typed wrappers over
 * the `app_ops_*` and `app_bug_*` SECURITY DEFINER functions, which check the
 * actor is a platform operator before doing anything. The same wrappers serve
 * the ops CLI (schema-owner session, actor null) and the API (runtime role,
 * actor = the verified operator).
 */
export interface SqlExecutor {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

/**
 * Run the functions from the API's runtime connection, as the app role (the
 * runtime login is NOINHERIT: it holds EXECUTE only after SET ROLE).
 */
export function prismaExecutor(prisma: PrismaClient): SqlExecutor {
  return {
    query: async (sql, params = []) => ({
      rows: await prisma.$transaction(async (tx) => {
        // Constant statement: no user input reaches SET ROLE.
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${APP_DB_ROLE}`);
        return tx.$queryRawUnsafe(sql, ...params);
      }),
    }),
  };
}

export class OperatorRequiredError extends Error {
  constructor() {
    super('Platform operator required');
    this.name = 'OperatorRequiredError';
  }
}

const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;

/**
 * A page from an `app_ops_*_page` function, asked for `limit + 1` rows (see `ask`): rows carry `total`;
 * the cursor is the last shown row's (key, id), present only when another row follows.
 */
export function opsPage<T>(found: Record<string, unknown>[], request: PageRequest, keyOf: (row: Record<string, unknown>) => string | Date, idOf: (row: Record<string, unknown>) => string, map: (row: Record<string, unknown>) => T): PageResult<T> {
  const page = found.slice(0, request.limit);
  const last = page.at(-1);
  return {
    items: page.map(map),
    nextCursor: last && found.length > request.limit ? encodeCursor(keyOf(last), idOf(last)) : null,
    total: Number(found[0]?.['total'] ?? 0),
    limit: request.limit,
  };
}

/** Rows to ask a page function for: one more than the page, to know whether another follows. */
export const ask = (request: PageRequest) => request.limit + 1;

/** The (key, id) a page continues after, as the function's parameters; a cursor of another kind starts over. */
export function after(request: PageRequest, kind: 'text' | 'time'): [string | Date | null, string | null] {
  const position = decodeCursor(request.cursor);
  if (!position || typeof position.key !== 'string') return [null, null];
  return [kind === 'time' ? new Date(position.key) : position.key, position.id];
}

/** Call an `app_ops_*` function; a refusal (42501) becomes OperatorRequiredError. */
export async function callOps<T>(sql: SqlExecutor, text: string, params: unknown[]): Promise<T[]> {
  try {
    return rows<T>(await sql.query(text, params));
  } catch (error) {
    // 42501 (insufficient privilege) from the functions: not an operator, or an action they refuse.
    // pg reports it as `code`; Prisma wraps it as P2010 with the database code in `meta.code`.
    const failure = error as { code?: string; meta?: { code?: string }; message?: string };
    if (failure.code === '42501' || failure.meta?.code === '42501' || /\b42501\b|operator required/i.test(String(failure.message))) throw new OperatorRequiredError();
    throw error;
  }
}

export interface PendingOrganization {
  slug: string;
  name: string;
  ssoRequested: boolean;
  createdAt: Date;
  owners: string;
}

export interface OperatorOrganization {
  id: string;
  slug: string;
  name: string;
  status: string;
  authMethod: string;
  ssoRequested: boolean;
  createdAt: Date;
  owners: string;
  members: number;
  deals: { pre: number; diligence: number; post: number };
  aiTokens: { input: number; output: number };
  flags: { pilotMode: boolean; liveConnectors: boolean };
}

export interface OperatorUser {
  userId: string;
  displayName: string;
  email: string | null;
  organizationId: string;
  organizationName: string;
  role: string;
  status: string;
  platformOperator: boolean;
}

export interface BugListRow {
  id: string;
  number: number;
  organizationId: string;
  organizationName: string;
  dealId: string | null;
  reporterUserId: string | null;
  trigger: string;
  title: string;
  severity: string;
  status: string;
  occurrences: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  hasScreenshot: boolean;
}

/** A reporter's own report: what they sent and where it stands; never operator notes or raw context. */
export interface MyBugRow {
  id: string;
  number: number;
  dealId: string | null;
  trigger: string;
  title: string;
  severity: string;
  status: string;
  occurrences: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  updatedAt: Date;
  route: string | null;
  hasScreenshot: boolean;
  hasReply: boolean;
}

export interface MyBugDetailRow extends MyBugRow {
  whatHappened: string | null;
  expected: string | null;
  reply: string | null;
  screenshot: Uint8Array | null;
  screenshotType: string | null;
}

export interface BugDetailRow extends BugListRow {
  fingerprint: string;
  whatHappened: string | null;
  expected: string | null;
  context: Record<string, unknown>;
  internalNotes: string | null;
  reporterNote: string | null;
  screenshot: Uint8Array | null;
  screenshotType: string | null;
}

export const num = (value: unknown) => Number(value ?? 0);

export const operatorOps = {
  async isOperator(sql: SqlExecutor, userId: string): Promise<boolean> {
    const [row] = await callOps<{ ok: boolean }>(sql, 'SELECT app_is_platform_operator($1::uuid) AS ok', [userId]);
    return row?.ok === true;
  },

  async pendingOrganizations(sql: SqlExecutor, actor: string | null): Promise<PendingOrganization[]> {
    return (
      await callOps<{ slug: string; name: string; sso_requested: boolean; created_at: Date; owners: string }>(sql, 'SELECT * FROM app_ops_pending_organizations($1::uuid)', [actor])
    ).map((row) => ({ slug: row.slug, name: row.name, ssoRequested: row.sso_requested, createdAt: new Date(row.created_at), owners: row.owners }));
  },

  async decideOrganization(sql: SqlExecutor, actor: string | null, slug: string, decision: 'approve' | 'reject') {
    const [row] = await callOps<{ outcome: 'changed' | 'unchanged' | 'not-found'; organization_name: string | null; status: string | null; owner_emails: string[] }>(
      sql,
      'SELECT * FROM app_ops_decide_organization($1::uuid, $2, $3)',
      [actor, slug, decision],
    );
    return { outcome: row?.outcome ?? 'not-found', name: row?.organization_name ?? null, status: row?.status ?? null, ownerEmails: row?.owner_emails ?? [] };
  },

  /** Organizations, newest first, a page at a time (T-126); counts are computed for the page only. */
  async organizationsPage(sql: SqlExecutor, actor: string, filter: { query?: string | null }, request: PageRequest): Promise<PageResult<OperatorOrganization & { mcpEnabled: boolean }>> {
    const [afterAt, afterId] = after(request, 'time');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_organizations_page($1::uuid, $2, $3::timestamptz, $4::uuid, $5::int)', [actor, filter.query ?? null, afterAt, afterId, ask(request)]);
    return opsPage(found, request, (row) => new Date(row['created_at'] as string), (row) => String(row['id']), (row) => ({ ...((row) => ({
      id: String(row['id']),
      slug: String(row['slug']),
      name: String(row['name']),
      status: String(row['status']),
      authMethod: String(row['auth_method']),
      ssoRequested: row['sso_requested'] === true,
      createdAt: new Date(row['created_at'] as string),
      owners: String(row['owners'] ?? ''),
      members: num(row['members']),
      deals: { pre: num(row['deals_pre']), diligence: num(row['deals_diligence']), post: num(row['deals_post']) },
      aiTokens: { input: num(row['ai_input_tokens']), output: num(row['ai_output_tokens']) },
      flags: { pilotMode: row['pilot_mode'] === true, liveConnectors: row['live_connectors'] !== false },
    }))(row), mcpEnabled: row['mcp_enabled'] === true }));
  },

  async setOrganizationStatus(sql: SqlExecutor, actor: string, organizationId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<boolean> {
    const [row] = await callOps<{ ok: boolean }>(sql, 'SELECT app_ops_set_organization_status($1::uuid, $2::uuid, $3) AS ok', [actor, organizationId, status]);
    return row?.ok === true;
  },

  async setFlags(sql: SqlExecutor, actor: string, organizationId: string, flags: { pilotMode: boolean; liveConnectors: boolean }): Promise<void> {
    // The function returns void; cast so drivers can read the row.
    await callOps(sql, 'SELECT app_ops_set_flags($1::uuid, $2::uuid, $3, $4)::text AS done', [actor, organizationId, flags.pilotMode, flags.liveConnectors]);
  },

  /** MCP for an organization (T-084): off until an operator turns it on. Audited (org.mcp_enabled / org.mcp_disabled). */
  async setMcp(sql: SqlExecutor, actor: string, organizationId: string, enabled: boolean): Promise<void> {
    await callOps(sql, 'SELECT app_ops_set_mcp($1::uuid, $2::uuid, $3)::text AS done', [actor, organizationId, enabled]);
  },

  /** Bank accounts one pact may connect through Plaid (T-200d): the operator's setting, else 5. */
  async bankAccountCap(sql: SqlExecutor, actor: string, organizationId: string): Promise<number> {
    const [row] = await callOps<{ cap: number }>(sql, 'SELECT app_ops_bank_account_cap($1::uuid, $2::uuid) AS cap', [actor, organizationId]);
    return Number(row?.cap ?? 5);
  },

  /** Audited (org.bank_account_cap_set); 1–25. */
  async setBankAccountCap(sql: SqlExecutor, actor: string, organizationId: string, cap: number): Promise<void> {
    await callOps(sql, 'SELECT app_ops_set_bank_account_cap($1::uuid, $2::uuid, $3::int)::text AS done', [actor, organizationId, cap]);
  },

  /** The flags of the caller's own organization; defaults when none were set. */
  async organizationFlags(sql: SqlExecutor, organizationId: string, userId: string): Promise<{ pilotMode: boolean; liveConnectors: boolean }> {
    const [row] = await callOps<{ pilot_mode: boolean; live_connectors: boolean }>(sql, 'SELECT * FROM app_organization_flags($1::uuid, $2::uuid)', [organizationId, userId]);
    return { pilotMode: row?.pilot_mode === true, liveConnectors: row ? row.live_connectors !== false : true };
  },

  /** Whether the caller's organization is fixture-only (a demo organization, T-202): no connection may go live. */
  async organizationFixtureOnly(sql: SqlExecutor, organizationId: string, userId: string): Promise<boolean> {
    const [row] = await callOps<{ fixture_only: boolean }>(sql, 'SELECT app_organization_fixture_only($1::uuid, $2::uuid) AS fixture_only', [organizationId, userId]);
    return row?.fixture_only === true;
  },

  /** Platform usage totals (Usage & health). */
  async usageTotals(sql: SqlExecutor, actor: string): Promise<{ organizations: number; aiTokens: { input: number; output: number } }> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_usage_totals($1::uuid)', [actor]);
    return { organizations: num(row?.['organizations']), aiTokens: { input: num(row?.['ai_input_tokens']), output: num(row?.['ai_output_tokens']) } };
  },

  /** Users (one row per membership), by organization then name, a page at a time (T-126). */
  async usersPage(sql: SqlExecutor, actor: string, filter: { organizationId?: string | null; query?: string | null }, request: PageRequest): Promise<PageResult<OperatorUser & { membershipId: string }>> {
    const [afterKey, afterId] = after(request, 'text');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_users_page($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::int)', [actor, filter.organizationId ?? null, filter.query ?? null, afterKey, afterId, ask(request)]);
    return opsPage(found, request, (row) => String(row['sort_key']), (row) => String(row['membership_id']), (row) => ({
      membershipId: String(row['membership_id']),
      userId: String(row['user_id']),
      displayName: String(row['display_name']),
      email: (row['email'] as string | null) ?? null,
      organizationId: String(row['organization_id']),
      organizationName: String(row['organization_name']),
      role: String(row['role']),
      status: String(row['status']),
      platformOperator: row['platform_operator'] === true,
    }));
  },

  async setMemberStatus(sql: SqlExecutor, actor: string, organizationId: string, userId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<boolean> {
    const [row] = await callOps<{ ok: boolean }>(sql, 'SELECT app_ops_set_member_status($1::uuid, $2::uuid, $3::uuid, $4) AS ok', [actor, organizationId, userId, status]);
    return row?.ok === true;
  },

  /** Connections, by organization, provider and name, with their last run, a page at a time (T-126). */
  async connectionsPage(sql: SqlExecutor, actor: string, request: PageRequest) {
    const [afterKey, afterId] = after(request, 'text');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_connections_page($1::uuid, $2, $3::uuid, $4::int)', [actor, afterKey, afterId, ask(request)]);
    return opsPage(found, request, (row) => String(row['sort_key']), (row) => String(row['id']), (row) => ({
      organizationName: String(row['organization_name']),
      provider: String(row['provider']),
      displayName: String(row['display_name']),
      connectionStatus: String(row['connection_status']),
      lastRunStatus: (row['last_run_status'] as string | null) ?? null,
      lastRunAt: row['last_run_at'] ? new Date(row['last_run_at'] as string) : null,
      lastError: (row['last_error'] as string | null) ?? null,
    }));
  },

  /** Platform audit events, newest first, a page at a time (T-126). */
  async auditEventsPage(sql: SqlExecutor, actor: string, filter: { action?: string | null }, request: PageRequest) {
    const [afterAt, afterId] = after(request, 'time');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_ops_audit_events_page($1::uuid, $2, $3::timestamptz, $4::uuid, $5::int)', [actor, filter.action ?? null, afterAt, afterId, ask(request)]);
    return opsPage(found, request, (row) => new Date(row['occurred_at'] as string), (row) => String(row['id']), (row) => ({
      occurredAt: new Date(row['occurred_at'] as string),
      organizationName: String(row['organization_name']),
      actorName: (row['actor_name'] as string | null) ?? null,
      action: String(row['action']),
      targetType: String(row['target_type']),
      targetId: (row['target_id'] as string | null) ?? null,
    }));
  },

  async fileBug(
    sql: SqlExecutor,
    input: {
      organizationId: string;
      dealId: string | null;
      reporterUserId: string | null;
      trigger: string;
      fingerprint: string;
      title: string;
      whatHappened: string | null;
      expected: string | null;
      severity: string;
      context: Record<string, unknown>;
      screenshot: Uint8Array | null;
      screenshotType: string | null;
    },
  ): Promise<{ id: string; number: number; deduplicated: boolean }> {
    const [row] = await callOps<{ id: string; number: number; deduplicated: boolean }>(
      sql,
      'SELECT * FROM app_bug_file($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::bytea, $12)',
      [
        input.organizationId,
        input.dealId,
        input.reporterUserId,
        input.trigger,
        input.fingerprint,
        input.title,
        input.whatHappened,
        input.expected,
        input.severity,
        JSON.stringify(input.context),
        input.screenshot ? Buffer.from(input.screenshot) : null,
        input.screenshotType,
      ],
    );
    if (!row) throw new Error('Bug was not filed');
    return { id: row.id, number: Number(row.number), deduplicated: row.deduplicated };
  },

  /** Bug reports, most recently seen first, filtered in the database, a page at a time (T-126). */
  async bugsPage(sql: SqlExecutor, actor: string, filter: { mine: boolean; status?: string | null; severity?: string | null }, request: PageRequest): Promise<PageResult<BugListRow>> {
    const [afterAt, afterId] = after(request, 'time');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_bug_list_page($1::uuid, $2, $3, $4, $5::timestamptz, $6::uuid, $7::int)', [actor, filter.mine, filter.status ?? null, filter.severity ?? null, afterAt, afterId, ask(request)]);
    return opsPage(found, request, (row) => new Date(row['last_seen_at'] as string), (row) => String(row['id']), bugRow);
  },

  async bug(sql: SqlExecutor, actor: string, id: string): Promise<BugDetailRow | null> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_bug_get($1::uuid, $2::uuid)', [actor, id]);
    if (!row) return null;
    const [reply] = await callOps<{ note: string | null }>(sql, 'SELECT app_bug_reply_get($1::uuid, $2::uuid) AS note', [actor, id]);
    return {
      ...bugRow(row),
      hasScreenshot: row['screenshot'] != null,
      fingerprint: String(row['fingerprint']),
      whatHappened: (row['what_happened'] as string | null) ?? null,
      expected: (row['expected'] as string | null) ?? null,
      context: (row['context'] as Record<string, unknown>) ?? {},
      internalNotes: (row['internal_notes'] as string | null) ?? null,
      reporterNote: reply?.note ?? null,
      screenshot: row['screenshot'] ? new Uint8Array(row['screenshot'] as Uint8Array) : null,
      screenshotType: (row['screenshot_type'] as string | null) ?? null,
    };
  },

  async triageBug(sql: SqlExecutor, actor: string, id: string, input: { status: string; severity: string; internalNotes: string | null; reporterNote: string | null }): Promise<boolean> {
    const [row] = await callOps<{ ok: boolean }>(sql, 'SELECT app_bug_triage_v2($1::uuid, $2::uuid, $3, $4, $5, $6) AS ok', [actor, id, input.status, input.severity, input.internalNotes, input.reporterNote]);
    return row?.ok === true;
  },

  /** The caller's own reports (any signed-in user; scoped to them in SQL). */
  async myBugs(sql: SqlExecutor, actor: string): Promise<MyBugRow[]> {
    return (await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_bug_mine_list($1::uuid)', [actor])).map(myBugRow);
  },

  /** One of the caller's own reports; null for anyone else's. */
  async myBug(sql: SqlExecutor, actor: string, id: string): Promise<MyBugDetailRow | null> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_bug_mine_get($1::uuid, $2::uuid)', [actor, id]);
    if (!row) return null;
    return {
      ...myBugRow(row),
      whatHappened: (row['what_happened'] as string | null) ?? null,
      expected: (row['expected'] as string | null) ?? null,
      reply: (row['reporter_note'] as string | null) ?? null,
      screenshot: row['screenshot'] ? new Uint8Array(row['screenshot'] as Uint8Array) : null,
      screenshotType: (row['screenshot_type'] as string | null) ?? null,
    };
  },
};

function myBugRow(row: Record<string, unknown>): MyBugRow {
  return {
    id: String(row['id']),
    number: num(row['number']),
    dealId: (row['deal_id'] as string | null) ?? null,
    trigger: String(row['trigger']),
    title: String(row['title']),
    severity: String(row['severity']),
    status: String(row['status']),
    occurrences: num(row['occurrences']),
    firstSeenAt: new Date(row['first_seen_at'] as string),
    lastSeenAt: new Date(row['last_seen_at'] as string),
    updatedAt: new Date(row['updated_at'] as string),
    route: (row['route'] as string | null) ?? null,
    hasScreenshot: row['has_screenshot'] === true,
    hasReply: row['has_reply'] === true,
  };
}

function bugRow(row: Record<string, unknown>): BugListRow {
  return {
    id: String(row['id']),
    number: num(row['number']),
    organizationId: String(row['organization_id']),
    organizationName: String(row['organization_name']),
    dealId: (row['deal_id'] as string | null) ?? null,
    reporterUserId: (row['reporter_user_id'] as string | null) ?? null,
    trigger: String(row['trigger']),
    title: String(row['title']),
    severity: String(row['severity']),
    status: String(row['status']),
    occurrences: num(row['occurrences']),
    firstSeenAt: new Date(row['first_seen_at'] as string),
    lastSeenAt: new Date(row['last_seen_at'] as string),
    hasScreenshot: row['has_screenshot'] === true,
  };
}
