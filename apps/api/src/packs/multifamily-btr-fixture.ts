import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The build-to-rent variant of the multifamily demo (T-241, test-only, synthetic), written into the generated
 * `multifamily/<CURRENCY>/` folder before it loads, so the base package stays byte for byte the demo's.
 *
 * Juniper Flats (synthetic), mid-lease-up: 120 townhomes in three phases at the register date, 30 September 2026.
 * Planted, in the established pattern:
 *   (a) stabilised value on an unbuilt phase: the pro forma values Phase 3 (40 lots, platted only) and Phase 2
 *       (delivered in April, 14 of 40 leased) at 95% occupancy — two thirds of its value;
 *   (b) absorption trailing the takeout: Phase 2's forward buyer assumes six homes leased a month, 30 by now.
 * Phase 1 is stabilised (38 of 40 leased), two builders deliver the phases, the takeouts' conditions are met, and
 * the pro forma underwrites costs per home from the history, so nothing else drafts.
 *
 * Aspen Row (synthetic), the clean twin: two phases delivered in 2025, leased up, two builders, costs per home.
 */
export const BTR_AS_OF = '2026-09-30';
export const JUNIPER_FLATS = 'Juniper Flats (synthetic)';
export const ASPEN_ROW = 'Aspen Row (synthetic)';

type Row = Record<string, string>;
const write = (path: string, rows: readonly Row[]) => writeFileSync(path, `${Object.keys(rows[0] ?? {}).join(',')}\n${rows.map((row) => Object.values(row).join(',')).join('\n')}\n`);

interface Phase {
  readonly name: string;
  readonly code: string;
  readonly homes: number;
  /** Delivery date of every home in the phase; absent for a platted phase. */
  readonly delivered?: string;
  /** How many homes are leased, and from when. */
  readonly leased: number;
  readonly leaseStart?: string;
  readonly rent: string;
}

function homes(phases: readonly Phase[]): Row[] {
  return phases.flatMap((phase) =>
    Array.from({ length: phase.homes }, (_, index) => {
      const leased = index < phase.leased;
      return {
        home_id: `${phase.code}-${String(index + 1).padStart(3, '0')}`,
        phase: phase.name,
        home_type: index % 2 ? 'townhome' : 'detached',
        build_status: phase.delivered ? 'complete' : 'platted',
        delivered_on: phase.delivered ?? '',
        lease_status: !phase.delivered ? 'not_delivered' : leased ? 'leased' : 'vacant',
        monthly_rent: leased ? phase.rent : '',
        lease_start: leased ? (phase.leaseStart ?? '') : '',
        lease_end: leased && phase.leaseStart ? `${Number(phase.leaseStart.slice(0, 4)) + 1}${phase.leaseStart.slice(4)}` : '',
        as_of: BTR_AS_OF,
      };
    }),
  );
}

/** Community-wide cost lines by month and category: the per-home monthly rate × homes delivered that month. */
function expenses(phases: readonly Phase[]): Row[] {
  const perHome: Readonly<Record<string, number>> = { turn: 35, scattered_maintenance: 60, hoa: 45, repairs: 40 };
  const rows: Row[] = [];
  for (let month = 10; month <= 21; month += 1) {
    const end = new Date(Date.UTC(2025, month, 0)).toISOString().slice(0, 10);
    const delivered = phases.reduce((total, phase) => total + (phase.delivered && phase.delivered <= end ? phase.homes : 0), 0);
    if (delivered === 0) continue;
    for (const [category, rate] of Object.entries(perHome)) rows.push({ line_id: `EX-${end.slice(0, 7)}-${category}`, month: end, home_id: '', category, amount: (rate * delivered).toFixed(2) });
  }
  return rows;
}

const proForma = (phase: Phase, value: string): Row => ({
  phase: phase.name,
  homes: String(phase.homes),
  value_basis: 'stabilised',
  stabilised_occupancy_pct: '95',
  phase_value: value,
  opex_per_home: '2900.00',
  turn_cost_per_home: '450.00',
  scattered_maintenance_per_home: '750.00',
});

