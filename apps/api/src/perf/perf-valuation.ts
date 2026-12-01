import { runValuation, type ValuationInputs } from '@pactlab/calculations';
import type pg from 'pg';
import type { ScenarioAssumptions } from '../valuation/valuation.repository';

/**
 * The benchmark's valuation data (T-204c). The seed (`packages/db/src/perf/perf-seed.ts`) writes
 * scenarios and runs as bare rows: it is SQL only and cannot reach the engine. Before the routes
 * are driven, every scenario gets assumption set version 1 and every run its inputs and the result
 * `runValuation` gives for them, so the valuation, anchors and benchmark routes read what a real
 * run stores. Deterministic (one ARR multiple per scenario, from its position), synthetic, and
 * idempotent: only runs still holding empty inputs are written.
 */
export async function completeValuationSeed(owner: pg.Client, bigPactId: string): Promise<number> {
  const scenarios = await owner.query<{ id: string; organization_id: string; deal_id: string; currency: string; transaction_type: string; created_by: string; n: number }>(
    `SELECT id::text, organization_id::text, deal_id::text, currency, transaction_type::text, created_by::text, row_number() OVER (ORDER BY id)::int AS n
       FROM valuation_scenarios WHERE deal_id = $1::uuid`,
    [bigPactId],
  );
  let written = 0;
  // Runs and assumption sets are insert-only for the application; the benchmark completes its own synthetic rows with the guards off.
  await owner.query("SET session_replication_role = 'replica'");
  for (const scenario of scenarios.rows) {
    const values: ScenarioAssumptions = {
      assumptions: { method: 'ARR_MULTIPLE', arr: `${10_000_000 + scenario.n * 250_000}.00`, multiple: (5 + (scenario.n % 5) * 0.5).toFixed(1) },
      bridge: { cash: '2000000.00', debt: '5000000.00', debtLikeItems: '500000.00', workingCapitalAdjustment: '-250000.00' },
      stockConsiderationShare: '0',
      findingLinks: [],
      lbo: null,
      accretionDilution: null,
      sensitivity: null,
    };
    await owner.query(
      `INSERT INTO valuation_assumption_sets (id, organization_id, deal_id, scenario_id, version, values, created_by, created_at)
       SELECT uuidv7(), $1::uuid, $2::uuid, $3::uuid, 1, $4::jsonb, $5::uuid, now()
       WHERE NOT EXISTS (SELECT 1 FROM valuation_assumption_sets WHERE scenario_id = $3::uuid AND version = 1)`,
      [scenario.organization_id, scenario.deal_id, scenario.id, JSON.stringify(values), scenario.created_by],
    );
    const inputs: ValuationInputs = {
      currency: scenario.currency,
      transactionType: scenario.transaction_type as ValuationInputs['transactionType'],
      assumptions: values.assumptions,
      bridge: values.bridge,
      stockConsiderationShare: values.stockConsiderationShare,
      adjustments: [],
      lbo: null,
      accretionDilution: null,
      sensitivity: null,
    };
    const result = await owner.query(
      `UPDATE valuation_runs SET inputs = $2::jsonb, result = $3::jsonb WHERE scenario_id = $1::uuid AND inputs = '{}'::jsonb`,
      [scenario.id, JSON.stringify(inputs), JSON.stringify(runValuation(inputs))],
    );
    written += result.rowCount ?? 0;
  }
  await owner.query("SET session_replication_role = 'origin'");
  return written;
}
