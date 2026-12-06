import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  compareToAsking,
  confirmedValueLedger,
  freeze,
  PNL_EBITDA_BASIS,
  runValuation,
  trailingPnl,
  staleReasons,
  validateInputs,
  ValuationInputError,
  verifyFrozen,
  VALUATION_ENGINE_VERSION,
  type LinkedAdjustment,
  type LinkedBalanceSheetItem,
  type LinkedFindingState,
  type LinkedItemState,
  type ScenarioCase,
  type ValuationInputs,
} from '@pactlab/calculations';
import { appendAuditEvent, askingPrices, balanceSheetItems, deals, withdrawals, withTenant, type PrismaClient } from '@pactlab/db';
import { newId, permissionsForDealRole, type DealRole, type TenantContext } from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { FINDINGS_REPOSITORY, type FindingsRepository } from '../findings/findings.repository';
import { filesOf, loadImportedPnl, type PnlSourceFile } from '../qoe/pnl-evidence';
import { PRISMA } from '../tokens';
import {
  VALUATION_REPOSITORY,
  type AssumptionSet,
  type FindingLink,
  type Scenario,
  type ScenarioAssumptions,
  type ScenarioChange,
  type ScenarioRecord,
  type ValuationRepository,
} from './valuation.repository';
import type {
  CreateScenarioBody,
  DecideSubmissionBody,
  ScenarioCaseBody,
  UpdateAssumptionsBody,
  VersionedCommandBody,
} from './valuation.schemas';

/** Valuation is buyer-only analysis; target contributors never see it by role. */
const canReadValuation = (role: DealRole) => permissionsForDealRole(role).has('BUYER_ANALYSIS_READ');
const canWriteValuation = (role: DealRole) =>
  permissionsForDealRole(role).has('DEAL_WRITE') &&
  permissionsForDealRole(role).has('BUYER_ANALYSIS_READ');
const canDecideValuation = (role: DealRole) => role === 'DEAL_LEAD' || role === 'REVIEWER';

function translate(error: unknown): never {
  if (error instanceof ValuationInputError) throw new UnprocessableEntityException();
  throw error;
}

/**
 * Scenario application service. Assumptions are versioned, runs record their
 * full resolved input set, results go stale when a linked accepted risk
 * changes, and a submission freezes canonical bytes that are never rewritten.
 */
