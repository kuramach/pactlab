import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contactDispatch, contacts } from './contacts';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
// Synthetic LINE user ids (`U` + 32 hex digits); never a real one.
const LINE_A = `U${'a'.repeat(31)}1`;
const LINE_B = `U${'b'.repeat(31)}2`;

/**
 * T-182: a LINE link is made only after both LINE Login and the friend step, `unfollow` ends it at once,
 * the state token works once and only for the person who started it, and the month's sends are counted.
 */
describe('LINE channels', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'linea');
    b = await createSyntheticTenant(db.owner, 'lineb');
  }, 60_000);
  afterAll(async () => db?.stop());

  const audits = async (action: string, userId: string) =>
    (await db.owner.query<{ outcome: string }>(`SELECT outcome FROM audit_events WHERE action = $1 AND target_id = $2 ORDER BY occurred_at`, [action, userId])).rows.map((row) => row.outcome);
  const begin = (tenant: SyntheticTenant, token: string) => contacts.beginVerification(db.prisma, tenant.context, { kind: 'LINE', target: null, secretHash: hash(token), minutes: 10, consentText: null });

  it('links at once when the person is a friend already, with a state token that works once', async () => {
    await begin(a, 'state-a1');
    // Another person cannot use someone else's state token.
    expect(await contacts.lineLogin(db.prisma, b.context, { secretHash: hash('state-a1'), lineUserId: LINE_A, friend: true })).toBeNull();
    expect(await contacts.lineLogin(db.prisma, a.context, { secretHash: hash('state-a1'), lineUserId: LINE_A, friend: true })).toBe('LINKED');
    expect(await contacts.lineLogin(db.prisma, a.context, { secretHash: hash('state-a1'), lineUserId: LINE_A, friend: true })).toBeNull();
    expect((await contacts.channels(db.prisma, a.context)).map((channel) => [channel.kind, channel.handle])).toEqual([['LINE', LINE_A]]);
    expect(await contacts.channels(db.prisma, b.context)).toEqual([]);
    expect(await audits('contact.line_connected', a.userId)).toEqual(['SUCCEEDED']);
  });

  it('waits for the follow webhook when the person is not a friend yet, and a follow alone links no one', async () => {
    expect(await contacts.lineFollow(db.prisma, LINE_B)).toBeNull();
    await begin(b, 'state-b1');
    expect(await contacts.lineLogin(db.prisma, b.context, { secretHash: hash('state-b1'), lineUserId: LINE_B, friend: false })).toBe('ADD_FRIEND');
    expect(await contacts.lineWaiting(db.prisma, b.context)).toBe(true);
    expect(await contacts.channels(db.prisma, b.context)).toEqual([]);
    expect(await contacts.lineFollow(db.prisma, LINE_B)).not.toBeNull();
    expect(await contacts.lineWaiting(db.prisma, b.context)).toBe(false);
    expect((await contacts.channels(db.prisma, b.context)).map((channel) => channel.kind)).toEqual(['LINE']);
    // The follow is used up: a second one adds nothing.
    expect(await contacts.lineFollow(db.prisma, LINE_B)).toBeNull();
  });

  it('refuses a malformed LINE user id', async () => {
    await begin(a, 'state-a2');
    expect(await contacts.lineLogin(db.prisma, a.context, { secretHash: hash('state-a2'), lineUserId: 'U123', friend: true })).toBeNull();
  });

  it('counts the month’s LINE sends, and unfollow ends the link and any waiting login at once', async () => {
    const [channel] = await contacts.channels(db.prisma, a.context);
    const before = await contacts.lineMonthSent(db.prisma);
    const delivery = await contactDispatch.claimTest(db.prisma, a.context, channel!.id);
    await contactDispatch.finish(db.prisma, { deliveryId: delivery!, outcome: 'SENT', errorClass: null });
    expect(await contacts.lineMonthSent(db.prisma)).toBe(before + 1);

    await begin(a, 'state-a3');
    await contacts.lineLogin(db.prisma, a.context, { secretHash: hash('state-a3'), lineUserId: LINE_A, friend: false });
    expect(await contacts.lineUnfollow(db.prisma, LINE_A)).toBe(1);
    expect(await contacts.channels(db.prisma, a.context)).toEqual([]);
    expect(await contacts.lineWaiting(db.prisma, a.context)).toBe(false);
    expect(await contacts.lineFollow(db.prisma, LINE_A)).toBeNull();
    expect(await audits('contact.line_stopped', a.userId)).toEqual(['SUCCEEDED']);
    expect((await contactDispatch.channels(db.prisma, [a.userId])).filter((row) => row.kind === 'LINE')).toEqual([]);
  });

  it('keeps waiting LINE logins out of the runtime role’s reach', async () => {
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE pactlab_app');
        return tx.$queryRawUnsafe(`SELECT target FROM contact_verifications WHERE kind = 'LINE'`);
      }),
    ).rejects.toThrow(/permission denied/);
  });
});
