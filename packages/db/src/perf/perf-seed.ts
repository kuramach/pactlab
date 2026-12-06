import pg from 'pg';
import { PERF_VALUATION_RUNS } from './perf-valuation-runs';

/**
 * The large-data seed (T-204, Layer 2). Deterministic and synthetic: every row is generated
 * server-side with `generate_series`, ids are UUIDv7-shaped and derived from a counter, so a
 * re-run builds byte-for-byte the same data. Seeding takes its own fast path (the schema owner,
 * triggers off), never the API. Then `ANALYZE`, so the planner sees real volumes.
 *
 * Never point it at a database that holds anything but synthetic data: it starts by refusing
 * any database whose name does not contain "perf".
 */

/** Target volumes (T-204). `PERF_SCALE` multiplies the per-pact volumes for a quick local run. */
export const PERF_VOLUMES = {
  organizations: 200,
  bigFirmPacts: 2_000,
  bigFirmMembers: 500,
  bigPact: {
    evidenceItems: 1_000_000,
    documents: 50_000,
    documentPages: 20_000,
    findings: 20_000,
    claims: 5_000,
    /** One per input set in PERF_VALUATION_RUNS (the valuation engine's own results). */
    valuationScenarios: 20,
    valuationRuns: 200,
    auditEvents: 2_000_000,
    notifications: 100_000,
    /** Filed in the big firm by its deal lead (the bug inbox and "my reports"). */
    bugReports: 1_000,
    /** Five years of monthly P&L (T-183). */
    historyMonths: 60,
    pnlLines: 20,
    customers: 5_000,
    deliveryIssues: 50_000,
  },
  /** The long tail: each other organization's pacts, so tenant filters face realistic skew. */
  longTail: {
    pactsPerOrganization: 5,
    membersPerOrganization: 4,
    evidenceItemsPerPact: 200,
    documentsPerPact: 10,
    findingsPerPact: 10,
    auditEventsPerPact: 500,
    notificationsPerPact: 20,
  },
} as const;

/** Synthetic people the benchmark signs in as (their subjects are stable across runs). */
export const PERF_PRINCIPALS = {
  bigFirm: { auth0OrganizationId: 'org_perf-big-firm', slug: 'perf-big-firm' },
  dealLead: 'auth0|perf-deal-lead',
  analyst: 'auth0|perf-analyst',
  seller: 'auth0|perf-seller',
  smallOrgUser: 'auth0|perf-small-1',
  smallOrg: { auth0OrganizationId: 'org_perf-small-1' },
} as const;

/** Kinds of row; the number goes into the id so two kinds never collide. */
const KIND = {
  org: 1,
  user: 2,
  orgMembership: 3,
  deal: 4,
  dealMembership: 5,
  connection: 6,
  syncRun: 7,
  evidence: 8,
  document: 9,
  page: 10,
  finding: 11,
  claim: 12,
  scenario: 13,
  run: 14,
  audit: 15,
  notificationEvent: 16,
  notification: 17,
  assumptionSet: 18,
  bug: 19,
} as const;

