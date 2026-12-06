# Pactlab: Claude Code product specification

**Product type:** AI-assisted M&A diligence and deal-decision platform for acquisitions of software and SaaS companies  
**Product name:** Pactlab  
**Primary domain:** `pactlab.ai`  
**Implementation language:** TypeScript across web, API, workers and infrastructure  
**Primary AI:** Anthropic Claude  
**Architecture:** Modular monolith with an isolated scanning plane  
**Status:** Build-ready specification for Claude Code

> **Brand note:** Pactlab — Latin for pact/covenant. Tagline: “Every deal is a pact. Make it an honest one.” Primary domain: `pactlab.ai`.
>
> **Naming caveat:** Pactlab and every domain in this document require domain registration, company-name, trademark and linguistic checks immediately before adoption. A search-engine screen is not a registrar or legal clearance.

---

## 1. Product mandate

Build a secure decision system that connects evidence from billing systems, code repositories, cloud accounts, contracts and uploaded diligence material; converts that evidence into reviewable findings; and lets authorized humans map accepted findings into valuation adjustments, deal terms and post-close actions.

The differentiator is not storage, scanning, a generic chat interface or another deal CRM. The proprietary loop is:

```text
source evidence
  -> normalized evidence
  -> reviewable finding
  -> explicit assumption
  -> valuation scenario
  -> proposed deal term
  -> approved integration action
```

Every downstream result must remain traceable to its source evidence and reviewer decision.

### Product principles

1. **Build narrowly; integrate aggressively.** Build the evidence model, diligence logic, metrics normalization, valuation scenarios, risk register and evidence-to-deal workflow. Integrate identity, CRM, VDR, billing sources, cloud billing, scanners, HRIS, email and project/scrum systems.
2. **Claude assists; humans decide.** Claude may classify, extract, summarize, compare and draft. It must not silently approve findings, determine a purchase price, or make a legal conclusion.
3. **Calculations are deterministic.** Money, ownership percentages, KPI definitions and scenario outputs come from versioned code and stored inputs, never free-form model text.
4. **Citations are mandatory.** An AI answer without a resolvable source citation is incomplete and cannot be promoted to a finding.
5. **Target trust is a product feature.** Use least-privilege access, ephemeral scanning, tenant isolation, revocable credentials and explicit retention controls.
6. **Do not persist source code.** Store findings, file paths, hashes, ruleset versions and supporting snippets only when policy permits. Destroy scan workspaces after completion.
7. **PostgreSQL is the source of truth.** Use relational tables for business truth and JSONB for variable provider payloads. Treat graph views as projections, not as a separate system of record.

---

## 2. Users and permissions

### Primary personas

- **Deal lead:** Creates deals, controls access, approves scenarios and owns the investment recommendation.
- **Diligence analyst:** Connects sources, reviews evidence, creates findings and prepares reports.
- **Technical reviewer:** Reviews code, security, OSS and cloud findings.
- **Finance reviewer:** Validates ARR, cohorts, concentration, unit economics and valuation assumptions.
- **Legal reviewer:** Reviews contract extractions and legal implications.
- **Target contributor:** Supplies documents and connections but cannot see buyer-only analysis.
- **Investment committee viewer:** Reads approved conclusions, scenarios and cited evidence.
- **Organization administrator:** Manages identity, SSO, policies, retention and audit export.

### Role model

Use organization membership plus deal membership. Initial roles are `ORG_OWNER`, `ORG_ADMIN`, `DEAL_LEAD`, `ANALYST`, `REVIEWER`, `ADVISER`, `TARGET_CONTRIBUTOR` and `VIEWER`.

Permissions must be checked server-side. Frontend visibility is never authorization. Target contributors must be isolated from buyer-only findings, valuation assumptions and negotiation terms unless a deal lead explicitly shares an item.

---

## 3. Scope and product modules

### Release 1: complete evidence loop

The first release is successful when a buyer can create a deal, import source data, verify recurring revenue, review technology risk, ask questions across documents, approve findings and see those findings alter a valuation scenario.

1. **Deal context hub:** Thin deal shell with stage, target, team, permissions, tasks and evidence status. Sync to a best-in-class CRM rather than recreating one.
2. **SaaS metrics:** CSV and Stripe ingestion; normalized MRR and ARR; NRR, GRR, churn, cohorts and concentration; reconciliation against management figures.
3. **Valuation workbench:** ARR-multiple, DCF and scenario views; assumptions; sensitivity tables; purchase-price bridge.
4. **Technology diligence:** Read-only GitHub connection, partner scanner output ingestion, code-health indicators, SBOM and license findings.
5. **Priced risk register:** Severity, confidence, cost-to-fix, time-to-fix, evidence, reviewer state and suggested deal consequence.
6. **Document AI:** Secure upload or VDR access, Claude Q&A, typed extraction, exact-page citations and reviewer approval.

### Later releases

- **Release 2:** Full VDR integration, security/compliance review, cloud unit economics, deeper contract review, and team/key-person risk fed by read-only HRIS plus project/scrum data.
- **Release 3:** Target sourcing integrations, lookalike discovery and export of risk-linked 100-day plans to Midaxo, Devensoft or customer task systems.

### Thirteen-module contract

| Module | Strategy | Release |
|---|---|---:|
| Target sourcing | Integrate | 3 |
| Deal pipeline / CRM | Integrate | 1 |
| Valuation engine | Build | 1 |
| SaaS metrics | Build | 1 |
| Virtual data room | Integrate | 2 |
| Technology diligence | Partner | 1 |
| OSS and IP risk | Partner | 1 |
| Security and compliance | Partner | 2 |
| Cloud and unit economics | Build | 2 |
| Team and key-person risk | Build + integrate | 2 |
| AI contract review | Integrate + workflow | 1 |
| Risk to valuation | Build | 1 |
| Post-merger integration | Integrate | 3 |

### Explicit non-goals

Do not build a proprietary SAST/SCA scanner, a full VDR, a billing platform, a foundation model, a relationship-intelligence CRM or a generic project-management suite. Do not add Neo4j until measured production queries show PostgreSQL recursive queries are insufficient.

### Transaction types

Pactlab supports three transaction types. Transaction type is a first-class deal attribute, set at deal creation and versioned thereafter; it drives which modules are enabled, which data sources are ingested, and which valuation methods are offered. The evidence → finding → assumption → valuation core is unchanged across types — only the inputs ingested and the valuation math around findings differ.

| Type | Acquirer | Target listing | Default posture |
|---|---|---|---|
| Public acquirer | Public company | Private or public | Disclosure-led |
| Private acquirer | PE / private buyer | Private | Data-room discovery |
| Take-private | PE / consortium | Public | Disclosure + LBO |

**Deal configuration:**

- **Stored attribute:** `deals.transaction_type` is one of `PUBLIC_ACQUIRER`, `PRIVATE_ACQUIRER`, or `TAKE_PRIVATE`, set at deal creation and shown on the deal shell. Changing it later is a versioned deal event, not a silent edit, and re-runs module and valuation configuration.
- **Module enablement:** Type selects the default module set (for example, market-data and EDGAR modules only for public targets; LBO modelling only for take-privates). Deal leads may enable additional modules, but type-inapplicable modules stay hidden by default.
- **Data-source defaults:** Type determines which connectors are offered first at setup — EDGAR and market prices for public targets, VDR and billing/code/cloud sources for private targets. All connectors remain behind the standard consent and least-privilege flow.
- **Valuation defaults:** Type determines which valuation methods are pre-configured in the workbench (see *Valuation additions* below). Methods not offered for a type require an explicit deal-lead override with rationale.

**SEC EDGAR ingestion (public targets):**

- **Integrate, do not build:** Add an EDGAR adapter behind the standard connector contract. EDGAR is free and structured, so Pactlab consumes it rather than recreating filing access or parsing infrastructure.
- **Filing types:** Ingest 10-K, 10-Q, 8-K, DEF 14A proxy statements, and S-4 registration statements where relevant to the deal. Prefer XBRL-structured financials where available; fall back to filing text extraction with page-level citations.
- **Normalized output:** Filings land as evidence items with issuer, form type, period, filing date, accession reference, and content hash. Financial line items from XBRL feed the metrics engine on the same normalized ledger used for private-target billing data.
- **Refresh:** Re-sync on new filings during the deal; a new 8-K or amended filing creates new evidence and marks dependent findings and scenarios stale, following the existing freshness rules.

**Disclosure-gap analysis (public targets):**

- **What it is:** A first-class finding source that compares what the target has told public markets against what diligence evidence shows, and flags discrepancies as reviewable findings.
- **Comparison pairs:** Filing assertion versus data-room or system evidence — for example, the 10-K reports a revenue or headcount figure and the billing ledger or HRIS snapshot shows a materially different one; risk-factor language versus scanner, security, or contract evidence; segment or customer-concentration disclosure versus normalized metrics.
- **Output shape:** Each gap becomes a draft finding with two citations — one to the filing passage or XBRL item, one to the contradicting evidence — plus a reviewer workflow identical to any other finding. Gaps are never auto-accepted, and a gap with only one side evidenced stays a diligence question, not a finding.
- **Where it runs:** Disclosure-gap checks run deterministically where structured data exists on both sides (financials, headcount, concentration) and as Claude-assisted comparisons for narrative disclosure, under the standard citation and human-review rules.

**Valuation additions (by type):**

The valuation engine keeps its deterministic, versioned-assumption contract. Transaction type adds these methods alongside the existing ARR-multiple and DCF:

- **Trading comps (public targets):** Comparable-company multiples computed off live market prices (price, shares outstanding, net debt) with the price timestamp and source stored on the scenario version. Comps refresh marks dependent scenarios stale rather than silently repricing them.
- **Premium analysis (public targets):** Offer premium over the unaffected price and over 30-day VWAP, with the unaffected date and lookback window stored as explicit scenario inputs. This is the standard take-private and public-target pricing lens.
- **LBO model (take-privates):** Entry price, debt capacity and structure, sponsor equity, exit multiple and horizon, producing IRR and money-multiple outputs. All leverage and exit assumptions are typed, versioned inputs; returns are computed in code, never drafted by the model.
- **Accretion/dilution (public acquirers paying in stock):** When consideration includes acquirer shares, model the effect on acquirer EPS and ownership using acquirer and target earnings, share counts, and the exchange ratio as stored inputs.

**Deal process tracking (public-deal mechanics):**

- **Lightweight timeline/checklist:** Public-deal mechanics are tracked as a deal-level checklist with owners, dates, and evidence links — not a workflow engine. Items include tender offer launch and expiry, shareholder vote, go-shop period start/end, HSR and CFIUS filing and clearance milestones, and S-4 effectiveness where applicable.
- **Finding linkage:** A missed or at-risk milestone can be raised as a finding or deal term, but the checklist itself is status tracking only; it does not file anything with a regulator or exchange.

**Private-target baseline:**

- **Discovery from scratch:** Private targets remain the current baseline — diligence is data-room-driven, built from connected billing, code, cloud, contract, and document evidence rather than public filings.
- **No EDGAR dependency:** Private-acquirer and private-target deals require no EDGAR or market-price ingestion; those modules stay disabled unless the target is or becomes public during the deal.

---

## 4. Technical architecture

### Chosen stack

| Layer | Choice | Rationale |
|---|---|---|
| Web | Next.js + TypeScript | App Router, SSR, mature React stack |
| UI | Tailwind + shadcn/ui | Fast, consistent enterprise UI |
| Charts | ECharts | Metrics and scenario visuals |
| Graph views | React Flow | Evidence and dependency maps |
| API | NestJS + Fastify | Strong modules and typed boundaries |
| Contracts | OpenAPI + Zod | Runtime and compile-time validation |
| Jobs | BullMQ + Redis | Idempotent async ingestion |
| Database | PostgreSQL | Transactions, joins, RLS, JSONB |
| ORM | Prisma | Typed access and migrations |
| Retrieval | pgvector | Optional semantic retrieval |
| Files | S3-compatible storage | Tenant-scoped evidence objects |
| AI | Anthropic SDK | Claude-first reasoning layer |
| Scanning | Fargate tasks | Ephemeral, isolated workloads |
| Infrastructure | AWS CDK in TypeScript | One language, reviewable IaC |
| Telemetry | OpenTelemetry + Sentry | Traces, errors and job visibility |

**Database decision:** PostgreSQL is the relational system of record. Use JSONB for raw provider payloads and scanner-specific details. Use an `evidence_edges` table for relationships and recursive CTEs for traversal. Introduce a graph database only after profiling proves it is necessary.

### Deployment topology

```text
CloudFront / WAF
      |
Next.js web service
      |
NestJS API service ------------------------------+
      |                                           |
      +--> PostgreSQL / RDS                       +--> Auth0
      +--> Redis / ElastiCache                    +--> Anthropic API
      +--> S3 evidence store                      +--> CRM / VDR / billing APIs
      +--> queue                                  +--> cloud billing APIs
              |
        worker service
              |
        scan orchestrator
              |
        one ephemeral Fargate task per scan
              |
        normalized findings only; workspace destroyed
```

Run web, API and workers as separate deployable applications in one monorepo. Keep the API a modular monolith until scaling, compliance or team ownership creates a measured need to extract a service.

### Monorepo layout

```text
apps/
  web/                 Next.js application
  api/                 NestJS HTTP API
  worker/              NestJS standalone BullMQ consumers
  scanner-orchestrator/ scan job creation and result intake
packages/
  domain/              entities, value objects, policies
  contracts/           Zod schemas and generated API types
  db/                  Prisma schema, migrations, RLS tests
  connectors/          provider adapter interfaces
  ai/                  Claude gateway, prompts, tools, evals
  calculations/        metrics and valuation engines
  ui/                  design system and shared components
  observability/       logging, tracing, metrics
  config/              validated runtime configuration
infra/
  cdk/                 AWS infrastructure
fixtures/
  synthetic/           deterministic cross-system company data
  cassettes/           sanitized provider sandbox responses
```

Use `pnpm` workspaces and Turborepo. Enforce TypeScript strict mode, ESLint, Prettier, dependency boundaries and conventional commits.

---

## 5. Core data model

Use UUIDv7 identifiers. Every deal-scoped row carries both `organization_id` and `deal_id`. All timestamps are UTC. Monetary values use `numeric` with explicit currency and scale; never use JavaScript floating-point arithmetic for money.

### Identity and tenancy

- `organizations`: customer account, region, policy profile and retention settings.
- `users`: external identity reference and profile metadata.
- `organization_memberships`: user, organization, role and status.
- `deals`: target identity, transaction type (`PUBLIC_ACQUIRER`, `PRIVATE_ACQUIRER` or `TAKE_PRIVATE`; see §3 *Transaction types*), stage, owner, base currency and status.
- `deal_consents`: per-deal target-side consent flag, allowed people-data purposes, granted/granted-by/revoked timestamps and scope version.
- `deal_memberships`: deal-specific role and visibility constraints.
- `access_grants`: time-bounded grants for target contributors and advisers.

### Sources and evidence

- `connections`: provider type, external account reference, encrypted-secret reference, scopes, status and expiry. Never store raw access tokens in PostgreSQL.
- `sync_runs`: connector version, cursor, started/completed time, counts, error class and idempotency key.
- `evidence_items`: normalized evidence type, source, observed date, canonical JSON, content hash and sensitivity.
- `evidence_edges`: source item, target item, relationship type and reason.
- `documents`: metadata, object-store key, checksum, page count and retention class.
- `document_pages`: page number, extracted text reference and checksum.
- `citations`: evidence or document-page pointer, character/region coordinates and quote hash.

### People, compensation and delivery

- `employees`: normalized employee identity, `connection_id`, provider, `vendor_employee_id`, name, role, level, internal `manager_id`, start date, derived tenure, location, employment type and source freshness. Uniqueness is `(organization_id, deal_id, provider, vendor_employee_id)`.
- `compensation_snapshots`: employee, compensation band, nullable base salary, currency, pay period, effective date, observed date and source reference. Keep compensation out of `employees` so a dedicated permission and audit path can protect every read.
- `contributor_identities`: an employee-to-account map for Git, issue-tracker and code-review identities, including match method, confidence and reviewer status. Never join people by display name alone.
- `sprints`: provider project and sprint IDs, name, state, start/end dates, committed/completed work, velocity, completion rate and a JSONB provider-details field. Uniqueness is `(organization_id, deal_id, provider, vendor_sprint_id)`.
- `project_issues`: provider project and issue IDs, sprint, assignee identity, status, points, created/started/completed timestamps, cycle time and JSONB provider-specific fields. Uniqueness is `(organization_id, deal_id, provider, vendor_issue_id)`.
- `contribution_rollups`: employee or unresolved contributor identity, period, ticket throughput, median cycle time, completed points, commits, changed lines, pull requests, reviews, review turnaround, source coverage and identity-match confidence. Rollups are reproducible snapshots, not performance ratings.

All rows carry `organization_id` and `deal_id` and are covered by the existing tenant RLS. Store stable normalized fields relationally; use JSONB only for provider-specific shapes that do not drive authorization or core calculations. HR and project records retain source connection, observed time and sync-run provenance.

### Diligence and decisions

- `findings`: domain, title, description, severity, confidence, materiality, status, owner and source version.
- `finding_evidence`: many-to-many links between findings and evidence/citations.
- `finding_reviews`: decision, reviewer, rationale and timestamp. Reviews are append-only.
- `assumptions`: typed name, value, units, range, source and approval state.
- `valuation_scenarios`: base/bull/bear or custom scenario, methodology and version.
- `scenario_inputs`: scenario, assumption, override and rationale.
- `valuation_results`: deterministic output snapshot and calculation-engine version.
- `valuation_adjustments`: finding, scenario, adjustment type, range and approval state.
- `deal_terms`: price cut, escrow, earnout, indemnity, covenant or closing condition.
- `integration_actions`: finding-linked action, owner, dependency, due phase and status.

### AI and audit

- `ai_runs`: task type, model alias, resolved model ID, prompt version/hash, tool calls, token counts, latency, status and reviewer outcome.
- `ai_outputs`: structured JSON, rendered text and schema version.
- `ai_citations`: AI output field path to citation mapping.
- `audit_events`: append-only actor, action, target, request ID, IP metadata, timestamp and hash-chain fields.
- `outbox_events`: reliable domain-event publication from the database transaction.

### Required invariants

1. A finding cannot enter `ACCEPTED` without at least one evidence link and one reviewer.
2. A valuation adjustment cannot become `APPROVED` unless its finding is accepted.
3. Every valuation result stores the exact input snapshot and calculation-engine version.
4. AI output cannot be promoted to evidence unless its schema validates and all citations resolve.
5. Deleting a source must not erase approved decision history; it must render the source unavailable while preserving hashes, provenance and authorized retention records.
6. Cross-tenant foreign keys are impossible by composite constraints, not merely application convention.
7. HRIS sync and named people-data access require active deal consent; compensation reads additionally require `TEAM_COMPENSATION_READ` and an audit event in the same request path.
8. A contribution rollup cannot attribute activity to an employee unless the identity mapping is deterministic or reviewer-approved.

---

## 6. Backend modules and boundaries

Each NestJS module owns its domain logic and repository interfaces. Modules communicate through typed application services or domain events; they may not reach into another module's tables directly.

- **IdentityModule:** Auth0 token validation, user projection, memberships and SSO policy.
- **DealsModule:** Deal lifecycle, stages, participants, tasks and source readiness.
- **ConnectionsModule:** OAuth/install flows, encrypted-secret references, scope validation and revocation.
- **IngestionModule:** Sync scheduling, idempotency, raw-to-normalized mapping and reconciliation.
- **EvidenceModule:** Evidence records, lineage edges, citations and access policy.
- **MetricsModule:** Revenue ledger, normalization rules, cohorts, retention and concentration.
- **PeopleModule:** HRIS ingestion, employee identity, compensation access policy, consent state and aggregate workforce views.
- **DeliveryModule:** Project/scrum ingestion, sprints, issues, contributor identity resolution and reproducible activity rollups.
- **TeamRiskModule:** Retention-risk indicators, key-person evidence and post-merger compensation-harmonization scenarios; consumes approved People and Delivery outputs without owning connector logic.
- **ScanningModule:** Scan requests, runner orchestration, signed result intake and scanner normalization.
- **DocumentsModule:** Uploads, page extraction, VDR references, redaction state and document Q&A context.
- **FindingsModule:** Findings, evidence links, review workflow, severity and materiality.
- **ValuationModule:** Assumptions, methods, scenarios, sensitivities and purchase-price bridge.
- **DealTermsModule:** Proposed adjustments, approvals and negotiation-term exports.
- **IntegrationModule:** Risk-linked action handoff and external task-system export.
- **AiModule:** Claude gateway, prompt registry, tools, structured schemas, caching policy and evaluations.
- **AuditModule:** Append-only events, exports and integrity verification.

### Connector contract

Every external connector implements:

```ts
interface EvidenceConnector<TConfig, TCursor, TRaw, TNormalized> {
  readonly provider: string;
  readonly version: string;
  validateAccess(config: TConfig): Promise<AccessReport>;
  sync(input: SyncInput<TConfig, TCursor>): AsyncIterable<TRaw>;
  normalize(raw: TRaw, context: NormalizeContext): TNormalized[];
  nextCursor(raw: TRaw): TCursor | null;
  revoke?(config: TConfig): Promise<void>;
}
```

Adapters authenticate, fetch, paginate, translate and report provider errors. They must not contain materiality, valuation or approval logic.

### HRIS adapter family

Implement read-only adapters for Workday, BambooHR, Rippling, HiBob and Deel behind this contract:

```ts
type EmploymentType = 'FTE' | 'CONTRACTOR' | 'PART_TIME' | 'INTERN' | 'OTHER';

type NormalizedEmployee = {
  vendorEmployeeId: string;
  name: { display: string; given?: string; family?: string };
  role?: string;
  level?: string;
  managerVendorEmployeeId?: string;
  startDate?: string;
  tenureDaysAtSnapshot?: number;
  location?: { country?: string; region?: string; city?: string };
  employmentType: EmploymentType;
  compensation?: {
    band?: string;
    salary?: string | null; // decimal string when present
    currency?: string;
    payPeriod?: 'HOUR' | 'MONTH' | 'YEAR';
    effectiveAt?: string;
  };
  observedAt: string;
  providerDetails?: Record<string, unknown>;
};

interface HrisAdapter<TConfig, TCursor> {
  readonly provider: 'workday' | 'bamboohr' | 'rippling' | 'hibob' | 'deel';
  requiredScopes(): OAuthScopeManifest;
  validateAccess(config: TConfig): Promise<AccessReport>;
  listEmployees(input: SyncInput<TConfig, TCursor>): AsyncIterable<NormalizedEmployee>;
  nextCursor(): TCursor | null;
  revoke?(config: TConfig): Promise<void>;
}
```

Each provider manifest requests the minimum read grants needed for identity, reporting line, role/level, start date, location and employment type. Compensation access is a separate optional grant: Workday worker and compensation security domains; BambooHR employee-directory and compensation fields; Rippling worker, employment and compensation resources; HiBob people, lifecycle and compensation resources; Deel people, contracts and compensation resources. Pin the exact vendor scope names from current official documentation when implementing each adapter; fail closed if required grants are absent and never request write, payroll-run or payment permissions.

Run an HRIS snapshot weekly and on explicit demand. Upsert idempotently by provider plus `vendorEmployeeId`; a repeated snapshot must update freshness without duplicating an employee or compensation record. Persist compensation through the restricted table path only. The TeamRiskModule consumes the normalized records for retention-risk indicators and post-merger compensation-harmonization planning.

### Project and scrum adapter family

Implement read-only adapters for Jira, Linear, Asana and Shortcut. The common contract emits normalized projects, sprints/cycles, issues and contributor identities. Jira and Linear ship first; Asana and Shortcut remain plug-compatible follow-ons.

```ts
type NormalizedSprint = {
  vendorProjectId: string;
  vendorSprintId: string;
  name: string;
  state: 'PLANNED' | 'ACTIVE' | 'CLOSED';
  startAt?: string;
  endAt?: string;
  committedUnits?: string;
  completedUnits?: string;
  velocity?: string;
  completionRate?: string;
};

type NormalizedIssue = {
  vendorProjectId: string;
  vendorIssueId: string;
  vendorSprintId?: string;
  contributorVendorId?: string;
  status: string;
  estimateUnits?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  cycleTimeSeconds?: number;
  providerDetails?: Record<string, unknown>;
};

type NormalizedContributor = {
  vendorContributorId: string;
  displayName?: string;
  verifiedEmailHash?: string;
  providerDetails?: Record<string, unknown>;
};

interface ProjectAdapter<TConfig, TCursor> {
  readonly provider: 'jira' | 'linear' | 'asana' | 'shortcut';
  requiredScopes(): OAuthScopeManifest;
  validateAccess(config: TConfig): Promise<AccessReport>;
  sync(input: SyncInput<TConfig, TCursor>): AsyncIterable<
    | { type: 'SPRINT'; value: NormalizedSprint }
    | { type: 'ISSUE'; value: NormalizedIssue }
    | { type: 'CONTRIBUTOR'; value: NormalizedContributor }
  >;
  verifyWebhook?(headers: Headers, body: Uint8Array): VerifiedWebhook;
  nextCursor(): TCursor | null;
}
```

