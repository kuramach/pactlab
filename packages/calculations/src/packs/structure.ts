import { parseDecimal, type D } from '../metrics/decimal';
import { MAX_CITED, type PackRule, type PackRuleEvidence, type PackRuleProposal } from './rule-types';

/**
 * Two-entity structure evidence (T-210), for any pack whose buyer cannot own the licensed practice: a DSO beside
 * a dentist-owned practice, an MSO beside a lawyer-owned firm (T-210c). The structure register says which entity holds
 * each asset, contract, staff group (as a headcount), economic flow (with its annual amount) and the services agreement between them;
 * the ownership regime register says, per state and as counsel states it, whether lay ownership is permitted,
 * what only the licensed entity may hold and whether fee splitting is restricted. Pactlab never decides what a
 * state's law is: the rules compare the two registers, cite both, and ask for the regime where a state has none.
 * Deterministic; changing a rule is a new STRUCTURE_VERSION.
 */
export const STRUCTURE_VERSION = 'structure-1';
export const STRUCTURE_ITEM = 'structure.item';
export const STRUCTURE_REGIME = 'structure.regime';

export type StructureSide = 'MANAGEMENT' | 'LICENSED';
export type RegimeLevel = 'PROHIBITED' | 'RESTRICTED' | 'PERMITTED';
type Decimal = InstanceType<typeof D>;

export interface StructureItem {
  readonly id: string;
  readonly ref: string;
  readonly item: string;
  readonly kind: string;
  /** Null when the register's value is neither side: the row is shown as unread, never guessed. */
  readonly heldBy: StructureSide | null;
  readonly state: string;
  readonly feeBasis: string | null;
  readonly termEndsOn: string | null;
  /** Revenue or cost a year, where the item has one (in the pact's base currency). */
  readonly annualAmount: Decimal | null;
  /** For a staff group: how many (a count, never names). */
  readonly headcount: Decimal | null;
  readonly notes: string;
}

export interface StateOwnershipRegime {
  readonly id: string;
  readonly state: string;
  readonly regulator: string;
  readonly layOwnership: RegimeLevel | null;
  /** Kinds (as the structure register writes them) counsel says only the licensed entity may hold. */
  readonly licensedOnly: readonly string[];
  readonly feeSplitting: RegimeLevel | null;
  readonly source: string;
}

const text = (row: PackRuleEvidence, field: string) => (row.canonical[field] ?? '').trim();
const code = (value: string) => value.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_|_$/g, '');
const stateKey = (state: string) => state.trim().toLowerCase();
const LEVELS: Readonly<Record<string, RegimeLevel>> = { prohibited: 'PROHIBITED', restricted: 'RESTRICTED', permitted: 'PERMITTED' };
const level = (value: string): RegimeLevel | null => LEVELS[code(value)] ?? null;
const side = (value: string): StructureSide | null => {
  const key = code(value);
  if (['management', 'dso', 'mso', 'services_company', 'management_company'].includes(key)) return 'MANAGEMENT';
  if (['licensed', 'practice', 'professional_entity', 'pc', 'clinical'].includes(key)) return 'LICENSED';
  return null;
};
const date = (value: string) => (/^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);

export function structureItems(evidence: readonly PackRuleEvidence[]): StructureItem[] {
  return evidence
    .filter((row) => row.evidenceType === STRUCTURE_ITEM && text(row, 'item_ref'))
    .map((row) => ({
      id: row.id,
      ref: text(row, 'item_ref'),
      item: text(row, 'item'),
      kind: code(text(row, 'kind')),
      heldBy: side(text(row, 'held_by')),
      state: text(row, 'state'),
      feeBasis: text(row, 'fee_basis') ? code(text(row, 'fee_basis')) : null,
      termEndsOn: date(text(row, 'term_ends_on')),
      annualAmount: parseDecimal(row.canonical['annual_amount']),
      headcount: parseDecimal(row.canonical['headcount']),
      notes: text(row, 'notes'),
    }))
    .sort((a, b) => a.ref.localeCompare(b.ref));
}

export function ownershipRegimes(evidence: readonly PackRuleEvidence[]): Map<string, StateOwnershipRegime> {
  const regimes = new Map<string, StateOwnershipRegime>();
  for (const row of evidence.filter((entry) => entry.evidenceType === STRUCTURE_REGIME && text(entry, 'state'))) {
    regimes.set(stateKey(text(row, 'state')), {
      id: row.id,
      state: text(row, 'state'),
      regulator: text(row, 'regulator'),
      layOwnership: level(text(row, 'lay_ownership')),
      licensedOnly: text(row, 'licensed_only').split(/[;,]/).map((kind) => code(kind)).filter(Boolean),
      feeSplitting: level(text(row, 'fee_splitting')),
      source: text(row, 'source'),
    });
  }
  return regimes;
}

