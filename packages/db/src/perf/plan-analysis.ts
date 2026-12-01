/**
 * Reading a plan for missing indexes (T-204). The audit plans each statement with
 * sequential scans disabled, so whatever whole-table work is left in the plan is work no
 * index can serve. These are the shapes it flags.
 */

export type PlanFlagKind =
  /** A table is still read whole: no usable index for this statement's filter on it. */
  | 'SEQ_SCAN'
  /** A whole table is sorted to return the first rows: no index matches the order. */
  | 'SORT_BEFORE_LIMIT'
  /** A nested loop reads a table whole once per outer row. */
  | 'NESTED_LOOP_SEQ_SCAN'
  /**
   * The only index condition is the tenant's own (RLS: the caller's pacts or organization), and
   * the statement's real filter runs on every row of the pact. Fine on a small pact, a scan of a
   * million rows on a big one: no index covers the filter within the tenant.
   */
  | 'TENANT_ONLY_INDEX';

export interface PlanFlag {
  kind: PlanFlagKind;
  table: string;
  detail: string;
}

/** The fields of an `EXPLAIN (FORMAT JSON)` node the analysis reads. */
export interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Index Cond'?: string;
  'Recheck Cond'?: string;
  Filter?: string;
  'Sort Key'?: string[];
  'Parent Relationship'?: string;
  'Subplan Name'?: string;
  'Function Name'?: string;
  Plans?: PlanNode[];
}

const SCANS = new Set(['Seq Scan', 'Index Scan', 'Index Only Scan', 'Bitmap Heap Scan']);
/** Nodes that pass rows through unchanged in shape, looked through to find a join's inner side. */
const PASS_THROUGH = new Set(['Materialize', 'Memoize', 'Result', 'Subquery Scan', 'Gather', 'Gather Merge']);

function children(node: PlanNode): PlanNode[] {
  return node.Plans ?? [];
}

function* walk(node: PlanNode): Generator<PlanNode> {
  yield node;
  for (const child of children(node)) yield* walk(child);
}

/** A scan that reads every row of its table: a sequential scan, or an index scan with no condition. */
function wholeTableScan(node: PlanNode): string | null {
  if (!SCANS.has(node['Node Type']) || !node['Relation Name']) return null;
  if (node['Node Type'] === 'Seq Scan') return node['Relation Name'];
  if (node['Node Type'] === 'Bitmap Heap Scan') return null;
  return node['Index Cond'] ? null : node['Relation Name'];
}

