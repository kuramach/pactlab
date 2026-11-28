import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readerLanguage } from './locale';
import { withTenant } from './tenant';
import { addSyntheticDealMember, createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from './testing';

/**
 * T-172b: the reader's language. A person sets only their own, through the SECURITY DEFINER writer; an organization
 * default is set by owners and admins only, and the database checks the role again. Both are audited.
 */
describe('reader language', () => {
  let db: TestDatabase;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let member: Awaited<ReturnType<typeof addSyntheticDealMember>>;

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'locale-a');
    b = await createSyntheticTenant(db.owner, 'locale-b');
    member = await addSyntheticDealMember(db.owner, a, 'ANALYST');
  }, 60_000);
  afterAll(async () => db?.stop());

  const stored = async (table: 'users' | 'organizations', id: string) =>
    (await db.owner.query<{ value: string | null }>(`SELECT ${table === 'users' ? 'locale' : 'default_locale'} AS value FROM ${table} WHERE id = $1`, [id])).rows[0]?.value;
  const audits = async (action: string, userId: string) =>
    (await db.owner.query<{ organization_id: string; target_id: string }>(`SELECT organization_id::text, target_id FROM audit_events WHERE action = $1 AND actor_user_id = $2`, [action, userId])).rows;

  it('stores the signed-in person’s own language, clears it with null, and audits each change', async () => {
    expect(await readerLanguage.setOwn(db.prisma, member.context, 'de', 'req-1')).toBe('de');
    expect(await stored('users', member.userId)).toBe('de');
    expect(await stored('users', a.userId)).toBeNull();
    expect(await readerLanguage.setOwn(db.prisma, member.context, null, 'req-2')).toBeNull();
    expect(await stored('users', member.userId)).toBeNull();
    expect(await audits('user.locale_set', member.userId)).toEqual([
      { organization_id: a.organizationId, target_id: member.userId },
      { organization_id: a.organizationId, target_id: member.userId },
    ]);
  });

  it('refuses a language outside the launch set, in the function and in the column check', async () => {
    await expect(readerLanguage.setOwn(db.prisma, member.context, 'xx', 'req-3')).rejects.toThrow();
    await expect(db.owner.query(`UPDATE users SET locale = 'xx' WHERE id = $1`, [member.userId])).rejects.toThrow(/users_locale_check/);
    await expect(db.owner.query(`UPDATE organizations SET default_locale = 'xx' WHERE id = $1`, [a.organizationId])).rejects.toThrow(/organizations_default_locale_check/);
  });

  it('never lets the runtime role write a person’s language directly', async () => {
    await expect(withTenant(db.prisma, member.context, (tx) => tx.$executeRaw`UPDATE users SET locale = 'de' WHERE id = ${a.userId}::uuid`)).rejects.toThrow(/permission denied/);
  });

  it('lets an owner or admin set the organization default, and audits it', async () => {
    expect(await readerLanguage.setOrganizationDefault(db.prisma, a.context, 'de', 'req-4')).toBe('de');
    expect(await stored('organizations', a.organizationId)).toBe('de');
    expect(await stored('organizations', b.organizationId)).toBeNull();
    expect(await audits('organization.locale_set', a.userId)).toEqual([{ organization_id: a.organizationId, target_id: a.organizationId }]);
    expect(await readerLanguage.setOrganizationDefault(db.prisma, a.context, null, 'req-5')).toBeNull();
  });

  it('refuses the organization default to a member in the database, even past the API', async () => {
    await expect(readerLanguage.setOrganizationDefault(db.prisma, member.context, 'de', 'req-6')).rejects.toThrow();
    const changed = await withTenant(db.prisma, member.context, (tx) => tx.$executeRaw`UPDATE organizations SET default_locale = 'de' WHERE id = ${a.organizationId}::uuid`);
    expect(changed).toBe(0);
    expect(await stored('organizations', a.organizationId)).toBeNull();
    expect(await audits('organization.locale_set', member.userId)).toEqual([]);
  });

  it('never reaches another organization’s default', async () => {
    const changed = await withTenant(db.prisma, a.context, (tx) => tx.$executeRaw`UPDATE organizations SET default_locale = 'de' WHERE id = ${b.organizationId}::uuid`);
    expect(changed).toBe(0);
    expect(await stored('organizations', b.organizationId)).toBeNull();
  });
});
