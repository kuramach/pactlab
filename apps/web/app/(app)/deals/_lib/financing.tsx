import type { FinancingPlanView, FinancingPostureView, TrancheKindView, TrancheStatusView } from '@pactlab/contracts';
import { Badge, DataTable, THead, Tr, Th, TBody, Td, Notice } from '@pactlab/ui';
import { formatAmount } from '@pactlab/domain';
import { EN, type I18n } from '../../../../lib/i18n';

/** Buyer financing (T-117): the labels and the read-only summary both sides see. */
export const TRANCHE_KIND_LABELS: Readonly<Record<TrancheKindView, string>> = {
  CASH: 'Cash',
  SBA_7A: 'SBA 7(a) loan',
  CONVENTIONAL_DEBT: 'Conventional debt',
  SELLER_NOTE: 'Seller note',
  ROLLOVER_EQUITY: 'Rollover equity',
  OTHER: 'Other',
};
export const TRANCHE_STATUS_LABELS: Readonly<Record<TrancheStatusView, string>> = {
  NOT_STARTED: 'Not started',
  EXPLORING: 'Exploring',
  PRE_QUALIFIED: 'Pre-qualified',
  APPLICATION_SUBMITTED: 'Application submitted',
  COMMITMENT_ISSUED: 'Commitment issued',
  CLEARED_TO_CLOSE: 'Cleared to close',
};
export const PURPOSE_LABELS: Readonly<Record<string, string>> = {
  PROOF_OF_FUNDS: 'Proof of funds',
  PRE_QUALIFICATION: 'Lender pre-qualification',
  COMMITMENT_LETTER: 'Commitment letter',
  SBA_PRE_QUALIFICATION: 'SBA pre-qualification',
  ESCROW_RECEIPT: 'Escrow receipt',
  BUYER_FINANCIALS: 'Buyer financials (keep private)',
  OTHER: 'Other',
};

const LEVEL: Record<FinancingPostureView['level'], 'neutral' | 'draft' | 'calculation' | 'reviewed' | 'danger'> = {
  NONE: 'neutral',
  EARLY: 'draft',
  IN_PROGRESS: 'draft',
  COMMITTED: 'calculation',
  CLEARED: 'reviewed',
};

/** At the currency's minor unit (JPY whole yen), through the shared formatter (T-170). */
export const money = (amount: string, currency: string) => formatAmount(amount, currency, { fraction: 'minor' });

/** The posture in one line: what a seller asks first. Buyer-provided, and labelled so. */
export function FinancingPosture({ posture, compact = false, t = EN }: { posture: FinancingPostureView; compact?: boolean; t?: I18n }) {
  const c = t.m.dealsHub.financing;
  const amount = (value: string) => t.amount(value, posture.coverage.currency, { fraction: 'minor' });
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={LEVEL[posture.level]}>{posture.headline}</Badge>
        {posture.escrow ? <span className="text-slate-text">{posture.escrow}</span> : null}
        <span className="text-xs text-muted-foreground">{c.buyerProvided}</span>
      </p>
      {!compact && posture.coverage.against ? (
        <p className="text-sm text-slate-text">
          {t.fill(c.covers, {
            total: amount(posture.coverage.total),
            kind: posture.coverage.against.agreed ? c.agreed : c.proposed,
            price: amount(posture.coverage.against.price),
            gap: posture.coverage.against.state === 'UNDER' ? t.fill(c.short, { gap: amount(posture.coverage.against.gap) }) : posture.coverage.against.state === 'OVER' ? t.fill(c.over, { gap: amount(posture.coverage.against.gap) }) : '',
          })}
        </p>
      ) : null}
      {!compact
        ? posture.blockers.map((blocker) => (
            <Notice key={blocker} tone="warning">
              {blocker}
            </Notice>
          ))
        : null}
    </div>
  );
}

/** The plan's sources of funds, read-only: kind, amount, status and whether a visible document backs it. */
export function TrancheTable({ plan, t = EN }: { plan: FinancingPlanView; t?: I18n }) {
  const c = t.m.dealsHub.financing;
  if (plan.tranches.length === 0) return <p className="text-sm text-muted-foreground">{c.none}</p>;
  return (
    <DataTable label={c.sourcesAria}>
      <THead>
        <Tr>
          <Th>{c.source}</Th>
          <Th numeric>{c.amount}</Th>
          <Th>{c.status}</Th>
          <Th>{c.backing}</Th>
        </Tr>
      </THead>
      <TBody>
        {plan.tranches.map((tranche) => (
          <Tr key={tranche.id}>
            <Td className="font-medium">
              {TRANCHE_KIND_LABELS[tranche.kind]}
              {tranche.label ? <span className="block text-xs font-normal text-muted-foreground">{tranche.label}</span> : null}
            </Td>
            <Td numeric>{t.amount(tranche.amount, tranche.currency, { fraction: 'minor' })}</Td>
            <Td>{TRANCHE_STATUS_LABELS[tranche.status]}</Td>
            <Td>
              {tranche.documented ? <Badge variant="reviewed">{c.documented}</Badge> : tranche.needsDocument ? <Badge variant="draft">{c.attestedNoDocument}</Badge> : <span className="text-muted-foreground">{c.attested}</span>}
            </Td>
          </Tr>
        ))}
      </TBody>
    </DataTable>
  );
}