/** A fee measured on the practice's collections or profit: what a fee-splitting restriction is about. */
export const SHARE_OF_PRACTICE_FEE_BASES: readonly string[] = ['percent_of_collections', 'percent_of_revenue', 'percent_of_profit'];

/** What sits on each side, by kind: the figures beside the register on the structure view and in metrics. */
export function structureSides(evidence: readonly PackRuleEvidence[]): { management: StructureItem[]; licensed: StructureItem[]; unread: StructureItem[] } {
  const items = structureItems(evidence);
  return { management: items.filter((item) => item.heldBy === 'MANAGEMENT'), licensed: items.filter((item) => item.heldBy === 'LICENSED'), unread: items.filter((item) => item.heldBy === null) };
}

/** The regime counsel states for an item's (or office's) state, matched as the registers write it; undefined when none is on file. */
export const regimeFor = (regimes: ReadonlyMap<string, StateOwnershipRegime>, state: string) => regimes.get(stateKey(state));

export const regimeWords = (regime: StateOwnershipRegime) => `${regime.regulator || 'the regulator'}; ${regime.source || 'no source given'}`;
const reserved = (regime: StateOwnershipRegime, item: StructureItem) => regime.licensedOnly.includes(item.kind) || (item.kind === 'ownership' && regime.layOwnership === 'PROHIBITED');

/** Items the services company holds in a state whose regime, as counsel states it, reserves their kind to the licensed entity. */
export function itemsAcrossTheLine(evidence: readonly PackRuleEvidence[]): StructureItem[] {
  const regimes = ownershipRegimes(evidence);
  return structureItems(evidence).filter((item) => {
    const regime = regimeFor(regimes, item.state);
    return item.heldBy === 'MANAGEMENT' && regime !== undefined && regime.layOwnership !== 'PERMITTED' && reserved(regime, item);
  });
}

/**
 * `structure-across-the-line`: an item the services company holds in a state whose regime, as counsel states it,
 * reserves that kind to the licensed entity (or bars lay ownership of the practice itself). One draft per state:
 * the structure the deal depends on does not hold there until the item moves. A −1 a person makes a closing
 * condition or prices; never a legal conclusion.
 */
export const STRUCTURE_ACROSS_THE_LINE: PackRule = {
  id: 'structure-across-the-line',
  version: '1',
  evidenceTypes: [STRUCTURE_ITEM, STRUCTURE_REGIME],
  detect: ({ evidence }) => {
    const regimes = ownershipRegimes(evidence);
    const crossed = itemsAcrossTheLine(evidence);
    const states = [...new Set(crossed.map((item) => stateKey(item.state)))].sort();
    return states.map((key): PackRuleProposal => {
      const regime = regimes.get(key) as StateOwnershipRegime;
      const items = crossed.filter((item) => stateKey(item.state) === key);
      return {
        key: `${key}:${items.map((item) => item.ref).join(',')}`,
        domain: 'LEGAL',
        title: `${items.length} item${items.length === 1 ? '' : 's'} the services company holds in ${regime.state} must sit with the licensed practice`,
        description:
          `The structure register puts ${items.map((item) => `${item.item} (${item.ref}, ${item.kind.replaceAll('_', ' ')})`).join('; ')} with the services company in ${regime.state}. ` +
          `The ownership regime register (${regimeWords(regime)}) records lay ownership there as ${(regime.layOwnership ?? 'not stated').toLowerCase()} and reserves ${regime.licensedOnly.length ? regime.licensedOnly.map((kind) => kind.replaceAll('_', ' ')).join(', ') : 'the practice itself'} to the licensed entity. ` +
          'The two-entity structure the deal rests on does not hold in that state until these move. Make the restructuring a closing condition, or price the risk; whether the arrangement is lawful is for counsel.',
        severity: 'HIGH',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: null,
        directionRationale: 'A structure the regulator can unwind: a closing condition to move the items, or an indemnity the reviewer prices.',
        evidenceIds: [...items.map((item) => item.id), regime.id].slice(0, MAX_CITED),
      };
    });
  },
};

/**
 * `structure-fee-basis`: the services agreement's fee measured on the practice's collections or profit, in a state
 * whose regime, as counsel states it, prohibits or restricts fee splitting. HIGH when prohibited. A −1 a person
 * makes a term (a fixed or cost-plus fee) or prices.
 */
