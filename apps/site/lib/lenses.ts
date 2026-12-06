import { PACKS, PACK_LENSES, type PackLensDefinition } from '@pactlab/domain';

/**
 * The pack lenses the site describes (T-261, ADR 0083). A lens is named on its industry page only when its task is
 * active, in review or done: each landed lens is one line here, `'<lens id>': '<task id>'`, and `lenses.test.ts`
 * fails when a line names a lens that is not offered or its build task is untracked, and when the registry offers a
 * lens that is missing here. The words are the registry's own introduction, never copied.
 */
export const LANDED_LENSES: Readonly<Record<string, string>> = { 'multifamily.insurance-repricing': 'T-240' };

/** The landed lenses of the pack behind an industry page (its slug), in registry order. */
export function landedLensesFor(industrySlug: string): PackLensDefinition[] {
  const pack = Object.values(PACKS).find((entry) => entry.slug === industrySlug);
  if (!pack) return [];
  return Object.values(PACK_LENSES).filter((lens) => lens.companyType === pack.id && lens.available && lens.id in LANDED_LENSES);
}
