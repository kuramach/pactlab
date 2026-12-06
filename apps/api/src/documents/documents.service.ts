import { DOCUMENT_KINDS } from '@pactlab/contracts';
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  askDocuments,
  CLASSIFY_MAX_PAGES,
  classifyDocument,
  extractContractTerms,
  understandDocument,
  extractEnergyItems,
  extractMusicItems,
  extractOfferingItems,
  retrievalRecord,
  scrubContract,
  selectPages,
  type PageSelection,
  GatewayPolicyError,
  PROHIBITED_CLASSIFICATIONS,
  type CitableSource,
  type ClaudeGateway,
  type ResolvedCitation,
  aiProblemCode,
  type ModelProviderErrorKind,
} from '@pactlab/ai';
import {
  appendAuditEvent,
  dealMemberships,
  withTenant,
  type AuditEventInput,
  type PrismaClient,
  ACTIVE_EVIDENCE,
} from '@pactlab/db';
import {
  isCounterpartyRole,
  categoriesForPack,
  categoryDefinition,
  customerContractGaps,
  decideIntake,
  expectedInputLabel,
  expectedInputs,
  intakeChecklist,
  isIntakeCategory,
  missingRequest,
  newId,
  applyLenses,
  PACK_LENSES,
  packWithModules,
  type LensRegistry,
  permissionsForDealRole,
  tenantObjectKey,
  type CompanyType,
  type DealRole,
  type ExpectedInputId,
  type ImportTarget,
  type IntakeCategory,
  type PackDefinition,
  type Permission,
  type TenantContext,
} from '@pactlab/domain';
import { ArchiveError, unpackArchive } from './archive';
import { DealAccess } from '../deals/deal-access';
import { FindingsService } from '../findings/findings.service';
import { LENS_REGISTRY, readLensSelection } from '../lenses/lens-selection';
import { PRISMA } from '../tokens';
import {
  decideDocumentFinding,
  DocumentFindingError,
  draftFromExtraction,
} from './document-findings';
import {
  CLAUDE_GATEWAY,
  CONTEXT_BUDGET_CHARS,
  DOCUMENT_OBJECT_STORE,
  DOCUMENTS_REPOSITORY,
  MALWARE_SCANNER,
  type DocumentObjectStore,
  type DocumentsRepository,
} from './documents.repository';
import type {
  AskQuestionBody,
  CategorizeDocumentBody,
  CreateDocumentRequestBody,
  ListDocumentsQuery,
  ListDocumentFindingsQuery,
  ReviewDocumentFindingBody,
  UploadArchiveBody,
  UploadDocumentBody,
} from './documents.schemas';
import { NO_VISION, UNCLASSIFIED_INTAKE, XLSX_CONTENT_TYPE, type DocumentIntake, type DocumentPageRecord, type DocumentRecord, type DocumentSourceLink } from './documents.types';
import { documentPages } from './document-text';
import { ExtractionError } from './extraction';
import { documentAddedNotice } from '../notifications/notices';
import { VisionPass } from './vision-pass';
import { visionPlan } from './vision-plan';
import { MalwareScans } from './malware-scans.service';
import {
  retainUntil,
  UploadRejectedError,
  validateUpload,
  type MalwareScanner,
} from './upload-policy';

/**
 * The direct long-context budget (about 150k tokens). One document over it is refused; a pact-wide job over it
 * reads the pages keyword retrieval ranks highest for the question (T-139, ADR 0046).
 */
export const MAX_CONTEXT_CHARS = 600_000;

/** `AI_CONTEXT_BUDGET_CHARS` (optional): the budget in characters, 1,000 to 2,000,000; read once at startup. */
export function contextBudgetChars(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env['AI_CONTEXT_BUDGET_CHARS']?.trim();
  if (!raw) return MAX_CONTEXT_CHARS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1_000 || value > 2_000_000) {
    throw new Error('AI_CONTEXT_BUDGET_CHARS must be a whole number of characters from 1000 to 2000000');
  }
  return value;
}

/** At most this many documents are named in an answer's coverage (the rest are counted). */
const COVERAGE_DOCUMENTS = 10;

function coverageView(selection: PageSelection, names: ReadonlyMap<string, DocumentRecord>) {
  const read = new Map<string, number[]>();
  for (const page of selection.pages) read.set(page.documentId, [...(read.get(page.documentId) ?? []), page.pageNumber]);
  // bounded: at most COVERAGE_DOCUMENTS documents, each with the pages read (which fit the budget)
  const documents = [...read.entries()]
    .map(([documentId, pageNumbers]) => ({ documentId, documentName: names.get(documentId)?.fileName ?? 'document', pageNumbers }))
    .sort((a, b) => b.pageNumbers.length - a.pageNumbers.length || a.documentName.localeCompare(b.documentName) || a.documentId.localeCompare(b.documentId));
  return {
    strategy: selection.strategy,
    partial: selection.partial,
    documentsSearched: selection.documentsSearched,
    pagesSearched: selection.pagesSearched,
    documentsRead: selection.documentsRead,
    pagesRead: selection.pagesRead,
    summary: selection.partial
      ? `Searched ${selection.documentsSearched} documents (${selection.pagesSearched} pages); read the ${selection.pagesRead} most relevant pages.`
      : `Read all ${selection.pagesRead} pages of ${selection.documentsSearched} documents.`,
    documents: documents.slice(0, COVERAGE_DOCUMENTS),
    moreDocuments: Math.max(0, documents.length - COVERAGE_DOCUMENTS),
  };
}

const has = (role: DealRole, permission: Permission) =>
  permissionsForDealRole(role).has(permission);

/** Buyers with deal write, and target contributors, may supply documents. */
const canUpload = (role: DealRole) => has(role, 'DEAL_WRITE') || role === 'TARGET_CONTRIBUTOR';
/** Counterparties (seller contributors, bidders) read only what is shared with them (RLS). */
const canReadDocuments = (role: DealRole) =>
  has(role, 'EVIDENCE_READ') || isCounterpartyRole(role);
/** Q&A answers are buyer analysis over evidence. */
const canAsk = (role: DealRole) => has(role, 'EVIDENCE_READ') && has(role, 'BUYER_ANALYSIS_READ');
const canExtract = (role: DealRole) => has(role, 'DEAL_WRITE') && has(role, 'BUYER_ANALYSIS_READ');
const canReadFindings = (role: DealRole) => has(role, 'BUYER_ANALYSIS_READ');
const canReviewFindings = (role: DealRole) => role === 'DEAL_LEAD' || role === 'REVIEWER';

const PROHIBITED = new Set<string>(PROHIBITED_CLASSIFICATIONS);
/** A spreadsheet is imported as data (its columns mapped, then metrics), never read as a contract (Kumar, 2026-11-25). */
const TABLE_CONTENT_TYPES: ReadonlySet<string> = new Set(['text/csv', XLSX_CONTENT_TYPE]);
function refuseTable(document: DocumentRecord): void {
  if (TABLE_CONTENT_TYPES.has(document.contentType)) throw new UnprocessableEntityException({ code: 'TABLE_DOCUMENT' });
}

const modelEligible = (document: DocumentRecord) =>
  document.status === 'AVAILABLE' && !document.aiExcluded && !PROHIBITED.has(document.dataClass);

/** Pages with text, as citable sources (the page id is the citation id). */
function citable(pages: readonly DocumentPageRecord[], byId: ReadonlyMap<string, DocumentRecord>): CitableSource[] {
  return pages.flatMap((page) =>
    page.text === null
      ? []
      : [
          {
            citationId: page.id,
            documentId: page.documentId,
            documentName: byId.get(page.documentId)?.fileName ?? 'document',
            pageNumber: page.pageNumber,
            text: page.text,
            classification: byId.get(page.documentId)?.dataClass ?? 'BUSINESS',
          },
        ],
  );
}

