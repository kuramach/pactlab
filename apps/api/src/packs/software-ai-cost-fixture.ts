import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The AI inference-cost variant of the software demo (T-220, test-only, synthetic): Brightwave's AI assistant line,
 * as three extra exports written into the generated `software-saas/<CURRENCY>/` folder before it loads, so the base
 * package is byte-for-byte the demo's. Planted, in the established pattern:
 *   (a) the main provider's inference costs run over the seller's plan from April 2026 (the model usage grew with
 *       the assistant's roll-out, the plan did not);
 *   (b) that provider carries ~90% of AI spend and its agreement is not in the room: no price protection in evidence.
 * The second provider is on plan, a small share of spend, and its agreement fixes its price through 2027: it
 * produces neither finding.
 */
export const NORTHWIND = 'Northwind Models (synthetic)';
export const FABRIKAM = 'Fabrikam Embeddings (synthetic)';
export const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'] as const;
export const NORTHWIND_SPEND = [6000, 6200, 6400, 8400, 8900, 9400, 9900, 10400, 11000] as const;
export const NORTHWIND_PLAN = 6000;
export const FABRIKAM_SPEND = 1500;
export const AI_ARR = 180000;

/** The currency the generated billing export is in. */
function currencyOf(folder: string): string {
  const [header = '', first = ''] = readFileSync(join(folder, 'invoice-lines.csv'), 'utf8').split('\n');
  return first.split(',')[header.split(',').indexOf('currency')] ?? 'USD';
}

export function writeAiCostVariant(folder: string): void {
  const currency = currencyOf(folder);
  const rows = MONTHS.flatMap((month, index) => [
    `NW-${month},${NORTHWIND},,${month}-01,${currency},${NORTHWIND_SPEND[index]},${(NORTHWIND_SPEND[index] ?? 0) * 2},mtokens,${NORTHWIND_PLAN}`,
    `FB-${month},${FABRIKAM},,${month}-01,${currency},${FABRIKAM_SPEND},${FABRIKAM_SPEND * 3},mtokens,${FABRIKAM_SPEND}`,
  ]);
  writeFileSync(join(folder, 'ai-cost.csv'), ['line_id,provider,model,period,currency,spend,usage_units,usage_unit,plan_spend', ...rows].join('\n') + '\n');
  writeFileSync(join(folder, 'ai-arr.csv'), `statement_id,period,currency,ai_arr,source\nAIARR-2026-09,2026-09-01,${currency},${AI_ARR},Management KPI pack (synthetic) page 1\n`);
  writeFileSync(
    join(folder, 'ai-provider-terms.csv'),
    `term_id,provider,price_protection,protected_until,protection_terms,contract_ref\nFB-MSA,${FABRIKAM},fixed,2027-12-31,Per-unit price fixed through 31 December 2027,Fabrikam order form 2025-11 (synthetic)\n`,
  );
}