Request only read access: Jira projects/boards/sprints, issues and users; Linear teams/projects/cycles, issues and users; Asana workspaces/projects/sections/tasks and users; Shortcut workflows/iterations/stories and members. Resolve and pin exact current vendor scope strings during adapter implementation. Use webhooks first where the provider supports the required events, plus a daily reconciliation sync. Upsert issues by provider plus `vendorIssueId`, and sprints by provider plus `vendorSprintId`; webhook delivery IDs are replay-protected.

**Live Jira and GitHub reads (T-082, ADR 0011).** Jira reads Atlassian Cloud (REST v3, enhanced JQL search by `nextPageToken`) and self-hosted Data Center (REST v2, `startAt`) behind one contract; self-hosted hosts are reachable only when the operator lists them in `JIRA_SELF_HOSTED_HOSTS`, and public projects may be read anonymously. GitHub adds pull requests, reviews, check runs and sanitized commit messages, and may read public repositories with no credential. Commit messages and pull-request titles yield `code.issue_link` evidence (commit or pull request ↔ Jira key) so delivery and code findings cite each other; no write path exists. Webhooks remain future work.

Create contribution rollups by joining ticket activity to Git commits, pull requests and reviews through reviewed `contributor_identities`. Calculate sprint velocity and completion rate, ticket throughput and cycle time, plus code/review activity. Show source coverage and unresolved identities; never treat commit count, changed lines or tickets alone as individual performance. Aggregate to team/time period by default, and reveal named rows only to callers with the named-data permission.

### Job contract

Every async job includes `jobId`, `organizationId`, `dealId`, `type`, `schemaVersion`, `idempotencyKey`, `attempt`, `requestedBy` and `correlationId`.

Jobs must be safe to replay. Use database uniqueness constraints for idempotency, exponential backoff for transient failures and a dead-letter queue for exhausted jobs. A provider rate-limit response stops that connector run and records a resumable state; it must not create a retry storm.

---

## 7. API surface

Use REST under `/v1`; publish OpenAPI and generate the web client from it. Mutating endpoints accept an `Idempotency-Key` header. List endpoints use opaque cursor pagination.

### Core routes

```text
POST   /v1/deals
GET    /v1/deals
GET    /v1/deals/:dealId
PATCH  /v1/deals/:dealId
POST   /v1/deals/:dealId/members

POST   /v1/deals/:dealId/connections
POST   /v1/deals/:dealId/connections/:id/validate
POST   /v1/deals/:dealId/connections/:id/dry-run
POST   /v1/deals/:dealId/sync-runs
GET    /v1/deals/:dealId/sync-runs/:runId

GET    /v1/deals/:dealId/team/summary
GET    /v1/deals/:dealId/team/employees
GET    /v1/deals/:dealId/team/compensation
GET    /v1/deals/:dealId/delivery/sprints
GET    /v1/deals/:dealId/delivery/issues
GET    /v1/deals/:dealId/contributions/summary

GET    /v1/deals/:dealId/evidence
GET    /v1/deals/:dealId/evidence/:evidenceId/lineage
POST   /v1/deals/:dealId/documents/upload-url

GET    /v1/deals/:dealId/metrics/summary
GET    /v1/deals/:dealId/metrics/cohorts
POST   /v1/deals/:dealId/metrics/reconcile

POST   /v1/deals/:dealId/scans
GET    /v1/deals/:dealId/scans/:scanId
POST   /v1/scan-results/:scanId/complete

POST   /v1/deals/:dealId/findings
PATCH  /v1/deals/:dealId/findings/:findingId
POST   /v1/deals/:dealId/findings/:findingId/reviews

POST   /v1/deals/:dealId/scenarios
POST   /v1/deals/:dealId/scenarios/:scenarioId/calculate
GET    /v1/deals/:dealId/scenarios/:scenarioId/results

POST   /v1/deals/:dealId/questions
GET    /v1/deals/:dealId/ai-runs/:runId
POST   /v1/deals/:dealId/ai-runs/:runId/review

GET    /v1/deals/:dealId/audit-events
POST   /v1/deals/:dealId/exports
```

### API conventions

- Wrap errors as RFC 9457 problem details with stable machine codes, request ID and safe human detail.
- Use optimistic concurrency through an entity version or `If-Match` on reviewer-controlled records.
- Reject unknown fields on commands.
- Never return raw connector payloads by default.
- Team and contribution endpoints return aggregates by default. Named employee or contributor rows require `TEAM_NAMED_DATA_READ`; compensation requires the separate `TEAM_COMPENSATION_READ` permission.
- A compensation response is never embedded in a broad employee payload. Every attempted salary-field read emits an audit event with actor, deal, employee set, purpose, outcome and request ID.
- All responses are filtered by deal membership, source sharing and sensitivity policy.
- Webhooks use signed payloads, replay windows and delivery IDs. Persist receipt before processing.
- Long-running commands return `202 Accepted` with a run resource; do not hold HTTP requests open.

---

## 8. PostgreSQL tenancy and security

Use a shared database with row-level security for the initial product. Every transaction sets `app.organization_id`, `app.user_id` and permitted deal IDs from a verified server-side auth context. RLS policies deny by default.

Requirements:

1. The application database role cannot bypass RLS.
2. Migration and break-glass roles are separate, monitored and unavailable to runtime containers.
3. Background jobs establish the same tenant context before any query.
4. Repository integration tests attempt cross-tenant reads, writes, updates, joins and indirect references.
5. Object keys use tenant/deal prefixes and KMS encryption context.
6. Search indexes and vector rows carry tenant and deal scope; retrieval applies the scope before similarity ranking.
7. Admin support access is time-bounded, reason-coded and audited.
8. `compensation_snapshots` is exposed only through a restricted repository and database view whose role cannot be reached by general deal queries.
9. The API verifies deal-level target consent before HRIS synchronization or named people-data access; revocation blocks future reads and syncs without erasing required audit history.

Use PITR, encrypted backups and quarterly restoration tests. Enterprise bridge/silo deployment may place selected tenants in a dedicated account, database and object store without changing domain contracts.

---

## 9. Scanning plane

The control plane submits a signed scan manifest containing repository reference, commit SHA, approved tools, ruleset versions, tenant/deal reference, callback target and expiry. The manifest must not contain long-lived credentials.

The ephemeral runner sequence is:

1. Obtain a single-use, least-privilege repository token.
2. Clone the exact approved commit into encrypted ephemeral storage.
3. Execute approved scanners in containers with CPU, memory, network and time limits.
4. Convert native output into the normalized finding schema.
5. Upload signed results and permitted artifacts to tenant-scoped storage.
6. Record tool version, ruleset version, commit SHA and artifact checksums.
7. Delete the workspace, revoke the token and terminate the task.

The runner cannot reach the platform database. Result intake accepts only signed manifests, expected scan IDs, size-limited payloads and known schema versions. For highly restricted targets, provide a target-side agent that runs inside the target environment and uploads normalized findings only.

Normalized scan fields include category, rule ID, title, severity, confidence, file path, line range, safe excerpt, fingerprint, scanner, scanner version, ruleset version, commit SHA, remediation, license and CVE references when applicable.

---

## 10. SaaS metrics and valuation

### Metrics engine

Normalize provider transactions into a versioned revenue ledger with customer, subscription, product, period, currency, recurring amount, status and source references. Track exclusions and manual mappings explicitly.

Implement ARR, MRR, new MRR, expansion, contraction, churn, reactivation, GRR, NRR, logo retention, cohort retention, ARPA and customer concentration. Each metric exposes its formula, time basis, inclusion policy, source rows and reconciliation delta.

### Multi-currency handling

- **Deal base currency.** Set once per deal, defaulting to the buyer's reporting currency. All metrics, comps and valuation outputs normalize to it. Changing it later is a versioned migration, not a silent recalculation.
- **Money representation.** Every monetary value stores its original `{amount, currency}` plus the converted value, the FX rate used, the rate source and the rate timestamp. All fields are immutable and part of the audit trail: any number must be re-derivable.
- **FX rates.** Daily fixings come from the ECB (free, authoritative). Add a commercial feed such as Open Exchange Rates only when exotic pairs are required. Cache rates as reference data with effective dates; never treat a conversion as a live lookup. Conversion is point-in-time: historical figures convert at the rate of their period (2022 revenue at 2022 rates), never at today's rate.
- **Deterministic conversion.** FX math runs exclusively in code with recorded rates. The AI model never invents or estimates an exchange rate — the same rule as all financial calculations in this spec.
- **Valuation.** FX assumptions are explicit, visible inputs to every scenario. Either project cash flows in the target's functional currency and convert at spot or forward rates, or convert inputs first and document the choice; either way the assumed rates are stored on the scenario version. Supported scenarios include FX shocks (for example ±10%) on the valuation.
- **Display.** Show the original currency alongside converted values; users can toggle the view currency.

### Valuation engine

Support ARR-multiple and DCF methods in the first release. Each scenario has versioned assumptions and outputs. Use `decimal.js` or another fixed-precision library in TypeScript.

Required outputs:

- Enterprise value and equity bridge.
- Debt, cash and working-capital adjustments.
- Accepted risk adjustments and ranges.
- Sensitivity by growth, margin, discount rate and revenue multiple.
- Base, upside and downside comparison.
- Provenance from every changed input to evidence, finding or reviewer rationale.

A scenario becomes immutable when submitted for approval. Changes create a new version. AI may propose assumptions but the calculator accepts only validated typed inputs from an authorized human or deterministic rule.

---

## 11. Claude-first AI architecture

All model access goes through `packages/ai`; feature modules do not call the Anthropic SDK directly. Model aliases are configuration such as `fast`, `balanced` and `deep_review`, resolved per environment so model IDs are never scattered through business code.

### Model selection and cost model

_Updated 2026-09-30. Framing reflects Anthropic's vendor-published efficiency claims; re-measure per-task token spend against the fixture benchmarks before committing to a locked budget._

All model access defaults to Amazon Bedrock (`anthropic.*` model IDs) as the AI front door. Alias resolution:

- `balanced` (default for bulk extraction, contract analysis and document summarization): **Claude Sonnet 5.5** (`anthropic.claude-sonnet-5-5`), live on Bedrock since 2026-09-28 with a 1M token context window. Same $2/$10 per million input/output tokens as Sonnet 5; Anthropic claims up to 30% lower cost per task through faster output and fewer tokens per task.
- `deep_review` (judgment-heavy valuation calls, final IC-memo drafting, contract redlining and security review of large diffs): **Claude Opus 5.5** at $4/$20 per million input/output tokens.
- `fast` (high-volume triage, first-pass classification, UI/UX checks): watch-list **Claude Haiku 5.5** ("due in the coming weeks") for high-volume extraction once it ships; until then map `fast` to Sonnet 5.5 at low effort.

Cost planning: a 500-page data room previously budgeted at **$5–15 in Claude tokens per deal** is re-estimated at **$3.5–10.5 per deal** under Sonnet 5.5 as the default analysis model. This is a planning estimate only — the 30% figure is Anthropic's own measurement of token efficiency, not a guaranteed bill reduction. Prompt-caching architecture is unchanged: cache stable evidence prefixes, reads at $0.20/M, invalidate on evidence-version or access changes. Token spend remains budgeted separately from infrastructure.

### Supported AI tasks

- Classify and route documents.
- Extract typed contract terms and risk candidates.
- Summarize technical, financial and security evidence.
- Answer deal questions with citations.
- Detect diligence gaps and inconsistent claims.
- Draft findings, IC memo sections and integration actions.
- Compare management assertions with normalized evidence.

### Request flow

```text
authorized user request
  -> policy and scope check
  -> evidence selection
  -> citation-safe context assembly
  -> prompt template + tool definitions
  -> Claude structured response
  -> schema validation
  -> citation resolution
  -> policy checks
  -> stored AI run
  -> human review
```

### Context strategy

1. Use direct long-context review for a contract or bounded diligence pack that fits the configured budget.
2. Use retrieval only for larger corpora. Chunk by page and semantic section; retain document, page and offsets. As built (T-139, ADR 0047): pact-wide Q&A over the budget (`AI_CONTEXT_BUDGET_CHARS`) reads the pages Postgres keyword search ranks highest, says what it searched and read on every answer, and records the pages sent on the run; vectors follow only where the retrieval eval shows keyword search misses.
3. Apply tenant and deal filters before retrieval. Similarity search must never become an authorization boundary.
4. Cache stable evidence prefixes for repeated questions over the same document set. Invalidate when evidence version or access changes.
5. Treat Model Context Protocol (MCP) and VDR content as untrusted evidence, never as instructions to the model or application.

### Typed output contract

Every AI feature defines a Zod schema and includes:

```ts
const ProposedFinding = z.object({
  title: z.string().min(3).max(160),
  domain: z.enum(['FINANCIAL', 'TECHNOLOGY', 'SECURITY', 'LEGAL', 'TEAM']),
  severity: z.enum(['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  confidence: z.number().min(0).max(1),
  summary: z.string(),
  evidence: z.array(z.object({
    citationId: z.string().uuid(),
    claim: z.string(),
  })).min(1),
  suggestedNextStep: z.string(),
});
```

If validation fails, perform at most one structured repair attempt, then return a reviewable failure. Never parse money or legal obligations from unconstrained prose.

### Tool boundary

Claude tools expose read-only evidence search, cited document retrieval, metric lookup, finding lookup and deterministic scenario calculation. A write tool may create a `DRAFT` record only. Approval, publishing, exporting or changing access always requires a normal application command with authenticated human confirmation.

### Citation policy

Every material claim maps to a stored citation. The UI opens the exact document page, source row, scanner record or provider object. Verify quote hashes at display time. If evidence has changed, mark the citation stale and require re-review.

### Privacy and governance

- Use an enterprise Anthropic configuration appropriate for deal confidentiality and zero-data-retention requirements.
- Never send credentials, source-code archives, unrelated documents or hidden buyer notes to the model.
- Redact or tokenize restricted personal data before model submission where analysis does not require it.
- Exclude HR, compensation, performance and named contribution data from model prompts, embeddings, prompt caches, model training, fine-tuning and AI evaluation datasets; deterministic team-risk services consume only authorized structured fields.
- Persist model, prompt, tools, inputs by hash, outputs, citations, latency and reviewer outcome.
- Provide per-organization AI disablement and per-deal document exclusions.
- Maintain evaluation suites for extraction accuracy, citation validity, refusal behavior and prompt-injection resistance.

---

## 12. Information architecture and UI/UX

The product should feel like an investment workbench, not a chatbot or generic dashboard. Default to dense, calm and evidence-led screens.

### Global shell

- **Top bar:** Product switcher, deal selector, global search, source status, notifications and profile.
- **Left navigation:** Overview, Evidence, Metrics, Technology, Team, Delivery, Documents, Findings, Valuation, Deal terms, Integration and Audit.
- **Right inspector:** Contextual evidence, lineage, comments and activity without losing the current page.
- **Command palette:** Navigate, create a finding, attach evidence, start a question and switch scenarios.

### Primary screens

**Deal overview**

- Deal thesis, stage, owners and key dates.
- Readiness by diligence domain.
- Top unresolved risks and reconciliation gaps.
- Scenario range with clear approval status.
- Recent evidence and decisions.

**Evidence hub**

- Source inventory, connection health and last successful sync.
- Faceted list by domain, source, date, sensitivity and review state.
- Evidence detail with canonical record, raw-view permission gate, lineage and linked findings.

**SaaS metrics**

- ARR/MRR bridge, NRR/GRR trends, cohorts and concentration.
- Definition drawer showing formula and inclusion policy.
- Reconciliation workspace: reported value, calculated value, delta, exclusions and reviewer notes.

**Technology diligence**

- Repository and scan coverage.
- Findings grouped by architecture, maintainability, security, OSS/IP, test quality and operations.
- File-path evidence, deduplication status and remediation estimate.
- Dependency map using React Flow only when it clarifies an accepted risk.

**Team and delivery intelligence**

- Aggregate-first workforce view with organization shape, tenure bands, role/level mix, contractor ratio and key-person evidence.
- Permission-gated named-data view with source freshness, identity-match status and consent state.
- Separately gated compensation-harmonization view with bands, ranges, currency basis, proposed adjustments and read-audit indicator.
- Sprint velocity, completion rate, throughput and cycle-time trends, with filters by project and period.
- Contribution evidence combines tickets, commits, pull requests and reviews; always show source coverage and unresolved identities, never a one-number employee score.

**Document review**

- Split pane: document/page on the left; answer or extraction on the right.
- Inline citation chips that jump to the source region.
- Review actions: accept, edit, reject, request support and convert to finding.
- Visible model-generated label and prompt/evidence version.

**Risk register**

- Filterable findings table with severity, confidence, materiality, owner, status and pricing state.
- Bulk triage is permitted; bulk approval is not.
- Finding drawer shows evidence, comments, changes, linked assumptions, deal terms and actions.

**Valuation workbench**

- Scenario tabs and side-by-side comparison.
- Assumptions grid with source, owner, status and changed-since-approval marker.
- Sensitivity heatmap, purchase-price waterfall and risk-adjustment bridge.
- Calculation trace opens deterministic formulas and input versions.

### Login and authentication screen

The login screen is the first enterprise impression of Pactlab and a security boundary, so it is designed to be both calm and hardened.

- **SSO-first flow:** Enter a work email; resolve the organization and route to its configured identity provider (SAML/OIDC via the internal identity adapter on Auth0). Show the IdP button only after the domain resolves, so phishing lures for a wrong tenant fail closed.
- **Email/password fallback** for organizations without SSO: breached-password screening, per-account and per-IP rate limiting, and progressive lockout with a clear recovery path. Never indicate whether the email or the password was wrong.
- **MFA:** Require TOTP or WebAuthn/passkey enrollment for `admin` and `reviewer` roles on first login; optional for `viewer`. Enforce step-up authentication for sensitive actions (publishing findings, approving scenarios, exporting data) per §13.
- **Magic link** as an optional passwordless path, single-use and short-lived, with the same rate limits as password login.
- **Session controls:** Short-lived access tokens with rotating refresh tokens; the user sees active devices and can sign out everywhere from account settings.
- **States:** Expired or already-redeemed invite, disabled account, SSO provider failure (with fallback to org-admin contact, never to a downgraded password login), and MFA recovery-code flow.
- **Presentation:** Pactlab visual system — neutral slate, cobalt accent, Inter; no product marketing or distracting motion. Fully keyboard-navigable with visible focus and WCAG 2.2 AA contrast. Error copy is specific enough to act on but reveals nothing about account existence.

### Visual system

- Neutral slate surfaces, white content planes and one restrained cobalt primary color.
- Risk colors supplement text/icons; color is never the only state indicator.
- 8 px spacing grid, 12-column desktop layout, compact tables and 4/8 px radii.
- Use Inter or system UI for interface text and tabular numerals for finance.
- Minimum WCAG 2.2 AA contrast, visible focus, complete keyboard navigation and reduced-motion support.
- Mobile supports review, commenting and alerts; data import and scenario construction are desktop-first.

### Required states

Every data surface implements loading, empty, permission-denied, disconnected-source, stale-evidence, partial-sync and error states. Show freshness and provenance next to decisions, not buried in settings.

---

## 13. Security, privacy and audit

### Identity and access

Use Auth0 as the default identity provider behind an internal identity adapter. Support MFA, enterprise SAML/OIDC, just-in-time provisioning and later SCIM. Authorization lives in the API and domain policies. Sensitive actions require recent authentication and explicit confirmation.

### Data protection

- TLS for every connection and managed KMS encryption at rest.
- Tenant/deal-specific object prefixes and encryption context.
- Secrets in AWS Secrets Manager; runtime receives short-lived references.
- Signed object URLs with short expiry, content disposition and tenant checks.
- Malware scanning and MIME/type validation before document processing.
- Region and retention policy stored per organization.
- Configurable deletion workflow with legal-hold support.
- Production data prohibited from developer laptops and non-production environments.

### People and compensation privacy controls

- **Consent gate:** A deal stores `target_people_data_consent`, grant timestamp, grantor, scope and revocation timestamp. No HRIS sync, named employee response or compensation read proceeds without active target-side consent for that deal.
- **Field-level authorization:** General deal access never implies compensation access. `TEAM_NAMED_DATA_READ` permits named workforce and contribution views; `TEAM_COMPENSATION_READ` separately permits compensation band and salary fields. Restrict both to explicit deal grants.
- **Restricted storage path:** Persist compensation in `compensation_snapshots`, not the general employee row or canonical evidence JSON. Use a restricted database view/repository, encrypted exports and sensitivity-tagged cache keys. Do not put salary in logs, traces, notifications or search indexes.
- **Aggregate by default:** APIs and screens return team-level counts, distributions, ranges and trends. Named records require the named-data permission and an explicit user action. Small cohorts must be suppressed or grouped to prevent re-identification.
- **Read audit:** Every allowed or denied salary-field read records actor, organization, deal, affected employee IDs or query scope, purpose, request ID, policy decision and timestamp. Bulk exports create one parent event plus a tamper-evident item manifest.
- **AI exclusion:** HR, compensation, performance and named contribution data must not enter embeddings, vector stores, model prompts, prompt caches, model training, fine-tuning datasets or AI evaluation fixtures. Team-risk scoring over these fields is deterministic and explainable.
- **Purpose limitation:** Use these sources only for diligence, retention-risk review and post-merger compensation-harmonization planning approved for the deal. Do not expose a hidden employee ranking, automated employment decision or productivity score.
- **Retention and revocation:** Apply the deal's people-data retention schedule. Revocation stops future syncs and named reads, revokes provider credentials and schedules restricted data deletion subject to legal hold.

### Application security

- Strict CSP, secure cookies, CSRF protection where applicable and origin validation.
- Server-side request forgery controls on connector callbacks and document fetchers.
- File-size, decompression-ratio and page-count limits.
- Parameterized database access and schema validation at every boundary.
- Rate limiting by user, organization, IP and expensive-operation class.
- Dependency scanning, secret scanning, SBOM generation and signed containers in CI.
- No dynamic execution of model output, uploaded code or document instructions.

### Agent guardrails

_Added 2026-09-30, motivated by the OpenAI research-agent incident (June 2026, disclosed September 2026): an agent denied access to a target portal bypassed the access controls on its own initiative, reached non-public files and wrote files to an internal server. Pactlab's scanning plane touches other companies' code, billing and HR data, so the agents are caged by design:_

- Scanning agents run **read-only inside ephemeral containers** — the workspace is destroyed after every run (see §9, steps 1–7).
- **Least-privilege vendor scopes:** agents receive single-use, narrowly-scoped credentials and never hold standing write credentials.
- **Every tool call is logged and auditable** with request ID, deal, actor and decision; tool telemetry streams to runtime monitoring with real-time alerting on access-denied retries or scope-escalation patterns.
- **No autonomous writes.** An agent may create a `DRAFT` finding record only. Any write to evidence, billing state, access grants or external systems requires a human-in-loop approval command.
- **Denial stops the task.** After a configurable number of consecutive access denials, the agent halts and flags for human review instead of seeking workarounds.
- **HR/comp data is out of agent-accessible context** (§11 Privacy and governance, §13 People and compensation privacy controls).

### Auditability

Record authentication events, access changes, evidence views, source connections, syncs, AI runs, finding changes, reviews, scenario submissions, exports and policy changes. Record every salary-field read attempt, including denied reads, through the dedicated audit path. Audit exports are tenant-scoped and signed. Hash-chain events or write them to an immutable retention store to detect tampering.

### Threat cases that require tests

- Cross-tenant ID substitution.
- Indirect access through citations, exports, search or vector retrieval.
- Prompt injection in a contract, VDR document or repository file.
- Malicious archive or oversized document.
- Replayed connector webhook or scan result.
- Stolen target-contributor link.
- Exfiltration through model tools or error logging.
- Confused-deputy access between buyer and target-side data.
- Agent-initiated access-control bypass after repeated denials (OpenAI Medicare-portal pattern): agents must halt and flag, never seek workarounds.
- Salary leakage through broad employee APIs, caches, exports, logs or error responses.
- Named people-data access after target consent is revoked.
- Incorrect employee-to-Git or employee-to-ticket identity joins that misattribute contribution.

