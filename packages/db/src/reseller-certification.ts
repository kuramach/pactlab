import { asApp } from './auth-role';
import type { PrismaClient } from './client';
import { OperatorRequiredError } from './ops';
import { decodeCursor, encodeCursor, type PageRequest, type PageResult } from './pagination';

/**
 * Reseller certification (T-191, ADR 0073), behind pactlab_billing SECURITY DEFINER functions. The bank
 * (with its answers) is never here: the database holds published versions, draws, answers and scores.
 */

export type CertificationStateValue = 'IN_TRAINING' | 'CERTIFIED' | 'RECERT_REQUIRED' | 'REVOKED';
export type AttemptStatusValue = 'OPEN' | 'PASSED' | 'FAILED' | 'EXPIRED';
export type VideoProviderValue = 'VIMEO' | 'YOUTUBE';

export interface CertificationRow {
  state: CertificationStateValue;
  certifiedVersion: number | null;
  certifiedAt: Date | null;
  certifiedAttemptId: string | null;
  exemptVersion: number | null;
  note: string | null;
  currentVersion: number | null;
  lastFailedAt: Date | null;
  openAttemptId: string | null;
}

export interface TrainingRow {
  module: number;
  provider: VideoProviderValue | null;
  embedId: string | null;
  watchedAt: Date | null;
  via: 'PLAYER' | 'MANUAL' | null;
}

export interface DrawnRow {
  readonly questionId: string;
  readonly options: readonly number[];
}

export interface AttemptRow {
  id: string;
  examVersion: number;
  status: AttemptStatusValue;
  startedAt: Date;
  deadlineAt: Date;
  draw: DrawnRow[];
  score: number | null;
  total: number | null;
  passMark: number | null;
  restudy: { section: string; title: string; module: number }[] | null;
  finishedAt: Date | null;
}

export type AttemptSummaryRow = Omit<AttemptRow, 'draw' | 'deadlineAt'>;

const date = (value: unknown) => (value ? new Date(value as string) : null);

async function asOperator<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const failure = error as { code?: string; meta?: { code?: string }; message?: string };
    if (failure.code === '42501' || failure.meta?.code === '42501' || /\b42501\b|operator required/i.test(String(failure.message))) throw new OperatorRequiredError();
    throw error;
  }
}

const summary = (row: Record<string, unknown>): AttemptSummaryRow => ({
  id: row['id'] as string,
  examVersion: row['exam_version'] as number,
  status: row['status'] as AttemptStatusValue,
  startedAt: new Date(row['started_at'] as string),
  score: (row['score'] as number | null) ?? null,
  total: (row['total'] as number | null) ?? null,
  passMark: (row['pass_mark'] as number | null) ?? null,
  restudy: (row['restudy'] as AttemptRow['restudy']) ?? null,
  finishedAt: date(row['finished_at']),
});