function uploadError(error: UploadRejectedError | ExtractionError): never {
  if (error instanceof ExtractionError) throw new UnprocessableEntityException();
  switch (error.reason) {
    case 'TOO_LARGE':
      throw new PayloadTooLargeException();
    case 'UNSUPPORTED_TYPE':
    case 'TYPE_MISMATCH':
      throw new UnsupportedMediaTypeException();
    case 'SCAN_UNAVAILABLE':
      throw new ServiceUnavailableException();
    case 'EMPTY':
    case 'BAD_ENCODING':
      throw new BadRequestException();
    case 'MALWARE':
      throw new UnprocessableEntityException();
  }
}

function gatewayError(error: unknown): never {
  if (error instanceof GatewayPolicyError) {
    if (error.code === 'PROHIBITED_DATA') throw new UnprocessableEntityException();
    // The organization's allow-list covers no model for this task (T-131).
    if (error.code === 'NO_APPROVED_MODEL') throw new ServiceUnavailableException({ code: 'NO_APPROVED_MODEL' });
    throw new ServiceUnavailableException();
  }
  throw error;
}

/** Why one file in an archive was refused, in the upload's own terms. */
function rejectionReason(error: unknown): string {
  if (error instanceof PayloadTooLargeException) return 'TOO_LARGE';
  if (error instanceof UnsupportedMediaTypeException) return 'UNSUPPORTED_TYPE';
  if (error instanceof BadRequestException) return 'EMPTY_OR_UNREADABLE';
  if (error instanceof UnprocessableEntityException) return 'UNREADABLE_OR_INFECTED';
  return 'FAILED';
}

/**
 * T-103: a file in quarantine, blocked as malware or left unchecked is unavailable to every reader (pages,
 * the original, AI). PURGED keeps its own answer (410) where the caller gives one.
 */
function refuseUnscanned(document: DocumentRecord): void {
  if (document.status === 'SCANNING' || document.status === 'REJECTED_MALWARE' || document.status === 'SCAN_FAILED') {
    throw new ConflictException({ code: document.status === 'SCANNING' ? 'DOCUMENT_SCANNING' : 'DOCUMENT_NOT_STORED' });
  }
}

function documentView(document: DocumentRecord) {
  const { objectKey: _key, organizationId: _org, ...view } = document;
  return view;
}

/**
 * Document AI application service: secure upload and page extraction, cited
 * Q&A, contract extraction into DRAFT findings, and the human review queue.
 * Authorization is checked server-side per command; every change is audited.
 */
/**
 * A failed model call, with a stable reason code the screen can explain:
 * AI_ACCESS (sign-in expired or refused — an operator must sign in again),
 * AI_THROTTLED (rate-limited), AI_DELAYED (circuit breaker open after
 * repeated outages), otherwise AI_UNAVAILABLE. Never provider text.
 */
function providerUnavailable(kind: ModelProviderErrorKind | null): ServiceUnavailableException {
  const code = aiProblemCode(kind);
  return new ServiceUnavailableException({ code });
}