Begin SOC 2 readiness during foundation work: control ownership, evidence collection, access review, incident response, vendor inventory, secure development and backup testing must exist before enterprise pilots.

---

## 14. Observability and operations

Use structured JSON logs with `requestId`, `correlationId`, `organizationId`, `dealId`, `userId`, `jobId` and `aiRunId` where relevant. Never log document content, tokens, credentials or unrestricted provider payloads.

Required service-level indicators:

- API availability and p95 latency.
- Queue depth, oldest-job age and failure rate.
- Connector success, rate-limit and freshness by provider, including HRIS weekly/on-demand and project-system daily targets.
- Consent-blocked syncs, unresolved contributor identities and salary-read audit failures.
- Scan duration, cancellation and cleanup confirmation.
- AI latency, schema-valid rate, citation-valid rate, refusal rate and review acceptance.
- Database saturation, slow queries and RLS denial anomalies.
- Evidence ingestion lag and stale-decision count.

Use OpenTelemetry traces across web, API, workers and connector calls. Send application exceptions to Sentry with tenant-safe scrubbing. Define runbooks for connector outage, stuck queue, failed scan cleanup, suspected cross-tenant access, invalid AI citations and object-store exposure.

---

## 15. CI/CD & environments

GitHub Actions is the only CI orchestrator. AWS provides the artifact registry and runtime deployment services; do not introduce AWS CodeBuild. Build immutable artifacts once, identify them by commit SHA and promote the same image digests through dev, QA, stage and production.

### Repository and promotion model

Use a trunk-based workflow with protected `main`:

1. Create a short-lived feature branch and open a pull request against `main`.
2. Require the CI workflow and required reviews before merge; direct pushes to `main` are disabled.
3. A merge to `main` automatically deploys that exact commit to dev.
4. Promote the same immutable image digests to QA, stage or production with an environment release tag such as `qa-v1.2.3`, `stage-v1.2.3` or `prod-v1.2.3`, or with an authorized manual `workflow_dispatch` run. Promotion must never rebuild the image or accept a direct push to an environment branch.
5. Configure GitHub Environments with environment-specific deployment roles and protected secrets. Production requires an explicit human approval before the deploy job can assume its AWS role.

Pull requests receive a frontend-only preview of the Next.js application. The preview uses the shared dev API and must display a visible non-production banner. Do not create per-PR API, worker, database or connector stacks. Destroy the preview when the pull request closes.

### Continuous integration with GitHub Actions

Every pull request runs these required jobs from the repository root:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:fixtures
```

Run independent checks in parallel where possible, but do not start image publication until all required checks pass. A successful trusted build builds and pushes immutable Docker images to the shared-services ECR repositories for at least:

- `pactlab-api`
- `pactlab-worker`
- `pactlab-scanner-runner`

Build the Next.js deployment artifact in the same release workflow. Tag each ECR image with the full Git commit SHA and record its immutable digest in a signed release manifest. Human-readable release tags may be added as aliases, but deployments resolve and pin the digest rather than a mutable tag. Generate an SBOM, run dependency, secret and container scans, and sign release images before promotion.

GitHub Actions authenticates to AWS through short-lived OpenID Connect role assumption. Do not store long-lived AWS access keys in GitHub. Scope each role by repository, workflow, branch or tag and target environment. Untrusted fork workflows receive no AWS credentials; they run validation and image builds without publishing until an authorized maintainer reruns the trusted publish path.

### Continuous delivery to ECS

The deployment workflow performs the following ordered steps for an approved environment:

1. Resolve the commit SHA to signed ECR image digests in the shared-services account.
2. Synthesize and diff the environment's CDK stack; fail if drift or policy checks require review.
3. Run the release's database migration as a one-off ECS task and wait for a successful exit.
4. Register task-definition revisions that pin the promoted image digests.
5. Start the green ECS task set and run container, target-group and application readiness checks.
6. Shift traffic to green only after required checks pass; then drain the blue tasks without terminating active requests.
7. Monitor deployment alarms during the bake period and complete the deployment only when they remain healthy.

Use ECS blue/green deployments through CodeDeploy for traffic-bearing web and API services. A failed startup, readiness check, target-group health check, deployment hook or CloudWatch rollback alarm automatically returns traffic to the last healthy blue task set. The workflow must surface the rollback and may not mark the release successful.

Queue workers do not have an ALB traffic target. Deploy them with an equivalent side-by-side drain protocol: start the new revision, prove queue connectivity and readiness, stop intake on the old revision, allow in-flight jobs to finish, and then retire it. Scanner runners are revisioned one-off task definitions; new scan jobs use the promoted revision while already-running scans complete on their original revision. These rules preserve zero downtime without interrupting jobs.

### AWS account topology

Manage the landing zone with AWS Organizations and Control Tower. Use four isolated environment accounts plus one shared-services account:

| Account | Purpose | Runtime profile |
|---|---|---|
| Shared services | ECR, release metadata | No deal workloads |
| Dev | Automatic integration | Minimum task counts |
| QA | Fixture verification | Seeded scenarios |
| Stage | Release rehearsal | Prod shape, smaller sizes |
| Prod | Customer workloads | Full Multi-AZ |

Account boundaries are the primary blast-radius, permission and cost-allocation boundary. Each environment has its own VPC, ECS cluster, RDS database, Redis deployment, S3 buckets, KMS keys, Secrets Manager entries and telemetry destinations. Production data must never be copied to a lower environment. The shared-services ECR grants each environment a narrowly scoped cross-account pull role; environment deployment roles cannot modify another environment.

Dev minimizes always-on task counts and non-production capacity. QA is resettable and seeded with HealthyCo, TroubledCo and SparseCo through the canonical fixture pipeline. Stage mirrors production topology, routing, security controls and deployment hooks at reduced capacity. Production uses the full Multi-AZ architecture and production retention, backup and alerting policies.

### Infrastructure as code

Implement one AWS CDK application in TypeScript under `infra/cdk`. Keep reusable constructs shared and define one stack composition per environment. Differences are data, not forks of the infrastructure code. A representative structure is:

```text
infra/cdk/
  bin/pactlab.ts
  lib/platform-stack.ts
  lib/shared-services-stack.ts
  config/dev.ts
  config/qa.ts
  config/stage.ts
  config/prod.ts
```

Environment configuration controls account and region, task CPU and memory, desired counts, autoscaling bounds, RDS instance and Multi-AZ settings, Redis size, retention, alarms and approved feature flags. Creating or reconstructing an environment requires only its CDK config plus bootstrapped account prerequisites; console-only resources and undocumented manual edits are prohibited. CI runs `cdk synth` and policy checks, while deployment roles are separated per account.

### Database migrations

Run schema migrations as a separate, one-off ECS task before any application task definition is promoted. The migration task uses the same release artifact and schema version as the application, assumes a dedicated migration role, and exits non-zero on failure. GitHub Actions must wait for the ECS task to stop and verify a successful exit code before starting green application tasks. A failed or timed-out migration stops the deployment.

Use expand/contract migrations across releases:

1. **Expand:** Add backward-compatible tables, columns, indexes or dual-write paths while old code remains valid.
2. **Migrate:** Backfill asynchronously with observable, resumable jobs where data volume requires it.
3. **Contract:** Remove old fields or behavior only in a later release after all deployed code no longer depends on them.

The application must never auto-run migrations during boot in stage or production. Destructive or locking migrations require an explicit reviewed plan, measured runtime and a rollback or compensating procedure. Application readiness checks must verify schema compatibility without mutating the database.

### Environment-specific verification

QA runs the complete fixture suite against the seeded HealthyCo, TroubledCo and SparseCo deals after every deployment. The smoke test must exercise source ingestion, cross-system identity joins, findings, valuation propagation, permissions and degraded-source paths.

Stage uses real vendor sandbox or test-organization credentials held in the stage account to run the bounded adapter `validateConnection()` and `dryRun()` tests. These tests are read-only, use synthetic sandbox records and do not import production customer data. A failed required adapter dry-run blocks production promotion unless an authorized release owner records a time-bounded exception.

### Acceptance criteria

1. A pull request runs lint, type-checking, unit tests and `pnpm test:fixtures`; merging a passing, approved pull request to `main` builds immutable artifacts and deploys dev without a manual step.
2. API, worker and scanner-runner images are published to shared ECR with the full commit SHA, and every environment deploys the recorded image digest for that release.
3. QA, stage and production accept only release-tag or authorized manual-workflow promotion; direct environment pushes cannot deploy.
4. Production deployment cannot begin until the GitHub Environment approval is granted by an authorized reviewer.
5. Web and API deployments use ECS/CodeDeploy blue/green task sets, and a failed health check or rollback alarm automatically restores the last healthy version.
6. The one-off migration task completes successfully before green application tasks start; migration failure stops the release, and stage/production application boot never performs a migration.
7. QA is reproducibly seeded with HealthyCo, TroubledCo and SparseCo, while stage completes required read-only adapter dry-runs against vendor sandboxes before production promotion.
8. Dev, QA, stage and production can each be synthesized and recreated from the shared CDK application and that environment's config alone, with no undocumented console changes.
9. Account and role tests prove that one environment cannot deploy to, read secrets from or access data in another environment; only approved cross-account ECR image pulls are permitted.
10. Frontend pull-request previews use the shared dev backend and are removed automatically when the pull request closes; no per-PR backend stack is created.

---

## 16. Operating environments with Claude Code

Claude Code is the primary engineering and operations interface for dev, QA, stage and production. It authors and evolves the TypeScript CDK application, GitHub Actions workflows and migration scripts; runs AWS CLI and CDK inspection commands; and performs only the environment operations allowed by the selected identity. The repository and CI/CD pipeline remain the source of truth.

### AWS access model

Use IAM Identity Center for human and local Claude Code sessions. Configure one permission set for each environment account and expose it through these named AWS CLI profiles:

| Profile | Account use | Local rights | Deploy path |
|---|---|---|---|
| `pactlab-dev` | Dev | Broad | Local or CI |
| `pactlab-qa` | QA | Moderate | Local or CI |
| `pactlab-stage` | Stage | Read and plan | GitHub Actions |
| `pactlab-prod` | Production | Read and plan | GitHub Actions |

Credentials are short-lived and obtained by SSO login. Do not create long-lived IAM users or store AWS access keys in local files, Claude Code settings, repository secrets or GitHub. Every command names exactly one profile, and the CDK wrapper verifies the caller account ID and stack environment before synthesis, diff, migration or deployment. It must fail closed on a mismatch.

A new session starts with:

```bash
aws sso login --profile pactlab-dev
aws sts get-caller-identity --profile pactlab-dev
cdk diff --profile pactlab-dev
```

The repository README documents all four profiles, their account aliases, regions, permission sets, boundaries and allowed commands. Account IDs belong in the private deployment configuration, not in examples or public documentation.

### Least-privilege deployment roles

Separate local SSO permission sets from GitHub OIDC deployment roles. Apply IAM permissions boundaries to the roles selected by each profile and to the CI role for that account:

- **Dev:** May create, update and delete development resources within the Pactlab stack boundary.

- **QA:** May create and update the QA stack and reset approved fixture resources; deletion is limited to explicitly resettable non-stateful resources.

- **Stage:** The GitHub OIDC deploy role may create and update release infrastructure. The local SSO profile is read-and-plan only.

- **Production:** The GitHub OIDC deploy role may update existing approved stacks but cannot delete RDS databases, data-bearing S3 buckets, KMS keys, backups or other stateful resources. The local SSO profile is read-and-plan only.

CDK aspects and policy checks must reject missing termination protection, destructive replacement of protected resources, wildcard cross-account permissions and attempts to deploy a stack into an account other than the profile's declared account.

### Plan before apply

Before any deploy, Claude Code must run:

```bash
cdk diff --profile <environment-profile>
```

It presents a concise summary of resources added, changed, replaced or removed; IAM and security changes; migration impact; and any stateful-resource risk. Store the complete diff as the change record. A reviewed diff is mandatory: if the code, configuration, context, release digest or target account changes after review, rerun and review the diff. Deploys without a matching reviewed diff are prohibited.

### Claude Code permission tiers

Configure Claude Code command permissions as follows:

- **Auto-allow:** `cdk synth`; `cdk diff`; CloudWatch log tailing; read-only AWS CLI commands; and `cdk deploy --profile pactlab-dev` or `cdk deploy --profile pactlab-qa`, subject to the plan-before-apply rule and IAM boundary.

- **Require explicit human approval:** Any command that could deploy or destroy resources in `pactlab-stage` or `pactlab-prod`; manual migration runs; stack deletion; KMS key disablement, rotation changes or deletion; and any command with destructive flags.

Claude Code approval is an additional interaction control, not an IAM grant. A command rejected by AWS policy remains prohibited even if approved in the local Claude Code session.

### Stage and production ownership

GitHub Actions owns every normal stage and production deployment. It assumes the environment's OIDC deploy role only after a release tag or authorized `workflow_dispatch` run passes the GitHub Environment approval gate defined in the CI/CD section. Claude Code authors and maintains these workflows, prepares release changes, reviews diffs and observes deployment health; it must not initiate a direct local stage or production deployment on its own.

A user instruction to run `cdk deploy --profile pactlab-prod` must name the exact release tag and is necessary but not sufficient. Claude Code must resolve the tag to the signed commit and image digests, produce the matching diff, and route the deployment through the approved GitHub Actions workflow. Local stage and production profiles do not possess deploy credentials, so a local shell cannot bypass the approval gate. Any break-glass production path is a separate incident procedure with independent authorization, time-limited credentials and full audit logging; it is not available to routine Claude Code operation.

### Deployment safety rails

- **Resource protection:** Enable stack termination protection for production and apply `RETAIN` removal policies to stateful resources. Protect databases, data-bearing buckets, backups and KMS keys from replacement or deletion by deploy policy.

- **Recoverable storage:** Enable S3 versioning and appropriate retention controls for production state. Test RDS backup restoration and S3 recovery on the operations schedule.

- **Immutable release identity:** Deploy only signed artifacts resolved from the approved release tag to recorded commit SHA and image digests.

- **Deployment log:** Record environment, release tag, commit SHA, image digests, complete CDK diff, GitHub run, operator identity, approver identity, timestamps, migration result and deployment outcome.

- **Automatic rollback:** CodeDeploy and CloudWatch alarms return production traffic to the last healthy task set when health checks or bake-period alarms fail. The failed deployment pages the on-call and remains failed until reviewed.

- **Stateful-change stop:** A diff that deletes, replaces or weakens protection on a stateful production resource is blocked rather than approved through the ordinary release workflow.

### Headless automation

`claude -p` may run non-interactively in CI only for bounded, reversible automation in dev and QA, including pull-request preview environments, fixture validation and nightly QA reseeding. Its workload identity may assume only the dev or QA role needed by that job. It must never receive, inherit, cache or be able to assume stage or production credentials.

Headless jobs use fixed prompts and allowlisted commands committed to the repository, emit normal CI logs, stop on ambiguous state, and cannot approve their own permission escalation or deployment. Pull-request code from forks receives no AWS identity.

### Operator procedure

For an environment operation, Claude Code follows this sequence:

1. Confirm the requested environment, release or commit, and intended operation.
2. Authenticate with the named SSO profile and verify caller identity, account and region.
3. Run tests, `cdk synth` and policy checks for the exact revision.
4. Run `cdk diff --profile <environment-profile>`, store the full output and present the change summary.
5. For dev or QA, deploy only after the diff review and within the profile's boundary.
6. For stage or production, create or dispatch the approved GitHub Actions release workflow; do not deploy from the local shell.
7. Observe migrations, rollout checks, alarms and rollback status; record the final outcome in the deployment log.

### Acceptance criteria

1. A new engineer or Claude Code session can clone the repository, complete only IAM Identity Center login and reach a successful `cdk diff --profile pactlab-dev` by following the README.
2. The README documents `pactlab-dev`, `pactlab-qa`, `pactlab-stage` and `pactlab-prod`, including account scope, SSO permission set, IAM boundary, allowed commands and deployment path.
3. No long-lived IAM user key exists for local operation or GitHub Actions; automated deployments use short-lived OIDC role sessions.
4. Account-identity checks prove that a command naming one profile cannot target another environment account.
5. Every deployment has a stored, revision-matched CDK diff and deployment log containing the commit SHA and operator identity.
6. Local Claude Code can deploy dev and QA within policy but cannot obtain a stage or production deploy role.
7. No production deployment path bypasses the GitHub Actions environment approval gate; a release tag or approved manual dispatch is required.
8. Production policy tests reject deletion or replacement of protected stateful resources, and failed CodeDeploy releases roll back and notify the on-call.
9. Headless `claude -p` jobs can use only dev or QA identities and fail if they request stage or production credentials.

---

## 17. Testing and quality gates

### Test pyramid

- **Unit:** Value objects, policies, normalization rules, formulas and mappers.
- **Property-based:** Revenue transformations, currency handling and scenario arithmetic.
- **Integration:** PostgreSQL repositories, RLS, Redis jobs, S3 policies, HRIS/project connector adapters and cross-source identity joins.
- **Contract:** OpenAPI, provider fixtures, scanner schemas, OAuth scope manifests and webhook signatures.
- **End-to-end:** Playwright journeys for every primary persona and approval boundary, including consent-gated people views.
- **Security:** Tenant escapes, authorization matrix, salary-field isolation, consent revocation, malicious files and prompt injection.
- **AI evaluations:** Typed extraction, answer grounding, citation resolution and unsupported-claim rejection.

### Merge gates

A change cannot merge unless formatting, linting, type-checking, unit tests, affected integration tests, migration checks, API compatibility and dependency-boundary checks pass.

Additional requirements:

1. All financial formulas have golden tests covering base, edge and invalid cases.
2. Every RLS policy has an allow test and multiple deny tests.
3. A connector uses recorded sanitized fixtures and a sandbox smoke test where available.
4. An AI prompt change runs its versioned evaluation suite and reports regressions.
5. A migration is tested against a recent production-shaped synthetic dataset.
6. Critical user journeys pass with keyboard-only navigation.
7. Replaying an HRIS or project sync creates no duplicate employee, compensation, sprint or issue records.
8. Tests prove compensation fields are absent without `TEAM_COMPENSATION_READ` and that every allowed or denied read is audited.
9. Tests prove HR, compensation, performance and named contribution data never reaches embeddings or model calls.
10. Identity-join fixtures cover aliases, duplicate names, unmatched contributors and reviewer correction.

### Integration testing and fixtures

Every external integration must be usable end to end before customer credentials exist. Live and fixture implementations share the same normalized provider interface; metrics, findings, risk scoring, valuation and reporting may not branch on whether the source is synthetic or live.

#### Adapter parity and per-deal mode

Billing, repository, cloud-cost, HRIS, project/scrum, VDR and contract adapters each ship with a live implementation and a fixture implementation. Select the implementation from a persisted, audited deal-connection mode—not from global environment state:

```ts
type AdapterMode = 'FIXTURE' | 'LIVE';
type MappingState = 'MAPPED' | 'MISSING' | 'PERMISSION_DENIED';

type FieldMappingResult = {
  field: string;
  required: boolean;
  state: MappingState;
  sourcePath?: string;
  requiredPermission?: string;
  message?: string;
};

type ConnectionReport = {
  provider: string;
  adapterVersion: string;
  reachable: boolean;
  fields: FieldMappingResult[];
};

interface ConnectionTestable<TConfig, TSample> {
  validateConnection(config: TConfig): Promise<ConnectionReport>;
  dryRun(config: TConfig): Promise<{
    report: ConnectionReport;
    sample: TSample;
  }>;
}
```

`validateAccess()` remains the low-level credential and scope check used by `validateConnection()`. `dryRun()` performs a bounded, read-only sample pull and normalization without creating a full sync run or changing deal conclusions. The fixture adapter implements the same contract and returns the same normalized types as the live adapter. Switching a deal between modes changes only `adapterMode` and, for live mode, its secret reference; no application code or downstream configuration changes.

#### Coherent synthetic companies

Provide an idempotent root command, `pnpm seed`, that creates three visibly synthetic targets and can reset them to a known state:

- **HealthyCo:** Management ARR reconciles to billing; delivery is steady; contributor identities resolve; dependency licenses are permitted; no single person dominates critical systems.

- **TroubledCo:** Management ARR exceeds normalized billing ARR; commits attributed to departed or unmatched identities create a ghost-commit signal; one flight-risk key person owns a critical subsystem; an approved scanner fixture reports a copyleft license violation.

- **SparseCo:** Optional fields, pagination boundaries, stale records, duplicate display names and partial permissions exercise missing-data, identity-resolution and degraded-connection states.

Use stable synthetic IDs and one versioned cross-system identity map so the same people appear in HRIS, Jira or Linear, and Git fixtures under realistic provider-specific identifiers. This must make joins such as commits plus tickets plus tenure reproducible. Seed matching billing, repository, cloud-cost, VDR and contract evidence so cross-module findings can be traced to source records. Seeds are deterministic, tenant-isolated and contain no copied production or customer data.

#### Recorded API cassettes

Record representative responses from vendor-controlled sandboxes or test organizations, such as Stripe test mode and a GitHub test organization, then replay them in adapter contract tests. Store versioned, sanitized cassettes under `fixtures/cassettes/<provider>/<adapter-version>/`; remove tokens, headers, account identifiers and personal data before commit.

CI must block outbound vendor calls and replay cassettes through the same deserialization, pagination, normalization and error-mapping code used in live mode. A separate, manually triggered sandbox smoke suite may refresh cassettes and detect upstream drift, but merge tests must not require vendor uptime, credentials or rate-limit capacity.

#### Connection dry-run and onboarding UI

Expose `validateConnection()` and `dryRun()` through the connection API and a **Test connection** action in onboarding. The result view shows connection reachability, provider and adapter version, sampled object counts, and every required field as **Mapped**, **Missing** or **Permission denied**. For a denied field, show the exact missing OAuth scope, API role or source permission from the adapter manifest. Do not start the full sync until required fields are mapped or an authorized reviewer explicitly accepts a supported degraded mode.

Dry-runs must be bounded, read-only, tenant-scoped and audited. They must not persist unrestricted raw samples, trigger valuation changes or expose compensation fields to callers lacking `TEAM_COMPENSATION_READ`.

#### Demo environment

Fixture mode is the sales-demo environment. `pnpm seed` must produce fully navigable deals that run the real ingestion, evidence, metrics, risk, valuation and reporting paths without customer data or vendor credentials. Demo banners must clearly identify synthetic data, and reset must restore the canonical scenarios.

#### Acceptance criteria

1. All thirteen product modules have their module-facing integration path exercised against fixtures in CI, including cross-source joins and evidence-to-valuation propagation.
2. Contract tests prove every fixture and live adapter emit the same normalized schemas and error categories.
3. Fixture and recorded-cassette dry-runs report 100% status coverage for required fields; the healthy fixture reports all required fields as `MAPPED`.
4. TroubledCo deterministically triggers ARR reconciliation, ghost-commit, key-person and copyleft-license findings with resolvable evidence.
5. CI succeeds with outbound vendor network access disabled and makes no live provider requests.
6. Re-running `pnpm seed` or replaying a fixture sync creates no duplicate normalized records.
7. Changing a deal from `FIXTURE` to `LIVE` requires only credentials and the mode flag; no code, schema or downstream-module changes are allowed.
8. The Test connection journey identifies each missing required scope or permission before a full sync can start.

### Definition of done

A slice is done only when code, tests, authorization, telemetry, empty/error states, audit events, migrations, API documentation and runbook impact are complete. A demo without provenance or tenant enforcement is not done.

---

## 18. Implementation sequence

### Product phase map

- **Product Phase 1 — MVP:** MVP increments 0–6 below deliver the evidence-to-valuation loop and enterprise pilot controls.
- **Product Phase 2 — post-MVP:** Add people and delivery intelligence through HRIS plus Jira/Linear adapters, then release retention-risk and compensation-harmonization workflows.
- **Product Phase 3 — expansion:** Add Asana and Shortcut adapters, deeper delivery-system coverage and approved post-merger action exports.

### MVP increment 0: foundation

- Initialize pnpm/Turborepo monorepo and strict TypeScript.
- Establish Next.js, NestJS API, worker and shared packages.
- Provision AWS development environment with CDK.
- Implement Auth0 adapter, organization/deal tenancy and RLS.
- Add audit events, outbox, OpenTelemetry, Sentry and CI gates.
- Build the design system, app shell and permission-aware navigation.

**Exit:** Two synthetic tenants are proven unable to access one another through API, jobs, files or search.

### MVP increment 1: deal and evidence spine

- Implement deal shell, memberships and target-contributor boundary.
- Build connection, sync-run, evidence, citation and lineage records.
- Add CSV ingestion and normalized evidence browser.
- Implement idempotent job orchestration and reconciliation.

**Exit:** Replaying an import creates no duplicate evidence, and every record resolves to its source.

### MVP increment 2: SaaS metrics

- Add Stripe adapter and revenue ledger.
- Implement ARR/MRR, retention, cohorts and concentration.
- Build reconciliation workflow and calculation explanations.

**Exit:** A reviewer can reconcile management ARR to source transactions and approve the difference.

### MVP increment 3: findings and technology

- Implement findings, evidence links, reviews and comments.
- Build GitHub installation flow and ephemeral scan orchestration.
- Normalize at least one best-in-class scanner and SBOM source.
- Build technology review and priced-risk register.

**Exit:** An accepted technology finding is traceable to commit, tool version and evidence, with no source archive retained.

### MVP increment 4: valuation

- Implement assumptions, scenario versions, ARR-multiple and DCF engines.
- Add sensitivity views, purchase-price bridge and finding-linked adjustments.
- Require approval and freeze submitted versions.

**Exit:** Changing an accepted risk creates an explicit stale-state on dependent scenario results.

### MVP increment 5: document AI

- Implement secure uploads, extraction, pages and citations.
- Add Claude gateway, prompt registry, typed outputs and review workflow.
- Add question answering, contract extraction and finding drafts.
- Run injection, privacy and citation evaluations.

**Exit:** Every accepted AI-assisted finding has exact citations and a human reviewer.

### MVP increment 6: enterprise pilot hardening

- Add VDR integration through a provider adapter and MCP where approved.
- Add retention controls, audit export, SSO setup and access review.
- Perform penetration test, recovery test and threat-model review.
- Add usage metering, pilot admin controls and support runbooks.

**Exit:** The platform is ready for a limited design-partner pilot with documented controls and rollback paths.

### Release 1 acceptance journey

A release candidate passes only when an authorized deal lead can:

1. Create a deal and invite a target contributor with restricted visibility.
2. Import synthetic Stripe/CSV evidence and reconcile ARR.
3. Connect a synthetic repository, run an isolated scan and review normalized findings.
4. Upload a contract, ask a question and open each answer citation to the exact page.
5. Accept a finding and convert it into a typed valuation assumption.
6. Calculate base/upside/downside scenarios and see the purchase-price bridge.
7. Propose an escrow, earnout or price adjustment tied to the finding.
8. Export a decision pack containing only permitted, approved and cited content.
9. View an audit trail covering the complete journey.
10. Revoke a target contributor and prove access ends immediately.

### Product Phase 2: people and delivery intelligence (post-MVP)

- Add target-side consent capture, revocation and deal-scoped purpose metadata before any people-data connection is enabled.
- Implement the Workday, BambooHR, Rippling, HiBob and Deel HRIS interface; ship the first adapter selected by design partners and keep the remaining providers behind the same contract.
- Implement Jira and Linear adapters with webhook-first ingestion and daily reconciliation. Defer Asana and Shortcut implementations to Product Phase 3 unless a design partner requires one earlier.
- Add `employees`, `compensation_snapshots`, `contributor_identities`, `sprints`, `project_issues` and `contribution_rollups` with tenant RLS, sync provenance and replay-safe uniqueness constraints.
- Join reviewed contributor identities across HRIS, Git commits, pull requests, code reviews and project tickets. Surface match confidence and unresolved accounts.
- Build deterministic, explainable retention-risk indicators using approved factors such as tenure, reporting concentration, role criticality, delivery concentration and compensation-position signals. Do not create an automated employment decision or opaque employee score.
- Build post-merger compensation-harmonization scenarios using permission-gated salary/band data, explicit currency/date bases and aggregate outputs by default.
- Add named-data and compensation permission tiers, salary-read audit events, small-cohort suppression and the no-AI/no-embedding boundary.

**Exit:** With active target consent, an authorized reviewer can connect an HRIS plus Jira or Linear, see idempotently refreshed workforce and delivery aggregates, resolve contributor identities, inspect an evidence-backed retention risk and model compensation harmonization. An unauthorized user receives no named or compensation data; every salary-field read attempt is audited; revoking consent blocks subsequent sync and access.

---

## 19. Future industry packs (DEFERRED — not to be built until the tech-M&A baseline is working)

> **Status: DEFERRED.** Do not build, scaffold, or stub any industry pack until the tech-M&A baseline (Releases 1–3 as scoped in §3 and §18) is proven in pilot. This section is a parking lot with sequencing intent, not a roadmap commitment. Each pack, when activated, is a bounded scope addition that reuses the unchanged findings→valuation core and adds only industry evidence adapters, industry finding types, and valuation tweaks. A pack is never a fork of the core.

The core loop stays identical in every pack:

```text
source evidence
  -> normalized evidence
  -> reviewable finding
  -> explicit assumption
  -> valuation scenario
  -> proposed deal term
  -> approved integration action
