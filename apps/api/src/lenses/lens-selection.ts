import type { TransactionClient } from '@pactlab/db';
import {
  enabledLensIds,
  lensesOffered,
  lensSelectionStamp,
  PACK_LENSES,
  resolveLensSelection,
  type CompanyType,
  type LensRegistry,
  type LensSelectionEntry,
  type LensSelectionStamp,
  type OrgLensDefault,
  type PactLensChoice,
} from '@pactlab/domain';

/** The lens registry the API reads (T-218). Tests inject their own through `AppDependencies.lenses`. */
export const LENS_REGISTRY = Symbol('LENS_REGISTRY');
export { PACK_LENSES as DEFAULT_LENS_REGISTRY };

/** The organization's latest default per (company type, lens). */
export async function orgLensDefaults(tx: TransactionClient, companyType?: string | null): Promise<OrgLensDefault[]> {
  // bounded: one organization's lens defaults (a handful of lenses per company type, append-only changes)
  const rows = await tx.organizationLensDefault.findMany({
    where: companyType ? { companyType } : {},
    select: { companyType: true, lensId: true, enabled: true },
    orderBy: [{ setAt: 'desc' }, { id: 'desc' }],
  });
  const latest = new Map<string, OrgLensDefault>();
  for (const row of rows) if (!latest.has(`${row.companyType}:${row.lensId}`)) latest.set(`${row.companyType}:${row.lensId}`, row);
  return [...latest.values()];
}

/** The pact's latest choice per lens. */
export async function pactLensChoices(tx: TransactionClient, dealId: string): Promise<PactLensChoice[]> {
  // bounded: one pact's lens choices (a handful of lenses, one row per change)
  const rows = await tx.dealLensChoice.findMany({
    where: { dealId },
    select: { lensId: true, enabled: true, origin: true, reason: true, setBy: true, setAt: true },
    orderBy: [{ setAt: 'desc' }, { id: 'desc' }],
  });
  const latest = new Map<string, PactLensChoice>();
  for (const row of rows) {
    if (latest.has(row.lensId)) continue;
    latest.set(row.lensId, { lensId: row.lensId, enabled: row.enabled, origin: row.origin === 'CREATION' ? 'CREATION' : 'OVERRIDE', reason: row.reason, setBy: row.setBy, setAt: row.setAt.toISOString() });
  }
  return [...latest.values()];
}

export interface PactLensSelection {
  readonly companyType: CompanyType | null;
  readonly selection: LensSelectionEntry[];
  /** The ids switched on. */
  readonly enabled: string[];
  readonly stamp: LensSelectionStamp;
}

/**
 * The lens selection a pact runs under, read under the caller's tenant: organization defaults (a person on the
 * buy side reads them) as the pact's own choices modify them. A caller who cannot read the pact's choices (a
 * counterparty) reads none, and so runs no lens: off is the silent default.
 */
export async function readLensSelection(tx: TransactionClient, dealId: string, registry: LensRegistry = PACK_LENSES): Promise<PactLensSelection> {
  const seller = await tx.dealParty.findFirst({ where: { dealId, role: 'SELLER' }, select: { companyType: true } });
  const companyType = (seller?.companyType ?? null) as CompanyType | null;
  if (lensesOffered(companyType, registry).length === 0) return { companyType, selection: [], enabled: [], stamp: { lenses: [] } };
  const [orgDefaults, choices] = await Promise.all([orgLensDefaults(tx, companyType), pactLensChoices(tx, dealId)]);
  const selection = resolveLensSelection({ companyType, orgDefaults, choices, registry });
  return { companyType, selection, enabled: enabledLensIds(selection), stamp: lensSelectionStamp(selection) };
}
