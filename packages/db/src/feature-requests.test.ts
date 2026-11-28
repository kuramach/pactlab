import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { featureRequests } from './feature-requests';
import { OperatorRequiredError } from './ops';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

const input = (overrides: Partial<Parameters<typeof featureRequests.submit>[1]>) => ({
  surface: 'SITE' as const,
  locale: 'en',
  page: '/pricing',
  title: 'Export the valuation to PowerPoint',
  description: 'I would like to export the valuation summary as PowerPoint slides.',
  excerpt: [{ role: 'user', text: 'can I export to PowerPoint?' }],
  userId: null,
  organizationId: null,
  email: 'visitor@example.test',
  ...overrides,
});

describe('feature request proposals (T-176)', { timeout: 60_000 }, () => {
  let db: TestDatabase;
  let operator: SyntheticTenant;
  let member: SyntheticTenant;
  let other: SyntheticTenant;

  beforeAll(async () => {
    db = await startTestDatabase();
    operator = await createSyntheticTenant(db.owner, 'Ops');
    member = await createSyntheticTenant(db.owner, 'Member');
    other = await createSyntheticTenant(db.owner, 'Other');
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [operator.userId]);
    await db.owner.query(`UPDATE users SET email = 'member@example.test' WHERE id = $1`, [member.userId]);
  }, 90_000);
  afterAll(async () => db?.stop());

  it('stores a request from a visitor with an email, groups a similar one as a suggestion, and merges only when confirmed', async () => {
    const first = await featureRequests.submit(db.owner, input({}));
    expect(first).toMatchObject({ created: true, similarTo: null });
    // The same visitor asking again is their own proposal, not a new one.
    expect(await featureRequests.submit(db.owner, input({}))).toMatchObject({ id: first.id, created: false });

    const second = await featureRequests.submit(db.owner, input({ surface: 'APP', userId: member.userId, organizationId: member.organizationId, email: null, title: 'Please export valuation to PowerPoint slides', description: 'Valuation export as slides' }));
    expect(second).toMatchObject({ created: true, similarTo: first.id });
    // Suggested, never merged: both are still listed, and the first has one requester.
    const queue = await featureRequests.page(db.owner, operator.userId, {}, { limit: 50 });
    expect(queue.items.map((item) => item.id)).toEqual(expect.arrayContaining([first.id, second.id]));
    expect(queue.items.find((item) => item.id === first.id)?.supporters).toBe(1);

    expect(await featureRequests.merge(db.owner, operator.userId, second.id, first.id)).toEqual({ outcome: 'changed', supporters: 2 });
    expect((await featureRequests.supporters(db.owner, operator.userId, first.id)).length).toBe(2);
    // The signed-in requester now sees the surviving proposal.
    expect((await featureRequests.minePage(db.owner, member.userId, { limit: 50 })).items.map((item) => item.id)).toEqual([first.id]);
  });

  it('refuses everyone but an operator, and shows a requester only their own', async () => {
    await expect(featureRequests.page(db.owner, member.userId, {}, { limit: 10 })).rejects.toBeInstanceOf(OperatorRequiredError);
    await expect(featureRequests.decide(db.owner, member.userId, '00000000-0000-7000-8000-000000000001', 'start', null)).rejects.toBeInstanceOf(OperatorRequiredError);
    await expect(featureRequests.approve(db.owner, other.userId, '00000000-0000-7000-8000-000000000001', {})).rejects.toBeInstanceOf(OperatorRequiredError);
    expect((await featureRequests.minePage(db.owner, other.userId, { limit: 10 })).items).toEqual([]);
  });

  it('does not store a request with no requester', async () => {
    await expect(featureRequests.submit(db.owner, input({ email: null, title: 'Anonymous drive-by', description: 'No one to follow up with' }))).rejects.toThrow(/requester is required/);
  });

  it('declines with a reason, resurfaces it for a repeat request, and shows the requester the reason', async () => {
    const asked = await featureRequests.submit(db.owner, input({ userId: member.userId, organizationId: member.organizationId, email: null, title: 'Dark mode for the whole app', description: 'A dark theme please' }));
    expect(await featureRequests.decide(db.owner, operator.userId, asked.id, 'start', null)).toMatchObject({ outcome: 'changed' });
    const declined = await featureRequests.decide(db.owner, operator.userId, asked.id, 'reject', 'Not planned this year');
    expect(declined).toMatchObject({ outcome: 'changed', title: 'Dark mode for the whole app' });
    expect((await featureRequests.minePage(db.owner, member.userId, { limit: 10 })).items.find((item) => item.id === asked.id)).toMatchObject({ status: 'DECLINED', declinedReason: 'Not planned this year' });

    const again = await featureRequests.submit(db.owner, input({ title: 'Dark theme for app', description: 'Dark mode please for the whole app' }));
    expect(again).toMatchObject({ created: true, similarTo: asked.id, earlierStatus: 'DECLINED', earlierReason: 'Not planned this year' });
    // The declined request stays searchable.
    expect((await featureRequests.page(db.owner, operator.userId, { query: 'not planned' }, { limit: 10 })).items.map((item) => item.id)).toContain(asked.id);
    // Already decided: it cannot be declined twice.
    expect(await featureRequests.decide(db.owner, operator.userId, asked.id, 'reject', 'again')).toMatchObject({ outcome: 'invalid-state' });
  });

  it('asks for information, reopens on the requester\'s reply, and approves only once a task exists', async () => {
    const asked = await featureRequests.submit(db.owner, input({ userId: member.userId, organizationId: member.organizationId, email: null, title: 'Bulk upload of leases', description: 'Upload many leases in one go' }));
    const question = await featureRequests.decide(db.owner, operator.userId, asked.id, 'ask', 'Which lease formats?');
    expect(question).toMatchObject({ outcome: 'changed' });
    expect(question.emails.length).toBe(1);
    expect((await featureRequests.minePage(db.owner, member.userId, { limit: 10 })).items.find((item) => item.id === asked.id)).toMatchObject({ status: 'NEEDS_INFO', question: 'Which lease formats?' });
    expect(await featureRequests.reply(db.owner, other.userId, asked.id, 'not mine')).toBe(false);
    expect(await featureRequests.reply(db.owner, member.userId, asked.id, 'PDF and Word')).toBe(true);

    expect(await featureRequests.approve(db.owner, operator.userId, asked.id, { engine: 'claude' })).toBe('changed');
    // Approved by the operator, but no task yet: the requester is not told "approved".
    expect((await featureRequests.minePage(db.owner, member.userId, { limit: 10 })).items.find((item) => item.id === asked.id)?.status).toBe('IN_TRIAGE');
    await expect(featureRequests.taskFiled(db.owner, asked.id, 'T-999; DROP', 'tasks/ready/T-999.md')).rejects.toThrow();
    expect(await featureRequests.taskFiled(db.owner, asked.id, 'T-300', 'tasks/ready/T-300.md')).toMatchObject({ outcome: 'changed', emails: expect.any(Array) });
    expect(await featureRequests.taskFiled(db.owner, asked.id, 'T-300', 'tasks/ready/T-300.md')).toMatchObject({ outcome: 'unchanged' });
    expect((await featureRequests.minePage(db.owner, member.userId, { limit: 10 })).items.find((item) => item.id === asked.id)).toMatchObject({ status: 'APPROVED', taskId: 'T-300' });
    expect(await featureRequests.ship(db.owner, operator.userId, asked.id, { prUrl: 'https://github.com/x/y/pull/1', whatsNewUrl: null, shipped: true })).toMatchObject({ outcome: 'changed' });
    expect((await featureRequests.minePage(db.owner, member.userId, { limit: 10 })).items.find((item) => item.id === asked.id)?.status).toBe('SHIPPED');
  });
});