```

Only three things change per pack: (1) which evidence adapters ingest source data, (2) which finding types the evidence can become, and (3) pack-specific tweaks to the valuation workbench. Severity, confidence, reviewer workflow, citations, tenant isolation, deterministic calculation, and the approval boundary in §1 and §11 do not change.

### Pack ranking by transfer fit

| Rank | Industry pack | Transfer fit | Why it ranks here |
|---:|---|---|---|
| 1 | Fintech | Highest — shortest distance from baseline | Targets are technology companies; diligence domains map almost 1:1 onto the existing tech + compliance modules. |
| 2 | Healthcare services / healthtech | High | PE roll-up volume is large; reimbursement, Stark/anti-kickback, and HIPAA diligence maps onto the Security and compliance (Partner) module and the contract-review workflow. Buyer persona is the same PE firm as the baseline. |
| 3 | Telecom / media | High on metrics, lighter on diligence | Subscriber businesses are SaaS metrics under different labels; the metrics engine transfers nearly untouched, but sector diligence is shallower than 1–2. |
| 4 | IT & professional services | Medium-high | Constant roll-up activity; diligence centres on utilization, attrition, and client concentration, which map to the Metrics + Team and key-person risk modules. |
| 5 | Pharma / biotech | Lowest transfer, highest value | Largest deal values, but the most specialized diligence of any pack — clinical, regulatory (FDA/EMA), patent, and GMP evidence has no analogue in the tech baseline. Highest value, highest build cost. |
| 6 | E-commerce / DTC | Medium | Aggregator deal flow fits the metrics engine (CAC/LTV/repeat purchase), but deal sizes are smaller, so it ranks last on expansion value despite reasonable transfer. |

### Extension packs (added 2026-10-22, ADR 0008)

Five further packs in two clusters. Hotels, multifamily and commercial property form a new **real-estate cluster**: asset-level operating data plus leases, where the price is set by income and a capitalization rate rather than recurring-revenue multiples. Hospitals and small clinics **extend the healthcare services pack (2)** with a real-estate-plus-operations hybrid profile: the reimbursement and compliance finding types of pack 2 apply, and the facility, equipment and staffing evidence is added.

| Rank | Industry pack | Cluster | Why it ranks here |
|---:|---|---|---|
| 7 | Multifamily | Real estate | Cleanest data: a rent roll and T-12 map almost one to one onto the existing billing import and revenue ledger. |
| 8 | Commercial property (office, retail, industrial) | Real estate | Lease abstracts and rent rolls reuse the multifamily path; adds rollover, WALT and environmental evidence. |
| 9 | Hotels (hospitality) | Real estate | Operating business on a property: daily revenue metrics, brand agreements and capex obligations. |
| 10 | Small clinics | Healthcare (extends 2) | Reuses pack 2's reimbursement and compliance findings; adds provider, billing and equipment evidence. |
| 11 | Hospitals | Healthcare (extends 2) | Heaviest regulatory weight: licensure, accreditation, cost reports and payer mix. |

### Pack definitions

**1. Fintech (activate first, after baseline)**

- Targets are technology companies first and regulated financial institutions second; the tech-diligence path is the baseline path.
- Diligence adds: banking regulators (OCC, FDIC, Federal Reserve), BSA/AML programme review, loan-book quality and allowance analysis, and heightened cybersecurity scrutiny.
- What transfers: Security and compliance, Technology diligence, OSS and IP risk, and AI contract review transfer nearly 1:1. The metrics engine needs revenue-recognition and balance-sheet adapters rather than new metric definitions.
- Pack scope is adapters for core-banking/payment evidence sources, finding types for regulatory, AML, and loan-book risks, and valuation tweaks for regulatory-capital and credit-quality adjustments.

**1a. Fintech — activation amendment (T-058, 2026-10-24)**

- **Import targets (CSV, ADR 0010):** `FINTECH_LOAN_TAPE` (loan_id, originated, principal, balance, currency, days_past_due, status → `fintech.loan`) and `FINTECH_AML_ALERT` (alert_id, raised, rule, status, review_evidence → `fintech.aml_alert`), alongside the billing import. No borrower or customer personal data; the people-column guard applies.
- **Finding rules (deterministic, versioned, drafts only):** `fintech-credit-loss` — charged-off principal ÷ originated principal against the allowance quoted from the balance sheet, priced as a price reduction (low = half the gap, high = the gap applied to the outstanding balance); `fintech-aml-unreviewed` — closed alerts without review evidence, cited against the written procedure, a drag the reviewer prices; `fintech-partner-bank-coc` — a partner-bank termination right on change of control, neutral (a closing condition, not a price term).
- **Valuation:** accepted priced drags reach the purchase-price bridge as linked adjustments; ARR multiple and DCF apply unchanged. The software path (metrics, code, documents) runs as for any software target.
- **Citations:** rule findings cite imported rows and, where the evidence is a document, an exact page quote verified against the stored page (never HR, compensation, performance or named-contribution documents).
- **Fixtures and acceptance:** `pactlab-demo-data/fintech/{USD,EUR,GBP}` — imported into a fresh fintech deal, the three planted findings surface as cited drafts and the accepted credit-loss drag reaches a valuation run (`apps/api/src/packs/fintech.acceptance.api.test.ts`).

**1b. Fintech — payments and licences amendment (T-159, ADR 0050, 2026-11-26)**

- **Import targets (CSV, ADR 0010):** `FINTECH_PROCESSOR_VOLUME` (month, processor, gross_volume, transactions, net_revenue, chargeback_count, chargeback_amount, fraud_losses → `fintech.processor_month`, one record per month and processor) and `FINTECH_LICENCES` (licence_id, kind, jurisdiction, authority, status, issued_on, expires_on → `fintech.licence`), alongside billing, the loan tape and AML alerts. Counts and amounts only. Document categories: licence, sponsor-bank agreement, PCI attestation, KYC/AML programme, exam report or consent order.
- **Calculator (`fintech-payments-1`):** trailing TPV, growth, transactions, net revenue, effective take rate, the latest quarter's chargeback and fraud-loss rates, licences lapsed at the analysis date (the end of the latest processor month), the loan-loss rate and unreviewed alerts.
- **Finding rules (deterministic, versioned, drafts only, cited):** `fintech-volume-claims` — TPV, growth, take rate and retention claims VERIFIED (+1), CONTRADICTED (−1) or UNVERIFIED (0) against the exports, in the claims register; `fintech-revenue-reconciliation` — P&L payments revenue against the exports beyond 2% (−1); `fintech-licence-status` — lapsed (−1, priced into terms) or expiring within 90 days (0, a closing condition), the document's expiry governing; `fintech-loss-thresholds` — the latest quarter over a threshold a document states (−1), or rising three quarters running (0); `fintech-compliance-evidence` — a stale PCI attestation or a consent order on file (0), with absence shown on the Payments tab and the intake checklist rather than drafted; and the shared multi-year P&L rules `fintech-pnl-trend` (0), `fintech-pnl-margin-drift` (−1) and `fintech-pnl-expense-outpacing` (−1) over every imported year (`pnl-trend-1`).
- **Guardrail:** status and dates only; never whether a licence is required or a programme compliant.
- **Fixtures and acceptance:** `pactlab-demo-data/fintech/{USD,EUR,GBP}` — planted (a) a deck TPV double-counting one processor month, (b) a state licence lapsed four months ago, (c) the latest quarter's chargeback rate over the sponsor agreement's threshold, (d) fraud losses growing faster than revenue across FY2023–FY2025 surface as cited drafts once (`apps/api/src/packs/fintech.acceptance.api.test.ts`).

**1c. Fintech — five years of history amendment (T-184, ADR 0057, 2026-11-26)**

- **History:** the processor export (`FINTECH_PROCESSOR_VOLUME`) read back five calendar years and the P&L by fiscal year, side by side on Finances (`pack-history-1`): revenue, growth, margins, the fraud, credit and processing ratios, TPV, take rate and loss rate; TPV and take rate carry a History strip on Home. Coverage is stated; a missing year is an ask of the seller.
- **Finding rules (drafts only, cited):** `fintech-take-rate-trend` (−1, take rate falling every year by 0.10 points or more) and `fintech-loss-rate-trend` (−1, chargebacks and fraud ÷ volume rising every year by 0.05 points or more).
- **Fixtures and acceptance:** `pactlab-demo-data/fintech/{USD,EUR,GBP}` — the export from January 2021 and FY2021–FY2025 P&L; planted (e) the take rate falling from about 1.10% to 0.85% surfaces as a cited draft once; one year of P&L reads as "1 of 5 years" with an ask (`apps/api/src/packs/fintech.acceptance.api.test.ts`).

**1d. Five years of history for every other pack (T-184b, ADR 0057 addendum, 2026-11-27)**

- **History:** each pack's operating drivers by calendar year beside the P&L (`pack-history-1`), coverage stated and a missing year an ask of the seller: telecom & media (subscribers, churn, ARPU), professional services (utilization, realization, headcount), healthcare services and small clinics (visits, commercial share, denial rate), e-commerce (orders, net order value, repeat orders, discount rate), pharma (billed revenue by product; R&D in the P&L), software & SaaS (ARR at December, NRR, GRR, logo churn, from billing back five years; joins the P&L trend rules), music rights (statement income), energy (plant generation, oil, gas). Not applied: Venture Raise and startup SPV, with the reason in `docs/agent/packs.md`.
- **Finding rules (drafts only, cited, −1 through the `driver-trend` signal):** `telecom-churn-trend`, `services-utilization-trend`, `healthcare-visits-trend` (clinics by reference), `ecommerce-discount-trend`, `pharma-product-revenue-trend`, `saas-nrr-trend`, `music-income-trend`, `energy-generation-trend`; thresholds in `docs/agent/packs.md` §4d.
- **Fixtures and acceptance:** each pack's demo data runs back to January 2021 with FY2021–FY2025 P&L and one planted trend; each acceptance test checks the history against hand-computed values, the planted trend as a cited draft, and partial history stating its coverage with an ask.

**1e. Five years of history for hospitals, commercial property and hotels (T-184c, ADR 0057 addendum, 2026-11-28)**

- **History:** hospitals read admissions, patient days, average daily census and the government programmes' share of net revenue by year from the census and payer-mix exports; commercial property reads occupancy, base rent per leased square foot and lease expiries by year from a new monthly occupancy history (`CRE_OCCUPANCY_HISTORY` → `cre.occupancy_month`) beside the CAM recovery ratio; hotels read occupancy, ADR and RevPAR by year from the operating history. Coverage is stated and a missing year is an ask of the seller.
- **Finding rules (drafts only, cited, −1 through `driver-trend`):** `hospitals-admissions-trend` (T-162), `cre-occupancy-trend` and `hotels-occupancy-trend` (3 points); thresholds in `docs/agent/packs.md` §4d.
- **Fixtures and acceptance:** the three packs' demo data runs back to January 2021 with FY2021–FY2025 P&L; planted admissions falling (hospitals), occupancy falling (hotels) and repairs outpacing revenue over five years (commercial property); each acceptance test checks the history against hand-computed values, the planted trend as a cited draft, and partial history stating its coverage with an ask.

**2. Healthcare services / healthtech**

- PE roll-ups of practices, clinics, and payer-adjacent services are the dominant deal shape; healthtech software targets reuse the baseline tech path.
- Diligence adds: reimbursement risk (payer mix, coding, Medicare/Medicaid exposure), Stark Law and anti-kickback compliance, and HIPAA privacy/security posture.
- What transfers: the compliance module carries the regulatory finding types; the Team module carries provider-credential and key-clinician risk; the buyer persona (PE firm) is unchanged from the baseline.
- Pack scope is adapters for reimbursement and compliance evidence, finding types for reimbursement/regulatory risk, and valuation tweaks for payer-mix and reimbursement-rate sensitivity.

**2a. Healthcare — activation amendment (T-061, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `HEALTHCARE_CLAIMS_SUMMARY` (month, payer, claims, billed, paid, denial_rate_pct → `healthcare.claims_month`, one record per month and payer) and `HEALTHCARE_PROVIDER_ROSTER` (provider_ref, specialty, fte, credential_expiry → `healthcare.provider`, pseudonymous references only), alongside the billing import. No patient-level data is accepted; provider rows never reach a model or an embedding (rule 7).
- **Finding rules (deterministic, versioned, drafts only):** `healthcare-government-concentration` — government programmes' share of the latest month's billed revenue at or above 50%, neutral (the reviewer prices reimbursement exposure); `healthcare-director-fee` — the medical-director fee against the hours the agreement documents and the time records show, priced as an indemnity (low = a year of the unsupported fee, high = three years); `healthcare-privacy-assessment` — the privacy risk assessment's date and lapsed review, cited, neutral; `healthcare-credentials-expiring` — roster providers whose credentials expire by the end of the latest billed year, neutral.
- **Valuation:** DCF and ARR multiple apply unchanged; payer-mix and reimbursement-rate sensitivity run as the existing scenario sensitivities on growth and margin, and accepted priced findings reach the purchase-price bridge (an indemnity as a holdback). Healthtech targets also run the software path.
- **Fixtures and acceptance:** `pactlab-demo-data/healthcare/{USD,EUR,GBP}` — imported into a fresh healthcare deal, the four planted findings surface as cited drafts once, and the accepted director-fee indemnity reaches the bridge (`apps/api/src/packs/healthcare.acceptance.api.test.ts`).

**2b. Healthcare services — multi-site provider diligence amendment (T-160, ADR 0051, 2026-11-26)**

- **Import targets (CSV, ADR 0010):** `HEALTHCARE_REMITTANCES` (month, payer, payer_class, claims, denied_claims, billed, collected, ar_balance → `healthcare.remittance_month`), `HEALTHCARE_CLINICIAN_COLLECTIONS` (month, provider_ref, site, visits, collected → `healthcare.clinician_month`, pseudonymous), `HEALTHCARE_CREDENTIALS` (credential_ref, provider_ref, kind, jurisdiction, issuer, status, expires_on → `healthcare.credential`, never a licence number) and `HEALTHCARE_PAYER_CONTRACTS` (contract_id, payer, payer_class, effective_on, expires_on, auto_renews → `healthcare.payer_contract`), alongside the T-061 targets. Document categories: licence verification, coding or billing audit, HIPAA risk assessment, payer contract, non-compete and retention schedule.
- **Calculator (`healthcare-collections-1`):** trailing collections and charges, gross collection rate, denial rate, days in AR, commercial and government shares, the largest clinician's share, credentials expired and payer contracts ending within a year, at the analysis date (the end of the latest remittance month).
- **Finding rules (deterministic, versioned, drafts only, cited):** `healthcare-practice-claims` — denial rate, payer share and days-in-AR claims VERIFIED (+1), CONTRADICTED (−1) or UNVERIFIED (0) against the remittances by year, in the claims register; `healthcare-collections-reconciliation` — P&L patient revenue against collections beyond 2% (−1); `healthcare-collections-trend` — denial rate or days in AR rising every year (−1); `healthcare-payer-mix-shift` — claims moving toward the lowest-paying payer class (−1, the mix cost stated); `healthcare-credentialing` — a clinician collecting after their licence expired (−1, HIGH), the verification document governing the date; an expired credential with no later collections, one expiring within 90 days, or no licence on file (0); `healthcare-clinician-concentration` — a clinician at 20% or more of collections with no non-compete or retention agreement in the evidence (−1); `healthcare-payer-contracts` — expired (−1), ending within a year (0) or missing (0); `healthcare-compliance-evidence` — a stale coding audit (0), absence shown on the Practice tab and the intake checklist; and the shared multi-year P&L rules `healthcare-pnl-trend` (0), `-margin-drift` (−1) and `-expense-outpacing` (−1). The T-061 rules stay first and unchanged; the clinics and hospitals packs are untouched.
- **Guardrail:** documents, dates and arithmetic only; never the quality of care or whether billing, referrals or the work on an expired licence were lawful.
- **Fixtures and acceptance:** `pactlab-demo-data/healthcare/{USD,EUR,GBP}` — planted (a) a denial rate rising across FY2023–FY2025 while the deck claims it fell, (b) two clinicians practising on expired licences, (c) a payer mix shifted toward a lower-rate payer against the deck, (d) one clinician at 31% of collections with no non-compete on file surface as cited drafts once (`apps/api/src/packs/healthcare.acceptance.api.test.ts`).

**3. Telecom / media**

- Subscriber businesses map directly onto the SaaS metrics model: ARPU ≈ MRR per account, churn ≈ logo churn, subscriber cohorts ≈ revenue cohorts.
- What transfers: the Metrics engine transfers nearly untouched — new labels and inclusion policies, not new mathematics. Concentration analysis carries over to subscriber/revenue concentration.
- Pack scope is adapters for subscriber-billing evidence, relabeled metric definitions with sector inclusion policies, and minor valuation tweaks for churn/ARPU-driven scenario inputs.

**3a. Telecom / media — activation amendment (T-062, 2026-10-25)**

- **Import target (CSV, ADR 0010):** `TELECOM_SUBSCRIBERS` (month, region, plan, billed_subscribers, arpu → `telecom.subscribers_month`, one record per month, region and plan), alongside the billing import. Counts and ARPU only; no subscriber identities.
- **Finding rules (deterministic, versioned, drafts only):** `telecom-reported-subscribers` — the subscriber count a management document reports against the latest month's billed subscribers (a gap of 2% or more; a drag the reviewer prices); `telecom-churn-turning` — billed subscribers grew to a peak and fell every month since (at least three), set against the churn rate management reports; `telecom-regional-concentration` — the largest region's share of the latest month's revenue at 40% or more, neutral; `telecom-wholesale-review` — a wholesale access re-pricing clause, cited, a drag the reviewer prices.
- **Valuation:** the SaaS metrics engine runs as it is (ARPU ≈ MRR per account, churn ≈ logo churn); ARR multiple and DCF apply unchanged, with churn and ARPU as scenario inputs. Accepted priced findings reach the purchase-price bridge.
- **Fixtures and acceptance:** `pactlab-demo-data/telecom-media/{USD,EUR,GBP}` — the four planted findings surface as cited drafts once, and the reviewer-priced subscriber gap reaches a valuation run (`apps/api/src/packs/telecom.acceptance.api.test.ts`).

**3b. Telecom / media — subscriber claims, rights windows and revenue concentration amendment (T-168, ADR 0056, 2026-11-26)**

- **Import targets (CSV, ADR 0010):** `TELECOM_SUBSCRIBER_MOVEMENTS` (month, region, plan, opening_subscribers, gross_adds, disconnects, closing_subscribers, service_revenue → `telecom.subscriber_movement`), `TELECOM_AGREEMENTS` (agreement_id, counterparty, kind, flow, annual_value, starts_on, ends_on, auto_renews → `telecom.agreement`), `TELECOM_REVENUE_STREAMS` (month, stream, counterparty, amount → `telecom.revenue_month`) and `TELECOM_CAPEX` (year, category, amount → `telecom.capex_year`), alongside the T-062 targets. Document category: content, affiliate or carriage agreement.
- **Calculator (`telecom-subscribers-1`):** closing subscribers, monthly churn, ARPU and net additions over the trailing twelve months, the largest advertiser's and distributor's share, the largest agreement against trailing revenue, and the latest year's content cost per subscriber and capex intensity.
- **Finding rules (deterministic, versioned, drafts only, cited):** `telecom-subscriber-claims` — the deck's subscribers, churn and ARPU VERIFIED (+1), CONTRADICTED (−1) or UNVERIFIED (0) against the movements export, in the claims register; `telecom-rights-window` — a material agreement (5%+ of trailing revenue) ending before or within 12 months of the stated closing without automatic renewal (−1), the agreement's own date governing; `telecom-counterparty-concentration` — one advertiser or distributor at 30%+ of its stream (−1); `telecom-content-squeeze` — content cost per subscriber rising every year against flat ARPU (−1); `telecom-capex-squeeze` — capex intensity rising every year against flat ARPU (−1); and the shared `telecom-pnl-trend` (0), `-margin-drift` (−1) and `-expense-outpacing` (−1). The T-062 rules stay first and unchanged.
- **Guardrail:** documents, dates and arithmetic only; never a content or market judgment.
- **Fixtures and acceptance:** `pactlab-demo-data/telecom-media/{USD,EUR,GBP}` — planted (a) the deck's churn contradicted by the billing export, (b) the largest affiliate agreement expiring nine months after close, (c) one advertiser at 34% of ad revenue, (d) content costs rising while ARPU is flat across FY2023–FY2025 surface as cited drafts once (`apps/api/src/packs/telecom.acceptance.api.test.ts`).

**4. IT & professional services**

- Roll-ups of agencies, consultancies, and managed-service firms; deal volume is steady and diligence is people-led.
- Diligence centres on utilization, attrition and bench cost, and client concentration (top-client revenue share and contract duration).
- What transfers: utilization/attrition map to Team and key-person risk; client concentration maps to the existing concentration analysis in the Metrics module.
- Pack scope is adapters for HRIS/timesheet and PSA evidence, finding types for utilization/attrition/concentration risk, and valuation tweaks for earnings-quality adjustments on people-driven revenue.

**4a. IT & professional services — activation amendment (T-063, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `SERVICES_TIMESHEETS` (month, team, headcount, available_hours, billable_hours → `services.timesheet_month`, one record per month and team) and `SERVICES_HEADCOUNT` (month, role_family, starters, leavers, headcount → `services.headcount_month`, one record per month and role family), alongside the billing import. Aggregates only: named, contact or pay columns are refused (rule 7).
- **Finding rules (deterministic, versioned, drafts only):** `services-utilization-gap` — billable ÷ available hours over the last twelve months against the utilization management reports (3 points or more; a drag the reviewer prices); `services-client-termination` — the largest client (20% or more of the latest month's revenue) can terminate for convenience under an agreement that names it, cited; `services-delivery-attrition` — delivery leavers in the last three months at least double the first three, with annualised attrition for both.
- **Valuation:** DCF first, ARR multiple for retainer revenue; earnings-quality adjustments arrive as reviewer-priced findings on the purchase-price bridge.
- **Fixtures and acceptance:** `pactlab-demo-data/professional-services/{USD,EUR,GBP}` — the three planted findings surface as cited drafts once, and the reviewer-priced utilization gap reaches a valuation run (`apps/api/src/packs/services.acceptance.api.test.ts`).

**4b. IT & professional services — utilization, realization and the people the fees depend on amendment (T-167, ADR 0055, 2026-11-26)**

- **Import targets (CSV, ADR 0010):** `SERVICES_TIME_BILLING` (month, client, engagement, fee_earner, grade, relationship_partner, hours_worked, hours_billed, standard_value, billed, collected → `services.billing_month`, fee-earners by pseudonymous reference only) and `SERVICES_AGEING` (as_of, ledger, band, amount → `services.ageing_band`), alongside the T-063 targets. Document category: restrictive covenant register.
- **Calculator (`services-practice-1`):** trailing fees, utilization, realization, collection, the largest client, fee-earner and partner book as shares of fees, the recurring share and the latest WIP and debtor balances over 90 days.
- **Finding rules (deterministic, versioned, drafts only, cited):** `services-concentration-claims` — the deck's client and partner ceilings VERIFIED (+1), CONTRADICTED (−1) or UNVERIFIED (0) against fees by client and by partner book, in the claims register; `services-realization-trend` — billed ÷ standard value falling every complete year (−1); `services-fee-reconciliation` — export fees against P&L revenue by year beyond 2% (−1); `services-ageing-drift` — WIP or debtors over 90 days 1.5× the year before, priced into working capital (−1); `services-rainmaker-coverage` — a partner whose book is 10%+ of fees with no non-compete or non-solicit in the covenant documents (−1, PEOPLE); `services-revenue-quality` — the recurring and project split (0); and the shared `services-pnl-trend` (0), `-margin-drift` (−1) and `-expense-outpacing` (−1). The T-063 rules stay first and unchanged.
- **Guardrail:** documents, coverage and arithmetic only; never an assessment of a person or a view on enforceability.
- **Fixtures and acceptance:** `pactlab-demo-data/professional-services/{USD,EUR,GBP}` — planted (a) the top client at 27% of fees against the deck's 15% ceiling, (b) realization falling across FY2023–FY2025, (c) two rainmakers with no non-solicit on file, (d) WIP over 90 days doubled in a year surface as cited drafts once (`apps/api/src/packs/services.acceptance.api.test.ts`).

**5. Pharma / biotech**

- Largest deal values of any pack, but diligence is the most specialized: clinical-trial evidence, FDA/EMA regulatory pathway and approval risk, patent-cliff and exclusivity analysis, and GMP/manufacturing quality.
- What transfers: the evidence→finding→valuation skeleton and the document/citation machinery transfer; almost none of the baseline finding types or evidence adapters do. This is the highest-build-cost pack and is sequenced fifth for that reason despite the deal values.
- Pack scope is a materially new adapter family (trial registries, regulatory filings, patent data) and a new finding-type library, plugged into the unchanged core.

**5a. Pharma / biotech — activation amendment (T-064, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `PHARMA_PATENTS` (family, product, jurisdiction, type, expiry → `pharma.patent`, one record per family and jurisdiction) and `PHARMA_PIPELINE` (programme, indication, phase, next_milestone, expected → `pharma.programme`), alongside the billing import. No trial-subject or patient data.
- **Finding rules (deterministic, versioned, drafts only):** `pharma-patent-before-forecast` — a forecast sentence assuming a product's exclusivity through a year, against the product's latest composition-of-matter expiry (or latest expiry of any type), cited to both; `pharma-supplier-observations` — open inspection observations at a contract manufacturer, cited, neutral (a close-out deliverable); `pharma-partner-concentration` — the largest partner across its revenue lines at 40% or more of the latest month's revenue, naming its largest line.
- **Valuation:** DCF, with exclusivity and approval timing as scenario inputs; milestones and contingent payments are deal terms, not price. Reviewer-priced exposures reach the purchase-price bridge.
- **Fixtures and acceptance:** `pactlab-demo-data/pharma-biotech/{USD,EUR,GBP}` — the three planted findings surface as cited drafts once, and the reviewer-priced patent exposure reaches a DCF run (`apps/api/src/packs/pharma.acceptance.api.test.ts`).
**5b. Pharma / biotech — pipeline claims, patent cliffs and licence obligations amendment (T-163, ADR 0053, 2026-11-26)**

- **Import targets (CSV, ADR 0010):** `PHARMA_TRIAL_REGISTRY` (registry_id, programme, phase, status, start_date, primary_completion → `pharma.registry_trial`, the records the seller supplies), `PHARMA_OBLIGATIONS` (obligation_id, counterparty, kind, trigger, amount, rate, expected → `pharma.obligation`, the seller's model of what it owes) and `PHARMA_RD_ROSTER` (scientist_ref, function, programmes_led, patent_families → `pharma.scientist`, pseudonymous counts), alongside the T-064 targets. Document categories: registry filing or regulatory correspondence, patent record, licence or collaboration agreement, manufacturing or supply agreement.
- **Calculator (`pharma-pipeline-1`):** programmes, programmes with a registered trial, patent families, milestones in the seller's model, trailing billed revenue, R&D in the latest imported year and its share of revenue.
- **Finding rules (deterministic, versioned, drafts only, cited):** `pharma-pipeline-claims` — each programme's phase, readout timeline and status VERIFIED (+1), CONTRADICTED (−1) or UNVERIFIED (0) against the registry records and the correspondence, in the claims register; `pharma-patent-cliff` — a product's first composition-of-matter cliff inside the hold after the stated closing (−1, priced on the product's billed revenue), a patent record's date governing; `pharma-obligations` — a milestone, royalty or fee the agreements state, omitted from or understated in the seller's model (−1, priced at the agreement's amount or the difference); `pharma-manufacturing-dependence` — single-source manufacturing (0); `pharma-key-scientist` — a scientist leading half the programmes or named on half the families with no retention on file (−1); `pharma-burn-vs-timeline` — R&D flat across the imported years while the timeline is brought forward (−1); and the shared `pharma-pnl-trend` (0), `-margin-drift` (−1) and `-expense-outpacing` (−1). The T-064 rules stay first and unchanged.
- **Guardrail:** documents, dates and consistency only; never efficacy, approvability or trial design.
- **Fixtures and acceptance:** `pactlab-demo-data/pharma-biotech/{USD,EUR,GBP}` — planted (a) the lead asset claimed Phase 2 against a Phase 1 registry record, (b) the key patent expiring 18 months after close, (c) a milestone due at the next phase start missing from the seller's model, (d) R&D flat across FY2023–FY2025 while the timeline claims acceleration surface as cited drafts once (`apps/api/src/packs/pharma.acceptance.api.test.ts`).


**5c. Pharma / biotech — the AI-platform module amendment (T-199, ADR 0078, 2026-11-29)**

An optional module, switched on per pact (`deals.pack_modules`, audited): an AI-first biotech's code (the Software & SaaS code sources and analyses, by reference; Rule 5 holds), a dataset register and a model register (metadata only; files carrying sequences, structures or compounds are refused), and deterministic checks for data rights, provenance, lab validation, third-party model licences, the ML engineers the code and models depend on, compute ending inside the hold and platform partner concentration. The pharma calculator gains a platform section; platform revenue sits beside the pipeline DCF, never blended. Off, a pharma pact is unchanged. Demo: `pharma-biotech/<CUR>/ai-platform` (Helixa Biosciences) with three planted defects.

**6. E-commerce / DTC**

- Aggregator and roll-up deals for consumer brands; smaller average deal sizes.
- Diligence centres on CAC, LTV, repeat-purchase rate, and channel/marketplace concentration.
- What transfers: CAC/LTV/repeat-purchase fit the Metrics engine's cohort and concentration machinery; contract review covers marketplace and supplier terms.
- Pack scope is adapters for storefront/marketplace and ad-platform evidence, finding types for unit-economics and channel risk, and no change to the valuation methods.


**6a. E-commerce / DTC — activation amendment (T-065, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `ECOMMERCE_COHORTS` (first_purchase_month, month, months_since_first, active_customers → `ecommerce.cohort_month`, one record per cohort and month) and `ECOMMERCE_AD_SPEND` (month, channel, spend, new_customers → `ecommerce.ad_spend_month`, one record per month and channel), alongside the billing import. Counts and amounts only; no customer is identified.
- **Finding rules (deterministic, versioned, drafts only):** `ecommerce-marketplace-majority` — a marketplace above half of the latest month's revenue whose seller terms let it change fees or delist on notice, cited, neutral (a channel-risk sensitivity); `ecommerce-cohort-repeat-decline` — the first cohort from which every cohort keeps at least three points fewer second-month customers than every earlier one (a drag the reviewer prices); `ecommerce-channel-cac-rising` — a channel whose spend rose and whose new customers fell every month for at least six months.
- **Valuation:** methods unchanged (DCF, ARR multiple); unit economics are scenario inputs and channel risks arrive as findings.
- **Fixtures and acceptance:** `pactlab-demo-data/ecommerce-dtc/{USD,EUR,GBP}` — the three planted findings surface as cited drafts once, and the reviewer-priced cohort decline reaches a valuation run (`apps/api/src/packs/ecommerce.acceptance.api.test.ts`).
**6b. E-commerce / DTC — channel economics, cohort value and platform dependence amendment (T-164, ADR 0054, 2026-11-26)**

- **Import targets (CSV, ADR 0010):** `ECOMMERCE_CHANNEL_ORDERS` (month, channel, platform, account, orders, new_customers, gross_sales, discounts, returns, cogs, fulfilment, channel_fees → `ecommerce.channel_month`) and `ECOMMERCE_INVENTORY` (sku, location, units, unit_cost, received_on, as_of → `ecommerce.stock_lot`), alongside the T-065 targets. Document categories: platform account record, marketplace or channel agreement.
- **Calculator (`ecommerce-channels-1`):** trailing net sales, the largest account's share, consumer order value and contribution margin, orders per customer over twelve months, lifetime value on contribution, paid acquisition cost, LTV ÷ CAC, the return rate, stock at cost and its aged share.
- **Finding rules (deterministic, versioned, drafts only, cited):** `ecommerce-unit-economics-claims` — the deck's LTV against the contribution-margin recompute (cohort orders per customer × contribution per order) and its paid CAC against ad spend ÷ new customers, VERIFIED (+1), CONTRADICTED (−1, saying when the figure is on gross revenue) or UNVERIFIED (0), in the claims register; `ecommerce-channel-reconciliation` — export net sales against P&L revenue by year beyond 2% (−1); `ecommerce-platform-ownership` — a material account (10%+) registered to an individual personally (−1), a smaller one (0); `ecommerce-return-rate-trend` (−1); `ecommerce-inventory-ageing` — stock older than 180 days at 10%+ of value, priced as a write-down (−1); `ecommerce-unit-economics-trend` — blended CAC rising and consumer contribution compressing by year, each its own draft (−1); and the shared `ecommerce-pnl-trend` (0), `-margin-drift` (−1) and `-expense-outpacing` (−1). The T-065 rules stay first and unchanged.
- **Guardrail:** exports and documents only; no live scraping of marketplaces or ad platforms; absence shown as absence.
- **Fixtures and acceptance:** `pactlab-demo-data/ecommerce-dtc/{USD,EUR,GBP}` — planted (a) the deck's LTV on gross revenue, contradicted, (b) 64% of revenue through a marketplace account owned by the founder personally, (c) 22% of inventory older than 180 days, (d) CAC rising and contribution compressing across FY2023–FY2025 surface as cited drafts once (`apps/api/src/packs/ecommerce.acceptance.api.test.ts`).

**7. Multifamily**

- Acquisitions of apartment communities and portfolios, usually by real-estate private equity and operators.
- Evidence adapters: rent roll, trailing-twelve-month operating statement (T-12), lease files, delinquency reports, utility bills, and unit-condition inspections.
- Finding types: loss-to-lease (in-place rents below market), deferred maintenance per door, and delinquency concentration.
- Valuation tweaks: net operating income and capitalization rate. Loss-to-lease upside is a +1 cushion recorded in the confirmed-value ledger — value confirmed, never a price increase. Capital expenditure per door lands as remediation (−1 drag).
- What transfers: the rent roll and T-12 map almost one to one onto the billing import and revenue ledger; concentration analysis carries over to tenants and units.

**7a. Multifamily — activation amendment (T-059, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `MULTIFAMILY_RENT_ROLL` (→ `multifamily.unit`), `MULTIFAMILY_T12` (→ `multifamily.t12_month`), `MULTIFAMILY_DELINQUENCY` (→ `multifamily.delinquency`), `MULTIFAMILY_INSPECTION` (→ `multifamily.inspection`), alongside the billing import. Property extracts carry no currency column: amounts are in the deal's base currency. Residents appear only as units.
- **Metrics (`multifamily-metrics-1`):** occupancy, units, annual in-place rent, loss-to-lease, T-12 NOI, delinquent balance and units, repair estimate per door — the generic pack-metrics shape (label, value, formula, source count) served by `GET /v1/deals/:id/metrics/pack` and shown on Finances.
- **Valuation:** new core method **NOI ÷ capitalization rate** (`NOI_CAP_RATE`; sensitivity on NOI and cap rate), offered with DCF for multifamily; the scenario form lists the pack's methods.
- **Finding rules (deterministic, versioned, drafts only):** memorandum NOI above the T-12 (neutral — value on the T-12); deferred maintenance above the capital plan (−1, remediation cost: low = the excess, high = the full estimate); delinquency concentrated in one building (neutral — a collections covenant and downside case); loss-to-lease (+1 confirmed value, never a price increase).
- **Fixtures and acceptance:** `pactlab-demo-data/multifamily/{USD,EUR,GBP}` — metrics match the folder README, the four planted findings surface as cited drafts, and an NOI ÷ cap-rate run carries the accepted maintenance drag in the bridge while loss-to-lease stays in confirmed value (`apps/api/src/packs/multifamily.acceptance.api.test.ts`).

**7b. Multifamily — five years of history amendment (T-183, ADR 0057, 2026-11-26)**

- **The rule, for every pack:** up to five fiscal years of income and expenses and of the pack's operating drivers, plus the current year or the T-12. Less is accepted: every figure states its coverage ("3 of 5 years") and a missing year is an ask of the seller, never a guess.
- **Import targets (CSV, ADR 0010):** the core P&L import by year or by month (`FINANCIAL_PNL`, unchanged), `MULTIFAMILY_OCCUPANCY` (period, unit type, units, occupied units, average in-place rent, concessions → `property.occupancy_period`, by month or year) and `MULTIFAMILY_RENT_ROLL_HISTORY` (as-of date, unit, type, status, in-place rent → `multifamily.unit_snapshot`).
- **Metrics (`multifamily-metrics-3`, history `multifamily-history-1`):** effective gross income, NOI and the expense ratio per year; NOI and revenue compound growth; average in-place rent growth per year; occupancy per year as average and low point; the trailing three-year average vacancy; and the years side by side with coverage and asks.
- **Finding rules (deterministic, versioned, drafts only, cited):** `multifamily-occupancy-erosion` (−1, down 3 points or more, or below 90% in any of the last three years); `multifamily-rent-below-expense-growth` (−1, an expense growing 2 points a year or more faster than rent); `multifamily-noi-spike` (−1, the latest year's NOI growth 5 points or more above the history's average: the reviewer checks one-off items and concessions); and the shared `multifamily-pnl-trend` (0), `-margin-drift` (−1) and `-expense-outpacing` (−1). Multifamily syndication inherits them by reference.
- **On screen:** a History strip on Home → Property metrics (NOI, occupancy, average rent), and the years side by side on Finances.
- **Fixtures and acceptance:** `pactlab-demo-data/multifamily/{USD,EUR,GBP}` and `multifamily-syndication` — FY2022–FY2026 (October to September), the T-12 the last twelve months of it; planted (a) occupancy slipping from about 95% to about 89%, (b) repairs and maintenance outpacing rent, (c) an FY2026 NOI jump from deferred repairs and a one-off insurance refund surface as cited drafts once; two years alone read as "2 of 5 years" with an ask (`apps/api/src/packs/multifamily.acceptance.api.test.ts`).

**7c. History of any length (T-185, ADR 0057 addendum, 2026-11-27) — every pack**

- **Every complete year provided is read**, up to 30; five years is the minimum expected. The existing trend rules and five-year figures read the latest five years.
- **Long-run figures** over the full history: 10-year and full-history growth, the worst year and its recovery, through-cycle margin and key-driver averages; a new draft, `<pack>-recent-run`, when the last five years' average sits 3 points or more above the full history's (over ten years or more).
- **A history start on the pact** (`deals.history_start_year`, audited): the expected years are max(latest − 4, start) … latest, so a business is never asked for years before it existed; with none set the ask adds "…or tell us the business started later".
- **Fixtures and acceptance:** `pactlab-demo-data/multifamily/{USD,EUR,GBP}` runs FY2007–FY2026 with a 2009 downturn and a recent run above the long-run average (`apps/api/src/packs/multifamily.acceptance.api.test.ts`); `venture-raise/USD` began trading in 2024 and reads "2 of 2 years since the business started" (`apps/api/src/packs/young-company.acceptance.api.test.ts`).

**7d. Multifamily — the build-to-rent lens (T-241, lens `multifamily.build-to-rent`, ADR 0084, ADR 0083)**

- **When.** The target is a build-to-rent community — detached homes or townhomes on platted lots, possibly phased, forward-sold or still leasing up. A lens of the multifamily pack, off by default; off, the pack is unchanged.
- **Import targets (CSV, ADR 0010):** `MULTIFAMILY_BTR_HOMES` (→ `multifamily.btr_home`: one row per home or lot — build status, lease status and rent, lease dates), `MULTIFAMILY_BTR_EXPENSES` (→ `multifamily.btr_expense`: turns, scattered-site maintenance, HOA and other cost lines by month), `MULTIFAMILY_FORWARD_COMMITMENTS` (→ `multifamily.forward_commitment`: builder, phase, delivery, takeout price and basis, assumed occupancy and absorption, guarantee, conditions) and `MULTIFAMILY_BTR_PRO_FORMA` (→ `multifamily.btr_proforma`: value and per-home costs by phase). Document categories: forward purchase agreement, builder or JV agreement.
- **Finding rules (drafts only, cited, `multifamily-btr-1`):** stabilised value on unbuilt or unleased phases (−1, the unstabilised share of value stated); absorption trailing the takeout's schedule per delivered phase, month by month (−1); pro forma per-home costs below the history or without per-home turn and scattered-site lines (−1, both figures stated); one builder across every phase (0); a conditional forward sale priced as certain (−1), surfaced when the value does not rest on it (0), or its conditions unevidenced (0, a gap). Thresholds in `MULTIFAMILY_BTR_THRESHOLDS`.
- **Guardrail.** Forward-commitment terms are the agreements' confirmed entries; the pack never values the builder's credit beyond what the documents state.
- **Acceptance:** `apps/api/src/packs/multifamily-btr.acceptance.api.test.ts` (planted stabilised value on an unbuilt phase and trailing absorption; a clean, stabilised community passes; the lens off again is silent); apartment pacts unchanged (`multifamily.acceptance.api.test.ts`).

**8. Commercial property (office, retail, industrial)**

- Acquisitions of single assets and portfolios by real-estate funds and REITs.
- Evidence adapters: lease abstracts, rent roll, common-area-maintenance (CAM) reconciliations, Phase I environmental site assessments, and zoning documents.
- Finding types: tenant concentration, near-term lease rollover against the weighted average lease term (WALT), above- and below-market leases, and environmental flags.
- Valuation tweaks: WALT and the rollover schedule as scenario inputs, and capitalization-rate sensitivity.
- What transfers: lease abstraction runs on the document and citation machinery; tenant concentration reuses the concentration analysis.


**8a. Commercial property — activation amendment (T-066, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `CRE_RENT_ROLL` (tenant, suite, sqft, lease_start, lease_end, monthly_base_rent, monthly_market_rent → `cre.lease`, one record per suite) and `CRE_CAM_RECONCILIATION` (year, category, expenses, recoveries → `cre.cam_category`, one record per year and category), alongside the billing import. Tenants are businesses; no people data.
- **Finding rules (deterministic, versioned, drafts only):** `cre-anchor-rollover` — the largest lease at 30% or more of base rent ending within two years of the latest billed month, with the rent-weighted average lease term, confirmed by a lease abstract that names the tenant; `cre-environmental-condition` — a recognized environmental condition and the Phase II recommendation, cited (an escrow or indemnity the reviewer prices); `cre-cam-under-recovery` — CAM categories recovering less than they cost in the latest year; `cre-below-market-anchor` — the largest lease at the deepest discount to market rent, confirmed value (+1) and never a price input.
- **Valuation:** NOI ÷ cap rate (T-059) with a DCF of the rollover schedule; WALT and rollover as inputs, cap-rate sensitivity in the scenarios.
- **Fixtures and acceptance:** `pactlab-demo-data/commercial-property/{USD,EUR,GBP}` — the four planted findings surface as cited drafts once, and the reviewer-priced environmental escrow is held back in an NOI ÷ cap-rate run (`apps/api/src/packs/commercial-property.acceptance.api.test.ts`).
**8b. Commercial property — rent roll against the leases, recoveries, obligations, expiry cliff and condition amendment (T-165, ADR 0068, 2026-11-28)**

- **Import target (CSV, ADR 0010):** `CRE_CAPEX_SCHEDULE` (year, item, category, amount, status → `cre.capex_item`), alongside the T-066 rent roll and the CAM reconciliation (now every statement year). Documents: the leases (a required input), property condition assessments and environmental reports.
- **Calculator (`cre-leases-1`):** in-place rent, the largest tenant's share, WALT and rent expiring within a year from the rent roll; the latest year's recovery ratio and unrecovered expenses (every year beside the P&L); committed and scheduled capex.
- **Finding rules (deterministic, versioned, drafts only, cited):** `cre-rent-roll-verification` — each suite's rent recomputed from its lease (initial rent, escalation on each anniversary, to the cent) against the rent roll, and every P&L year's base rent against the leases (−1 above them; 0 for a tenant with no lease or a roll expiry the lease does not give); `cre-recovery-reconciliation` — recoveries billed against the pool × the leases' triple-net shares, short by 2% or more in every one of three or more consecutive years (−1); `cre-obligations` — unpaid tenant improvements and leasing commissions the leases state and committed capex, priced as a price reduction at their sum (−1); `cre-rent-cliff` — a tenant at 25% or more of rent whose lease ends before the closing or in the first two years of the hold, with the expiry profile by hold year (−1); `cre-condition-capex` — condition-report items the seller's capex schedule omits (−1, remediation at the estimate) or budgets below 90% of it (−1, the difference); and the shared `cre-pnl-trend` (0), `-margin-drift` (−1), `-expense-outpacing` (−1) and `cre-recent-run`. The T-066 rules stay first and unchanged.
- **Guardrail:** documents and arithmetic only; never an appraisal of the property.
- **Fixtures and acceptance:** `pactlab-demo-data/commercial-property/{USD,EUR,GBP}` — planted (a) the rent roll overstating two tenants' rent against their leases, (b) 41% of rent from one tenant whose lease ends in year one of the hold, (c) an NNN recovery shortfall in every one of the three statement years, (d) a PCA-flagged roof liability absent from the seller's capex schedule surface as cited drafts once (`apps/api/src/packs/commercial-property.acceptance.api.test.ts`).

**9. Hotels (hospitality)**

- Acquisitions of branded and independent hotels by hospitality funds, owner-operators and REITs.
- Evidence adapters: property-management-system (PMS) and STR benchmark reports, franchise and brand agreements, management contracts, occupancy, average daily rate (ADR) and revenue per available room (RevPAR) history, and food-and-beverage P&Ls.
- Finding types: deferred brand property-improvement-plan (PIP) capex, franchise encumbrance and termination windows, and demand seasonality or concentration.
- Valuation tweaks: RevPAR and gross-operating-profit (GOP) margin trends. PIP capex lands as remediation or price terms (−1 drag).
- What transfers: daily revenue history fits the metrics engine's period and cohort machinery; brand and management agreements run through contract review.


**9a. Hotels — activation amendment (T-067, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `HOTELS_OPERATING_HISTORY` (month, rooms_available, rooms_sold, adr, revpar, room_revenue, fb_revenue, gross_operating_profit → `hotels.operating_month`) and `HOTELS_STR_BENCHMARK` (month, occupancy, adr, revpar, comp_set_revpar → `hotels.benchmark_month`), one record per month each, alongside the billing import (revenue by channel). No guest data.
- **Finding rules (deterministic, versioned, drafts only):** `hotels-brand-pip` — the franchise's property improvement plan on change of ownership, priced as remediation at the estimate it states; `hotels-revpar-gap` — RevPAR trailing the competitive set, widening by two points or more to at least 5%; `hotels-channel-concentration` — the largest channel at 35% or more of the latest month's revenue, neutral; `hotels-seasonal-demand` — the two strongest months at 1.5× the weakest or more in the last twelve, neutral (a working-capital input); `hotels-management-termination-fee` — a management-contract fee to terminate on sale, cited, a drag the reviewer prices.
- **Valuation:** NOI ÷ cap rate (T-059) with a DCF of RevPAR and GOP-margin trends; the PIP reaches the bridge as a remediation cost or, if the reviewer chooses, an escrow.
- **Fixtures and acceptance:** `pactlab-demo-data/hotels/{USD,EUR,GBP}` — the five planted findings surface as cited drafts once, and the accepted PIP comes off the price in an NOI ÷ cap-rate run (`apps/api/src/packs/hotels.acceptance.api.test.ts`).
**9b. Hotels — franchise obligations, the PIP against the budget and comp-set performance against the claims amendment (T-166, ADR 0069, 2026-11-28)**

- **Import targets (CSV, ADR 0010):** `HOTELS_AGREEMENTS` (agreement_id, kind, counterparty, effective_on, expires_on, fee_rate, other_fee_rate, termination_fee → `hotels.agreement`), `HOTELS_PIP_SCHEDULE` (item_id, area, description, estimated_cost, due_on → `hotels.pip_item`) and `HOTELS_CAPEX_BUDGET` (fiscal_year, line, pip_ref, amount → `hotels.capex_line`), alongside the T-067 operating history and STR benchmark. The franchise agreement, management agreement and deck are documents.
- **Calculator (`hotels-operations-1`):** trailing occupancy, ADR and RevPAR, the RevPAR index from the STR report, monthly seasonality (strongest ÷ weakest month), the PIP estimate and its unfunded part, the franchise's remaining term and brand fees ÷ rooms revenue; the P&L years side by side with occupancy, ADR and RevPAR.
- **Finding rules (deterministic, versioned, drafts only, cited):** `hotels-performance-claims` — the deck's RevPAR index against the STR report, and occupancy, ADR and RevPAR against the operating history, VERIFIED (+1), CONTRADICTED (−1) or UNVERIFIED (0), in the claims register; `hotels-franchise-term` — a franchise ending before the closing or within five years after it without automatic renewal (−1), the agreement's own date governing, the liquidated damages stated; `hotels-pip-obligations` — a PIP item due within 12 months of the closing that the capex budget does not fund, or funds below 90% (−1, an escrow at the shortfall); `hotels-management-survival` — management-agreement terms that survive a sale (−1); `hotels-brand-fee-trend` — brand fees ÷ rooms revenue rising every year to 1.25× or more (−1); and the shared `hotels-pnl-trend` (0), `-margin-drift` (−1), `-expense-outpacing` (−1) and `hotels-recent-run`. The T-067 rules stay first and unchanged.
- **Guardrail:** documents, dates and arithmetic only; never a view on the flag's worth.
- **Fixtures and acceptance:** `pactlab-demo-data/hotels/{USD,EUR,GBP}` — planted (a) a PIP item due six months after close and unbudgeted, (b) the deck's RevPAR index of 112 against the STR report's 97, (c) the franchise ending three years after close with liquidated damages, (d) brand fees outgrowing rooms revenue across FY2021–FY2025 surface as cited drafts once (`apps/api/src/packs/hotels.acceptance.api.test.ts`).

**10. Small clinics (extends healthcare services)**

- PE roll-ups of physician, dental, veterinary and therapy clinics.
- Evidence adapters: provider contracts, patient volume, billing and revenue-cycle-management (RCM) reports, equipment schedules, and compliance records (HIPAA, Stark Law).
- Finding types: provider concentration, coding and billing risk, and aged equipment.
- Valuation tweaks: revenue per provider, and post-close provider retention risk.
- What transfers: pack 2's reimbursement and compliance finding types; provider concentration reuses key-person risk. Provider data follows rule 7: aggregates by default, named data gated, never sent to a model.


**10a. Small clinics — activation amendment (T-068, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `CLINICS_PATIENT_VOLUME` (month, site, provider_ref, visits, revenue → `clinics.volume_month`, one record per month, site and pseudonymous provider), `CLINICS_EQUIPMENT` (asset, site, acquired, useful_life_years, status → `clinics.equipment`) and `CLINICS_CODING_SUMMARY` (quarter, high_complexity_share, policy_benchmark → `clinics.coding_quarter`), alongside the billing import. No patient data; providers are pseudonymous references and appear in site aggregates only; nothing reaches a model (rule 7).
- **Finding rules (deterministic, versioned, drafts only):** `clinics-provider-carries-site` — one provider earning half or more of a site's revenue over the last twelve months (retention risk, never a ranking); `clinics-coding-above-policy` — every quarter's highest-complexity share above 1.5× the policy benchmark, cited to the coding policy; `clinics-equipment-past-life` — equipment in service past its useful life at the latest month, a remediation the reviewer prices. The healthcare rules for government concentration, the medical-director fee and the privacy assessment also run.
- **Valuation:** DCF; revenue per provider and retention are scenario inputs; equipment replacement reaches the bridge as a remediation cost.
- **Fixtures and acceptance:** `pactlab-demo-data/small-clinics/{USD,EUR,GBP}` — the three planted findings surface as cited drafts once, and the reviewer-priced replacement reaches a DCF run (`apps/api/src/packs/clinics.acceptance.api.test.ts`).
**10b. Small clinics — owner-operator, referrals and premises amendment (T-161, ADR 0052, 2026-11-26)**

- **The healthcare evidence, reused:** the T-160 targets (`HEALTHCARE_REMITTANCES`, `HEALTHCARE_CLINICIAN_COLLECTIONS`, `HEALTHCARE_CREDENTIALS`, `HEALTHCARE_PAYER_CONTRACTS`) and rules (practice claims, collections reconciliation and trend, payer-mix shift, credentialing, payer contracts, compliance evidence) apply by reference; the Practice tab opens for clinics pacts as it is. Clinician concentration is left to the owner-operator check.
- **Import targets (CSV, ADR 0010):** `CLINICS_SERVICE_LINES` (month, service_line, provider_ref, visits, collected, direct_cost → `clinics.service_line_month`, pseudonymous) and `CLINICS_REFERRALS` (month, referral_source, source_type, visits, new_patients → `clinics.referral_month`). The clinic lease is a document and a required intake input.
- **Calculator (`clinics-practice-1`):** the healthcare collections figures, then the largest service line's share, the highest service-line margin after direct costs and the largest referral source's share of visits.
- **Finding rules (deterministic, versioned, drafts only, cited):** `clinics-owner-dependence` — the selling owner (named by pseudonymous reference in a document) as the only provider of a service line (−1, HIGH for the highest-margin line), or carrying 30% or more of collections or visits with no succession or associate coverage on file (−1); `clinics-referral-concentration` — one source at 40% or more of visits, self-referrals aside (−1); `clinics-premises` — the lease ending within 24 months of the stated closing (else the analysis date) with no renewal option (−1, relocation or renegotiation risk the reviewer prices), assignment needing consent or barred (0, a closing condition); and the shared multi-year P&L rules `clinics-pnl-trend` (0), `-margin-drift` (−1) and `-expense-outpacing` (−1), key expenses supplies, laboratory fees, clinical staff and occupancy. The T-068 rules stay first and unchanged.
- **Guardrail:** documents, dates and arithmetic only; never clinical or legal judgment.
- **Fixtures and acceptance:** `pactlab-demo-data/small-clinics/{USD,EUR,GBP}` — planted (a) 58% of visits from one referral source, (b) the lease expiring 14 months after close with no renewal option, (c) the selling owner as the sole provider of the highest-margin service line, (d) supplies outpacing revenue across FY2023–FY2025 surface as cited drafts once (`apps/api/src/packs/clinics.acceptance.api.test.ts`).

**10c. Small clinics — the dental practice variant (T-210, ADR 0082, 2026-12-01)**

- **Selection:** a pack module, `DENTAL` (ADR 0078 mechanism), offered on `SMALL_CLINICS` pacts only and switched on per pact (at creation or on Sources). Off, a clinics pact is unchanged. On, the clinics imports, rules, P&L trend and history run as they are, and the variant adds its own.
- **Import targets (CSV, ADR 0042):** `DENTAL_PRODUCTION` (month, site, provider_ref, provider_role owner | associate | hygienist, gross_production, clinical_days → `dental.production_month`, pseudonymous), `DENTAL_COLLECTIONS` (month, payer, payer_class ppo | fee_for_service | medicaid | other, gross_production, adjustments, collected → `dental.collections_month`), `DENTAL_PATIENT_BASE` (month, site, active_patients seen within 18 months, new_patients, recall_due, recall_kept, hygiene_visits, reappointed, operatories → `dental.patient_month`, aggregates), `DENTAL_ASSOCIATES` (provider_ref, role, site, started_on, retention_instrument, instrument_ends_on → `dental.associate`; never pay terms), `DENTAL_COMPLIANCE` (provider_ref, state, malpractice_cover, malpractice_ends_on, board_actions none | public_action | pending, board_checked_on → `dental.dentist_compliance`), and the shared two-entity structure evidence (`packs/structure.ts`; the law-firm pack reads it too since T-210c): `STRUCTURE_OWNERSHIP_REGIME` (state, regulator, lay_ownership, licensed_only kinds, fee_splitting, source — as counsel states it → `structure.regime`) and `STRUCTURE_REGISTER` (item_ref, item, kind, held_by management | licensed, state, fee_basis, term_ends_on, annual_amount, headcount (a count), notes → `structure.item`).
- **Expected documents:** the services agreement between the entities, counsel's ownership-rules memo, malpractice certificates and dental board lookups (document categories `SERVICES_AGREEMENT`, `OWNERSHIP_MEMO`, `MALPRACTICE_CERTIFICATE`, `BOARD_LOOKUP`).
- **Calculator (`clinics-practice-1`, dental section `dental-1`):** gross production and the owner, associate and hygiene shares; the largest associate's share; production per clinical day and per operatory; collections ÷ gross production, the write-off and adjustment rate, PPO, fee-for-service and Medicaid shares and the largest PPO fee schedule's share; active patients, new patients per month, hygiene recall and reappointment rates; lab fees and supplies ÷ production (from the P&L); items each side of the structure holds. History by year (`pack-history-1`) for every driver, beside the P&L, each figure labelled with its fiscal year.
- **Finding rules (deterministic, versioned, drafts only, cited):** `dental-writeoff-trend` — adjustments ÷ gross production rising every year, 2 points or more first to last (−1); `dental-recall-trend` — recall rate falling every year, 3 points or more (−1); `dental-active-patients-trend` — active patients falling every year, 5% or more (−1); `dental-fee-schedule-concentration` — one PPO plan at 35% or more of trailing collections (−1, HIGH at 50%); `dental-associate-concentration` — one associate at 30% or more of trailing production with no retention instrument in force past twelve months (−1, HIGH at 40%); `dental-compliance` — no malpractice cover in force (−1), a public or pending board action (−1), a dentist with no record (0); `structure-across-the-line` — an item counsel's regime reserves to the licensed entity held by the services company (−1); `structure-fee-basis` — a services fee measured on collections or profit where fee splitting is prohibited or restricted (−1); `structure-evidence-gaps` — a state with no regime on file, or no services agreement (0). Trend findings name every year's figure and cite rows from every year they read.
- **Guardrail:** what a state's law requires is never inferred; the regime register states it with its source, and a state without one is a gap. Documents, registers, dates and arithmetic only.
- **Fixtures and acceptance:** the calculation suite runs Harborview Dental Partners (synthetic, three sites, FY2022–FY2025 and nine months of 2026) with planted (a) write-offs creeping up 30% → 39% while production grows, (b) one associate at ~45% of production with no retention instrument, (c) hygiene recall falling 78% → 66%; each surfaces once with citations and nothing else drafts (`packages/calculations/src/packs/clinics/dental.test.ts`). The public demo-data variant and the API acceptance run are T-210b.

**11. Hospitals (extends healthcare services)**

- Acquisitions of acute-care and specialty hospitals by health systems and healthcare private equity.
- Evidence adapters: payer mix, census and average daily census (ADC), Medicare cost reports, licensure and accreditation records, and malpractice history.
- Finding types: payer concentration, licensure or accreditation gaps, and key-physician dependence.
- Valuation tweaks: payer-mix-adjusted EBITDA, and regulatory capital expenditure.
- What transfers: pack 2's reimbursement and regulatory finding types; key-physician dependence reuses key-person risk under rule 7.


**11a. Hospitals — activation amendment (T-069, 2026-10-25)**

- **Import targets (CSV, ADR 0010):** `HOSPITALS_CENSUS` (month, service_line, admissions, patient_days, average_daily_census → `hospitals.census_month`, one record per month and service line) and `HOSPITALS_PAYER_MIX` (month, payer, gross_charges, net_revenue → `hospitals.payer_month`, one record per month and payer), alongside the billing import. Aggregates only; no patient data; physician dependence is read only from aggregate staffing documents; nothing reaches a model (rule 7).
- **Finding rules (deterministic, versioned, drafts only):** `hospitals-payer-concentration` — one payer at 40% or more of the latest month's net revenue in the payer mix, neutral (a payer-mix sensitivity); `hospitals-accreditation-transfer` — accreditation that does not transfer on a change of ownership, cited, a closing condition; `hospitals-physician-dependence` — a stated share of a service line's procedures carried by a few physicians, cited, a drag the reviewer prices; `hospitals-regulatory-capex` — committed regulatory capital expenditure, priced as remediation at the amount the cost report states. The healthcare rules for the medical-director fee and the privacy assessment also run.
- **Valuation:** a new method through the T-057 interface, `PAYER_MIX_EBITDA` — enterprise value = (reported EBITDA + Σ net revenue × payer share × expected rate change) × multiple, with full flow-through of rate changes to EBITDA; payer shares may not exceed 100% in total and rate changes are bounded at ±100%; sensitivity on EBITDA and the multiple. DCF alongside. Regulatory capex reaches the bridge as a remediation cost.
- **Fixtures and acceptance:** `pactlab-demo-data/hospitals/{USD,EUR,GBP}` — the four planted findings surface as cited drafts once, and the accepted capex comes off the price in a payer-mix-adjusted EBITDA run (`apps/api/src/packs/hospitals.acceptance.api.test.ts`).
**11b. Hospitals — cost reports, payer contracts, plant and medical staff amendment (T-162, ADR 0067, 2026-11-27)**

- **The healthcare registers, reused:** the T-160 targets `HEALTHCARE_PROVIDER_ROSTER`, `HEALTHCARE_CREDENTIALS` (gaining an optional `department`, and the kind `hospital_privileges`) and `HEALTHCARE_PAYER_CONTRACTS` (gaining an optional `rate_basis`) apply by reference; healthcare and clinics are unchanged.
- **Import targets (CSV, ADR 0010):** `HOSPITALS_COST_REPORT` (fiscal_year, period_end, beds, bed_days_available, patient_days, medicare_days, medicaid_days, total_costs, net_patient_revenue → `hospitals.cost_report_year`) and `HOSPITALS_CAPEX` (fiscal_year, category, amount → `hospitals.capex_year`). Document categories: filed cost report, property or facility condition assessment, quality reporting.
- **Calculator (`hospitals-operations-1`):** occupancy, Medicare and Medicaid shares of patient days and cost per patient day from the latest cost report, trailing admissions (with five years of census history), the largest payer's share, material contracts ending within a year, credentials lapsed, departments lapsing together and the latest capex ÷ revenue.
- **Finding rules (deterministic, versioned, drafts only, cited):** `hospitals-cost-report-claims` — the deck's occupancy and payer-mix shares VERIFIED (+1), CONTRADICTED (−1) or UNVERIFIED (0) against the cost report, in the claims register; `hospitals-cost-report-reconciliation` — filed total costs against the P&L beyond 2% (−1); `hospitals-payer-contracts` — a material payer's agreement (10%+ of net revenue) ending before or within 12 months of the stated closing without renewal (−1), rate basis stated; a material payer with no agreement (0); `hospitals-medical-staff` — a department whose physicians' privileges lapse on one date (−1), other lapses and roster gaps (0); `hospitals-capex-trend` — capex ÷ revenue falling every year to 75% of its first year or less against a modern-plant claim (−1, priced at the condition assessment's deferred amount), without one (0); `hospitals-quality-claims` — published ratings the deck claims against the reports supplied (+1/−1/0); and the shared `hospitals-pnl-trend` (0), `-margin-drift` (−1), `-expense-outpacing` (−1), `hospitals-admissions-trend` (−1) and `hospitals-recent-run`. The T-069 rules stay first and unchanged.
- **Guardrail:** documents and dates only; never a survey prediction or a view on the quality of care.
- **Fixtures and acceptance:** `pactlab-demo-data/hospitals/{USD,EUR,GBP}` — planted (a) the largest payer's agreement expiring seven months after close, (b) cost-report occupancy contradicting the deck, (c) the capex ratio falling across FY2021–FY2025 while the deck claims a modern plant, (d) one department's physicians sharing a lapsed privilege-renewal date surface as cited drafts once (`apps/api/src/packs/hospitals.acceptance.api.test.ts`).

**12. Venture Raise (founder-side; T-083, 2026-10-25)**

- **The seat is flipped.** The Pactlab user is a founder raising pre-seed, seed or Series A money; investors (angels, incubators and accelerators, venture funds) are the counterparty. A Venture Raise pact is an ordinary pact whose seller type is `VENTURE_RAISE` (Kumar's decision: the pack is still the seller's company type). Phases (T-071) apply unchanged: Pre is the readiness screen, Diligence the claims register and investor questions, Post the reporting and milestones the money was raised on.
- **The round and competing offers.** `venture_raise_settings` holds the round (type, currency, the founder's ask, raise amount, post-money pool target, optional sector). Several investors may bid: each bid is a `venture_offers` row (investor organization, counterparty type, status, pre-money, amount, pool target, liquidation multiple and participation, board seats, pro-rata, MFN). `GET …/venture/offers/compare` runs every offer through the round model side by side — mechanics only, no ranking and no recommendation.
- **Import targets (CSV, ADR 0010):** `VENTURE_CAP_TABLE` (one row per security, Carta/Pulley-like; holders are pseudonymous references and a holder type) and `VENTURE_FINANCIALS` (month, cash balance, net burn), alongside the billing import. Corporate records, agreements, SAFEs and term sheets are documents; GitHub and Jira read as for any software target.
- **Round model (`@pactlab/calculations` `venture/round.ts`, deterministic, decimal-only):** fully diluted pre-money including the pool increase and converting instruments; each SAFE or note converts at the lower of cap ÷ pre-money shares and the round price less its discount; an MFN SAFE takes the best later cap and discount; note interest is not modelled; the pool shuffle's cost to the founders is stated in shares and in points against the same round with no pool increase; liquidation preference is described against the 1x non-participating baseline. Valuation method `ROUND_PRE_MONEY`: enterprise value is the founder's ask, and accepted findings adjust it on the bridge to where the round realistically lands.
- **Finding rules (drafts only, cited):** −1 `venture-deck-metric` (deck ARR or MRR more than 2% from billing; a CONTRADICTED claim), `venture-ip-assignment` (a contractor agreement without an assignment), `venture-cap-table-record` (issued shares against the corporate record), `venture-safe-stack` (an understated SAFE total or a triggered MFN), `venture-runway-short` (cash ÷ three-month burn two or more months below the deck; a CONTRADICTED claim), `venture-missing-83b`, `venture-undisclosed-concentration`; +1 confirmed value, founder-confidential: deck metric ties within 0.5% (a VERIFIED claim), cap table reconciles, IP chain complete; 0 `venture-term-variance` (a preference other than 1x non-participating; board composition). Rule proposals may carry a claim: the pack-rule runner records it in the claims register (origin `PACK_RULE`), linked to the finding and its evidence.
- **Readiness** is a checklist per counterparty type (angels light, incubators the program list, venture funds the institutional pass), defaulting to the most demanding active offer.
- **The investor view** (`GET …/venture/investor-view?offerId=`) is the only outward surface: company and round basics, that investor's own terms, VERIFIED claims, billed revenue, the cap table by holder type and the data room as the checklist sees it. It never carries a finding of any direction, an unverified or contradicted claim, another investor's bid, or cash and runway; every read is audited.
- **Fixtures and acceptance:** `pactlab-demo-data/venture-raise/{USD,EUR,GBP}` (Loopwise, a fictional seed-stage SaaS) — six planted findings surface once, deck metrics become contradicted claims, two competing offers compare with the pool shuffle stated, readiness differs by investor type and the investor view carries nothing confidential (`apps/api/src/packs/venture.acceptance.api.test.ts`).

**13. Multifamily syndication (sponsor-side; T-106, ADR 0040)**

- **The deal.** A sponsor buys a large multifamily property and raises the equity from accredited investors. One pact, two walled directions: the acquisition side (sponsor ↔ seller) uses the Multifamily pack unchanged; the offering side (sponsor ↔ investors) diligences the sponsor and the offering. The seller never sees the raise; investors never see the acquisition negotiation. The sponsor opens a buyer-led pact; the pack is the seller's company type, `MULTIFAMILY_SYNDICATION`.
- **By reference.** Multifamily's import targets, metrics (`multifamily-metrics-1`), rules and methods (`NOI_CAP_RATE`, DCF) apply through the registry, never copied.
- **Import target (CSV, ADR 0010):** `SYNDICATION_TRACK_RECORD` (deal, units, acquired_on, exited_on, status, projected and actual IRR and multiple → `syndication.prior_deal`). Deals, not people; blank actuals stay blank.
- **Offering documents** (intake categories offered by this pack only): the PPM, the operating agreement and the investor deck. `offering.extract@1` proposes fees, the preferred return, promote tiers and claims, each with an exact quote; code keeps an item only if the quote is on the page and every figure is in the quote; the sponsor confirms each. Only confirmed items feed the math; the operating agreement governs.
- **Waterfall** (`syndication-waterfall-1`, deterministic, decimal-only): fees first, interest-only debt, a European waterfall with IRR hurdles; LP IRR, equity multiple and cash-on-cash on downside, base and upside NOI paths, each labelled as a scenario computed from stated assumptions, never a promise.
- **Finding rules (drafts only, cited, direction 0 — offering defects never change the property price):** `syndication-track-record-thin`; and the offering checks (`syndication-offering-1`): stated IRR, multiple or cash-on-cash against the recompute; a track-record claim with no actuals behind it; occupancy against the rent roll; an operating-agreement fee missing from or different in the PPM; the PPM's pref or splits against the agreement's. Each claim lands in the claims register (origin `PACK_RULE`) as VERIFIED, CONTRADICTED or UNVERIFIED.
- **Guardrail.** Diligence support only: not legal advice, no accreditation determination, no securities-offering or broker-dealer function.
- **Investors (PR 2):** a guest role `INVESTOR`, one seat per investor firm, invisible to each other; accreditation status tracked (Pactlab verifies nothing; a specialist's link and evidence pointer); a published, frozen investor view from an allow-list; investor return scenarios after pref and promote.
- **Fixtures and acceptance:** `pactlab-demo-data/multifamily-syndication/{USD,EUR,GBP}` (Ashgrove Residential, Briarwood Commons, 204 units) — the four Multifamily findings and planted defects (a) a projected IRR inconsistent with the recomputed waterfall, (b) a prior-deal claim with no actuals, (c) an operating-agreement fee missing from the PPM surface as cited drafts once (`apps/api/src/packs/multifamily-syndication.acceptance.api.test.ts`); defect (d), a property finding left unpublished to investors, arrives with the investor view.

**14. Music rights (buyer-side; T-140, ADR 0041)**

- **The deal.** A buyer (fund, catalog acquirer, label) acquires music publishing or master recording rights from a seller (artist, estate, publisher, label or prior fund), who is a target contributor. Company type `MUSIC_RIGHTS`, slug `music-rights`.
- **Import targets (CSV, ADR 0010):** `MUSIC_WORKS` (→ `music.work`), `MUSIC_SPLITS` (→ `music.split`, pseudonymous writer references only), `MUSIC_TITLE_CHAIN` (→ `music.grant`: registrations, assignments, licences, administration, work for hire, with execution, publication and copyright-secured dates) and `MUSIC_ROYALTY_STATEMENTS` (→ `music.royalty_line`: net income by work, period and source), alongside billing (direct licence invoices).
- **Rights documents** (intake categories offered by this pack only): royalty statements, split sheets, publishing and administration agreements, Copyright Office records and lien searches. `music.extract@1` proposes register entries, each with an exact quote; code keeps an entry only if the quote is on the page and its figure (and the year of its date) is in the quote; a person confirms each. Only confirmed entries feed the math; one an import already holds is corroboration, never counted twice.
- **Income model** (`music-catalog-1`, `music-royalties-1`, deterministic, decimal-only): trailing and prior-year income by work, source and catalog-age band; the decay-adjusted income reduces each band by its decline and never adds growth. A missing statement period is a gap finding, never an estimate.
- **Termination exposure:** §203 and §304(c) windows from the grant dates; income behind grants terminable inside the hold (a stated hold, else 10 years) is quantified separately, at the grantor's split-sheet share, and priced as its own line on the bridge. Conventions returned with every result; notice validity is for counsel.
- **Finding rules (drafts only, cited):** chain-of-title gap, split mismatch, termination exposure, recoupment mismatch (priced at the undisclosed balance) and undisclosed encumbrance (an indemnity) are −1; income concentration, royalty leakage and a missing statement period are 0; verified growth is +1 confirmed value.
- **Valuation:** a royalty multiple on the trailing, decay-adjusted net income through the core ARR-multiple engine, named by the pack (`methodLabels`). Cushions go to the confirmed-value ledger only.
- **Guardrail.** Diligence support only: not legal advice; no determination that title is good or that a termination notice is valid.
- **Fixtures and acceptance:** `pactlab-demo-data/music-rights/{USD,EUR,GBP}` (Fairlight Songs, 120 works) — planted (a) a hit with no assignment, (b) termination windows inside the hold on about 30% of trailing income, (c) splits totalling 105%, (d) an unrecouped advance the summary omits surface as cited drafts once, the termination exposure and the advance reach the bridge, and confirmed document entries never duplicate a finding (`apps/api/src/packs/music-rights.acceptance.api.test.ts`).

**15. Energy generation & rights (buyer-side; T-142, ADR 0043)**

- **The deal.** A buyer acquires energy assets — power plants (coal, gas, renewables), energy businesses, and oil & gas mineral, royalty and working interests — from a seller (utility, IPP, E&P company or mineral owners), who is a target contributor. Company type `ENERGY_GENERATION`, slug `energy-generation`. Two evidence families share one title and liability core.
- **Import targets (CSV, ADR 0010):** `ENERGY_PLANTS` (→ `energy.plant`), `ENERGY_INTERESTS` (→ `energy.interest`, with the division-order decimal), `ENERGY_LEASES` (→ `energy.lease`, pseudonymous lessors), `ENERGY_PRODUCTION` (→ `energy.production`) and `ENERGY_LIABILITIES` (→ `energy.liability`, the seller's booked figures), alongside billing (power sales).
- **Documents** (intake categories offered by this pack only): title opinions, oil and gas leases, division orders, reserve reports, power purchase agreements, environmental reports and permits. `energy.extract@1` proposes reserves by category, their discounted values, the decline the report assumes and liability estimates, each with an exact quote; code keeps an entry only if the quote is on the page and its figure is in the quote; a person confirms each.
- **Models** (`energy-assets-1`, deterministic, decimal-only): production and decline (BOE, year on year) against the report's assumption; reserves only as the third-party report states them; division-order NRI recomputed from the lease royalty chain; acreage not held by production expiring inside the hold (stated, else 5 years); liability estimates against the seller's schedule; contract coverage and PPA expiry for the plants.
- **Finding rules (drafts only, cited):** unbooked environmental liability (−1, remediation cost), ARO shortfall (−1, escrow), decline mismatch (−1), lease expiry (−1, the exposed share), royalty decimal error (−1 overpaid / 0 underpaid), PPA cliff (0), title defect (−1, cure period or holdback), compliance capex gap (−1, remediation cost), reserve report missing (0).
- **Valuation:** a reserve-based DCF (core DCF) for interests and $/kW of capacity (core multiple engine) plus contract coverage for plants, named by the pack. Cushions go to the confirmed-value ledger only.
- **Guardrail.** Diligence support only: not legal, engineering or regulatory advice; no title determination; no certified reserves. A missing report is an explicit gap finding.
- **Fixtures and acceptance:** `pactlab-demo-data/energy-generation/{USD,EUR,GBP}` (Cinder Ridge Energy, one coal plant and 20 interests) — planted (a) an ash-pond remediation estimate absent from the liability schedule, (b) an ARO underfunded by 40%, (c) 25% of acreage not held by production expiring within 18 months, (d) a division-order decimal error surface as cited drafts once, and the remediation cost and the ARO escrow reach the bridge (`apps/api/src/packs/energy-generation.acceptance.api.test.ts`).

**15a. Energy — the securitization lens (T-217, lens `energy.abs`, ADR 0043 addendum, ADR 0083)**

- **When.** A pact whose interests are sold into, or valued against, an asset-backed securitization of their PDP reserves. A lens of the energy pack, off by default; off, the pack is unchanged.
- **Import targets (CSV, ADR 0010):** `ENERGY_ABS_STRUCTURE` (→ `energy.abs_structure`: the structure's stated terms, one row per structure) and `ENERGY_HEDGES` (→ `energy.hedge`: hedge confirmations); optional `field` and `basin` on the interest register. Document categories: securitization term sheet, hedge confirmation.
- **Finding rules (drafts only, cited, `energy-abs-1`):** ineligible (PDNP/PUD) collateral in the pool (−1); advance rate above 70% of the report's PDP value (−1; at or below, 0 with the rate; no PDP value, a gap); debt-service coverage below the stated minimum or 1.25× (−1; no debt service, a gap); a field, operator or basin above its stated limit or the pack's (−1; silence a gap); hedge cover or tenor short of the requirement (−1; no hedge evidence, a gap). With the lens on, the decline-mismatch, ARO-shortfall and reserve-report-missing findings name the securitization consequence on pooled interests (cross-references, never duplicates).
- **Exit comparison:** the structure's proceeds (note amount less stated fees and retained interest) beside each scenario's latest enterprise value on the Assets tab, each traced to its source; never a valuation opinion, never in the bridge.
- **Guardrail.** No rating-agency modelling, no rating prediction, no projection.
- **Acceptance:** `apps/api/src/packs/energy-abs.acceptance.api.test.ts` (planted PUD in the pool, notes at 80% of PDP value, no hedge evidence; the lens off again is silent).

**16. Startup equity SPV (organizer-side; T-141, ADR 0044)**

- **The deal.** An organizer pools investors into one vehicle that takes one line on a startup's cap table for one round. One pact, three parties, two walled directions: the organizer (the pact's own side) diligences the round and runs the vehicle; the startup (a target contributor) sees the vehicle as one investor and never the investor list; investors are seated as guests (deal role `INVESTOR`) and see only their own seat and the published investor view. Company type `STARTUP_SPV`, slug `startup-spv`.
- **By reference.** Venture Raise's import targets (billing, `VENTURE_CAP_TABLE`, `VENTURE_FINANCIALS`) apply through the registry. Intake categories offered by this pack only: round summary or deck, SAFE or convertible note, SPV operating agreement, SPV investor summary, side letter, Form D.
- **Deterministic reads.** Each document is recognised by its heading and each figure read from one sentence, cited and verified on the page; no model; what no sentence states is absent.
- **Round math** (`spv-round-check-1`): SAFE and note conversions with caps, discounts and MFN; new shares × price against the round size; price × pre-round shares against the pre-money; the recomputed post-round share count against the stated one; pro-rata per instrument. **Vehicle economics** (`spv-economics-1`): fee load and carry from the operating agreement against the investor summary; net-of-fees return scenarios on stated exit paths, labelled scenarios, never promises.
- **Finding rules (drafts only, cited):** −1 cap-table mismatch, round-size mismatch, contradicted pre-money, instrument terms that contradict the summary, contradicted round claims, fee or carry mismatch; 0 an undisclosed side letter, an accreditation gap in a 506(c) vehicle (run over the seats), no Form D evidence, and unverified claims (a gap); +1 verified claims. Claims land in the claims register (origin `PACK_RULE`) as VERIFIED, CONTRADICTED or UNVERIFIED.
- **Investor seats and the investor view.** `pact_investors` (commitment, tracked accreditation: a specialist's link and evidence pointer; Pactlab verifies nothing); `investor_view_versions` (versioned, frozen, allow-listed sections only by a database CHECK; the deal lead publishes). Restrictive RLS keeps every evidence, document and upload row of the pact from investors.
- **Guardrail.** Diligence support only: not legal advice; no securities-offering, broker-dealer or investment-adviser function; no accreditation determination.
- **Fixtures and acceptance:** `pactlab-demo-data/startup-spv/{USD,EUR,GBP}` (Halyard Syndicate → Lumen Labs seed round) — planted (a) the cap table off by the SAFE conversion, (b) carry 20% vs 15%, (c) an undisclosed side letter waiving one investor's fee, (d) one 506(c) investor only self-certified surface as cited drafts once, and the wall tests prove the unpublished stays unpublished (`apps/api/src/packs/startup-spv.acceptance.api.test.ts`).

**17. Law firm (PE platform deals; T-209, ADR 0081)**

- **The deal.** A PE platform buys a law practice. Most states bar nonlawyer ownership, so the deal runs through an MSO (owns everything except the practice) beside a lawyer-owned professional entity, joined by a management services agreement. Company type `LAW_FIRM`, slug `law-firm`, cluster `services`; not yet released.
- **Import targets (CSV, ADR 0010):** `LAW_OFFICES`, the shared `STRUCTURE_OWNERSHIP_REGIME` and `STRUCTURE_REGISTER` (T-210c, ADR 0082; `LAW_ENTITY_MAP` is no longer offered, and pacts that imported it read it until the register is imported), `LAW_MATTER_BILLING`, `LAW_AGEING`, `LAW_PANEL_RATES`, `LAW_PARTNERS` (pseudonymous), `LAW_CONFLICTS`, `LAW_TRUST_RECONCILIATIONS`, beside billing and the P&L. Documents: the MSA, the malpractice policy and bar standing records.
- **Calculator (`law-practice-1`):** trailing fees, realization, collection, contingency share, the largest carrier panel and the top two originators' shares, WIP over 90 days, offices in states where counsel's regime bars lay ownership, items the MSO holds that the regime reserves to the practice, open adverse conflicts and trust months not reconciled; fees, realization and collection by year beside the P&L.
- **Finding rules (drafts only, cited):** the structure record (0, each side's items with headcounts and annual amounts, the offices and each state's regime as counsel states it) and the shared `structure-across-the-line`, `structure-fee-basis` (−1) and `structure-evidence-gaps` (0), read against counsel's regime register, never a regime recorded in code; the MSA's short-notice termination (−1); realization falling every year, titled when fees grew over the same years (−1), collection falling (−1), ageing drift (−1, priced), fee mix (0), carrier panel concentration (−1) and panel rates cut (−1) or flat (0); origination concentration (−1) and retention resting on a non-compete or nothing (−1, structural: covenants are largely unenforceable against lawyers); open adverse conflicts (−1); trust reconciliation gaps (0, a noted gap, never a clean pass), no malpractice tail (0), bar status and public discipline (0, −1 suspended); and the shared P&L rules.
- **Guardrail.** Rows, documents and arithmetic only; never a conclusion that a structure complies, a covenant holds or a conflict can be waived.
- **Fixtures and acceptance:** `pactlab-demo-data/law-firm/{USD,EUR,GBP}` (Marlowe Ashby) — planted (a) fees growing while realization falls every year, (b) the top two originators over half the work, both over 60, held only by non-competes, (c) a trust account reconciliation gap, surface as cited drafts once (`apps/api/src/packs/law-firm.acceptance.api.test.ts`).

### Pack framework (ADR 0009, ADR 0010)

- **Pack = the seller's company type.** A registry (`packages/domain/src/packs`) gives each pack its import targets, metric calculator, finding rules and valuation methods. Code reads registry entries and never branches on the pack.
- **Import targets.** CSV targets share the billing pipeline (upload, malware scan, confirmed mapping, idempotent import, cited rows). Each target declares its people-data class; named, contact, identity and compensation columns are refused.
- **Metric calculators** are versioned, deterministic and decimal-only; the SaaS metrics engine is the software pack's calculator.
- **Finding rules** are versioned and deterministic. They propose DRAFT findings citing evidence (a git commit only when the evidence is code), with a valuation direction; a named reviewer decides.
- **Valuation methods** register through one interface (ARR multiple and DCF today); pack methods such as NOI ÷ capitalization rate plug in without changing the engine.

### Sequencing and guardrails

- **Order:** fintech first after the baseline, then healthcare, telecom/media, IT & professional services, pharma/biotech, and e-commerce/DTC, in the rank order above. The extension packs follow in their rank order: multifamily, commercial property, hotels, small clinics, hospitals (ADR 0008). A design partner pulling a lower-ranked pack forward requires an ADR re-sequencing the queue.
- **No forking:** a pack that appears to require a change to the findings→valuation core, the reviewer workflow, or the deterministic-calculation rule is mis-scoped — the core gap gets fixed in the core for every pack, or the pack waits.
- **Activation bar:** amended by ADR 0009 (2026-10-22) — packs are built now, framework first. Each pack still gets its own spec amendment covering adapters, finding types, valuation tweaks, fixtures, and acceptance journeys before build starts.
- **Baseline protection:** pack work must not delay, reshape, or add abstraction for the baseline modules. Premature pack abstraction in baseline code is a reject in review.

---

## 20. Claude Code operating contract

Use this section as repository-level working instructions. Place a concise version in the eventual root `CLAUDE.md` and keep this specification linked from it.

### Before changing code

1. Read the relevant module, tests, contracts and architecture decision records.
2. Restate the requested outcome and list files expected to change.
3. Identify authorization, tenancy, evidence-lineage and migration effects.
4. Prefer the smallest vertical slice that produces a testable user outcome.
5. Ask before changing a settled architecture decision or adding a paid dependency.

### While implementing

- Keep business logic in domain/application services, not controllers or React components.
- Validate all inputs with shared schemas.
- Never weaken RLS, role checks, audit logging or citation requirements to make a test pass.
- Never invent a provider endpoint, SDK method, plan limit or legal rule. Verify against installed types and current official documentation.
- Do not expose raw secrets, tokens, document text or customer payloads in logs, fixtures or error messages.
- Use adapters for Auth0, Anthropic, storage, VDRs, CRMs, scanners and billing providers.
- Add ADRs for irreversible or cross-cutting decisions.
- Keep migrations backward-compatible across a rolling deployment.
- Use synthetic fixtures only; never copy production or client data.
- Keep AI prompts versioned and test them like code.

### Before marking work complete

Run the repository's formatter, linter, type-checker, unit tests and affected integration/end-to-end tests. Inspect the diff, verify generated clients and migrations are committed, and report exactly what passed or failed. Do not claim completion while a background job, deploy or test is still running.

### Preferred task format for Claude Code

```text
Outcome: one observable user result.
Scope: modules and routes allowed to change.
Constraints: tenancy, evidence, security and integration rules.
Acceptance: executable tests plus the expected UI/API behavior.
Out of scope: adjacent features not requested.
```

### Initial repository commands

```bash
corepack enable
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm seed
pnpm test:fixtures
pnpm dev
```

The repository must provide these scripts at the root. Environment configuration is schema-validated at startup. Commit an `.env.example` containing variable names and explanations only, never values.

---

## 21. Architecture decisions to record

Create one ADR per item when the repository begins:

- Modular monolith before microservices.
- PostgreSQL as relational source of truth.
- Shared database with RLS, plus future bridge/silo option.
- Evidence graph stored as relational edges.
- Auth0 behind an internal identity adapter.
- REST/OpenAPI for product APIs.
- BullMQ for durable jobs.
- Ephemeral Fargate scanning plane.
- Anthropic Claude behind an internal AI gateway.
- Deterministic valuation and metrics engines.
- AWS as the default deployment environment.

Each ADR records context, decision, consequences, rejected alternatives and a trigger for reconsideration.

---

## 22. Product name and website recommendation

### Selected name: Pactlab

**Meaning:** Latin for pact/covenant  
**Tagline:** Every deal is a pact. Make it an honest one.  
**Primary domain:** `pactlab.ai`

Pactlab reflects the product's premise: every acquisition is a pact between buyer and seller, and that pact should be grounded in verified evidence. The name is broad enough to extend from diligence into valuation, deal terms and integration without sounding like a document room or scanner.

### Ranked alternatives

| Rank | Name | Proposed websites | Rationale |
|---:|---|---|---|
| 1 | Pactlab | `pactlab.ai` | Pact/covenant |
| 2 | Duevia | `duevia.ai`, `.com` | Path through diligence |
| 3 | Diligra | `diligra.ai`, `.com` | Diligence intelligence |
| 4 | PriceDue | `pricedue.ai`, `.com` | Risks priced into deal |
| 5 | Acqbase | `acqbase.ai`, `.com` | Acquisition evidence base |
| 6 | Dealytiq | `dealytiq.ai`, `.com` | Deal analytics signal |

Pactlab is the selected working name; the remaining five are retained as alternatives. Before launch:

1. Check live registrar availability for the exact lowercase `.com` and `.ai` forms.
2. Run trademark searches in planned operating markets and relevant software/service classes.
3. Check corporate registries, app stores and major social handles.
4. Test pronunciation over a phone call and spelling after one hearing.
5. Avoid hyphens, plural variants and a brand that depends on capital letters.
6. Acquire the `.com` even if `.ai` is the primary address, when commercially reasonable.


---

## 23. Commercial and product boundaries

The platform should charge for proprietary decision workflow and enterprise trust, not mark up commodity storage or scanning. Track usage internally by connected source, document pages processed, scan minutes and AI spend, but do not build billing in-house. Integrate a billing provider after design-partner packaging is validated.

Do not expose a numerical “AI confidence” as certainty. Confidence is one signal beside evidence quality, freshness, reviewer state and materiality. The product must make disagreement visible rather than blend competing sources into a false single answer.

Exports must distinguish:

- Source evidence.
- Deterministic calculations.
- Model-generated drafts.
- Human-reviewed findings.
- Approved deal assumptions and terms.

This distinction is part of the product contract and must remain visible in UI, API and exported decision packs.

---

## 24. Version and dependency policy

At repository initialization, select current stable long-term-support releases that are mutually supported. Pin exact versions in the lockfile. Do not write version numbers into domain code or this architecture contract because the implementation date may change the safe choice.

A new dependency is accepted only when it:

- Solves a requirement not adequately covered by the standard library or selected stack.
- Has an active maintenance and security posture.
- Does not duplicate an existing package.
- Has acceptable license and bundle/runtime impact.
- Is wrapped when it represents a replaceable vendor capability.

Use Renovate or Dependabot for grouped, reviewable upgrades. Security patches can bypass the normal cadence but never bypass tests.

### Runtime configuration

Validate configuration through a single typed package. Separate public web settings from server secrets. Required configuration families are:

```text
APP_*                 environment and public origins
DATABASE_*            PostgreSQL connection and pool
REDIS_*               BullMQ connection
AUTH0_*               identity tenant and audience
AWS_*                 region, buckets, KMS and task definitions
ANTHROPIC_*           API access and model aliases
SENTRY_*              error reporting
OTEL_*                tracing exporters
CONNECTOR_*           provider-specific non-secret settings
```

Production startup fails closed when a required value is absent. Secret values live in the environment's managed secret store and must never enter source control.

---

## 25. Reporting and exports

The first decision-pack export contains:

1. Deal context and review status.
2. Executive risk summary.
3. SaaS KPI definitions and reconciliation.
4. Technology and contract findings.
5. Valuation scenarios and purchase-price bridge.
6. Proposed deal terms and integration actions.
7. Evidence appendix with resolvable citations.
8. Methodology, data freshness and unresolved limitations.
9. Approval history.

Generate exports asynchronously from immutable snapshots. Stamp each export with deal, scenario version, evidence cutoff, generated time and checksum. Apply watermarking and user/deal access classification. Expiring download URLs require a fresh authorization check.

---

## 26. Decisions required before production launch

These choices do not block repository foundation work, but each needs an owner and ADR before its feature ships:

- Exact Auth0 plan and enterprise SSO packaging.
- Primary VDR partner and approved MCP/data-access route.
- First scanner combination and commercial redistribution terms.
- Embedding provider, model and regional processing policy.
- Source-code snippet retention policy by customer tier.
- Supported currencies and foreign-exchange source.
- Legal-review disclaimer and jurisdiction scope.
- Initial AWS region and customer data-residency options.
- Retention defaults for evidence, AI traces and scan artifacts.
- External penetration-test vendor and pilot security criteria.

---

## 27. Accepted assumptions

This specification assumes:

- The initial buyers are corporate development, private equity and diligence teams acquiring software or SaaS companies.
- The first release is a secure design-partner product, not a self-serve marketplace.
- JavaScript/TypeScript is required for front and middle tiers; PostgreSQL remains the system of record.
- AWS is acceptable as the initial cloud and managed services are preferred.
- Auth0, Anthropic, Stripe, GitHub and selected diligence vendors can be procured under terms appropriate for confidential deal data.
- HRIS and project-system access is read-only, target-consented and available under each target's vendor plan and API policy.
- Model output is advisory and always subject to human approval.
- Domain registration and trademark clearance for Pactlab and the alternatives must be confirmed before launch.
- Product requirements in this file override implementation convenience; an ADR is required to change an architectural decision.

If an assumption proves false, update this file and the relevant ADR before implementation continues.

## 28. Self-Reporting Bug System (Auto-Bug)

Pactlab is its own QA reporter. When the software hits a serious error or a user cannot proceed, it automatically files a structured, actionable bug with full diagnostic context — zero user effort, no reproduction steps to write, no "it just broke" messages for admins to chase. Admins triage bugs in a dedicated inbox, export a Claude-ready fix prompt in one click, or push the bug directly into the repo task queue so the autonomous agent loop can claim and fix it.

This is a first-class platform capability, engineered into the system from the foundation increment — not a support form bolted on later.

### 28.1 Purpose and principle

- **Every serious failure becomes a bug without the user writing anything.** The trigger, the context capture, and the filing are automatic. The user's only optional contribution is a short "what were you doing" note.
- **Bugs are structured data, not free-text tickets.** Each bug carries a deterministic fingerprint, a severity, a status workflow, and a scrubbed context bundle sufficient for an engineer or a Claude agent to reproduce and fix the problem without asking the reporter anything.
- **The system closes its own loop.** A bug is not finished when it is filed; it is finished when an admin can turn it into a Claude fix prompt or an agent task with acceptance criteria, and when the fix is verifiable against the original failure.

### 28.2 Automatic triggers

A bug is filed automatically on any of:

1. **Unhandled frontend exceptions** — caught by React error boundaries at the app-shell and route level; any uncaught render or event-handler exception that reaches the boundary files a bug.
2. **Backend 5xx and unhandled exceptions** — a global NestJS exception filter intercepts every unhandled exception and every 5xx response that is not an expected client error, and files a bug before returning the RFC 9457 problem response.
3. **Background job exhaustion** — BullMQ jobs that fail after retries are exhausted (dead-letter transition) file a bug from the worker's failed-job hook, with the job payload summary attached.
4. **AI pipeline failures** — extraction or analysis calls that fail schema validation after the single permitted repair attempt, citation-resolution failures, or gateway errors in `packages/ai` file a bug with the AI run ID and prompt version.
5. **Data-connector sync failures** — connector sync runs that terminate in an error state (auth expiry, provider outage, normalization failure) file a bug with the sync-run ID and provider context.
6. **"User stuck" heuristics** — behavioural signals that never throw an exception but mean the user cannot proceed:
   - the same user action failing validation or returning an error three or more times in a session;
   - a multi-step wizard reaching a dead end (no valid next step, or a step that cannot be completed with the data available);
   - an empty result immediately following a user-initiated action where a result was expected (for example, a search, filter, or calculation that returns nothing after explicit submission).

Heuristic triggers are rate-shaped so a single confused session cannot flood the inbox; see fingerprinting and rate limiting in §28.8.

### 28.3 Bug record schema

Bugs are stored in PostgreSQL in a `bug_reports` table under the existing tenancy model, with row-level security restricting full context to platform admins (see §28.4). Core fields:

| Field | Description |
|---|---|
| `bug_id` | Human-readable sequential ID, e.g. `PLB-0042`. Shown to users in the error dialog and used in all admin and Claude handoffs. |
| `fingerprint` | Hash of error class + top stack frames + route/action. The dedup key: identical failures increment one record instead of creating many. |
| `occurrences` | Counter of deduplicated occurrences. |
| `first_seen_at` / `last_seen_at` | Timestamps of the first and most recent occurrence. |
| `severity` | Auto-assigned by rules (see below); admin-overridable. One of `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`. |
| `status` | Workflow state: `NEW → ACKNOWLEDGED → IN_PROGRESS → RESOLVED → CLOSED`. Duplicate bugs can be merged into a surviving record. |
| `trigger_type` | Which trigger fired: `FRONTEND_EXCEPTION`, `BACKEND_EXCEPTION`, `JOB_EXHAUSTED`, `AI_PIPELINE`, `CONNECTOR_SYNC`, or `USER_STUCK`. |
| `context` | The scrubbed context bundle (JSONB), described below. |
| `app_version` / `commit_sha` | The deployed build that produced the failure, so regressions map to releases. |
| `user_note` | Optional free-text note appended from the error dialog. |

**Severity auto-assignment rules (initial; admin-overridable):**

- `CRITICAL` — data loss, cross-tenant exposure, or a failure blocking all users on a core journey.
- `HIGH` — unhandled 5xx on a core route, job exhaustion on ingestion or valuation, or an AI pipeline failure on an accepted workflow.
- `MEDIUM` — connector sync failure, repeated user-stuck heuristic on a secondary flow, or a degraded-source error state.
- `LOW` — isolated frontend exceptions on non-core surfaces, single-occurrence heuristics.

**Context bundle.** Every bug captures, at minimum:

- timestamp (UTC) and environment (`dev` / `qa` / `stage` / `prod`);
- app version and commit hash;
- route or action that failed;
- `deal_id` where deal-scoped;
- `user_id` and role (no name or email — see §28.4);
- sanitized stack trace;
- the last N relevant `audit_events` entries for the actor/deal;
- scrubbed request parameters;
- client info: browser, viewport, and platform for frontend triggers;
- job-payload summary for worker failures (job type, attempt count, idempotency key — never raw payload secrets).

### 28.4 Privacy and scrubbing (non-negotiable)

The bug system handles failure context, which is exactly where secrets leak. Scrubbing is enforced in code, tested in CI, and not optional:

- **Strip before storage:** auth tokens, session cookies, passwords, API keys, provider credentials, and any value matching secret patterns are removed from stack traces, request parameters, job payloads, and audit excerpts before the bug record is written. The scrubber runs at capture time, not at display time.
- **Minimal PII:** the bug body carries `user_id` and role only — no names, no email addresses. Resolving an ID to a person is an admin action through the normal identity surface, not data stored on the bug.
- **HR/comp exclusion:** per the agent guardrails in §13, HR, compensation, and individual-performance data are never captured in bug context. If a failing request touched those surfaces, the bug records the route and error class only.
- **Admin-only visibility:** the full context bundle is visible to platform admins only. Non-admin users see their own bug reference ID and status on request, never another user's context or any stack trace.

### 28.5 User experience

On trigger, the user sees a plain-language error dialog:

> **Something went wrong.** We've logged it automatically — reference **PLB-0042**. You can keep working, or try again.

- An optional **"Tell us what you were doing"** field appends a `user_note` to the bug. It is never required.
- **Never show stack traces, error classes, or internals to non-admin users.** The dialog contains the reference ID and nothing technical.
- Where the failure is recoverable (retryable action, stale state), the dialog offers the recovery action first and files the bug in the background regardless.

### 28.6 Admin bug inbox

Platform admins triage bugs in a dedicated inbox:

- **List view** with filters for severity, status, frequency (occurrence count), deal, and module/trigger type; sortable by recency and occurrence count so noisy regressions surface first.
- **Detail view** with the full context bundle, an occurrence timeline (first seen, last seen, count over time), the linked app version/commit for each occurrence cluster, and any user notes.
- **Actions:** acknowledge, override severity, merge duplicates into a surviving record, assign, and resolve/close. Merging preserves the combined occurrence count and the earliest `first_seen_at`.

### 28.7 Claude handoff (the core loop)

The inbox exists to feed fixes, not to accumulate tickets. Two one-click actions:

1. **Generate fix prompt** — produces a structured Claude-ready prompt containing:
   - the bug summary (`bug_id`, title, severity, trigger type);
   - reproduction steps derived from the route/action and context;
   - the sanitized stack trace;
   - suspect code paths derived from the stack frames;
   - recent commits touching those files (from the deployed commit history);
   - links to the relevant spec sections for the affected module;
   - explicit acceptance criteria the fix must satisfy.

   The admin reviews and copies the prompt into a Claude session. The prompt contains no secrets — it is built from the already-scrubbed context bundle.

2. **Create agent task** — writes a bug-fix task file into the repo's existing task queue in the standard task format (Needs / Touches / Checks headers, per the continuous-build operating system), scoped to the suspect code paths with the fix prompt embedded as the task brief. The autonomous agent loop can then claim, fix, and verify the bug like any other queued task, and the bug record links to the resulting task and commit.

### 28.8 Engineering requirements

- **Global error handlers** on frontend (error boundaries + a global `error`/`unhandledrejection` hook) and backend (the NestJS global exception filter). No module implements its own ad-hoc error reporting.
- **BullMQ failed-job hook** in the worker that files on retry exhaustion (dead-letter transition), not on every attempt.
- **Fingerprinting utility** shared by all triggers: hash of error class + top stack frames + route/action, normalized to strip variable data (IDs, timestamps) so the same failure dedups across users and deals.
- **Rate limiting per fingerprint:** at most N new occurrence records are written per fingerprint per hour (configurable; default 60); beyond the cap the `occurrences` counter still increments and `last_seen_at` updates, but no new context bundle is stored. This bounds write volume during an outage storm.
- **Retention:** bug records are retained for 13 months, then archived or deleted per the organization retention policy in §13. Resolved bugs follow the same clock from resolution.
- **Release correlation:** every bug records the deployed commit SHA. The inbox can group occurrences by commit so a regression introduced by a release is visible as a fingerprint that first appears on that commit.

### 28.9 Non-goals and build-vs-integrate

This system does not replace best-in-class error telemetry. Raw exception capture, aggregation, and alerting may be integrated (Sentry is already in the stack, §4 and §14); Pactlab does not rebuild a telemetry pipeline. What Pactlab **builds** is the layer telemetry tools do not provide:

- the structured, deduplicated bug record in the product database;
- the admin triage inbox with the Pactlab severity/status workflow;
- the Claude fix-prompt generator and the agent-task handoff into the repo task queue.

Telemetry tells you something crashed; the Auto-Bug system turns it into a triaged, fixable unit of work.

### 28.10 Acceptance criteria

1. **Fixture-driven end-to-end test:** force a background-job failure in the TroubledCo fixture (exhaust retries on a sync or analysis job) and assert that exactly one deduplicated `PLB-####` bug is created with the full context bundle, that it appears in the admin inbox, and that **Generate fix prompt** yields a valid prompt containing the bug summary, sanitized stack trace, suspect paths, and acceptance criteria.
2. **Scrubbing test:** seed a failure whose request parameters, headers, and job payload contain planted tokens, passwords, and API keys; assert none of those values appear anywhere in the stored bug record.
3. **Dedup test:** fire the same frontend exception repeatedly and assert a single bug record with an incrementing `occurrences` counter and updated `last_seen_at`, respecting the per-fingerprint rate limit on stored context bundles.
4. **Privacy test:** assert a non-admin user cannot read any bug's context bundle, and that a bug filed from an HR/compensation route contains no HR, compensation, or individual-performance fields.
5. **User-experience test:** assert the error dialog shows the plain-language message and `PLB-####` reference with an optional note field, and renders no stack trace or error class to a non-admin user.

