import { afterCursor, toPage, type PageRequest, type PageResult } from './pagination';
import type { EvidenceVisibility, ImportStatus, ImportTarget } from '@pactlab/domain';
import type { Prisma, TransactionClient } from './client';
import { connections, type ConnectionRecord } from './evidence';

export const BILLING_UPLOAD_PROVIDER = 'billing_upload';
/** Connections created by industry-pack CSV imports (ADR 0010), one per target. */
export const PACK_UPLOAD_PROVIDER = 'pack_upload';

export type UploadFormat = 'CSV' | 'TSV' | 'XLSX';

export interface SourceUploadRecord {
  id: string;
  organizationId: string;
  dealId: string;
  connectionId: string | null;
  target: ImportTarget;
  system: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  rowCount: number;
  header: Prisma.JsonValue;
  /** How the stored original is read (CSV, TSV or XLSX), and the workbook sheet. */
  format: UploadFormat;
  sheet: string | null;
  /** The header's row among the sheet's non-empty rows; null: the first row (the standard template). */
  headerRow: number | null;
  /** The mapping assistant's checked proposal (`AssistedMapping`), shown on the mapping screen. */
  assist: Prisma.JsonValue | null;
  /** The person's instructions and row notes for the mapping assistant (`ImportGuidance`). */
  guidance: Prisma.JsonValue | null;
  mapping: Prisma.JsonValue | null;
  mappingVersion: string | null;
  objectKey: string | null;
  status: ImportStatus;
  syncRunId: string | null;
  visibility: EvidenceVisibility;
  uploadedBy: string;
  createdAt: Date;
  importedAt: Date | null;
  /** Withdrawal (T-154): who, when and why; all null until withdrawn. */
  withdrawnAt: Date | null;
  withdrawnBy: string | null;
  withdrawalReason: string | null;
  /** The withdrawn import this one re-imports, and the import that re-imported this one. */
  supersedesUploadId: string | null;
  supersededByUploadId: string | null;
}

const uploadSelect = {
  id: true,
  organizationId: true,
  dealId: true,
  connectionId: true,
  target: true,
  system: true,
  fileName: true,
  sha256: true,
  sizeBytes: true,
  rowCount: true,
  header: true,
  format: true,
  sheet: true,
  headerRow: true,
  assist: true,
  guidance: true,
  mapping: true,
  mappingVersion: true,
  objectKey: true,
  status: true,
  syncRunId: true,
  visibility: true,
  uploadedBy: true,
  createdAt: true,
  importedAt: true,
  withdrawnAt: true,
  withdrawnBy: true,
  withdrawalReason: true,
  supersedesUploadId: true,
  supersededBy: { select: { id: true } },
} as const;

type UploadRow = Prisma.SourceUploadGetPayload<{ select: typeof uploadSelect }>;
const toRecord = ({ supersededBy, ...row }: UploadRow): SourceUploadRecord =>
  ({ ...row, supersededByUploadId: supersededBy?.id ?? null }) as SourceUploadRecord;

/** Longest chain of re-imports read for one import's history. */
const MAX_LINEAGE = 50;

