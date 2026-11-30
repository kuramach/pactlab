import { createHash } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { PROHIBITED_CLASSIFICATIONS } from '@pactlab/ai';
import { trailingPnl } from '@pactlab/calculations';
import { CONFIRMATION_FIGURE_EVIDENCE_TYPE, CONFIRMATION_FOOTING_SIGNAL, CONFIRMATION_INCONSISTENT_SIGNAL, VALUATION_DIRECTION_MAP } from '@pactlab/connectors';
import type { ClosingChecklistItemView, ConfirmationFigureView, ConfirmationSourceView, ConfirmationView, IntegritySignalView, WaiveItemBody } from '@pactlab/contracts';
import { appendAuditEvent, balanceSheetItems, withTenant, type PrismaClient, type TransactionClient } from '@pactlab/db';
import {
  CONFIRMATION_ENGINE_VERSION,
  claimedDate,
  confirmFigure,
  confirmationOutcome,
  duplicatesWithDifferentFigures,
  isCounterpartyRole,
  metadataAnomalies,
  newId,
  permissionsForDealRole,
  statedFigures,
  type ConfirmedFigure,
  type DealRole,
  type DocumentCitation,
  type FigureInput,
  type FigureSource,
  type FindingEvidenceLink,
  type IntegritySignal,
  type ProposedFinding,
  type TenantContext,
  type ThirdPartyAnswer,
  type ConfirmationAnswer,
} from '@pactlab/domain';
import { PDFDocument } from 'pdf-lib';
import { DealAccess } from '../deals/deal-access';
import { DocumentsService } from '../documents/documents.service';
import { DOCUMENT_OBJECT_STORE, type DocumentObjectStore } from '../documents/documents.repository';
import { FindingsService } from '../findings/findings.service';
import { PhasesService } from '../phases/phases.service';
import { loadImportedPnl } from '../qoe/pnl-evidence';
import { QoeService } from '../qoe/qoe.service';
import { PRISMA } from '../tokens';
import { closingConfirmation, confirmationMark, type RunInputs } from './confirmation-state';

const canRead = (role: DealRole) => permissionsForDealRole(role).has('BUYER_ANALYSIS_READ');
const canRun = (role: DealRole) => canRead(role) && permissionsForDealRole(role).has('DEAL_WRITE') && !isCounterpartyRole(role);
/** A waiver is the buyer's informed choice: the deal lead records it. */
const canWaive = (role: DealRole) => role === 'DEAL_LEAD';
const PROHIBITED = new Set<string>(PROHIBITED_CLASSIFICATIONS);

/** Bounds on what one run reads: documents compared for near-duplicates, and PDFs whose metadata is read. */
const MAX_DOCUMENTS = 200;
const PAGES_PER_DOCUMENT = 3;
const MAX_METADATA_FILES = 50;
const MAX_METADATA_BYTES = 10 * 1024 * 1024;
const MAX_CLAIM_SOURCES = 25;

type IntegrityRecord = IntegritySignalView;

const TOOL = { commitSha: null, toolName: 'pactlab-confirmation', toolVersion: CONFIRMATION_ENGINE_VERSION, rulesetVersion: null, path: null, lineStart: null, lineEnd: null } as const;
/** What a run stores about an answer: never the request's address or figures beyond what the figure shows. */
const answerOnly = (answer: ThirdPartyAnswer): ThirdPartyAnswer => ({ confirmationId: answer.confirmationId, counterparty: answer.counterparty, outcome: answer.outcome, evidenceItemId: answer.evidenceItemId, findingId: answer.findingId });
const plain = (value: string) => value.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');

/**
 * Buyer protection at close (T-197, ADR 0072). The confirmation pass judges every material figure
 * the valuation and bridge rely on — provenance, footing across the documents that should agree,
 * and whether it is evidence or a claim — and surfaces document-level integrity signals. An
 * inconsistency becomes a finding through VALUATION_DIRECTION_MAP. The closing checklist derived
 * from it completes only by a passed confirmation or a recorded waiver. Buyer-confidential.
 */