/** Top-level conjuncts of a condition, `((a) AND (b))` → `a`, `b` (good enough for planner output). */
export function conjuncts(condition: string): string[] {
  let text = condition.trim();
  while (text.startsWith('(') && text.endsWith(')') && balanced(text.slice(1, -1))) text = text.slice(1, -1).trim();
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (depth === 0 && text.startsWith(' AND ', i)) {
      parts.push(text.slice(start, i).trim());
      start = i + 5;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

function balanced(text: string): boolean {
  let depth = 0;
  for (const char of text) {
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** A row-level security predicate: reads the session's tenant settings. */
const TENANT = /current_setting\(|app_[a-z_]+\(/;

/**
 * The subplans that read the caller's tenant (T-204b). Policies read the caller's pact list once per
 * statement, `ANY ((SELECT app_current_deal_ids())::uuid[])`: an initplan over a bare Result (no table),
 * printed as `(InitPlan N)`. And they test a side as `deal_id IN (SELECT … FROM app_<side>_deals())`: a hashed
 * subplan over a function scan, printed as `(hashed SubPlan N)`.
 */
function tenantSubplans(root: PlanNode): Set<string> {
  const names = new Set<string>();
  for (const node of walk(root)) {
    const name = node['Subplan Name'];
    if (!name) continue;
    const scan = lookThrough(node);
    const sideSet = scan['Node Type'] === 'Function Scan' && /^app_/.test(scan['Function Name'] ?? '');
    const sessionValue = name.startsWith('InitPlan') && [...walk(node)].every((part) => part['Node Type'] === 'Result');
    if (sideSet || sessionValue) names.add(name);
  }
  return names;
}

/** Whether a condition is the tenant's: reads a tenant setting, calls a tenant function, or probes a tenant subplan. */
function tenantPredicate(subplans: ReadonlySet<string>): (part: string) => boolean {
  return (part) => TENANT.test(part) || [...part.matchAll(/(?:SubPlan|InitPlan) \d+/g)].some((match) => subplans.has(match[0]));
}

function tenantOnly(indexCond: string | undefined, filter: string | undefined, isTenant: (part: string) => boolean): boolean {
  if (!indexCond || !filter) return false;
  if (!conjuncts(indexCond).every(isTenant)) return false;
  return conjuncts(filter).some((part) => !isTenant(part));
}

function lookThrough(node: PlanNode): PlanNode {
  let current = node;
  for (let only = children(current); PASS_THROUGH.has(current['Node Type']) && only.length === 1 && only[0]; only = children(current)) current = only[0];
  return current;
}

function firstSort(node: PlanNode): PlanNode | null {
  for (const child of children(node)) {
    if (child['Node Type'] === 'Sort' || child['Node Type'] === 'Incremental Sort') return child;
    if (PASS_THROUGH.has(child['Node Type']) || child['Node Type'] === 'Unique' || child['Node Type'] === 'Aggregate') {
      const found = firstSort(child);
      if (found) return found;
    }
  }
  return null;
}

/** Every flag in one plan, tables on the allowlist left out. Duplicates (same kind and table) are reported once. */
export function analyzePlan(root: PlanNode, allowed: ReadonlySet<string> | ((flag: PlanFlag) => boolean)): PlanFlag[] {
  const flags = new Map<string, PlanFlag>();
  const isAllowed = typeof allowed === 'function' ? allowed : (flag: PlanFlag) => allowed.has(flag.table);
  const add = (flag: PlanFlag) => {
    if (isAllowed(flag)) return;
    const key = `${flag.kind}:${flag.table}`;
    if (!flags.has(key)) flags.set(key, flag);
  };
  const isTenant = tenantPredicate(tenantSubplans(root));
  for (const node of walk(root)) {
    if (node['Node Type'] === 'Seq Scan' && node['Relation Name']) {
      add({ kind: 'SEQ_SCAN', table: node['Relation Name'], detail: node.Filter ? `Filter: ${node.Filter}` : 'no filter' });
    }
    if ((node['Node Type'] === 'Index Scan' || node['Node Type'] === 'Index Only Scan') && node['Relation Name'] && tenantOnly(node['Index Cond'], node.Filter, isTenant)) {
      add({ kind: 'TENANT_ONLY_INDEX', table: node['Relation Name'], detail: `${node['Index Name'] ?? 'index'} narrows to the tenant only; Filter: ${node.Filter}` });
    }
    if (node['Node Type'] === 'Bitmap Heap Scan' && node['Relation Name']) {
      const index = children(node).find((child) => child['Node Type'] === 'Bitmap Index Scan');
      if (index && tenantOnly(index['Index Cond'], node.Filter, isTenant)) {
        add({ kind: 'TENANT_ONLY_INDEX', table: node['Relation Name'], detail: `${index['Index Name'] ?? 'index'} narrows to the tenant only; Filter: ${node.Filter}` });
      }
    }
    if (node['Node Type'] === 'Limit') {
      const sort = firstSort(node);
      if (sort) {
        for (const scan of walk(sort)) {
          const table = wholeTableScan(scan);
          if (table) add({ kind: 'SORT_BEFORE_LIMIT', table, detail: `Sort Key: ${(sort['Sort Key'] ?? []).join(', ')}` });
        }
      }
    }
    if (node['Node Type'] === 'Nested Loop') {
      const inner = children(node).find((child) => child['Parent Relationship'] === 'Inner') ?? children(node)[1];
      if (inner) {
        const scan = lookThrough(inner);
        if (scan['Node Type'] === 'Seq Scan' && scan['Relation Name']) {
          add({ kind: 'NESTED_LOOP_SEQ_SCAN', table: scan['Relation Name'], detail: scan.Filter ? `Filter: ${scan.Filter}` : 'no filter' });
        }
      }
    }
  }
  return [...flags.values()].sort((a, b) => `${a.kind}:${a.table}`.localeCompare(`${b.kind}:${b.table}`));
}

/** Tables a statement reads whole (any flag), for the report. */
export function flagLabel(flag: PlanFlag): string {
  return `${flag.kind}:${flag.table}`;
}
