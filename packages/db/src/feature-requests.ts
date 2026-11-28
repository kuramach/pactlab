import { after, ask, callOps, num, opsPage, type SqlExecutor } from './ops';
import type { PageRequest, PageResult } from './pagination';

/**
 * Feature requests from the help chat (T-176): thin typed wrappers over the `app_feature_request_*`
 * SECURITY DEFINER functions, in the bug-inbox style (T-072). Submitting and a requester's own list need no
 * operator; everything else checks the actor is a platform operator in SQL.
 */
export type FeatureRequestStatus = 'SUBMITTED' | 'IN_TRIAGE' | 'NEEDS_INFO' | 'APPROVAL_PENDING' | 'APPROVED' | 'DECLINED' | 'MERGED' | 'SHIPPED';

export interface FeatureRequestSubmitInput {
  surface: 'SITE' | 'APP';
  locale: string;
  page: string;
  title: string;
  description: string;
  excerpt: unknown[];
  /** A signed-in requester, with the organization they asked from; or null with an email for a site visitor. */
  userId: string | null;
  organizationId: string | null;
  email: string | null;
}

export interface FeatureRequestSubmitResult {
  id: string;
  number: number;
  /** False when the same requester had already asked: their existing proposal. */
  created: boolean;
  /** A near-duplicate for the triager to confirm; never merged on its own. */
  similarTo: string | null;
  /** The earlier decision on a similar request (declined, approved or shipped), with a decline's reason. */
  earlierStatus: string | null;
  earlierReason: string | null;
}

export interface FeatureRequestRow {
  id: string;
  number: number;
  title: string;
  surface: 'SITE' | 'APP';
  locale: string;
  page: string;
  status: FeatureRequestStatus;
  supporters: number;
  similarTo: string | null;
  similarNumber: number | null;
  similarStatus: string | null;
  similarReason: string | null;
  decisionReason: string | null;
  taskId: string | null;
  createdAt: Date;
}

