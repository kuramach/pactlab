import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClientWithAdapter, type PrismaClient } from '../client';
import { withTenant } from '../tenant';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '../testing';
import { allowedFlag } from './index-allowlist';
import { auditStatements, compareWithBaseline, describeFlagged, readBaseline, readCapture, type AuditedStatement } from './index-audit';
import { QueryRecorder, wrapClient, wrapQueryable } from './query-capture';

describe('index audit (T-204)', () => {
  let db: TestDatabase;
  let prisma: PrismaClient;
  let tenant: SyntheticTenant;
  let directory: string;
  let audited: AuditedStatement[];

  beforeAll(async () => {
    db = await startTestDatabase();
    directory = mkdtempSync(join(tmpdir(), 'pactlab-index-audit-test-'));
    const recorder = new QueryRecorder(directory);
    prisma = wrapClient(createPrismaClientWithAdapter(new PrismaPGlite(wrapQueryable(db.owner, recorder, 'prisma'))));
    tenant = await createSyntheticTenant(db.owner, 'Audit');
    await withTenant(prisma, tenant.context, async (tx) => {
      // Planted: a filter on a column no index covers.
      await tx.$queryRawUnsafe('SELECT id FROM findings WHERE title = $1', 'A planted finding title');
      // Served by the primary key.
      await tx.$queryRawUnsafe('SELECT id, name FROM deals WHERE id = $1::uuid', tenant.dealId);
    });
    audited = await auditStatements(db.owner, readCapture(directory), allowedFlag);
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await db?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it('fails on a deliberately unindexed query, naming the statement, the table and the call site', () => {
    const planted = audited.find((statement) => statement.sql.includes('title = $1'));
    expect(planted).toBeDefined();
    expect(planted!.plannedAs).toBe('pactlab_app');
    // RLS bounds every read to the caller's pacts, so the planner keeps a tenant index for that and filters the title on every row.
    expect(planted!.flags.map((flag) => `${flag.kind}:${flag.table}`)).toContain('TENANT_ONLY_INDEX:findings');
    const { added } = compareWithBaseline(audited, { statements: {} });
    const report = added.map(describeFlagged).join('\n');
    expect(report).toContain('SELECT id FROM findings WHERE title = $1');
    expect(report).toContain('TENANT_ONLY_INDEX on findings');
    expect(report).toMatch(/packages\/db\/src\/perf\/index-audit\.test\.ts:\d+/);
  });

  it('passes a lookup an index serves, with the tenant policies planned', () => {
    const lookup = audited.find((statement) => statement.sql.includes('WHERE id = $1::uuid'));
    expect(lookup).toMatchObject({ plannedAs: 'pactlab_app', error: null, flags: [] });
  });

  it('keeps the committed baseline well-formed, every entry with a follow-up task', () => {
    for (const entry of Object.values(readBaseline().statements)) {
      expect(entry.followUp).toMatch(/^T-\d+[a-z]*$/);
      expect(entry.flags.length).toBeGreaterThan(0);
    }
  });
});