/** Uploaded billing exports. RLS hides buyer-only uploads from target contributors. */
export const sourceUploads = {
  async create(
    tx: TransactionClient,
    input: {
      id: string;
      organizationId: string;
      dealId: string;
      target: ImportTarget;
      system: string;
      fileName: string;
      sha256: string;
      sizeBytes: number;
      rowCount: number;
      header: string[];
      /** CSV when absent. */
      format?: UploadFormat;
      sheet?: string | null;
      headerRow?: number | null;
      assist?: Prisma.InputJsonValue;
      guidance?: Prisma.InputJsonValue;
      objectKey: string;
      visibility: EvidenceVisibility;
      uploadedBy: string;
      /** A re-import: the withdrawn upload this one supersedes (T-154). */
      supersedesUploadId?: string | null;
    },
  ): Promise<SourceUploadRecord> {
    return toRecord(await tx.sourceUpload.create({ data: input, select: uploadSelect }));
  },

  /** Switch a workbook upload to another sheet before import; its header and row count follow. */
  async selectSheet(tx: TransactionClient, uploadId: string, input: { sheet: string; header: string[]; rowCount: number }): Promise<boolean> {
    const result = await tx.sourceUpload.updateMany({ where: { id: uploadId, status: 'UPLOADED', format: 'XLSX' }, data: input });
    return result.count === 1;
  },

  /** Re-read an upload before import: another sheet or header row, and the assistant's proposal for it. */
  async reread(
    tx: TransactionClient,
    uploadId: string,
    input: { sheet: string | null; headerRow: number | null; header: string[]; rowCount: number; assist: Prisma.InputJsonValue | typeof Prisma.DbNull; guidance?: Prisma.InputJsonValue },
  ): Promise<boolean> {
    const result = await tx.sourceUpload.updateMany({ where: { id: uploadId, status: 'UPLOADED' }, data: input });
    return result.count === 1;
  },

  /** The guidance on the pact's latest earlier upload of the same file (by hash): the person's last word, reused when it is uploaded again (T-152). */
  async guidanceFor(tx: TransactionClient, dealId: string, sha256: string): Promise<Prisma.JsonValue | null> {
    const found = await tx.sourceUpload.findFirst({ where: { dealId, sha256 }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { guidance: true } });
    return found?.guidance ?? null;
  },

  async get(tx: TransactionClient, dealId: string, uploadId: string): Promise<SourceUploadRecord | null> {
    const row = await tx.sourceUpload.findFirst({ where: { id: uploadId, dealId }, select: uploadSelect });
    return row ? toRecord(row) : null;
  },

  /**
   * A pact's uploads, newest first, a page at a time (T-126); with `status`, only
   * those in it (UPLOADED: the imports still waiting for a person), the total counting the same.
   */
  async page(tx: TransactionClient, dealId: string, request: PageRequest & { status?: ImportStatus | undefined }): Promise<PageResult<SourceUploadRecord>> {
    const where = request.status ? { dealId, status: request.status } : { dealId };
    const [rows, total] = await Promise.all([
      tx.sourceUpload.findMany({ where: { AND: [where, afterCursor('createdAt', request.cursor, { asDate: true })] }, select: { ...uploadSelect, id: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: request.limit + 1 }),
      tx.sourceUpload.count({ where }),
    ]);
    return toPage(rows, request, total, (row) => row.createdAt, toRecord);
  },

  /**
   * Every import in one upload's chain of re-imports (v1 withdrawn → v2 …),
   * walked both ways from it under RLS, oldest first.
   */
  async lineage(tx: TransactionClient, dealId: string, uploadId: string): Promise<SourceUploadRecord[]> {
    const start = await sourceUploads.get(tx, dealId, uploadId);
    if (!start) return [];
    const chain = [start];
    for (let row = start; row.supersedesUploadId && chain.length < MAX_LINEAGE; ) {
      const previous = await sourceUploads.get(tx, dealId, row.supersedesUploadId);
      if (!previous) break;
      chain.unshift(previous);
      row = previous;
    }
    for (let row = start; row.supersededByUploadId && chain.length < MAX_LINEAGE; ) {
      const next = await sourceUploads.get(tx, dealId, row.supersededByUploadId);
      if (!next) break;
      chain.push(next);
      row = next;
    }
    return chain;
  },

  async markImported(
    tx: TransactionClient,
    uploadId: string,
    input: { connectionId: string; syncRunId: string; mapping: Prisma.InputJsonValue; mappingVersion: string },
  ): Promise<void> {
    // Only from UPLOADED: a replayed run never brings a withdrawn import back.
    await tx.sourceUpload.updateMany({
      where: { id: uploadId, status: 'UPLOADED' },
      data: { ...input, status: 'IMPORTED', importedAt: new Date() },
    });
  },

  /**
   * Discard an upload that was never imported (the wrong file): the stored
   * original is already deleted by the caller; the row keeps its hash and name
   * as a record, with no object key. Only an UPLOADED row can be cancelled.
   */
  async markCancelled(tx: TransactionClient, uploadId: string): Promise<boolean> {
    const result = await tx.sourceUpload.updateMany({
      where: { id: uploadId, status: 'UPLOADED' },
      data: { status: 'PURGED', objectKey: null, purgedAt: new Date() },
    });
    return result.count === 1;
  },

  /**
   * The upload connection for one billing system on a deal, created on first
   * import. Buyer-only and shared uploads use separate connections so their
   * evidence keeps the right visibility.
   */
  async connectionFor(
    tx: TransactionClient,
    input: {
      organizationId: string;
      dealId: string;
      system: string;
      systemLabel: string;
      /** Billing when absent; a pack target gets its own `pack_upload` connection. */
      target?: ImportTarget;
      visibility: EvidenceVisibility;
      createdBy: string;
    },
  ): Promise<ConnectionRecord> {
    const billing = !input.target || input.target === 'BILLING_INVOICE_LINE';
    const provider = billing ? BILLING_UPLOAD_PROVIDER : PACK_UPLOAD_PROVIDER;
    const existing = await tx.connection.findFirst({
      where: {
        dealId: input.dealId,
        provider,
        evidenceVisibility: input.visibility,
        config: billing ? { path: ['system'], equals: input.system } : { path: ['target'], equals: input.target ?? '' },
      },
    });
    if (existing) return existing;
    return connections.create(tx, {
      organizationId: input.organizationId,
      dealId: input.dealId,
      provider,
      displayName: `${input.systemLabel} ${billing ? 'billing export' : 'upload'}${input.visibility === 'SHARED' ? ' (shared)' : ''}`,
      mode: 'LIVE',
      credentialRef: null,
      config: billing ? { system: input.system } : { system: input.system, target: input.target ?? null },
      evidenceVisibility: input.visibility,
      createdBy: input.createdBy,
    });
  },
};
