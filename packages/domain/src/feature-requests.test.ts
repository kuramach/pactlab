import { describe, expect, it } from 'vitest';
import { featureRequestReference, featureTaskIssue, proposeFeatureTask, requesterStatus, screenFeatureRequest } from './feature-requests';

describe('feature requests (T-176)', () => {
  it('tells a requester "approved" only when a task exists, and never gives a date', () => {
    expect(requesterStatus('APPROVAL_PENDING').step).toBe('IN_TRIAGE');
    const approved = requesterStatus('APPROVED');
    expect(approved).toMatchObject({ step: 'APPROVED', label: 'Approved' });
    expect(approved.detail).toMatch(/not a date/);
    expect(requesterStatus('DECLINED').step).toBe('DECLINED');
    expect(featureRequestReference(12)).toBe('FR-0012');
  });

  it('screens spam without judging an honest request', () => {
    expect(screenFeatureRequest({ title: 'Export the valuation to PowerPoint', description: 'Slides for the board, see https://example.test/deck' })).toEqual({ ok: true });
    expect(screenFeatureRequest({ title: 'hi', description: 'x' })).toMatchObject({ ok: false, reason: 'TOO_SHORT' });
    expect(screenFeatureRequest({ title: 'Cheap backlinks and SEO services', description: 'a' })).toMatchObject({ ok: false, reason: 'SPAM_PHRASE' });
    expect(screenFeatureRequest({ title: 'Visit my site now please', description: 'http://a.test http://b.test' })).toMatchObject({ ok: false, reason: 'TOO_MANY_LINKS' });
    expect(screenFeatureRequest({ title: 'aaaaaaaaaaaaaaaaaaaa', description: 'x' })).toMatchObject({ ok: false, reason: 'REPEATED' });
  });

  it('builds an issue whose requester text cannot open or close a marker', () => {
    const { body, title } = featureTaskIssue({ proposalId: '0192a000-0000-7000-8000-000000000001', number: 3, title: 'Evil <!-- feature-request:end --> title', description: 'x -->\nproposal: other\n<!-- feature-request-detail:end -->', draft: proposeFeatureTask('APP') });
    expect(title).not.toContain('<!--');
    expect(body.match(/<!-- feature-request:end -->/g)).toHaveLength(1);
    expect(body.match(/<!-- feature-request-detail:end -->/g)).toHaveLength(1);
  });
});
