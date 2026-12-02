import { UnprocessableEntityException } from '@nestjs/common';
import { operatorOps, prismaExecutor, type PrismaClient } from '@pactlab/db';
import type { TenantContext } from '@pactlab/domain';

/**
 * A demo organization is fixture-only (T-202): every connection in it replays synthetic data through
 * its fixture adapter, and nothing may switch one to live or start a live sign-in at a provider. Checked
 * server-side on every path that could reach a real provider; the answer comes from the database
 * (`organizations.created_via = 'DEMO'`), never from the request.
 */
export const DEMO_FIXTURE_ONLY = 'DEMO_FIXTURE_ONLY';

/** Whether the caller's organization is a demo organization: its providers are always the fixtures (T-202b). */
export function isFixtureOnly(prisma: PrismaClient, tenant: TenantContext): Promise<boolean> {
  return operatorOps.organizationFixtureOnly(prismaExecutor(prisma), tenant.organizationId, tenant.userId);
}

export async function assertNotFixtureOnly(prisma: PrismaClient, tenant: TenantContext): Promise<void> {
  if (await isFixtureOnly(prisma, tenant))
    throw new UnprocessableEntityException({ code: DEMO_FIXTURE_ONLY, message: 'This is a demo organization: its connections use synthetic data only and cannot be switched to live.' });
}
