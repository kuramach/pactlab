import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { withLensFeedIns } from '@pactlab/calculations';
import { citationStillValid, SourceIndex } from '@pactlab/ai';
import { ACTIVE_EVIDENCE, appendAuditEvent, evidence, withdrawals, withTenant, type PactEventInput, type PrismaClient } from '@pactlab/db';
import {
  auditActionFor,
  canDraftFindings,
  canReadFindings,
  canReviewFindings,
  applyLenses,
  applyModules,
  createDraft,
  decide,
  editDraft,
  findingRule,
  FindingValidationError,
  FindingWorkflowError,
  newId,
  ruleProposals,
  type RuleRunResult,
  type DealRole,
  type Finding,
  type FindingActor,
  type FindingEvidenceLink,
  type LensRegistry,
  type DocumentCitation,
  type ProposedFinding,
  type ReviewDecision,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { loadPackEvidence, TooMuchPackEvidenceError } from '../packs/pack-evidence';
import { PRISMA } from '../tokens';
import { LENS_REGISTRY, readLensSelection } from '../lenses/lens-selection';
import { PACK_REGISTRY, RULE_READABLE_CLASSES, type PackRegistry } from './pack-rules';
import {
  FINDINGS_REPOSITORY,
  type FindingsRepository,
  type FindingWithReviews,
} from './findings.repository';
import type {
  CreateFindingBody,
  ListFindingsQuery,
  ReviewFindingBody,
  UpdateFindingBody,
} from './findings.schemas';

function translate(error: unknown): never {
  if (error instanceof FindingValidationError) throw new BadRequestException();
  if (error instanceof FindingWorkflowError) {
    if (error.code === 'FORBIDDEN' || error.code === 'HUMAN_REQUIRED')
      throw new ForbiddenException();
    if (error.code === 'INVALID_TRANSITION') throw new ConflictException();
    // Business-rule refusals name the rule, e.g. DRAG_NEEDS_PRICE, so the UI can say what to do next.
    throw new UnprocessableEntityException({ code: error.code });
  }
  throw error;
}

/**
 * Findings application service. Authorization is checked server-side per
 * command; the domain workflow enforces human decisions; every change is
 * audited atomically by the repository.
 */
/** The register fingerprint of an accepted document-review finding. */
export const documentReviewFingerprint = (documentFindingId: string) => `document:${documentFindingId}`;

/**
 * T-145: the deal team hears, in its digest, of a finding drafted or decided. Findings are buyer-side
 * analysis: never a counterparty, whatever the finding says.
 */
function findingNotice(finding: Finding, action: string): PactEventInput | null {
  const base = { visibility: 'BUYER_ONLY' as const, audience: 'OWN_SIDE' as const, recordId: finding.id };
  if (action === 'finding.created' || action === 'finding.drafted') return { ...base, type: 'FINDING_DRAFTED', dedupeKey: `finding:${finding.id}:drafted` };
  if (action === 'finding.updated') return null;
  return { ...base, type: 'FINDING_DECIDED', dedupeKey: `finding:${finding.id}:v${finding.version}:decided` };
}

@Injectable()
export class FindingsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(FINDINGS_REPOSITORY) private readonly findings: FindingsRepository,
    @Inject(PACK_REGISTRY) private readonly packs: PackRegistry,
    @Inject(LENS_REGISTRY) private readonly lenses: LensRegistry,
  ) {}

  private human(tenant: TenantContext, role: DealRole): FindingActor {
    return { kind: 'HUMAN', userId: tenant.userId, role };
  }

  private audit(tenant: TenantContext, finding: Finding, action: string, requestId: string | null) {
    return {
      organizationId: tenant.organizationId,
      dealId: finding.dealId,
      actorUserId: tenant.userId,
      action,
      targetType: 'finding',
      targetId: finding.id,
      outcome: 'SUCCEEDED' as const,
      requestId,
      notify: findingNotice(finding, action),
    };
  }

  /** Every cited evidence item must exist in this deal and be visible to the caller (RLS). */
  private async requireResolvable(
    tenant: TenantContext,
    dealId: string,
    links: readonly FindingEvidenceLink[],
  ) {
    const ids = [...new Set(links.flatMap((link) => (link.evidenceItemId ? [link.evidenceItemId] : [])))];
    const citations = links.flatMap((link) => (link.documentCitation ? [link.documentCitation] : []));
    const { found, active, pages } = await withTenant(this.prisma, tenant, async (tx) => ({
      found: await Promise.all(ids.map((id) => evidence.get(tx, dealId, id))),
      // A withdrawn import's records can no longer be cited (T-154).
      active: ids.length === 0 ? 0 : await tx.evidenceItem.count({ where: { dealId, id: { in: ids }, ...ACTIVE_EVIDENCE } }),
      pages: await Promise.all(
        citations.map((citation) =>
          tx.documentPage.findFirst({
            where: {
              dealId,
              documentId: citation.documentId,
              pageNumber: citation.pageNumber,
              document: { status: 'AVAILABLE', dataClass: { in: [...RULE_READABLE_CLASSES] } },
            },
            select: { text: true },
          }),
        ),
      ),
    }));
    if (found.some((item) => item === null))
      throw new UnprocessableEntityException('Evidence link does not resolve');
    if (active !== ids.length) throw new UnprocessableEntityException('Evidence link cites a withdrawn import');
    // A cited page quote must still be on that page, in a class findings may cite.
    if (citations.some((citation, index) => !pages[index]?.text || !citationStillValid({ citationId: '', ...citation }, pages[index].text)))
      throw new UnprocessableEntityException('Document citation does not resolve');
  }

  private async load(
    tenant: TenantContext,
    dealId: string,
    findingId: string,
  ): Promise<FindingWithReviews> {
    const found = await this.findings.get(tenant, dealId, findingId);
    if (!found) throw new NotFoundException();
    return found;
  }

  /** "Source withdrawn" flags (T-154): findings built on an import that was later withdrawn. Shown, never changed. */
  private async withdrawnFlags(tenant: TenantContext, dealId: string, findingIds: readonly string[]) {
    return withTenant(this.prisma, tenant, (tx) => withdrawals.findingFlags(tx, dealId, findingIds));
  }

  async list(tenant: TenantContext, dealId: string, query: ListFindingsQuery, requestId: string, options: { excludeValueConfirmations?: boolean } = {}) {
    await this.access.require(tenant, dealId, canReadFindings, {
      action: 'finding.list',
      requestId,
    });
    const page = await this.findings.page(
      tenant,
      dealId,
      {
        status: query.status,
        domain: query.domain,
        source: query.source,
        query: query.q,
        direction: query.direction,
        pricingNeeded: query.pricing === 'needed',
        excludeRejected: query.open === 'true',
        ids: query.ids,
        excludeValueConfirmations: options.excludeValueConfirmations,
      },
      query,
    );
    const flags = await this.withdrawnFlags(tenant, dealId, page.items.map((finding) => finding.id));
    return { ...page, items: page.items.map((finding) => ({ ...finding, sourceWithdrawn: flags.get(finding.id) ?? [] })) };
  }

  /** Counts across every matching finding (severity, status, risks needing a price), for the charts above a paged list. */
  async summary(tenant: TenantContext, dealId: string, query: Pick<ListFindingsQuery, 'status' | 'domain' | 'source'>, requestId: string) {
    await this.access.require(tenant, dealId, canReadFindings, { action: 'finding.list', requestId });
    return this.findings.summary(tenant, dealId, { ...(query.status ? { status: query.status } : {}), ...(query.domain ? { domain: query.domain } : {}), ...(query.source ? { source: query.source } : {}) });
  }

  /** Every finding, for the complete record of a pact (the pact report); never a screen. */
  async all(tenant: TenantContext, dealId: string, requestId: string) {
    await this.access.require(tenant, dealId, canReadFindings, { action: 'finding.list', requestId });
    const items = await this.findings.list(tenant, dealId, {});
    const flags = await this.withdrawnFlags(tenant, dealId, items.map((finding) => finding.id));
    return { items: items.map((finding) => ({ ...finding, sourceWithdrawn: flags.get(finding.id) ?? [] })) };
  }

  async get(tenant: TenantContext, dealId: string, findingId: string, requestId: string) {
    await this.access.require(tenant, dealId, canReadFindings, {
      action: 'finding.viewed',
      requestId,
    });
    const found = await this.load(tenant, dealId, findingId);
    const flags = await this.withdrawnFlags(tenant, dealId, [findingId]);
    return { ...found, sourceWithdrawn: flags.get(findingId) ?? [] };
  }

  async create(tenant: TenantContext, dealId: string, body: CreateFindingBody, requestId: string) {
    const role = await this.access.require(tenant, dealId, canDraftFindings, {
      action: 'finding.created',
      requestId,
    });
    await this.requireResolvable(tenant, dealId, body.evidence);
    let finding: Finding;
    try {
      finding = createDraft(
        { ...body, origin: 'HUMAN', fingerprint: `human:${newId()}` },
        this.human(tenant, role),
        {
          id: newId(),
          organizationId: tenant.organizationId,
          dealId,
          now: new Date().toISOString(),
        },
      );
    } catch (error) {
      translate(error);
    }
    await this.findings.insert(
      tenant,
      finding,
      this.audit(tenant, finding, 'finding.created', requestId),
    );
    return finding;
  }

  /**
   * Drafts proposed by scanners, heuristics or models. Idempotent by
   * fingerprint, so re-running a scan creates nothing new. Never reviews.
   */
  async recordProposals(
    tenant: TenantContext,
    dealId: string,
    proposals: readonly ProposedFinding[],
    actor: Exclude<FindingActor, { kind: 'HUMAN' }>,
    requestId: string,
  ): Promise<{ created: Finding[]; existing: number }> {
    await this.access.require(tenant, dealId, canDraftFindings, {
      action: 'finding.created',
      requestId,
    });
    return this.insertProposals(tenant, dealId, proposals, actor, requestId);
  }

  /** Record proposals once access has been checked by the caller. */
  private async insertProposals(
    tenant: TenantContext,
    dealId: string,
    proposals: readonly ProposedFinding[],
    actor: Exclude<FindingActor, { kind: 'HUMAN' }>,
    requestId: string,
  ): Promise<{ created: Finding[]; existing: number }> {
    const created: Finding[] = [];
    let existing = 0;
    for (const proposal of proposals) {
      if (await this.findings.findByFingerprint(tenant, dealId, proposal.fingerprint)) {
        existing += 1;
        continue;
      }
      await this.requireResolvable(tenant, dealId, proposal.evidence);
      let finding: Finding;
      try {
        finding = createDraft(proposal, actor, {
          id: newId(),
          organizationId: tenant.organizationId,
          dealId,
          now: new Date().toISOString(),
        });
      } catch (error) {
        translate(error);
      }
      await this.findings.insert(
        tenant,
        finding,
        this.audit(tenant, finding, 'finding.drafted', requestId),
      );
      created.push(finding);
    }
    return { created, existing };
  }

  /**
   * One register (pilot bug 11): document-review findings a person accepted
   * become register drafts, so they get a valuation direction and a price
   * like any other finding. Idempotent by fingerprint (`document:<id>`); the
   * citations are re-verified; nothing is priced or accepted here.
   */
  async fromDocumentReview(tenant: TenantContext, dealId: string, requestId: string): Promise<{ created: number; existing: number }> {
    // A reviewer who accepted the claim may bring it in, as may anyone who drafts findings.
    await this.access.require(tenant, dealId, (role) => canDraftFindings(role) || canReviewFindings(role), { action: 'finding.from_document_review', requestId });
    const accepted = await withTenant(this.prisma, tenant, (tx) =>
      // whole-set: the calculation reads every accepted finding of the pact
      tx.documentFinding.findMany({
        where: { dealId, status: 'ACCEPTED' },
        orderBy: { createdAt: 'asc' },
        select: { id: true, title: true, summary: true, severity: true, citations: true, promptId: true, promptVersion: true, reviewerDisplayName: true },
      }),
    );
    if (accepted.length === 0) return { created: 0, existing: 0 };
    const proposals: ProposedFinding[] = accepted.map((finding) => ({
      domain: 'LEGAL',
      title: finding.title,
      description: `${finding.summary} Accepted in document review${finding.reviewerDisplayName ? ` by ${finding.reviewerDisplayName}` : ''}; decide its valuation direction and price here.`,
      severity: finding.severity,
      confidence: 'HIGH',
      origin: 'AI',
      fingerprint: documentReviewFingerprint(finding.id),
      pricedRisk: null,
      direction: null,
      evidence: (finding.citations as unknown as DocumentCitation[]).map((citation) => ({
        evidenceItemId: null,
        documentCitation: {
          documentId: citation.documentId,
          pageNumber: citation.pageNumber,
          quote: citation.quote,
          quoteHash: citation.quoteHash,
          charStart: citation.charStart,
          charEnd: citation.charEnd,
        },
        commitSha: null,
        toolName: 'document-review',
        toolVersion: `${finding.promptId}@${finding.promptVersion}`,
        rulesetVersion: null,
        path: null,
        lineStart: null,
        lineEnd: null,
      })),
    }));
    const recorded = await this.insertProposals(tenant, dealId, proposals, { kind: 'AI', promptVersion: accepted[0]?.promptVersion ?? 'unknown' }, requestId);
    return { created: recorded.created.length, existing: recorded.existing };
  }

  /** How many accepted document-review findings are not in the register yet (for the Findings page banner). */
  async pendingFromDocumentReview(tenant: TenantContext, dealId: string, requestId: string): Promise<{ pending: number }> {
    await this.access.require(tenant, dealId, canReadFindings, { action: 'finding.list', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      // whole-set: the calculation reads every accepted finding of the pact
      const accepted = await tx.documentFinding.findMany({ where: { dealId, status: 'ACCEPTED' }, select: { id: true } });
      if (accepted.length === 0) return { pending: 0 };
      const present = await tx.finding.count({ where: { dealId, fingerprint: { in: accepted.map((row) => documentReviewFingerprint(row.id)) } } });
      return { pending: accepted.length - present };
    });
  }

  /**
   * Run the deal's pack finding rules over its current pack evidence and
   * record what they propose as DRAFT findings (idempotent by fingerprint:
   * a re-run creates nothing new). Deterministic, no model; humans decide.
   */
  async runPackRules(tenant: TenantContext, dealId: string, requestId: string) {
    await this.access.require(tenant, dealId, canDraftFindings, { action: 'finding.pack_rules_run', requestId });
    const { pack, rules, evidence: rows, pages } = await withTenant(this.prisma, tenant, async (tx) => {
      const seller = await tx.dealParty.findFirst({ where: { dealId, role: 'SELLER' }, select: { companyType: true } });
      const deal = await tx.deal.findFirst({ where: { id: dealId }, select: { packModules: true } });
      const type = seller?.companyType;
      // The pack's rules, then those of the modules the pact switched on (T-199), then those of the lenses its
      // selection has on (T-218); a lens that is off adds nothing, so its rules never run.
      const lenses = await readLensSelection(tx, dealId, this.lenses);
      const pack = applyLenses(applyModules(this.packs.packs[type && type !== 'OTHER' ? type : 'SOFTWARE_SAAS'], type, deal?.packModules ?? []), type, lenses.enabled, this.lenses);
      // An enabled lens may also name its consequence on a core rule's finding (T-217); off, the core rule is untouched.
      const rules = withLensFeedIns(
        pack.findingRules.map((id) => findingRule(id, this.packs.rules)),
        lenses.enabled,
      );
      const types = [...new Set(rules.flatMap((rule) => rule.evidenceTypes))];
      let found;
      try {
        found = await loadPackEvidence(tx, dealId, types);
      } catch (error) {
        if (error instanceof TooMuchPackEvidenceError) throw new PayloadTooLargeException('Too much evidence for one rule run');
        throw error;
      }
      // Pages only for rules that read documents, only from readable classes (never HR, pay or performance).
      const readsDocuments = rules.some((rule) => rule.readsDocuments);
      const pageRows = readsDocuments
        // whole-set: pack rules read every eligible page of the pact
        ? await tx.documentPage.findMany({
            where: { dealId, text: { not: null }, document: { status: 'AVAILABLE', dataClass: { in: [...RULE_READABLE_CLASSES] } } },
            select: { documentId: true, pageNumber: true, text: true, document: { select: { fileName: true, dataClass: true } } },
            orderBy: [{ documentId: 'asc' }, { pageNumber: 'asc' }],
          })
        : [];
      return {
        pack,
        rules,
        evidence: found,
        pages: pageRows.flatMap((page) =>
          page.text ? [{ documentId: page.documentId, pageNumber: page.pageNumber, text: page.text, documentName: page.document.fileName, classification: page.document.dataClass }] : [],
        ),
      };
    });
    const input = rows;
    // Quotes become citations only if they are really on the page (no model; same check as AI citations).
    const index = new SourceIndex(
      pages.map((page) => ({
        citationId: `${page.documentId}:${page.pageNumber}`,
        documentId: page.documentId,
        documentName: page.documentName,
        pageNumber: page.pageNumber,
        text: page.text,
        classification: page.classification,
      })),
    );
    const resolve = (quote: { documentId: string; pageNumber: number; quote: string }) => {
      const check = index.verify({ citationId: `${quote.documentId}:${quote.pageNumber}`, quote: quote.quote });
      if (!check.ok) return null;
      const { citationId: _id, ...citation } = check.citation;
      return citation;
    };
    const rulePages = pages.map((page) => ({ documentId: page.documentId, pageNumber: page.pageNumber, text: page.text }));
    const runs = rules.map((rule) => ruleProposals(rule, { evidence: input, pages: rulePages }, resolve));
    const proposals = runs.flatMap((run) => run.proposals);
    const recorded = await this.recordProposals(tenant, dealId, proposals, { kind: 'SYSTEM', component: 'pack-rules' }, requestId);
    await this.recordRuleClaims(tenant, dealId, runs.flatMap((run) => run.claims), requestId);
    return {
      pack: pack.id,
      rules: rules.map((rule) => ({ id: rule.id, version: rule.version })),
      evidenceRead: input.length,
      pagesRead: pages.length,
      unresolvedQuotes: runs.reduce((total, run) => total + run.unresolved, 0),
      created: recorded.created.length,
      existing: recorded.existing,
    };
  }

  /**
   * Claims a rule settled (T-083): one row per statement (origin PACK_RULE),
   * linked to its finding and evidence; a re-run updates the status if the
   * evidence changed, never duplicates. Claims are buyer-side (RLS).
   */
  private async recordRuleClaims(tenant: TenantContext, dealId: string, claims: RuleRunResult['claims'], requestId: string) {
    for (const { fingerprint, claim, evidenceIds } of claims) {
      const finding = await this.findings.findByFingerprint(tenant, dealId, fingerprint);
      if (!finding) continue;
      await withTenant(this.prisma, tenant, async (tx) => {
        const existing = await tx.dealClaim.findFirst({ where: { dealId, origin: 'PACK_RULE', statement: claim.statement } });
        if (existing && existing.status === claim.status && existing.findingIds.includes(finding.id)) return;
        const row = existing
          ? await tx.dealClaim.update({
              where: { id: existing.id },
              data: { status: claim.status, rationale: claim.rationale, evidenceItemIds: [...evidenceIds], findingIds: [...new Set([...existing.findingIds, finding.id])], version: { increment: 1 }, updatedBy: tenant.userId, updatedAt: new Date() },
            })
          : await tx.dealClaim.create({
              data: {
                organizationId: tenant.organizationId,
                dealId,
                statement: claim.statement,
                source: 'Pack rule',
                origin: 'PACK_RULE',
                status: claim.status,
                rationale: claim.rationale,
                evidenceItemIds: [...evidenceIds],
                findingIds: [finding.id],
                createdBy: tenant.userId,
                updatedBy: tenant.userId,
              },
            });
        await appendAuditEvent(tx, {
          organizationId: tenant.organizationId,
          dealId,
          actorUserId: tenant.userId,
          action: existing ? 'claim.updated' : 'claim.created',
          targetType: 'deal_claim',
          targetId: row.id,
          outcome: 'SUCCEEDED',
          requestId,
        });
      });
    }
  }

  async update(
    tenant: TenantContext,
    dealId: string,
    findingId: string,
    body: UpdateFindingBody,
    requestId: string,
  ) {
    const role = await this.access.require(tenant, dealId, canDraftFindings, {
      action: 'finding.updated',
      requestId,
    });
    const { finding: current } = await this.load(tenant, dealId, findingId);
    if (current.version !== body.expectedVersion) throw new ConflictException();
    const { expectedVersion: _version, ...patch } = body;
    if (patch.evidence) await this.requireResolvable(tenant, dealId, patch.evidence);
    let next: Finding;
    try {
      next = editDraft(current, patch, this.human(tenant, role), new Date().toISOString());
    } catch (error) {
      translate(error);
    }
    const saved = await this.findings.update(
      tenant,
      next,
      current.version,
      null,
      this.audit(tenant, next, 'finding.updated', requestId),
    );
    if (!saved) throw new ConflictException();
    return next;
  }

  async review(
    tenant: TenantContext,
    dealId: string,
    findingId: string,
    body: ReviewFindingBody,
    requestId: string,
  ) {
    const decision: ReviewDecision = body.decision;
    const role = await this.access.require(
      tenant,
      dealId,
      decision === 'SUBMITTED' ? canDraftFindings : canReviewFindings,
      { action: auditActionFor(decision), requestId },
    );
    const { finding: current } = await this.load(tenant, dealId, findingId);
    if (current.version !== body.expectedVersion) throw new ConflictException();
    if (decision === 'ACCEPTED') await this.requireResolvable(tenant, dealId, current.evidence);
    let result: ReturnType<typeof decide>;
    try {
      result = decide(
        current,
        decision,
        body.rationale,
        this.human(tenant, role),
        { reviewId: newId(), now: new Date().toISOString() },
        {
          ...(body.direction !== undefined ? { direction: body.direction } : {}),
          ...(body.directionRationale !== undefined ? { directionRationale: body.directionRationale } : {}),
        },
      );
    } catch (error) {
      translate(error);
    }
    const saved = await this.findings.update(
      tenant,
      result.finding,
      current.version,
      result.review,
      this.audit(tenant, result.finding, auditActionFor(decision), requestId),
    );
    if (!saved) throw new ConflictException();
    return result;
  }
}