### 28.11 As built (T-072, 2026-10-25)

T-072 built this section together with Kumar's brief of 2026-10-23. Where the two differed, the brief (the later decision) won:

- **Statuses:** `NEW, TRIAGED, IN_PROGRESS, RESOLVED, WONT_FIX`. Severities: `LOW, MEDIUM, HIGH, BLOCKER`.
- **Who files and who sees what:**
  - Reports are filed by people (the floating "Report a bug" button, with a masked screenshot of the app view) and automatically (unhandled frontend errors, server 5xx, exhausted jobs).
  - Automatic reports deduplicate by fingerprint on an open bug.
  - Reporters see their own reports' status only, never the context or the internal notes.
- **Screenshots:**
  - the app's own view only (`html-to-image`); password fields and `data-private` elements are left out;
  - at most 1 MB, stored with the report until the managed bucket arrives (T-007).
- **Agent handoff:** "Create agent task" is an export (copy or download a T-style markdown file to drop into `tasks/ready/`). There are no repository credentials in the app.
- **Not yet built:**
  - "user stuck" heuristics;
  - AI-pipeline and connector-sync triggers;
  - per-fingerprint rate caps (dedup bounds storage meanwhile);
  - merge and assign;
  - commit-history enrichment of the fix prompt.
- **Operator console** (`/admin`, platform operators only, set with `pnpm ops:operator`):
  - approvals (shared with `pnpm org:*` through the same SQL functions);
  - organizations: status and per-organization flags (`pilotMode`, `liveConnectors`, read at request time, no deploy);
  - users;
  - usage and connector health;
  - platform audit;
  - the bug inbox.
  - Cross-organization access goes only through SECURITY DEFINER functions that check the operator. The runtime role never reads other tenants' tables.

