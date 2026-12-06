import type { ImportTarget } from '../imports/targets';
import type { PackDocumentCategory } from '../intake/categories';
import type { CompanyType } from '../pacts/types';
import type { PackDefinition, PackId } from './registry';

/**
 * Pack lenses (T-218, ADR 0083): named, versioned groups of rules and evidence demands that belong to one company
 * type and apply only to some deal shapes (an ABS exit, a carve-out, a ManCo). The pack's core rules are not lenses
 * and stay always on; only the 2026-12 additions register here.
 *
 * Which lenses a pact runs is configuration, never a model decision: the organization's default for the company
 * type, as the pact's own choice (made at creation, or overridden later with a reason) modifies it. A lens that is
 * off is silent: its rules do not run, its imports are not offered and intake, checklists and Rinse never ask for
 * its documents, because it is simply not merged into the pack the pact reads (`applyLenses`).
 *
 * The help a person reads before choosing (what it checks, when it applies, an example, the evidence it asks for,
 * what changes when it is on) lives here once, in plain words, and every surface renders it from here.
 */
export type PackLensId = `${string}.${string}`;

export interface PackLensDefinition {
  readonly id: PackLensId;
  /** Bumped when the lens's rules or evidence change; stamped on every valuation run. */
  readonly version: number;
  readonly companyType: PackId;
  readonly title: string;
  /** One line: the deal shapes it applies to. */
  readonly appliesWhen: string;
  /** What the lens checks, for a first-time user (no pack-internal jargon). */
  readonly introduction: string;
  /** A one-line example of a deal it fits. */
  readonly example: string;
  /** The evidence it will ask for when on. */
  readonly evidenceAsked: string;
  /** What changes in the analysis when it is on. */
  readonly whenOn: string;
  /** Default for an organization that has not chosen one. */
  readonly defaultOn: boolean;
  /** False until the lens's rules ship: a lens that would check nothing is never offered. */
  readonly available: boolean;
  readonly findingRules: readonly string[];
  /** The evidence types the lens's rules read (and its imports produce). */
  readonly evidenceTypes: readonly string[];
  readonly importTargets: readonly ImportTarget[];
  readonly documentCategories?: readonly PackDocumentCategory[];
}

export type LensRegistry = Readonly<Record<string, PackLensDefinition>>;

