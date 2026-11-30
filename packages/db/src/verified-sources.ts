import type { ConnectionMode } from '@pactlab/domain';
import type { TransactionClient } from './client';

/** One seller-restricted record of a verified connection, as the verification function returns it. */
export interface VerifiedRecord {
  readonly id: string;
  readonly evidenceType: string;
  readonly sourceRecordId: string;
  readonly canonical: Readonly<Record<string, string | null>>;
  readonly trustLevel: number | null;
  readonly providerPullId: string | null;
}

/**
 * Verified sources (T-200, ADR 0078). The connection is the seller's grant; its pulled records are
 * SELLER_RESTRICTED under RLS. The buyer side never selects them: it reads them through
 * `app_verified_records`, owned by the verification role, and the API shapes what leaves by stage.
 */
export const verifiedSources = {
  async create(
    tx: TransactionClient,
    input: {
      organizationId: string;
      dealId: string;
      provider: string;
      displayName: string;
      mode: ConnectionMode;
      credentialRef: string | null;
      config: Record<string, string>;
      externalAccountRef: string;
      connectedVia: 'RINSE' | 'PACT';
      rinseBindingId: string | null;
      createdBy: string;
    },
  ) {
    return tx.connection.create({
      data: { ...input, origin: 'VERIFIED_SOURCE', evidenceVisibility: 'SELLER_RESTRICTED' },
    });
  },

  async list(tx: TransactionClient, dealId: string) {
    // bounded: one verified connection per provider account and side a seller grants on a pact.
    return tx.connection.findMany({ where: { dealId, origin: 'VERIFIED_SOURCE' }, orderBy: { createdAt: 'asc' } });
  },

  /** Revoking stops future pulls; what was pulled stays as evidence, labelled from this row. */
  async revoke(tx: TransactionClient, connectionId: string, revokedBy: string) {
    const result = await tx.connection.updateMany({
      where: { id: connectionId, origin: 'VERIFIED_SOURCE', revokedAt: null },
      data: { status: 'DISABLED', revokedAt: new Date(), revokedBy },
    });
    return result.count === 1;
  },

  /** The restricted records of one verified connection, for a member of the pact (either side). */
  async records(tx: TransactionClient, dealId: string, connectionId: string): Promise<VerifiedRecord[]> {
    const rows = await tx.$queryRaw<{ id: string; evidence_type: string; source_record_id: string; canonical: Record<string, string | null>; trust_level: number | null; provider_pull_id: string | null }[]>`
      SELECT id, evidence_type, source_record_id, canonical, trust_level, provider_pull_id FROM app_verified_records(${dealId}::uuid, ${connectionId}::uuid)`;
    return rows.map((row) => ({ id: row.id, evidenceType: row.evidence_type, sourceRecordId: row.source_record_id, canonical: row.canonical, trustLevel: row.trust_level === null ? null : Number(row.trust_level), providerPullId: row.provider_pull_id }));
  },

  async pulls(tx: TransactionClient, dealId: string, connectionId: string, limit: number) {
    return tx.providerPull.findMany({ where: { dealId, connectionId }, orderBy: [{ pulledAt: 'desc' }, { id: 'desc' }], take: limit });
  },
};
