import { describe, expect, it } from 'vitest';
import { failureHint, sourceHealth } from './sources';

const run = (status: string, issuesCount = 0) => ({
  id: 'r',
  status,
  connectorVersion: 'v',
  recordsSeen: 1,
  recordsCreated: 1,
  issuesCount,
  errorClass: null,
  completedAt: null,
});

describe('sourceHealth', () => {
  it('distinguishes clean, gappy, failed and never-synced sources', () => {
    expect(sourceHealth({ lastSyncRun: run('SUCCEEDED') })).toBe('synced');
    expect(sourceHealth({ lastSyncRun: run('SUCCEEDED', 3) })).toBe('issues');
    expect(sourceHealth({ lastSyncRun: run('FAILED') })).toBe('failed');
    expect(sourceHealth({ lastSyncRun: run('RUNNING') })).toBe('never');
    expect(sourceHealth({ lastSyncRun: null })).toBe('never');
  });

  it('reads a GitHub account by its repositories together (T-056)', () => {
    const summary = (counts: Partial<Record<'SYNCED' | 'ISSUES' | 'FAILED' | 'RATE_LIMITED' | 'RUNNING' | 'NEVER' | 'REMOVED', number>>) => ({ SYNCED: 0, ISSUES: 0, FAILED: 0, RATE_LIMITED: 0, RUNNING: 0, NEVER: 0, REMOVED: 0, ...counts });
    expect(sourceHealth({ lastSyncRun: null, repositorySummary: summary({ SYNCED: 3 }) })).toBe('synced');
    expect(sourceHealth({ lastSyncRun: null, repositorySummary: summary({ SYNCED: 2, NEVER: 1 }) })).toBe('issues');
    expect(sourceHealth({ lastSyncRun: null, repositorySummary: summary({ SYNCED: 2, FAILED: 1 }) })).toBe('failed');
    expect(sourceHealth({ lastSyncRun: null, repositorySummary: summary({ NEVER: 4 }) })).toBe('never');
  });

  it('explains permission failures without provider detail', () => {
    expect(failureHint('GitHubAdapterError:PERMISSION_DENIED')).toMatch(/permission/);
    expect(failureHint('GitHubAdapterError:RATE_LIMITED')).toMatch(/rate limit/);
    expect(failureHint('GitHubAdapterError')).toMatch(/permission/);
    expect(failureHint(null)).toMatch(/Retry/);
  });
});
