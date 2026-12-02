'use client';

import { permissionsForDealRole, sectionApplies, type CompanyType, type DealRole, type Permission } from '@pactlab/domain';
import { AreaSteps, SectionChips, TabNav, Visibility } from '@pactlab/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { en, type Messages } from '../../../../messages/en';

/** The tab words, in the reader's language (passed from the server layout). */
export type DealTabWords = Messages['pact']['tabs'];
const EN_TABS = en.pact.tabs;

/** A section of the deal workspace; where it applies is `DEAL_SECTION_RULES` in @pactlab/domain. */
export interface DealSection {
  readonly path: string;
  readonly label: string;
  /**
   * Pages that sit under this one chip as numbered steps (T-213g, review item 24): the Evidence area is Collect
   * (`/sources`), Review (`/documents`) and Browse (`/evidence`). Each keeps its URL, so deep links still land.
   */
  readonly steps?: readonly string[];
}

/** The Evidence area's steps, in order: Collect, Review, Browse. */
export const EVIDENCE_STEPS = ['/sources', '/documents', '/evidence'] as const;
type EvidenceStep = (typeof EVIDENCE_STEPS)[number];
const STEP_KEY = { '/sources': 'collect', '/documents': 'review', '/evidence': 'browse' } as const satisfies Record<EvidenceStep, string>;

export interface DealGroup {
  readonly key: 'overview' | 'diligence' | 'valuation' | 'close';
  readonly label: string;
  readonly sections: readonly DealSection[];
}

/**
 * The deal workspace in four tabs (T-094 B13). Every page keeps its URL, so
 * deep links still land; each sits under one tab, at most two clicks from
 * anywhere in the deal. "Said vs observed" is reached from Findings, where
 * its verdicts now show on each finding (B7).
 */
