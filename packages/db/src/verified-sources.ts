import { newId, type ConnectionMode } from '@pactlab/domain';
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
      /** Set by the caller when the credential reference names the connection before it exists. */
      id?: string;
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

  /**
   * Stored pseudonyms (T-200b): letters already given keep their letter; new records are given the next
   * letters by `assign` and stored, so letters never move between pulls. A concurrent read that stored
   * first wins: its rows are read back. `counterparty` is the bid on a seller-led sale, else null.
   */
  async pseudonyms(
    tx: TransactionClient,
    input: { organizationId: string; dealId: string; connectionId: string; bidId: string | null },
    assign: (existing: ReadonlyMap<string, string>) => ReadonlyMap<string, string>,
  ): Promise<Map<string, string>> {
    const counterparty = input.bidId ?? 'PACT';
    const where = { dealId: input.dealId, connectionId: input.connectionId, counterparty };
    // whole-set: every letter already given for this source and counterparty, to keep them; never returned as a list.
    const read = async () => new Map((await tx.pseudonymMap.findMany({ where, select: { recordKey: true, letter: true } })).map((r) => [r.recordKey, r.letter] as const));
    // A letter taken meanwhile by another reader is skipped; the next round gives this record the next free letter.
    let current = await read();
    for (let round = 0; round < 3; round += 1) {
      const assigned = assign(current);
      const fresh = [...assigned].filter(([key]) => !current.has(key));
      if (fresh.length === 0) return current;
      await tx.pseudonymMap.createMany({
        data: fresh.map(([recordKey, letter]) => ({ id: newId(), organizationId: input.organizationId, dealId: input.dealId, connectionId: input.connectionId, bidId: input.bidId, counterparty, recordKey, letter })),
        skipDuplicates: true,
      });
      current = await read();
    }
    return current;
  },

  /** The most bank accounts a pact of this organization may connect (T-200d): the operator's setting, else 5. */
  async bankAccountCap(tx: TransactionClient, organizationId: string): Promise<number> {
    const [row] = await tx.$queryRaw<{ cap: number }[]>`SELECT app_bank_account_cap(${organizationId}::uuid) AS cap`;
    return Number(row?.cap ?? 5);
  },

  async pulls(tx: TransactionClient, dealId: string, connectionId: string, limit: number) {
    return tx.providerPull.findMany({ where: { dealId, connectionId }, orderBy: [{ pulledAt: 'desc' }, { id: 'desc' }], take: limit });
  },
};
