import type { FindingDomain, ValuationDirection } from '@pactlab/domain';
import {
  CONFIRMATION_AGREED_SIGNAL,
  CONFIRMATION_DECLINED_SIGNAL,
  CONFIRMATION_DISAGREED_SIGNAL,
  THIRD_PARTY_CONFIRMATION_EVIDENCE,
} from '@pactlab/domain';
import { CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE, ISSUE_LINK_EVIDENCE_TYPE, PULL_REQUEST_EVIDENCE_TYPE, REPOSITORY_HEAD_EVIDENCE_TYPE } from './github/evidence';
import { DELIVERY_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE, JIRA_ISSUE_EVIDENCE_TYPE, JIRA_SPRINT_EVIDENCE_TYPE } from './jira/evidence';
import { DEPENDENCY_ALERT_EVIDENCE_TYPE } from './mcp/evidence-types';
import { BANK_ACCOUNT_EVIDENCE, BANK_TRANSACTION_EVIDENCE } from './bank/plaid';
import { LEDGER_COMPANY_EVIDENCE, LEDGER_TRANSACTION_EVIDENCE } from './ledger/quickbooks';
import { PM_BANK_DEPOSIT_EVIDENCE, PM_LEASE_EVIDENCE, PM_LEDGER_ENTRY_EVIDENCE, PM_PROPERTY_EVIDENCE } from './property-management/records';
import { LEDGER_HISTORY_EVIDENCE } from './ledger/xero';
import { CRM_ACCOUNT_EVIDENCE, CRM_DEAL_EVIDENCE, CRM_DEAL_HISTORY_EVIDENCE } from './crm/common';
import { INVOICE_LINE_EVIDENCE_TYPE } from './stripe/invoice-line';

/** A forensic check over a verified pull (T-200): the buyer-side evidence its draft cites. */
export const FORENSIC_RESULT_EVIDENCE_TYPE = 'forensics.result';

/**
 * How a signal reaches valuation:
 * - PRICED_TERM: a drag priced as a price reduction, remediation cost,
 *   escrow or indemnity, which feeds the seller-facing negotiation position;
 * - ASSUMPTION: a drag that haircuts a scenario assumption (e.g. growth);
 * - CONFIRMATION: a cushion, recorded as value confirmed, never price paid;
 * - INFORMATIONAL: neutral by design, with a stated rationale.
 */
export type DirectionChannel = 'PRICED_TERM' | 'ASSUMPTION' | 'CONFIRMATION' | 'INFORMATIONAL';

export interface DirectionRule {
  readonly signal: string;
  readonly findingDomain: FindingDomain | 'FINANCIAL' | 'CONTRACT';
  readonly defaultDirection: ValuationDirection;
  readonly channel: DirectionChannel;
  /** Required for neutral (0) rules: neutral is a decision, never missing data. */
  readonly rationale?: string;
}

