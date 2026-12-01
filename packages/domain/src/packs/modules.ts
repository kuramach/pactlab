import type { ImportTarget } from '../imports/targets';
import type { PackDocumentCategory } from '../intake/categories';
import type { CompanyType } from '../pacts/types';
import { packFor, type PackDefinition, type PackId } from './registry';

/**
 * Optional pack modules (T-199, ADR 0078): evidence a pack adds only for the pacts that switch it on. A
 * module is stored on the pact (`deals.pack_modules`), set at creation or in the pact's settings, and audited.
 * Off, the pack is exactly its registry entry; on, the module's imports, rules and sources join it, by
 * reference — a module never copies another pack's analyses, it lists them.
 */
export const PACK_MODULE_IDS = ['AI_PLATFORM', 'DENTAL'] as const;
export type PackModuleId = (typeof PACK_MODULE_IDS)[number];

/** Source kinds a module adds to the pact's source plan (`sourcesFor`). */
export type ModuleSourceKind = 'CODE' | 'DELIVERY';

export interface PackModuleDefinition {
  readonly id: PackModuleId;
  readonly label: string;
  /** One line for the switch, in plain words. */
  readonly description: string;
  /** The packs that offer the module. */
  readonly packs: readonly PackId[];
  /** Import targets the module adds after the pack's own (dependencies first). */
  readonly importTargets: readonly ImportTarget[];
  /** Finding rules the module adds after the pack's own. */
  readonly findingRules: readonly string[];
  /** Sources the module adds: the Software & SaaS connectors and analyses, reused as they are. */
  readonly sources: readonly ModuleSourceKind[];
  readonly documentCategories?: readonly PackDocumentCategory[];
}

export const PACK_MODULES: Readonly<Record<PackModuleId, PackModuleDefinition>> = {
  // An AI-first biotech (T-199): its code (the GitHub, GitLab and Jira connectors, code provenance and
  // ownership, the licence inventory, contributor concentration and the security scan, exactly as Software &
  // SaaS reads them), its datasets and its models are diligence evidence beside the pipeline.
  AI_PLATFORM: {
    id: 'AI_PLATFORM',
    label: 'AI platform',
    description: 'The company discovers or designs with AI: read its code, its dataset and model registers, and check data rights, model licences, lab validation, key engineers and platform economics.',
    packs: ['PHARMA_BIOTECH'],
    importTargets: ['PHARMA_DATASET_REGISTER', 'PHARMA_MODEL_REGISTER'],
    findingRules: [
      'pharma-platform-data-rights',
      'pharma-platform-provenance',
      'pharma-platform-validation',
      'pharma-platform-model-licence',
      'pharma-platform-key-people',
      'pharma-platform-compute',
      'pharma-platform-partner-concentration',
    ],
    sources: ['CODE', 'DELIVERY'],
  },
  // A dental practice in a small clinics pact (T-210): the practice type selects it. The clinics pack's imports,
  // P&L trend and history run as they are; the variant adds what a dental practice is diligenced on — production
  // by provider, PPO economics, the patient base and hygiene recall, associates and what retains them, the
  // two-entity DSO structure, and each dentist's malpractice cover and board standing.
  DENTAL: {
    id: 'DENTAL',
    label: 'Dental practice',
    description:
      'The practice is a dental practice, often sold into a DSO: read production by provider, PPO write-offs and fee schedules, active patients and hygiene recall, associate retention, the DSO and dentist-owned practice structure, malpractice cover and board standing.',
    packs: ['SMALL_CLINICS'],
    // The ownership regime first: the structure register is read against it.
    importTargets: ['DENTAL_PRODUCTION', 'DENTAL_COLLECTIONS', 'DENTAL_PATIENT_BASE', 'DENTAL_ASSOCIATES', 'DENTAL_COMPLIANCE', 'STRUCTURE_OWNERSHIP_REGIME', 'STRUCTURE_REGISTER'],
    findingRules: [
      'dental-writeoff-trend',
      'dental-fee-schedule-concentration',
      'dental-associate-concentration',
      'dental-recall-trend',
      'dental-active-patients-trend',
      'dental-compliance',
      'structure-across-the-line',
      'structure-fee-basis',
      'structure-evidence-gaps',
    ],
    sources: [],
    documentCategories: ['SERVICES_AGREEMENT', 'OWNERSHIP_MEMO', 'MALPRACTICE_CERTIFICATE', 'BOARD_LOOKUP'],
  },
};

export const isPackModuleId = (value: string): value is PackModuleId => (PACK_MODULE_IDS as readonly string[]).includes(value);

/** The modules a pact of this company type may switch on. */
export function modulesOffered(companyType: CompanyType | null | undefined): PackModuleDefinition[] {
  return PACK_MODULE_IDS.map((id) => PACK_MODULES[id]).filter((module) => companyType && companyType !== 'OTHER' && module.packs.includes(companyType));
}

/** The stored modules that apply to this company type, in registry order; anything else is ignored. */
export function activeModules(companyType: CompanyType | null | undefined, stored: readonly string[] | null | undefined): PackModuleId[] {
  const offered = new Set(modulesOffered(companyType).map((module) => module.id));
  return PACK_MODULE_IDS.filter((id) => offered.has(id) && (stored ?? []).includes(id));
}

const merged = <T>(base: readonly T[], extra: readonly T[]) => [...base, ...extra.filter((item) => !base.includes(item))];

/**
 * The pack a pact reads: its company type's registry entry plus every module it has switched on. With no
 * module this is `packFor(companyType)` itself, unchanged.
 */
export function packWithModules(companyType: CompanyType | null | undefined, stored: readonly string[] | null | undefined): PackDefinition {
  return applyModules(packFor(companyType), companyType, stored);
}

/** A pack (the registry's, or a test's own) with the pact's modules added. */
export function applyModules(pack: PackDefinition, companyType: CompanyType | null | undefined, stored: readonly string[] | null | undefined): PackDefinition {
  const modules = activeModules(companyType, stored).map((id) => PACK_MODULES[id]);
  if (modules.length === 0) return pack;
  return modules.reduce<PackDefinition>(
    (current, module) => ({
      ...current,
      importTargets: merged(current.importTargets, module.importTargets),
      findingRules: merged(current.findingRules, module.findingRules),
      ...(module.documentCategories ? { documentCategories: merged(current.documentCategories ?? [], module.documentCategories) } : {}),
    }),
    pack,
  );
}

/** The source kinds the pact's modules add. */
export function moduleSources(companyType: CompanyType | null | undefined, stored: readonly string[] | null | undefined): ModuleSourceKind[] {
  return [...new Set(activeModules(companyType, stored).flatMap((id) => PACK_MODULES[id].sources))];
}