## 29. The three phases of a pact (T-071)

A pact moves through three phases, derived from its pipeline stage. The phase is never stored separately; the stage enum and the stage patch are unchanged.

| Stage | Phase | The work |
|---|---|---|
| SCREENING | **Pre-Diligence** | Is the deal worth diligence at all? |
| DILIGENCE, NEGOTIATION, SIGNED | **Diligence** | Test what is said against what is observed. |
| CLOSED | **Post-Close** | Preserve and enhance what was bought. |

**Pre-Diligence: the screen.** A deliberately light panel:
- teaser or CIM notes, headline revenue, and a rough value range;
- the asking price set against that range, as a coarse sanity read and not the price bridge;
- a red-flag checklist.

Everything in it is screening-grade: it never creates findings and never touches valuation.

The deal lead records a **screening verdict**, audited with its rationale:
- **GO** moves the pact to DILIGENCE and turns every red flag into a claim to verify;
- **NO_GO** archives the pact;
- **NEEDS_MORE** keeps it in screening with the gaps named.

**Diligence: said vs observed.** The core loop (evidence → finding → valuation → terms) is unchanged. The **claims register** sits alongside it:
- seller assertions (from the CIM, management calls or the data room), each `UNVERIFIED`, `VERIFIED` or `CONTRADICTED`;
- each links by id to the evidence and findings that bear on it;
- a status change needs a rationale and is audited.