@Injectable()
export class ConfirmationService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(PhasesService) private readonly phases: PhasesService,
    @Inject(QoeService) private readonly qoe: QoeService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(FindingsService) private readonly findings: FindingsService,
    @Inject(DOCUMENT_OBJECT_STORE) private readonly store: DocumentObjectStore,
  ) {}

  async view(tenant: TenantContext, dealId: string, requestId: string): Promise<ConfirmationView> {
    const role = await this.access.require(tenant, dealId, canRead, { action: 'confirmation.viewed', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      const state = await closingConfirmation(tx, dealId);
      const mark = state.run ? await confirmationMark(tx, dealId) : null;
      const figures = state.run?.figures ?? [];
      const source = (item: FigureSource): ConfirmationSourceView => ({ kind: item.kind, label: item.label, documentId: item.documentId, pageNumber: item.pageNumber, evidenceItemIds: [...item.evidenceItemIds] });
      const checklist = state.items.map(
        (item): ClosingChecklistItemView => ({
          key: item.key,
          kind: item.kind,
          title: item.title,
          confirms: item.confirms,
          reason: item.reason,
          state: item.state,
          evidence: item.evidence.slice(0, MAX_CLAIM_SOURCES).map(source),
          waiver: item.waiver ? { reason: item.waiver.reason, byName: item.waiver.by, at: item.waiver.at } : null,
          canWaive: canWaive(role) && item.kind !== 'JOINT' && item.state !== 'CONFIRMED',
        }),
      );
      return {
        engineVersion: CONFIRMATION_ENGINE_VERSION,
        run: state.run ? { id: state.run.id, runAt: state.run.runAt.toISOString(), runByName: state.names.get(state.run.runBy) ?? null, stale: mark !== state.run.evidenceMark } : null,
        summary: {
          confirmed: figures.filter((figure) => figure.status === 'CONFIRMED').length,
          inconsistent: figures.filter((figure) => figure.status === 'INCONSISTENT').length,
          unconfirmed: figures.filter((figure) => figure.status === 'UNCONFIRMED').length,
          open: state.open.length,
          waived: state.waived.length,
        },
        figures: figures.map(
          (figure): ConfirmationFigureView => ({
            key: figure.key,
            kind: figure.kind,
            label: figure.label,
            value: figure.value,
            currency: figure.currency,
            status: figure.status,
            reason: figure.reason,
            provenance: figure.provenance,
            footing: figure.footing,
            footingNote: figure.footingNote,
            claim: figure.claim,
            handSourced: figure.handSourced,
            sources: figure.sources.map(source),
            integrity: [...figure.integrity],
            findingId: figure.findingId,
          }),
        ),
        integrity: (state.run?.integrity ?? []) as IntegritySignalView[],
        checklist,
        canRun: canRun(role),
        canWaive: canWaive(role),
      };
    });
  }

  /** Run the pass explicitly: judge every material figure, store the run, and draft findings for inconsistencies. */
  async run(tenant: TenantContext, dealId: string, requestId: string): Promise<ConfirmationView> {
    await this.access.require(tenant, dealId, canRun, { action: 'confirmation.run', requestId });
    // Conflicts between the imported P&L and a filed statement are QoE's to draft; raise any not yet raised.
    await this.qoe.raisePnlConflicts(tenant, dealId, requestId);
    const [claims, qoe, intake] = await Promise.all([this.phases.claims(tenant, dealId, requestId), this.qoe.view(tenant, dealId, requestId), this.documents.intake(tenant, dealId, requestId)]);
    const gathered = await withTenant(this.prisma, tenant, async (tx) => {
      const integrity = await this.integrity(tx, dealId);
      const inputs: FigureInput[] = [];
      const docSignals = (sources: readonly FigureSource[]) => [...new Set(sources.flatMap((item) => (item.documentId ? (integrity.byDocument.get(item.documentId) ?? []) : [])))];
      const names = await this.documentNames(tx, dealId);
      const answers = await this.thirdPartyAnswers(tx, dealId);
      const pageSource = (citation: { documentId: string; pageNumber: number }): FigureSource => ({ kind: 'DOCUMENT_PAGE', label: `${names.get(citation.documentId) ?? 'Document'}, page ${citation.pageNumber}`, documentId: citation.documentId, pageNumber: citation.pageNumber, evidenceItemIds: [] });

      // (1) Claims: what the seller said, each with the evidence that bears on it.
      const findingIds = [...new Set(claims.items.flatMap((claim) => claim.findings.map((finding) => finding.id)))];
      // bounded: the findings the claims link (one or two per claim)
      const findingRows = findingIds.length ? await tx.finding.findMany({ where: { dealId, id: { in: findingIds } }, select: { id: true, evidenceVersion: true } }) : [];
      // bounded: the current evidence links of those findings (a handful each)
      const links = findingRows.length ? await tx.findingEvidenceLink.findMany({ where: { dealId, OR: findingRows.map((row) => ({ findingId: row.id, findingVersion: row.evidenceVersion })) }, orderBy: [{ findingId: 'asc' }, { ordinal: 'asc' }] }) : [];
      const evidenceIds = [...new Set([...claims.items.flatMap((claim) => claim.evidenceItemIds), ...links.flatMap((link) => (link.evidenceItemId ? [link.evidenceItemId] : []))])];
      // bounded: the evidence records those claims and links cite
      // void-ok: labels the records a claim cites by id, so the buyer sees what it rests on
      const evidence = evidenceIds.length ? await tx.evidenceItem.findMany({ where: { dealId, id: { in: evidenceIds } }, select: { id: true, evidenceType: true } }) : [];
      const typeOf = new Map(evidence.map((row) => [row.id, row.evidenceType]));
      const rowsSource = (ids: readonly string[]): FigureSource[] => {
        const byType = new Map<string, string[]>();
        for (const id of ids) byType.set(typeOf.get(id) ?? 'evidence', [...(byType.get(typeOf.get(id) ?? 'evidence') ?? []), id]);
        return [...byType].map(([type, group]) => ({ kind: 'EVIDENCE', label: `${group.length} record${group.length === 1 ? '' : 's'} (${type})`, documentId: null, pageNumber: null, evidenceItemIds: group }));
      };
      for (const claim of claims.items) {
        const claimLinks = links.filter((link) => claim.findings.some((finding) => finding.id === link.findingId));
        const pages = claimLinks.flatMap((link) => (link.documentCitation ? [pageSource(link.documentCitation as unknown as DocumentCitation)] : []));
        const unique = [...new Map(pages.map((page) => [`${page.documentId}:${page.pageNumber}`, page])).values()];
        const ids = [...new Set([...claim.evidenceItemIds, ...claimLinks.flatMap((link) => (link.evidenceItemId ? [link.evidenceItemId] : []))])];
        const sources = [...unique, ...rowsSource(ids)].slice(0, MAX_CLAIM_SOURCES);
        inputs.push({
          key: `claim:${claim.id}`,
          kind: 'CLAIM',
          label: claim.statement.slice(0, 300),
          value: null,
          currency: null,
          sources,
          footing: claim.status === 'CONTRADICTED' ? 'DISAGREES' : claim.status === 'VERIFIED' ? 'AGREES' : 'NOT_CHECKED',
          footingNote: claim.rationale,
          claim: { status: claim.status, origin: claim.origin },
          integrity: docSignals(sources),
          findingId: claim.findings[0]?.id ?? null,
          thirdParty: answers.filter((answer) => ids.includes(answer.evidenceItemId)).map(answerOnly),
        });
      }

      // (2) The figures the valuation reads: trailing revenue and EBITDA from the imported P&L.
      const imported = await loadImportedPnl(tx, dealId);
      const trailing = trailingPnl(imported.periods);
      if (!('unavailable' in trailing)) {
        const files = new Map<string, string[]>();
        for (const id of trailing.evidenceIds) {
          const file = imported.fileOf.get(id)?.fileName ?? 'Imported P&L';
          files.set(file, [...(files.get(file) ?? []), id]);
        }
        const rows: FigureSource[] = [...files].map(([file, ids]) => ({ kind: 'IMPORT_ROWS', label: `${file} (${ids.length} rows, ${trailing.from}–${trailing.to})`, documentId: null, pageNumber: null, evidenceItemIds: ids }));
        const period = `${trailing.from}${trailing.to !== trailing.from ? `–${trailing.to}` : ''}`;
        inputs.push({ key: 'basis:revenue', kind: 'VALUATION_BASIS', label: `Trailing revenue (${period})`, value: trailing.revenue, currency: qoe.currency, sources: rows, footing: 'NOT_CHECKED', footingNote: null, claim: null, integrity: [], findingId: null });
        // Footing: the filed statements that state the same periods must agree with the import (QoE, T-149).
        const covered = qoe.schedule.filter((row) => trailing.periods.includes(row.period));
        const conflicts = qoe.conflicts.filter((conflict) => trailing.periods.includes(conflict.period));
        const filed = covered.flatMap((row) => (row.reported ? [pageSource(row.reported.citation)] : []));
        const sources = [...rows, ...filed];
        inputs.push({
          key: 'basis:ebitda',
          kind: 'VALUATION_BASIS',
          label: `Trailing EBITDA (${period})`,
          value: trailing.ebitda,
          currency: qoe.currency,
          sources,
          footing: conflicts.length ? 'DISAGREES' : filed.length ? 'AGREES' : 'NOT_CHECKED',
          footingNote: conflicts.length ? conflicts.map((conflict) => `${conflict.period}: imported ${conflict.imported}, filed ${conflict.filed}`).join('; ') : null,
          claim: null,
          integrity: docSignals(filed),
          findingId: conflicts.find((conflict) => conflict.findingId)?.findingId ?? null,
        });
      }

      // (3) The bridge: every confirmed balance-sheet line (cash, debt, debt-like), on its cited page.
      const items = await balanceSheetItems.list(tx, dealId);
      // bounded: the pages those lines cite (one each)
      const pages = items.length ? await tx.documentPage.findMany({ where: { dealId, OR: items.map((item) => ({ documentId: item.citation.documentId, pageNumber: item.citation.pageNumber })) }, select: { documentId: true, pageNumber: true, text: true } }) : [];
      for (const item of items) {
        const page = pages.find((row) => row.documentId === item.citation.documentId && row.pageNumber === item.citation.pageNumber);
        const onPage = page?.text?.includes(item.citation.quote) ?? false;
        const stated = statedFigures(item.citation.quote);
        const amount = plain(item.amount);
        // A bank's own answer for this cash line: the same date, currency and figure the request stated (T-200m).
        const matched =
          item.kind === 'CASH'
            ? answers.filter((answer) => answer.kind === 'BANK_BALANCE' && answer.asOf === item.asOf && answer.currency === item.currency && plain(answer.statedAmount) === amount)
            : [];
        const sources: FigureSource[] = [
          pageSource(item.citation),
          ...matched.map((answer) => ({ kind: 'EVIDENCE' as const, label: `Answered directly by ${answer.counterparty}`, documentId: null, pageNumber: null, evidenceItemIds: [answer.evidenceItemId] })),
        ];
        inputs.push({
          key: `bridge:${item.id}`,
          kind: 'BRIDGE_LINE',
          label: `${item.label} (${item.kind === 'CASH' ? 'cash' : item.kind === 'DEBT' ? 'debt' : 'debt-like'}, ${item.asOf})`,
          value: item.amount,
          currency: item.currency,
          sources,
          footing: !onPage ? 'DISAGREES' : stated.has(amount) ? 'AGREES' : 'NOT_CHECKED',
          footingNote: !onPage ? `The quote cited on page ${item.citation.pageNumber} is no longer on that page.` : null,
          claim: null,
          integrity: docSignals(sources),
          findingId: null,
          thirdParty: matched.map(answerOnly),
        });
      }
      return { inputs, integrity: integrity.signals };
    });

    const judged = gathered.inputs.map(confirmFigure);
    const figures: ConfirmedFigure[] = [];
    for (const figure of judged) figures.push(figure.status === 'INCONSISTENT' && !figure.findingId ? { ...figure, findingId: await this.raise(tenant, dealId, figure, requestId) } : figure);

    const required = intake.checklist.filter((item) => item.need === 'REQUIRED').map((item) => ({ id: item.id, label: item.label, state: item.state, documentIds: [...item.documentIds] }));
    const peg = qoe.workingCapital.peg ? { amount: qoe.workingCapital.peg.amount, currency: qoe.workingCapital.currency, derivation: qoe.workingCapital.peg.derivation } : null;
    const runInputs: RunInputs = { pack: intake.pack.id, required, workingCapitalPeg: peg };
    await withTenant(this.prisma, tenant, async (tx) => {
      const id = newId();
      await tx.confirmationRun.create({
        data: { id, organizationId: tenant.organizationId, dealId, engineVersion: CONFIRMATION_ENGINE_VERSION, figures: figures as never, integrity: gathered.integrity as never, inputs: runInputs as never, evidenceMark: await confirmationMark(tx, dealId), runBy: tenant.userId },
      });
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'confirmation.run', targetType: 'confirmation_run', targetId: id, outcome: 'SUCCEEDED', requestId });
    });
    return this.view(tenant, dealId, requestId);
  }

  /**
   * The pact's answered independent confirmations (T-200h, T-200m), read as agreeing or disagreeing with the
   * figure they were asked about, each with its level-4 evidence and the draft a disagreement raised.
   */
  private async thirdPartyAnswers(tx: TransactionClient, dealId: string) {
    // bounded: a pact's answered confirmation requests; a handful.
    const rows = await tx.thirdPartyConfirmation.findMany({
      where: { dealId, status: 'ANSWERED', answer: { in: ['AGREED', 'DISAGREED'] }, evidenceItemId: { not: null } },
      orderBy: { answeredAt: 'asc' },
      take: 200,
    });
    // bounded: at most one draft per request above.
    const drafts = rows.length ? await tx.finding.findMany({ where: { dealId, fingerprint: { in: rows.map((row) => `confirmation:${row.id}`) } }, select: { id: true, fingerprint: true } }) : [];
    const draftOf = new Map(drafts.map((draft) => [draft.fingerprint, draft.id]));
    return rows.flatMap((row) => {
      const outcome = confirmationOutcome({ statedAmount: row.statedAmount.toString(), answer: row.answer as ConfirmationAnswer, answerAmount: row.answerAmount?.toString() ?? null });
      if (outcome.kind === 'DECLINED' || !row.evidenceItemId) return [];
      return [
        {
          confirmationId: row.id,
          counterparty: row.counterpartyName,
          outcome: outcome.kind === 'DISAGREED' ? 'DISAGREES' : 'AGREES',
          evidenceItemId: row.evidenceItemId,
          findingId: draftOf.get(`confirmation:${row.id}`) ?? null,
          kind: row.kind,
          asOf: row.asOf ? row.asOf.toISOString().slice(0, 10) : null,
          currency: row.currency,
          statedAmount: row.statedAmount.toString(),
        } satisfies ThirdPartyAnswer & Record<string, unknown>,
      ];
    });
  }

  /** An inconsistency, or a failed footing, becomes a DRAFT finding through the direction map; a person prices and decides it. */
  private async raise(tenant: TenantContext, dealId: string, figure: ConfirmedFigure, requestId: string): Promise<string | null> {
    const signal = figure.footing === 'DISAGREES' || figure.claim?.status === 'CONTRADICTED' ? CONFIRMATION_INCONSISTENT_SIGNAL : CONFIRMATION_FOOTING_SIGNAL;
    const rule = VALUATION_DIRECTION_MAP[CONFIRMATION_FIGURE_EVIDENCE_TYPE]?.find((candidate) => candidate.signal === signal);
    if (!rule) return null;
    const links = await withTenant(this.prisma, tenant, (tx) => this.links(tx, dealId, figure));
    if (links.length === 0) return null;
    const digest = createHash('sha256').update(JSON.stringify([figure.value, figure.footingNote, figure.sources.map((item) => [item.documentId, item.pageNumber, item.evidenceItemIds])])).digest('hex').slice(0, 16);
    const compared = figure.sources.map((item) => item.label).join('; ');
    const proposal: ProposedFinding = {
      domain: 'FINANCIAL',
      title: `${signal === CONFIRMATION_INCONSISTENT_SIGNAL ? 'Inconsistent figure' : 'Footing failed'}: ${figure.label}`.slice(0, 160),
      description: `${figure.reason}${figure.footingNote ? ` ${figure.footingNote}.` : ''} Documents compared: ${compared}. Found by the evidence confirmation pass (${CONFIRMATION_ENGINE_VERSION}) before close; a person decides it.`.slice(0, 4000),
      severity: figure.kind === 'CLAIM' ? 'MEDIUM' : 'HIGH',
      confidence: 'HIGH',
      origin: 'HEURISTIC',
      fingerprint: `confirmation:${figure.key}:${signal}:${digest}`,
      evidence: links,
      pricedRisk: null,
      direction: rule.defaultDirection,
      directionRationale: rule.rationale ?? null,
      valueConfirmation: null,
    };
    const { created } = await this.findings.recordProposals(tenant, dealId, [proposal], { kind: 'SYSTEM', component: `confirmation@${CONFIRMATION_ENGINE_VERSION}` }, requestId);
    if (created[0]) return created[0].id;
    const existing = await withTenant(this.prisma, tenant, (tx) => tx.finding.findFirst({ where: { dealId, fingerprint: proposal.fingerprint }, select: { id: true } }));
    return existing?.id ?? null;
  }

  /** The finding cites what the figure rests on: its records, and the exact quote of a bridge line. */
  private async links(tx: TransactionClient, dealId: string, figure: ConfirmedFigure): Promise<FindingEvidenceLink[]> {
    const ids = [...new Set(figure.sources.flatMap((item) => item.evidenceItemIds))].slice(0, MAX_CLAIM_SOURCES);
    const out: FindingEvidenceLink[] = ids.map((evidenceItemId) => ({ ...TOOL, evidenceItemId, documentCitation: null }));
    if (figure.kind === 'BRIDGE_LINE') {
      const item = (await balanceSheetItems.list(tx, dealId)).find((row) => `bridge:${row.id}` === figure.key);
      if (item) out.push({ ...TOOL, evidenceItemId: null, documentCitation: item.citation });
    }
    return out;
  }

  private async documentNames(tx: TransactionClient, dealId: string): Promise<Map<string, string>> {
    // bounded: the pact's readable documents, capped
    const rows = await tx.document.findMany({ where: { dealId, status: 'AVAILABLE' }, select: { id: true, fileName: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 1000 });
    return new Map(rows.map((row) => [row.id, row.fileName]));
  }

  /**
   * Document-level integrity signals: the conversion audit Rinse carried in at injection (source
   * discrepancies, resolved mismatches), near-duplicates with different figures, and file dates
   * inconsistent with the date a document states. Signals to read, never conclusions.
   */
  private async integrity(tx: TransactionClient, dealId: string): Promise<{ signals: IntegrityRecord[]; byDocument: Map<string, IntegritySignal[]> }> {
    const signals: IntegrityRecord[] = [];
    const [sets, provenance, documents] = await Promise.all([
      // bounded: one pact's rinsed sets (a few)
      tx.rinseSet.findMany({ where: { dealId }, select: { sourceDiscrepancies: true }, orderBy: { createdAt: 'asc' }, take: 50 }),
      // bounded: one row per rinsed document, capped
      tx.documentProvenance.findMany({ where: { dealId }, select: { documentId: true, entry: true }, orderBy: { createdAt: 'asc' }, take: 1000 }),
      tx.document.findMany({ where: { dealId, status: 'AVAILABLE', dataClass: { notIn: [...PROHIBITED] as never } }, select: { id: true, fileName: true, sha256: true, contentType: true, sizeBytes: true, objectKey: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: MAX_DOCUMENTS }),
    ]);
    const name = new Map(documents.map((document) => [document.id, document.fileName]));
    const signal = (kind: IntegritySignal, documentId: string, pageNumber: number | null, detail: string, other: string | null = null) =>
      signals.push({ signal: kind, documentId, documentName: name.get(documentId) ?? 'A document', pageNumber, detail, otherDocumentId: other, otherDocumentName: other ? (name.get(other) ?? 'A document') : null });

    for (const set of sets) {
      for (const discrepancy of (Array.isArray(set.sourceDiscrepancies) ? set.sourceDiscrepancies : []) as { documentId: string | null; label: string; page: number; stated: string; computed: string }[]) {
        if (discrepancy.documentId && name.has(discrepancy.documentId)) signal('SOURCE_DISCREPANCY', discrepancy.documentId, discrepancy.page, `${discrepancy.label}: stated ${discrepancy.stated}, its lines sum to ${discrepancy.computed}.`);
      }
    }
    for (const row of provenance) {
      const mismatches = ((row.entry as { audit?: { mismatches?: { kind: string; label: string; resolution: string }[] } | null }).audit?.mismatches ?? []).slice(0, 5);
      if (mismatches.length && name.has(row.documentId)) signal('CONVERSION_MISMATCH', row.documentId, null, mismatches.map((mismatch) => `${mismatch.label} (${mismatch.kind.toLowerCase().replaceAll('_', ' ')}, ${mismatch.resolution.toLowerCase()})`).join('; '));
    }

    // bounded: the first pages of the documents above, at most three each
    const pages = documents.length ? await tx.documentPage.findMany({ where: { dealId, documentId: { in: documents.map((document) => document.id) }, pageNumber: { lte: PAGES_PER_DOCUMENT } }, select: { documentId: true, pageNumber: true, text: true }, orderBy: [{ documentId: 'asc' }, { pageNumber: 'asc' }] }) : [];
    const textOf = (id: string) => pages.filter((page) => page.documentId === id && page.text).map((page) => page.text).join('\n') || null;
    for (const duplicate of duplicatesWithDifferentFigures(documents.map((document) => ({ id: document.id, name: document.fileName, sha256: document.sha256, text: textOf(document.id) })))) {
      const detail = `Shares ${Math.round(duplicate.similarity * 100)}% of its text with another document, but states different figures (here: ${duplicate.onlyHere.join(', ') || 'none'}; there: ${duplicate.onlyThere.join(', ') || 'none'}).`;
      signal('DUPLICATE_DIFFERS', duplicate.documentId, null, detail, duplicate.otherDocumentId);
      signal('DUPLICATE_DIFFERS', duplicate.otherDocumentId, null, detail, duplicate.documentId);
    }

    const pdfs = documents.filter((document) => document.contentType === 'application/pdf' && document.sizeBytes <= MAX_METADATA_BYTES).slice(-MAX_METADATA_FILES);
    for (const document of pdfs) {
      let created: Date | undefined;
      let modified: Date | undefined;
      try {
        const pdf = await PDFDocument.load(await this.store.get(document.objectKey), { ignoreEncryption: true, updateMetadata: false });
        created = pdf.getCreationDate();
        modified = pdf.getModificationDate();
      } catch {
        // A file whose metadata cannot be read is simply not checked; the run says nothing about it.
        continue;
      }
      const stated = claimedDate(textOf(document.id) ?? '');
      for (const detail of metadataAnomalies({ documentId: document.id, createdAt: created?.toISOString() ?? null, modifiedAt: modified?.toISOString() ?? null, claimedDate: stated })) signal('METADATA_ANOMALY', document.id, null, detail);
    }

    const byDocument = new Map<string, IntegritySignal[]>();
    for (const record of signals) byDocument.set(record.documentId, [...new Set([...(byDocument.get(record.documentId) ?? []), record.signal])]);
    return { signals: signals.slice(0, 500), byDocument };
  }

  /** The deal lead waives an open item: the buyer's informed choice, with who, when and a required reason. */
  async waive(tenant: TenantContext, dealId: string, body: WaiveItemBody, requestId: string): Promise<ConfirmationView> {
    await this.access.require(tenant, dealId, canWaive, { action: 'closing.item_waived', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const item = (await closingConfirmation(tx, dealId)).items.find((candidate) => candidate.key === body.itemKey);
      if (!item) throw new NotFoundException();
      if (item.kind === 'JOINT') throw new UnprocessableEntityException({ code: 'JOINT_ITEM', message: 'A joint closing condition is worked by both sides on Closing; one side cannot waive it.' });
      if (item.state === 'CONFIRMED') throw new ConflictException({ code: 'ALREADY_CONFIRMED' });
      if (item.state === 'WAIVED') throw new ConflictException({ code: 'ALREADY_WAIVED' });
      const id = newId();
      await tx.closingWaiver.create({ data: { id, organizationId: tenant.organizationId, dealId, itemKey: item.key, itemTitle: item.title.slice(0, 300), action: 'WAIVED', reason: body.reason, actor: tenant.userId } });
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'closing.item_waived', targetType: 'closing_waiver', targetId: id, outcome: 'SUCCEEDED', requestId });
    });
    return this.view(tenant, dealId, requestId);
  }

  async withdraw(tenant: TenantContext, dealId: string, itemKey: string, requestId: string): Promise<ConfirmationView> {
    await this.access.require(tenant, dealId, canWaive, { action: 'closing.waiver_withdrawn', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const item = (await closingConfirmation(tx, dealId)).items.find((candidate) => candidate.key === itemKey);
      if (!item?.waiver) throw new NotFoundException();
      const id = newId();
      await tx.closingWaiver.create({ data: { id, organizationId: tenant.organizationId, dealId, itemKey: item.key, itemTitle: item.title.slice(0, 300), action: 'WITHDRAWN', reason: null, actor: tenant.userId } });
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: 'closing.waiver_withdrawn', targetType: 'closing_waiver', targetId: id, outcome: 'SUCCEEDED', requestId });
    });
    return this.view(tenant, dealId, requestId);
  }
}

