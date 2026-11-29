import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leadOps, leads, type LeadFileInput } from './leads';
import { OperatorRequiredError, prismaExecutor } from './ops';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

const hex = (seed: string) => seed.padEnd(64, '0').slice(0, 64);
const lead = (label: string, overrides: Partial<LeadFileInput> = {}): LeadFileInput => ({
  id: randomUUID(),
  email: `${label}@example.test`,
  emailHash: hex(`e${label}`),
  name: 'Synthetic Visitor',
  segment: 'PE',
  magnet: 'PRE_DILIGENCE_SCREENING',
  sourcePath: '/for/pe-firms',
  ipHash: hex(`i${label}`),
  confirmTokenHash: hex(`c${label}`),
  unsubscribeTokenHash: hex(`u${label}`),
  ...overrides,
});

describe('marketing leads (T-088)', { timeout: 60_000 }, () => {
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

  it('keeps one row per address: a repeat request refreshes the link and the guide', async () => {
    const first = lead('a1');
    expect(await leads.file(db.prisma, first)).toBe(true);
    expect(await leads.file(db.prisma, { ...first, id: randomUUID(), magnet: 'RAISE_READINESS', segment: 'FOUNDER', confirmTokenHash: hex('c-a1-again') })).toBe(true);
    const rows = (await db.owner.query(`SELECT id, magnet, confirm_token_hash, unsubscribe_token_hash FROM marketing_leads WHERE email_hash = $1`, [first.emailHash])).rows as { id: string; magnet: string; confirm_token_hash: string; unsubscribe_token_hash: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first.id, magnet: 'RAISE_READINESS', confirm_token_hash: hex('c-a1-again'), unsubscribe_token_hash: first.unsubscribeTokenHash });
    // The old link is gone.
    expect(await leads.confirm(db.prisma, first.confirmTokenHash, true)).toBeNull();
  });

  it('limits requests: 3 an address a day, 5 a client an hour', async () => {
    const same = lead('b1');
    for (let i = 0; i < 3; i += 1) expect(await leads.file(db.prisma, { ...same, confirmTokenHash: hex(`cb1${i}`) })).toBe(true);
    expect(await leads.file(db.prisma, { ...same, confirmTokenHash: hex('cb1x') })).toBe(false);
    const ip = hex('shared-ip');
    const results = [];
    for (let i = 0; i < 6; i += 1) results.push(await leads.file(db.prisma, lead(`b2${i}`, { ipHash: ip })));
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it('confirms once, may be opened again for 7 days, and starts nurture only when asked to', async () => {
    const on = lead('c1');
    await leads.file(db.prisma, on);
    expect(await leads.confirm(db.prisma, on.confirmTokenHash, true)).toEqual({ magnet: 'PRE_DILIGENCE_SCREENING', segment: 'PE' });
    expect(await leads.confirm(db.prisma, on.confirmTokenHash, true)).toEqual({ magnet: 'PRE_DILIGENCE_SCREENING', segment: 'PE' });
    const off = lead('c2');
    await leads.file(db.prisma, off);
    await leads.confirm(db.prisma, off.confirmTokenHash, false);
    const state = async (id: string) => ((await db.owner.query(`SELECT confirmed_at IS NOT NULL AS confirmed, next_send_at IS NOT NULL AS due FROM marketing_leads WHERE id = $1`, [id])).rows[0]) as { confirmed: boolean; due: boolean };
    expect(await state(on.id)).toEqual({ confirmed: true, due: true });
    expect(await state(off.id)).toEqual({ confirmed: true, due: false });
    // Expired.
    const late = lead('c3');
    await leads.file(db.prisma, late);
    await db.owner.query(`UPDATE marketing_leads SET confirm_sent_at = now() - interval '8 days' WHERE id = $1`, [late.id]);
    expect(await leads.confirm(db.prisma, late.confirmTokenHash, true)).toBeNull();
  });

  it('claims each due lead once across concurrent sweeps, and advances only from the claimed step', async () => {
    await db.owner.query(`UPDATE marketing_leads SET next_send_at = NULL`);
    const due = lead('d1');
    await leads.file(db.prisma, due);
    await leads.confirm(db.prisma, due.confirmTokenHash, true);
    const [a, b] = await Promise.all([leads.claimDue(db.prisma, 10, 600), leads.claimDue(db.prisma, 10, 600)]);
    expect([...a, ...b].filter((row) => row.id === due.id)).toHaveLength(1);
    expect(await leads.claimDue(db.prisma, 10, 600)).toEqual([]);
    const next = new Date(Date.now() + 3 * 86_400_000);
    expect(await leads.advance(db.prisma, due.id, 1, next)).toBe(true);
    expect(await leads.advance(db.prisma, due.id, 1, next)).toBe(false);
    // Not due until the next date.
    expect(await leads.claimDue(db.prisma, 10, 600)).toEqual([]);
    await db.owner.query(`UPDATE marketing_leads SET next_send_at = now() WHERE id = $1`, [due.id]);
    expect((await leads.claimDue(db.prisma, 10, 600)).map((row) => [row.id, row.step])).toEqual([[due.id, 1]]);
  });

  it('unsubscribes at once: the address goes, the hash stays, nothing more is due', async () => {
    const gone = lead('e1');
    await leads.file(db.prisma, gone);
    await leads.confirm(db.prisma, gone.confirmTokenHash, true);
    expect(await leads.unsubscribe(db.prisma, gone.unsubscribeTokenHash)).toBe(true);
    expect(await leads.unsubscribe(db.prisma, gone.unsubscribeTokenHash)).toBe(true);
    expect(await leads.unsubscribe(db.prisma, hex('unknown'))).toBe(false);
    const [row] = (await db.owner.query(`SELECT email, name, email_hash, next_send_at, unsubscribed_at FROM marketing_leads WHERE id = $1`, [gone.id])).rows as Record<string, unknown>[];
    expect(row).toMatchObject({ email: null, name: null, email_hash: gone.emailHash, next_send_at: null });
    expect(row?.['unsubscribed_at']).not.toBeNull();
    // Asking again gives the guide again but never restarts the series.
    await leads.file(db.prisma, { ...gone, id: randomUUID(), confirmTokenHash: hex('ce1-again') });
    await leads.confirm(db.prisma, hex('ce1-again'), true);
    expect(((await db.owner.query(`SELECT next_send_at FROM marketing_leads WHERE id = $1`, [gone.id])).rows[0] as { next_send_at: unknown }).next_send_at).toBeNull();
  });

  it('purges unconfirmed leads after 7 days and blanks addresses at the end of retention', async () => {
    const stale = lead('f1');
    const old = lead('f2');
    await leads.file(db.prisma, stale);
    await leads.file(db.prisma, old);
    await leads.confirm(db.prisma, old.confirmTokenHash, false);
    await db.owner.query(`UPDATE marketing_leads SET confirm_sent_at = now() - interval '8 days' WHERE id = $1`, [stale.id]);
    await db.owner.query(`UPDATE marketing_leads SET purge_after = now() - interval '1 minute' WHERE id = $1`, [old.id]);
    expect(await leads.purge(db.prisma)).toBeGreaterThanOrEqual(2);
    expect((await db.owner.query(`SELECT 1 FROM marketing_leads WHERE id = $1`, [stale.id])).rows).toHaveLength(0);
    expect((await db.owner.query(`SELECT email, email_hash FROM marketing_leads WHERE id = $1`, [old.id])).rows[0]).toEqual({ email: null, email_hash: old.emailHash });
  });

  it('is unreachable to the runtime role except through the functions, and operator-only for counts and export', async () => {
    await expect(db.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE pactlab_app');
      return tx.$queryRawUnsafe('SELECT * FROM marketing_leads');
    })).rejects.toThrow(/permission denied/);
    const sql = prismaExecutor(db.prisma);
    await expect(leadOps.counts(sql, member.userId)).rejects.toBeInstanceOf(OperatorRequiredError);
    await expect(leadOps.exportPage(sql, member.userId, { limit: 10 })).rejects.toBeInstanceOf(OperatorRequiredError);
    await expect(leadOps.recordExport(sql, member.userId, member.organizationId)).rejects.toBeInstanceOf(OperatorRequiredError);
    const counts = await leadOps.counts(sql, operator.userId);
    expect(counts.reduce((sum, row) => sum + row.leads, 0)).toBeGreaterThan(5);
    expect(JSON.stringify(counts)).not.toContain('@');
    const page = await leadOps.exportPage(sql, operator.userId, { limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).not.toBeNull();
    const rest = await leadOps.exportPage(sql, operator.userId, { limit: 100, cursor: page.nextCursor! });
    expect(new Set([...page.items, ...rest.items].map((row) => row.id)).size).toBe(page.total);
    // Only confirmed leads that still have an address.
    for (const row of [...page.items, ...rest.items]) expect(row.email).toMatch(/@example\.test$/);
    await leadOps.recordExport(sql, operator.userId, operator.organizationId);
    expect((await db.owner.query(`SELECT 1 FROM audit_events WHERE action = 'operator.leads_exported' AND actor_user_id = $1`, [operator.userId])).rows).toHaveLength(1);
  });
});