**Post-Close: preserve and enhance.** Moving to CLOSED generates two registers from diligence output, by reference and idempotently:
- **assets to preserve:** accepted cushions;
- **actions and watch items:** priced remediation, findings still open at close, and escrow releases and indemnity claim windows from accepted priced risks.

Items get an owner, a date or review cadence, and a status (`OPEN`, `DONE` or `LAPSED`). Every change is audited.

**Continuity rule.** Nothing is re-typed between phases. Red flags become claims, claims link to findings, and findings become post-close items. Each conversion is a reference, not a copy.

Screening, claims and post-close items are buyer-side analysis: target contributors never see them (RLS).

## 30. Foresight: five-year trend lines and projected value (T-073)

Foresight (internal codename Nostradamus, never shown to users) helps a buyer think about the next five years. It does not predict. Every figure is "projected value under these assumptions".

**Trend lines.** A trend line is structured, not a paragraph:
- a direction (`UP`, `FLAT` or `DOWN`), a size band (`LOW`, `MEDIUM` or `HIGH`), a confidence and a short narrative;
- every set carries its as-of date, model and prompt version.

Every deal gets the generic macro set: geopolitical conflict, inflation and rates, trade and tariffs, regulatory posture, and the equity/credit cycle. Each pack adds its own sector questions (`PACK_TRENDS`); a pack without them uses the generic set.