export const DEAL_GROUPS: readonly DealGroup[] = [
  {
    key: 'overview',
    label: EN_TABS.groups.overview,
    sections: [
      { path: '', label: EN_TABS.sections[''] },
      { path: '/bidders', label: EN_TABS.sections['/bidders'] },
      { path: '/listing', label: EN_TABS.sections['/listing'] },
      { path: '/screening', label: EN_TABS.sections['/screening'] },
      { path: '/team', label: EN_TABS.sections['/team'] },
      // Connected AI apps' suggestions, waiting for a person to decide (T-084b).
      { path: '/suggestions', label: EN_TABS.sections['/suggestions'] },
    ],
  },
  {
    key: 'diligence',
    label: EN_TABS.groups.diligence,
    // Evidence first, as one journey (T-213g, item 24); then the findings it raises, the finances, and the pack's own
    // tab right after Finances, in the same place in every pack (item 25).
    sections: [
      { path: '/sources', label: EN_TABS.evidenceArea, steps: EVIDENCE_STEPS },
      { path: '/findings', label: EN_TABS.sections['/findings'] },
      { path: '/finances', label: EN_TABS.sections['/finances'] },
      // The pack's own tab, named for the pack (PACK_TAB); a pact shows only its own.
      // A sponsor's offering (T-106): its terms and claims, the track record and the waterfall check.
      { path: '/syndication', label: EN_TABS.sections['/syndication'] },
      // A multifamily property's profile (T-188): the public record and photos for the address, reviewed by the buyer team.
      { path: '/property', label: EN_TABS.sections['/property'] },
      // A music catalog (T-140): the works and rights register, royalty income and termination exposure.
      { path: '/catalog', label: EN_TABS.sections['/catalog'] },
      // An energy package (T-142): plants and interests, production and reserves, decimals, leases and liabilities.
      { path: '/energy', label: EN_TABS.sections['/energy'] },
      // A fintech target (T-159): volume and take rate recomputed, claims, loss rates, licences, compliance evidence and the P&L by year.
      { path: '/fintech', label: EN_TABS.sections['/fintech'] },
      // A few-site clinic (T-161): the owner-operator's share by service line, referral concentration and the clinic lease.
      { path: '/clinics', label: EN_TABS.sections['/clinics'] },
      // A healthcare services target (T-160): collections and payer mix, denials and days in AR, credentials, clinician concentration, payer contracts and the P&L by year.
      { path: '/healthcare', label: EN_TABS.sections['/healthcare'] },
      // A pharma or biotech target (T-163): pipeline claims against the registry, the patent estate against the hold, licence obligations, dependence and R&D burn.
      { path: '/pharma', label: EN_TABS.sections['/pharma'] },
      // An e-commerce or DTC brand (T-164): channel revenue, unit economics on a contribution basis, platform accounts, returns and stock age.
      { path: '/ecommerce', label: EN_TABS.sections['/ecommerce'] },
      // An IT or professional services firm (T-167): realization, fees by client and partner, WIP and debtor ageing, covenant cover and recurring revenue.
      { path: '/services', label: EN_TABS.sections['/services'] },
      // A telecom or media business (T-168): subscriber claims, the rights and carriage register, counterparty concentration and content cost against ARPU.
      { path: '/telecom', label: EN_TABS.sections['/telecom'] },
      // A pooled vehicle (T-141): round checks, vehicle economics, side letters, investor seats and the investor view.
      { path: '/spv', label: EN_TABS.sections['/spv'] },
      // The QoE work product (T-135): schedule, add-back register, working-capital peg.
      { path: '/qoe', label: EN_TABS.sections['/qoe'] },
      { path: '/engineering', label: EN_TABS.sections['/engineering'] },
      { path: '/regulatory', label: EN_TABS.sections['/regulatory'] },
      { path: '/claims', label: EN_TABS.sections['/claims'] },
      // The buyer organization's red lines, rated on this pact's evidence (T-179). Buyer-confidential.
      { path: '/criticals', label: EN_TABS.sections['/criticals'] },
    ],
  },
  {
    key: 'valuation',
    label: EN_TABS.groups.valuation,
    sections: [
      { path: '/raise', label: EN_TABS.sections['/raise'] },
      { path: '/valuation', label: EN_TABS.sections['/valuation'] },
      { path: '/foresight', label: EN_TABS.sections['/foresight'] },
      { path: '/terms', label: EN_TABS.sections['/terms'] },
      // The letter of intent from the agreed terms (T-119).
      { path: '/loi', label: EN_TABS.sections['/loi'] },
      // The seller's own price guidance, posture and justification pack (T-196); never the bidders'.
      { path: '/seller', label: EN_TABS.sections['/seller'] },
    ],
  },
  {
    key: 'close',
    label: EN_TABS.groups.close,
    sections: [
      // The buyer's investment committee decides before signing (T-118); never the seller's.
      { path: '/ic', label: EN_TABS.sections['/ic'] },
      // How the buyer funds the deal, shown to the seller as attested (T-117).
      { path: '/financing', label: EN_TABS.sections['/financing'] },
      // The buyer confirms every material figure before close, and waives on the record (T-197); never the seller's.
      { path: '/confirmation', label: EN_TABS.sections['/confirmation'] },
      // The seller's own pre-sale structuring checklist (T-122); never the buyer side's, not even as a tab name.
      { path: '/structuring', label: EN_TABS.sections['/structuring'] },
      // Both sides sign the agreed terms and work the checklist here (T-107).
      { path: '/closing', label: EN_TABS.sections['/closing'] },
      { path: '/post-close', label: EN_TABS.sections['/post-close'] },
    ],
  },
];

/** Every section, flattened; kept for callers that only need the paths. */
export const DEAL_SECTIONS: readonly DealSection[] = DEAL_GROUPS.flatMap((group) => group.sections);

/** Every page path a section covers: its own, and its steps'. */
export function sectionPaths(section: DealSection): readonly string[] {
  return section.steps ?? [section.path];
}

/**
 * The pack's own tab is named for the pack (T-213g, item 25): "Fintech", not "Payments". The section a pact's company
 * type opens as its pack tab; a pact shows only its own. Small clinics also open Healthcare, which keeps its own name.
 */