export const STRUCTURE_FEE_BASIS: PackRule = {
  id: 'structure-fee-basis',
  version: '1',
  evidenceTypes: [STRUCTURE_ITEM, STRUCTURE_REGIME],
  detect: ({ evidence }) => {
    const regimes = ownershipRegimes(evidence);
    return structureItems(evidence).flatMap((item): PackRuleProposal[] => {
      const regime = regimes.get(stateKey(item.state));
      if (item.kind !== 'services_agreement' || !item.feeBasis || !SHARE_OF_PRACTICE_FEE_BASES.includes(item.feeBasis) || !regime) return [];
      if (regime.feeSplitting !== 'PROHIBITED' && regime.feeSplitting !== 'RESTRICTED') return [];
      return [
        {
          key: `${item.ref}:${item.feeBasis}:${regime.feeSplitting}`,
          domain: 'LEGAL',
          title: `The services agreement’s fee is a share of the practice’s ${item.feeBasis === 'percent_of_profit' ? 'profit' : 'collections'}, where fee splitting is ${regime.feeSplitting.toLowerCase()}`,
          description:
            `${item.item} (${item.ref}${item.notes ? `, ${item.notes}` : ''}) sets the services company’s fee as ${item.feeBasis.replaceAll('_', ' ')} in ${regime.state}. ` +
            `The ownership regime register (${regimeWords(regime)}) records fee splitting there as ${regime.feeSplitting.toLowerCase()}. ` +
            'The fee is how the economics cross from the practice to the buyer; if it cannot stand, neither do the earnings the valuation assumes. Make a compliant fee basis (fixed or cost-plus, as counsel advises) a term, or price the risk.',
          severity: regime.feeSplitting === 'PROHIBITED' ? 'HIGH' : 'MEDIUM',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: null,
          directionRationale: 'Earnings that reach the buyer only through the fee: a term to restructure it, or a haircut the reviewer sets.',
          evidenceIds: [item.id, regime.id],
        },
      ];
    });
  },
};

/**
 * `structure-evidence-gaps`: a state in the structure register with no ownership regime on file (ask counsel's
 * memo for it), and a register with no services agreement between the entities. Gaps to close, neutral: neither
 * priced nor relied on. Each is its own draft, so one closing does not leave the other stale.
 */
export const STRUCTURE_EVIDENCE_GAPS: PackRule = {
  id: 'structure-evidence-gaps',
  version: '1',
  evidenceTypes: [STRUCTURE_ITEM, STRUCTURE_REGIME],
  detect: ({ evidence }) => {
    const items = structureItems(evidence);
    if (items.length === 0) return [];
    const regimes = ownershipRegimes(evidence);
    const out: PackRuleProposal[] = [];
    const states = [...new Set(items.map((item) => item.state).filter(Boolean))].sort();
    for (const state of states.filter((name) => !regimes.has(stateKey(name)))) {
      const rows = items.filter((item) => item.state === state);
      out.push({
        key: `${stateKey(state)}:no-regime`,
        domain: 'REGULATORY',
        title: `No ownership regime on file for ${state}`,
        description: `The structure register places ${rows.length} item${rows.length === 1 ? '' : 's'} in ${state}, but the ownership regime register has no row for it. Ask counsel for the state’s rules on who may own the practice, what only the licensed entity may hold and fee splitting; until then the structure there is unchecked.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A gap to close with counsel’s memo, neither priced nor relied on.',
        evidenceIds: rows.map((item) => item.id).slice(0, MAX_CITED),
      });
    }
    if (!items.some((item) => item.kind === 'services_agreement')) {
      out.push({
        key: 'no-services-agreement',
        domain: 'LEGAL',
        title: 'No services agreement between the entities in the structure register',
        description: `The structure register lists ${items.length} item${items.length === 1 ? '' : 's'} across the two entities but no services agreement between them: the agreement that sets the services, the fee, the term and termination. Ask for it and its fee basis before relying on the structure.`,
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: 0,
        directionRationale: 'A gap to close with the agreement itself, neither priced nor relied on.',
        evidenceIds: items.map((item) => item.id).slice(0, MAX_CITED),
      });
    }
    return out;
  },
};

export const STRUCTURE_RULES: readonly PackRule[] = [STRUCTURE_ACROSS_THE_LINE, STRUCTURE_FEE_BASIS, STRUCTURE_EVIDENCE_GAPS];