/** AI document findings (from the data room) — keyed by the clause kinds contract extraction emits. */
export const DOCUMENT_FINDING_EVIDENCE_TYPE = 'document.finding';
/** Reference figures and conversion inputs used by the metrics engine. */
export const MANAGEMENT_KPI_EVIDENCE_TYPE = 'management.kpi';
export const FX_RATE_EVIDENCE_TYPE = 'fx.rate';
/** Venture Raise (T-083): the founder's cap table and monthly cash, imported as pack extracts. */
export const VENTURE_CAP_TABLE_EVIDENCE_TYPE = 'venture.cap_table_row';
export const VENTURE_FINANCIALS_EVIDENCE_TYPE = 'venture.financials_month';
/** Fintech (T-058, T-159): the loan tape, AML alerts, processor exports and the licence register, imported as pack extracts. */
export const FINTECH_LOAN_EVIDENCE_TYPE = 'fintech.loan';
export const FINTECH_AML_ALERT_EVIDENCE_TYPE = 'fintech.aml_alert';
export const FINTECH_PROCESSOR_MONTH_EVIDENCE_TYPE = 'fintech.processor_month';
export const FINTECH_LICENCE_EVIDENCE_TYPE = 'fintech.licence';
/** The imported P&L (ADR 0038), read across years by the trend rules (Kumar, 2026-11-26 — every pack). */
export const PNL_LINE_EVIDENCE_TYPE = 'finance.pnl_line';
/** Healthcare services (T-160): remittances, collections by clinician and the credentialing and payer contract registers. */
export const HEALTHCARE_REMITTANCE_MONTH_EVIDENCE_TYPE = 'healthcare.remittance_month';
export const HEALTHCARE_CLINICIAN_MONTH_EVIDENCE_TYPE = 'healthcare.clinician_month';
export const HEALTHCARE_CREDENTIAL_EVIDENCE_TYPE = 'healthcare.credential';
export const HEALTHCARE_PAYER_CONTRACT_EVIDENCE_TYPE = 'healthcare.payer_contract';
/** Small clinics (T-161): collections and direct costs by service line and provider, and visits by referral source. */
export const CLINICS_SERVICE_LINE_MONTH_EVIDENCE_TYPE = 'clinics.service_line_month';
export const CLINICS_REFERRAL_MONTH_EVIDENCE_TYPE = 'clinics.referral_month';
/** The dental variant of small clinics (T-210): production, collections, the patient base, associates and compliance. */
export const DENTAL_PRODUCTION_MONTH_EVIDENCE_TYPE = 'dental.production_month';
export const DENTAL_COLLECTIONS_MONTH_EVIDENCE_TYPE = 'dental.collections_month';
export const DENTAL_PATIENT_MONTH_EVIDENCE_TYPE = 'dental.patient_month';
export const DENTAL_ASSOCIATE_EVIDENCE_TYPE = 'dental.associate';
export const DENTAL_COMPLIANCE_EVIDENCE_TYPE = 'dental.dentist_compliance';
/** Two-entity structure evidence (T-210, shared with T-209): the structure register and the ownership regime by state. */
export const STRUCTURE_ITEM_EVIDENCE_TYPE = 'structure.item';
export const STRUCTURE_REGIME_EVIDENCE_TYPE = 'structure.regime';
/** Hospitals (T-162): the filed cost reports, capital expenditure by year and the census by month. */
export const HOSPITALS_COST_REPORT_YEAR_EVIDENCE_TYPE = 'hospitals.cost_report_year';
export const HOSPITALS_CAPEX_YEAR_EVIDENCE_TYPE = 'hospitals.capex_year';
export const HOSPITALS_CENSUS_MONTH_EVIDENCE_TYPE = 'hospitals.census_month';
/** Commercial property (T-066, T-165): the rent roll by suite, the CAM reconciliation by year and the seller's capex schedule. */
export const CRE_LEASE_EVIDENCE_TYPE = 'cre.lease';
export const CRE_CAM_CATEGORY_EVIDENCE_TYPE = 'cre.cam_category';
export const CRE_CAPEX_ITEM_EVIDENCE_TYPE = 'cre.capex_item';
/** Commercial property's occupancy history by month (T-184c), read by year for the history. */
export const CRE_OCCUPANCY_MONTH_EVIDENCE_TYPE = 'cre.occupancy_month';
/** Hotels (T-067, T-166): the operating history and STR benchmark by month, the agreements register, the PIP and the capex budget. */
export const HOTELS_OPERATING_MONTH_EVIDENCE_TYPE = 'hotels.operating_month';
export const HOTELS_BENCHMARK_MONTH_EVIDENCE_TYPE = 'hotels.benchmark_month';
export const HOTELS_AGREEMENT_EVIDENCE_TYPE = 'hotels.agreement';
export const HOTELS_PIP_ITEM_EVIDENCE_TYPE = 'hotels.pip_item';
export const HOTELS_CAPEX_LINE_EVIDENCE_TYPE = 'hotels.capex_line';
/** Pharma and biotech (T-064, T-163): the pipeline schedule, trial-registry records, patent schedule, obligations model and R&D roster. */
export const PHARMA_PROGRAMME_EVIDENCE_TYPE = 'pharma.programme';
export const PHARMA_REGISTRY_TRIAL_EVIDENCE_TYPE = 'pharma.registry_trial';
export const PHARMA_PATENT_EVIDENCE_TYPE = 'pharma.patent';
export const PHARMA_OBLIGATION_EVIDENCE_TYPE = 'pharma.obligation';
export const PHARMA_SCIENTIST_EVIDENCE_TYPE = 'pharma.scientist';
/** The pharma pack's AI-platform module (T-199): the dataset and model registers, metadata only. */
export const PHARMA_DATASET_EVIDENCE_TYPE = 'pharma.dataset';
export const PHARMA_MODEL_EVIDENCE_TYPE = 'pharma.model';
/** E-commerce and DTC (T-065, T-164): cohorts, ad spend, orders by channel and platform account, and the stock report. */
export const ECOMMERCE_COHORT_MONTH_EVIDENCE_TYPE = 'ecommerce.cohort_month';
export const ECOMMERCE_AD_SPEND_MONTH_EVIDENCE_TYPE = 'ecommerce.ad_spend_month';
export const ECOMMERCE_CHANNEL_MONTH_EVIDENCE_TYPE = 'ecommerce.channel_month';
export const ECOMMERCE_STOCK_LOT_EVIDENCE_TYPE = 'ecommerce.stock_lot';
/** IT and professional services (T-063, T-167): timesheets, headcount movements, time and billing, and the WIP and debtor ageing reports. */
export const SERVICES_TIMESHEET_MONTH_EVIDENCE_TYPE = 'services.timesheet_month';
export const SERVICES_HEADCOUNT_MONTH_EVIDENCE_TYPE = 'services.headcount_month';
export const SERVICES_BILLING_MONTH_EVIDENCE_TYPE = 'services.billing_month';
export const SERVICES_AGEING_BAND_EVIDENCE_TYPE = 'services.ageing_band';
/** Law firm (T-209): offices, the two-entity map, fees by client and originator, ageing, panel rates, partners, conflicts and trust reconciliations. */
export const LAW_OFFICE_EVIDENCE_TYPE = 'law.office';
export const LAW_ENTITY_ITEM_EVIDENCE_TYPE = 'law.entity_item';
export const LAW_BILLING_MONTH_EVIDENCE_TYPE = 'law.billing_month';
export const LAW_AGEING_BAND_EVIDENCE_TYPE = 'law.ageing_band';
export const LAW_PANEL_RATE_EVIDENCE_TYPE = 'law.panel_rate';
export const LAW_PARTNER_EVIDENCE_TYPE = 'law.partner';
export const LAW_CONFLICT_HIT_EVIDENCE_TYPE = 'law.conflict_hit';
export const LAW_TRUST_RECONCILIATION_EVIDENCE_TYPE = 'law.trust_reconciliation';
/** Telecom and media (T-062, T-168): subscribers by month, subscriber movements, the rights register, counterparty revenue and capex by year. */
export const TELECOM_SUBSCRIBERS_MONTH_EVIDENCE_TYPE = 'telecom.subscribers_month';
export const TELECOM_SUBSCRIBER_MOVEMENT_EVIDENCE_TYPE = 'telecom.subscriber_movement';
export const TELECOM_AGREEMENT_EVIDENCE_TYPE = 'telecom.agreement';
export const TELECOM_REVENUE_MONTH_EVIDENCE_TYPE = 'telecom.revenue_month';
export const TELECOM_CAPEX_YEAR_EVIDENCE_TYPE = 'telecom.capex_year';
/** Music rights (T-140) and energy (T-142): statement lines and production, read by year for the history (T-184b). */
export const MUSIC_ROYALTY_LINE_EVIDENCE_TYPE = 'music.royalty_line';
export const ENERGY_PRODUCTION_EVIDENCE_TYPE = 'energy.production';
/** Energy securitization lens (T-217): the structure's stated terms and the hedge positions on the securitized volumes. */
export const ENERGY_ABS_STRUCTURE_EVIDENCE_TYPE = 'energy.abs_structure';
export const ENERGY_HEDGE_EVIDENCE_TYPE = 'energy.hedge';
/** Multifamily build-to-rent lens (T-241): the per-home register, per-home expense lines, the forward commitments and the pro forma by phase. */
export const MULTIFAMILY_BTR_HOME_EVIDENCE_TYPE = 'multifamily.btr_home';
export const MULTIFAMILY_BTR_EXPENSE_EVIDENCE_TYPE = 'multifamily.btr_expense';
export const MULTIFAMILY_FORWARD_COMMITMENT_EVIDENCE_TYPE = 'multifamily.forward_commitment';
export const MULTIFAMILY_BTR_PRO_FORMA_EVIDENCE_TYPE = 'multifamily.btr_proforma';

/**
 * Five years of history (T-184, T-184b, ADR 0057): an operating driver moving the adverse way every year (take
 * rate falling, churn rising, utilization falling) is a drag on the scenario's assumption, never a priced term:
 * a person decides how much of the trend to carry forward. One entry per evidence type a driver reads.
 */
export const DRIVER_TREND_SIGNAL = 'driver-trend';
/**
 * The evidence confirmation pass (T-197, ADR 0072): a material figure the valuation or bridge relies on.
 * An inconsistency across the documents that should agree, or an original that does not foot, is drafted
 * as a finding; no new direction rule is invented — both are assumption drags a person prices.
 */
