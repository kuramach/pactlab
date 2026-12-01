import { describe, expect, it } from 'vitest';
import { analyzePlan, type PlanNode } from './plan-analysis';
import { isPlannable, normalizeStatement, repoCallSite, statementFingerprint } from './query-capture';

const none = new Set<string>();

describe('reading a plan for missing indexes (T-204)', () => {
  it('flags a sequential scan left after sequential scans were disabled, unless the table is allowed', () => {
    const plan: PlanNode = { 'Node Type': 'Seq Scan', 'Relation Name': 'deals', Filter: '(target_name = $1)' };
    expect(analyzePlan(plan, none)).toEqual([{ kind: 'SEQ_SCAN', table: 'deals', detail: 'Filter: (target_name = $1)' }]);
    expect(analyzePlan(plan, new Set(['deals']))).toEqual([]);
  });

  it('passes an index scan with a condition', () => {
    expect(analyzePlan({ 'Node Type': 'Index Scan', 'Relation Name': 'deals', 'Index Name': 'deals_pkey', 'Index Cond': '(id = $1)' }, none)).toEqual([]);
  });

  it('flags a whole table sorted to feed a LIMIT', () => {
    const plan: PlanNode = {
      'Node Type': 'Limit',
      Plans: [{ 'Node Type': 'Sort', 'Sort Key': ['created_at DESC'], Plans: [{ 'Node Type': 'Index Scan', 'Relation Name': 'audit_events', Filter: '(x)' }] }],
    };
    expect(analyzePlan(plan, none)).toEqual([{ kind: 'SORT_BEFORE_LIMIT', table: 'audit_events', detail: 'Sort Key: created_at DESC' }]);
  });

  it('flags a nested loop whose inner side reads a table whole', () => {
    const plan: PlanNode = {
      'Node Type': 'Nested Loop',
      Plans: [
        { 'Node Type': 'Index Scan', 'Relation Name': 'deals', 'Index Cond': '(id = $1)', 'Parent Relationship': 'Outer' },
        { 'Node Type': 'Materialize', 'Parent Relationship': 'Inner', Plans: [{ 'Node Type': 'Seq Scan', 'Relation Name': 'users' }] },
      ],
    };
    expect(analyzePlan(plan, none).map((flag) => `${flag.kind}:${flag.table}`)).toEqual(['NESTED_LOOP_SEQ_SCAN:users', 'SEQ_SCAN:users']);
  });
});

describe('tenant-only index conditions (T-204)', () => {
  it('flags an index that narrows only to the caller\'s pacts while the real filter runs on every row', () => {
    const plan: PlanNode = {
      'Node Type': 'Index Scan',
      'Relation Name': 'deals',
      'Index Name': 'deals_pkey',
      'Index Cond': "(id = ANY (COALESCE((NULLIF(current_setting('app.deal_ids'::text, true), ''::text))::uuid[], '{}'::uuid[])))",
      Filter: "((target_name = $1) AND (organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid))",
    };
    expect(analyzePlan(plan, none).map((flag) => flag.kind)).toEqual(['TENANT_ONLY_INDEX']);
  });

  it('passes the same index when the only filter is another tenant predicate', () => {
    const plan: PlanNode = {
      'Node Type': 'Index Scan',
      'Relation Name': 'deals',
      'Index Cond': "(id = ANY ((current_setting('app.deal_ids'::text, true))::uuid[]))",
      Filter: "(organization_id = (current_setting('app.organization_id'::text, true))::uuid)",
    };
    expect(analyzePlan(plan, none)).toEqual([]);
  });

  it('reads a side check probed in a tenant subplan as the tenant\'s, and any other subplan as a real filter (T-204b)', () => {
    const scan = (filter: string, functionName: string): PlanNode => ({
      'Node Type': 'Index Scan',
      'Relation Name': 'findings',
      'Index Cond': "(organization_id = (current_setting('app.organization_id'::text, true))::uuid)",
      Filter: filter,
      Plans: [{ 'Node Type': 'Function Scan', 'Parent Relationship': 'SubPlan', 'Subplan Name': 'SubPlan 1', 'Function Name': functionName }],
    });
    expect(analyzePlan(scan('(ANY (deal_id = (hashed SubPlan 1).col1))', 'app_buyer_side_deals'), none)).toEqual([]);
    expect(analyzePlan(scan('(ANY (deal_id = (hashed SubPlan 1).col1))', 'unnest'), none).map((flag) => flag.kind)).toEqual(['TENANT_ONLY_INDEX']);
  });

  it('reads the caller\'s pact list from a table-free initplan as the tenant\'s, and an initplan over a table as a real filter (T-204b)', () => {
    const scan = (initPlan: PlanNode): PlanNode => ({
      'Node Type': 'Index Scan',
      'Relation Name': 'documents',
      'Index Cond': "((organization_id = (current_setting('app.organization_id'::text, true))::uuid) AND (deal_id = ANY ((InitPlan 1).col1)))",
      Filter: '(deal_id <> ALL ((InitPlan 2).col1))',
      Plans: [
        { 'Node Type': 'Result', 'Parent Relationship': 'InitPlan', 'Subplan Name': 'InitPlan 1' },
        { ...initPlan, 'Parent Relationship': 'InitPlan', 'Subplan Name': 'InitPlan 2' },
      ],
    });
    expect(analyzePlan(scan({ 'Node Type': 'Result' }), none)).toEqual([]);
    expect(analyzePlan(scan({ 'Node Type': 'Index Scan', 'Relation Name': 'bids', 'Index Cond': '(id = $2)' }), none).map((flag) => flag.kind)).toEqual(['TENANT_ONLY_INDEX']);
  });
});

describe('query capture (T-204)', () => {
  it('gives the same statement one fingerprint whatever its literals and list lengths', () => {
    const a = `SELECT * FROM deals WHERE id IN ($1, $2) AND stage = 'SCREENING' LIMIT 10`;
    const b = `select *  from deals where id in ($1,$2,$3) and stage = 'CLOSED' limit 50`;
    expect(normalizeStatement(a)).toBe(normalizeStatement(b));
    expect(statementFingerprint(a)).toBe(statementFingerprint(b));
  });

  it('records reads and the writes that find rows, never inserts, DDL or session plumbing', () => {
    expect(isPlannable('SELECT 1')).toBe(true);
    expect(isPlannable('  WITH x AS (SELECT 1) SELECT * FROM x')).toBe(true);
    expect(isPlannable('UPDATE deals SET stage = $1 WHERE id = $2')).toBe(true);
    expect(isPlannable('INSERT INTO deals VALUES ($1)')).toBe(false);
    expect(isPlannable('SELECT set_config($1, $2, true)')).toBe(false);
    expect(isPlannable('CREATE INDEX x ON y (z)')).toBe(false);
  });

  it('keeps only repository frames of a call site', () => {
    const frames = repoCallSite();
    expect(frames[0]).toMatch(/^packages\/db\/src\/perf\/plan-analysis\.test\.ts:\d+$/);
    expect(frames.every((frame) => !frame.includes('node_modules'))).toBe(true);
  });
});
