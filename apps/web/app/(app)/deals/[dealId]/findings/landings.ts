import type { BridgeLine, ScenarioView } from '../../../valuation/_lib/view';

export interface Landing {
  readonly scenarioId: string;
  readonly scenarioName: string;
  /** The finding's lines on the scenario's latest bridge: a price reduction, an escrow, a holdback. */
  readonly lines: readonly BridgeLine[];
}

/**
 * Where an accepted finding lands in the valuation (T-213g, review item 26): each scenario whose latest run carries a
 * bridge line from it, with that line's amount. Read from the runs as they are; nothing is recomputed here.
 */
export function landings(scenarios: readonly ScenarioView[], findingId: string): Landing[] {
  return scenarios.flatMap((view) => {
    const lines = view.latestRun?.result.bridge.lines.filter((line) => line.findingId === findingId) ?? [];
    return lines.length > 0 ? [{ scenarioId: view.scenario.id, scenarioName: view.scenario.name, lines }] : [];
  });
}