const commitment = (id: string, phase: Phase, builder: string, scheduled: string, price: string): Row => ({
  commitment_id: id,
  kind: 'forward_purchase',
  builder,
  forward_buyer: 'Harbor Residential Partners (synthetic)',
  phase: phase.name,
  homes: String(phase.homes),
  scheduled_delivery: scheduled,
  takeout_price: price,
  price_basis: 'Stabilised NOI at a 5.25% cap rate',
  takeout_occupancy_pct: '95',
  takeout_absorption_per_month: '6',
  completion_guarantee: 'Builder parent guarantee of completion',
  conditions: 'Completion of every home in the phase with certificates of occupancy',
  conditions_met: 'yes',
});

function agreement(folder: string, community: string, rows: readonly Row[]): void {
  writeFileSync(
    join(folder, 'documents', '02-forward-purchase-agreement.md'),
    [
      `Forward purchase agreement — ${community}`,
      '',
      'Harbor Residential Partners (synthetic) agrees to buy each phase below on delivery. Synthetic terms for testing.',
      '---page---',
      'Phases, delivery and takeout',
      '',
      ...rows.map((row) => `${row['phase']}: ${row['homes']} homes built by ${row['builder']}, delivery scheduled for ${row['scheduled_delivery']}, takeout price ${row['takeout_price']} on a stabilised NOI at a 5.25% cap rate, assuming six homes leased a month and 95% occupancy.`),
      'Completion: the builder’s parent guarantees completion of every home.',
      'Conditions to the takeout: completion of every home in the phase with certificates of occupancy.',
    ].join('\n'),
  );
}

/** Juniper Flats: mid-lease-up, with the two planted defects. */
export function writeBtrPlanted(folder: string): void {
  const phases: Phase[] = [
    { name: 'Phase 1', code: 'P1', homes: 40, delivered: '2025-09-30', leased: 38, leaseStart: '2025-12-01', rent: '2450.00' },
    { name: 'Phase 2', code: 'P2', homes: 40, delivered: '2026-04-30', leased: 14, leaseStart: '2026-07-01', rent: '2475.00' },
    { name: 'Phase 3', code: 'P3', homes: 40, leased: 0, rent: '2500.00' },
  ];
  write(join(folder, 'btr-homes.csv'), homes(phases));
  write(join(folder, 'btr-home-expenses.csv'), expenses(phases));
  write(join(folder, 'btr-pro-forma.csv'), phases.map((phase) => proForma(phase, '12000000.00')));
  const commitments = [
    commitment('FPA-2025-P1', phases[0] as Phase, 'Ridgeview Homes (synthetic)', '2025-09-30', '12000000.00'),
    commitment('FPA-2025-P2', phases[1] as Phase, 'Larkspur Builders (synthetic)', '2026-04-30', '12000000.00'),
  ];
  write(join(folder, 'forward-commitments.csv'), commitments);
  agreement(folder, JUNIPER_FLATS, commitments);
}

/** Aspen Row: fully stabilised, nothing to draft. */
export function writeBtrClean(folder: string): void {
  const phases: Phase[] = [
    { name: 'Phase 1', code: 'P1', homes: 40, delivered: '2025-03-31', leased: 39, leaseStart: '2025-06-01', rent: '2425.00' },
    { name: 'Phase 2', code: 'P2', homes: 40, delivered: '2025-06-30', leased: 38, leaseStart: '2025-09-01', rent: '2450.00' },
  ];
  write(join(folder, 'btr-homes.csv'), homes(phases));
  write(join(folder, 'btr-home-expenses.csv'), expenses(phases));
  write(join(folder, 'btr-pro-forma.csv'), phases.map((phase) => proForma(phase, '12000000.00')));
  const commitments = [
    commitment('FPA-2024-P1', phases[0] as Phase, 'Ridgeview Homes (synthetic)', '2025-03-31', '12000000.00'),
    commitment('FPA-2024-P2', phases[1] as Phase, 'Larkspur Builders (synthetic)', '2025-06-30', '12000000.00'),
  ];
  write(join(folder, 'forward-commitments.csv'), commitments);
  agreement(folder, ASPEN_ROW, commitments);
}
