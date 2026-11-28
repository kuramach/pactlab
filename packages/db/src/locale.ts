import type { TenantContext } from '@pactlab/domain';
import { appendAuditEvent } from './audit';
import type { PrismaClient } from './client';
import { withTenant } from './tenant';

/**
 * The reader's language (T-172b, ADR 0064): the person's own choice, which follows them across devices, and the
 * organization's default for members who have not chosen. `en | de | fr | ja`, or null (none chosen); a CHECK in
 * the database holds both columns to that set. Which of them the app offers is the web app's decision.
 */
export const readerLanguage = {
  /** The signed-in person's choice, through the SECURITY DEFINER writer (it audits `user.locale_set`). */
  async setOwn(prisma: PrismaClient, tenant: TenantContext, locale: string | null, requestId: string): Promise<string | null> {
    return withTenant(prisma, tenant, async (tx) => {
      const [row] = await tx.$queryRaw<{ locale: string | null }[]>`SELECT app_user_locale_set(${locale}, ${requestId}) AS locale`;
      return row?.locale ?? null;
    });
  },

  /** The organization's default. The caller checks the role; organizations_admin_update checks it again. */
  async setOrganizationDefault(prisma: PrismaClient, tenant: TenantContext, locale: string | null, requestId: string): Promise<string | null> {
    return withTenant(prisma, tenant, async (tx) => {
      const row = await tx.organization.update({ where: { id: tenant.organizationId }, data: { defaultLocale: locale }, select: { defaultLocale: true } });
      await appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId: null,
        actorUserId: tenant.userId,
        action: 'organization.locale_set',
        targetType: 'organization',
        targetId: tenant.organizationId,
        outcome: 'SUCCEEDED',
        requestId,
      });
      return row.defaultLocale;
    });
  },
};