@Injectable()
export class ValuationService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(VALUATION_REPOSITORY) private readonly scenarios: ValuationRepository,
    @Inject(FINDINGS_REPOSITORY) private readonly findings: FindingsRepository,
  ) {}

  private audit(
    tenant: TenantContext,
    scenario: Scenario,
    action: string,
    requestId: string,
    targetType = 'valuation_scenario',
    targetId: string = scenario.id,
  ) {
    return {
      organizationId: tenant.organizationId,
      dealId: scenario.dealId,
      actorUserId: tenant.userId,
      action,
      targetType,
      targetId,
      outcome: 'SUCCEEDED' as const,
      requestId,
    };
  }

  private async load(tenant: TenantContext, dealId: string, scenarioId: string) {
    const record = await this.scenarios.get(tenant, dealId, scenarioId);
    if (!record) throw new NotFoundException();
    return record;
  }

  private currentAssumptions(record: ScenarioRecord): AssumptionSet {
    const set = record.assumptionSets.find(
      (candidate) => candidate.version === record.scenario.assumptionVersion,
    );
    if (!set) throw new InternalServerErrorException();
    return set;
  }

  private async linkedStates(
    tenant: TenantContext,
    dealId: string,
    findingIds: readonly string[],
  ): Promise<Map<string, LinkedFindingState | null>> {
    const states = new Map<string, LinkedFindingState | null>();
    for (const findingId of findingIds) {
      const found = await this.findings.get(tenant, dealId, findingId);
      states.set(
        findingId,
        found
          ? {
              findingId,
              version: found.finding.version,
              status: found.finding.status,
              pricedRisk: found.finding.pricedRisk,
            }
          : null,
      );
    }
    return states;
  }

  /**
   * Resolve finding links to their current priced risk. Only findings a
   * human has accepted may move a valuation.
   */
  private async resolveAdjustments(
    tenant: TenantContext,
    dealId: string,
    links: readonly FindingLink[],
  ): Promise<LinkedAdjustment[]> {
    const adjustments: LinkedAdjustment[] = [];
    for (const link of links) {
      const finding = (await this.findings.get(tenant, dealId, link.findingId))?.finding;
      if (!finding || finding.status !== 'ACCEPTED' || !finding.pricedRisk) {
        throw new UnprocessableEntityException('Linked finding is not an accepted priced risk');
      }
      adjustments.push({
        findingId: finding.id,
        findingVersion: finding.version,
        type: finding.pricedRisk.type,
        currency: finding.pricedRisk.currency,
        low: finding.pricedRisk.low,
        high: finding.pricedRisk.high,
        point: link.point,
        basis: finding.pricedRisk.basis,
      });
    }
    return adjustments;
  }

  /** Resolve linked balance-sheet items to their current values. Only active items may move a valuation. */
  private async resolveBalanceSheetItems(tenant: TenantContext, dealId: string, itemIds: readonly string[]): Promise<LinkedBalanceSheetItem[]> {
    if (itemIds.length === 0) return [];
    const items = await withTenant(this.prisma, tenant, (tx) => balanceSheetItems.list(tx, dealId));
    return itemIds.map((itemId) => {
      const item = items.find((candidate) => candidate.id === itemId);
      if (!item) throw new UnprocessableEntityException('Linked balance-sheet item is not active on this deal');
      return {
        itemId: item.id,
        itemVersion: item.version,
        kind: item.kind,
        category: item.category as LinkedBalanceSheetItem['category'],
        label: item.label,
        currency: item.currency,
        amount: item.amount,
      };
    });
  }

  private async itemStates(tenant: TenantContext, dealId: string, itemIds: readonly string[]): Promise<Map<string, LinkedItemState | null>> {
    const states = new Map<string, LinkedItemState | null>();
    if (itemIds.length === 0) return states;
    const items = await withTenant(this.prisma, tenant, (tx) => balanceSheetItems.list(tx, dealId, { includeWithdrawn: true }));
    for (const itemId of itemIds) {
      const item = items.find((candidate) => candidate.id === itemId);
      states.set(itemId, item ? { itemId, version: item.version, status: item.status } : null);
    }
    return states;
  }

  private async buildInputs(
    tenant: TenantContext,
    scenario: Pick<Scenario, 'dealId' | 'currency' | 'transactionType'>,
    values: ScenarioAssumptions,
  ): Promise<ValuationInputs> {
    const inputs: ValuationInputs = {
      currency: scenario.currency,
      transactionType: scenario.transactionType,
      assumptions: values.assumptions,
      bridge: values.bridge,
      stockConsiderationShare: values.stockConsiderationShare,
      adjustments: await this.resolveAdjustments(tenant, scenario.dealId, values.findingLinks),
      ...(values.balanceSheetLinks?.length
        ? { balanceSheetItems: await this.resolveBalanceSheetItems(tenant, scenario.dealId, values.balanceSheetLinks) }
        : {}),
      lbo: values.lbo,
      accretionDilution: values.accretionDilution,
      sensitivity: values.sensitivity,
    };
    try {
      validateInputs(inputs);
    } catch (error) {
      translate(error);
    }
    return inputs;
  }

  /** What every scenario of a pact is shown against: the seller's current asking price and the accepted cushions. */
  private async pactContext(tenant: TenantContext, dealId: string) {
    const asking = (await withTenant(this.prisma, tenant, (tx) => askingPrices.currentFor(tx, [dealId]))).get(dealId);
    // Accepted cushions: value confirmed, not price paid. Buyer-only and report-only —
    // nothing here reaches the bridge, the price or any seller-facing term.
    const cushions = (await this.findings.list(tenant, dealId, { status: 'ACCEPTED', valueConfirmations: true })).filter(
      (finding) => finding.direction === 1 && finding.valueConfirmation,
    );
    return { asking, cushions };
  }

  /** One scenario's view; `pact` is read once by `list` for all of a pact's scenarios (T-204c), else here. */
  private async present(tenant: TenantContext, record: ScenarioRecord, pact?: Awaited<ReturnType<ValuationService['pactContext']>>) {
    const run = record.latestRun;
    const { asking, cushions } = pact ?? (await this.pactContext(tenant, record.scenario.dealId));
    const reasons = run
      ? staleReasons({
          resultAssumptionVersion: run.assumptionVersion,
          currentAssumptionVersion: record.scenario.assumptionVersion,
          adjustments: run.inputs.adjustments,
          current: await this.linkedStates(
            tenant,
            record.scenario.dealId,
            run.inputs.adjustments.map((adjustment) => adjustment.findingId),
          ),
          balanceSheetItems: run.inputs.balanceSheetItems ?? [],
          currentItems: await this.itemStates(
            tenant,
            record.scenario.dealId,
            (run.inputs.balanceSheetItems ?? []).map((item) => item.itemId),
          ),
        })
      : [];
    return {
      scenario: record.scenario,
      askingComparison:
        run && asking ? { askingVersion: asking.version, ...compareToAsking(run.result, asking) } : null,
      confirmedValue: confirmedValueLedger(
        cushions.map((finding) => ({
          findingId: finding.id,
          label: finding.title,
          valueDriver: finding.valueConfirmation?.valueDriver ?? '',
          impliedValue: finding.valueConfirmation?.impliedValue ?? null,
        })),
      ),
      assumptions: this.currentAssumptions(record),
      assumptionVersions: record.assumptionSets.map(({ version, createdBy, createdAt }) => ({
        version,
        createdBy,
        createdAt,
      })),
      latestRun: run,
      stale: run ? reasons.length > 0 : null,
      staleReasons: reasons,
      // A source behind the run's adjusting findings was withdrawn after it ran (T-154): flagged, the run kept as it was.
      sourceWithdrawn: run
        ? await withTenant(this.prisma, tenant, (tx) =>
            withdrawals.runFlags(tx, record.scenario.dealId, { ranAt: new Date(run.ranAt), findingIds: run.inputs.adjustments.map((adjustment) => adjustment.findingId) }),
          )
        : [],
      submissions: record.submissions.map(({ canonical: _bytes, ...meta }) => meta),
      decisions: record.decisions,
    };
  }

  private async save(
    tenant: TenantContext,
    current: Scenario,
    next: Scenario,
    change: ScenarioChange,
    action: string,
    requestId: string,
  ) {
    const audit =
      change.kind === 'SUBMISSION'
        ? {
            ...this.audit(tenant, next, action, requestId, 'valuation_submission', change.submission.id),
            // T-145: the deal team hears of a submitted scenario in its digest; buyer-only analysis, never the other side.
            notify: { type: 'VALUATION_SUBMITTED' as const, dedupeKey: `valuation:${change.submission.id}:submitted`, visibility: 'BUYER_ONLY' as const, audience: 'OWN_SIDE' as const },
          }
        : this.audit(tenant, next, action, requestId);
    if (!(await this.scenarios.commit(tenant, next, current.version, change, audit))) {
      throw new ConflictException();
    }
  }

  async list(tenant: TenantContext, dealId: string, requestId: string) {
    await this.access.require(tenant, dealId, canReadValuation, {
      action: 'valuation.list',
      requestId,
    });
    const records = await this.scenarios.list(tenant, dealId);
    // One scenario at a time: each opens its own transactions, and twenty at once wait on the pool past their timeout.
    const pact = await this.pactContext(tenant, dealId);
    const items = [];
    for (const record of records) items.push(await this.present(tenant, record, pact));
    return { items };
  }

  /**
   * Trailing revenue and EBITDA from the imported P&L (T-149), where one is imported, with the
   * files and the count of rows they rest on. Shown beside the scenarios and offered as a
   * starting figure; a scenario's assumptions change only when a person saves them.
   */
  async pnlBasis(tenant: TenantContext, dealId: string, requestId: string) {
    await this.access.require(tenant, dealId, canReadValuation, { action: 'valuation.pnl_basis.viewed', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      const deal = await deals.get(tx, dealId);
      if (!deal) throw new NotFoundException();
      const imported = await loadImportedPnl(tx, dealId);
      const trailing = trailingPnl(imported.periods);
      if ('unavailable' in trailing) return { currency: deal.baseCurrency, imported: imported.periods.length > 0, trailing: null, unavailable: trailing.unavailable, readerVersion: trailing.version };
      const { evidenceIds, ...figures } = trailing;
      const files: PnlSourceFile[] = filesOf(imported, evidenceIds);
      return { currency: deal.baseCurrency, imported: true, trailing: { ...figures, ebitdaBasis: PNL_EBITDA_BASIS, files }, unavailable: null, readerVersion: trailing.version };
    });
  }

  async get(tenant: TenantContext, dealId: string, scenarioId: string, requestId: string) {
    await this.access.require(tenant, dealId, canReadValuation, {
      action: 'valuation.viewed',
      requestId,
    });
    return this.present(tenant, await this.load(tenant, dealId, scenarioId));
  }

  async create(tenant: TenantContext, dealId: string, body: CreateScenarioBody, requestId: string) {
    await this.access.require(tenant, dealId, canWriteValuation, {
      action: 'valuation.scenario.created',
      requestId,
    });
    const deal = await withTenant(this.prisma, tenant, (tx) => deals.get(tx, dealId));
    if (!deal) throw new NotFoundException();
    const now = new Date().toISOString();
    const scenario: Scenario = {
      id: newId(),
      organizationId: tenant.organizationId,
      dealId,
      name: body.name,
      currency: body.currency ?? deal.baseCurrency,
      transactionType: deal.transactionType,
      status: 'DRAFT',
      assumptionVersion: 1,
      scenarioCase: body.scenarioCase,
      createdBy: tenant.userId,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    await this.buildInputs(tenant, scenario, body.values);
    const assumptionSet: AssumptionSet = {
      scenarioId: scenario.id,
      version: 1,
      values: body.values,
      createdBy: tenant.userId,
      createdAt: now,
    };
    await this.scenarios.insert(
      tenant,
      scenario,
      assumptionSet,
      this.audit(tenant, scenario, 'valuation.scenario.created', requestId),
    );
    return this.get(tenant, dealId, scenario.id, requestId);
  }

  /** Tag a scenario Downside, Base or Upside for persona weighting (T-105); allowed in any status. */
  async setCase(tenant: TenantContext, dealId: string, scenarioId: string, body: ScenarioCaseBody, requestId: string) {
    await this.access.require(tenant, dealId, canWriteValuation, { action: 'valuation.scenario.case_set', requestId });
    const record = await this.load(tenant, dealId, scenarioId);
    await this.scenarios.setCase(tenant, record.scenario, body.scenarioCase, this.audit(tenant, record.scenario, 'valuation.scenario.case_set', requestId));
    return this.get(tenant, dealId, scenarioId, requestId);
  }

  /**
   * The scenarios a persona evaluation prices (T-105), with their current
   * inputs resolved: the latest scenario tagged for each case, or, when none
   * is tagged, the latest scenario as Base. Callers check access.
   */
  async pricingInputs(tenant: TenantContext, dealId: string): Promise<{ scenario: Scenario; scenarioCase: ScenarioCase; inputs: ValuationInputs }[]> {
    const records = [...(await this.scenarios.list(tenant, dealId))].sort((x, y) => (x.scenario.updatedAt < y.scenario.updatedAt ? 1 : -1));
    const picked = new Map<ScenarioCase, ScenarioRecord>();
    for (const record of records) {
      if (record.scenario.scenarioCase && !picked.has(record.scenario.scenarioCase)) picked.set(record.scenario.scenarioCase, record);
    }
    if (picked.size === 0 && records[0]) picked.set('BASE', records[0]);
    return Promise.all(
      [...picked].map(async ([scenarioCase, record]) => ({
        scenario: record.scenario,
        scenarioCase,
        inputs: await this.buildInputs(tenant, record.scenario, this.currentAssumptions(record).values),
      })),
    );
  }

  private requireDraft(record: ScenarioRecord, expectedVersion: number) {
    if (record.scenario.version !== expectedVersion) throw new ConflictException();
    // Submitted and approved scenarios are frozen.
    if (record.scenario.status !== 'DRAFT') throw new ConflictException();
  }

  async updateAssumptions(
    tenant: TenantContext,
    dealId: string,
    scenarioId: string,
    body: UpdateAssumptionsBody,
    requestId: string,
  ) {
    await this.access.require(tenant, dealId, canWriteValuation, {
      action: 'valuation.assumptions.updated',
      requestId,
    });
    const record = await this.load(tenant, dealId, scenarioId);
    this.requireDraft(record, body.expectedVersion);
    const current = record.scenario;
    await this.buildInputs(tenant, current, body.values);
    const now = new Date().toISOString();
    const assumptionSet: AssumptionSet = {
      scenarioId,
      version: current.assumptionVersion + 1,
      values: body.values,
      createdBy: tenant.userId,
      createdAt: now,
    };
    const next: Scenario = {
      ...current,
      assumptionVersion: assumptionSet.version,
      updatedAt: now,
      version: current.version + 1,
    };
    await this.save(
      tenant,
      current,
      next,
      { kind: 'ASSUMPTIONS', assumptionSet },
      'valuation.assumptions.updated',
      requestId,
    );
    return this.get(tenant, dealId, scenarioId, requestId);
  }

  /**
   * A what-if (T-084): the scenario's current assumptions with some numbers replaced, run
   * through the same deterministic engine as `run`, and nothing saved. Only fields the
   * scenario already has can be overridden (the method never changes), and only with decimals.
   */
  async preview(
    tenant: TenantContext,
    dealId: string,
    scenarioId: string,
    overrides: { assumptions?: Readonly<Record<string, string>>; bridge?: Readonly<Record<string, string>> },
    requestId: string,
  ) {
    await this.access.require(tenant, dealId, canReadValuation, { action: 'valuation.previewed', requestId });
    const record = await this.load(tenant, dealId, scenarioId);
    const values = this.currentAssumptions(record).values;
    const replace = <T extends object>(base: T, changes: Readonly<Record<string, string>> | undefined): T => {
      const next = { ...base } as Record<string, unknown>;
      for (const [key, value] of Object.entries(changes ?? {})) {
        if (key === 'method' || typeof next[key] !== 'string') throw new UnprocessableEntityException({ code: 'UNKNOWN_ASSUMPTION' });
        if (!/^-?\d{1,15}(\.\d{1,10})?$/.test(value)) throw new UnprocessableEntityException({ code: 'INVALID_ASSUMPTION' });
        next[key] = value;
      }
      return next as T;
    };
    const inputs = await this.buildInputs(tenant, record.scenario, { ...values, assumptions: replace(values.assumptions, overrides.assumptions), bridge: replace(values.bridge, overrides.bridge) });
    try {
      return { scenarioId, assumptionVersion: record.scenario.assumptionVersion, inputs, result: runValuation(inputs) };
    } catch (error) {
      translate(error);
    }
  }

  async run(
    tenant: TenantContext,
    dealId: string,
    scenarioId: string,
    body: VersionedCommandBody,
    requestId: string,
  ) {
    await this.access.require(tenant, dealId, canWriteValuation, {
      action: 'valuation.run',
      requestId,
    });
    const record = await this.load(tenant, dealId, scenarioId);
    this.requireDraft(record, body.expectedVersion);
    const current = record.scenario;
    const inputs = await this.buildInputs(tenant, current, this.currentAssumptions(record).values);
    let result: ReturnType<typeof runValuation>;
    try {
      result = runValuation(inputs);
    } catch (error) {
      translate(error);
    }
    const now = new Date().toISOString();
    const run = {
      id: newId(),
      scenarioId,
      assumptionVersion: current.assumptionVersion,
      inputs,
      result,
      ranBy: tenant.userId,
      ranAt: now,
    };
    const next: Scenario = { ...current, updatedAt: now, version: current.version + 1 };
    await this.save(tenant, current, next, { kind: 'RUN', run }, 'valuation.run', requestId);
    return this.get(tenant, dealId, scenarioId, requestId);
  }

  /** Freeze the latest fresh run. A stale or missing result cannot be submitted. */
  async submit(
    tenant: TenantContext,
    dealId: string,
    scenarioId: string,
    body: VersionedCommandBody,
    requestId: string,
  ) {
    await this.access.require(tenant, dealId, canWriteValuation, {
      action: 'valuation.submitted',
      requestId,
    });
    const record = await this.load(tenant, dealId, scenarioId);
    this.requireDraft(record, body.expectedVersion);
    const run = record.latestRun;
    if (!run) throw new UnprocessableEntityException('Run the scenario before submitting');
    const view = await this.present(tenant, record);
    if (view.stale) throw new ConflictException('Result is stale; re-run before submitting');

    const current = record.scenario;
    const now = new Date().toISOString();
    const submissionId = newId();
    const frozen = freeze({
      submissionId,
      engineVersion: VALUATION_ENGINE_VERSION,
      scenario: {
        id: current.id,
        organizationId: current.organizationId,
        dealId: current.dealId,
        name: current.name,
        currency: current.currency,
        transactionType: current.transactionType,
      },
      assumptionSet: this.currentAssumptions(record),
      run,
      submittedBy: tenant.userId,
      submittedAt: now,
    });
    const submission = {
      id: submissionId,
      scenarioId,
      runId: run.id,
      canonical: frozen.canonical,
      digest: frozen.digest,
      submittedBy: tenant.userId,
      submittedAt: now,
    };
    const next: Scenario = {
      ...current,
      status: 'SUBMITTED',
      updatedAt: now,
      version: current.version + 1,
    };
    await this.save(
      tenant,
      current,
      next,
      { kind: 'SUBMISSION', submission },
      'valuation.submitted',
      requestId,
    );
    return this.get(tenant, dealId, scenarioId, requestId);
  }

  /**
   * The frozen bytes exactly as stored, verified against their digest.
   * Reading a submission is an export and is audited.
   */
  async readSubmission(
    tenant: TenantContext,
    dealId: string,
    scenarioId: string,
    submissionId: string,
    requestId: string,
  ) {
    await this.access.require(tenant, dealId, canReadValuation, {
      action: 'valuation.submission.exported',
      requestId,
    });
    const submission = await this.scenarios.getSubmission(tenant, dealId, scenarioId, submissionId);
    if (!submission) throw new NotFoundException();
    if (!verifyFrozen(submission)) throw new InternalServerErrorException();
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'valuation.submission.exported',
        targetType: 'valuation_submission',
        targetId: submissionId,
        outcome: 'SUCCEEDED',
        requestId,
      }),
    );
    return { canonical: submission.canonical, digest: submission.digest };
  }

  /** Human approval or rejection; the submitter may not decide their own submission. */
  async decide(
    tenant: TenantContext,
    dealId: string,
    scenarioId: string,
    submissionId: string,
    body: DecideSubmissionBody,
    requestId: string,
  ) {
    const action = body.decision === 'APPROVED' ? 'valuation.approved' : 'valuation.rejected';
    const role = await this.access.require(tenant, dealId, canDecideValuation, {
      action,
      requestId,
    });
    const record = await this.load(tenant, dealId, scenarioId);
    const current = record.scenario;
    if (current.version !== body.expectedVersion) throw new ConflictException();
    const submission = record.submissions.find((candidate) => candidate.id === submissionId);
    if (!submission) throw new NotFoundException();
    if (current.status !== 'SUBMITTED' || record.submissions.at(-1)?.id !== submissionId) {
      throw new ConflictException();
    }
    if (submission.submittedBy === tenant.userId) throw new ForbiddenException();

    const now = new Date().toISOString();
    const decision = {
      id: newId(),
      submissionId,
      decision: body.decision,
      rationale: body.rationale,
      decidedBy: tenant.userId,
      decidedRole: role,
      decidedAt: now,
    };
    const next: Scenario = {
      ...current,
      status: body.decision === 'APPROVED' ? 'APPROVED' : 'DRAFT',
      updatedAt: now,
      version: current.version + 1,
    };
    await this.save(tenant, current, next, { kind: 'DECISION', decision }, action, requestId);
    return this.get(tenant, dealId, scenarioId, requestId);
  }
}
