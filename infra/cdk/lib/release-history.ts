import type { EnvironmentName } from '../config';

/**
 * Every release's image tags (T-205, ADR 0079), newest first, in the SSM parameter `/pactlab/<env>/releases`.
 * The deploy appends one after its smoke test; rollback.yml reads it to find the release to go back to and
 * re-applies the stack with that release's already-built images: no build.
 */
export interface ReleaseImages {
  readonly web: string;
  readonly api: string;
  readonly worker: string;
  readonly tools: string;
}

export interface ReleaseRecord {
  /** The commit deployed (the release's tag points at it, when it has one). */
  readonly sha: string;
  readonly version: string | null;
  readonly images: ReleaseImages;
  /** The newest migration folder in that commit: what its schema expects. */
  readonly migration: string | null;
  readonly at: string;
  /** The GitHub Actions run, as a link. */
  readonly run: string | null;
  readonly via: 'deploy' | 'rollback';
  /** Rolled back from: never the default target of the next rollback. */
  readonly rolledBack?: boolean;
}

/** An SSM standard parameter holds 4 KB; eight records fit with room. */
export const RELEASE_HISTORY_KEEP = 8;
export const releaseHistoryParameter = (env: EnvironmentName) => `/pactlab/${env}/releases`;

const TAG = /^[0-9a-f]{7,40}$/;
const VERSION = /^v\d{4}\.\d{2}\.\d+$/;

function isRecord(value: unknown): value is ReleaseRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<ReleaseRecord>;
  const images = r.images as Partial<ReleaseImages> | undefined;
  return (
    typeof r.sha === 'string' &&
    TAG.test(r.sha) &&
    (r.version === null || (typeof r.version === 'string' && VERSION.test(r.version))) &&
    !!images &&
    (['web', 'api', 'worker', 'tools'] as const).every((k) => typeof images[k] === 'string' && TAG.test(images[k] as string)) &&
    typeof r.at === 'string' &&
    (r.via === 'deploy' || r.via === 'rollback')
  );
}

/** The parameter's value; anything unreadable is left out, never guessed. Missing parameter: an empty history. */
export function parseHistory(raw: string | null | undefined): ReleaseRecord[] {
  if (!raw || raw.trim() === '' || raw.trim() === 'none') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
}

/** The history with `record` on top. A rollback marks the release it replaced, so the next rollback skips it. */
export function recordRelease(history: readonly ReleaseRecord[], record: ReleaseRecord): ReleaseRecord[] {
  if (!isRecord(record)) throw new Error('A release record needs a commit and four image tags');
  const rest = history.map((entry, index) => (index === 0 && record.via === 'rollback' && entry.sha !== record.sha ? { ...entry, rolledBack: true } : entry));
  return [record, ...rest].slice(0, RELEASE_HISTORY_KEEP);
}

/**
 * A contract migration removes what earlier code still needs (ADR 0019: migrations are expand/migrate/contract).
 * Its folder name says so, with a double underscore so it never collides with a feature about contracts
 * (`20261219000200_contract_scrub` is an expand migration): `<timestamp>_<name>__contract`. There are none today.
 */
export const isContractMigration = (folder: string) => /__contract$/.test(folder.split('/').filter(Boolean).pop() ?? '');

/** Migration folders out of `git diff --name-only` paths (`packages/db/prisma/migrations/<folder>/migration.sql`). */
export function migrationFolders(paths: readonly string[]): string[] {
  const folders = new Set<string>();
  for (const path of paths) {
    const match = /packages\/db\/prisma\/migrations\/([^/]+)\//.exec(path);
    if (match?.[1]) folders.add(match[1]);
  }
  return [...folders].sort();
}

export type RollbackPlan =
  | { readonly kind: 'ok'; readonly current: ReleaseRecord; readonly target: ReleaseRecord; readonly context: readonly string[]; readonly summary: string }
  | { readonly kind: 'refused'; readonly message: string };

const label = (r: ReleaseRecord) => (r.version ? `${r.version} (${r.sha.slice(0, 8)})` : `commit ${r.sha.slice(0, 8)}`);

/**
 * What rollback.yml applies. The target is `wanted` (a release tag such as v2026.11.4, or a commit of 7+
 * characters), else the newest earlier release that was not itself rolled back. Refused when the history does
 * not know it, or when a contract migration ran since it (`addedMigrations`: migration folders added between the
 * target's commit and the running one).
 */
export function rollbackPlan(input: { readonly env: EnvironmentName; readonly history: readonly ReleaseRecord[]; readonly wanted?: string | null; readonly addedMigrations: readonly string[] }): RollbackPlan {
  const { env, history } = input;
  const current = history[0];
  if (!current) return { kind: 'refused', message: `No release is recorded for ${env} yet: nothing to roll back to. Deploy once with T-205's deploy, then a rollback can find the previous release.` };
  const wanted = input.wanted?.trim() || null;
  const earlier = history.slice(1).filter((r) => r.sha !== current.sha);
  let target: ReleaseRecord | undefined;
  if (wanted) {
    if (!VERSION.test(wanted) && !TAG.test(wanted)) return { kind: 'refused', message: `“${wanted}” is neither a release tag (v2026.11.4) nor a commit.` };
    target = earlier.find((r) => r.version === wanted || (TAG.test(wanted) && r.sha.startsWith(wanted)));
    if (!target) return { kind: 'refused', message: `${wanted} is not among ${env}'s last ${RELEASE_HISTORY_KEEP} releases (other than the one running, ${label(current)}).` };
  } else {
    target = earlier.find((r) => !r.rolledBack);
    if (!target) return { kind: 'refused', message: `${env} has no earlier release to go back to (running ${label(current)}).` };
  }
  const contracts = input.addedMigrations.filter(isContractMigration);
  if (contracts.length > 0) {
    return {
      kind: 'refused',
      message: `Refused: ${contracts.length === 1 ? 'a contract migration' : 'contract migrations'} ran since ${label(target)} (${contracts.join(', ')}). That release's code expects what the migration removed. Fix forward with a new release instead.`,
    };
  }
  const c = (key: string, value: string) => `-c pactlab:${env}:${key}=${value}`;
  const context = [
    c('imageTag', target.sha),
    c('webImageTag', target.images.web),
    c('apiImageTag', target.images.api),
    c('workerImageTag', target.images.worker),
    c('toolsImageTag', target.images.tools),
    ...(target.version ? [c('releaseVersion', target.version)] : []),
  ];
  return { kind: 'ok', current, target, context, summary: `Roll ${env} back from ${label(current)} to ${label(target)}: web ${target.images.web.slice(0, 8)}, api ${target.images.api.slice(0, 8)}, worker ${target.images.worker.slice(0, 8)}. No build.` };
}