/** A JSON value as a SQL literal (synthetic, generated data only; quotes doubled). */
function sqlJson(value: unknown): string {
  return `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;
}

export interface PerfSeedSummary {
  seconds: number;
  rows: Record<string, number>;
  bigPactId: string;
  bigFirmId: string;
}

/** `perf_id(kind, n)`: a deterministic UUIDv7-shaped id (time-ordered by n, then by kind). */
const ID_FUNCTION = `
CREATE OR REPLACE FUNCTION pg_temp.perf_id(kind int, n bigint) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT (
    lpad(to_hex(1767225600000 + n * 1000 + kind), 12, '0') || '7' ||
    substr(md5(kind::text || ':' || n::text), 1, 3) || '8' ||
    substr(md5(kind::text || ':' || n::text), 4, 15)
  )::uuid
$$;`;

/** Statements, in order. Ids are expressed with perf_id(kind, n), so foreign keys line up by construction. */
function seedStatements(scale: number): { label: string; sql: string }[] {
  const v = PERF_VOLUMES;
  const big = {
    evidence: Math.round(v.bigPact.evidenceItems * scale),
    documents: Math.round(v.bigPact.documents * scale),
    pages: Math.round(v.bigPact.documentPages * scale),
    findings: Math.round(v.bigPact.findings * scale),
    claims: Math.round(v.bigPact.claims * scale),
    runs: Math.max(v.bigPact.valuationScenarios, Math.round(v.bigPact.valuationRuns * scale)),
    audit: Math.round(v.bigPact.auditEvents * scale),
    notifications: Math.round(v.bigPact.notifications * scale),
    issues: Math.round(v.bigPact.deliveryIssues * scale),
    customers: Math.max(10, Math.round(v.bigPact.customers * scale)),
    bugs: Math.max(10, Math.round(v.bigPact.bugReports * scale)),
  };
  const orgs = v.organizations;
  const tailOrgs = orgs - 1;
  const tailPacts = tailOrgs * v.longTail.pactsPerOrganization;
  const firstTailDeal = v.bigFirmPacts + 1;
  const firstTailUser = v.bigFirmMembers + 1;
  const pnlRows = v.bigPact.historyMonths * v.bigPact.pnlLines;
  const invoiceLines = Math.max(0, big.evidence - pnlRows - big.issues);
  const id = (kind: keyof typeof KIND, n: string) => `pg_temp.perf_id(${KIND[kind]}, ${n})`;
  // The deal a long-tail row belongs to, and its organization, from the tail pact's index t (0-based).
  const tailDeal = (t: string) => id('deal', `${firstTailDeal} + ${t}`);
  const tailOrg = (t: string) => id('org', `2 + (${t}) / ${v.longTail.pactsPerOrganization}`);
  const tailUser = (t: string) => id('user', `${firstTailUser} + ((${t}) / ${v.longTail.pactsPerOrganization}) * ${v.longTail.membersPerOrganization}`);

  return [
    {
      label: 'organizations',
      sql: `INSERT INTO organizations (id, name, slug, auth0_organization_id, updated_at)
        SELECT ${id('org', 'n')},
               CASE WHEN n = 1 THEN 'Perf Big Firm (synthetic)' ELSE 'Perf Firm ' || n || ' (synthetic)' END,
               CASE WHEN n = 1 THEN '${PERF_PRINCIPALS.bigFirm.slug}' ELSE 'perf-small-' || (n - 1) END,
               CASE WHEN n = 1 THEN '${PERF_PRINCIPALS.bigFirm.auth0OrganizationId}' ELSE 'org_perf-small-' || (n - 1) END,
               now()
        FROM generate_series(1, ${orgs}) AS n`,
    },
    {
      label: 'users',
      sql: `INSERT INTO users (id, auth0_subject, display_name)
        SELECT ${id('user', 'n')},
               CASE n WHEN 1 THEN '${PERF_PRINCIPALS.dealLead}' WHEN 2 THEN '${PERF_PRINCIPALS.analyst}' WHEN 3 THEN '${PERF_PRINCIPALS.seller}'
                      WHEN ${firstTailUser} THEN '${PERF_PRINCIPALS.smallOrgUser}' ELSE 'auth0|perf-user-' || n END,
               'Perf Person ' || n || ' (synthetic)'
        FROM generate_series(1, ${v.bigFirmMembers + tailOrgs * v.longTail.membersPerOrganization}) AS n`,
    },
    {
      label: 'organization memberships',
      sql: `INSERT INTO organization_memberships (id, organization_id, user_id, role)
        SELECT ${id('orgMembership', 'n')},
               CASE WHEN n <= ${v.bigFirmMembers} THEN ${id('org', '1')} ELSE ${id('org', `2 + (n - ${firstTailUser}) / ${v.longTail.membersPerOrganization}`)} END,
               ${id('user', 'n')},
               (CASE WHEN n = 1 OR (n > ${v.bigFirmMembers} AND (n - ${firstTailUser}) % ${v.longTail.membersPerOrganization} = 0) THEN 'ORG_ADMIN' ELSE 'MEMBER' END)::organization_role
        FROM generate_series(1, ${v.bigFirmMembers + tailOrgs * v.longTail.membersPerOrganization}) AS n`,
    },
    {
      label: 'pacts',
      sql: `INSERT INTO deals (id, organization_id, name, target_name, transaction_type, stage, created_by, created_at, updated_at)
        SELECT ${id('deal', 'n')},
               CASE WHEN n <= ${v.bigFirmPacts} THEN ${id('org', '1')} ELSE ${tailOrg(`n - ${firstTailDeal}`)} END,
               CASE WHEN n = 1 THEN 'Project Atlas (big pact, synthetic)' ELSE 'Perf Pact ' || n END,
               'Perf Target ' || n || ' Software',
               'PRIVATE_ACQUIRER',
               (ARRAY['SCREENING','DILIGENCE','NEGOTIATION','SIGNED','CLOSED'])[1 + n % 5],
               CASE WHEN n <= ${v.bigFirmPacts} THEN ${id('user', '1')} ELSE ${tailUser(`n - ${firstTailDeal}`)} END,
               timestamptz '2026-01-01' + n * interval '1 minute',
               timestamptz '2026-01-01' + n * interval '1 minute'
        FROM generate_series(1, ${v.bigFirmPacts + tailPacts}) AS n`,
    },
    {
      label: 'pact memberships',
      // Big firm: the deal lead leads every pact, the analyst works the first 200, the seller contributes to the big pact,
      // and every member watches the big pact. Long tail: the organization's admin leads its pacts.
      sql: `INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role)
        SELECT ${id('dealMembership', 'row_number() OVER ()')}, organization_id, deal_id, user_id, role::deal_role FROM (
          SELECT ${id('org', '1')} AS organization_id, ${id('deal', 'd')} AS deal_id, ${id('user', '1')} AS user_id, 'DEAL_LEAD' AS role FROM generate_series(1, ${v.bigFirmPacts}) AS d
          UNION ALL SELECT ${id('org', '1')}, ${id('deal', 'd')}, ${id('user', '2')}, 'ANALYST' FROM generate_series(1, 200) AS d
          UNION ALL SELECT ${id('org', '1')}, ${id('deal', '1')}, ${id('user', '3')}, 'TARGET_CONTRIBUTOR'
          UNION ALL SELECT ${id('org', '1')}, ${id('deal', '1')}, ${id('user', 'u')}, 'VIEWER' FROM generate_series(4, ${v.bigFirmMembers}) AS u
          UNION ALL SELECT ${tailOrg('t')}, ${tailDeal('t')}, ${tailUser('t')}, 'DEAL_LEAD' FROM generate_series(0, ${tailPacts - 1}) AS t
        ) AS memberships`,
    },
    {
      label: 'connections and sync runs',
      sql: `WITH pacts AS (
          SELECT n, ${id('deal', 'n')} AS deal_id,
                 CASE WHEN n <= ${v.bigFirmPacts} THEN ${id('org', '1')} ELSE ${tailOrg(`n - ${firstTailDeal}`)} END AS organization_id,
                 CASE WHEN n <= ${v.bigFirmPacts} THEN ${id('user', '1')} ELSE ${tailUser(`n - ${firstTailDeal}`)} END AS user_id
          FROM generate_series(1, ${v.bigFirmPacts + tailPacts}) AS n),
        c AS (
          INSERT INTO connections (id, organization_id, deal_id, provider, display_name, mode, config, created_by, updated_at)
          SELECT ${id('connection', 'n')}, organization_id, deal_id, 'billing_upload', 'Billing export (synthetic)', 'LIVE', '{}'::jsonb, user_id, now() FROM pacts
          RETURNING id)
        INSERT INTO sync_runs (id, organization_id, deal_id, connection_id, connector_version, idempotency_key, requested_by, correlation_id)
        SELECT ${id('syncRun', 'n')}, organization_id, deal_id, ${id('connection', 'n')}, 'perf-1', 'perf-' || n, user_id, 'perf-' || n FROM pacts`,
    },
    {
      label: 'evidence: big pact invoice lines',
      sql: `INSERT INTO evidence_items (id, organization_id, deal_id, connection_id, first_sync_run_id, last_sync_run_id, evidence_type, source_system, source_record_id, canonical, content_hash, observed_at)
        SELECT ${id('evidence', 'n')}, ${id('org', '1')}, ${id('deal', '1')}, ${id('connection', '1')}, ${id('syncRun', '1')}, ${id('syncRun', '1')},
               'billing.invoice_line', 'billing_upload:stripe', 'il_' || n,
               jsonb_build_object('line_id', 'il_' || n, 'invoice_id', 'in_' || (n / 3), 'customer_id', 'cus_' || (n % ${big.customers}),
                 'customer_name', 'Customer ' || (n % ${big.customers}) || ' (synthetic)', 'subscription_id', 'sub_' || (n % ${big.customers}),
                 'price_id', 'price_' || (n % 7), 'currency', 'USD', 'amount', (100 + n % 900) || '.00', 'interval', 'month', 'interval_count', '1',
                 'period_start', to_char(date '2021-10-01' + ((n % 60) * interval '1 month'), 'YYYY-MM-DD'),
                 'period_end', to_char(date '2021-11-01' + ((n % 60) * interval '1 month'), 'YYYY-MM-DD'),
                 'invoice_status', 'paid', 'created', to_char(date '2021-10-01' + ((n % 60) * interval '1 month'), 'YYYY-MM-DD')),
               md5('il' || n) || md5('il' || n || 'x'), date '2021-10-01' + ((n % 60) * interval '1 month')
        FROM generate_series(1, ${invoiceLines}) AS n`,
    },
    {
      label: 'evidence: big pact five years of monthly P&L',
      sql: `INSERT INTO evidence_items (id, organization_id, deal_id, connection_id, first_sync_run_id, last_sync_run_id, evidence_type, source_system, source_record_id, canonical, content_hash)
        SELECT ${id('evidence', `${invoiceLines} + m * ${v.bigPact.pnlLines} + l`)}, ${id('org', '1')}, ${id('deal', '1')}, ${id('connection', '1')}, ${id('syncRun', '1')}, ${id('syncRun', '1')},
               'finance.pnl_line', 'pack_upload:FINANCIAL_PNL', 'Line ' || l || '|' || to_char(date '2021-10-01' + m * interval '1 month', 'YYYY-MM'),
               jsonb_build_object('account', 'Line ' || l, 'month', to_char(date '2021-10-01' + m * interval '1 month', 'YYYY-MM'),
                 'amount', ((CASE WHEN l <= 4 THEN 50000 ELSE 4000 END) + m * 100 + l) || '.00',
                 'kind', CASE WHEN l <= 4 THEN 'REVENUE' WHEN l <= 8 THEN 'COST_OF_REVENUE' ELSE 'OPERATING_EXPENSE' END),
               md5('pnl' || m || ':' || l) || md5('pnl' || m || ':' || l || 'x')
        FROM generate_series(0, ${v.bigPact.historyMonths - 1}) AS m, generate_series(1, ${v.bigPact.pnlLines}) AS l`,
    },
    {
      label: 'evidence: big pact delivery issues',
      sql: `INSERT INTO evidence_items (id, organization_id, deal_id, connection_id, first_sync_run_id, last_sync_run_id, evidence_type, source_system, source_record_id, canonical, content_hash)
        SELECT ${id('evidence', `${invoiceLines + pnlRows} + n`)}, ${id('org', '1')}, ${id('deal', '1')}, ${id('connection', '1')}, ${id('syncRun', '1')}, ${id('syncRun', '1')},
               'delivery.issue', 'jira', 'PERF-' || n,
               jsonb_build_object('key', 'PERF-' || n, 'type', 'Story', 'statusCategory', 'DONE',
                 'createdAt', to_char(date '2025-01-01' + (n % 600) * interval '1 day', 'YYYY-MM-DD"T"00:00:00"Z"'),
                 'resolvedAt', to_char(date '2025-01-05' + (n % 600) * interval '1 day', 'YYYY-MM-DD"T"00:00:00"Z"')),
               md5('issue' || n) || md5('issue' || n || 'x')
        FROM generate_series(1, ${big.issues}) AS n`,
    },
    {
      label: 'evidence: long tail',
      sql: `INSERT INTO evidence_items (id, organization_id, deal_id, connection_id, first_sync_run_id, last_sync_run_id, evidence_type, source_system, source_record_id, canonical, content_hash)
        SELECT ${id('evidence', `${big.evidence} + t * ${v.longTail.evidenceItemsPerPact} + n`)}, ${tailOrg('t')}, ${tailDeal('t')},
               ${id('connection', `${firstTailDeal} + t`)}, ${id('syncRun', `${firstTailDeal} + t`)}, ${id('syncRun', `${firstTailDeal} + t`)},
               'billing.invoice_line', 'billing_upload:stripe', 'il_' || n,
               jsonb_build_object('line_id', 'il_' || n, 'customer_id', 'cus_' || (n % 20), 'currency', 'USD', 'amount', (100 + n) || '.00', 'interval', 'month',
                 'interval_count', '1', 'period_start', to_char(date '2025-01-01' + (n % 24) * interval '1 month', 'YYYY-MM-DD'),
                 'period_end', to_char(date '2025-02-01' + (n % 24) * interval '1 month', 'YYYY-MM-DD'), 'invoice_status', 'paid'),
               md5('tail' || t || ':' || n) || md5('tail' || t || ':' || n || 'x')
        FROM generate_series(0, ${tailPacts - 1}) AS t, generate_series(1, ${v.longTail.evidenceItemsPerPact}) AS n`,
    },
    {
      label: 'documents',
      sql: `INSERT INTO documents (id, organization_id, deal_id, file_name, content_type, size_bytes, sha256, object_key, page_count, data_class, ai_excluded, retention_class, visibility, malware_scanner, uploaded_by, created_at, intake_state, category, category_source)
        SELECT ${id('document', 'n')}, organization_id, deal_id, 'perf-document-' || n || '.pdf', 'application/pdf', 20000 + n % 1000, md5('doc' || n) || md5('doc' || n || 'x'),
               organization_id || '/' || deal_id || '/documents/perf-' || n || '.pdf', 1 + n % 40, 'BUSINESS', false, 'DEAL_TERM',
               (CASE WHEN n % 4 = 0 THEN 'SHARED' ELSE 'BUYER_ONLY' END)::evidence_visibility, 'fixture', uploaded_by,
               timestamptz '2026-02-01' + n * interval '10 seconds',
               CASE WHEN n % 3 = 0 THEN 'FILED' ELSE 'UNCLASSIFIED' END, CASE WHEN n % 3 = 0 THEN 'CUSTOMER_CONTRACT' END, CASE WHEN n % 3 = 0 THEN 'AI' END
        FROM (
          SELECT n, ${id('org', '1')} AS organization_id, ${id('deal', '1')} AS deal_id, ${id('user', '1')} AS uploaded_by FROM generate_series(1, ${big.documents}) AS n
          UNION ALL
          SELECT ${big.documents} + t * ${v.longTail.documentsPerPact} + d, ${tailOrg('t')}, ${tailDeal('t')}, ${tailUser('t')}
          FROM generate_series(0, ${tailPacts - 1}) AS t, generate_series(1, ${v.longTail.documentsPerPact}) AS d
        ) AS docs`,
    },
    {
      label: 'document pages (big pact)',
      sql: `INSERT INTO document_pages (id, organization_id, deal_id, document_id, page_number, checksum, text, search_vector)
        SELECT ${id('page', 'n')}, ${id('org', '1')}, ${id('deal', '1')}, ${id('document', '1 + (n - 1) / 2')}, 1 + (n - 1) % 2, md5('page' || n) || md5('page' || n || 'x'),
               txt, to_tsvector('english', txt)
        FROM (SELECT n, 'Synthetic page ' || n || '. The customer may terminate on a change of control. Revenue is recognised monthly.' AS txt
              FROM generate_series(1, ${big.pages}) AS n) AS p`,
    },
    {
      label: 'findings',
      sql: `INSERT INTO findings (id, organization_id, deal_id, domain, title, description, severity, confidence, status, origin, fingerprint, created_by, evidence_version, version, created_at, updated_at)
        SELECT ${id('finding', 'n')}, organization_id, deal_id,
               (ARRAY['FINANCIAL','COMMERCIAL','SECURITY','LEGAL','OPERATIONAL'])[1 + n % 5]::finding_domain,
               'Synthetic finding ' || n, 'A synthetic finding for the benchmark.',
               (ARRAY['INFO','LOW','MEDIUM','HIGH','CRITICAL'])[1 + n % 5]::finding_severity, 'MEDIUM',
               (ARRAY['DRAFT','IN_REVIEW','ACCEPTED','REJECTED'])[1 + n % 4]::finding_status, 'HEURISTIC', 'perf:' || n,
               '{"kind":"SYSTEM","rule":"perf"}'::jsonb, 1, 1, timestamptz '2026-03-01' + n * interval '1 minute', timestamptz '2026-03-01' + n * interval '1 minute'
        FROM (
          SELECT n, ${id('org', '1')} AS organization_id, ${id('deal', '1')} AS deal_id FROM generate_series(1, ${big.findings}) AS n
          UNION ALL
          SELECT ${big.findings} + t * ${v.longTail.findingsPerPact} + f, ${tailOrg('t')}, ${tailDeal('t')}
          FROM generate_series(0, ${tailPacts - 1}) AS t, generate_series(1, ${v.longTail.findingsPerPact}) AS f
        ) AS f`,
    },
    {
      label: 'claims (big pact)',
      sql: `INSERT INTO deal_claims (id, organization_id, deal_id, statement, origin, created_by, updated_by)
        SELECT ${id('claim', 'n')}, ${id('org', '1')}, ${id('deal', '1')}, 'Synthetic claim ' || n || ': revenue grew in the year.', 'MANUAL', ${id('user', '1')}, ${id('user', '1')}
        FROM generate_series(1, ${big.claims}) AS n`,
    },
    {
      label: 'valuation scenarios and runs (big pact)',
      // Each scenario's inputs and the valuation engine's result for them (perf-valuation-runs.ts, generated and checked
      // by apps/api/src/perf/perf-valuation.test.ts), so the valuation, anchors and benchmark routes read real runs.
      sql: `WITH v AS (
          SELECT ordinality AS s, run -> 'inputs' AS inputs, run -> 'result' AS result
          FROM jsonb_array_elements(${sqlJson(PERF_VALUATION_RUNS)}) WITH ORDINALITY AS r(run, ordinality)),
        s AS (
          INSERT INTO valuation_scenarios (id, organization_id, deal_id, name, currency, transaction_type, assumption_version, created_by, created_at, updated_at, version)
          SELECT ${id('scenario', 's')}, ${id('org', '1')}, ${id('deal', '1')}, 'Scenario ' || s, 'USD', 'PRIVATE_ACQUIRER', 1, ${id('user', '1')}, now(), now(), 1
          FROM v RETURNING id),
        a AS (
          INSERT INTO valuation_assumption_sets (id, organization_id, deal_id, scenario_id, version, values, created_by, created_at)
          SELECT ${id('assumptionSet', 's')}, ${id('org', '1')}, ${id('deal', '1')}, ${id('scenario', 's')}, 1,
                 jsonb_build_object('assumptions', inputs -> 'assumptions', 'bridge', inputs -> 'bridge', 'stockConsiderationShare', inputs -> 'stockConsiderationShare',
                   'findingLinks', '[]'::jsonb, 'balanceSheetLinks', '[]'::jsonb, 'lbo', inputs -> 'lbo', 'accretionDilution', inputs -> 'accretionDilution',
                   'sensitivity', inputs -> 'sensitivity'),
                 ${id('user', '1')}, timestamptz '2026-04-01'
          FROM v RETURNING id)
        INSERT INTO valuation_runs (id, organization_id, deal_id, scenario_id, assumption_version, inputs, result, ran_by, ran_at)
        SELECT ${id('run', 'n')}, ${id('org', '1')}, ${id('deal', '1')}, ${id('scenario', `1 + n % ${v.bigPact.valuationScenarios}`)}, 1, v.inputs, v.result, ${id('user', '1')},
               timestamptz '2026-04-01' + n * interval '1 hour'
        FROM generate_series(1, ${big.runs}) AS n JOIN v ON v.s = 1 + n % ${v.bigPact.valuationScenarios}`,
    },
    {
      label: 'bug reports (big firm)',
      sql: `INSERT INTO bug_reports (id, number, organization_id, deal_id, reporter_user_id, trigger, fingerprint, title, what_happened, severity, status, first_seen_at, last_seen_at, updated_at)
        SELECT ${id('bug', 'n')}, n, ${id('org', '1')}, CASE WHEN n % 2 = 0 THEN ${id('deal', '1')} END, ${id('user', '1')},
               (ARRAY['USER_REPORT','FRONTEND_EXCEPTION','BACKEND_EXCEPTION','JOB_EXHAUSTED'])[1 + n % 4], 'perf:' || n,
               'Synthetic bug ' || n, 'A synthetic report for the benchmark.', (ARRAY['LOW','MEDIUM','HIGH','BLOCKER'])[1 + n % 4],
               (ARRAY['NEW','TRIAGED','IN_PROGRESS','RESOLVED','WONT_FIX'])[1 + n % 5],
               timestamptz '2026-06-01' + n * interval '1 hour', timestamptz '2026-06-01' + n * interval '1 hour', timestamptz '2026-06-01' + n * interval '1 hour'
        FROM generate_series(1, ${big.bugs}) AS n`,
    },
    {
      label: 'audit events',
      sql: `INSERT INTO audit_events (id, organization_id, deal_id, actor_user_id, action, target_type, target_id, outcome, request_id, occurred_at, chain_seq, hash)
        SELECT ${id('audit', 'n')}, organization_id, deal_id, actor, (ARRAY['deal.updated','document.viewed','finding.reviewed','evidence.viewed'])[1 + n % 4],
               'deal', deal_id::text, 'SUCCEEDED', 'perf-' || n, timestamptz '2025-01-01' + n * interval '10 seconds', n, md5('audit' || n)
        FROM (
          SELECT n, ${id('org', '1')} AS organization_id, ${id('deal', '1')} AS deal_id, ${id('user', '1 + n % 3')} AS actor FROM generate_series(1, ${big.audit}) AS n
          UNION ALL
          SELECT ${big.audit} + t * ${v.longTail.auditEventsPerPact} + a, ${tailOrg('t')}, ${tailDeal('t')}, ${tailUser('t')}
          FROM generate_series(0, ${tailPacts - 1}) AS t, generate_series(1, ${v.longTail.auditEventsPerPact}) AS a
        ) AS e`,
    },
    {
      label: 'notification events and notifications',
      sql: `WITH src AS (
          SELECT n, ${id('org', '1')} AS organization_id, ${id('deal', '1')} AS deal_id, ${id('user', '1 + n % 3')} AS user_id FROM generate_series(1, ${big.notifications}) AS n
          UNION ALL
          SELECT ${big.notifications} + t * ${v.longTail.notificationsPerPact} + k, ${tailOrg('t')}, ${tailDeal('t')}, ${tailUser('t')}
          FROM generate_series(0, ${tailPacts - 1}) AS t, generate_series(1, ${v.longTail.notificationsPerPact}) AS k),
        ev AS (
          INSERT INTO notification_events (id, organization_id, deal_id, type, urgency, dedupe_key, link_path, visibility, created_at)
          SELECT ${id('notificationEvent', 'n')}, organization_id, deal_id, 'DOCUMENT_ADDED', CASE WHEN n % 10 = 0 THEN 'ACT_NOW' ELSE 'FYI' END, 'perf:' || n,
                 '/deals/' || deal_id || '/documents', 'BUYER_ONLY', timestamptz '2026-05-01' + n * interval '1 minute'
          FROM src RETURNING id)
        INSERT INTO notifications (id, organization_id, deal_id, event_id, user_id, urgency, visibility, read_at, email_status, created_at)
        SELECT ${id('notification', 'n')}, organization_id, deal_id, ${id('notificationEvent', 'n')}, user_id, CASE WHEN n % 10 = 0 THEN 'ACT_NOW' ELSE 'FYI' END, 'BUYER_ONLY',
               CASE WHEN n % 2 = 0 THEN timestamptz '2026-06-01' END, 'IN_APP_ONLY', timestamptz '2026-05-01' + n * interval '1 minute'
        FROM src`,
    },
  ];
}

function assertPerfDatabase(connectionString: string): void {
  const name = new URL(connectionString).pathname.replace(/^\//, '');
  if (!/perf/i.test(name)) throw new Error(`perf seed: refusing database "${name}": its name must contain "perf" (synthetic benchmark data only)`);
}

/**
 * Seed the benchmark database. It must be migrated and empty of pacts. Returns the row counts.
 * Run as the schema owner (a superuser locally and in CI: triggers are switched off for the load).
 */
export async function seedPerfDatabase(connectionString: string, options: { scale?: number; log?: (line: string) => void } = {}): Promise<PerfSeedSummary> {
  assertPerfDatabase(connectionString);
  const scale = options.scale ?? 1;
  if (PERF_VALUATION_RUNS.length !== PERF_VOLUMES.bigPact.valuationScenarios) throw new Error('perf seed: PERF_VALUATION_RUNS holds one input set per valuation scenario; regenerate it');
  const log = options.log ?? (() => undefined);
  const client = new pg.Client({ connectionString, options: '-c TimeZone=UTC' });
  await client.connect();
  const started = Date.now();
  const rows: Record<string, number> = {};
  try {
    const existing = await client.query<{ n: number }>('SELECT count(*)::int AS n FROM deals');
    if ((existing.rows[0]?.n ?? 0) > 0) throw new Error('perf seed: the database already holds pacts; drop and migrate it again first');
    await client.query(ID_FUNCTION);
    // The fast path: no row triggers (audit chain, immutability guards) while bulk-loading synthetic rows.
    await client.query("SET session_replication_role = 'replica'");
    await client.query('SET synchronous_commit = off');
    for (const statement of seedStatements(scale)) {
      const step = Date.now();
      const result = await client.query(statement.sql);
      rows[statement.label] = result.rowCount ?? 0;
      log(`perf seed: ${statement.label}: ${result.rowCount ?? 0} rows in ${((Date.now() - step) / 1000).toFixed(1)}s`);
    }
    await client.query("SET session_replication_role = 'origin'");
    const analyze = Date.now();
    await client.query('ANALYZE');
    log(`perf seed: ANALYZE in ${((Date.now() - analyze) / 1000).toFixed(1)}s`);
    const ids = await client.query<{ deal: string; org: string }>(`SELECT pg_temp.perf_id(${KIND.deal}, 1)::text AS deal, pg_temp.perf_id(${KIND.org}, 1)::text AS org`);
    const first = ids.rows[0];
    if (!first) throw new Error('perf seed: could not read back the seeded ids');
    return { seconds: (Date.now() - started) / 1000, rows, bigPactId: first.deal, bigFirmId: first.org };
  } finally {
    await client.end();
  }
}

/** Drop and create the benchmark database (its name must contain "perf"), through the server's `postgres` database. */
export async function resetPerfDatabase(connectionString: string): Promise<void> {
  assertPerfDatabase(connectionString);
  const url = new URL(connectionString);
  const name = url.pathname.replace(/^\//, '');
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`perf seed: refusing database name "${name}"`);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${name}`);
  } finally {
    await client.end();
  }
}