export const PACK_TAB: Readonly<Partial<Record<CompanyType, string>>> = {
  MULTIFAMILY_SYNDICATION: '/syndication',
  MULTIFAMILY: '/property',
  MUSIC_RIGHTS: '/catalog',
  ENERGY_GENERATION: '/energy',
  FINTECH: '/fintech',
  HEALTHCARE: '/healthcare',
  SMALL_CLINICS: '/clinics',
  PHARMA_BIOTECH: '/pharma',
  ECOMMERCE_DTC: '/ecommerce',
  PROFESSIONAL_SERVICES: '/services',
  TELECOM_MEDIA: '/telecom',
  STARTUP_SPV: '/spv',
};

const matches = (rest: string, path: string) => rest === path || rest.startsWith(`${path}/`);

/** The step of a stepped section a path is on (the Evidence area's '/documents' for a document), else null. */
export function dealStep(dealId: string, pathname: string): string | null {
  const base = `/deals/${dealId}`;
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : '';
  for (const section of DEAL_SECTIONS) for (const step of section.steps ?? []) if (matches(rest, step)) return step;
  return null;
}

/** The section of a deal a path belongs to ('' for the overview); a step's page belongs to its section's chip. */
export function dealSection(dealId: string, pathname: string): string {
  const base = `/deals/${dealId}`;
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : '';
  return DEAL_SECTIONS.find((section) => section.path !== '' && sectionPaths(section).some((path) => matches(rest, path)))?.path ?? '';
}

/** The tab a section sits under. */
export function dealGroup(section: string): DealGroup {
  return DEAL_GROUPS.find((group) => group.sections.some((entry) => entry.path === section)) ?? (DEAL_GROUPS[0] as DealGroup);
}

/** Only the sections this pact needs (batch 2): the rule table in @pactlab/domain decides. */
const visible = (sections: readonly DealSection[], companyType: CompanyType | null, sellerLed = false, packModules: readonly string[] = []) =>
  sections.filter((section) => sectionApplies(section.path, { companyType, initiatedBy: sellerLed ? 'SELLER' : 'BUYER', packModules }));

/** Sections only the seller's party sees (T-122): a buyer-led pact's contributors, or a seller-led pact's own side. */
const SELLER_PARTY_ONLY = new Set(['/structuring']);
/** Sections only the pact's own side ever sees, not even as a tab name (T-118). */
const OWN_SIDE_ONLY = new Set(['/ic', '/confirmation', '/seller', '/criticals', '/suggestions', '/qoe', '/syndication', '/property', '/catalog', '/energy', '/fintech', '/healthcare', '/clinics', '/pharma', '/ecommerce', '/services', '/telecom', '/spv']);

/**
 * What a section's page needs from the reader's role (T-213c, item 4 of the December review): the permission its API
 * checks. A tab the role cannot open is never shown, so a guest meets no "No access" dead end. The API still decides.
 */
export const SECTION_NEEDS: Readonly<Record<string, Permission>> = {
  '/findings': 'EVIDENCE_READ',
  '/screening': 'BUYER_ANALYSIS_READ',
  '/finances': 'BUYER_ANALYSIS_READ',
  '/engineering': 'BUYER_ANALYSIS_READ',
  '/regulatory': 'BUYER_ANALYSIS_READ',
  '/claims': 'BUYER_ANALYSIS_READ',
  '/valuation': 'BUYER_ANALYSIS_READ',
  '/foresight': 'BUYER_ANALYSIS_READ',
  '/post-close': 'BUYER_ANALYSIS_READ',
  ...Object.fromEntries([...OWN_SIDE_ONLY].filter((path) => path !== '/suggestions').map((path) => [path, 'BUYER_ANALYSIS_READ' as const])),
};

/** Sections whose content only the pact's own side sees: they carry the "only your team" line (T-213c). */
export const CONFIDENTIAL_SECTIONS: ReadonlySet<string> = new Set([...OWN_SIDE_ONLY, ...Object.keys(SECTION_NEEDS)]);