/** Categories whose documents get the consistency checks after extraction (T-132); unclassified ones too. */
const AGREEMENT_CATEGORIES = new Set(['CUSTOMER_CONTRACT', 'SUPPLIER_CONTRACT', 'LOAN_AGREEMENT', 'LEASE']);

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(DOCUMENTS_REPOSITORY) private readonly documents: DocumentsRepository,
    @Inject(DOCUMENT_OBJECT_STORE) private readonly objects: DocumentObjectStore,
    @Optional() @Inject(FindingsService) private readonly register: FindingsService | null,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
    @Inject(CLAUDE_GATEWAY) private readonly gateway: ClaudeGateway,
    @Inject(VisionPass) private readonly vision: VisionPass,
    @Inject(CONTEXT_BUDGET_CHARS) private readonly budgetChars: number,
    @Inject(MalwareScans) private readonly scans: MalwareScans,
    @Optional() @Inject(LENS_REGISTRY) private readonly lenses: LensRegistry = PACK_LENSES,
  ) {}

  private audit(
    tenant: TenantContext,
    dealId: string,
    action: string,
    target: { type: string; id: string | null },
    requestId: string,
    outcome: AuditEventInput['outcome'] = 'SUCCEEDED',
  ): AuditEventInput {
    return {
      organizationId: tenant.organizationId,
      dealId,
      actorUserId: tenant.userId,
      action,
      targetType: target.type,
      targetId: target.id,
      outcome,
      requestId,
    };
  }

  async upload(tenant: TenantContext, dealId: string, body: UploadDocumentBody, requestId: string) {
    const role = await this.access.require(tenant, dealId, canUpload, {
      action: 'document.uploaded',
      requestId,
    });
    return this.ingest(tenant, dealId, role, body, null, requestId);
  }

  /**
   * One file through the secure upload path: scan, type check, pages, store.
   * Used by uploads, zips and connected sources alike.
   */
  async ingest(
    tenant: TenantContext,
    dealId: string,
    role: DealRole,
    body: UploadDocumentBody,
    sourcePath: string | null,
    requestId: string,
    source: Omit<DocumentSourceLink, 'state'> | null = null,
  ) {
    // T-103: with quarantine, the file waits for the managed scanner's verdict before anyone can read it.
    const quarantined = this.scans.enabled;
    let validated;
    let pages;
    try {
      validated = await validateUpload(body, quarantined ? null : this.scanner);
      // A structural check at upload (an unreadable file is refused now); with quarantine the pages are read
      // again from the cleared bytes when the scanner releases it, and nothing is stored before then.
      pages = await documentPages(validated);
    } catch (error) {
      if (error instanceof UploadRejectedError || error instanceof ExtractionError) {
        await this.auditRejection(tenant, dealId, requestId);
        uploadError(error);
      }
      throw error;
    }

    // Idempotent on content: the same bytes in the same deal return the existing document.
    const existing = await this.documents.findDocumentBySha256(tenant, dealId, validated.sha256);
    if (existing) return { ...documentView(existing), duplicate: true };

    const now = new Date();
    const documentId = newId();
    const objectKey = tenantObjectKey(
      tenant.organizationId,
      dealId,
      'documents',
      documentId,
      'original',
    );
    if (quarantined) {
      try {
        await this.scans.hold(objectKey, validated.bytes, { contentType: validated.contentType, sha256: validated.sha256 });
      } catch {
        // The scanner's quarantine is unreachable: fail closed, nothing stored.
        await this.auditRejection(tenant, dealId, requestId);
        throw new ServiceUnavailableException({ code: 'SCAN_UNAVAILABLE' });
      }
    } else {
      await this.objects.put(objectKey, validated.bytes, {
        contentType: validated.contentType,
        sha256: validated.sha256,
      });
    }
    const document: DocumentRecord = {
      id: documentId,
      organizationId: tenant.organizationId,
      dealId,
      fileName: validated.fileName,
      contentType: validated.contentType,
      sizeBytes: validated.bytes.length,
      sha256: validated.sha256,
      objectKey,
      pageCount: quarantined ? 0 : pages.length,
      dataClass: body.dataClass,
      aiExcluded: body.aiExcluded || PROHIBITED.has(body.dataClass),
      retentionClass: body.retentionClass,
      retainUntil: retainUntil(body.retentionClass, now),
      // Counterparty uploads are visible to the counterparty. The pact's own side keeps uploads to
      // itself unless it shares one at upload (T-097: the seller's documents for bidders). Visibility
      // never changes afterwards.
      visibility: role === 'TARGET_CONTRIBUTOR' || body.shared ? 'SHARED' : 'BUYER_ONLY',
      malwareScanner: quarantined ? this.scans.name : this.scanner.name,
      status: quarantined ? 'SCANNING' : 'AVAILABLE',
      scanRequestedAt: quarantined ? now.toISOString() : null,
      scanResult: null,
      uploadedBy: tenant.userId,
      createdAt: now.toISOString(),
      purgedAt: null,
      intake: { ...UNCLASSIFIED_INTAKE, sourcePath },
      source: source ? { ...source, state: 'CURRENT' } : null,
      recategorizedFrom: null,
      recategorizedAt: null,
      // T-121: pages to read from their images; never for a document excluded from AI (people data, the uploader's choice).
      vision: quarantined ? NO_VISION : visionPlan(pages, body.aiExcluded || PROHIBITED.has(body.dataClass)),
    };
    const pageRecords: DocumentPageRecord[] = (quarantined ? [] : pages).map((page) => ({
      id: newId(),
      organizationId: tenant.organizationId,
      dealId,
      documentId,
      pageNumber: page.pageNumber,
      text: page.text,
      checksum: page.checksum,
      visionMode: document.vision.status === 'PENDING' ? (page.vision ?? null) : null,
    }));
    try {
      await this.documents.insertDocument(
        tenant,
        document,
        pageRecords,
        {
          ...this.audit(
            tenant,
            dealId,
            body.shared && role !== 'TARGET_CONTRIBUTOR' ? 'document.uploaded_shared' : 'document.uploaded',
            { type: 'document', id: documentId },
            requestId,
          ),
          // T-145: the other side hears of it in its digest (a quarantined file once the scanner clears it).
          notify: quarantined ? null : documentAddedNotice(document, role),
        },
      );
    } catch (error) {
      await (quarantined ? this.scans.drop(objectKey) : this.objects.delete(objectKey));
      throw error;
    }
    // Read the images in the background: the upload never waits on a model, and the document shows its progress.
    if (document.vision.status === 'PENDING') this.vision.start(tenant, dealId, documentId);
    return { ...documentView(document), duplicate: false };
  }

  /** Read the document's images again (T-121): the pages not yet read, after a failure or a restart. */
  async readImagesAgain(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.access.require(tenant, dealId, canUpload, { action: 'document.vision.restarted', requestId });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (document.aiExcluded) throw new UnprocessableEntityException({ code: 'AI_EXCLUDED' });
    if (!['PENDING', 'READING', 'FAILED', 'PARTIAL'].includes(document.vision.status)) throw new UnprocessableEntityException({ code: 'NOTHING_TO_READ' });
    this.vision.start(tenant, dealId, documentId);
    return { id: documentId, vision: { ...document.vision, status: 'READING' as const } };
  }

  private async auditRejection(tenant: TenantContext, dealId: string, requestId: string) {
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(
        tx,
        this.audit(
          tenant,
          dealId,
          'document.upload.rejected',
          { type: 'document', id: null },
          requestId,
          'DENIED',
        ),
      ),
    );
  }

  /**
   * A bidder opens shared documents only after accepting the seller's NDA
   * (T-097). Their own bid is the only one RLS lets them read.
   */
  private async ndaGate(tenant: TenantContext, dealId: string, role: DealRole) {
    if (role !== 'BIDDER') return;
    const [process, bid] = await withTenant(this.prisma, tenant, (tx) =>
      Promise.all([tx.saleProcess.findFirst({ where: { dealId }, select: { ndaText: true } }), tx.bid.findFirst({ where: { dealId }, select: { ndaAcceptedAt: true } })]),
    );
    if (!bid || (process?.ndaText && !bid.ndaAcceptedAt)) throw new ForbiddenException({ code: 'NDA_REQUIRED' });
  }

  private async readable(
    tenant: TenantContext,
    dealId: string,
    documentId: string,
    role: DealRole,
    /** Metadata only (the document's status while it is checked): never its pages or bytes. */
    options: { metadataOnly?: boolean } = {},
  ) {
    await this.ndaGate(tenant, dealId, role);
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (isCounterpartyRole(role) && document.visibility !== 'SHARED')
      throw new NotFoundException();
    if (!options.metadataOnly) refuseUnscanned(document);
    return document;
  }

  /**
   * The stored original file (a PDF shown page by page beside the finding
   * under review). Same access as page reads; the bytes must still match the
   * upload's hash; every read is audited. Purged documents have no original.
   */
  async original(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, canReadDocuments, { action: 'document.original_read', requestId });
    const document = await this.readable(tenant, dealId, documentId, role);
    if (document.status === 'PURGED') throw new GoneException();
    let bytes: Uint8Array;
    try {
      bytes = await this.objects.get(document.objectKey);
    } catch {
      throw new ServiceUnavailableException();
    }
    if (createHash('sha256').update(bytes).digest('hex') !== document.sha256) throw new ConflictException();
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, this.audit(tenant, dealId, 'document.original_read', { type: 'document', id: documentId }, requestId, 'ALLOWED')),
    );
    return { bytes, contentType: document.contentType, fileName: document.fileName };
  }

  /** The library, a page at a time (T-126): search, type and order in the database, with each file's AI findings counted. */
  async list(tenant: TenantContext, dealId: string, query: ListDocumentsQuery, requestId: string) {
    const role = await this.access.require(tenant, dealId, canReadDocuments, {
      action: 'document.list',
      requestId,
    });
    await this.ndaGate(tenant, dealId, role);
    const counterparty = isCounterpartyRole(role);
    const page = await this.documents.pageDocuments(
      tenant,
      dealId,
      { sharedOnly: counterparty, query: query.q, contentTypes: query.kind ? DOCUMENT_KINDS[query.kind] : undefined, sort: query.sort, dir: query.dir },
      query,
    );
    // The seller sees what their file was filed as, never the AI's reasoning, questions to the buyer or the buyer's drafts.
    if (counterparty) {
      return {
        ...page,
        items: page.items.map((document) => ({
          ...documentView(document),
          intake: { ...UNCLASSIFIED_INTAKE, state: document.intake.state === 'FILED' ? 'FILED' : 'UNCLASSIFIED', category: document.intake.state === 'FILED' ? document.intake.category : null },
          recategorizedFrom: null,
          recategorizedAt: null,
          findings: 0,
          pending: 0,
        })),
      };
    }
    const counts = await this.documents.findingCounts(tenant, dealId, page.items.map((document) => document.id));
    return { ...page, items: page.items.map((document) => ({ ...documentView(document), findings: counts.get(document.id)?.findings ?? 0, pending: counts.get(document.id)?.pending ?? 0 })) };
  }

  /** Every document the caller may see, for the complete record of a pact (the pact report); read a page at a time, never a screen. */
  async all(tenant: TenantContext, dealId: string, requestId: string) {
    const items: Awaited<ReturnType<DocumentsService['list']>>['items'][number][] = [];
    let cursor: string | undefined;
    do {
      const page = await this.list(tenant, dealId, { sort: 'uploaded', dir: 'asc', limit: 100, ...(cursor ? { cursor } : {}) }, requestId);
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return { items };
  }

  async get(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, canReadDocuments, {
      action: 'document.viewed',
      requestId,
    });
    // Its details while it is being checked for malware (no pages exist until it is cleared).
    const document = await this.readable(tenant, dealId, documentId, role, { metadataOnly: true });
    const pages = await this.documents.listPages(tenant, dealId, [documentId]);
    return {
      ...documentView(document),
      pages: pages.map((page) => ({
        pageNumber: page.pageNumber,
        checksum: page.checksum,
        available: page.text !== null,
      })),
    };
  }

  /** Page text views are audited. */
  async page(
    tenant: TenantContext,
    dealId: string,
    documentId: string,
    pageNumber: number,
    requestId: string,
  ) {
    const role = await this.access.require(tenant, dealId, canReadDocuments, {
      action: 'document.page.viewed',
      requestId,
    });
    const document = await this.readable(tenant, dealId, documentId, role);
    const page = (await this.documents.listPages(tenant, dealId, [documentId])).find(
      (p) => p.pageNumber === pageNumber,
    );
    if (!page) throw new NotFoundException();
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(
        tx,
        this.audit(
          tenant,
          dealId,
          'document.page.viewed',
          { type: 'document', id: documentId },
          requestId,
          'ALLOWED',
        ),
      ),
    );
    return {
      documentId,
      fileName: document.fileName,
      pageNumber: page.pageNumber,
      pageCount: document.pageCount,
      checksum: page.checksum,
      text: page.text,
      available: page.text !== null,
    };
  }

  /** Retention: purge the original and page text; legal hold blocks it. */
  async purge(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.access.require(tenant, dealId, 'DEAL_MEMBERS_MANAGE', {
      action: 'document.purged',
      requestId,
    });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (document.retentionClass === 'LEGAL_HOLD') throw new ConflictException();
    if (document.status === 'PURGED') return documentView(document);
    await this.objects.delete(document.objectKey);
    const purgedAt = new Date().toISOString();
    await this.documents.markPurged(
      tenant,
      dealId,
      documentId,
      purgedAt,
      this.audit(
        tenant,
        dealId,
        'document.purged',
        { type: 'document', id: documentId },
        requestId,
      ),
    );
    return documentView({ ...document, status: 'PURGED', purgedAt });
  }

  private async sources(
    tenant: TenantContext,
    dealId: string,
    documents: readonly DocumentRecord[],
  ) {
    const byId = new Map(documents.map((d) => [d.id, d]));
    const pages = await this.documents.listPages(tenant, dealId, [...byId.keys()]);
    const sources = citable(pages, byId);
    if (sources.reduce((n, s) => n + s.text.length, 0) > this.budgetChars) {
      throw new UnprocessableEntityException();
    }
    return { sources, names: byId };
  }

  /**
   * A pact-wide job's sources (T-139). Under the budget, every page, exactly as before (FULL). Over it, the pages
   * keyword search ranks highest for the question, plus the neighbours of strong hits, until the budget is full
   * (KEYWORD). Only the documents passed in are searched, so exclusions and visibility apply as they always have.
   */
  private async pactSources(tenant: TenantContext, dealId: string, documents: readonly DocumentRecord[], question: string) {
    const byId = new Map(documents.map((d) => [d.id, d]));
    const ids = [...byId.keys()];
    const candidates = await this.documents.pageSizes(tenant, dealId, ids);
    const fits = candidates.reduce((n, page) => n + page.chars, 0) <= this.budgetChars;
    const hits = fits ? [] : await this.documents.rankPages(tenant, dealId, ids, question);
    const selection = selectPages(candidates, hits, this.budgetChars);
    const pages =
      selection.strategy === 'FULL'
        ? await this.documents.listPages(tenant, dealId, ids)
        : await this.documents.pagesById(tenant, dealId, selection.pages.map((page) => page.pageId));
    return { sources: citable(pages, byId), names: byId, selection };
  }

  private citationView(citation: ResolvedCitation, names: ReadonlyMap<string, DocumentRecord>) {
    return {
      citationId: citation.citationId,
      documentId: citation.documentId,
      documentName: names.get(citation.documentId)?.fileName ?? null,
      pageNumber: citation.pageNumber,
      quote: citation.quote,
      quoteHash: citation.quoteHash,
      charStart: citation.charStart,
      charEnd: citation.charEnd,
    };
  }

  async ask(tenant: TenantContext, dealId: string, body: AskQuestionBody, requestId: string) {
    await this.access.require(tenant, dealId, canAsk, {
      action: 'document.question.asked',
      requestId,
    });
    const all = await this.documents.listDocuments(tenant, dealId, { sharedOnly: false });
    const requested = body.documentIds ? all.filter((d) => body.documentIds?.includes(d.id)) : all;
    if (body.documentIds && requested.length !== body.documentIds.length)
      throw new NotFoundException();
    const eligible = requested.filter(modelEligible);
    if (eligible.length === 0) throw new UnprocessableEntityException();
    const { sources, names, selection } = await this.pactSources(tenant, dealId, eligible, body.question);
    const coverage = coverageView(selection, names);
    if (selection.strategy === 'KEYWORD' && sources.length === 0) {
      // Nothing in the data room matched the question's words: no model call, and the reader is told what was searched.
      await withTenant(this.prisma, tenant, (tx) =>
        appendAuditEvent(tx, this.audit(tenant, dealId, 'document.question.asked', { type: 'deal', id: dealId }, requestId)),
      );
      return {
        aiRunId: null,
        status: 'UNANSWERABLE' as const,
        answer: null,
        claims: [],
        rejectedClaims: [],
        generatedBy: null,
        outputLanguage: null,
        documentIds: eligible.map((d) => d.id),
        coverage,
      };
    }

    let outcome;
    try {
      outcome = await askDocuments(this.gateway, {
        organizationId: tenant.organizationId,
        dealId,
        question: { classification: 'BUSINESS', text: body.question },
        sources,
        ...(body.language ? { outputLanguage: body.language } : {}),
      });
    } catch (error) {
      gatewayError(error);
    }
    const { result, providerError } = outcome;
    const run = { ...outcome.run, retrieval: retrievalRecord(selection) };
    await this.documents.recordAiRun(
      tenant,
      run,
      this.audit(
        tenant,
        dealId,
        'document.question.asked',
        { type: 'ai_run', id: run.id },
        requestId,
      ),
    );
    if (run.status === 'PROVIDER_ERROR') throw providerUnavailable(providerError);
    return {
      aiRunId: run.id,
      status: result.status,
      answer: result.answer,
      claims: result.claims.map((claim) => ({
        statement: claim.statement,
        citations: claim.citations.map((c) => this.citationView(c, names)),
      })),
      // Unsupported statements are withheld; only the reasons are reported.
      rejectedClaims: result.rejectedClaims.map((claim) => ({ reasons: claim.reasons })),
      generatedBy: {
        label: 'AI-generated — requires human review',
        promptId: run.promptId,
        promptVersion: run.promptVersion,
        modelAlias: run.modelAlias,
        resolvedModelId: run.resolvedModelId,
      },
      // T-174b: the language asked for and written; the label is shown beside the answer when it fell back.
      outputLanguage: run.outputLanguage ?? null,
      documentIds: eligible.map((d) => d.id),
      coverage,
    };
  }

  /**
   * Zip intake (T-098): unpack on the server and send every file inside
   * through the same upload path as a direct upload. Each file's outcome is
   * returned — uploaded, already there, refused (with why) or skipped — so
   * nothing in the archive disappears silently.
   */
  async uploadArchive(tenant: TenantContext, dealId: string, body: UploadArchiveBody, requestId: string) {
    const role = await this.access.require(tenant, dealId, canUpload, { action: 'document.archive.uploaded', requestId });
    let entries;
    try {
      entries = unpackArchive(Buffer.from(body.contentBase64, 'base64'));
    } catch (error) {
      if (!(error instanceof ArchiveError)) throw error;
      await this.auditRejection(tenant, dealId, requestId);
      if (error.reason === 'TOO_LARGE' || error.reason === 'EXPANDS_TOO_FAR' || error.reason === 'TOO_MANY_FILES') {
        throw new PayloadTooLargeException({ code: `ARCHIVE_${error.reason}` });
      }
      throw new UnprocessableEntityException({ code: `ARCHIVE_${error.reason}` });
    }
    const files = [];
    for (const entry of entries) {
      if (entry.kind === 'SKIPPED') {
        files.push({ path: entry.path, outcome: 'SKIPPED' as const, reason: entry.reason, document: null });
        continue;
      }
      try {
        const uploaded = await this.ingest(
          tenant,
          dealId,
          role,
          {
            fileName: entry.fileName,
            contentType: entry.contentType,
            contentBase64: Buffer.from(entry.bytes).toString('base64'),
            retentionClass: body.retentionClass,
            dataClass: body.dataClass,
            aiExcluded: body.aiExcluded,
            shared: body.shared,
          },
          entry.folder,
          requestId,
        );
        files.push({ path: entry.path, outcome: uploaded.duplicate ? ('DUPLICATE' as const) : ('UPLOADED' as const), reason: null, document: uploaded });
      } catch (error) {
        // A scanner outage fails the whole archive closed; anything else is this file's problem.
        if (error instanceof ServiceUnavailableException) throw error;
        files.push({ path: entry.path, outcome: 'REJECTED' as const, reason: rejectionReason(error), document: null });
      }
    }
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, this.audit(tenant, dealId, 'document.archive.unpacked', { type: 'deal', id: dealId }, requestId)),
    );
    return { fileName: body.fileName, files };
  }

  private async packOf(tenant: TenantContext, dealId: string): Promise<PackDefinition> {
    const [seller, deal, lenses] = await withTenant(this.prisma, tenant, (tx) =>
      Promise.all([
        tx.dealParty.findFirst({ where: { dealId, role: 'SELLER' }, select: { companyType: true } }),
        tx.deal.findFirst({ where: { id: dealId }, select: { packModules: true } }),
        readLensSelection(tx, dealId, this.lenses),
      ]),
    );
    // The modules the pact switched on add their imports and document categories (T-199); so do the lenses its
    // selection has on (T-218). A lens that is off asks for nothing: intake and the checklist never name its documents.
    const type = (seller?.companyType ?? null) as CompanyType | null;
    return applyLenses(packWithModules(type, deal?.packModules ?? []), type, lenses.enabled, this.lenses);
  }

  private intakeView(document: DocumentRecord) {
    const category = document.intake.category as IntakeCategory | null;
    const definition = category ? categoryDefinition(category) : null;
    return {
      documentId: document.id,
      fileName: document.fileName,
      ...document.intake,
      label: definition?.label ?? null,
      route: document.intake.state === 'FILED' ? (definition?.route ?? null) : null,
    };
  }

  /**
   * What is this file? The AI proposes a category; `decideIntake` files it
   * when that is clear and otherwise leaves a question for a person. A
   * person's answer is never overwritten by a later AI run. Files the AI may
   * not read are left for a person, unread.
   */
  async classify(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'document.classified', requestId });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (document.status === 'PURGED') throw new GoneException();
    refuseUnscanned(document);
    if (document.intake.source === 'PERSON') return this.intakeView(document);
    const now = new Date().toISOString();
    const audit = this.audit(tenant, dealId, 'document.classified', { type: 'document', id: documentId }, requestId);

    if (!modelEligible(document)) {
      const intake: DocumentIntake = {
        ...UNCLASSIFIED_INTAKE,
        sourcePath: document.intake.sourcePath,
        state: 'NOT_READ',
        question: 'This file is kept away from AI, so Pactlab has not read it. What is it?',
      };
      await this.documents.updateIntake(tenant, dealId, documentId, intake, { excludeFromAi: false, run: null }, audit);
      return this.intakeView({ ...document, intake });
    }

    const pack = await this.packOf(tenant, dealId);
    // Only the first pages are read, so a long file is classified like a short one.
    const sources: CitableSource[] = (await this.documents.listPages(tenant, dealId, [documentId]))
      .filter((page) => page.text !== null && page.pageNumber <= CLASSIFY_MAX_PAGES)
      .map((page) => ({
        citationId: page.id,
        documentId,
        documentName: document.fileName,
        pageNumber: page.pageNumber,
        text: page.text ?? '',
        classification: document.dataClass,
      }));
    let outcome;
    try {
      outcome = await classifyDocument(this.gateway, {
        organizationId: tenant.organizationId,
        dealId,
        fileName: document.fileName,
        folder: document.intake.sourcePath,
        categories: categoriesForPack(pack).map((category) => ({ id: category.id, description: category.description })),
        pages: sources,
      });
    } catch (error) {
      gatewayError(error);
    }
    const { run, classification, providerError } = outcome;
    if (run.status === 'PROVIDER_ERROR') {
      await this.documents.recordAiRun(tenant, run, audit);
      throw providerUnavailable(providerError);
    }

    let intake: DocumentIntake;
    if (!classification) {
      intake = {
        ...UNCLASSIFIED_INTAKE,
        sourcePath: document.intake.sourcePath,
        state: 'NEEDS_YOU',
        question: 'Pactlab could not tell what this file is. What is it?',
        classifiedRunId: run.id,
        categorizedAt: now,
      };
    } else {
      const decision = decideIntake(pack, classification);
      intake = {
        state: decision.state,
        category: decision.category,
        source: decision.category ? 'AI' : null,
        confidence: classification.confidence,
        reason: classification.reason,
        question: decision.state === 'NEEDS_YOU' ? decision.question : null,
        entityName: classification.entity,
        counterpartyName: classification.counterparty?.name ?? null,
        sourcePath: document.intake.sourcePath,
        classifiedRunId: run.id,
        categorizedBy: null,
        categorizedAt: now,
      };
    }
    const excludeFromAi = intake.state === 'FILED' && intake.category !== null && categoryDefinition(intake.category as IntakeCategory).people;
    await this.documents.updateIntake(tenant, dealId, documentId, intake, { excludeFromAi, run }, audit);
    return this.intakeView({ ...document, aiExcluded: document.aiExcluded || excludeFromAi, intake });
  }

  /**
   * A document from a folder finished in Pactlab Rinse (T-178): the seller's classification is a proposal,
   * filed through the same intake rules as the AI's (an offered category, the route's confidence bar); a
   * pact-side person's category is never overwritten. The reason names the seller's original and the audit.
   */
  async fileFromRinseManifest(
    tenant: TenantContext,
    dealId: string,
    documentId: string,
    proposal: { readonly category: string; readonly by: 'AI' | 'PERSON'; readonly confidence: number | null; readonly reason: string },
    requestId: string,
  ) {
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    // A seller's proposed category is filed while the file is still being checked (metadata only), never on a blocked one.
    if (!document || ['PURGED', 'REJECTED_MALWARE', 'SCAN_FAILED'].includes(document.status) || document.intake.source === 'PERSON') return;
    const pack = await this.packOf(tenant, dealId);
    const confidence = proposal.by === 'PERSON' ? 1 : (proposal.confidence ?? 0);
    const decision = decideIntake(pack, { category: proposal.category, confidence, alternatives: [], question: null });
    const intake: DocumentIntake = {
      ...document.intake,
      state: decision.state,
      category: decision.category,
      source: decision.category ? 'AI' : null,
      confidence,
      reason: proposal.reason,
      question: decision.state === 'NEEDS_YOU' ? decision.question : null,
      classifiedRunId: null,
      categorizedBy: null,
      categorizedAt: new Date().toISOString(),
    };
    const excludeFromAi = intake.state === 'FILED' && intake.category !== null && categoryDefinition(intake.category as IntakeCategory).people;
    await this.documents.updateIntake(tenant, dealId, documentId, intake, { excludeFromAi, run: null }, this.audit(tenant, dealId, 'document.classified', { type: 'document', id: documentId }, requestId));
  }

  /** A person answers the AI's question, or corrects a category. Their answer is final until they change it. */
  async categorize(tenant: TenantContext, dealId: string, documentId: string, body: CategorizeDocumentBody, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'document.categorized', requestId });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (document.status === 'PURGED') throw new GoneException();
    refuseUnscanned(document);
    const pack = await this.packOf(tenant, dealId);
    if (!isIntakeCategory(pack, body.category)) throw new UnprocessableEntityException({ code: 'UNKNOWN_CATEGORY' });
    const intake: DocumentIntake = {
      ...document.intake,
      state: 'FILED',
      category: body.category,
      source: 'PERSON',
      confidence: null,
      question: null,
      counterpartyName: body.counterpartyName === undefined ? document.intake.counterpartyName : body.counterpartyName,
      categorizedBy: tenant.userId,
      categorizedAt: new Date().toISOString(),
    };
    const excludeFromAi = categoryDefinition(body.category).people;
    // Re-filing a settled document: remember what it was, so results built under it are listed to recheck.
    const refiled = document.intake.state === 'FILED' && document.intake.category !== null && document.intake.category !== body.category;
    await this.documents.updateIntake(
      tenant,
      dealId,
      documentId,
      intake,
      { excludeFromAi, run: null, ...(refiled ? { recategorizedFrom: document.intake.category } : {}) },
      this.audit(tenant, dealId, 'document.categorized', { type: 'document', id: documentId }, requestId),
    );
    return {
      ...this.intakeView({ ...document, aiExcluded: document.aiExcluded || excludeFromAi, intake }),
      recategorizedFrom: refiled ? document.intake.category : document.recategorizedFrom,
      recheck: refiled ? await this.recheck(tenant, dealId, documentId) : null,
    };
  }

  /** What was built from a document under its old category: drafts, accepted findings, balance-sheet lines. */
  private async recheck(tenant: TenantContext, dealId: string, documentId: string) {
    return withTenant(this.prisma, tenant, async (tx) => {
      const [draftFindings, acceptedFindings, balanceSheetItems] = await Promise.all([
        tx.documentFinding.count({ where: { dealId, documentId, status: 'DRAFT' } }),
        tx.documentFinding.count({ where: { dealId, documentId, status: 'ACCEPTED' } }),
        tx.balanceSheetItem.count({ where: { dealId, status: 'ACTIVE', citation: { path: ['documentId'], equals: documentId } } }),
      ]);
      return { draftFindings, acceptedFindings, balanceSheetItems };
    });
  }

  /** Billing lines and contract counterparties → the top customers with no contract filed. */
  private async customerGaps(tenant: TenantContext, dealId: string, documents: readonly DocumentRecord[]): Promise<string[]> {
    const lines = await withTenant(this.prisma, tenant, (tx) =>
      tx.evidenceItem.findMany({ where: { dealId, evidenceType: 'billing.invoice_line', ...ACTIVE_EVIDENCE }, select: { canonical: true }, take: 50_000 }),
    );
    if (lines.length === 0) return [];
    const billed = lines.map(({ canonical }) => {
      const row = canonical as Record<string, unknown>;
      const text = (key: string) => (typeof row[key] === 'string' ? (row[key] as string) : null);
      return { customerId: text('customer_id'), customerName: text('customer_name'), amount: text('amount') ?? '' };
    });
    const counterparties = documents
      .filter((document) => document.intake.state === 'FILED' && document.intake.category === 'CUSTOMER_CONTRACT' && document.intake.counterpartyName)
      .map((document) => document.intake.counterpartyName as string);
    return [...customerContractGaps(billed, counterparties).missing];
  }

  /**
   * The intake picture for a pact: what the pack expects and whether each is
   * received, connected or missing; the files waiting for a person; the
   * request list for what is missing; and the categories a person may pick.
   */
  async intake(tenant: TenantContext, dealId: string, requestId: string) {
    await this.access.require(tenant, dealId, canAsk, { action: 'document.intake.viewed', requestId });
    const [pack, documents, connections, imported] = await Promise.all([
      this.packOf(tenant, dealId),
      this.documents.listDocuments(tenant, dealId, { sharedOnly: false }),
      withTenant(this.prisma, tenant, (tx) =>
        // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
        tx.connection.findMany({ where: { dealId, status: 'ACTIVE' }, select: { provider: true } }),
      ),
      withTenant(this.prisma, tenant, (tx) =>
        // bounded: one row per import target (distinct), at most the targets a pack offers
        tx.sourceUpload.findMany({ where: { dealId, status: 'IMPORTED' }, select: { target: true }, distinct: ['target'] }),
      ),
    ]);
    // A file replaced or removed at its source no longer counts as received.
    const available = documents.filter((document) => document.status === 'AVAILABLE' && (document.source === null || document.source.state === 'CURRENT'));
    const wantsContracts = expectedInputs(pack).some((input) => input.id === 'CUSTOMER_CONTRACT');
    const missingContracts = wantsContracts ? await this.customerGaps(tenant, dealId, available) : [];
    const checklist = intakeChecklist(
      pack,
      available.map((document) => ({
        id: document.id,
        fileName: document.fileName,
        category: document.intake.category as IntakeCategory | null,
        intakeState: document.intake.state,
      })),
      [...new Set(connections.map((connection) => connection.provider))],
      missingContracts.length > 0 ? { CUSTOMER_CONTRACT: missingContracts } : {},
      imported.map((upload) => upload.target as ImportTarget),
    );
    const refiled = await Promise.all(
      available
        .filter((document) => document.recategorizedFrom !== null)
        .map(async (document) => ({
          documentId: document.id,
          fileName: document.fileName,
          from: categoryDefinition(document.recategorizedFrom as IntakeCategory).label,
          to: document.intake.category ? categoryDefinition(document.intake.category as IntakeCategory).label : null,
          at: document.recategorizedAt,
          recheck: await this.recheck(tenant, dealId, document.id),
        })),
    );
    return {
      pack: { id: pack.id, label: pack.label },
      checklist,
      request: missingRequest(checklist),
      needsYou: available
        .filter((document) => document.intake.state === 'NEEDS_YOU' || document.intake.state === 'NOT_READ')
        .map((document) => this.intakeView(document)),
      unclassified: available.filter((document) => document.intake.state === 'UNCLASSIFIED').map((document) => document.id),
      refiled: refiled.filter((entry) => entry.recheck.draftFindings + entry.recheck.acceptedFindings + entry.recheck.balanceSheetItems > 0),
      removedAtSource: documents
        .filter((document) => document.source?.state === 'REMOVED')
        .map((document) => ({ documentId: document.id, fileName: document.fileName })),
      categories: categoriesForPack(pack).map((category) => ({ id: category.id, label: category.label, route: category.route.kind })),
    };
  }

  /**
   * Ask the seller for what is missing (T-098). The request names categories
   * only — never buyer analysis — so both sides of the pact read it.
   */
  async createRequest(tenant: TenantContext, dealId: string, body: CreateDocumentRequestBody, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'document_request.created', requestId });
    const pack = await this.packOf(tenant, dealId);
    const offered = new Set<string>(expectedInputs(pack).map((input) => input.id));
    if (body.items.some((item) => !offered.has(item))) throw new UnprocessableEntityException({ code: 'UNKNOWN_CATEGORY' });
    const id = newId();
    await withTenant(this.prisma, tenant, async (tx) => {
      await tx.documentRequest.create({
        data: { id, organizationId: tenant.organizationId, dealId, items: [...new Set(body.items)], note: body.note ?? null, createdBy: tenant.userId },
      });
      await appendAuditEvent(tx, this.audit(tenant, dealId, 'document_request.created', { type: 'document_request', id }, requestId));
    });
    return { id };
  }

  /**
   * Open and closed requests, each item ticked off when a file of that
   * category has been filed since the request — judged only from the
   * documents the caller can see (a seller sees their own shared uploads).
   */
  async listRequests(tenant: TenantContext, dealId: string, requestId: string) {
    await this.access.require(tenant, dealId, canReadDocuments, { action: 'document_request.list', requestId });
    const [requests, documents] = await Promise.all([
      // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
      withTenant(this.prisma, tenant, (tx) => tx.documentRequest.findMany({ where: { dealId }, orderBy: { createdAt: 'desc' } })),
      this.documents.listDocuments(tenant, dealId, { sharedOnly: false }),
    ]);
    return {
      items: requests.map((request) => ({
        id: request.id,
        status: request.status,
        note: request.note,
        createdAt: request.createdAt.toISOString(),
        items: request.items.map((item) => {
          const received = documents.filter(
            (document) => document.status === 'AVAILABLE' && document.intake.state === 'FILED' && document.intake.category === item && document.createdAt >= request.createdAt.toISOString(),
          );
          return { id: item, label: expectedInputLabel(item as ExpectedInputId), received: received.length > 0, documentIds: received.map((document) => document.id) };
        }),
      })),
    };
  }

  async closeRequest(tenant: TenantContext, dealId: string, documentRequestId: string, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'document_request.closed', requestId });
    const closed = await withTenant(this.prisma, tenant, async (tx) => {
      const updated = await tx.documentRequest.updateMany({ where: { id: documentRequestId, dealId, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
      if (updated.count > 0) {
        await appendAuditEvent(tx, this.audit(tenant, dealId, 'document_request.closed', { type: 'document_request', id: documentRequestId }, requestId));
      }
      return updated.count > 0;
    });
    if (!closed) throw new NotFoundException();
    return { id: documentRequestId, status: 'CLOSED' };
  }

  /**
   * Read a document before extracting from it (Kumar, 2026-11-25): what it is, how it is set up, what will be drafted
   * and what the reader needs from a person, each part cited to its page. Nothing is stored but the AI run.
   */
  async understand(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'document.understanding.requested', requestId });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (!modelEligible(document)) throw new UnprocessableEntityException();
    refuseTable(document);
    const { sources, names } = await this.sources(tenant, dealId, [document]);
    let outcome;
    try {
      outcome = await understandDocument(this.gateway, { organizationId: tenant.organizationId, dealId, sources });
    } catch (error) {
      gatewayError(error);
    }
    const { run, understanding, providerError } = outcome;
    await this.documents.recordAiRun(tenant, run, this.audit(tenant, dealId, 'document.understanding.completed', { type: 'ai_run', id: run.id }, requestId));
    if (run.status === 'PROVIDER_ERROR') throw providerUnavailable(providerError);
    if (!understanding) return { aiRunId: run.id, status: run.status, understanding: null };
    const cite = (citations: readonly ResolvedCitation[]) => citations.map((citation) => this.citationView(citation, names));
    return {
      aiRunId: run.id,
      status: run.status,
      understanding: {
        documentType: understanding.documentType,
        summary: understanding.summary,
        sections: understanding.sections.map((entry) => ({ title: entry.title, citations: cite(entry.citations) })),
        willExtract: understanding.willExtract.map((entry) => ({ kind: entry.kind, note: entry.note, citations: cite(entry.citations) })),
        questions: understanding.questions.map((entry) => ({ question: entry.question, citations: cite(entry.citations) })),
      },
    };
  }

  async extract(tenant: TenantContext, dealId: string, documentId: string, requestId: string, guidance: string | null = null) {
    await this.access.require(tenant, dealId, canExtract, {
      action: 'document.extraction.requested',
      requestId,
    });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (!modelEligible(document)) throw new UnprocessableEntityException();
    refuseTable(document);
    const { sources, names } = await this.sources(tenant, dealId, [document]);

    let outcome;
    try {
      outcome = await extractContractTerms(this.gateway, {
        organizationId: tenant.organizationId,
        dealId,
        sources,
        guidance: guidance && guidance.trim() !== '' ? guidance.trim() : null,
      });
    } catch (error) {
      gatewayError(error);
    }
    const { run, items, rejected, providerError } = outcome;
    await this.documents.recordAiRun(
      tenant,
      run,
      this.audit(
        tenant,
        dealId,
        'document.extraction.completed',
        { type: 'ai_run', id: run.id },
        requestId,
      ),
    );
    // The run is recorded either way; a failed provider call is not "zero drafts".
    if (run.status === 'PROVIDER_ERROR') throw providerUnavailable(providerError);

    const now = new Date();
    const known = await this.documents.findingFingerprints(tenant, dealId, documentId);
    const drafts = items
      .map((item) =>
        draftFromExtraction({
          organizationId: tenant.organizationId,
          dealId,
          documentId,
          createdBy: tenant.userId,
          run,
          item,
          now,
        }),
      )
      .filter((draft) => {
        if (known.has(draft.fingerprint)) return false;
        known.add(draft.fingerprint);
        return true;
      });
    if (drafts.length > 0) {
      await this.documents.insertFindings(
        tenant,
        drafts,
        this.audit(
          tenant,
          dealId,
          'document_finding.drafted',
          { type: 'document', id: documentId },
          requestId,
        ),
      );
    }
    const consistency = AGREEMENT_CATEGORIES.has(document.intake.category ?? '') || document.intake.category === null
      ? await this.checkConsistency(tenant, dealId, documentId, sources, known, requestId)
      : null;
    return {
      aiRunId: run.id,
      status: run.status,
      drafted: drafts.length,
      duplicates: items.length - drafts.length,
      // What it picked up, for the "What Pactlab picked up" card: each new draft with its quote and page.
      drafts: drafts.map((draft) => ({ id: draft.id, kind: draft.kind, subtype: draft.subtype, title: draft.title, summary: draft.summary, severity: draft.severity, citations: draft.citations.map((citation) => this.citationView(citation, names)) })),
      rejected: rejected.map((item) => ({ title: item.title, reasons: item.reasons })),
      consistency,
    };
  }

  /**
   * Offering extraction (T-106): read a syndication's PPM, operating agreement or investor deck
   * with `offering.extract`. Only grounded items come back (quote on the page, every figure in
   * the quote); the syndication service stores them as PROPOSED for the sponsor to confirm.
   * The AI run is recorded either way.
   */
  async extractOffering(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'syndication.extraction.requested', requestId });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (!modelEligible(document)) throw new UnprocessableEntityException({ code: 'NOT_FOR_AI', message: 'This document is kept away from AI' });
    const { sources } = await this.sources(tenant, dealId, [document]);
    let outcome;
    try {
      outcome = await extractOfferingItems(this.gateway, { organizationId: tenant.organizationId, dealId, sources });
    } catch (error) {
      gatewayError(error);
    }
    const { run, items, rejected, providerError } = outcome;
    await this.documents.recordAiRun(tenant, run, this.audit(tenant, dealId, 'syndication.extraction.completed', { type: 'ai_run', id: run.id }, requestId));
    if (run.status === 'PROVIDER_ERROR') throw providerUnavailable(providerError);
    return { document: { id: document.id, fileName: document.fileName, category: document.intake.category }, runId: run.id, items, rejected };
  }

  /**
   * Music rights extraction (T-140): read a royalty statement, split sheet, publishing agreement,
   * Copyright Office record or lien search with `music.extract`. Only grounded entries come back
   * (quote on the page, figure and date year in the quote); the music service stores them as
   * PROPOSED for a person to confirm. The AI run is recorded either way.
   */
  async extractMusic(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'music.extraction.requested', requestId });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (!modelEligible(document)) throw new UnprocessableEntityException({ code: 'NOT_FOR_AI', message: 'This document is kept away from AI' });
    const { sources } = await this.sources(tenant, dealId, [document]);
    let outcome;
    try {
      outcome = await extractMusicItems(this.gateway, { organizationId: tenant.organizationId, dealId, sources });
    } catch (error) {
      gatewayError(error);
    }
    const { run, items, rejected, providerError } = outcome;
    await this.documents.recordAiRun(tenant, run, this.audit(tenant, dealId, 'music.extraction.completed', { type: 'ai_run', id: run.id }, requestId));
    if (run.status === 'PROVIDER_ERROR') throw providerUnavailable(providerError);
    return { document: { id: document.id, fileName: document.fileName, category: document.intake.category }, runId: run.id, items, rejected };
  }

  /**
   * Energy extraction (T-142): read a reserve report or an environmental report or permit with
   * `energy.extract`. Only grounded entries come back (quote on the page, figure in the quote); the
   * energy service stores them as PROPOSED for a person to confirm. The AI run is recorded either way.
   */
  async extractEnergy(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.access.require(tenant, dealId, canExtract, { action: 'energy.extraction.requested', requestId });
    const document = await this.documents.getDocument(tenant, dealId, documentId);
    if (!document) throw new NotFoundException();
    if (!modelEligible(document)) throw new UnprocessableEntityException({ code: 'NOT_FOR_AI', message: 'This document is kept away from AI' });
    const { sources } = await this.sources(tenant, dealId, [document]);
    let outcome;
    try {
      outcome = await extractEnergyItems(this.gateway, { organizationId: tenant.organizationId, dealId, sources });
    } catch (error) {
      gatewayError(error);
    }
    const { run, items, rejected, providerError } = outcome;
    await this.documents.recordAiRun(tenant, run, this.audit(tenant, dealId, 'energy.extraction.completed', { type: 'ai_run', id: run.id }, requestId));
    if (run.status === 'PROVIDER_ERROR') throw providerUnavailable(providerError);
    return { document: { id: document.id, fileName: document.fileName, category: document.intake.category }, runId: run.id, items, rejected };
  }

  /**
   * Consistency checks on an agreement (T-132, job type `contract_scrub`), after extraction: drafting
   * problems become DRAFT findings with their citations, for a person to accept. A failed provider
   * call here is reported, never fatal: the extraction already stands.
   */
  private async checkConsistency(
    tenant: TenantContext,
    dealId: string,
    documentId: string,
    sources: Parameters<typeof scrubContract>[1]['sources'],
    known: Set<string>,
    requestId: string,
  ) {
    let outcome;
    try {
      outcome = await scrubContract(this.gateway, { organizationId: tenant.organizationId, dealId, sources });
    } catch (error) {
      // Refused before any call (e.g. no approved model for this job): nothing ran, nothing to record.
      if (error instanceof GatewayPolicyError) return { aiRunId: null, status: 'NOT_RUN' as const, drafted: 0, rejected: [] };
      throw error;
    }
    const { run, items, rejected } = outcome;
    await this.documents.recordAiRun(tenant, run, this.audit(tenant, dealId, 'document.consistency.completed', { type: 'ai_run', id: run.id }, requestId));
    const now = new Date();
    const drafts = items
      .map((item) => draftFromExtraction({ organizationId: tenant.organizationId, dealId, documentId, createdBy: tenant.userId, run, item, now }))
      .filter((draft) => {
        if (known.has(draft.fingerprint)) return false;
        known.add(draft.fingerprint);
        return true;
      });
    if (drafts.length > 0) {
      await this.documents.insertFindings(tenant, drafts, this.audit(tenant, dealId, 'document_finding.drafted', { type: 'document', id: documentId }, requestId));
    }
    return { aiRunId: run.id, status: run.status, drafted: drafts.length, rejected: rejected.map((item) => ({ title: item.title, reasons: item.reasons })) };
  }

  async listFindings(
    tenant: TenantContext,
    dealId: string,
    query: ListDocumentFindingsQuery,
    requestId: string,
  ) {
    await this.access.require(tenant, dealId, canReadFindings, {
      action: 'document_finding.list',
      requestId,
    });
    return this.documents.listFindings(tenant, dealId, { status: query.status, decided: query.decided, documentId: query.documentId }, query);
  }

  async getFinding(tenant: TenantContext, dealId: string, findingId: string, requestId: string) {
    await this.access.require(tenant, dealId, canReadFindings, {
      action: 'document_finding.viewed',
      requestId,
    });
    const found = await this.documents.getFinding(tenant, dealId, findingId);
    if (!found) throw new NotFoundException();
    return found;
  }

  /**
   * Human review. The reviewer is the authenticated caller, named from their
   * deal membership; acceptance re-verifies every citation against the
   * current page text.
   */
  async review(
    tenant: TenantContext,
    dealId: string,
    findingId: string,
    body: ReviewDocumentFindingBody,
    requestId: string,
  ) {
    await this.access.require(tenant, dealId, canReviewFindings, {
      action: 'document_finding.reviewed',
      requestId,
    });
    const found = await this.documents.getFinding(tenant, dealId, findingId);
    if (!found) throw new NotFoundException();
    if (found.finding.version !== body.expectedVersion) throw new ConflictException();

    const member = await withTenant(this.prisma, tenant, async (tx) =>
      (await dealMemberships.list(tx, dealId)).find(
        (m) => m.userId === tenant.userId && m.status === 'ACTIVE',
      ),
    );
    if (!member) throw new NotFoundException();
    const citedPages = await this.documents.listPages(tenant, dealId, [found.finding.documentId]);
    const pages = new Map(citedPages.map((page) => [page.id, page]));

    let decided;
    try {
      decided = decideDocumentFinding({
        finding: found.finding,
        decision: body.decision,
        actor: { kind: 'HUMAN', userId: tenant.userId, displayName: member.displayName },
        rationale: body.rationale,
        pages,
        now: new Date(),
      });
    } catch (error) {
      if (error instanceof DocumentFindingError) {
        if (error.code === 'INVALID_TRANSITION') throw new ConflictException();
        throw new UnprocessableEntityException();
      }
      throw error;
    }
    const action =
      body.decision === 'ACCEPT' ? 'document_finding.accepted' : 'document_finding.rejected';
    const saved = await this.documents.updateFinding(
      tenant,
      decided.finding,
      body.expectedVersion,
      decided.review,
      this.audit(tenant, dealId, action, { type: 'document_finding', id: findingId }, requestId),
    );
    if (!saved) throw new ConflictException();
    if (body.decision === 'ACCEPT' && this.register) {
      // One register: the accepted claim becomes a draft to price on Findings. Idempotent;
      // if it fails here, the Findings page offers to bring it in.
      try {
        await this.register.fromDocumentReview(tenant, dealId, requestId);
      } catch {
        // The document decision stands either way.
      }
    }
    return { finding: decided.finding, review: decided.review };
  }
}