export const CONFIRMATION_FIGURE_EVIDENCE_TYPE = 'confirmation.figure';
export const CONFIRMATION_INCONSISTENT_SIGNAL = 'inconsistent';
export const CONFIRMATION_FOOTING_SIGNAL = 'footing-failed';
/** Multifamily forensics over a property-management pull (T-201, ADR 0078 addendum). */
const PM_PROPERTY_ADDED_LATE: DirectionRule = { signal: 'property-added-late', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' };
const PM_LEASE_BACKDATING: DirectionRule = { signal: 'lease-backdating', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' };
const PM_OCCUPIED_NO_PAYMENTS: DirectionRule = { signal: 'occupied-no-payments', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' };
const PM_RENT_BUMP_CLUSTER: DirectionRule = { signal: 'rent-bump-cluster', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' };
const PM_CONCESSION_MISMATCH: DirectionRule = { signal: 'concession-mismatch', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' };
const PM_FORENSIC_RULES: readonly DirectionRule[] = [
  PM_PROPERTY_ADDED_LATE,
  PM_LEASE_BACKDATING,
  PM_OCCUPIED_NO_PAYMENTS,
  PM_RENT_BUMP_CLUSTER,
  PM_CONCESSION_MISMATCH,
  // The system's rent roll against the T-12 and its occupancy against the five-year history (cross-checks).
  { signal: 'rent-roll-vs-t12', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  { signal: 'occupancy-vs-history', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
];
const driverTrend = (findingDomain: DirectionRule['findingDomain']): DirectionRule => ({ signal: DRIVER_TREND_SIGNAL, findingDomain, defaultDirection: -1, channel: 'ASSUMPTION' });

/**
 * Every evidence type the adapters and engines emit, with the direction each
 * of its signals proposes. Proposals only: a person confirms or overrides the
 * direction when accepting a finding. There is no price-increase channel —
 * clean diligence confirms the thesis; it never raises the price.
 */
export const VALUATION_DIRECTION_MAP: Readonly<Record<string, readonly DirectionRule[]>> = {
  // Verified-source forensics (T-200, ADR 0078 §3): is the system itself genuine? Drafts a person decides.
  [LEDGER_COMPANY_EVIDENCE]: [
    // The company file is younger than the history it holds (or a migration nobody has evidenced).
    { signal: 'company-age', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    // The ledger's legal name or tax id is not the target's.
    { signal: 'identity', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  // The seller's bank feed (T-200d): its deposits are compared with the ledger and with Stripe, never priced by themselves.
  [BANK_ACCOUNT_EVIDENCE]: [
    {
      signal: 'account-on-file',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'An account is the place deposits are read from; its mask and owner names never move value by themselves.',
    },
  ],
  [BANK_TRANSACTION_EVIDENCE]: [
    { signal: 'triangulation-mismatch', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [LEDGER_TRANSACTION_EVIDENCE]: [
    { signal: 'posting-lag', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'round-amounts', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'smooth-series', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'duplicate-numbers', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'benford',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A first-digit screen is a question for the seller, never proof; pricing tiers and fixed fees can produce it honestly.',
    },
  ],
  // An invoice's edit trail (Xero `/History`, T-200e; NetSuite system notes, T-200f): read and kept, but no edit check is defined over it yet.
  [LEDGER_HISTORY_EVIDENCE]: [
    {
      signal: 'edit-activity',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'History entries are what changed and when; until a versioned edit check reads them they draft nothing.',
    },
  ],
  // CRM sources (T-200g): read to check closed-won against the ledger's first invoices; a draft comes only from that comparison.
  [CRM_ACCOUNT_EVIDENCE]: [
    {
      signal: 'crm-account',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'What the CRM account says about itself (its id, type and currency): context for the comparison, never a signal.',
    },
  ],
  [CRM_DEAL_EVIDENCE]: [
    // New customers' closed-won by quarter doesn't meet their first invoices: bookings the ledger never billed.
    { signal: 'triangulation-mismatch', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [CRM_DEAL_HISTORY_EVIDENCE]: [
    {
      signal: 'edit-activity',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A deal property\'s earlier values and when they were set (HubSpot history): the deal-edit check (T-200l) reads them, and drafts on its own result, never on an entry.',
    },
  ],
  [FORENSIC_RESULT_EVIDENCE_TYPE]: [
    { signal: 'company-age', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'identity', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'posting-lag', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'round-amounts', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'smooth-series', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'duplicate-numbers', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'benford',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A first-digit screen is a question for the seller, never proof; pricing tiers and fixed fees can produce it honestly.',
    },
    {
      signal: 'edit-activity',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A question for the seller, never proof: honest corrections and migrations look the same. Over a ledger it reads only a verified audit log (QuickBooks exposes none; Xero history and NetSuite system notes have no check yet). Over a CRM (deal-edits-1, T-200l) it drafts when won deals were backdated, raised after the win or entered in bulk late; whether bookings were inflated is the closed-won comparison\'s to price.',
    },
    // Two independent systems by period: a mismatch beyond tolerance is a drag; agreement raises the figure to level 5, never the price.
    { signal: 'triangulation-mismatch', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    // Multifamily forensics over a property-management pull (T-201): drafts a person decides, never a conclusion of fraud.
    ...PM_FORENSIC_RULES,
  ],
  [PM_PROPERTY_EVIDENCE]: [PM_PROPERTY_ADDED_LATE],
  [PM_LEASE_EVIDENCE]: [PM_LEASE_BACKDATING, PM_RENT_BUMP_CLUSTER, PM_CONCESSION_MISMATCH],
  [PM_LEDGER_ENTRY_EVIDENCE]: [PM_OCCUPIED_NO_PAYMENTS, { signal: 'triangulation-mismatch', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [PM_BANK_DEPOSIT_EVIDENCE]: [
    {
      signal: 'same-system-deposits',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Deposits as the property-management system records them are the same system as its ledger; only an independent bank or books source can confirm rent collected.',
    },
  ],
  [REPOSITORY_HEAD_EVIDENCE_TYPE]: [
    { signal: 'ghost-commit', findingDomain: 'CODE_PROVENANCE', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'key-person', findingDomain: 'KEY_PERSON', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'scan', findingDomain: 'SECURITY', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'healthy-ownership', findingDomain: 'KEY_PERSON', defaultDirection: 1, channel: 'CONFIRMATION' },
  ],
  [PULL_REQUEST_EVIDENCE_TYPE]: [
    { signal: 'unreviewed-merges', findingDomain: 'OPERATIONS', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'failing-checks', findingDomain: 'OPERATIONS', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'healthy-review', findingDomain: 'OPERATIONS', defaultDirection: 1, channel: 'CONFIRMATION' },
  ],
  [ISSUE_LINK_EVIDENCE_TYPE]: [
    {
      signal: 'traceability',
      findingDomain: 'OPERATIONS',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Links code to delivery work so other findings can cite both; a link moves no value by itself.',
    },
  ],
  // Read through an MCP server (T-084c). An open alert is remediation work the buyer prices;
  // a closed one is history.
  [DEPENDENCY_ALERT_EVIDENCE_TYPE]: [
    { signal: 'open-vulnerability', findingDomain: 'SECURITY', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'resolved-vulnerability',
      findingDomain: 'SECURITY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A fixed or dismissed alert is patching history; it moves no value by itself.',
    },
  ],
  [JIRA_ISSUE_EVIDENCE_TYPE]: [
    { signal: 'reopen-rate', findingDomain: 'OPERATIONS', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'strong-delivery', findingDomain: 'OPERATIONS', defaultDirection: 1, channel: 'CONFIRMATION' },
  ],
  [JIRA_SPRINT_EVIDENCE_TYPE]: [
    { signal: 'velocity-shortfall', findingDomain: 'OPERATIONS', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'strong-delivery', findingDomain: 'OPERATIONS', defaultDirection: 1, channel: 'CONFIRMATION' },
  ],
  [INVOICE_LINE_EVIDENCE_TYPE]: [
    { signal: 'arr-below-reported', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'arr-above-reported', findingDomain: 'FINANCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    { signal: 'customer-concentration', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    driverTrend('COMMERCIAL'),
    // T-199: one partner holding most of a pharma platform's collaboration revenue.
    {
      signal: 'platform-partner-concentration',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A partner-renewal sensitivity on the platform line in the scenarios, not a price term.',
    },
  ],
  [CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE]: [
    {
      signal: 'contributor-profile',
      findingDomain: 'KEY_PERSON',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Profiles inform retention planning; key-person drags come from findings.',
    },
    // T-199: a pharma AI platform's code in one or two engineers' hands, from the same pseudonymous aggregates.
    { signal: 'platform-code-concentration', findingDomain: 'KEY_PERSON', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  [DELIVERY_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE]: [
    {
      signal: 'contributor-profile',
      findingDomain: 'KEY_PERSON',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Profiles inform retention planning; key-person drags come from findings.',
    },
  ],
  [MANAGEMENT_KPI_EVIDENCE_TYPE]: [
    {
      signal: 'reported-figure',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A reference figure for reconciliation; the reconciled difference carries the direction.',
    },
  ],
  [FX_RATE_EVIDENCE_TYPE]: [
    {
      signal: 'conversion-rate',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A conversion input; it moves no value by itself.',
    },
  ],
  // Founder-side: −1 is what an investor will find and price; +1 is confirmed value the founder keeps confidential.
  [VENTURE_CAP_TABLE_EVIDENCE_TYPE]: [
    { signal: 'cap-table-mismatch', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'safe-stack', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'missing-83b', findingDomain: 'CONTRACT', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'cap-table-reconciles', findingDomain: 'FINANCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
  ],
  [VENTURE_FINANCIALS_EVIDENCE_TYPE]: [
    { signal: 'runway-short', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'cash-position',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Cash and burn inform the raise’s timing; only a contradicted runway claim moves the round.',
    },
  ],
  // Fintech (T-159, ADR 0050). Claims and loss rates are recomputed from the processor exports; licences are read at the analysis date.
  [FINTECH_PROCESSOR_MONTH_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'FINANCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A claim nothing in the evidence checks is a gap to close, neither priced nor relied on.',
    },
    { signal: 'revenue-unreconciled', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'loss-threshold-breach', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'loss-rate-rising',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Within the stated threshold: a watch item and a covenant to keep, not a price adjustment.',
    },
    {
      signal: 'compliance-gap',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Absent or stale compliance evidence, or a consent order for counsel to read: requested and reviewed, never priced as if known.',
    },
    driverTrend('FINANCIAL'),
  ],
  [FINTECH_LICENCE_EVIDENCE_TYPE]: [
    { signal: 'licence-lapsed', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'licence-near-expiry',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A closing condition (renewal before close), not a price adjustment.',
    },
  ],
  [FINTECH_LOAN_EVIDENCE_TYPE]: [{ signal: 'allowance-shortfall', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'PRICED_TERM' }],
  [FINTECH_AML_ALERT_EVIDENCE_TYPE]: [{ signal: 'unreviewed-alerts', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' }],
  // An independent confirmation's answer (T-200h, T-200m): the counterparty answered the buyer directly.
  [THIRD_PARTY_CONFIRMATION_EVIDENCE]: [
    // Its own figure differs from the one the seller's records state, beyond the stated tolerance.
    { signal: CONFIRMATION_DISAGREED_SIGNAL, findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: CONFIRMATION_DECLINED_SIGNAL,
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A decline says nothing about the figure; it leaves it unconfirmed, for a person to follow up another way.',
    },
    // An agreement confirms the figure in the buyer's confirmation pass; it never raises the price.
    { signal: CONFIRMATION_AGREED_SIGNAL, findingDomain: 'FINANCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
  ],
  [CONFIRMATION_FIGURE_EVIDENCE_TYPE]: [
    { signal: CONFIRMATION_INCONSISTENT_SIGNAL, findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: CONFIRMATION_FOOTING_SIGNAL, findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [PNL_LINE_EVIDENCE_TYPE]: [
    {
      signal: 'trend',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A record of the multi-year trend for review; drifts and expenses outpacing revenue carry their own direction.',
    },
    { signal: 'margin-drift', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    // The last five years well above the full history's average (T-185): ask whether the price assumes the peak lasts.
    { signal: 'recent-run', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'expense-outpacing', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    // R&D flat across the imported years while a document says the timeline was brought forward (T-163).
    { signal: 'rd-flat-timeline-accelerated', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  // Healthcare services (T-160, ADR 0051). Payer mix, denials and days in AR are recomputed from the remittances;
  // credentials and payer contracts are read at the analysis date. Dates and arithmetic only, never a clinical or legal judgment.
  [HEALTHCARE_REMITTANCE_MONTH_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'FINANCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A claim nothing in the evidence checks is a gap to close, neither priced nor relied on.',
    },
    { signal: 'collections-unreconciled', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'denial-rate-rising', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'days-in-ar-rising', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'payer-mix-shift', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'compliance-gap',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Stale or absent compliance evidence is requested and reviewed before close, never priced as if its contents were known.',
    },
  ],
  [HEALTHCARE_CREDENTIAL_EVIDENCE_TYPE]: [
    { signal: 'practising-expired', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'credential-lapsed',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'An expired credential with no collections after its expiry: renewal or removal from the roster as a closing condition, not a price adjustment.',
    },
    {
      signal: 'credential-near-expiry',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A closing condition (renewal before close), not a price adjustment.',
    },
    {
      signal: 'credential-missing',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'No licence on file for a rostered clinician: evidence to request, not a defect to price.',
    },
    // A hospital department whose physicians' privileges lapse on one date (T-162): the service line cannot be staffed until re-credentialed.
    { signal: 'privileges-lapse-together', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  [HEALTHCARE_CLINICIAN_MONTH_EVIDENCE_TYPE]: [{ signal: 'clinician-concentration', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' }, driverTrend('COMMERCIAL')],
  [HEALTHCARE_PAYER_CONTRACT_EVIDENCE_TYPE]: [
    { signal: 'contract-expired', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'contract-expiring',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A renegotiation inside the hold: a scenario sensitivity and a closing deliverable, not a price adjustment.',
    },
    {
      signal: 'contract-missing',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A payer remitting with no contract on the register: evidence to request, not a defect to price.',
    },
    // A material hospital payer's agreement ending before or within 12 months of the expected closing (T-162).
    { signal: 'contract-ends-near-closing', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  // Hospitals (T-162, ADR 0067): the filed cost reports against the deck and the P&L, the plant's capex trend and the
  // census history. Documents, dates and arithmetic only: never a survey prediction or a view on the quality of care.
  [HOSPITALS_COST_REPORT_YEAR_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'FINANCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'An occupancy or payer-mix claim no filed cost report checks is a gap to close, neither priced nor relied on.',
    },
    { signal: 'cost-report-unreconciled', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [HOSPITALS_CAPEX_YEAR_EVIDENCE_TYPE]: [
    { signal: 'capex-falling-modern-claim', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'capex-falling',
      findingDomain: 'PROPERTY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Falling capex with no claim to the contrary may be a completed programme: a watch item until the plant’s condition is confirmed.',
    },
  ],
  [HOSPITALS_CENSUS_MONTH_EVIDENCE_TYPE]: [driverTrend('COMMERCIAL')],
  // Commercial property (T-165, ADR 0068): the rent roll read against the leases, recoveries against the leases'
  // shares, the landlord's obligations, the expiry cliff over the hold and the condition reports against the
  // seller's capex schedule. Documents and arithmetic only: never an appraisal of the property.
  [CRE_LEASE_EVIDENCE_TYPE]: [
    { signal: 'rent-overstated', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'statement-rent-exceeds-leases', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'lease-missing',
      findingDomain: 'PROPERTY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A rent-roll tenant with no lease that states the rent: evidence to request, not a defect to price.',
    },
    {
      signal: 'expiry-differs',
      findingDomain: 'PROPERTY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A rent-roll expiry the lease does not give is a correction to the roll; the expiry checks read the lease.',
    },
    { signal: 'rent-cliff', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'landlord-obligations', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  [CRE_CAM_CATEGORY_EVIDENCE_TYPE]: [{ signal: 'recovery-shortfall-persistent', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [CRE_OCCUPANCY_MONTH_EVIDENCE_TYPE]: [driverTrend('PROPERTY')],
  [CRE_CAPEX_ITEM_EVIDENCE_TYPE]: [
    { signal: 'condition-item-omitted', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'condition-item-under-budgeted', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  // Hotels (T-166, ADR 0069): the deck's performance claims against the STR report and the operating history, the
  // franchise term against the closing, the PIP against the owner's capex budget and management-agreement terms that
  // survive a sale. Documents, dates and arithmetic only: never a view on the flag's worth.
  [HOTELS_BENCHMARK_MONTH_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'COMMERCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A comp-set index claim no STR report checks is a gap to close, neither priced nor relied on.',
    },
  ],
  [HOTELS_OPERATING_MONTH_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'COMMERCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'An occupancy, ADR or RevPAR claim the operating history does not cover is a gap to close, neither priced nor relied on.',
    },
    driverTrend('COMMERCIAL'),
  ],
  [HOTELS_AGREEMENT_EVIDENCE_TYPE]: [
    { signal: 'franchise-term-short', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'management-survives-sale', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [HOTELS_PIP_ITEM_EVIDENCE_TYPE]: [
    { signal: 'pip-unbudgeted', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'pip-under-budgeted', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  [HOTELS_CAPEX_LINE_EVIDENCE_TYPE]: [
    {
      signal: 'budget-line',
      findingDomain: 'PROPERTY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The owner’s budget is read only against the PIP: a line funds an item, it is never a finding on its own.',
    },
  ],
  // Small clinics (T-161, ADR 0052): the owner-operator's share and each service line's providers recomputed from the
  // schedule and billing exports; visits by referral source. Retention and volume risks, never a ranking or a legal view.
  [CLINICS_SERVICE_LINE_MONTH_EVIDENCE_TYPE]: [
    { signal: 'owner-sole-provider', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'owner-no-succession', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  [CLINICS_REFERRAL_MONTH_EVIDENCE_TYPE]: [{ signal: 'referral-concentration', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  // The dental variant (T-210): PPO economics and the patient base read across years (assumption drags a person
  // carries forward or not), an associate carrying the practice with nothing retaining them, fee-schedule dependence,
  // and each dentist's cover and board standing. Arithmetic and registers only, never a clinical or legal view.
  [DENTAL_PRODUCTION_MONTH_EVIDENCE_TYPE]: [{ signal: 'associate-concentration', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' }, driverTrend('PEOPLE')],
  [DENTAL_COLLECTIONS_MONTH_EVIDENCE_TYPE]: [{ signal: 'fee-schedule-concentration', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }, driverTrend('FINANCIAL')],
  [DENTAL_PATIENT_MONTH_EVIDENCE_TYPE]: [driverTrend('COMMERCIAL')],
  [DENTAL_ASSOCIATE_EVIDENCE_TYPE]: [{ signal: 'associate-concentration', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' }],
  [DENTAL_COMPLIANCE_EVIDENCE_TYPE]: [
    { signal: 'no-malpractice-cover', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'board-action', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'compliance-record-missing',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A dentist with no certificate or board lookup on file is a gap to close, neither priced nor relied on.',
    },
  ],
  // Two-entity structure (T-210): items and fees on the wrong side of the line the structure depends on, as counsel's
  // regime register states it; a state with no regime, or no services agreement, is a gap. Never a legal conclusion.
  [STRUCTURE_ITEM_EVIDENCE_TYPE]: [
    { signal: 'across-the-line', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'fee-basis', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'structure-gap',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A state with no regime on file, or no services agreement, is a gap to close with counsel, neither priced nor relied on.',
    },
    // The law firm pack on the shared register (T-210c): its record of both sides, and the MSA's term.
    {
      signal: 'structure-record',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Which side of the MSO line each item sits on, and each state\'s regime as counsel states it, is a record for counsel and the reviewer, not a defect.',
    },
    { signal: 'msa-terminable', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [STRUCTURE_REGIME_EVIDENCE_TYPE]: [
    {
      signal: 'regime-read',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Counsel’s regime is the yardstick the structure is read against; it is cited by the structure findings, never a finding on its own.',
    },
  ],
  // Pharma and biotech (T-163, ADR 0053): consistency between the pipeline's claims and the filings, patent dates
  // against the hold, the agreements' payments against the seller's model. Never a view on efficacy or approvability.
  [PHARMA_PROGRAMME_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'REGULATORY', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A phase or timeline claim no registry record or correspondence bears on is a gap to close, neither priced nor relied on.',
    },
  ],
  [PHARMA_REGISTRY_TRIAL_EVIDENCE_TYPE]: [{ signal: 'trials-halted', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [PHARMA_PATENT_EVIDENCE_TYPE]: [{ signal: 'patent-cliff-in-hold', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' }],
  [PHARMA_OBLIGATION_EVIDENCE_TYPE]: [
    { signal: 'obligation-omitted', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'obligation-understated', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'royalty-rate-understated', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [PHARMA_SCIENTIST_EVIDENCE_TYPE]: [{ signal: 'key-scientist-concentration', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' }],
  // The AI-platform module (T-199, ADR 0078): data rights, provenance, lab validation, third-party model licences and
  // the people the platform depends on, from the registers, the code activity and the documents. Valued beside the
  // pipeline DCF, never blended into it.
  [PHARMA_DATASET_EVIDENCE_TYPE]: [
    { signal: 'dataset-non-commercial', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'dataset-rights-unclear',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Unclear rights are a gap to close with the licence itself, neither priced nor relied on.',
    },
    { signal: 'partner-agreement-restricts', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'human-data-no-consent',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A consent gap is closed by evidence or remediation before closing, not priced.',
    },
    {
      signal: 'dataset-no-provenance',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A provenance gap to close with the seller, neither priced nor relied on.',
    },
  ],
  [PHARMA_MODEL_EVIDENCE_TYPE]: [
    {
      signal: 'model-no-provenance',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A provenance gap to close with the seller, neither priced nor relied on.',
    },
    {
      signal: 'ai-claim-unverified',
      findingDomain: 'OPERATIONAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'An AI claim with no lab evidence is a gap, neither priced nor relied on.',
    },
    { signal: 'ai-claim-short', findingDomain: 'OPERATIONAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'model-licence-non-commercial', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'model-licence-share-alike', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'model-licence-attribution',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Attribution is a compliance step for the integration plan, not a price term.',
    },
    {
      signal: 'model-licence-unrecorded',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A licence to read at its official source and record, neither priced nor relied on.',
    },
    {
      signal: 'model-licence-unsourced',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A licence source to record before the licence is relied on, not a price term.',
    },
    { signal: 'model-lead-concentration', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  // E-commerce and DTC (T-065, T-164, ADR 0054): unit economics recomputed from the exports on a contribution basis,
  // platform accounts read against who the documents say holds them, stock aged from the stock report. Exports and documents only.
  [ECOMMERCE_COHORT_MONTH_EVIDENCE_TYPE]: [{ signal: 'repeat-decline', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [ECOMMERCE_AD_SPEND_MONTH_EVIDENCE_TYPE]: [{ signal: 'channel-cac-rising', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [ECOMMERCE_CHANNEL_MONTH_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'COMMERCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A unit-economics claim the exports cannot check is a gap to close, neither priced nor relied on.',
    },
    { signal: 'revenue-unreconciled', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'account-held-personally', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'account-held-personally-minor',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A small or non-selling account registered to an individual: a closing deliverable (moved to the company), not a price adjustment.',
    },
    { signal: 'return-rate-rising', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'cac-rising-by-year', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'contribution-compressing', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    driverTrend('COMMERCIAL'),
  ],
  [ECOMMERCE_STOCK_LOT_EVIDENCE_TYPE]: [{ signal: 'aged-inventory', findingDomain: 'OPERATIONAL', defaultDirection: -1, channel: 'PRICED_TERM' }],
  // IT and professional services (T-063, T-167, ADR 0055): utilization, realization and fees by client and by partner
  // recomputed from the exports, ageing drift from the reports, covenant cover read from the documents. Arithmetic and
  // documents only; people appear only by pseudonymous reference and are never assessed.
  [SERVICES_TIMESHEET_MONTH_EVIDENCE_TYPE]: [{ signal: 'utilization-gap', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }, driverTrend('FINANCIAL')],
  [SERVICES_HEADCOUNT_MONTH_EVIDENCE_TYPE]: [{ signal: 'delivery-attrition', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [SERVICES_BILLING_MONTH_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'COMMERCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A concentration ceiling the export cannot check is a gap to close, neither priced nor relied on.',
    },
    { signal: 'realization-falling', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'fees-unreconciled', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'rainmaker-uncovered', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'revenue-quality',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The recurring and project split of fees is a record for the scenarios, not a defect.',
    },
  ],
  [SERVICES_AGEING_BAND_EVIDENCE_TYPE]: [{ signal: 'ageing-drift', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'PRICED_TERM' }],
  // Law firm (T-209, ADR 0081): the two-entity structure, revenue quality, origination and retention, conflicts and
  // compliance. Documents, rows and arithmetic only; never a legal conclusion on the structure or a covenant. The
  // entity map is legacy (T-210c): pacts that imported it keep these signals until the structure register is imported.
  [LAW_ENTITY_ITEM_EVIDENCE_TYPE]: [
    {
      signal: 'structure-record',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Which side of the MSO line each item sits on, and each office\'s regime, is a record for counsel and the reviewer, not a defect.',
    },
    { signal: 'practice-on-mso-side', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'msa-fee-on-legal-fees', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'msa-terminable', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [LAW_OFFICE_EVIDENCE_TYPE]: [
    {
      signal: 'structure-record',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The ownership regime each office\'s state sets is a record for counsel; leaks across the line are drafted on their own.',
    },
  ],
  [LAW_BILLING_MONTH_EVIDENCE_TYPE]: [
    { signal: 'realization-falling', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    driverTrend('FINANCIAL'),
    {
      signal: 'fee-mix',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The hourly, contingency, flat and subscription split is a record for the scenarios; its risk read is stated, not priced.',
    },
    { signal: 'panel-concentration', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'origination-concentration', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'retention-rests-on-covenant', findingDomain: 'PEOPLE', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  [LAW_AGEING_BAND_EVIDENCE_TYPE]: [{ signal: 'ageing-drift', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'PRICED_TERM' }],
  [LAW_PANEL_RATE_EVIDENCE_TYPE]: [
    { signal: 'panel-rate-cut', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'panel-rate-flat',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A carrier rate held flat is a watch item for the growth assumption; the reviewer decides whether to haircut it.',
    },
  ],
  [LAW_PARTNER_EVIDENCE_TYPE]: [
    {
      signal: 'bar-record',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Public discipline or an inactive status is put to the seller and counsel; it moves value only when they say it does.',
    },
    { signal: 'bar-suspended', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'PRICED_TERM' },
  ],
  [LAW_CONFLICT_HIT_EVIDENCE_TYPE]: [{ signal: 'unresolved-adverse-matter', findingDomain: 'LEGAL', defaultDirection: -1, channel: 'PRICED_TERM' }],
  [LAW_TRUST_RECONCILIATION_EVIDENCE_TYPE]: [
    {
      signal: 'reconciliation-gap',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A trust reconciliation gap is a noted gap the seller closes before signing, not a clean pass and not a price; a shortfall it uncovers is priced on its own.',
    },
  ],
  // Telecom and media (T-062, T-168, ADR 0056): subscribers, churn and ARPU recomputed from the billing exports, agreement
  // end dates read against the expected closing, revenue by counterparty, content cost and capex against ARPU by year.
  // Documents, dates and arithmetic only; never a content or market judgment.
  [TELECOM_SUBSCRIBERS_MONTH_EVIDENCE_TYPE]: [
    { signal: 'reported-above-billed', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'churn-turning', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [TELECOM_SUBSCRIBER_MOVEMENT_EVIDENCE_TYPE]: [
    { signal: 'claim-contradicted', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'claim-verified', findingDomain: 'COMMERCIAL', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'claim-unverified',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A subscriber claim the exports cannot check is a gap to close, neither priced nor relied on.',
    },
    { signal: 'content-squeeze', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    driverTrend('COMMERCIAL'),
  ],
  [TELECOM_AGREEMENT_EVIDENCE_TYPE]: [{ signal: 'agreement-ends-near-closing', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'PRICED_TERM' }],
  [TELECOM_REVENUE_MONTH_EVIDENCE_TYPE]: [{ signal: 'counterparty-concentration', findingDomain: 'COMMERCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [TELECOM_CAPEX_YEAR_EVIDENCE_TYPE]: [{ signal: 'capex-squeeze', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [MUSIC_ROYALTY_LINE_EVIDENCE_TYPE]: [driverTrend('FINANCIAL')],
  [ENERGY_PRODUCTION_EVIDENCE_TYPE]: [driverTrend('OPERATIONAL')],
  // The securitization lens (T-217): the structure's own stated terms tested against the evidence. Drags land on the
  // securitization leg's assumptions (a smaller note, a reserve, a cure), never as a price term on the assets; gaps
  // are missing evidence to close. The exit comparison is two stated structures side by side, never an opinion.
  [ENERGY_ABS_STRUCTURE_EVIDENCE_TYPE]: [
    { signal: 'ineligible-collateral', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'advance-rate-above', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'advance-rate-within',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The stated leverage sits within what the proved producing value supports: recorded with its rate, never a cushion on price.',
    },
    { signal: 'coverage-below', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'concentration-breach', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'structure-gap',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A term the sheet is silent on, or evidence not in the room (no PDP value, no debt service, no field or basin), is a gap to close before relying on the structure, not a price term.',
    },
    {
      signal: 'exit-comparison',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The securitization’s proceeds beside the outright-sale scenario: two stated structures compared, not a valuation opinion; the buyer-confidential cushion asymmetry is untouched.',
    },
  ],
  [ENERGY_HEDGE_EVIDENCE_TYPE]: [
    { signal: 'hedge-cover-short', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'hedge-evidence-missing',
      findingDomain: 'FINANCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'No hedge confirmation in the room is named missing evidence, never an assumed hedge and never a price term until the confirmations say what is hedged.',
    },
  ],
  // The build-to-rent lens (T-241): value and costs the pro forma assumes, tested home by home against the register,
  // the expense history and the forward commitments. Drags land on the valuation's assumptions (stabilised value on
  // unbuilt or unleased phases, absorption, per-home costs, a conditional takeout priced as certain); builder
  // concentration and a conditional takeout the value does not rest on are surfaced; unstated conditions are a gap.
  [MULTIFAMILY_BTR_PRO_FORMA_EVIDENCE_TYPE]: [
    { signal: 'stabilised-value-unbuilt', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    { signal: 'expense-understated', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
  ],
  [MULTIFAMILY_BTR_HOME_EVIDENCE_TYPE]: [{ signal: 'absorption-trailing', findingDomain: 'OPERATIONAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [MULTIFAMILY_BTR_EXPENSE_EVIDENCE_TYPE]: [{ signal: 'expense-understated', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' }],
  [MULTIFAMILY_FORWARD_COMMITMENT_EVIDENCE_TYPE]: [
    { signal: 'conditional-takeout-as-certain', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'conditional-takeout',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A takeout conditional on milestones not yet met, where the value does not rest on it: a timing and certainty point, not a price term.',
    },
    {
      signal: 'single-builder',
      findingDomain: 'COMMERCIAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'One builder across every phase is surfaced against the completion guarantees as written; the pack never values the builder’s credit beyond what the documents state.',
    },
    {
      signal: 'conditions-unevidenced',
      findingDomain: 'LEGAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The conditions to the takeout are named missing evidence, never assumed satisfied and never a price term until the agreement states them.',
    },
  ],
  [DOCUMENT_FINDING_EVIDENCE_TYPE]: [
    // A law firm's claims-made malpractice policy with no tail on file, or ending near the closing (T-209).
    {
      signal: 'malpractice-tail-missing',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'Tail coverage is bought or confirmed as a closing condition; its premium is a cost the reviewer adds if the seller will not.',
    },
    // Compute credits or a committed rate ending inside the hold (T-199): a cost step-up the reviewer prices in the scenarios.
    { signal: 'compute-ending-in-hold', findingDomain: 'FINANCIAL', defaultDirection: -1, channel: 'ASSUMPTION' },
    // A product one manufacturer makes, with no second source described (T-163).
    {
      signal: 'single-source-manufacturing',
      findingDomain: 'OPERATIONAL',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A supply-continuity covenant or second-source qualification as a closing or post-close deliverable, not a price adjustment.',
    },
    // The clinic lease as read sentence by sentence (T-161): a short term with no renewal is relocation or
    // renegotiation risk the reviewer prices; consent to assign is a closing condition.
    { signal: 'lease-short-term', findingDomain: 'PROPERTY', defaultDirection: -1, channel: 'PRICED_TERM' },
    {
      signal: 'lease-assignment-consent',
      findingDomain: 'PROPERTY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'The landlord’s consent to assign (or a new lease) is a closing condition, not a price adjustment.',
    },
    // Published quality ratings the deck claims, against the reporting documents supplied (T-162). Never a view on care.
    { signal: 'quality-claim-verified', findingDomain: 'REGULATORY', defaultDirection: 1, channel: 'CONFIRMATION' },
    { signal: 'quality-claim-contradicted', findingDomain: 'REGULATORY', defaultDirection: -1, channel: 'ASSUMPTION' },
    {
      signal: 'quality-claim-unverified',
      findingDomain: 'REGULATORY',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A rating no reporting document supplied states is a gap to close, neither priced nor relied on.',
    },
    { signal: 'CHANGE_OF_CONTROL', findingDomain: 'CONTRACT', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'ASSIGNMENT', findingDomain: 'CONTRACT', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'EXCLUSIVITY', findingDomain: 'CONTRACT', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'INDEMNITY', findingDomain: 'CONTRACT', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'TERMINATION_FOR_CONVENIENCE', findingDomain: 'CONTRACT', defaultDirection: -1, channel: 'PRICED_TERM' },
    { signal: 'AUTO_RENEWAL', findingDomain: 'CONTRACT', defaultDirection: 1, channel: 'CONFIRMATION' },
    {
      signal: 'LIMITATION_OF_LIABILITY',
      findingDomain: 'CONTRACT',
      defaultDirection: 0,
      channel: 'INFORMATIONAL',
      rationale: 'A standard cap; it moves value only when unusual, which a reviewer records as a drag.',
    },
  ],
};

/** Evidence types the connector adapters emit (the contract test checks each is mapped). */
export const ADAPTER_EVIDENCE_TYPES = [
  LEDGER_COMPANY_EVIDENCE,
  LEDGER_TRANSACTION_EVIDENCE,
  PM_PROPERTY_EVIDENCE,
  PM_LEASE_EVIDENCE,
  PM_LEDGER_ENTRY_EVIDENCE,
  PM_BANK_DEPOSIT_EVIDENCE,
  LEDGER_HISTORY_EVIDENCE,
  CRM_ACCOUNT_EVIDENCE,
  CRM_DEAL_EVIDENCE,
  CRM_DEAL_HISTORY_EVIDENCE,
  BANK_ACCOUNT_EVIDENCE,
  BANK_TRANSACTION_EVIDENCE,
  FORENSIC_RESULT_EVIDENCE_TYPE,
  THIRD_PARTY_CONFIRMATION_EVIDENCE,
  REPOSITORY_HEAD_EVIDENCE_TYPE,
  CODE_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE,
  PULL_REQUEST_EVIDENCE_TYPE,
  ISSUE_LINK_EVIDENCE_TYPE,
  DEPENDENCY_ALERT_EVIDENCE_TYPE,
  JIRA_ISSUE_EVIDENCE_TYPE,
  JIRA_SPRINT_EVIDENCE_TYPE,
  DELIVERY_CONTRIBUTOR_ACTIVITY_EVIDENCE_TYPE,
  INVOICE_LINE_EVIDENCE_TYPE,
  VENTURE_CAP_TABLE_EVIDENCE_TYPE,
  VENTURE_FINANCIALS_EVIDENCE_TYPE,
  FINTECH_LOAN_EVIDENCE_TYPE,
  FINTECH_AML_ALERT_EVIDENCE_TYPE,
  FINTECH_PROCESSOR_MONTH_EVIDENCE_TYPE,
  FINTECH_LICENCE_EVIDENCE_TYPE,
  PNL_LINE_EVIDENCE_TYPE,
  HEALTHCARE_REMITTANCE_MONTH_EVIDENCE_TYPE,
  HEALTHCARE_CLINICIAN_MONTH_EVIDENCE_TYPE,
  HEALTHCARE_CREDENTIAL_EVIDENCE_TYPE,
  HEALTHCARE_PAYER_CONTRACT_EVIDENCE_TYPE,
  CLINICS_SERVICE_LINE_MONTH_EVIDENCE_TYPE,
  CLINICS_REFERRAL_MONTH_EVIDENCE_TYPE,
  HOSPITALS_COST_REPORT_YEAR_EVIDENCE_TYPE,
  HOSPITALS_CAPEX_YEAR_EVIDENCE_TYPE,
  HOSPITALS_CENSUS_MONTH_EVIDENCE_TYPE,
  CRE_LEASE_EVIDENCE_TYPE,
  CRE_CAM_CATEGORY_EVIDENCE_TYPE,
  CRE_CAPEX_ITEM_EVIDENCE_TYPE,
  HOTELS_OPERATING_MONTH_EVIDENCE_TYPE,
  HOTELS_BENCHMARK_MONTH_EVIDENCE_TYPE,
  HOTELS_AGREEMENT_EVIDENCE_TYPE,
  HOTELS_PIP_ITEM_EVIDENCE_TYPE,
  HOTELS_CAPEX_LINE_EVIDENCE_TYPE,
  PHARMA_PROGRAMME_EVIDENCE_TYPE,
  PHARMA_REGISTRY_TRIAL_EVIDENCE_TYPE,
  PHARMA_PATENT_EVIDENCE_TYPE,
  PHARMA_OBLIGATION_EVIDENCE_TYPE,
  PHARMA_SCIENTIST_EVIDENCE_TYPE,
  PHARMA_DATASET_EVIDENCE_TYPE,
  PHARMA_MODEL_EVIDENCE_TYPE,
  ECOMMERCE_COHORT_MONTH_EVIDENCE_TYPE,
  ECOMMERCE_AD_SPEND_MONTH_EVIDENCE_TYPE,
  ECOMMERCE_CHANNEL_MONTH_EVIDENCE_TYPE,
  ECOMMERCE_STOCK_LOT_EVIDENCE_TYPE,
  SERVICES_TIMESHEET_MONTH_EVIDENCE_TYPE,
  SERVICES_HEADCOUNT_MONTH_EVIDENCE_TYPE,
  SERVICES_BILLING_MONTH_EVIDENCE_TYPE,
  SERVICES_AGEING_BAND_EVIDENCE_TYPE,
  TELECOM_SUBSCRIBERS_MONTH_EVIDENCE_TYPE,
  TELECOM_SUBSCRIBER_MOVEMENT_EVIDENCE_TYPE,
  TELECOM_AGREEMENT_EVIDENCE_TYPE,
  TELECOM_REVENUE_MONTH_EVIDENCE_TYPE,
  TELECOM_CAPEX_YEAR_EVIDENCE_TYPE,
  LAW_OFFICE_EVIDENCE_TYPE,
  LAW_ENTITY_ITEM_EVIDENCE_TYPE,
  LAW_BILLING_MONTH_EVIDENCE_TYPE,
  LAW_AGEING_BAND_EVIDENCE_TYPE,
  LAW_PANEL_RATE_EVIDENCE_TYPE,
  LAW_PARTNER_EVIDENCE_TYPE,
  LAW_CONFLICT_HIT_EVIDENCE_TYPE,
  LAW_TRUST_RECONCILIATION_EVIDENCE_TYPE,
] as const;

/** The default direction for one signal, or null when the map does not know it. */
export function defaultDirectionFor(evidenceType: string, signal: string): ValuationDirection | null {
  return VALUATION_DIRECTION_MAP[evidenceType]?.find((rule) => rule.signal === signal)?.defaultDirection ?? null;
}
