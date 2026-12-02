import type {
  AskingPriceView,
  ImportTargetView,
  BillingSystemView,
  DealPartiesResponse,
  DealsSummaryView,
  Page,
  DealSummary,
  ImportMappingBody,
  ImportGuidanceBody,
  ImportPreviewView,
  ImportProgressView,
  ImportResultsView,
  ImportResultView,
  SourcePlanResponse,
  SourceUploadView,
  StartPactCommand,
  UploadDetailView,
} from '@pactlab/contracts';
import type { EvidenceItemView, EvidenceLineage, ImportLineageEntry, ImportRecordFields, WithdrawalResultView } from '@pactlab/domain';
import { redirect } from 'next/navigation';
import { organizationAccessToken } from '../../../../lib/auth0';
import { publicEnv } from '../../../../lib/env';
import { demoBlockedPath, signInAgainPath } from '../../../../lib/step-up';

export type ApiResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'signed-out' }
  | { kind: 'forbidden' }
  | { kind: 'not-found' }
  | { kind: 'error'; requestId?: string };

export interface DealListItem {
  id: string;
  name: string;
  targetName: string;
  transactionType: string;
  stage: string;
  /** Pre-Diligence, Diligence or Post-Close (derived from the stage). */
  phase: 'PRE' | 'DILIGENCE' | 'POST';
  status: string;
  baseCurrency?: string;
  /** BUYER: buyer-led diligence. SELLER: the seller runs a bid process (T-097). */
  initiatedBy?: 'BUYER' | 'SELLER';
  parties?: DealSummary['parties'];
  askingPrice?: DealSummary['askingPrice'];
  /** The viewer's role on this deal; a DEAL_LEAD may delete it. */
  myRole?: string | null;
  /** When the live period ends, and whether it has: then the pact is read-only (T-087b). */
  liveUntil?: DealSummary['liveUntil'];
  readOnly?: DealSummary['readOnly'];
  /** Pack modules the pact switched on (T-199). */
  packModules?: DealSummary['packModules'];
}

export interface EvidencePage {
  items: EvidenceItemView[];
  nextCursor: string | null;
  /** Records matching the filters, across all pages. */
  total: number;
  /** Page size the API applied. */
  limit: number;
  types: string[];
}

/**
 * Every page of a paged list (T-126), for a set a screen needs whole and that people keep small:
 * accepted findings (each one reviewed by a person), for a valuation picker. Never for a list a
 * person scrolls; those use the Pager. Stops at 50 pages and says so, rather than cutting silently.
 */