export interface FeatureRequestDetailRow {
  id: string;
  number: number;
  title: string;
  description: string;
  surface: 'SITE' | 'APP';
  locale: string;
  page: string;
  excerpt: unknown[];
  status: FeatureRequestStatus;
  similarTo: string | null;
  mergedInto: string | null;
  decisionReason: string | null;
  infoQuestion: string | null;
  infoReply: string | null;
  taskDraft: Record<string, unknown> | null;
  taskId: string | null;
  taskFile: string | null;
  prUrl: string | null;
  whatsNewUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeatureRequestSupporterRow {
  userId: string | null;
  organizationName: string | null;
  email: string | null;
  locale: string;
  createdAt: Date;
}

export interface MyFeatureRequestRow {
  id: string;
  number: number;
  title: string;
  description: string;
  status: FeatureRequestStatus;
  declinedReason: string | null;
  question: string | null;
  taskId: string | null;
  prUrl: string | null;
  whatsNewUrl: string | null;
  askedAt: Date;
  updatedAt: Date;
}

export type FeatureRequestOutcome = 'changed' | 'unchanged' | 'not-found' | 'invalid-state';
export interface FeatureRequestChange {
  outcome: FeatureRequestOutcome;
  number: number | null;
  title: string | null;
  /** Everyone attached who has an address, to tell of the change. */
  emails: string[];
}

const str = (value: unknown) => (value as string | null) ?? null;
const date = (value: unknown) => new Date(value as string);

function change(row: Record<string, unknown> | undefined): FeatureRequestChange {
  return { outcome: (row?.['outcome'] as FeatureRequestOutcome | undefined) ?? 'not-found', number: row?.['number'] == null ? null : num(row['number']), title: str(row?.['title']), emails: (row?.['emails'] as string[] | null) ?? [] };
}

export const featureRequests = {
  async submit(sql: SqlExecutor, input: FeatureRequestSubmitInput): Promise<FeatureRequestSubmitResult> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_submit($1, $2, $3, $4, $5, $6::jsonb, $7::uuid, $8::uuid, $9)', [
      input.surface,
      input.locale,
      input.page,
      input.title,
      input.description,
      JSON.stringify(input.excerpt),
      input.userId,
      input.organizationId,
      input.email,
    ]);
    if (!row) throw new Error('Feature request was not stored');
    return { id: String(row['id']), number: num(row['number']), created: row['created'] === true, similarTo: str(row['similar_to']), earlierStatus: str(row['earlier_status']), earlierReason: str(row['earlier_reason']) };
  },

  /** The queue, newest first, a page at a time; `query` searches title, wording and decline reasons (so a repeat resurfaces the earlier decision). */
  async page(sql: SqlExecutor, actor: string, filter: { status?: string | null; query?: string | null }, request: PageRequest): Promise<PageResult<FeatureRequestRow>> {
    const [afterAt, afterId] = after(request, 'time');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_page($1::uuid, $2, $3, $4::timestamptz, $5::uuid, $6::int)', [actor, filter.status ?? null, filter.query ?? null, afterAt, afterId, ask(request)]);
    return opsPage(found, request, (row) => date(row['created_at']), (row) => String(row['id']), (row) => ({
      id: String(row['id']),
      number: num(row['number']),
      title: String(row['title']),
      surface: row['surface'] as 'SITE' | 'APP',
      locale: String(row['locale']),
      page: String(row['page']),
      status: row['status'] as FeatureRequestStatus,
      supporters: num(row['supporters']),
      similarTo: str(row['similar_to']),
      similarNumber: row['similar_number'] == null ? null : num(row['similar_number']),
      similarStatus: str(row['similar_status']),
      similarReason: str(row['similar_reason']),
      decisionReason: str(row['decision_reason']),
      taskId: str(row['task_id']),
      createdAt: date(row['created_at']),
    }));
  },

  async get(sql: SqlExecutor, actor: string, id: string): Promise<FeatureRequestDetailRow | null> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_get($1::uuid, $2::uuid)', [actor, id]);
    if (!row) return null;
    return {
      id: String(row['id']),
      number: num(row['number']),
      title: String(row['title']),
      description: String(row['description']),
      surface: row['surface'] as 'SITE' | 'APP',
      locale: String(row['locale']),
      page: String(row['page']),
      excerpt: (row['excerpt'] as unknown[]) ?? [],
      status: row['status'] as FeatureRequestStatus,
      similarTo: str(row['similar_to']),
      mergedInto: str(row['merged_into']),
      decisionReason: str(row['decision_reason']),
      infoQuestion: str(row['info_question']),
      infoReply: str(row['info_reply']),
      taskDraft: (row['task_draft'] as Record<string, unknown> | null) ?? null,
      taskId: str(row['task_id']),
      taskFile: str(row['task_file']),
      prUrl: str(row['pr_url']),
      whatsNewUrl: str(row['whats_new_url']),
      createdAt: date(row['created_at']),
      updatedAt: date(row['updated_at']),
    };
  },

  async supporters(sql: SqlExecutor, actor: string, id: string): Promise<FeatureRequestSupporterRow[]> {
    const rows = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_supporters($1::uuid, $2::uuid)', [actor, id]);
    return rows.map((row) => ({ userId: str(row['user_id']), organizationName: str(row['organization_name']), email: str(row['email']), locale: String(row['locale']), createdAt: date(row['created_at']) }));
  },

  /** start | reject (text: the optional reason) | ask (text: the question) | reopen (text: the reply). */
  async decide(sql: SqlExecutor, actor: string, id: string, action: 'start' | 'reject' | 'ask' | 'reopen', text: string | null): Promise<FeatureRequestChange> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_decide($1::uuid, $2::uuid, $3, $4)', [actor, id, action, text]);
    return change(row);
  },

  async merge(sql: SqlExecutor, actor: string, id: string, into: string): Promise<{ outcome: FeatureRequestOutcome; supporters: number }> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_merge($1::uuid, $2::uuid, $3::uuid)', [actor, id, into]);
    return { outcome: (row?.['outcome'] as FeatureRequestOutcome | undefined) ?? 'not-found', supporters: num(row?.['supporters']) };
  },

  async approve(sql: SqlExecutor, actor: string, id: string, draft: Record<string, unknown>): Promise<FeatureRequestOutcome> {
    const [row] = await callOps<{ outcome: FeatureRequestOutcome }>(sql, 'SELECT * FROM app_feature_request_approve($1::uuid, $2::uuid, $3::jsonb)', [actor, id, JSON.stringify(draft)]);
    return row?.outcome ?? 'not-found';
  },

  /** The workflow's callback: the task file exists. */
  async taskFiled(sql: SqlExecutor, id: string, taskId: string, taskFile: string): Promise<FeatureRequestChange> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_task_filed($1::uuid, $2, $3)', [id, taskId, taskFile]);
    return change(row);
  },

  async linkTask(sql: SqlExecutor, actor: string, id: string, taskId: string, taskFile: string): Promise<FeatureRequestChange> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_link_task($1::uuid, $2::uuid, $3, $4)', [actor, id, taskId, taskFile]);
    return change(row);
  },

  async ship(sql: SqlExecutor, actor: string, id: string, input: { prUrl: string | null; whatsNewUrl: string | null; shipped: boolean }): Promise<FeatureRequestChange> {
    const [row] = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_ship($1::uuid, $2::uuid, $3, $4, $5)', [actor, id, input.prUrl, input.whatsNewUrl, input.shipped]);
    return change(row);
  },

  /** The caller's own requests, scoped to them in SQL. */
  async minePage(sql: SqlExecutor, actor: string, request: PageRequest): Promise<PageResult<MyFeatureRequestRow>> {
    const [afterAt, afterId] = after(request, 'time');
    const found = await callOps<Record<string, unknown>>(sql, 'SELECT * FROM app_feature_request_mine_page($1::uuid, $2::timestamptz, $3::uuid, $4::int)', [actor, afterAt, afterId, ask(request)]);
    return opsPage(found, request, (row) => date(row['created_at']), (row) => String(row['id']), (row) => ({
      id: String(row['id']),
      number: num(row['number']),
      title: String(row['title']),
      description: String(row['description']),
      status: row['status'] as FeatureRequestStatus,
      declinedReason: str(row['decision_reason']),
      question: str(row['info_question']),
      taskId: str(row['task_id']),
      prUrl: str(row['pr_url']),
      whatsNewUrl: str(row['whats_new_url']),
      askedAt: date(row['created_at']),
      updatedAt: date(row['updated_at']),
    }));
  },

  async reply(sql: SqlExecutor, actor: string, id: string, text: string): Promise<boolean> {
    const [row] = await callOps<{ ok: boolean }>(sql, 'SELECT app_feature_request_reply($1::uuid, $2::uuid, $3) AS ok', [actor, id, text]);
    return row?.ok === true;
  },
};
