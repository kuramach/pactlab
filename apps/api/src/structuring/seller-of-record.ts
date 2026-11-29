import type { TransactionClient } from '@pactlab/db';
import type { DocumentCopy } from '../document-copy/document-copy';

/** The pact's seller of record when a trust now holds the seller's interest (T-122). Shared: both sides read it. */
export interface SellerOfRecord {
  readonly name: string;
  readonly trusteeName: string;
  readonly recordedAt: string;
}

/** The latest record counts; a record back to the original seller clears it. */
export async function sellerOfRecord(tx: TransactionClient, dealId: string): Promise<SellerOfRecord | null> {
  const row = await tx.pactSellerOfRecord.findFirst({ where: { dealId }, orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }] });
  return row && row.kind === 'TRUST' ? { name: row.name, trusteeName: row.trusteeName, recordedAt: row.recordedAt.toISOString() } : null;
}

/** The seller party as documents name it: the trust by its trustee, or the seller as recorded. */
export function sellerPartyName(recorded: string, record: SellerOfRecord | null, copy: DocumentCopy): string {
  return record ? copy.sellerOfRecord.trust(record.name, record.trusteeName) : recorded;
}

/** The seller's signature line: the signatory signs as trustee once a trust is the seller of record. */
export function sellerSignatoryLine(person: string, record: SellerOfRecord | null, copy: DocumentCopy): string {
  return record ? copy.sellerOfRecord.trusteeSigns(person, record.name) : person;
}

/**
 * The seller's own closing item (T-122): the trust's note repaid from the sale proceeds. Seller-private:
 * row-level security returns nothing to the buyer side, so the buyer's closing view never carries it.
 * Recorded as given; distinct from the price and the terms, and never part of the joint checklist.
 */
export interface NoteRepaymentItem {
  readonly principal: string | null;
  readonly currency: string | null;
  readonly repaid: { readonly on: string; readonly amount: string; readonly currency: string; readonly reference: string } | null;
}

const text = (value: unknown) => (typeof value === 'string' ? value : null);

export async function noteRepaymentItem(tx: TransactionClient, dealId: string): Promise<NoteRepaymentItem | null> {
  // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
  const marks = await tx.structuringEntry.findMany({
    where: { dealId, track: 'IDGT_SALE', step: { in: ['SALE_TO_TRUST_NOTE', 'NOTE_REPAID_AT_CLOSE'] }, kind: { in: ['DONE', 'REOPENED'] } },
    orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
  });
  const latest = (step: string) => marks.filter((entry) => entry.step === step).at(-1);
  const note = latest('SALE_TO_TRUST_NOTE');
  if (note?.kind !== 'DONE') return null;
  const terms = (note.details ?? {}) as Record<string, unknown>;
  const repayment = latest('NOTE_REPAID_AT_CLOSE');
  const paid = repayment?.kind === 'DONE' ? ((repayment.details ?? {}) as Record<string, unknown>) : null;
  return {
    principal: text(terms['principal']),
    currency: text(terms['currency']),
    repaid: paid ? { on: text(paid['paidOn']) ?? '', amount: text(paid['amount']) ?? '', currency: text(paid['currency']) ?? '', reference: text(paid['reference']) ?? '' } : null,
  };
}
