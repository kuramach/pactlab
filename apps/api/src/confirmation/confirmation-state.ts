import { createHash } from 'node:crypto';
import type { ClosingFlagView } from '@pactlab/contracts';
import { ACTIVE_EVIDENCE_SQL, type TransactionClient } from '@pactlab/db';
import { buildClosingChecklist, type ClosingChecklistInput, type ClosingChecklistItem, type ConfirmedFigure, type FigureSource, type WaiverRecord } from '@pactlab/domain';

/** What a run keeps besides its figures: the pack's required inputs as received, and the working-capital peg. */
export interface RunInputs {
  readonly pack: string;
  readonly required: readonly { id: string; label: string; state: string; documentIds: string[] }[];
  readonly workingCapitalPeg: { amount: string; currency: string; derivation: string } | null;
}

export type StoredFigure = ConfirmedFigure;

const LEVER_TITLES: Readonly<Record<string, string>> = {
  PURCHASE_PRICE: 'Purchase price',
  PRICE_REDUCTION: 'Price reduction',
  REMEDIATION_COST: 'Remediation cost',
  ESCROW: 'Escrow',
  INDEMNITY: 'Indemnity',
  RETENTION: 'Retention',
  EARNOUT: 'Earnout',
  SELLER_FINANCING: 'Seller financing',
  FINANCING_CONTINGENCY: 'Financing contingency',
  WORKING_CAPITAL_PEG: 'Working-capital peg',
};

/**
 * What the pact holds that the confirmation pass reads: active evidence, documents, claims, the
 * balance sheet and the QoE entries. A different mark later means the latest run is stale.
 */
export async function confirmationMark(tx: TransactionClient, dealId: string): Promise<string> {
  const [evidence] = await tx.$queryRawUnsafe<{ n: number; latest: Date | null }[]>(`SELECT count(*)::int AS n, max(created_at) AS latest FROM evidence_items WHERE deal_id = $1::uuid AND ${ACTIVE_EVIDENCE_SQL}`, dealId);
  const [documents, claims, balance, qoe] = await Promise.all([
    tx.document.aggregate({ where: { dealId, status: 'AVAILABLE' }, _count: { _all: true }, _max: { createdAt: true } }),
    tx.dealClaim.aggregate({ where: { dealId }, _count: { _all: true }, _max: { updatedAt: true } }),
    tx.balanceSheetItem.aggregate({ where: { dealId }, _count: { _all: true }, _max: { updatedAt: true } }),
    tx.qoeEntry.aggregate({ where: { dealId }, _count: { _all: true } }),
  ]);
  return createHash('sha256')
    .update(JSON.stringify([evidence?.n, evidence?.latest, documents._count._all, documents._max.createdAt, claims._count._all, claims._max.updatedAt, balance._count._all, balance._max.updatedAt, qoe._count._all]))
    .digest('hex')
    .slice(0, 24);
}

export interface ClosingConfirmation {
  readonly run: { id: string; runAt: Date; runBy: string; evidenceMark: string; figures: StoredFigure[]; inputs: RunInputs; integrity: unknown[] } | null;
  readonly items: ClosingChecklistItem[];
  /** Once a run exists, the checklist governs the buyer's close: open items that are not joint conditions. */
  readonly open: ClosingChecklistItem[];
  readonly waived: ClosingChecklistItem[];
  readonly names: Map<string, string>;
}

const asFigures = (value: unknown): StoredFigure[] => (Array.isArray(value) ? (value as StoredFigure[]) : []);

/**
 * The closing checklist (T-197), derived on read from the latest confirmation run, the agreed terms,
 * the joint closing items and the buyer's waivers; never stored twice. Reads under the caller's RLS:
 * the seller's side sees no run and no waiver, so this is for the buyer's own side only.
 */
