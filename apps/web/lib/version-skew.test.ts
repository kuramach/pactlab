import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readDeploymentId } from '../deployment-id';
import { isStaleActionError, parseRelease, releaseChanged, VERSION_POLL_MS } from './version-skew';

describe('an open tab learns of a new release (T-205)', () => {
  const a = { version: 'v2026.11.4', sha: 'aaaaaaa1' };
  it('sees a change of commit or of release tag, and nothing else', () => {
    expect(releaseChanged(a, a)).toBe(false);
    expect(releaseChanged(a, { version: 'v2026.11.5', sha: 'bbbbbbb2' })).toBe(true);
    expect(releaseChanged(a, { version: null, sha: 'bbbbbbb2' })).toBe(true);
    expect(releaseChanged({ version: null, sha: 'aaaaaaa1' }, { version: 'v2026.11.4', sha: 'aaaaaaa1' })).toBe(true);
  });
  it('says nothing when either side is unknown or a local build', () => {
    expect(releaseChanged(null, a)).toBe(false);
    expect(releaseChanged(a, null)).toBe(false);
    expect(releaseChanged({ version: null, sha: 'local' }, a)).toBe(false);
  });
  it('reads /health and refuses anything else', () => {
    expect(parseRelease({ status: 'ok', service: 'api', version: 'v2026.11.4', sha: 'aaaaaaa1' })).toEqual(a);
    expect(parseRelease({ sha: 'x', version: 3 })).toEqual({ sha: 'x', version: null });
    expect(parseRelease({ sha: '' })).toBeNull();
    expect(parseRelease('nope')).toBeNull();
  });
  it('polls every few minutes, never faster than once a minute', () => {
    expect(VERSION_POLL_MS).toBeGreaterThanOrEqual(60_000);
    expect(VERSION_POLL_MS).toBeLessThanOrEqual(5 * 60_000);
  });
  it('recognises a Server Action from an earlier release, and only that', () => {
    const never = () => false;
    expect(isStaleActionError(new Error('x'), () => true)).toBe(true);
    const stale = new Error('Server Action "7f3a" was not found on the server. \nRead more: …');
    expect(isStaleActionError(stale, never)).toBe(true);
    const named = Object.assign(new Error('gone'), { name: 'UnrecognizedActionError' });
    expect(isStaleActionError(named, never)).toBe(true);
    expect(isStaleActionError(new Error('Network down'), never)).toBe(false);
    expect(isStaleActionError('Server Action "x" was not found on the server', never)).toBe(false);
  });
});

describe('the web build carries its deployment id (T-205)', () => {
  const file = (content: string | null) => {
    const dir = mkdtempSync(join(tmpdir(), 'dpl-'));
    const path = join(dir, '.deployment-id');
    if (content !== null) writeFileSync(path, content);
    return pathToFileURL(path);
  };
  it('reads the commit the deploy wrote', () => {
    expect(readDeploymentId(file('0123abcd\n'), {})).toBe('0123abcd');
  });
  it('prefers NEXT_DEPLOYMENT_ID', () => {
    expect(readDeploymentId(file('0123abcd'), { NEXT_DEPLOYMENT_ID: 'from-env' })).toBe('from-env');
  });
  it('has none locally, and never a malformed one', () => {
    expect(readDeploymentId(file(null), {})).toBeUndefined();
    expect(readDeploymentId(file('not ok; rm -rf'), {})).toBeUndefined();
  });
});