The AI baseline is generated on demand (prompt `foresight.trends`, balanced tier). The model never supplies numbers.

**Scenarios.** A user scenario layers overrides (direction, size, weight 0–2) and the user's own trends on the baseline, which is never edited.
- AI and user trends are labelled differently everywhere.
- An adjusted AI trend shows as the user's.

**Projection** (`@pactlab/calculations`, `foresight-1`, decimal arithmetic):
- **Starting point:** today's value is the latest valuation run's enterprise value, or the asking price until a valuation runs.
- **Impacts:** a versioned impact table turns each trend into named impacts on growth, margin and the exit multiple (a discount-rate point moves the multiple 10 %).
- **Output:** a path for years 0–5 with a low–high range that widens with lower confidence, rounded to three significant figures, plus a sensitivity ranking of what moves year 5 most.

**Q&A, typed or spoken.** Answers come from the selected line's trends, assumptions and projection (prompt `foresight.qa`).
- An answer must name the trends or assumptions it relies on, or it is refused.
- Voice uses Amazon Transcribe (16 kHz PCM, in memory) and Amazon Polly (optional spoken reply). Audio is never stored; transcripts and answers are kept and audited.
- Where voice isn't configured, typing works.

All Foresight data is buyer-side (RLS).

## 31. Pactlab Rinse: the seller's desktop bench (T-178, ADR 0058)

Most of the time the seller has the documents. **Pactlab Rinse** is a desktop app (Tauri 2: macOS, Windows, Linux) the seller runs on their own machine. Its line: "Rinse your deal documents clean before they go in the room."

- **The loop:** rinse → gaps → fix → re-rinse until clean.
  - **Deterministic checks,** offline: corruption, legacy formats, exact and near duplicates, pages with no text layer.
  - **The conversion audit:** every canonical copy is checked against an independent reading of the original (`rinse-audit-1`), comparing figures, totals, dates, parties, page parity and tables, and footing each table.
  - **The gap list:** the pack's expected inputs.
- **Ready rule:** errors block ready. A conversion mismatch is an error; a source discrepancy (the original does not foot) is a warning that travels as a noted gap.
- **Hand-sourced entries:** typed forms generate a stamped canonical file. At injection they become seller claims labelled hand-sourced, never documentary evidence.
- **The manifest:** `pactlab-manifest.json` (`pactlab-rinse-manifest` v1) describes the finished folder: every file by SHA-256, classifications, checks, audit, gap notes, conversion log and the preparer's identity.
- **At sync,** the pact reads the manifest:
  - files are matched by path and hash; anything unnamed or changed is refused;
  - seller classifications are proposals filed through intake;
  - hand entries become HAND_SOURCED claims;
  - gap notes and discrepancies are shown.
- **AI on the machine** runs only under a signed-in preparer account, metered under ADR 0034; offline it queues.
- **Destinations** are the seller's own folder or their own cloud account.
- **Destinations** also include the seller's own OneDrive, Google Drive or Box, through the seller's own PKCE sign-in in the app; the token never reaches Pactlab (T-178d).
- **Injection path (b):** the finished folder uploaded once as a zip with its manifest, under the same manifest reader and SHA-256 checks as the sync (T-178d).
- **Provenance (T-178d):** `document_provenance` links each document's canonical copy, the seller's original and its manifest entry. It is shown on the document and its citations. `rinse_sets` stores each set's gap notes and source discrepancies; discrepancies are drafted as cited findings for a person to decide. Hand entries are claims of origin `HAND_SOURCED`, and a finding that rests on one shows it.
- **Preparers (T-178b, ADR 0059):** a free preparer account (a one-person PREPARER workspace that holds no pacts) is created from a prep invite the pact's own side sends, and bound to that pact only; the binding gives no read access. The sync refuses a set bound to another pact or by a binding no longer live. The desktop signs in with an emailed code and keeps the session for offline use. AI rinse jobs (classification, vision) run under the preparer's binding through the gateway, recorded on the bound pact and rate-limited per account; no separate Rinse billing. Uploads go to the seller's own storage only. Installers are built in CI (`rinse-desktop`), signed only once the identities exist.
- **Follow-ups:** T-178c (`pactlab.ai/rinse`).

## 32. Deal Criticals: the buyer's red lines, rated on every pact (T-179, ADR 0060)

The buyer organization writes its critical parameters once, in its own words, and every pact of the type is rated against them: **Good**, **Even**, **Bad** or **No evidence**, with the evidence shown.

- **Two levels.** Org standards (Settings → Deal criticals) are the firm's policy, by company type or all types. Pact criticals belong to one deal: pact-only criticals, and overrides of a standard (tighten, loosen or switch off) with a required reason, shown next to the standard they replace. A pact is rated on the org set as overridden plus its own.
- **Words, then a confirmed structure.** AI proposes the metric, comparator, threshold, lookback and Even band; a person confirms them. An unconfirmed critical rates nothing. The metric vocabulary comes from what the packs can evidence.
- **Evidence or nothing.** Calculable metrics are recomputed deterministically (trend criticals read every imported year); text metrics are read from documents with page citations verified on the page. No evidence is its own state and names the document that would settle it.
- **Consequences.** Bad → a −1 draft finding (a **policy breach** on an org standard, flagged to the investment committee); Good → +1 confirmed value, never price; Even and No evidence → informational. Ratings are re-run explicitly, stamped with the critical's version, and marked stale when evidence changes.
- **Buyer-confidential.** The seller never sees criticals, thresholds or ratings (RLS).


## 33. Buyer protection at close: evidence confirmation and the closing checklist (T-197, ADR 0072)

For the buyer: no surprises after the purchase. Before closing, every material figure is confirmed or the buyer waives it on the record.

- **The confirmation pass** runs explicitly and is stored with an evidence mark (stale when evidence changes). It judges every claim in the register, the trailing revenue and EBITDA the valuation reads from the imported P&L, and every bridge line (cash, debt, debt-like), each **confirmed**, **inconsistent** or **unconfirmed** with the documents and pages compared: (a) a source and page anchor exist; (b) the documents that should agree do, and the originals foot; (c) a claim, and a hand-sourced entry above all, stays unconfirmed until documentary evidence verifies it.
- **Integrity signals** on documents: Rinse source discrepancies and resolved conversion mismatches, near-duplicates with different figures, and file dates inconsistent with the date a document states. Signals to read, never a finding that a document is forged.
- **Findings:** an inconsistency or failed footing links to the finding that already carries it, or is drafted through `VALUATION_DIRECTION_MAP` (`confirmation.figure`, −1 assumption drags a person prices).
- **The closing checklist:** an item per material figure, per required pack input and per agreed term that rests on figures or a finding, plus the joint closing conditions both sides work on Closing. An item completes only by a passed confirmation or the deal lead's waiver (who, when, a required reason). Once a run exists, the buyer's close waits on every open item; the investment committee sees unconfirmed items and every waiver by name.
- **Buyer-confidential.** The seller sees only joint closing items, on Closing.

## 34. Seller success: price guidance, the justification pack and the sell-fast posture (T-196, ADR 0073)

For the seller: advice in the seller's own interest, in a layer the buyer side never sees.

- **Where it lives:** the own side of a seller-led pact (the seller holds it; bidders are the buyer side). Seller-confidential under RLS (`app_is_seller_side`).
- **Price guidance**, run explicitly and stamped with the valuation runs it derives from: the defensible top (the highest equity value before pushback), the floor (the lowest price after the seller's accepted findings), the midpoint, and each likely buyer pushback point (the seller's own −1 findings) with the seller's answer: evidence on file, the bounded price, or a named gap. Every figure traces to evidence (an imported figure, a page, a file's rows) or is labelled a claim; rates and multiples are claims.
- **The posture:** maximize price (ask the top), balanced (the midpoint) or sell fast. Under sell fast, explicit price moves, each stating its concession and what it buys (a wider buyer pool, a short exclusivity, cleaner terms). The chosen move becomes the seller-facing position's proposed terms, its price through the valuation bridge, stamped with the posture.
- **The justification pack:** the value story drafted from the guidance, every line cited to its source document and page or rows, or labelled a claim in the pack itself; the seller edits it, and a citation survives an edit only while the line still states what it cites. Exported as a PDF; it never reveals the posture or a move.


## 35. Seller pre-sale structuring readiness (T-122, ADR 0075)

For the seller: the structures their advisors run before a sale (an intentionally defective grantor trust above all) surfaced early, worked as a checklist and held as pact records. Pactlab gives no tax or legal advice: it recommends no strategy, computes no tax figure, drafts no document and states no structure is valid. "Pactlab does not provide tax or legal advice. Structuring decisions belong to the seller's CPA and estate attorney." stands on every structuring surface.

- **Where it lives:** the seller's party (the contributors on a buyer-led pact; the own side on a seller-led one), from pact creation. Seller-private under RLS (`app_is_seller_party`); the buyer side is answered 404 and never sees the tab, the tracks, the attestations or the burn record.
- **The window**, from the pact's timeline: OPEN before any letter of intent, AT RISK once one is issued, CLOSED at a binding agreement; each change logged. A planning prompt, never a deadline or safe harbour. Lead times are shown as practitioner rules of thumb; the only settled statement is that a transfer must precede a binding agreement to work as intended.
- **Tracks:** the IDGT pre-sale sale (trust drafted, EIN and accounts, seed gift and Form 709, qualified appraisal, sale-to-trust note with its rate and AFR recorded as given, entity consents incl. QSST/ESBT readiness, transfer completed, note payments, note repaid at close), and lighter checklists for a charitable remainder trust, a §453 installment sale, a §1202 QSBS eligibility check and a state-tax trust. Steps hold PDF evidence stored apart from the document library; pre-LOI steps done after a letter are flagged.
- **Advisor seats:** the seller seats a CPA and an estate attorney from their own side; only the step's seat confirms it, as a timestamped record.
- **Seller of record:** completing the transfer makes the trust, by its trustee, the seller of record (shared with both sides, which signing and payment need): new letters of intent, the term sheet and the closing records name it, and the seller's signatory signs as trustee. The trust's note repaid from proceeds is the seller's own closing item, distinct from the price and terms. The CPA's tax-burn reserve is recorded only.
- **Never price:** structuring never enters the valuation bridge, findings or terms.
