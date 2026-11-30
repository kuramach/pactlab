import type { PrismaClient } from './client';

/** What the signed-out form shows (T-200h): what is asked and of whom. Never the address, never the pact's analysis. */
export interface ConfirmationForm {
  readonly kind: string;
  readonly counterpartyName: string;
  readonly subjectName: string | null;
  readonly requestedByName: string | null;
  readonly asOf: Date | null;
  readonly periodStart: Date | null;
  readonly periodEnd: Date | null;
  readonly currency: string;
  readonly statedAmount: string;
  readonly language: string | null;
  /** SENT, or EXPIRED past its date, or the step it reached since (ANSWERED, WITHDRAWN). */
  readonly status: string;
  readonly expiresAt: Date | null;
}

/** The request an answer was recorded on, so its evidence can be written under the buyer's own tenant context. */
export interface AnsweredConfirmation {
  readonly id: string;
  readonly organizationId: string;
  readonly dealId: string;
  readonly proposedBy: string;
  readonly sentBy: string | null;
}

/**
 * Independent confirmations (T-200h, ADR 0078 §3e): the counterparty has no session, so the single-use form
 * reaches its request only by the SHA-256 of its token, through functions owned by `pactlab_public`. Every
 * other change is the runtime role's, under RLS and the table's guard trigger.
 */
export const thirdPartyConfirmations = {
  async form(prisma: PrismaClient, tokenHash: string, now: Date): Promise<ConfirmationForm | null> {
    const rows = await prisma.$queryRaw<{ kind: string; counterparty_name: string; subject_name: string | null; requested_by_name: string | null; as_of: Date | null; period_start: Date | null; period_end: Date | null; currency: string; stated_amount: string | { toString(): string }; language: string | null; status: string; expires_at: Date | null }[]>`
      SELECT * FROM app_tpc_form(${tokenHash}, ${now}::timestamptz)`;
    const row = rows[0];
    if (!row) return null;
    return {
      kind: row.kind,
      counterpartyName: row.counterparty_name,
      subjectName: row.subject_name,
      requestedByName: row.requested_by_name,
      asOf: row.as_of,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      currency: row.currency,
      statedAmount: row.stated_amount.toString(),
      language: row.language,
      status: row.status,
      expiresAt: row.expires_at,
    };
  },

  /** Records the answer once; null when the token is unknown, already answered, withdrawn or expired. */
  async answer(
    prisma: PrismaClient,
    input: { tokenHash: string; answer: 'AGREED' | 'DISAGREED' | 'DECLINED'; amount: string | null; note: string | null; now: Date },
  ): Promise<AnsweredConfirmation | null> {
    const rows = await prisma.$queryRaw<{ id: string; organization_id: string; deal_id: string; proposed_by: string; sent_by: string | null }[]>`
      SELECT * FROM app_tpc_answer(${input.tokenHash}, ${input.answer}, ${input.amount}::numeric, ${input.note}, ${input.now}::timestamptz)`;
    const row = rows[0];
    return row ? { id: row.id, organizationId: row.organization_id, dealId: row.deal_id, proposedBy: row.proposed_by, sentBy: row.sent_by } : null;
  },
};
