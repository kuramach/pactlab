import { Inject, Injectable } from '@nestjs/common';
import { workingLanguageOf } from '@pactlab/contracts';
import { APP_DB_ROLE, type PrismaClient, type TokenIssuer } from '@pactlab/db';
import { PERMISSIONS, permissionsForOrganizationRole, type OrganizationRole } from '@pactlab/domain';
import { PRISMA } from '../tokens';
import type { MeResponse } from './me.schemas';

/**
 * Caller identity. Resolves the verified subject to its own user row and
 * active organization memberships using only RLS-visible rows, the same way
 * principal resolution does. No client-supplied organization id is consulted.
 */
@Injectable()
export class MeService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  /**
   * Only organizations reachable with the caller's sign-in method are listed,
   * so a picker never offers an organization the session cannot enter.
   */
  async resolve(subject: string, issuer: TokenIssuer): Promise<MeResponse | null> {
    return this.prisma.$transaction(async (tx) => {
      // Constant statement: no user input reaches SET ROLE.
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${APP_DB_ROLE}`);
      await tx.$executeRaw`SELECT set_config('app.auth_subject', ${subject}, true)`;
      const user = await tx.user.findUnique({
        where: { auth0Subject: subject },
        select: { id: true, displayName: true, email: true, locale: true },
      });
      if (!user) return null;

      await tx.$executeRaw`SELECT set_config('app.user_id', ${user.id}, true)`;
      // bounded: one person's own organizations
      const memberships = await tx.organizationMembership.findMany({
        where: {
          userId: user.id,
          status: 'ACTIVE',
          organization: { authMethod: issuer === 'AUTH0' ? 'AUTH0' : 'EMAIL_CODE', status: 'ACTIVE' },
        },
        select: {
          role: true,
          organization: {
            select: { id: true, name: true, slug: true, auth0OrganizationId: true, authMethod: true, defaultLocale: true },
          },
        },
      });
      // By name, sorted here (T-204b): ordering by a joined column sorted every row of the join to return a handful.
      const byName = new Intl.Collator('en-US');
      memberships.sort((a, b) => byName.compare(a.organization.name, b.organization.name) || a.organization.id.localeCompare(b.organization.id));

      // Guest pacts are email-code sessions only (ADR 0014); Auth0 guests arrive with T-070.
      const guestPacts =
        issuer === 'AUTH0'
          ? []
          : await tx.$queryRaw<{ organization_id: string; organization_name: string; deal_id: string; deal_name: string; role: string }[]>`
              SELECT organization_id::text, organization_name, deal_id::text, deal_name, role FROM app_guest_pacts(${user.id}::uuid)`;
      // Platform operators (the Pactlab team) get the admin console in their menu; the API still checks on every admin call.
      const [operator] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT app_is_platform_operator(${user.id}::uuid) AS ok`;
      return {
        user: { ...user, locale: workingLanguageOf(user.locale), platformOperator: operator?.ok === true },
        guestPacts: guestPacts.map((row) => ({ organizationId: row.organization_id, organizationName: row.organization_name, dealId: row.deal_id, dealName: row.deal_name, role: row.role })),
        organizations: memberships.map(({ role, organization }) => {
          const granted = permissionsForOrganizationRole(role as OrganizationRole);
          return {
            ...organization,
            defaultLocale: workingLanguageOf(organization.defaultLocale),
            role: role as OrganizationRole,
            permissions: PERMISSIONS.filter((permission) => granted.has(permission)),
          };
        }),
      };
    });
  }
}
