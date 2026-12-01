import type { PackId } from '../packs/registry';

/**
 * Regulator registry (T-091 Part 5). For each pack: the authorities that can
 * block or condition a deal and the theory of harm each runs, and how deep the
 * screen goes. It is a checklist with evidence slots for the analyst — never a
 * prediction, and not legal advice.
 */
export interface Authority {
  readonly name: string;
  readonly scope: string;
  readonly theoryOfHarm: string;
}

export interface RegulatoryProfile {
  /** FULL runs the local-market, remedy and covenant machinery; LIGHT shows the checklist and covenants only. */
  readonly depth: 'FULL' | 'LIGHT';
  readonly authorities: readonly Authority[];
}

const ANTITRUST: readonly Authority[] = [
  { name: 'Federal antitrust agencies (FTC / DOJ Antitrust Division)', scope: 'Merger review under the HSR Act and Clayton Act §7', theoryOfHarm: 'Lessened competition in relevant local or national markets; labor-market effects' },
  { name: 'State attorneys general', scope: 'State and federal antitrust enforcement, alone or alongside the federal agencies', theoryOfHarm: 'Local-market concentration and price effects in the state' },
];

const extra = (...authorities: Authority[]) => [...ANTITRUST, ...authorities];

export const REGULATORY_PROFILES: Readonly<Record<PackId, RegulatoryProfile>> = {
  SOFTWARE_SAAS: { depth: 'FULL', authorities: ANTITRUST },
  FINTECH: {
    depth: 'FULL',
    authorities: extra(
      { name: 'Banking regulators (federal and state)', scope: 'Change-in-control approvals for chartered entities and bank partnerships', theoryOfHarm: 'Safety and soundness; consumer-protection posture' },
      { name: 'Consumer Financial Protection Bureau', scope: 'Supervision of consumer financial products', theoryOfHarm: 'Consumer harm in lending, payments or servicing' },
    ),
  },
  HEALTHCARE: { depth: 'FULL', authorities: extra({ name: 'State health departments', scope: 'Licensing and, where it applies, certificate-of-need review', theoryOfHarm: 'Access, cost and quality of care in the service area' }) },
  TELECOM_MEDIA: {
    depth: 'FULL',
    authorities: extra(
      { name: 'Federal Communications Commission', scope: 'Transfer of licenses; public-interest review', theoryOfHarm: 'Public interest, competition and service obligations' },
      { name: 'State public utility commissions', scope: 'Transfer approvals for regulated carriers', theoryOfHarm: 'Service quality and rates for subscribers in the state' },
    ),
  },
  PROFESSIONAL_SERVICES: { depth: 'FULL', authorities: ANTITRUST },
  PHARMA_BIOTECH: {
    depth: 'FULL',
    authorities: extra({ name: 'Food and Drug Administration', scope: 'Transfer of applications and approvals; manufacturing compliance', theoryOfHarm: 'Not a merger authority; its posture affects pipeline value and timing' }),
  },
  ECOMMERCE_DTC: { depth: 'FULL', authorities: ANTITRUST },
  MULTIFAMILY: { depth: 'FULL', authorities: extra({ name: 'Local land-use and housing authorities', scope: 'Zoning, rent regulation and affordability covenants', theoryOfHarm: 'Covenant compliance and tenant protections' }) },
  COMMERCIAL_PROPERTY: { depth: 'FULL', authorities: extra({ name: 'Local land-use authorities', scope: 'Zoning and permitted use', theoryOfHarm: 'Use restrictions on the properties' }) },
  HOTELS: { depth: 'FULL', authorities: extra({ name: 'Franchisors (brand consent)', scope: 'Consent to change of ownership under franchise agreements', theoryOfHarm: 'Not a regulator: a contractual consent that can condition or block the transfer' }) },
  SMALL_CLINICS: { depth: 'FULL', authorities: extra({ name: 'State health departments', scope: 'Licensing and, where it applies, certificate-of-need review', theoryOfHarm: 'Access, cost and quality of care in the service area' }) },
  HOSPITALS: {
    depth: 'FULL',
    authorities: extra(
      { name: 'State health departments', scope: 'Licensing, certificate-of-need and transaction notice laws', theoryOfHarm: 'Access, cost and quality of care; local hospital-market concentration and payer bargaining' },
      { name: 'Centers for Medicare & Medicaid Services', scope: 'Change of ownership for provider agreements', theoryOfHarm: 'Continuity of participation and billing' },
    ),
  },
  // The property side as Multifamily; the raise adds the exempt-offering rules the investors rely on.
  MULTIFAMILY_SYNDICATION: {
    depth: 'FULL',
    authorities: extra(
      { name: 'Local land-use and housing authorities', scope: 'Zoning, rent regulation and affordability covenants', theoryOfHarm: 'Covenant compliance and tenant protections' },
      { name: 'Securities regulators', scope: 'Exempt-offering rules for the raise (Regulation D 506(b) or 506(c))', theoryOfHarm: 'Investor eligibility and disclosure' },
    ),
  },
  // A catalog purchase rarely meets merger review; the rights authorities hold the records title diligence reads.
  MUSIC_RIGHTS: {
    depth: 'LIGHT',
    authorities: [
      { name: 'U.S. Copyright Office', scope: 'Registration and recordation of transfers; notices of termination under 17 U.S.C. §203 and §304', theoryOfHarm: 'Not a merger authority: its records show chain of title and terminable grants' },
      ...ANTITRUST,
    ],
  },
  // Energy assets (T-142): transfers of generation need federal power approval, and permits and leases
  // move only with the agencies' and lessors' consent; the screen is a checklist, not a prediction.
  ENERGY_GENERATION: {
    depth: 'LIGHT',
    authorities: [
      { name: 'Federal Energy Regulatory Commission', scope: 'Approval of transfers of jurisdictional generation and transmission facilities (Federal Power Act §203)', theoryOfHarm: 'Effects on competition, rates and regulation in power markets' },
      { name: 'Environmental agencies (EPA and state)', scope: 'Transfer of air, water and coal-ash (CCR) permits; consent decrees and remediation orders', theoryOfHarm: 'Not a merger authority: permit conditions and open obligations travel with the asset' },
      { name: 'State oil & gas commissions and land offices', scope: 'Operator transfers, plugging bonds and approval of lease assignments on state and federal land', theoryOfHarm: 'Not a merger authority: bonding and well-plugging obligations' },
      ...ANTITRUST,
    ],
  },
  // A pooled vehicle buying into one round (T-141): no merger review; the vehicle's own offering is exempt-offering law.
  STARTUP_SPV: {
    depth: 'LIGHT',
    authorities: [
      { name: 'Securities regulators', scope: 'The vehicle\'s exempt offering (Regulation D 506(b) or 506(c)) and its Form D notice', theoryOfHarm: 'Investor eligibility and disclosure' },
      { name: 'Investment-adviser regulators', scope: 'Whether the organizer advises the vehicle under an exemption (e.g. the venture capital fund adviser exemption)', theoryOfHarm: 'Not a merger authority: counsel confirms the organizer\'s status' },
    ],
  },
  // A law practice (T-209): who may own a practice is a question for each state's highest court and bar, not a
  // merger authority. The screen is a checklist of the regimes the offices sit under, never a legal view.
  LAW_FIRM: {
    depth: 'LIGHT',
    authorities: [
      { name: 'State supreme courts and bars', scope: 'Rules on who may own a law practice and share its fees (the state\'s version of ABA Model Rule 5.4), lawyer discipline and trust accounts', theoryOfHarm: 'Not a merger authority: the structure must keep the practice, its fees and its client money with lawyers where the state requires it' },
      { name: 'Arizona Supreme Court', scope: 'Licensing of alternative business structures in which nonlawyers may hold an interest', theoryOfHarm: 'Not a merger authority: an Arizona office may sit inside a licensed structure' },
      { name: 'Utah Supreme Court (regulatory sandbox)', scope: 'Authorization of nontraditional legal-services entities in the sandbox', theoryOfHarm: 'Not a merger authority: a Utah office may sit in an authorized sandbox entity' },
      ...ANTITRUST,
    ],
  },
  // A seed round has no merger review: the light screen keeps the checklist and the covenant tracker only.
  VENTURE_RAISE: { depth: 'LIGHT', authorities: [{ name: 'Securities regulators', scope: 'Exempt-offering rules for the round', theoryOfHarm: 'Investor eligibility and disclosure' }] },
};

export function regulatoryProfile(pack: PackId): RegulatoryProfile {
  return REGULATORY_PROFILES[pack];
}