export const PACK_LENSES: LensRegistry = {
  // T-217: a mature oil and gas field exited or refinanced through a securitization of its producing reserves.
  'energy.abs': {
    id: 'energy.abs',
    version: 1,
    companyType: 'ENERGY_GENERATION',
    title: 'Securitization exit (ABS)',
    appliesWhen: 'The interests are being sold into, or valued against, an asset-backed securitization of their producing reserves.',
    introduction:
      'Tests the securitization’s own stated terms against the evidence: that only proved developed producing reserves back the notes, that the advance rate and debt-service coverage are supported by the reserve report and production, that concentration limits hold, and that the hedges cover what the terms require.',
    example: 'Your exit is a securitization of the fields rather than a sale.',
    evidenceAsked: 'The securitization term sheet or note terms, and the hedge positions on the securitized volumes.',
    whenOn: 'Collateral counts producing reserves only, leverage and coverage are checked against the notes, and the scenario output shows the securitization’s proceeds beside an outright sale of the same interests.',
    defaultOn: false,
    available: true,
    findingRules: ['energy-abs-pdp-eligibility', 'energy-abs-advance-rate', 'energy-abs-coverage', 'energy-abs-concentration', 'energy-abs-hedge-cover'],
    evidenceTypes: ['energy.abs_structure', 'energy.hedge'],
    importTargets: ['ENERGY_ABS_STRUCTURE', 'ENERGY_HEDGES'],
    documentCategories: ['ABS_TERM_SHEET', 'HEDGE_CONFIRMATION'],
  },
  // T-241: a build-to-rent community (detached homes or townhomes on platted lots), a variant inside MULTIFAMILY.
  'multifamily.build-to-rent': {
    id: 'multifamily.build-to-rent',
    version: 1,
    companyType: 'MULTIFAMILY',
    title: 'Build-to-rent community',
    appliesWhen: 'The target is a build-to-rent community — detached homes or townhomes on platted lots, possibly phased, forward-sold, or still leasing up.',
    introduction:
      'Reads the community home by home instead of as one apartment asset: whether the value assumes stabilised occupancy on phases not yet built or leased, whether homes are leasing as fast as the delivery schedule and the forward buyer’s takeout assume, whether operating costs are underwritten per home (turns, scattered-site maintenance, HOA) rather than per apartment unit, and whether the takeout rests on one builder or on conditions not yet met.',
    example: 'You are buying 120 townhomes in three phases, one still platted, with a forward buyer committed to take out phase two.',
    evidenceAsked: 'A register of every home or lot (build status, lease status and rent, lease dates), per-home expense lines, the pro forma by phase, and the forward purchase or builder agreement terms.',
    whenOn: 'Value placed at stabilised occupancy on unbuilt or unleased phases is flagged with its share of the total, absorption is compared with the takeout schedule phase by phase, per-home costs are tested against the history, and builder and takeout conditions are surfaced.',
    defaultOn: false,
    available: true,
    findingRules: ['multifamily-btr-unstabilised-value', 'multifamily-btr-absorption', 'multifamily-btr-expense-realism', 'multifamily-btr-builder-concentration', 'multifamily-btr-forward-takeout'],
    evidenceTypes: ['multifamily.btr_home', 'multifamily.btr_expense', 'multifamily.forward_commitment', 'multifamily.btr_proforma'],
    importTargets: ['MULTIFAMILY_BTR_HOMES', 'MULTIFAMILY_BTR_EXPENSES', 'MULTIFAMILY_FORWARD_COMMITMENTS', 'MULTIFAMILY_BTR_PRO_FORMA'],
    documentCategories: ['FORWARD_PURCHASE_AGREEMENT', 'BUILDER_AGREEMENT'],
  },
};

const lensesOf = (registry: LensRegistry) => Object.values(registry);

/** Every lens registered for a company type, offered or not (registry order). */
export function lensesFor(companyType: CompanyType | null | undefined, registry: LensRegistry = PACK_LENSES): PackLensDefinition[] {
  return lensesOf(registry).filter((lens) => companyType && companyType !== 'OTHER' && lens.companyType === companyType);
}

/** The lenses a pact of this company type may choose: those whose rules have shipped. */
export function lensesOffered(companyType: CompanyType | null | undefined, registry: LensRegistry = PACK_LENSES): PackLensDefinition[] {
  return lensesFor(companyType, registry).filter((lens) => lens.available);
}

/** Company types that have at least one lens to offer. */
export function companyTypesWithLenses(registry: LensRegistry = PACK_LENSES): PackId[] {
  return [...new Set(lensesOf(registry).filter((lens) => lens.available).map((lens) => lens.companyType))];
}

export const isLensId = (value: string, registry: LensRegistry = PACK_LENSES): boolean => Object.hasOwn(registry, value);

/** The organization's stored default for one lens of one company type (latest wins). */
export interface OrgLensDefault {
  readonly companyType: string;
  readonly lensId: string;
  readonly enabled: boolean;
}

/** The pact's latest stored choice for one lens: made at creation, or an override with its reason. */
export interface PactLensChoice {
  readonly lensId: string;
  readonly enabled: boolean;
  readonly origin: 'CREATION' | 'OVERRIDE';
  readonly reason: string | null;
  readonly setBy: string;
  readonly setAt: string;
}

export type LensSource = 'PLATFORM_DEFAULT' | 'ORG_DEFAULT' | 'PACT_CREATION' | 'PACT_OVERRIDE';

export interface LensSelectionEntry {
  readonly lensId: string;
  readonly version: number;
  readonly enabled: boolean;
  readonly source: LensSource;
  /** What the pact would run with no choice of its own: the organization's default, else the platform's. */
  readonly defaultEnabled: boolean;
  readonly choice: PactLensChoice | null;
}