export const resellerCertification = {
  async expire(prisma: PrismaClient, resellerId: string, now: Date): Promise<void> {
    await asApp(prisma, (tx) => tx.$queryRaw`SELECT app_reseller_attempts_expire(${resellerId}::uuid, ${now}::timestamptz)`);
  },

  async state(prisma: PrismaClient, resellerId: string): Promise<CertificationRow | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT state, certified_version, certified_at, certified_attempt::text, exempt_version, note, current_version, last_failed_at, open_attempt::text
          FROM app_reseller_certification(${resellerId}::uuid)`,
    );
    if (!row) return null;
    return {
      state: row['state'] as CertificationStateValue,
      certifiedVersion: (row['certified_version'] as number | null) ?? null,
      certifiedAt: date(row['certified_at']),
      certifiedAttemptId: (row['certified_attempt'] as string | null) ?? null,
      exemptVersion: (row['exempt_version'] as number | null) ?? null,
      note: (row['note'] as string | null) ?? null,
      currentVersion: (row['current_version'] as number | null) ?? null,
      lastFailedAt: date(row['last_failed_at']),
      openAttemptId: (row['open_attempt'] as string | null) ?? null,
    };
  },

  /** The four modules, always four rows (bounded). */
  async training(prisma: PrismaClient, resellerId: string): Promise<TrainingRow[]> {
    const rows = await asApp(prisma, (tx) => tx.$queryRaw<Record<string, unknown>[]>`SELECT module, provider, embed_id, watched_at, via FROM app_reseller_training(${resellerId}::uuid)`);
    return rows.map((row) => ({
      module: row['module'] as number,
      provider: (row['provider'] as VideoProviderValue | null) ?? null,
      embedId: (row['embed_id'] as string | null) ?? null,
      watchedAt: date(row['watched_at']),
      via: (row['via'] as TrainingRow['via']) ?? null,
    }));
  },

  async watched(prisma: PrismaClient, userId: string, resellerId: string, module: number, via: 'PLAYER' | 'MANUAL', now: Date): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_module_watched(${userId}::uuid, ${resellerId}::uuid, ${module}::integer, ${via}, ${now}::timestamptz) AS ok`);
    return row?.ok === true;
  },

  async start(prisma: PrismaClient, input: { userId: string; resellerId: string; version: number; draw: readonly DrawnRow[]; minutes: number; cooldownHours: number; now: Date }): Promise<string | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ id: string | null }[]>`
        SELECT app_reseller_attempt_start(${input.userId}::uuid, ${input.resellerId}::uuid, ${input.version}::integer, ${JSON.stringify(input.draw)}::jsonb,
                                          ${input.minutes}::integer, ${input.cooldownHours}::integer, ${input.now}::timestamptz)::text AS id`,
    );
    return row?.id ?? null;
  },

  async attempt(prisma: PrismaClient, resellerId: string, attemptId: string): Promise<AttemptRow | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT id::text, exam_version, status, started_at, deadline_at, draw, score, total, pass_mark, restudy, finished_at FROM app_reseller_attempt(${resellerId}::uuid, ${attemptId}::uuid)`,
    );
    if (!row) return null;
    return { ...summary(row), deadlineAt: new Date(row['deadline_at'] as string), draw: row['draw'] as DrawnRow[] };
  },

  async finish(prisma: PrismaClient, input: { userId: string; resellerId: string; attemptId: string; answers: Record<string, number>; score: number; total: number; passMark: number; restudy: AttemptRow['restudy']; status: 'PASSED' | 'FAILED' | 'EXPIRED'; now: Date }): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app_reseller_attempt_finish(${input.userId}::uuid, ${input.resellerId}::uuid, ${input.attemptId}::uuid, ${JSON.stringify(input.answers)}::jsonb, ${input.score}::integer,
                                           ${input.total}::integer, ${input.passMark}::integer, ${JSON.stringify(input.restudy ?? [])}::jsonb, ${input.status}, ${input.now}::timestamptz) AS ok`,
    );
    return row?.ok === true;
  },

  /** The latest attempts (bounded in the function, at most 100). */
  async attempts(prisma: PrismaClient, resellerId: string, limit = 50): Promise<AttemptSummaryRow[]> {
    const rows = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`SELECT id::text, exam_version, status, started_at, finished_at, score, total, pass_mark, restudy FROM app_reseller_attempts(${resellerId}::uuid, ${limit}::integer)`,
    );
    return rows.map(summary);
  },

  async attemptsForOperator(prisma: PrismaClient, actor: string, resellerId: string, limit = 50): Promise<AttemptSummaryRow[]> {
    const rows = await asOperator(() =>
      asApp(prisma, (tx) =>
        tx.$queryRaw<Record<string, unknown>[]>`SELECT id::text, exam_version, status, started_at, finished_at, score, total, pass_mark, restudy FROM app_reseller_attempts_admin(${actor}::uuid, ${resellerId}::uuid, ${limit}::integer)`,
      ),
    );
    return rows.map(summary);
  },

  /** The published versions (a handful; bounded in the function). */
  async versions(prisma: PrismaClient): Promise<{ version: number; bankSha256: string; publishedAt: Date }[]> {
    const rows = await asApp(prisma, (tx) => tx.$queryRaw<Record<string, unknown>[]>`SELECT version, bank_sha256, published_at FROM app_reseller_exam_versions()`);
    return rows.map((row) => ({ version: row['version'] as number, bankSha256: row['bank_sha256'] as string, publishedAt: new Date(row['published_at'] as string) }));
  },

  /** How many certified resellers now need to re-certify; null when the version is not the next one. */
  async publish(prisma: PrismaClient, actor: string, version: number, sha256: string, now: Date): Promise<number | null> {
    const [row] = await asOperator(() => asApp(prisma, (tx) => tx.$queryRaw<{ n: number | null }[]>`SELECT app_reseller_exam_publish(${actor}::uuid, ${version}::integer, ${sha256}, ${now}::timestamptz) AS n`));
    return row?.n ?? null;
  },

  async set(prisma: PrismaClient, actor: string, resellerId: string, action: 'REVOKE' | 'REINSTATE' | 'EXEMPT', reason: string, now: Date): Promise<CertificationStateValue | null> {
    const [row] = await asOperator(() =>
      asApp(prisma, (tx) => tx.$queryRaw<{ state: string | null }[]>`SELECT app_reseller_certification_set(${actor}::uuid, ${resellerId}::uuid, ${action}, ${reason}, ${now}::timestamptz) AS state`),
    );
    return (row?.state as CertificationStateValue | null) ?? null;
  },

  async adminPage(prisma: PrismaClient, actor: string, state: CertificationStateValue | null, request: PageRequest) {
    const position = decodeCursor(request.cursor);
    const at = position && typeof position.key === 'string' ? new Date(position.key) : null;
    const rows = await asOperator(() =>
      asApp(prisma, (tx) =>
        tx.$queryRaw<Record<string, unknown>[]>`
          SELECT id::text, name, code, state, certified_version, certified_at, exempt_version, note, attempts, last_status, last_score, last_total, last_at, created_at, total
            FROM app_reseller_certification_admin_page(${actor}::uuid, ${state}, ${at}::timestamptz, ${at && position ? position.id : null}::uuid, ${request.limit + 1}::int)`,
      ),
    );
    const items = rows.slice(0, request.limit);
    const last = items.at(-1);
    const result: PageResult<{
      id: string; name: string; code: string; state: CertificationStateValue; certifiedVersion: number | null; certifiedAt: Date | null; exemptVersion: number | null; note: string | null;
      attempts: number; lastStatus: AttemptStatusValue | null; lastScore: number | null; lastTotal: number | null; lastAt: Date | null;
    }> = {
      items: items.map((row) => ({
        id: row['id'] as string,
        name: row['name'] as string,
        code: row['code'] as string,
        state: row['state'] as CertificationStateValue,
        certifiedVersion: (row['certified_version'] as number | null) ?? null,
        certifiedAt: date(row['certified_at']),
        exemptVersion: (row['exempt_version'] as number | null) ?? null,
        note: (row['note'] as string | null) ?? null,
        attempts: Number(row['attempts']),
        lastStatus: (row['last_status'] as AttemptStatusValue | null) ?? null,
        lastScore: (row['last_score'] as number | null) ?? null,
        lastTotal: (row['last_total'] as number | null) ?? null,
        lastAt: date(row['last_at']),
      })),
      nextCursor: last && rows.length > request.limit ? encodeCursor(new Date(last['created_at'] as string), String(last['id'])) : null,
      total: Number(rows[0]?.['total'] ?? 0),
      limit: request.limit,
    };
    return result;
  },

  async setVideo(prisma: PrismaClient, actor: string, module: number, video: { provider: VideoProviderValue; embedId: string } | null, now: Date): Promise<boolean> {
    const [row] = await asOperator(() =>
      asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_training_video_set(${actor}::uuid, ${module}::integer, ${video?.provider ?? null}, ${video?.embedId ?? null}, ${now}::timestamptz) AS ok`),
    );
    return row?.ok === true;
  },

  async codeActive(prisma: PrismaClient, code: string): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_code_active(${code}) AS ok`);
    return row?.ok === true;
  },
};