export async function closingConfirmation(tx: TransactionClient, dealId: string): Promise<ClosingConfirmation> {
  const [latest, waiverRows, batch, joint] = await Promise.all([
    tx.confirmationRun.findFirst({ where: { dealId }, orderBy: [{ runAt: 'desc' }, { id: 'desc' }] }),
    // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
    tx.closingWaiver.findMany({ where: { dealId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    tx.termProposalBatch.findFirst({ where: { dealId, proposedAt: { not: null } }, orderBy: { version: 'desc' }, include: { terms: { orderBy: { ordinal: 'asc' } } } }),
    // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
    tx.closingItem.findMany({ where: { dealId }, orderBy: { createdAt: 'asc' } }),
  ]);
  const run = latest
    ? { id: latest.id, runAt: latest.runAt, runBy: latest.runBy, evidenceMark: latest.evidenceMark, figures: asFigures(latest.figures), inputs: latest.inputs as unknown as RunInputs, integrity: (latest.integrity as unknown[]) ?? [] }
    : null;
  const agreed = batch?.agreedAt && !batch.declinedAt ? batch : null;
  const findingIds = (agreed?.terms ?? []).flatMap((term) => (term.findingId ? [term.findingId] : []));
  // bounded: the findings the agreed terms name (a few per version)
  const findings = findingIds.length ? await tx.finding.findMany({ where: { dealId, id: { in: findingIds } }, select: { id: true, title: true, status: true } }) : [];

  const inputs: ClosingChecklistInput[] = [];
  const figures = run?.figures ?? [];
  for (const figure of figures) {
    inputs.push({
      key: `figure:${figure.key}`,
      kind: 'FIGURE',
      title: figure.label,
      confirms: 'Provenance, footing across the documents that should agree, and its status as evidence or claim.',
      evidence: figure.sources,
      passed: figure.status === 'CONFIRMED',
      reason: figure.reason,
    });
  }
  for (const input of run?.inputs.required ?? []) {
    inputs.push({
      key: `input:${input.id}`,
      kind: 'INPUT',
      title: `Received: ${input.label}`,
      confirms: 'The pack expects it before close: filed in the pact, or fed by a connection.',
      evidence: input.documentIds.map((documentId): FigureSource => ({ kind: 'DOCUMENT_PAGE', label: input.label, documentId, pageNumber: null, evidenceItemIds: [] })),
      passed: input.state === 'RECEIVED' || input.state === 'CONNECTED',
      reason: input.state === 'MISSING' ? 'Not yet in the pact.' : input.state === 'PARTIAL' ? 'Received in part.' : 'In the pact.',
    });
  }
  for (const term of agreed?.terms ?? []) {
    const lever = LEVER_TITLES[term.lever] ?? term.lever;
    if (term.lever === 'PURCHASE_PRICE') {
      const rests = figures.filter((figure) => figure.kind === 'VALUATION_BASIS' || figure.kind === 'BRIDGE_LINE');
      const basis = rests.filter((figure) => figure.kind === 'VALUATION_BASIS');
      const failing = rests.filter((figure) => figure.status !== 'CONFIRMED');
      inputs.push({
        key: 'term:PURCHASE_PRICE',
        kind: 'TERM',
        title: `Agreed term: ${lever}`,
        confirms: 'Every figure the valuation and the bridge rest on is confirmed.',
        evidence: rests.flatMap((figure) => figure.sources),
        passed: run !== null && basis.length > 0 && failing.length === 0,
        reason: !run ? 'Run the confirmation pass.' : basis.length === 0 ? 'No figure the valuation reads is in the pact yet.' : failing.length ? `Not yet confirmed: ${failing.map((figure) => figure.label).join('; ')}.` : 'Every figure it rests on is confirmed.',
      });
    } else if (term.lever === 'WORKING_CAPITAL_PEG') {
      const peg = run?.inputs.workingCapitalPeg ?? null;
      inputs.push({
        key: 'term:WORKING_CAPITAL_PEG',
        kind: 'TERM',
        title: `Agreed term: ${lever}`,
        confirms: 'The peg is derived from cited balance-sheet dates in the quality-of-earnings analysis.',
        evidence: [],
        passed: peg !== null,
        reason: peg ? peg.derivation : 'No peg derived from cited balance-sheet dates yet.',
      });
    } else if (term.findingId) {
      const finding = findings.find((row) => row.id === term.findingId);
      inputs.push({
        key: `term:${term.lever}:${term.findingId}`,
        kind: 'TERM',
        title: `Agreed term: ${lever}${finding ? ` (${finding.title})` : ''}`,
        confirms: 'The finding it rests on is accepted by a named reviewer on its cited evidence.',
        evidence: [],
        passed: finding?.status === 'ACCEPTED',
        reason: finding?.status === 'ACCEPTED' ? 'Its finding is accepted.' : `Its finding is ${(finding?.status ?? 'not found').toLowerCase().replaceAll('_', ' ')}.`,
      });
    }
  }
  for (const item of joint) {
    inputs.push({
      key: `joint:${item.id}`,
      kind: 'JOINT',
      title: item.title,
      confirms: 'A joint closing condition, worked by both sides on Closing.',
      evidence: [],
      passed: item.doneAt !== null,
      reason: item.doneAt ? 'Done on Closing.' : 'Open on Closing.',
    });
  }

  const actors = [...new Set([...waiverRows.map((row) => row.actor), ...(run ? [run.runBy] : [])])];
  // bounded: the ids just above (one page, or the few people and records it names)
  const users = actors.length ? await tx.user.findMany({ where: { id: { in: actors } }, select: { id: true, displayName: true } }) : [];
  const names = new Map(users.map((user) => [user.id, user.displayName]));
  const waivers: WaiverRecord[] = waiverRows.map((row) => ({ itemKey: row.itemKey, action: row.action as WaiverRecord['action'], reason: row.reason, by: names.get(row.actor) ?? 'a team member', at: row.createdAt.toISOString() }));
  const items = buildClosingChecklist(inputs, waivers);
  return {
    run,
    items,
    open: run ? items.filter((item) => item.kind !== 'JOINT' && item.state === 'OPEN') : [],
    waived: items.filter((item) => item.state === 'WAIVED'),
    names,
  };
}

/** For the investment committee (T-118): unconfirmed material items and every waiver, by name. */
export function closingFlags(confirmation: ClosingConfirmation): ClosingFlagView[] {
  return [
    ...confirmation.open.map((item): ClosingFlagView => ({ kind: 'UNCONFIRMED', title: item.title, reason: item.reason, byName: null, at: null })),
    ...confirmation.waived.map((item): ClosingFlagView => ({ kind: 'WAIVED', title: item.title, reason: item.waiver?.reason ?? null, byName: item.waiver?.by ?? null, at: item.waiver?.at ?? null })),
  ];
}

/** The same flags as lines of the IC pack's first page. */
export function closingFlagLines(flags: readonly ClosingFlagView[]): string[] {
  return flags.map((flag) => (flag.kind === 'UNCONFIRMED' ? `Unconfirmed before close: ${flag.title}` : `Waived by ${flag.byName ?? 'the buyer'} on ${(flag.at ?? '').slice(0, 10)}: ${flag.title} — ${flag.reason ?? ''}`));
}
