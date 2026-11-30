import type { Release } from './release';

/**
 * Hot deploys (T-205, ADR 0079): how an open tab learns that Pactlab was updated under it.
 * The tab never reloads by itself: it shows a banner, and the person refreshes when ready.
 */

/** How often an open tab asks which release runs. The API re-reads its release every five minutes. */
export const VERSION_POLL_MS = 3 * 60_000;

/** Whether the release the API reports now differs from the one the page was loaded on. */
export function releaseChanged(loadedOn: Release | null, now: Release | null): boolean {
  if (!loadedOn || !now) return false;
  // A local build reports no commit worth comparing.
  if (loadedOn.sha === 'local' || now.sha === 'local') return false;
  return loadedOn.sha !== now.sha || (loadedOn.version ?? null) !== (now.version ?? null);
}

/** Reads `/health`'s body; null for anything that is not a release. */
export function parseRelease(body: unknown): Release | null {
  if (!body || typeof body !== 'object') return null;
  const { version, sha } = body as { version?: unknown; sha?: unknown };
  if (typeof sha !== 'string' || sha === '') return null;
  return { version: typeof version === 'string' ? version : null, sha };
}

/**
 * A Server Action the server no longer has: the tab was loaded on an earlier release. Next.js throws
 * `UnrecognizedActionError` (`unstable_isUnrecognizedActionError`); its name and message are checked
 * too, because an error that crossed a boundary may have lost its prototype.
 */
export function isStaleActionError(error: unknown, isUnrecognized: (e: unknown) => boolean): boolean {
  if (isUnrecognized(error)) return true;
  if (!(error instanceof Error)) return false;
  return error.name === 'UnrecognizedActionError' || /Server Action "[^"]*" was not found on the server/.test(error.message);
}