export async function apiGetAll<T>(path: string): Promise<ApiResult<{ items: T[]; complete: boolean }>> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const result: ApiResult<Page<T>> = await apiGet<Page<T>>(`${path}${separator}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    if (result.kind !== 'ok') return result;
    items.push(...result.data.items);
    cursor = result.data.nextCursor;
    if (!cursor) return { kind: 'ok', data: { items, complete: true } };
  }
  return { kind: 'ok', data: { items, complete: false } };
}

/** Server-side API call. The browser never holds the token or calls the API directly. */
export async function apiGet<T>(path: string): Promise<ApiResult<T>> {
  const token = await organizationAccessToken();
  if (!token) return { kind: 'signed-out' };
  let response: Response;
  try {
    response = await fetch(new URL(path, publicEnv().NEXT_PUBLIC_API_ORIGIN), {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return { kind: 'error' };
  }
  if (response.ok) return { kind: 'ok', data: (await response.json()) as T };
  if (response.status === 401) return { kind: 'signed-out' };
  if (response.status === 403) return { kind: 'forbidden' };
  if (response.status === 404) return { kind: 'not-found' };
  const problem = (await response.json().catch(() => ({}))) as { requestId?: string };
  return { kind: 'error', ...(problem.requestId ? { requestId: problem.requestId } : {}) };
}

/** `invalid` may name the business rule the API refused on (a 422 `code`, e.g. DRAG_NEEDS_PRICE). */
export type SendResult<T> = ApiResult<T> | { kind: 'conflict' } | { kind: 'invalid'; code?: string } | { kind: 'unavailable'; code?: string };

/** Server-side write; the browser never holds the token or calls the API directly. */
export async function apiSend<T>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<SendResult<T>> {
  const token = await organizationAccessToken();
  if (!token) return { kind: 'signed-out' };
  let response: Response;
  try {
    response = await fetch(new URL(path, publicEnv().NEXT_PUBLIC_API_ORIGIN), {
      method,
      headers: { ...headers, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    return { kind: 'error' };
  }
  if (response.ok) return { kind: 'ok', data: (await response.json()) as T };
  if (response.status === 422) {
    const code = ((await response.json().catch(() => null)) as { code?: unknown } | null)?.code;
    // A sensitive action on a sign-in over 8 hours old (T-112): sign in again, then come back.
    if (code === 'RECENT_SIGN_IN_REQUIRED') redirect(await signInAgainPath());
    // An outward action in a shared demo (T-113): back to the page, which says why.
    if (code === 'DEMO_NOT_AVAILABLE') redirect(await demoBlockedPath());
    return typeof code === 'string' && /^[A-Z][A-Z_]{2,40}$/.test(code) ? { kind: 'invalid', code } : { kind: 'invalid' };
  }
  if (response.status === 400) return { kind: 'invalid' };
  if (response.status === 401) return { kind: 'signed-out' };
  if (response.status === 403) return { kind: 'forbidden' };
  if (response.status === 404) return { kind: 'not-found' };
  if (response.status === 409) return { kind: 'conflict' };
  if (response.status === 503) {
    // A stable reason (e.g. AI_ACCESS: the environment's AWS sign-in expired), never provider text.
    const code = ((await response.json().catch(() => null)) as { code?: unknown } | null)?.code;
    return typeof code === 'string' && /^[A-Z][A-Z_]{2,40}$/.test(code) ? { kind: 'unavailable', code } : { kind: 'unavailable' };
  }
  return { kind: 'error' };
}

export function apiPost<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<SendResult<T>> {
  return apiSend<T>('POST', path, body, headers);
}

/** An import with its withdrawal and lineage (T-154): the API's upload views carry both. */
export type UploadRecordView = Omit<SourceUploadView, 'status'> & ImportRecordFields;
export type UploadDetailRecord = Omit<UploadDetailView, 'status'> & ImportRecordFields;

export type UploadFailure = 'conflict' | 'too-large' | 'too-many-rows' | 'not-text' | 'legacy-excel' | 'macros' | 'unreadable' | 'scanner' | 'forbidden' | 'signed-out' | 'error';

/** Server-side raw file upload (CSV, TSV or Excel); the browser never holds the token or calls the API directly. */
export async function apiUploadCsv(
  path: string,
  body: Uint8Array<ArrayBuffer>,
): Promise<{ kind: 'ok'; data: UploadDetailRecord } | { kind: UploadFailure }> {
  const token = await organizationAccessToken();
  if (!token) return { kind: 'signed-out' };
  let response: Response;
  try {
    response = await fetch(new URL(path, publicEnv().NEXT_PUBLIC_API_ORIGIN), {
      method: 'POST',
      // The API reads the format from the bytes and file name, not this header.
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
      body,
      cache: 'no-store',
    });
  } catch {
    return { kind: 'error' };
  }
  if (response.ok) return { kind: 'ok', data: (await response.json()) as UploadDetailRecord };
  if (response.status === 409) return { kind: 'conflict' };
  const code = ((await response.json().catch(() => null)) as { code?: string } | null)?.code;
  const byCode: Record<string, UploadFailure> = { LEGACY_EXCEL: 'legacy-excel', MACROS: 'macros', NOT_TEXT: 'not-text', TOO_MANY_ROWS: 'too-many-rows' };
  if (code && byCode[code]) return { kind: byCode[code] };
  const failures: Record<number, UploadFailure> = {
    401: 'signed-out',
    403: 'forbidden',
    413: 'too-large',
    415: 'not-text',
    422: 'unreadable',
    503: 'scanner',
  };
  return { kind: failures[response.status] ?? 'error' };
}

/** A connected source and what it last produced (`GET /v1/deals/:id/connections`). */
export interface DealSource {
  id: string;
  provider: string;
  displayName: string;
  mode: 'FIXTURE' | 'LIVE';
  status: string;
  /** History a GitHub or Jira source reads: months (24 unless chosen) or `ALL`; null for other providers (T-169). */
  lookbackMonths: number | 'ALL' | null;
  evidenceVisibility: 'BUYER_ONLY' | 'SHARED';
  lastSyncRun: {
    id: string;
    status: string;
    connectorVersion: string;
    recordsSeen: number;
    recordsCreated: number;
    issuesCount: number;
    errorClass: string | null;
    completedAt: string | null;
  } | null;
  evidenceCount: number;
  /** A GitHub account over many repositories (T-056): its repositories by state; null otherwise. */
  repositorySummary?: Record<RepositoryState, number> | null;
}

/** A repository of a GitHub account connection (T-056), with its latest sync. */
export const REPOSITORY_STATES = ['SYNCED', 'ISSUES', 'FAILED', 'RATE_LIMITED', 'RUNNING', 'NEVER', 'REMOVED'] as const;
export type RepositoryState = (typeof REPOSITORY_STATES)[number];
export interface RepositoryEntryView {
  connectionId: string;
  repository: string;
  state: RepositoryState;
  lastRun: { id: string; status: string; recordsSeen: number; issuesCount: number; errorClass: string | null; completedAt: string | null } | null;
  issues: { code: string; detail: string }[];
}
export interface RepositorySetView {
  connectionId: string;
  owner: string;
  displayName: string;
  mode: 'FIXTURE' | 'LIVE';
  method: 'APP' | 'TOKEN' | 'PUBLIC' | 'FIXTURE';
  summary: Record<RepositoryState, number>;
  repositories: Page<RepositoryEntryView>;
}
export type ConnectGitHubAccountBody =
  | { method: 'APP'; owner: string }
  | { method: 'PUBLIC'; owner: string; repositories: string[] }
  | { method: 'TOKEN'; owner: string; repositories: string[]; token: string };

export interface ValidationView {
  ok: boolean;
  checks: { name: 'reachability' | 'credentials' | 'scopes' | 'mappings'; status: 'PASS' | 'FAIL' | 'SKIPPED'; detail: string }[];
}

export type ConnectGitHubBody =
  | { method: 'APP'; repository: string; lookbackMonths?: number | 'ALL' }
  | { method: 'TOKEN'; repository: string; token: string; lookbackMonths?: number | 'ALL' };

export interface DealMember {
  id: string;
  userId: string;
  displayName: string;
  role: string;
  status: string;
}

export const dealsApi = {
  askingPrice: (dealId: string) =>
    apiGet<{ current: AskingPriceView | null; history: AskingPriceView[] }>(`/v1/deals/${encodeURIComponent(dealId)}/asking-price`),
  members: (dealId: string) => apiGet<{ items: DealMember[] }>(`/v1/deals/${encodeURIComponent(dealId)}/members`),
  /** The organization's members, a page at a time (T-126); `q` searches name or email. */
  organizationMembers: (params: { q?: string; limit?: number } = {}) =>
    apiGet<Page<{ userId: string; displayName: string; role: string }>>(`/v1/organization/members?${new URLSearchParams(Object.entries(params).flatMap(([key, value]) => (value ? [[key, String(value)]] : [])))}`),
  addMember: (dealId: string, userId: string, role: string) =>
    apiPost<DealMember>(`/v1/deals/${encodeURIComponent(dealId)}/members`, { userId, role }),
  githubApp: () => apiGet<{ configured: boolean; installUrl: string | null }>('/v1/github/app'),
  connectGitHub: (dealId: string, body: ConnectGitHubBody) =>
    apiPost<{ connection: { id: string; displayName: string }; validation: ValidationView }>(
      `/v1/deals/${encodeURIComponent(dealId)}/connections/github`,
      body,
    ),
  /** A GitHub account over many repositories (T-056). */
  connectGitHubAccount: (dealId: string, body: ConnectGitHubAccountBody) =>
    apiPost<{ connectionId: string }>(`/v1/deals/${encodeURIComponent(dealId)}/connections/github-account`, body),
  connectFixtureAccount: (dealId: string, owner: string) =>
    apiPost<{ connectionId: string }>(`/v1/deals/${encodeURIComponent(dealId)}/connections`, { provider: 'github_org', displayName: `${owner} (synthetic)`, mode: 'FIXTURE', config: { owner } }),
  repositorySet: (dealId: string, connectionId: string, query: { cursor?: string | undefined; state?: RepositoryState | undefined }) =>
    apiGet<RepositorySetView>(
      `/v1/deals/${encodeURIComponent(dealId)}/connections/${encodeURIComponent(connectionId)}/repositories?${new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value ? [[key, value]] : [])))}`,
    ),
  refreshRepositories: (dealId: string, connectionId: string) =>
    apiPost<{ added: string[]; removed: string[]; restored: string[]; truncated: boolean }>(`/v1/deals/${encodeURIComponent(dealId)}/connections/${encodeURIComponent(connectionId)}/repositories/refresh`, {}),
  syncRepositories: (dealId: string, connectionId: string, scope: 'ALL' | 'UNFINISHED', idempotencyKey: string) =>
    apiPost<{ requested: number; replayed: number }>(`/v1/deals/${encodeURIComponent(dealId)}/connections/${encodeURIComponent(connectionId)}/repository-syncs`, { scope }, { 'idempotency-key': idempotencyKey }),
  requestSync: (dealId: string, connectionId: string, idempotencyKey: string) =>
    apiPost<{ id: string; status: string; recordsCreated: number; errorClass: string | null }>(
      `/v1/deals/${encodeURIComponent(dealId)}/sync-runs`,
      { connectionId },
      { 'idempotency-key': idempotencyKey },
    ),
  startPact: (command: StartPactCommand) => apiPost<DealSummary>('/v1/pacts', command),
  billingSystems: () => apiGet<{ items: BillingSystemView[] }>('/v1/billing-import/systems'),
  /** A page of the pact's imports; `UPLOADED` keeps those still waiting for a person (T-213g2). */
  uploads: (dealId: string, cursor?: string, status?: 'UPLOADED') => {
    const query = new URLSearchParams({ ...(cursor ? { cursor } : {}), ...(status ? { status } : {}) }).toString();
    return apiGet<Page<UploadRecordView>>(`/v1/deals/${encodeURIComponent(dealId)}/uploads${query ? `?${query}` : ''}`);
  },
  upload: (dealId: string, uploadId: string) =>
    apiGet<UploadDetailRecord>(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}`),
  /** Withdraw an import with a reason (T-154): its data stops counting; what used it is flagged. */
  withdrawUpload: (dealId: string, uploadId: string, reason: string) =>
    apiPost<{ upload: UploadRecordView; result: WithdrawalResultView }>(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/withdraw`, { reason }),
  /** Re-import a withdrawn import: a corrected file, or (no body) the stored original again. */
  reimportUpload: (dealId: string, uploadId: string, file?: { fileName: string; body: Uint8Array<ArrayBuffer> }) =>
    file
      ? apiUploadCsv(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/reimport?${new URLSearchParams({ fileName: file.fileName }).toString()}`, file.body)
      : apiPost<UploadDetailRecord>(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/reimport`, {}),
  /** What an import picked up, which metrics read it and what it raised (Kumar, 2026-11-25). */
  uploadResults: (dealId: string, uploadId: string) => apiGet<ImportResultsView>(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/results`),
  /** The import's chain: v1 withdrawn (reason) → v2 active. Manage rights only. */
  uploadHistory: (dealId: string, uploadId: string) =>
    apiGet<{ chain: ImportLineageEntry[] }>(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/history`),
  /** CSV import targets the deal's pack offers (billing first), with template headers. */
  importTargets: (dealId: string) => apiGet<{ items: ImportTargetView[] }>(`/v1/deals/${encodeURIComponent(dealId)}/import-targets`),
  uploadCsv: (dealId: string, system: string, fileName: string, body: Uint8Array<ArrayBuffer>, target?: string, instructions?: string) =>
    apiUploadCsv(
      `/v1/deals/${encodeURIComponent(dealId)}/uploads?${new URLSearchParams({ system, fileName, ...(target ? { target } : {}), ...(instructions !== undefined ? { instructions } : {}) }).toString()}`,
      body,
    ),
  previewImport: (dealId: string, uploadId: string, mapping: ImportMappingBody) =>
    apiPost<ImportPreviewView>(
      `/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/preview`,
      { mapping },
    ),
  selectSheet: (dealId: string, uploadId: string, choice: string | { sheet?: string; headerRow?: number; guidance?: ImportGuidanceBody }) =>
    apiPost<UploadDetailView>(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/sheet`, typeof choice === 'string' ? { sheet: choice } : choice),
  /** Read an upload afresh, past a saved format (ADR 0042). */
  readFresh: (dealId: string, uploadId: string) => apiPost<UploadDetailView>(`/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/read-fresh`, {}),
  /** Import a spreadsheet already filed in the pact's documents. */
  importDocument: (dealId: string, documentId: string, target: string) =>
    apiPost<UploadDetailView>(`/v1/deals/${encodeURIComponent(dealId)}/documents/${encodeURIComponent(documentId)}/import`, { target }),
  importProgress: (dealId: string, runId: string) =>
    apiGet<ImportProgressView>(`/v1/deals/${encodeURIComponent(dealId)}/import-runs/${encodeURIComponent(runId)}`),
  cancelUpload: (dealId: string, uploadId: string) =>
    apiSend<SourceUploadView>('POST', `/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/cancel`, {}),
  runImport: (dealId: string, uploadId: string, mapping: ImportMappingBody) =>
    apiPost<ImportResultView>(
      `/v1/deals/${encodeURIComponent(dealId)}/uploads/${encodeURIComponent(uploadId)}/import`,
      { mapping },
    ),
  parties: (dealId: string) => apiGet<DealPartiesResponse>(`/v1/deals/${encodeURIComponent(dealId)}/parties`),
  sourcePlan: (dealId: string) => apiGet<SourcePlanResponse>(`/v1/deals/${encodeURIComponent(dealId)}/source-plan`),
  sources: (dealId: string) => apiGet<{ items: DealSource[] }>(`/v1/deals/${encodeURIComponent(dealId)}/connections`),
  /** The caller's pacts, a page at a time (T-126); `q` searches names and targets, `phase` narrows, in the database. */
  list: (params: { q?: string; phase?: string; cursor?: string; limit?: number } = {}) =>
    apiGet<Page<DealListItem>>(`/v1/deals?${new URLSearchParams(Object.entries(params).flatMap(([key, value]) => (value ? [[key, String(value)]] : [])))}`),
  /** Counts across every pact (the home page). */
  summary: () => apiGet<DealsSummaryView>('/v1/deals/summary'),
  get: (dealId: string) => apiGet<DealListItem>(`/v1/deals/${encodeURIComponent(dealId)}`),
  evidence: (dealId: string, query: string) =>
    apiGet<EvidencePage>(
      `/v1/deals/${encodeURIComponent(dealId)}/evidence${query ? `?${query}` : ''}`,
    ),
  lineage: (dealId: string, evidenceId: string) =>
    apiGet<EvidenceLineage>(
      `/v1/deals/${encodeURIComponent(dealId)}/evidence/${encodeURIComponent(evidenceId)}/lineage`,
    ),
};