/**
 * The selection a pact runs under: for every lens offered to its company type, the pact's own latest choice if it
 * made one, else the organization's default, else the lens's platform default. Deterministic and order-stable.
 */
export function resolveLensSelection(input: {
  readonly companyType: CompanyType | null | undefined;
  readonly orgDefaults: readonly OrgLensDefault[];
  readonly choices: readonly PactLensChoice[];
  readonly registry?: LensRegistry;
}): LensSelectionEntry[] {
  return lensesOffered(input.companyType, input.registry).map((lens) => {
    const orgDefault = input.orgDefaults.find((row) => row.lensId === lens.id && row.companyType === lens.companyType);
    const defaultEnabled = orgDefault ? orgDefault.enabled : lens.defaultOn;
    const choice = input.choices.find((row) => row.lensId === lens.id) ?? null;
    const source: LensSource = choice ? (choice.origin === 'CREATION' ? 'PACT_CREATION' : 'PACT_OVERRIDE') : orgDefault ? 'ORG_DEFAULT' : 'PLATFORM_DEFAULT';
    return { lensId: lens.id, version: lens.version, enabled: choice ? choice.enabled : defaultEnabled, source, defaultEnabled, choice };
  });
}

/** The ids switched on in a resolved selection. */
export const enabledLensIds = (selection: readonly LensSelectionEntry[]): string[] => selection.filter((entry) => entry.enabled).map((entry) => entry.lensId);

/** What a valuation run records: the exact selection it ran under (empty for a company type with no lenses). */
export interface LensSelectionStamp {
  readonly lenses: readonly { readonly id: string; readonly version: number; readonly enabled: boolean; readonly source: LensSource }[];
}

export const lensSelectionStamp = (selection: readonly LensSelectionEntry[]): LensSelectionStamp => ({
  lenses: selection.map((entry) => ({ id: entry.lensId, version: entry.version, enabled: entry.enabled, source: entry.source })),
});

const merged = <T>(base: readonly T[], extra: readonly T[]) => [...base, ...extra.filter((item) => !base.includes(item))];

/**
 * A pack with the pact's enabled lenses added (after its core and any modules). A lens that is off, unavailable or
 * belongs to another company type adds nothing, so its rules never run and nothing asks for its evidence. With no
 * lens on this returns the pack itself, unchanged.
 */
export function applyLenses(pack: PackDefinition, companyType: CompanyType | null | undefined, enabled: readonly string[], registry: LensRegistry = PACK_LENSES): PackDefinition {
  const lenses = lensesOffered(companyType, registry).filter((lens) => enabled.includes(lens.id));
  if (lenses.length === 0) return pack;
  return lenses.reduce<PackDefinition>(
    (current, lens) => ({
      ...current,
      importTargets: merged(current.importTargets, lens.importTargets),
      findingRules: merged(current.findingRules, lens.findingRules),
      ...(lens.documentCategories && lens.documentCategories.length > 0 ? { documentCategories: merged(current.documentCategories ?? [], lens.documentCategories) } : {}),
    }),
    pack,
  );
}

/** The rule ids that belong to some lens (so a rule run can say which lens raised a finding). */
export function lensOfRule(ruleId: string, registry: LensRegistry = PACK_LENSES): PackLensDefinition | null {
  return lensesOf(registry).find((lens) => lens.findingRules.includes(ruleId)) ?? null;
}

/** A lens's help, the one copy every surface renders (pact creation, pact settings, organization defaults). */
export interface LensHelp {
  readonly id: string;
  readonly version: number;
  readonly companyType: PackId;
  readonly title: string;
  readonly appliesWhen: string;
  readonly introduction: string;
  readonly example: string;
  readonly evidenceAsked: string;
  readonly whenOn: string;
}

export const lensHelp = (lens: PackLensDefinition): LensHelp => ({
  id: lens.id,
  version: lens.version,
  companyType: lens.companyType,
  title: lens.title,
  appliesWhen: lens.appliesWhen,
  introduction: lens.introduction,
  example: lens.example,
  evidenceAsked: lens.evidenceAsked,
  whenOn: lens.whenOn,
});
