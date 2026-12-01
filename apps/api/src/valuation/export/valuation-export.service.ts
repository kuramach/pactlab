import { Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { isBuyerPersona, resolvePersona } from '@pactlab/calculations';
import { appendAuditEvent, balanceSheetItems, deals, withTenant, type PrismaClient, type TransactionClient } from '@pactlab/db';
import {
  isCounterpartyRole,
  permissionsForDealRole,
  trustLevelOf,
  type ConnectionOrigin,
  type DealRole,
  type Finding,
  type PartyRole,
  type TenantContext,
  type TrustLevel,
} from '@pactlab/domain';
import { DealAccess } from '../../deals/deal-access';
import { FINDINGS_REPOSITORY, type FindingsRepository } from '../../findings/findings.repository';
import { PRISMA } from '../../tokens';
import { VALUATION_REPOSITORY, type ValuationRepository } from '../valuation.repository';
import { ValuationService } from '../valuation.service';
import { scenarioWorkbook, type ExportFinding, type SourceRef } from './scenario-workbook';
import { NotRepresentableInExcelError, writeXlsx } from './xlsx';

const canReadValuation = (role: DealRole) => permissionsForDealRole(role).has('BUYER_ANALYSIS_READ');

/** The pact's owner team is the side that opened it; a counterparty is the other side. */
export function sideOf(role: DealRole, initiatedBy: string): PartyRole {
  const owner: PartyRole = initiatedBy === 'SELLER' ? 'SELLER' : 'BUYER';
  if (!isCounterpartyRole(role)) return owner;
  return owner === 'BUYER' ? 'SELLER' : 'BUYER';
}

const isTrustLevel = (value: number | null): value is TrustLevel => value !== null && value >= 1 && value <= 5;

/**
 * Export a valuation scenario to Excel (T-208): the stored latest run, deterministic, no model.
 * The export holds only what the exporting user's side may see, is stamped with the user, side
 * and versions, and is audited. Valuation is owner-side analysis, so counterparties are refused.
 */
@Injectable()
export class ValuationExportService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(ValuationService) private readonly valuation: ValuationService,
    @Inject(VALUATION_REPOSITORY) private readonly scenarios: ValuationRepository,
    @Inject(FINDINGS_REPOSITORY) private readonly findings: FindingsRepository,
  ) {}

  async exportXlsx(tenant: TenantContext, dealId: string, scenarioId: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, canReadValuation, { action: 'valuation.exported', requestId });
    const record = await this.scenarios.get(tenant, dealId, scenarioId);
    if (!record) throw new NotFoundException();
    const run = record.latestRun;
    if (!run) throw new UnprocessableEntityException({ code: 'RUN_FIRST' });
    const view = await this.valuation.get(tenant, dealId, scenarioId, requestId);

    const deal = await withTenant(this.prisma, tenant, (tx) => deals.get(tx, dealId));
    if (!deal) throw new NotFoundException();
    const side = sideOf(role, deal.initiatedBy);
    // Buyer-confidential content is read only for a buyer-side export: a seller-side export never holds it.
    const buyerOnly = side === 'BUYER' ? { persona: await withTenant(this.prisma, tenant, (tx) => this.personaOf(tx, tenant, dealId)), confirmedValue: view.confirmedValue } : null;
    const findingIds = [...new Set([...run.inputs.adjustments.map((adjustment) => adjustment.findingId), ...(buyerOnly?.confirmedValue.items.map((item) => item.findingId) ?? [])])];
    const found: Finding[] = [];
    for (const id of findingIds) {
      const hit = await this.findings.get(tenant, dealId, id);
      if (hit) found.push(hit.finding);
    }
    const loaded = await withTenant(this.prisma, tenant, async (tx) => {
      const itemCitations = await this.itemCitations(tx, dealId, run.inputs.balanceSheetItems ?? []);
      const sources = await this.sources(tx, dealId, found, [...itemCitations.values()].map((citation) => citation.documentId));
      const me = await tx.user.findUnique({ where: { id: tenant.userId }, select: { displayName: true } });
      return { itemCitations, sources, exporter: me?.displayName ?? 'Pactlab user' };
    });

    const findings = new Map<string, ExportFinding>(
      found.map((finding) => [
        finding.id,
        { id: finding.id, title: finding.title, domain: finding.domain, severity: finding.severity, direction: finding.direction, sources: finding.evidence.map((link) => loaded.sources.ofLink(link)) },
      ]),
    );
    const balanceSheetSources = new Map<string, SourceRef>([...loaded.itemCitations].map(([itemId, citation]) => [itemId, loaded.sources.ofPage(citation.documentId, citation.pageNumber)]));
    const exportedAt = new Date().toISOString();
    const model = scenarioWorkbook({
      side,
      exportedBy: { userId: tenant.userId, name: loaded.exporter },
      exportedAt,
      pact: { name: deal.name, targetName: deal.targetName },
      scenario: record.scenario,
      run,
      stale: view.stale === true,
      sourceWithdrawn: view.sourceWithdrawn.length > 0,
      assumptionsBy: record.assumptionSets.find((set) => set.version === run.assumptionVersion)?.createdBy ?? 'unknown',
      findings,
      balanceSheetSources,
      buyerOnly,
    });
    let bytes: Uint8Array;
    try {
      bytes = await writeXlsx(model, { createdAt: exportedAt });
    } catch (error) {
      if (error instanceof NotRepresentableInExcelError) throw new UnprocessableEntityException({ code: 'NOT_REPRESENTABLE_IN_EXCEL' });
      throw error;
    }
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'valuation.exported',
        targetType: 'valuation_scenario',
        targetId: scenarioId,
        outcome: 'SUCCEEDED',
        requestId,
      }),
    );
    const safeName = record.scenario.name.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'scenario';
    return { bytes, fileName: `${safeName}-v${record.scenario.version}.xlsx` };
  }

  private async personaOf(tx: TransactionClient, tenant: TenantContext, dealId: string) {
    const [deal, organization] = await Promise.all([
      tx.deal.findUnique({ where: { id: dealId }, select: { persona: true } }),
      tx.organization.findUnique({ where: { id: tenant.organizationId }, select: { defaultPersona: true } }),
    ]);
    return resolvePersona(isBuyerPersona(deal?.persona) ? deal.persona : null, isBuyerPersona(organization?.defaultPersona) ? organization.defaultPersona : null);
  }

  /** Each linked item's citation at the version the run used. */
  private async itemCitations(tx: TransactionClient, dealId: string, items: readonly { itemId: string; itemVersion: number }[]) {
    const citations = new Map<string, { documentId: string; pageNumber: number }>();
    if (items.length === 0) return citations;
    const history = await balanceSheetItems.history(tx, dealId);
    for (const item of items) {
      const version = history.find((row) => row.itemId === item.itemId && row.version === item.itemVersion);
      if (version) citations.set(item.itemId, { documentId: version.citation.documentId, pageNumber: version.citation.pageNumber });
    }
    return citations;
  }

  /** Names and trust levels of the documents and evidence records the exported figures cite. */
  private async sources(tx: TransactionClient, dealId: string, findings: readonly Finding[], itemDocumentIds: readonly string[]) {
    const links = findings.flatMap((finding) => finding.evidence);
    const evidenceIds = [...new Set(links.flatMap((link) => (link.evidenceItemId ? [link.evidenceItemId] : [])))];
    const documentIds = [...new Set([...links.flatMap((link) => (link.documentCitation ? [link.documentCitation.documentId] : [])), ...itemDocumentIds])];
    const [records, documents, rinsed] = await Promise.all([
      evidenceIds.length
        ? // bounded: the evidence records the scenario's linked findings cite (a few per accepted finding)
          // void-ok: records by id that a citation names; a withdrawn one still explains where the figure came from
          tx.evidenceItem.findMany({
            where: { dealId, id: { in: evidenceIds } },
            select: { id: true, evidenceType: true, sourceRecordId: true, trustLevel: true, providerPullId: true, connection: { select: { displayName: true, provider: true, origin: true } } },
          })
        : [],
      documentIds.length
        ? // bounded: the documents the scenario's findings and balance-sheet items cite
          tx.document.findMany({ where: { dealId, id: { in: documentIds } }, select: { id: true, fileName: true } })
        : [],
      documentIds.length
        ? // bounded: provenance rows of the cited documents (one per rinsed set a document came through)
          tx.documentProvenance.findMany({ where: { dealId, documentId: { in: documentIds } }, select: { documentId: true } })
        : [],
    ]);
    const recordById = new Map(records.map((row) => [row.id, row]));
    const nameById = new Map(documents.map((row) => [row.id, row.fileName]));
    const rinsedIds = new Set(rinsed.map((row) => row.documentId));
    const ofPage = (documentId: string, pageNumber: number): SourceRef => ({
      label: `${nameById.get(documentId) ?? `Document ${documentId}`}, p. ${pageNumber}`,
      trustLevel: trustLevelOf({ kind: 'document', rinsed: rinsedIds.has(documentId) }),
    });
    const ofLink = (link: Finding['evidence'][number]): SourceRef => {
      if (link.documentCitation) return ofPage(link.documentCitation.documentId, link.documentCitation.pageNumber);
      const row = link.evidenceItemId ? recordById.get(link.evidenceItemId) : undefined;
      if (!row) return { label: `Evidence ${link.evidenceItemId ?? 'unknown'}`, trustLevel: null };
      const where = [link.commitSha ? `commit ${link.commitSha.slice(0, 12)}` : null, link.path ? `${link.path}${link.lineStart ? `:${link.lineStart}${link.lineEnd && link.lineEnd !== link.lineStart ? `-${link.lineEnd}` : ''}` : ''}` : null].filter(Boolean).join(' ');
      const stored = row.trustLevel;
      return {
        label: `${row.connection.displayName} (${row.connection.provider}): ${row.evidenceType} ${row.sourceRecordId}${where ? `, ${where}` : ''}; via ${link.toolName} ${link.toolVersion}`,
        trustLevel: isTrustLevel(stored)
          ? stored
          : trustLevelOf({ kind: 'evidence', provider: row.connection.provider, origin: row.connection.origin as ConnectionOrigin, providerPullId: row.providerPullId, rinsed: false }),
      };
    };
    return { ofPage, ofLink };
  }
}
