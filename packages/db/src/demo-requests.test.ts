import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { demoRequestOps, demoRequests, type DemoRequestFileInput } from './demo-requests';
import { OperatorRequiredError, prismaExecutor } from './ops';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

const hex = (seed: string) => seed.padEnd(64, '0').slice(0, 64);
const request = (label: string, overrides: Partial<DemoRequestFileInput> = {}): DemoRequestFileInput => ({
  id: randomUUID(),
  email: `${label}@example.test`,
  emailHash: hex(`e${label}`),
  name: 'Synthetic Visitor',
  company: 'Synthetic Capital',
  role: 'BUYING',
  industry: 'software-saas',
  note: null,
  locale: 'en',
  ipHash: hex(`i${label}`),
  ...overrides,
});

describe('Book a demo requests (T-214g)', { timeout: 60_000 }, () => {
  let db: TestDatabase;
  let operator: SyntheticTenant;
  let member: SyntheticTenant;

  beforeAll(async () => {
    db = await startTestDatabase();
    operator = await createSyntheticTenant(db.owner, 'Ops');
    member = await createSyntheticTenant(db.owner, 'Member');
    await db.owner.query(`UPDATE users SET platform_operator = true WHERE id = $1`, [operator.userId]);
  }, 90_000);
  afterAll(async () => db?.stop());

  it('stores only what the form asks for, and marks Pactlab told', async () => {
    const first = request('a1', { note: '  We close in March.  ', industry: null });
    expect(await demoRequests.file(db.prisma, first)).toBe(true);
    await demoRequests.notified(db.prisma, first.id);
    const [row] = (await db.owner.query(`SELECT * FROM demo_requests WHERE id = $1`, [first.id])).rows as Record<string, unknown>[];
    expect(row).toMatchObject({ email: 'a1@example.test', company: 'Synthetic Capital', role: 'BUYING', industry: null, note: 'We close in March.', locale: 'en' });
    expect(row?.['notified_at']).not.toBeNull();
    expect(Object.keys(row ?? {}).sort()).toEqual(['company', 'created_at', 'email', 'email_hash', 'id', 'industry', 'ip_hash', 'locale', 'name', 'note', 'notified_at', 'role']);
  });

  it('limits requests: 3 an address a day, 5 a client an hour', async () => {
    const same = request('b1');
    for (let i = 0; i < 3; i += 1) expect(await demoRequests.file(db.prisma, { ...same, id: randomUUID() })).toBe(true);
    expect(await demoRequests.file(db.prisma, { ...same, id: randomUUID() })).toBe(false);
    const ip = hex('shared-ip');
    const results = [];
    for (let i = 0; i < 6; i += 1) results.push(await demoRequests.file(db.prisma, request(`b2${i}`, { ipHash: ip })));
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it('refuses a role, language or industry outside the form', async () => {
    await expect(demoRequests.file(db.prisma, request('c1', { role: 'INVESTING' }))).rejects.toThrow();
    await expect(demoRequests.file(db.prisma, request('c2', { locale: 'es' }))).rejects.toThrow();
    await expect(demoRequests.file(db.prisma, request('c3', { industry: 'Not A Slug' }))).rejects.toThrow();
  });

  it('deletes requests after 12 months and filings after a day', async () => {
    const old = request('d1');
    await demoRequests.file(db.prisma, old);
    await db.owner.query(`UPDATE demo_requests SET created_at = now() - interval '13 months' WHERE id = $1`, [old.id]);
    await db.owner.query(`UPDATE demo_request_filings SET at = now() - interval '2 days' WHERE email_hash = $1`, [old.emailHash]);
    expect(await demoRequests.purge(db.prisma)).toBeGreaterThanOrEqual(1);
    expect((await db.owner.query(`SELECT 1 FROM demo_requests WHERE id = $1`, [old.id])).rowCount).toBe(0);
    expect((await db.owner.query(`SELECT 1 FROM demo_request_filings WHERE email_hash = $1`, [old.emailHash])).rowCount).toBe(0);
  });

  it('is unreachable to the runtime role except through the functions, and operator-only to read', async () => {
    await expect(db.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE pactlab_app');
      return tx.$queryRawUnsafe('SELECT * FROM demo_requests');
    })).rejects.toThrow(/permission denied/);
    const sql = prismaExecutor(db.prisma);
    await expect(demoRequestOps.page(sql, member.userId, { limit: 10 })).rejects.toBeInstanceOf(OperatorRequiredError);
  });

  it('pages operators through the requests, newest first', async () => {
    const sql = prismaExecutor(db.prisma);
    const first = await demoRequestOps.page(sql, operator.userId, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.total).toBeGreaterThanOrEqual(3);
    expect(first.items[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(first.items[1]!.createdAt.getTime());
    const second = await demoRequestOps.page(sql, operator.userId, { limit: 2, cursor: first.nextCursor! });
    expect(second.items.map((item) => item.id)).not.toContain(first.items[0]!.id);
  });
});
