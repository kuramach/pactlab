import { runValuation, type ValuationInputs, type ValuationResult } from '@pactlab/calculations';

/**
 * The benchmark's valuation scenarios (T-204c): one input set per seeded scenario, alternating the
 * ARR multiple and the DCF, each with a sensitivity grid, run through the valuation engine. The seed
 * (`packages/db/src/perf/perf-valuation-runs.ts`, which cannot depend on the engine) stores these
 * inputs with the engine's results; `perf-valuation.test.ts` fails when the two drift apart.
 */
export const PERF_VALUATION_SCENARIOS = 20;

const BRIDGE = { cash: '2500000', debt: '4000000', debtLikeItems: '350000', workingCapitalAdjustment: '-150000' } as const;

export function perfValuationInputs(scenario: number): ValuationInputs {
  const common = {
    currency: 'USD',
    transactionType: 'PRIVATE_ACQUIRER',
    bridge: BRIDGE,
    stockConsiderationShare: '0',
    adjustments: [],
    lbo: null,
    accretionDilution: null,
  } as const;
  if (scenario % 2 === 1) {
    const arr = 12_000_000 + scenario * 250_000;
    return {
      ...common,
      assumptions: { method: 'ARR_MULTIPLE', arr: `${arr}.00`, multiple: ['5.5', '6', '6.5', '7'][scenario % 4] ?? '6' },
      sensitivity: {
        rows: { variable: 'arr', values: [`${arr - 1_000_000}`, `${arr}`, `${arr + 1_000_000}`] },
        columns: { variable: 'multiple', values: ['5', '6', '7'] },
      },
    };
  }
  return {
    ...common,
    assumptions: {
      method: 'DCF',
      baseRevenue: `${10_000_000 + scenario * 200_000}`,
      years: [0.3, 0.25, 0.2, 0.15, 0.1].map((growth, year) => ({ growth: growth.toFixed(2), fcfMargin: (0.1 + year * 0.03).toFixed(2) })),
      discountRate: '0.11',
      terminal: { kind: 'GORDON', growth: '0.03' },
    },
    sensitivity: {
      rows: { variable: 'discountRate', values: ['0.09', '0.11', '0.13'] },
      columns: { variable: 'terminalGrowth', values: ['0.02', '0.03', '0.04'] },
    },
  };
}

/** Every seeded scenario's inputs and the engine's result, in scenario order (1-based). */
export function perfValuationRuns(): { inputs: ValuationInputs; result: ValuationResult }[] {
  return Array.from({ length: PERF_VALUATION_SCENARIOS }, (_, index) => {
    const inputs = perfValuationInputs(index + 1);
    return { inputs, result: runValuation(inputs) };
  });
}