/** The sections of one tab a reader may open: the pact's pack, their side, and their role's permissions. */
export function openSections(
  sections: readonly DealSection[],
  options: { companyType: CompanyType | null; sellerLed: boolean; packModules: readonly string[]; counterparty: boolean; role: DealRole | null },
): DealSection[] {
  const granted = options.role ? permissionsForDealRole(options.role) : null;
  return visible(sections, options.companyType, options.sellerLed, options.packModules)
    .filter((section) => !options.counterparty || !OWN_SIDE_ONLY.has(section.path))
    .filter((section) => !SELLER_PARTY_ONLY.has(section.path) || (options.sellerLed ? !options.counterparty : options.counterparty))
    .filter((section) => {
      const needs = SECTION_NEEDS[section.path];
      // An unread role hides nothing: the page says what it can.
      return !needs || granted === null || granted.has(needs);
    });
}

/** Four tabs across the deal, and the open tab's sections beneath them; sub-pages keep their section highlighted. */
export function DealTabs({
  dealId,
  companyType = null,
  packModules = [],
  sellerLed = false,
  counterparty = false,
  pendingSuggestions = null,
  role = null,
  confidentialNote = null,
  packName = null,
  words = EN_TABS,
}: {
  dealId: string;
  companyType?: CompanyType | null;
  /** Pack modules the pact switched on (T-199): the AI-platform module adds Engineering to a pharma pact. */
  packModules?: readonly string[];
  sellerLed?: boolean;
  counterparty?: boolean;
  /** Suggestions waiting; null hides the section (no app can connect, or not the caller's to decide). */
  pendingSuggestions?: number | null;
  /** The reader's role on the pact: tabs it cannot open are not shown (T-213c). */
  role?: DealRole | null;
  /** The line on a confidential tab, in the reader's language; null for a counterparty. */
  confidentialNote?: string | null;
  /** The pact's pack, in the reader's language: its own tab's name (item 25). */
  packName?: string | null;
  words?: DealTabWords;
}) {
  const label = (section: DealSection) => {
    if (section.steps) return words.evidenceArea;
    // The pack's own tab, named for the pack (item 25).
    if (companyType && PACK_TAB[companyType] === section.path) return packName ?? section.label;
    return words.sections[section.path as keyof DealTabWords['sections']] ?? section.label;
  };
  const pathname = usePathname();
  const active = dealSection(dealId, pathname);
  const step = dealStep(dealId, pathname);
  const group = dealGroup(active);
  const options = { companyType, sellerLed, packModules, counterparty, role };
  const sections = openSections(group.sections, options)
    .filter((section) => section.path !== '/suggestions' || pendingSuggestions !== null || active === '/suggestions')
    .map((section) => ({ ...section, label: section.path === '/suggestions' && pendingSuggestions ? words.suggestionsCount.replace('{count}', String(pendingSuggestions)) : label(section) }));
  return (
    <div className="flex flex-col gap-3">
      <TabNav
        label={words.label}
        items={DEAL_GROUPS.flatMap((entry) => {
          const open = openSections(entry.sections, options);
          // A tab with nothing the reader can open is not shown at all (T-213c).
          if (open.length === 0 && entry.key !== group.key) return [];
          return [{ href: `/deals/${dealId}${open[0]?.path ?? ''}`, label: words.groups[entry.key], active: entry.key === group.key }];
        })}
      />
      {sections.length > 1 ? (
        <SectionChips
          label={words.sectionsLabel.replace('{group}', words.groups[group.key])}
          link={Link}
          items={sections.map((section) => ({ href: `/deals/${dealId}${section.path}`, label: section.label, current: section.path === active }))}
        />
      ) : null}
      {step ? (
        <AreaSteps
          label={words.evidenceSteps.label}
          link={Link}
          steps={EVIDENCE_STEPS.map((path) => ({ href: `/deals/${dealId}${path}`, title: words.evidenceSteps[STEP_KEY[path]].title, hint: words.evidenceSteps[STEP_KEY[path]].hint, current: path === step }))}
        />
      ) : null}
      {confidentialNote && CONFIDENTIAL_SECTIONS.has(active) ? (
        <Visibility confidential tone="light">
          {confidentialNote}
        </Visibility>
      ) : null}
    </div>
  );
}
