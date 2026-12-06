/**
 * What an uploaded export is imported as: billing (ADR 0004) and, per pack,
 * industry extracts (ADR 0010). Each pack adds its targets here with an
 * `import_target` enum value in its migration.
 */
export const IMPORT_TARGETS = [
  'BILLING_INVOICE_LINE',
  'FINTECH_LOAN_TAPE',
  'FINTECH_AML_ALERT',
  'FINTECH_PROCESSOR_VOLUME',
  'FINTECH_LICENCES',
  'MULTIFAMILY_RENT_ROLL',
  'MULTIFAMILY_T12',
  'MULTIFAMILY_DELINQUENCY',
  'MULTIFAMILY_INSPECTION',
  'MULTIFAMILY_OCCUPANCY',
  'MULTIFAMILY_RENT_ROLL_HISTORY',
  'MULTIFAMILY_BTR_HOMES',
  'MULTIFAMILY_BTR_EXPENSES',
  'MULTIFAMILY_FORWARD_COMMITMENTS',
  'MULTIFAMILY_BTR_PRO_FORMA',
  'HEALTHCARE_CLAIMS_SUMMARY',
  'HEALTHCARE_PROVIDER_ROSTER',
  'HEALTHCARE_REMITTANCES',
  'HEALTHCARE_CLINICIAN_COLLECTIONS',
  'HEALTHCARE_CREDENTIALS',
  'HEALTHCARE_PAYER_CONTRACTS',
  'TELECOM_SUBSCRIBERS',
  'TELECOM_SUBSCRIBER_MOVEMENTS',
  'TELECOM_AGREEMENTS',
  'TELECOM_REVENUE_STREAMS',
  'TELECOM_CAPEX',
  'SERVICES_TIMESHEETS',
  'SERVICES_HEADCOUNT',
  'SERVICES_TIME_BILLING',
  'SERVICES_AGEING',
  'PHARMA_PATENTS',
  'PHARMA_PIPELINE',
  'PHARMA_TRIAL_REGISTRY',
  'PHARMA_OBLIGATIONS',
  'PHARMA_RD_ROSTER',
  'PHARMA_DATASET_REGISTER',
  'PHARMA_MODEL_REGISTER',
  'ECOMMERCE_COHORTS',
  'ECOMMERCE_AD_SPEND',
  'ECOMMERCE_CHANNEL_ORDERS',
  'ECOMMERCE_INVENTORY',
  'CRE_RENT_ROLL',
  'CRE_CAM_RECONCILIATION',
  'CRE_CAPEX_SCHEDULE',
  'CRE_OCCUPANCY_HISTORY',
  'HOTELS_OPERATING_HISTORY',
  'HOTELS_STR_BENCHMARK',
  'HOTELS_AGREEMENTS',
  'HOTELS_PIP_SCHEDULE',
  'HOTELS_CAPEX_BUDGET',
  'CLINICS_PATIENT_VOLUME',
  'CLINICS_EQUIPMENT',
  'CLINICS_CODING_SUMMARY',
  'CLINICS_SERVICE_LINES',
  'CLINICS_REFERRALS',
  'DENTAL_PRODUCTION',
  'DENTAL_COLLECTIONS',
  'DENTAL_PATIENT_BASE',
  'DENTAL_ASSOCIATES',
  'DENTAL_COMPLIANCE',
  'STRUCTURE_REGISTER',
  'STRUCTURE_OWNERSHIP_REGIME',
  'HOSPITALS_CENSUS',
  'HOSPITALS_PAYER_MIX',
  'HOSPITALS_COST_REPORT',
  'HOSPITALS_CAPEX',
  'VENTURE_CAP_TABLE',
  'VENTURE_FINANCIALS',
  'SYNDICATION_TRACK_RECORD',
  'MUSIC_WORKS',
  'MUSIC_SPLITS',
  'MUSIC_TITLE_CHAIN',
  'MUSIC_ROYALTY_STATEMENTS',
  'ENERGY_PLANTS',
  'ENERGY_INTERESTS',
  'ENERGY_LEASES',
  'ENERGY_PRODUCTION',
  'ENERGY_LIABILITIES',
  'ENERGY_ABS_STRUCTURE',
  'ENERGY_HEDGES',
  'LAW_OFFICES',
  'LAW_ENTITY_MAP',
  'LAW_MATTER_BILLING',
  'LAW_AGEING',
  'LAW_PANEL_RATES',
  'LAW_PARTNERS',
  'LAW_CONFLICTS',
  'LAW_TRUST_RECONCILIATIONS',
  'REGULATORY_FOOTPRINT',
  'REMEDY_PACKAGE',
  'FINANCIAL_PNL',
] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];

export type FieldKind = 'text' | 'date' | 'money' | 'decimal' | 'currency' | 'code';

export interface TargetField {
  readonly name: string;
  readonly label: string;
  readonly kind: FieldKind;
  /** Rows missing a required field are reported and not imported. */
  readonly required: boolean;
  readonly hint: string;
}

/** Whether a target's rows describe people at all, and how (rule 7). */
export type PeopleData = 'NONE' | 'AGGREGATE' | 'PSEUDONYMOUS';

export interface TargetDefinition {
  readonly target: ImportTarget;
  /** "Invoice lines", "Rent roll", … — shown on Sources. */
  readonly label: string;
  /** The standard file name: template downloads, and the demo data's file for this target. */
  readonly fileName: string;
  readonly people: PeopleData;
  /**
   * Refuse files whose header looks like named, contact, identity or pay data
   * (`peopleColumnProblems`). On for every pack target; billing keeps its
   * ADR 0004 behaviour (unmapped columns are never imported).
   */
  readonly refusesPeopleColumns: boolean;
  readonly evidenceType: string;
  readonly recordIdField: string;
  /** When one column is not unique (e.g. month and payer), the columns that together identify a record. */
  readonly recordIdFields?: readonly string[];
  /** Field used as the observation date, falling back in order. */
  readonly observedAtFields: readonly string[];
  readonly fields: readonly TargetField[];
  /**
   * A line-by-line statement (a P&L): every line carries a kind (revenue, expense, subtotal…), chosen
   * per account in the mapping; subtotal lines are checked against the lines, never imported.
   */
  readonly lineItems?: boolean;
  /**
   * A register of metadata only (T-199): the file names datasets and models, never their contents. A file that
   * carries sequences, structures or compounds is refused before anything reads it (`dataContentProblems`).
   */
  readonly metadataOnly?: boolean;
}

/**
 * The Pactlab standard invoice line. Same columns the Stripe adapters and the
 * fixture exports normalize to, so the revenue engine reads every system alike.
 */
export const BILLING_INVOICE_LINE: TargetDefinition = {
  target: 'BILLING_INVOICE_LINE',
  label: 'Invoice lines',
  fileName: 'invoice-lines.csv',
  people: 'NONE',
  refusesPeopleColumns: false,
  evidenceType: 'billing.invoice_line',
  recordIdField: 'line_id',
  observedAtFields: ['created', 'period_start'],
  fields: [
    { name: 'line_id', label: 'Line id', kind: 'text', required: true, hint: 'Unique id of the invoice line (or invoice + line number).' },
    { name: 'invoice_id', label: 'Invoice id', kind: 'text', required: false, hint: 'Invoice or billing document number.' },
    { name: 'customer_id', label: 'Customer id', kind: 'text', required: false, hint: 'Lines without a customer are excluded from ARR, with the reason shown.' },
    { name: 'customer_name', label: 'Customer name', kind: 'text', required: false, hint: 'Optional; shown next to the id.' },
    { name: 'subscription_id', label: 'Subscription / contract id', kind: 'text', required: false, hint: 'Optional.' },
    { name: 'price_id', label: 'Price / product id', kind: 'text', required: false, hint: 'Optional.' },
    { name: 'currency', label: 'Currency', kind: 'currency', required: true, hint: 'ISO 4217 code such as USD or EUR.' },
    { name: 'amount', label: 'Amount', kind: 'money', required: true, hint: 'Line amount, before tax.' },
    { name: 'interval', label: 'Billing interval', kind: 'code', required: false, hint: 'month or year. Use a fixed value if every line shares one.' },
    { name: 'interval_count', label: 'Interval count', kind: 'decimal', required: false, hint: 'Defaults to 1 when empty.' },
    { name: 'period_start', label: 'Service period start', kind: 'date', required: false, hint: 'First day of the period the line pays for.' },
    { name: 'period_end', label: 'Service period end', kind: 'date', required: false, hint: 'End of that period (exclusive).' },
    { name: 'invoice_status', label: 'Invoice status', kind: 'code', required: false, hint: 'paid, open, void, uncollectible or draft.' },
    { name: 'created', label: 'Invoice date', kind: 'date', required: false, hint: 'When the invoice was issued.' },
  ],
};

/** Fintech (T-058): a loan-level tape. No borrower names or identifiers beyond the loan id. */
export const FINTECH_LOAN_TAPE: TargetDefinition = {
  target: 'FINTECH_LOAN_TAPE',
  label: 'Loan tape',
  fileName: 'loan-tape.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'fintech.loan',
  recordIdField: 'loan_id',
  observedAtFields: ['originated'],
  fields: [
    { name: 'loan_id', label: 'Loan id', kind: 'text', required: true, hint: 'Unique id of the loan; never a borrower name or account number.' },
    { name: 'originated', label: 'Origination date', kind: 'date', required: true, hint: 'When the loan was made.' },
    { name: 'principal', label: 'Original principal', kind: 'money', required: true, hint: 'Amount lent.' },
    { name: 'balance', label: 'Outstanding balance', kind: 'money', required: true, hint: 'Balance at the tape date; 0 for a charged-off loan.' },
    { name: 'currency', label: 'Currency', kind: 'currency', required: true, hint: 'ISO 4217 code such as USD or EUR.' },
    { name: 'days_past_due', label: 'Days past due', kind: 'decimal', required: true, hint: 'Whole days; 0 when current.' },
    { name: 'status', label: 'Status', kind: 'code', required: true, hint: 'current, delinquent or charged_off.' },
  ],
};

/** Fintech (T-058): transaction-monitoring alerts and whether review evidence exists. */
export const FINTECH_AML_ALERT: TargetDefinition = {
  target: 'FINTECH_AML_ALERT',
  label: 'AML alerts',
  fileName: 'aml-alerts.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'fintech.aml_alert',
  recordIdField: 'alert_id',
  observedAtFields: ['raised'],
  fields: [
    { name: 'alert_id', label: 'Alert id', kind: 'text', required: true, hint: 'Unique id of the alert.' },
    { name: 'raised', label: 'Raised on', kind: 'date', required: true, hint: 'When the monitoring rule fired.' },
    { name: 'rule', label: 'Monitoring rule', kind: 'code', required: true, hint: 'The scenario that raised it, e.g. velocity or structuring.' },
    { name: 'status', label: 'Status', kind: 'code', required: true, hint: 'open or closed.' },
    { name: 'review_evidence', label: 'Review evidence on file', kind: 'code', required: true, hint: 'yes when the case file records what was reviewed and why; otherwise no.' },
  ],
};

/**
 * Fintech (T-159): the processor or bank settlement export, one row per month and processor —
 * processed volume, transaction and chargeback counts, the company's net revenue on that volume and
 * the fraud losses it bore. Counts and amounts only; no merchant or cardholder is identified.
 */
export const FINTECH_PROCESSOR_VOLUME: TargetDefinition = {
  target: 'FINTECH_PROCESSOR_VOLUME',
  label: 'Processor volume',
  fileName: 'processor-volume.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'fintech.processor_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'processor'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'processor', label: 'Processor or bank', kind: 'text', required: true, hint: 'The processor, acquirer or settlement bank the export comes from.' },
    { name: 'gross_volume', label: 'Processed volume', kind: 'money', required: true, hint: 'Settled payment volume for the month, as the processor reports it. In the deal\'s base currency.' },
    { name: 'transactions', label: 'Transactions', kind: 'decimal', required: true, hint: 'Settled transactions in the month (a count).' },
    { name: 'net_revenue', label: 'Net revenue', kind: 'money', required: true, hint: 'The company\'s revenue on that volume after interchange and network fees. In the deal\'s base currency.' },
    { name: 'chargeback_count', label: 'Chargebacks', kind: 'decimal', required: true, hint: 'Chargebacks received in the month (a count).' },
    { name: 'chargeback_amount', label: 'Chargeback amount', kind: 'money', required: false, hint: 'In the deal\'s base currency.' },
    { name: 'fraud_losses', label: 'Fraud losses', kind: 'money', required: false, hint: 'Losses the company bore from fraud in the month. In the deal\'s base currency.' },
  ],
};

/**
 * Fintech (T-159): the licence and sponsor register — money-transmitter, lending and other state or
 * federal licences, and sponsor-bank agreements, each with its status and dates as the seller keeps
 * them. The documents govern: a licence or agreement that states its own expiry is read from the page.
 */
export const FINTECH_LICENCES: TargetDefinition = {
  target: 'FINTECH_LICENCES',
  label: 'Licence and sponsor register',
  fileName: 'licence-register.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'fintech.licence',
  recordIdField: 'licence_id',
  observedAtFields: [],
  fields: [
    { name: 'licence_id', label: 'Licence or agreement id', kind: 'text', required: true, hint: 'The licence number, or the agreement\'s reference.' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'money_transmitter, lending, payment_institution, e_money, other_licence or sponsor_bank.' },
    { name: 'jurisdiction', label: 'Jurisdiction', kind: 'text', required: true, hint: 'The state, country or regulator area it covers; for a sponsor bank, where the program runs.' },
    { name: 'authority', label: 'Issued by', kind: 'text', required: true, hint: 'The regulator that issued the licence, or the sponsor bank.' },
    { name: 'status', label: 'Status', kind: 'code', required: true, hint: 'active, pending, lapsed, surrendered or revoked, as the register records it.' },
    { name: 'issued_on', label: 'Issued or signed', kind: 'date', required: false, hint: 'When it was issued or signed.' },
    { name: 'expires_on', label: 'Expires', kind: 'date', required: false, hint: 'When it expires or must be renewed; blank when it does not expire.' },
  ],
};

/**
 * Multifamily (T-059). Property extracts carry no currency column: amounts are
 * in the deal's base currency. Residents appear only as units — never names.
 */
const IN_BASE_CURRENCY = 'In the deal\'s base currency.';

export const MULTIFAMILY_RENT_ROLL: TargetDefinition = {
  target: 'MULTIFAMILY_RENT_ROLL',
  label: 'Rent roll',
  fileName: 'rent-roll.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.unit',
  recordIdField: 'unit',
  observedAtFields: ['lease_start'],
  fields: [
    { name: 'unit', label: 'Unit', kind: 'text', required: true, hint: 'Unit number; never a resident name.' },
    { name: 'building', label: 'Building', kind: 'text', required: true, hint: 'Building or block.' },
    { name: 'type', label: 'Unit type', kind: 'text', required: false, hint: 'e.g. 1BR, 2BR.' },
    { name: 'sqft', label: 'Square feet', kind: 'decimal', required: false, hint: 'Rentable area.' },
    { name: 'status', label: 'Status', kind: 'code', required: true, hint: 'occupied or vacant.' },
    { name: 'lease_start', label: 'Lease start', kind: 'date', required: false, hint: 'Empty for a vacant unit.' },
    { name: 'lease_end', label: 'Lease end', kind: 'date', required: false, hint: 'Empty for a vacant unit.' },
    { name: 'in_place_rent', label: 'In-place rent', kind: 'money', required: true, hint: `Monthly rent on the current lease; 0 when vacant. ${IN_BASE_CURRENCY}` },
    { name: 'market_rent', label: 'Market rent', kind: 'money', required: true, hint: `Monthly market rent for the unit. ${IN_BASE_CURRENCY}` },
    { name: 'balance_due', label: 'Balance due', kind: 'money', required: false, hint: `Arrears on the unit. ${IN_BASE_CURRENCY}` },
  ],
};

export const MULTIFAMILY_T12: TargetDefinition = {
  target: 'MULTIFAMILY_T12',
  label: 'T-12 operating statement',
  fileName: 't12.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.t12_month',
  recordIdField: 'month',
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM, one row per month of the trailing twelve.' },
    { name: 'rental_income', label: 'Rental income', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'other_income', label: 'Other income', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
    { name: 'operating_expenses', label: 'Operating expenses', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'net_operating_income', label: 'Net operating income', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

export const MULTIFAMILY_DELINQUENCY: TargetDefinition = {
  target: 'MULTIFAMILY_DELINQUENCY',
  label: 'Delinquency report',
  fileName: 'delinquency.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.delinquency',
  recordIdField: 'unit',
  observedAtFields: [],
  fields: [
    { name: 'unit', label: 'Unit', kind: 'text', required: true, hint: 'Unit number; never a resident name.' },
    { name: 'building', label: 'Building', kind: 'text', required: true, hint: 'Building or block.' },
    { name: 'balance_due', label: 'Balance due', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'days_past_due', label: 'Days past due', kind: 'decimal', required: false, hint: 'Whole days.' },
  ],
};

export const MULTIFAMILY_INSPECTION: TargetDefinition = {
  target: 'MULTIFAMILY_INSPECTION',
  label: 'Unit inspections',
  fileName: 'unit-inspections.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.inspection',
  recordIdField: 'unit',
  observedAtFields: [],
  fields: [
    { name: 'unit', label: 'Unit', kind: 'text', required: true, hint: 'Unit number.' },
    { name: 'building', label: 'Building', kind: 'text', required: true, hint: 'Building or block.' },
    { name: 'condition', label: 'Condition', kind: 'code', required: true, hint: 'good, fair or poor.' },
    { name: 'estimated_repair_cost', label: 'Estimated repair cost', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/**
 * Rent and occupancy over time (T-183, ADR 0057): a monthly summary (month, units, occupied units, average
 * in-place rent, concessions), overall or by unit type, or annual figures when that is all the seller has.
 * The history calculator reads it beside the P&L; a missing year is asked of the seller, never filled in.
 */
export const MULTIFAMILY_OCCUPANCY: TargetDefinition = {
  target: 'MULTIFAMILY_OCCUPANCY',
  label: 'Occupancy and rent history',
  fileName: 'occupancy-history.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'property.occupancy_period',
  recordIdField: 'period',
  recordIdFields: ['period', 'unit_type'],
  observedAtFields: [],
  fields: [
    { name: 'period', label: 'Period', kind: 'text', required: true, hint: 'The month (YYYY-MM) or, for annual figures, the year (YYYY).' },
    { name: 'unit_type', label: 'Unit type', kind: 'text', required: true, hint: '"All" for the whole property, or a unit type such as 1BR. Use a fixed value when the file has no such column.' },
    { name: 'units', label: 'Units', kind: 'decimal', required: true, hint: 'Units available in the period.' },
    { name: 'occupied_units', label: 'Occupied units', kind: 'decimal', required: true, hint: 'Units occupied (for a year, the average across its months).' },
    { name: 'average_rent', label: 'Average in-place rent', kind: 'money', required: false, hint: `Average monthly rent of the occupied units. ${IN_BASE_CURRENCY}` },
    { name: 'concessions', label: 'Concessions', kind: 'money', required: false, hint: `Rent given up in concessions in the period. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Rent-roll snapshots (T-183): several rent rolls in one file, each row a unit at an as-of date. The history
 * calculator counts occupancy and averages in-place rent at each date; the current rent roll stays its own import.
 */
export const MULTIFAMILY_RENT_ROLL_HISTORY: TargetDefinition = {
  target: 'MULTIFAMILY_RENT_ROLL_HISTORY',
  label: 'Rent roll snapshots',
  fileName: 'rent-roll-history.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.unit_snapshot',
  recordIdField: 'unit',
  recordIdFields: ['as_of', 'unit'],
  observedAtFields: ['as_of'],
  fields: [
    { name: 'as_of', label: 'As of', kind: 'date', required: true, hint: 'The date of the rent roll the row comes from.' },
    { name: 'unit', label: 'Unit', kind: 'text', required: true, hint: 'Unit number; never a resident name.' },
    { name: 'type', label: 'Unit type', kind: 'text', required: false, hint: 'e.g. 1BR, 2BR.' },
    { name: 'status', label: 'Status', kind: 'code', required: true, hint: 'occupied or vacant.' },
    { name: 'in_place_rent', label: 'In-place rent', kind: 'money', required: true, hint: `Monthly rent on the lease at that date; 0 when vacant. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Multifamily build-to-rent lens (T-241, lens `multifamily.build-to-rent`): one row per home or lot of the community
 * — its phase, build status, lease status and rent — at the register's date. Stands in for the single-asset unit grid
 * on a BTR pact. Residents never appear: a home is a lot, not a person. Imported only on a pact whose lens selection
 * has the lens on.
 */
export const MULTIFAMILY_BTR_HOMES: TargetDefinition = {
  target: 'MULTIFAMILY_BTR_HOMES',
  label: 'Build-to-rent home register',
  fileName: 'btr-homes.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.btr_home',
  recordIdField: 'home_id',
  observedAtFields: ['as_of'],
  fields: [
    { name: 'home_id', label: 'Home id', kind: 'text', required: true, hint: 'The home or lot, e.g. P2-014; never a resident name.' },
    { name: 'phase', label: 'Phase', kind: 'text', required: true, hint: 'The delivery phase the home belongs to, e.g. Phase 2.' },
    { name: 'home_type', label: 'Home type', kind: 'code', required: false, hint: 'detached or townhome.' },
    { name: 'build_status', label: 'Build status', kind: 'code', required: true, hint: 'complete, under_construction or platted (a platted lot with no home yet).' },
    { name: 'delivered_on', label: 'Delivered on', kind: 'date', required: false, hint: 'The day the home was delivered (certificate of occupancy); blank until complete.' },
    { name: 'lease_status', label: 'Lease status', kind: 'code', required: true, hint: 'leased, vacant or not_delivered.' },
    { name: 'monthly_rent', label: 'Monthly rent', kind: 'money', required: false, hint: `Rent on the current lease; blank or 0 when not leased. ${IN_BASE_CURRENCY}` },
    { name: 'lease_start', label: 'Lease start', kind: 'date', required: false, hint: 'Start of the current lease; blank when not leased.' },
    { name: 'lease_end', label: 'Lease expiry', kind: 'date', required: false, hint: 'End of the current lease; blank when not leased.' },
    { name: 'as_of', label: 'As of', kind: 'date', required: true, hint: 'The date of the register the row comes from.' },
  ],
};

/**
 * Multifamily build-to-rent lens (T-241): per-home operating cost lines by month — turns, scattered-site maintenance,
 * HOA dues and the rest — read against the pro forma's per-home costs. A line may name its home or the community.
 */
export const MULTIFAMILY_BTR_EXPENSES: TargetDefinition = {
  target: 'MULTIFAMILY_BTR_EXPENSES',
  label: 'Build-to-rent expense lines',
  fileName: 'btr-home-expenses.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.btr_expense',
  recordIdField: 'line_id',
  observedAtFields: ['month'],
  fields: [
    { name: 'line_id', label: 'Line id', kind: 'text', required: true, hint: 'Unique id of the expense line.' },
    { name: 'month', label: 'Month', kind: 'date', required: true, hint: 'The last day of the month the cost was incurred in.' },
    { name: 'home_id', label: 'Home id', kind: 'text', required: false, hint: 'The home the cost belongs to; blank for a community-wide cost.' },
    { name: 'category', label: 'Category', kind: 'code', required: true, hint: 'turn, scattered_maintenance, hoa, repairs, utilities, management or other.' },
    { name: 'amount', label: 'Amount', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/**
 * Multifamily build-to-rent lens (T-241): the forward purchase agreement or builder JV terms, one row per phase, as
 * the agreement states them — confirmed entries, never estimates. The pack never values the builder's credit beyond
 * what the documents state.
 */
export const MULTIFAMILY_FORWARD_COMMITMENTS: TargetDefinition = {
  target: 'MULTIFAMILY_FORWARD_COMMITMENTS',
  label: 'Forward commitments',
  fileName: 'forward-commitments.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.forward_commitment',
  recordIdField: 'commitment_id',
  observedAtFields: ['scheduled_delivery'],
  fields: [
    { name: 'commitment_id', label: 'Commitment id', kind: 'text', required: true, hint: 'The agreement and phase, e.g. FPA-2025-P2.' },
    { name: 'kind', label: 'Kind', kind: 'code', required: false, hint: 'forward_purchase or builder_jv.' },
    { name: 'builder', label: 'Builder', kind: 'text', required: true, hint: 'The builder or developer delivering the phase (a business).' },
    { name: 'forward_buyer', label: 'Forward buyer', kind: 'text', required: false, hint: 'The institution committed to take the phase out (a business).' },
    { name: 'phase', label: 'Phase', kind: 'text', required: true, hint: 'The phase the commitment covers, named as in the home register.' },
    { name: 'homes', label: 'Homes', kind: 'decimal', required: true, hint: 'Homes in the phase.' },
    { name: 'scheduled_delivery', label: 'Scheduled delivery', kind: 'date', required: true, hint: 'The delivery date the agreement schedules for the phase.' },
    { name: 'takeout_price', label: 'Takeout price', kind: 'money', required: false, hint: `The price the forward buyer pays for the phase. ${IN_BASE_CURRENCY}` },
    { name: 'price_basis', label: 'Price basis', kind: 'text', required: false, hint: 'How the takeout price is set, as written (e.g. a stabilised NOI at a stated cap rate).' },
    { name: 'takeout_occupancy_pct', label: 'Takeout occupancy (%)', kind: 'decimal', required: false, hint: 'The occupancy the takeout price assumes, in percent.' },
    { name: 'takeout_absorption_per_month', label: 'Assumed absorption (homes a month)', kind: 'decimal', required: false, hint: 'Homes leased a month after delivery that the takeout schedule assumes.' },
    { name: 'completion_guarantee', label: 'Completion guarantee', kind: 'text', required: false, hint: 'The completion guarantee as written, or none.' },
    { name: 'conditions', label: 'Conditions to the takeout', kind: 'text', required: false, hint: 'The conditions the agreement sets before the forward buyer must close, as written.' },
    { name: 'conditions_met', label: 'Conditions met', kind: 'code', required: false, hint: 'yes, partial or no, at the register date.' },
  ],
};

/**
 * Multifamily build-to-rent lens (T-241): the pro forma's value and per-home costs by phase, as the seller's model or
 * the offering memorandum states them — what the checks test the register, the expense lines and the commitments
 * against.
 */
export const MULTIFAMILY_BTR_PRO_FORMA: TargetDefinition = {
  target: 'MULTIFAMILY_BTR_PRO_FORMA',
  label: 'Build-to-rent pro forma',
  fileName: 'btr-pro-forma.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'multifamily.btr_proforma',
  recordIdField: 'phase',
  observedAtFields: [],
  fields: [
    { name: 'phase', label: 'Phase', kind: 'text', required: true, hint: 'The phase, named as in the home register.' },
    { name: 'homes', label: 'Homes', kind: 'decimal', required: true, hint: 'Homes the pro forma counts in the phase.' },
    { name: 'value_basis', label: 'Value basis', kind: 'code', required: true, hint: 'stabilised (valued at stabilised occupancy), as_is, or forward_sale (valued at the takeout price).' },
    { name: 'stabilised_occupancy_pct', label: 'Stabilised occupancy (%)', kind: 'decimal', required: false, hint: 'The occupancy the phase value assumes, in percent.' },
    { name: 'phase_value', label: 'Phase value', kind: 'money', required: true, hint: `The value the pro forma places on the phase. ${IN_BASE_CURRENCY}` },
    { name: 'opex_per_home', label: 'Operating cost per home (a year)', kind: 'money', required: true, hint: `Annual operating cost per home the pro forma assumes. ${IN_BASE_CURRENCY}` },
    { name: 'turn_cost_per_home', label: 'Turn cost per home (a year)', kind: 'money', required: false, hint: `Annual turn cost per home within it; blank when the pro forma carries none. ${IN_BASE_CURRENCY}` },
    { name: 'scattered_maintenance_per_home', label: 'Scattered-site maintenance per home (a year)', kind: 'money', required: false, hint: `Annual scattered-site maintenance per home within it; blank when the pro forma carries none. ${IN_BASE_CURRENCY}` },
  ],
};

/** Healthcare (T-061): claims by payer and month — never patient-level data. */
export const HEALTHCARE_CLAIMS_SUMMARY: TargetDefinition = {
  target: 'HEALTHCARE_CLAIMS_SUMMARY',
  label: 'Claims summary',
  fileName: 'claims-summary.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'healthcare.claims_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'payer'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'payer', label: 'Payer', kind: 'text', required: true, hint: 'Payer or programme name; never a patient.' },
    { name: 'claims', label: 'Claims', kind: 'decimal', required: true, hint: 'Claims submitted in the month.' },
    { name: 'billed', label: 'Billed', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'paid', label: 'Paid', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'denial_rate_pct', label: 'Denial rate (%)', kind: 'decimal', required: true, hint: 'Share of claims denied, in percent.' },
  ],
};

/** Healthcare (T-061): providers as pseudonymous references, with FTE and credential expiry. */
export const HEALTHCARE_PROVIDER_ROSTER: TargetDefinition = {
  target: 'HEALTHCARE_PROVIDER_ROSTER',
  label: 'Provider roster',
  fileName: 'provider-roster.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'healthcare.provider',
  recordIdField: 'provider_ref',
  observedAtFields: [],
  fields: [
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as PR-07 — never a name or licence number.' },
    { name: 'specialty', label: 'Specialty', kind: 'text', required: true, hint: 'e.g. Primary care.' },
    { name: 'fte', label: 'FTE', kind: 'decimal', required: true, hint: 'Full-time equivalent, e.g. 0.6.' },
    { name: 'credential_expiry', label: 'Credential expiry', kind: 'date', required: true, hint: 'When the provider’s licence or credential lapses.' },
  ],
};

/**
 * Healthcare (T-160): the remittance or billing export by month and payer — charges billed, cash
 * collected, claims and denied claims, and the receivables still open at month end. Payers and
 * programmes only: never a patient, a claim line or a diagnosis.
 */
export const HEALTHCARE_REMITTANCES: TargetDefinition = {
  target: 'HEALTHCARE_REMITTANCES',
  label: 'Remittances by payer',
  fileName: 'remittances.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'healthcare.remittance_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'payer'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'payer', label: 'Payer', kind: 'text', required: true, hint: 'Payer or programme name; never a patient.' },
    { name: 'payer_class', label: 'Payer class', kind: 'code', required: true, hint: 'commercial, medicare, medicaid, other_government or self_pay.' },
    { name: 'claims', label: 'Claims', kind: 'decimal', required: true, hint: 'Claims adjudicated in the month (a count).' },
    { name: 'denied_claims', label: 'Denied claims', kind: 'decimal', required: true, hint: 'Of those, claims the payer denied (a count).' },
    { name: 'billed', label: 'Charges billed', kind: 'money', required: true, hint: `Gross charges on those claims. ${IN_BASE_CURRENCY}` },
    { name: 'collected', label: 'Collected', kind: 'money', required: true, hint: `Cash the payer remitted in the month. ${IN_BASE_CURRENCY}` },
    { name: 'ar_balance', label: 'Receivables at month end', kind: 'money', required: false, hint: `Charges still open with this payer at month end. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Healthcare (T-160): collections by clinician and month from the practice-management system.
 * Clinicians appear only as pseudonymous references (rule 7); the figures stay in deterministic code
 * and never reach a model.
 */
export const HEALTHCARE_CLINICIAN_COLLECTIONS: TargetDefinition = {
  target: 'HEALTHCARE_CLINICIAN_COLLECTIONS',
  label: 'Collections by clinician',
  fileName: 'clinician-collections.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'healthcare.clinician_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'provider_ref'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'The roster’s pseudonymous reference such as PR-07 — never a name or licence number.' },
    { name: 'site', label: 'Site', kind: 'text', required: false, hint: 'The practice the clinician works from.' },
    { name: 'visits', label: 'Visits', kind: 'decimal', required: false, hint: 'Visits in the month (a count; no patient detail).' },
    { name: 'collected', label: 'Collected', kind: 'money', required: true, hint: `Cash collected on the clinician’s claims in the month. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Healthcare (T-160): the credentialing register — each clinician's licences and credentials, by the
 * roster's pseudonymous reference, with status and expiry as the practice keeps them. A licence
 * verification document that states an expiry for the clinician governs over the register.
 */
export const HEALTHCARE_CREDENTIALS: TargetDefinition = {
  target: 'HEALTHCARE_CREDENTIALS',
  label: 'Credentialing register',
  fileName: 'credentialing-register.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'healthcare.credential',
  recordIdField: 'credential_ref',
  observedAtFields: [],
  fields: [
    { name: 'credential_ref', label: 'Credential reference', kind: 'text', required: true, hint: 'The register’s own reference for the row, such as CR-0701 — never the licence number.' },
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'The roster’s pseudonymous reference such as PR-07.' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'state_licence, controlled_substance, board_certification, payer_enrollment or, in a hospital, hospital_privileges.' },
    { name: 'jurisdiction', label: 'Jurisdiction', kind: 'text', required: true, hint: 'The state or country it covers.' },
    { name: 'issuer', label: 'Issued by', kind: 'text', required: true, hint: 'The board, agency or payer that issued it.' },
    { name: 'status', label: 'Status', kind: 'code', required: true, hint: 'active, pending, expired, suspended or revoked, as the register records it.' },
    { name: 'expires_on', label: 'Expires', kind: 'date', required: false, hint: 'When it expires or must be renewed.' },
    { name: 'department', label: 'Department', kind: 'text', required: false, hint: 'For hospital privileges (T-162): the department or service line they are held in, such as Orthopaedics.' },
  ],
};

/** Healthcare (T-160): the payer contract register — who the practice is contracted with, and until when. */
export const HEALTHCARE_PAYER_CONTRACTS: TargetDefinition = {
  target: 'HEALTHCARE_PAYER_CONTRACTS',
  label: 'Payer contract register',
  fileName: 'payer-contracts.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'healthcare.payer_contract',
  recordIdField: 'contract_id',
  observedAtFields: [],
  fields: [
    { name: 'contract_id', label: 'Contract id', kind: 'text', required: true, hint: 'The contract or enrolment reference.' },
    { name: 'payer', label: 'Payer', kind: 'text', required: true, hint: 'As named in the remittance export.' },
    { name: 'payer_class', label: 'Payer class', kind: 'code', required: true, hint: 'commercial, medicare, medicaid, other_government or self_pay.' },
    { name: 'effective_on', label: 'Effective', kind: 'date', required: false, hint: 'When the contract took effect.' },
    { name: 'expires_on', label: 'Expires', kind: 'date', required: false, hint: 'When it ends; blank when it runs until terminated.' },
    { name: 'auto_renews', label: 'Renews automatically', kind: 'code', required: false, hint: 'yes or no.' },
    { name: 'rate_basis', label: 'Rate basis', kind: 'text', required: false, hint: 'How the payer pays (T-162), such as DRG case rates, per diem or percent of charges.' },
  ],
};

/** Telecom and media (T-062): billed subscribers and ARPU by month, region and plan — no subscriber identities. */
export const TELECOM_SUBSCRIBERS: TargetDefinition = {
  target: 'TELECOM_SUBSCRIBERS',
  label: 'Subscribers by month',
  fileName: 'subscribers-by-month.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'telecom.subscribers_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'region', 'plan'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'region', label: 'Region', kind: 'text', required: true, hint: 'Region or market.' },
    { name: 'plan', label: 'Plan', kind: 'text', required: true, hint: 'Plan or product.' },
    { name: 'billed_subscribers', label: 'Billed subscribers', kind: 'decimal', required: true, hint: 'Subscribers billed in the month (a count, not a reported figure).' },
    { name: 'arpu', label: 'ARPU', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/**
 * Telecom and media (T-168): subscriber movements from the billing or CRM system — opening and closing
 * subscribers, gross additions, disconnects and service revenue by month, region and plan. Counts and
 * amounts only, never a subscriber. Churn (disconnects ÷ opening subscribers) and ARPU (service revenue ÷
 * average subscribers) are recomputed from these rows, never taken from a deck.
 */
export const TELECOM_SUBSCRIBER_MOVEMENTS: TargetDefinition = {
  target: 'TELECOM_SUBSCRIBER_MOVEMENTS',
  label: 'Subscriber movements',
  fileName: 'subscriber-movements.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'telecom.subscriber_movement',
  recordIdField: 'month',
  recordIdFields: ['month', 'region', 'plan'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'region', label: 'Region', kind: 'text', required: true, hint: 'Region or market.' },
    { name: 'plan', label: 'Plan', kind: 'text', required: true, hint: 'Plan or product.' },
    { name: 'opening_subscribers', label: 'Opening subscribers', kind: 'decimal', required: true, hint: 'Billed subscribers at the start of the month.' },
    { name: 'gross_adds', label: 'Gross additions', kind: 'decimal', required: true, hint: 'Subscribers connected in the month.' },
    { name: 'disconnects', label: 'Disconnects', kind: 'decimal', required: true, hint: 'Subscribers who left in the month, voluntary or not.' },
    { name: 'closing_subscribers', label: 'Closing subscribers', kind: 'decimal', required: true, hint: 'Billed subscribers at the end of the month.' },
    { name: 'service_revenue', label: 'Service revenue', kind: 'money', required: true, hint: `Subscription revenue billed in the month. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Telecom and media (T-168): the rights and carriage register — content licences, affiliate, carriage and
 * sports-rights agreements, with the counterparty, whether the company receives or pays the fees, the annual
 * value and the dates. A document that states an agreement's end date governs over the register.
 */
export const TELECOM_AGREEMENTS: TargetDefinition = {
  target: 'TELECOM_AGREEMENTS',
  label: 'Rights and carriage register',
  fileName: 'rights-register.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'telecom.agreement',
  recordIdField: 'agreement_id',
  observedAtFields: [],
  fields: [
    { name: 'agreement_id', label: 'Agreement id', kind: 'text', required: true, hint: 'The register’s reference, e.g. AF-01.' },
    { name: 'counterparty', label: 'Counterparty', kind: 'text', required: true, hint: 'The distributor, network, studio or league (a business).' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'affiliate, carriage, content_licence, sports_rights or other.' },
    { name: 'flow', label: 'Fees', kind: 'code', required: true, hint: 'receivable (the company is paid) or payable (the company pays).' },
    { name: 'annual_value', label: 'Annual value', kind: 'money', required: true, hint: `The agreement’s fees a year. ${IN_BASE_CURRENCY}` },
    { name: 'starts_on', label: 'Starts', kind: 'date', required: false, hint: 'YYYY-MM-DD.' },
    { name: 'ends_on', label: 'Ends', kind: 'date', required: false, hint: 'When the term ends, YYYY-MM-DD; blank when it runs until terminated.' },
    { name: 'auto_renews', label: 'Renews automatically', kind: 'code', required: false, hint: 'yes or no.' },
  ],
};

/**
 * Telecom and media (T-168): advertising and affiliate revenue by month and counterparty, from the ad-sales
 * and affiliate statements. Advertisers and distributors are businesses. Concentration by counterparty is
 * read from these rows.
 */
export const TELECOM_REVENUE_STREAMS: TargetDefinition = {
  target: 'TELECOM_REVENUE_STREAMS',
  label: 'Advertising and affiliate revenue',
  fileName: 'revenue-by-counterparty.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'telecom.revenue_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'stream', 'counterparty'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'stream', label: 'Revenue stream', kind: 'code', required: true, hint: 'advertising or affiliate.' },
    { name: 'counterparty', label: 'Counterparty', kind: 'text', required: true, hint: 'The advertiser or distributor (a business).' },
    { name: 'amount', label: 'Revenue', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/** Telecom and media (T-168): capital expenditure by fiscal year and category, from the fixed-asset register or cash-flow statement. */
export const TELECOM_CAPEX: TargetDefinition = {
  target: 'TELECOM_CAPEX',
  label: 'Capital expenditure by year',
  fileName: 'capex-by-year.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'telecom.capex_year',
  recordIdField: 'year',
  recordIdFields: ['year', 'category'],
  observedAtFields: [],
  fields: [
    { name: 'year', label: 'Fiscal year', kind: 'text', required: true, hint: 'YYYY, the same years as the P&L.' },
    { name: 'category', label: 'Category', kind: 'code', required: true, hint: 'network, customer_premises, it, content or other.' },
    { name: 'amount', label: 'Capital expenditure', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/** Professional services (T-063): available and billable hours by month and team — aggregates, never people. */
export const SERVICES_TIMESHEETS: TargetDefinition = {
  target: 'SERVICES_TIMESHEETS',
  label: 'Timesheets summary',
  fileName: 'timesheets-summary.csv',
  people: 'AGGREGATE',
  refusesPeopleColumns: true,
  evidenceType: 'services.timesheet_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'team'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'team', label: 'Team', kind: 'text', required: true, hint: 'Team or practice; never a person.' },
    { name: 'headcount', label: 'Headcount', kind: 'decimal', required: true, hint: 'People in the team that month.' },
    { name: 'available_hours', label: 'Available hours', kind: 'decimal', required: true, hint: 'Hours available after leave and holidays.' },
    { name: 'billable_hours', label: 'Billable hours', kind: 'decimal', required: true, hint: 'Hours billed to clients.' },
  ],
};

/** Professional services (T-063): starters, leavers and headcount by month and role family — aggregates only. */
export const SERVICES_HEADCOUNT: TargetDefinition = {
  target: 'SERVICES_HEADCOUNT',
  label: 'Headcount movements',
  fileName: 'headcount-movements.csv',
  people: 'AGGREGATE',
  refusesPeopleColumns: true,
  evidenceType: 'services.headcount_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'role_family'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'role_family', label: 'Role family', kind: 'text', required: true, hint: 'e.g. Delivery; never a person or a title held by one person.' },
    { name: 'starters', label: 'Starters', kind: 'decimal', required: true, hint: 'People who joined in the month.' },
    { name: 'leavers', label: 'Leavers', kind: 'decimal', required: true, hint: 'People who left in the month.' },
    { name: 'headcount', label: 'Headcount', kind: 'decimal', required: true, hint: 'At the end of the month.' },
  ],
};

/**
 * Professional services (T-167): the time-and-billing export — hours worked and billed, the standard value
 * of the time and the amounts billed and collected, by month, client, engagement and fee-earner. Fee-earners
 * appear only by pseudonymous reference (e.g. P-01), never by name or pay; their rate is in the standard
 * value, never a column of its own. Utilization, realization, fees by client and by fee-earner and the
 * recurring share are recomputed from these rows.
 */
export const SERVICES_TIME_BILLING: TargetDefinition = {
  target: 'SERVICES_TIME_BILLING',
  label: 'Time and billing',
  fileName: 'time-billing.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'services.billing_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'client', 'engagement', 'fee_earner'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'client', label: 'Client', kind: 'text', required: true, hint: 'The client billed (a business).' },
    { name: 'engagement', label: 'Engagement type', kind: 'code', required: true, hint: 'retainer, managed_service, project or time_and_materials.' },
    { name: 'fee_earner', label: 'Fee-earner reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as P-01 — never a name, email or pay.' },
    { name: 'grade', label: 'Grade', kind: 'text', required: false, hint: 'e.g. Partner, Director, Consultant.' },
    { name: 'relationship_partner', label: 'Relationship partner reference', kind: 'text', required: false, hint: 'The pseudonymous reference of the partner who holds the client relationship.' },
    { name: 'hours_worked', label: 'Hours worked', kind: 'decimal', required: true, hint: 'Hours recorded to the client in the month.' },
    { name: 'hours_billed', label: 'Hours billed', kind: 'decimal', required: false, hint: 'Hours charged to the client in the month.' },
    { name: 'standard_value', label: 'Standard value', kind: 'money', required: true, hint: `Hours worked at the firm’s standard rates. ${IN_BASE_CURRENCY}` },
    { name: 'billed', label: 'Billed', kind: 'money', required: true, hint: `Fees invoiced for the time. ${IN_BASE_CURRENCY}` },
    { name: 'collected', label: 'Collected', kind: 'money', required: false, hint: `Cash received against those fees. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Professional services (T-167): the work-in-progress and debtor ageing reports — the balance in each age
 * band of each ledger at a report date, usually each year end. Ageing drift by year is read from them.
 */
export const SERVICES_AGEING: TargetDefinition = {
  target: 'SERVICES_AGEING',
  label: 'WIP and debtor ageing',
  fileName: 'wip-ar-ageing.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'services.ageing_band',
  recordIdField: 'as_of',
  recordIdFields: ['as_of', 'ledger', 'band'],
  observedAtFields: [],
  fields: [
    { name: 'as_of', label: 'Report date', kind: 'date', required: true, hint: 'The date the ageing report was taken, YYYY-MM-DD.' },
    { name: 'ledger', label: 'Ledger', kind: 'code', required: true, hint: 'wip (unbilled work in progress) or ar (billed debtors).' },
    { name: 'band', label: 'Age band', kind: 'code', required: true, hint: '0-30, 31-60, 61-90, 91-180 or 181+ days.' },
    { name: 'amount', label: 'Balance', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/** Pharma and biotech (T-064): patent families by product and jurisdiction, with expiry. */
export const PHARMA_PATENTS: TargetDefinition = {
  target: 'PHARMA_PATENTS',
  label: 'Patent schedule',
  fileName: 'patent-schedule.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'pharma.patent',
  recordIdField: 'family',
  recordIdFields: ['family', 'jurisdiction'],
  observedAtFields: [],
  fields: [
    { name: 'family', label: 'Patent family', kind: 'text', required: true, hint: 'Family reference, e.g. PF-01.' },
    { name: 'product', label: 'Product', kind: 'text', required: true, hint: 'The product the family protects.' },
    { name: 'jurisdiction', label: 'Jurisdiction', kind: 'text', required: true, hint: 'e.g. US or EP.' },
    { name: 'type', label: 'Patent type', kind: 'text', required: true, hint: 'composition of matter, formulation, method of use, …' },
    { name: 'expiry', label: 'Expiry', kind: 'date', required: true, hint: 'Expiry including any extension granted.' },
  ],
};

/** Pharma and biotech (T-064): development programmes, phase and next milestone. */
export const PHARMA_PIPELINE: TargetDefinition = {
  target: 'PHARMA_PIPELINE',
  label: 'Pipeline',
  fileName: 'pipeline.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'pharma.programme',
  recordIdField: 'programme',
  observedAtFields: [],
  fields: [
    { name: 'programme', label: 'Programme', kind: 'text', required: true, hint: 'Programme code.' },
    { name: 'indication', label: 'Indication', kind: 'text', required: true, hint: 'The disease or condition.' },
    { name: 'phase', label: 'Phase', kind: 'text', required: true, hint: 'e.g. Phase 3.' },
    { name: 'next_milestone', label: 'Next milestone', kind: 'text', required: true, hint: 'e.g. Top-line data.' },
    { name: 'expected', label: 'Expected', kind: 'text', required: true, hint: 'When, e.g. 2027-Q2.' },
    // T-199, the AI-platform module: optional, so every existing pipeline file imports as it is.
    { name: 'discovered_by', label: 'Discovered by (model)', kind: 'text', required: false, hint: 'For a programme the company credits to its AI platform, the model register\'s id or name, e.g. M-01.' },
  ],
};

/**
 * Pharma and biotech (T-163): the trial-registry records the seller supplies as evidence (an export of
 * the public registry entries for its programmes) — the phase, status and dates each trial is filed
 * with. The pipeline's phase and timeline claims are checked against them; Pactlab never looks a
 * registry up itself and never judges a trial's design or prospects.
 */
export const PHARMA_TRIAL_REGISTRY: TargetDefinition = {
  target: 'PHARMA_TRIAL_REGISTRY',
  label: 'Trial registry records',
  fileName: 'trial-registry.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'pharma.registry_trial',
  recordIdField: 'registry_id',
  observedAtFields: [],
  fields: [
    { name: 'registry_id', label: 'Registry id', kind: 'text', required: true, hint: 'The trial\'s registry identifier, as filed.' },
    { name: 'programme', label: 'Programme', kind: 'text', required: true, hint: 'The pipeline programme code the trial belongs to, e.g. PX-210.' },
    { name: 'phase', label: 'Phase', kind: 'text', required: true, hint: 'The phase the trial is registered as, e.g. Phase 1 or Phase 2/3.' },
    { name: 'status', label: 'Status', kind: 'text', required: true, hint: 'As the registry records it: not yet recruiting, recruiting, active not recruiting, completed, suspended, terminated or withdrawn.' },
    { name: 'start_date', label: 'Start date', kind: 'date', required: false, hint: 'The trial\'s start date as registered.' },
    { name: 'primary_completion', label: 'Primary completion', kind: 'date', required: false, hint: 'The registered primary completion date (when the primary outcome data are expected).' },
  ],
};

/**
 * Pharma and biotech (T-163): the seller's model of the payments it owes under its licence and
 * collaboration agreements — milestones, royalties and licence fees. The agreements govern: each
 * obligation an agreement states is recomputed and looked for here.
 */
export const PHARMA_OBLIGATIONS: TargetDefinition = {
  target: 'PHARMA_OBLIGATIONS',
  label: 'Payment obligations model',
  fileName: 'obligations-model.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'pharma.obligation',
  recordIdField: 'obligation_id',
  observedAtFields: [],
  fields: [
    { name: 'obligation_id', label: 'Obligation id', kind: 'text', required: true, hint: 'The model\'s own reference for the line.' },
    { name: 'counterparty', label: 'Counterparty', kind: 'text', required: true, hint: 'Who the payment is owed to, as the agreement names them.' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'milestone, royalty or licence_fee.' },
    { name: 'trigger', label: 'Trigger', kind: 'text', required: false, hint: 'For a milestone, the event that makes it due, e.g. Phase 3 start (PX-330).' },
    { name: 'amount', label: 'Amount', kind: 'money', required: false, hint: 'For a milestone or a fee, the amount the model carries. In the deal\'s base currency.' },
    { name: 'rate', label: 'Royalty rate', kind: 'decimal', required: false, hint: 'For a royalty, the rate the model carries as a fraction of net sales, e.g. 0.06.' },
    { name: 'expected', label: 'Expected', kind: 'text', required: false, hint: 'When the model expects it, e.g. 2027-Q3.' },
  ],
};

/**
 * Pharma and biotech (T-163): the R&D roster by pseudonymous reference — how many programmes each
 * scientist leads and on how many patent families they are a named inventor. Counts only: no names,
 * no pay, never sent to a model (rule 7).
 */
export const PHARMA_RD_ROSTER: TargetDefinition = {
  target: 'PHARMA_RD_ROSTER',
  label: 'R&D roster',
  fileName: 'rd-roster.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'pharma.scientist',
  recordIdField: 'scientist_ref',
  observedAtFields: [],
  fields: [
    { name: 'scientist_ref', label: 'Scientist reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as S-01 — never a name.' },
    { name: 'function', label: 'Function', kind: 'text', required: true, hint: 'e.g. Discovery chemistry; never a title held by one person.' },
    { name: 'programmes_led', label: 'Programmes led', kind: 'decimal', required: true, hint: 'Pipeline programmes the scientist leads (a count).' },
    { name: 'patent_families', label: 'Patent families as inventor', kind: 'decimal', required: true, hint: 'Patent families naming the scientist as an inventor (a count).' },
  ],
};

/**
 * Pharma and biotech, AI-platform module (T-199): the register of the datasets the platform is built on —
 * what each is, where it came from, who owns it, the licence it is held under and whether that licence allows
 * commercial use, and for human-subject data the consent basis. Metadata only: Pactlab never receives, stores,
 * prompts or embeds the data itself (no sequences, structures, compounds or records).
 */
export const PHARMA_DATASET_REGISTER: TargetDefinition = {
  target: 'PHARMA_DATASET_REGISTER',
  label: 'Dataset register',
  fileName: 'dataset-register.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'pharma.dataset',
  recordIdField: 'dataset_id',
  metadataOnly: true,
  observedAtFields: [],
  fields: [
    { name: 'dataset_id', label: 'Dataset id', kind: 'text', required: true, hint: 'The register\'s own reference, e.g. DS-01. The model register links to it.' },
    { name: 'name', label: 'Dataset name', kind: 'text', required: true, hint: 'What the dataset is called.' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'protein_structures, assay_results, compound_library, omics, clinical_rwd (clinical or real-world) or other.' },
    { name: 'source', label: 'Source', kind: 'code', required: false, hint: 'in_house, public, vendor (licensed from a vendor) or partner (from a partner). Empty means no source is recorded.' },
    { name: 'owner', label: 'Owner', kind: 'text', required: false, hint: 'The organization that owns the dataset — never a person.' },
    { name: 'licence', label: 'Licence and terms', kind: 'text', required: false, hint: 'The licence or agreement it is held under, e.g. CC-BY-NC-4.0 or the partner agreement\'s name.' },
    { name: 'commercial_use', label: 'Commercial use allowed', kind: 'code', required: false, hint: 'yes, no or unclear.' },
    { name: 'human_subjects', label: 'Human-subject data', kind: 'code', required: false, hint: 'yes or no.' },
    { name: 'consent_basis', label: 'Consent basis', kind: 'text', required: false, hint: 'For human-subject data, the consent or legal basis it was collected under, e.g. broad research consent (IRB ref).' },
    { name: 'version', label: 'Version', kind: 'text', required: false, hint: 'The version or release used.' },
    { name: 'size', label: 'Size', kind: 'text', required: false, hint: 'e.g. 1.2 TB or 480,000 records.' },
    { name: 'storage', label: 'Where it is stored', kind: 'text', required: false, hint: 'e.g. the company\'s cloud bucket or the partner\'s environment. A location, never the data.' },
  ],
};

/**
 * Pharma and biotech, AI-platform module (T-199): the register of the platform's models — what each is for,
 * the datasets it was trained on (by the dataset register's id or name), whether its weights are the
 * company's or a third party's and under what licence (with where that licence was read), the validation
 * claim and the lab evidence behind it. The people who build it appear only as pseudonymous references.
 */
export const PHARMA_MODEL_REGISTER: TargetDefinition = {
  target: 'PHARMA_MODEL_REGISTER',
  label: 'Model register',
  fileName: 'model-register.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'pharma.model',
  recordIdField: 'model_id',
  metadataOnly: true,
  observedAtFields: [],
  fields: [
    { name: 'model_id', label: 'Model id', kind: 'text', required: true, hint: 'The register\'s own reference, e.g. M-01.' },
    { name: 'name', label: 'Model name', kind: 'text', required: true, hint: 'What the model is called.' },
    { name: 'purpose', label: 'Purpose', kind: 'text', required: true, hint: 'e.g. target identification, structure prediction, generative design, ADMET.' },
    { name: 'commercial', label: 'Used commercially', kind: 'code', required: false, hint: 'yes when the model feeds programmes, partnerships or products; no for research only.' },
    { name: 'training_datasets', label: 'Training datasets', kind: 'text', required: false, hint: 'The dataset register\'s ids or names, separated by semicolons, e.g. DS-01; DS-03.' },
    { name: 'weights', label: 'Weights', kind: 'code', required: false, hint: 'in_house or third_party.' },
    { name: 'weights_licence', label: 'Weights licence', kind: 'text', required: false, hint: 'For third-party weights or a third-party model, the licence as its official source states it, e.g. Apache-2.0 or CC-BY-NC-4.0.' },
    { name: 'licence_source', label: 'Licence source', kind: 'text', required: false, hint: 'Where that licence was read: the official licence file or terms page (a link or document reference). Never inferred from the model\'s name.' },
    { name: 'owner', label: 'Owner', kind: 'text', required: false, hint: 'The organization that owns or supplies the model — never a person.' },
    { name: 'lead_ref', label: 'Lead engineer reference', kind: 'text', required: false, hint: 'A pseudonymous reference such as ML-01 — never a name.' },
    { name: 'claim', label: 'Validation claim', kind: 'text', required: false, hint: 'The claim made for the model, e.g. a 30% hit rate in silico, or AI-discovered PX-510.' },
    { name: 'claimed_hit_rate', label: 'Claimed hit rate', kind: 'decimal', required: false, hint: 'The claimed hit rate as a fraction, e.g. 0.30.' },
    { name: 'lab_tested', label: 'Compounds or designs lab-tested', kind: 'decimal', required: false, hint: 'How many of the model\'s outputs were tested in the lab (a count).' },
    { name: 'lab_confirmed', label: 'Lab-confirmed hits', kind: 'decimal', required: false, hint: 'How many of those the lab confirmed (a count).' },
    { name: 'lab_evidence', label: 'Lab evidence', kind: 'text', required: false, hint: 'The assay or experiment ids behind the lab results, separated by semicolons.' },
  ],
};

/** E-commerce and DTC (T-065): active customers by first-purchase cohort and month — counts, never customers. */
export const ECOMMERCE_COHORTS: TargetDefinition = {
  target: 'ECOMMERCE_COHORTS',
  label: 'Orders by cohort',
  fileName: 'orders-by-cohort.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'ecommerce.cohort_month',
  recordIdField: 'first_purchase_month',
  recordIdFields: ['first_purchase_month', 'month'],
  observedAtFields: [],
  fields: [
    { name: 'first_purchase_month', label: 'First-purchase month', kind: 'text', required: true, hint: 'The cohort, YYYY-MM.' },
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'months_since_first', label: 'Months since first purchase', kind: 'decimal', required: true, hint: '0 for the cohort’s first month.' },
    { name: 'active_customers', label: 'Active customers', kind: 'decimal', required: true, hint: 'Customers from the cohort who bought in the month (a count).' },
  ],
};

/** E-commerce and DTC (T-065): advertising spend and new customers by month and channel. */
export const ECOMMERCE_AD_SPEND: TargetDefinition = {
  target: 'ECOMMERCE_AD_SPEND',
  label: 'Ad spend',
  fileName: 'ad-spend.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'ecommerce.ad_spend_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'channel'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'channel', label: 'Channel', kind: 'text', required: true, hint: 'e.g. paid social, search.' },
    { name: 'spend', label: 'Spend', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'new_customers', label: 'New customers', kind: 'decimal', required: true, hint: 'First-time customers attributed to the channel.' },
  ],
};

/**
 * E-commerce and DTC (T-164): orders by month, channel and platform account, from the storefront and
 * marketplace exports — counts and amounts only, never a customer. Revenue by channel, the contribution
 * margin, returns and new customers are recomputed from these rows; the account each row ran through is
 * how platform dependence is measured.
 */
export const ECOMMERCE_CHANNEL_ORDERS: TargetDefinition = {
  target: 'ECOMMERCE_CHANNEL_ORDERS',
  label: 'Orders by channel',
  fileName: 'channel-orders.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'ecommerce.channel_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'channel', 'account'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'channel', label: 'Channel', kind: 'text', required: true, hint: 'e.g. Own web store, Marketvale marketplace, Wholesale.' },
    { name: 'platform', label: 'Platform type', kind: 'code', required: true, hint: 'storefront, marketplace or wholesale.' },
    { name: 'account', label: 'Platform account', kind: 'text', required: true, hint: 'The store or seller account the orders ran through, as the platform identifies it, e.g. MV-20417.' },
    { name: 'orders', label: 'Orders', kind: 'decimal', required: true, hint: 'Orders placed in the month (a count).' },
    { name: 'new_customers', label: 'New customers', kind: 'decimal', required: false, hint: 'First-time customers in the month (a count).' },
    { name: 'gross_sales', label: 'Gross sales', kind: 'money', required: true, hint: `Before discounts and returns. ${IN_BASE_CURRENCY}` },
    { name: 'discounts', label: 'Discounts', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
    { name: 'returns', label: 'Returns refunded', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
    { name: 'cogs', label: 'Cost of goods sold', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
    { name: 'fulfilment', label: 'Fulfilment and shipping', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
    { name: 'channel_fees', label: 'Marketplace and payment fees', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
  ],
};

/**
 * E-commerce and DTC (T-164): the stock report — units on hand by SKU and location at a snapshot date,
 * with the unit cost and the date the stock was received. Inventory ageing is computed from it.
 */
export const ECOMMERCE_INVENTORY: TargetDefinition = {
  target: 'ECOMMERCE_INVENTORY',
  label: 'Stock report',
  fileName: 'inventory.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'ecommerce.stock_lot',
  recordIdField: 'sku',
  recordIdFields: ['sku', 'location', 'received_on'],
  observedAtFields: [],
  fields: [
    { name: 'sku', label: 'SKU', kind: 'text', required: true, hint: 'The stock-keeping unit code.' },
    { name: 'location', label: 'Location', kind: 'text', required: false, hint: 'The warehouse or fulfilment centre.' },
    { name: 'units', label: 'Units on hand', kind: 'decimal', required: true, hint: 'A count.' },
    { name: 'unit_cost', label: 'Unit cost', kind: 'money', required: true, hint: `Landed cost per unit. ${IN_BASE_CURRENCY}` },
    { name: 'received_on', label: 'Received on', kind: 'date', required: true, hint: 'When this stock was received, YYYY-MM-DD.' },
    { name: 'as_of', label: 'Report date', kind: 'date', required: true, hint: 'The date the stock report was taken, YYYY-MM-DD.' },
  ],
};

/** Commercial property (T-066): leases by suite with expiry, base and market rent — tenants are businesses. */
export const CRE_RENT_ROLL: TargetDefinition = {
  target: 'CRE_RENT_ROLL',
  label: 'Commercial rent roll',
  fileName: 'rent-roll.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'cre.lease',
  recordIdField: 'suite',
  observedAtFields: [],
  fields: [
    { name: 'tenant', label: 'Tenant', kind: 'text', required: true, hint: 'The tenant business.' },
    { name: 'suite', label: 'Suite', kind: 'text', required: true, hint: 'Suite or unit.' },
    { name: 'sqft', label: 'Square feet', kind: 'decimal', required: false, hint: 'Leased area.' },
    { name: 'lease_start', label: 'Lease start', kind: 'date', required: false, hint: 'Commencement date.' },
    { name: 'lease_end', label: 'Lease end', kind: 'date', required: true, hint: 'Expiry date, before any option to renew.' },
    { name: 'monthly_base_rent', label: 'Monthly base rent', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'monthly_market_rent', label: 'Monthly market rent', kind: 'money', required: true, hint: `The appraiser's or broker's market rent for the suite. ${IN_BASE_CURRENCY}` },
  ],
};

/** Commercial property (T-066): common-area-maintenance expenses against recoveries, by year and category. */
export const CRE_CAM_RECONCILIATION: TargetDefinition = {
  target: 'CRE_CAM_RECONCILIATION',
  label: 'CAM reconciliation',
  fileName: 'cam-reconciliation.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'cre.cam_category',
  recordIdField: 'year',
  recordIdFields: ['year', 'category'],
  observedAtFields: [],
  fields: [
    { name: 'year', label: 'Year', kind: 'text', required: true, hint: 'Reconciliation year, YYYY.' },
    { name: 'category', label: 'Category', kind: 'text', required: true, hint: 'e.g. Insurance, Security.' },
    { name: 'expenses', label: 'Expenses', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'recoveries', label: 'Recoveries', kind: 'money', required: true, hint: `Billed back to tenants. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Commercial property (T-165): the seller's capital expenditure schedule, one row per item — the building element
 * it addresses, the amount and whether it is committed or planned. Read against the condition reports and, for
 * committed lines, into the obligations the buyer inherits.
 */
export const CRE_CAPEX_SCHEDULE: TargetDefinition = {
  target: 'CRE_CAPEX_SCHEDULE',
  label: 'Capex schedule',
  fileName: 'capex-schedule.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'cre.capex_item',
  recordIdField: 'item',
  recordIdFields: ['year', 'item'],
  observedAtFields: [],
  fields: [
    { name: 'year', label: 'Year', kind: 'text', required: true, hint: 'YYYY, the year the work is scheduled.' },
    { name: 'item', label: 'Item', kind: 'text', required: true, hint: 'What the work is, e.g. Rooftop HVAC unit replacement.' },
    { name: 'category', label: 'Building element', kind: 'code', required: true, hint: 'roof, hvac, paving, elevators, envelope, fire, electrical, plumbing, structure or other.' },
    { name: 'amount', label: 'Amount', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'status', label: 'Status', kind: 'code', required: false, hint: 'committed (contracted or under way) or planned.' },
  ],
};

/**
 * Commercial property (T-184c): the seller's occupancy history by month, the five years a buyer reads beside the
 * P&L. Square feet and rent for the whole property; tenants are businesses and are not named here.
 */
export const CRE_OCCUPANCY_HISTORY: TargetDefinition = {
  target: 'CRE_OCCUPANCY_HISTORY',
  label: 'Occupancy history',
  fileName: 'occupancy-history.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'cre.occupancy_month',
  recordIdField: 'month',
  recordIdFields: ['month'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'rentable_sqft', label: 'Rentable sq ft', kind: 'decimal', required: true, hint: 'Rentable square feet in the property that month.' },
    { name: 'leased_sqft', label: 'Leased sq ft', kind: 'decimal', required: true, hint: 'Square feet under a lease that month.' },
    { name: 'base_rent', label: 'Base rent billed', kind: 'money', required: false, hint: `Base rent billed for the month, every tenant. ${IN_BASE_CURRENCY}` },
    { name: 'expired_sqft', label: 'Sq ft expired', kind: 'decimal', required: false, hint: 'Square feet whose leases expired in the month (0 when none).' },
  ],
};

/** Hotels (T-067): monthly operating history from the property-management system — no guest data. */
export const HOTELS_OPERATING_HISTORY: TargetDefinition = {
  target: 'HOTELS_OPERATING_HISTORY',
  label: 'Operating history',
  fileName: 'operating-history.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hotels.operating_month',
  recordIdField: 'month',
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'rooms_available', label: 'Rooms available', kind: 'decimal', required: true, hint: 'Room-nights available.' },
    { name: 'rooms_sold', label: 'Rooms sold', kind: 'decimal', required: true, hint: 'Room-nights sold.' },
    { name: 'adr', label: 'ADR', kind: 'money', required: true, hint: `Average daily rate. ${IN_BASE_CURRENCY}` },
    { name: 'revpar', label: 'RevPAR', kind: 'money', required: true, hint: `Revenue per available room. ${IN_BASE_CURRENCY}` },
    { name: 'room_revenue', label: 'Room revenue', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'fb_revenue', label: 'F&B revenue', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
    { name: 'gross_operating_profit', label: 'Gross operating profit', kind: 'money', required: false, hint: IN_BASE_CURRENCY },
  ],
};

/** Hotels (T-067): an STR-style benchmark of the hotel against its competitive set. */
export const HOTELS_STR_BENCHMARK: TargetDefinition = {
  target: 'HOTELS_STR_BENCHMARK',
  label: 'STR benchmark',
  fileName: 'str-benchmark.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hotels.benchmark_month',
  recordIdField: 'month',
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'occupancy', label: 'Occupancy', kind: 'decimal', required: true, hint: 'A fraction, e.g. 0.734.' },
    { name: 'adr', label: 'ADR', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'revpar', label: 'RevPAR', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'comp_set_revpar', label: 'Competitive-set RevPAR', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/**
 * Hotels (T-166): the franchise and management agreements register — one row per agreement, its term, fees
 * and the penalty for leaving early. The agreements themselves are documents; a sentence in one that names the
 * agreement and its expiry governs over the register.
 */
export const HOTELS_AGREEMENTS: TargetDefinition = {
  target: 'HOTELS_AGREEMENTS',
  label: 'Franchise and management agreements',
  fileName: 'agreements-register.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hotels.agreement',
  recordIdField: 'agreement_id',
  observedAtFields: [],
  fields: [
    { name: 'agreement_id', label: 'Agreement', kind: 'text', required: true, hint: 'The agreement’s own reference, e.g. MER-2009.' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'franchise or management.' },
    { name: 'counterparty', label: 'Counterparty', kind: 'text', required: true, hint: 'The brand (franchisor) or the operator.' },
    { name: 'effective_on', label: 'Effective on', kind: 'text', required: false, hint: 'YYYY-MM-DD.' },
    { name: 'expires_on', label: 'Expires on', kind: 'text', required: false, hint: 'YYYY-MM-DD, as the register records it.' },
    { name: 'fee_rate', label: 'Fee rate', kind: 'decimal', required: false, hint: 'A fraction: the royalty on rooms revenue, or the base management fee on total revenue.' },
    { name: 'other_fee_rate', label: 'Other fee rate', kind: 'decimal', required: false, hint: 'A fraction: brand marketing and reservation fees, or the incentive fee on gross operating profit.' },
    { name: 'termination_fee', label: 'Early-termination penalty', kind: 'money', required: false, hint: `Liquidated damages or a termination fee, where the register states one. ${IN_BASE_CURRENCY}` },
  ],
};

/** Hotels (T-166): the brand's property improvement plan, one row per item, its estimated cost and due date. */
export const HOTELS_PIP_SCHEDULE: TargetDefinition = {
  target: 'HOTELS_PIP_SCHEDULE',
  label: 'Property improvement plan (PIP) items',
  fileName: 'pip-schedule.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hotels.pip_item',
  recordIdField: 'item_id',
  observedAtFields: [],
  fields: [
    { name: 'item_id', label: 'Item', kind: 'text', required: true, hint: 'The PIP item’s reference, e.g. PIP-01.' },
    { name: 'area', label: 'Area', kind: 'text', required: false, hint: 'Guestrooms, public areas, exterior…' },
    { name: 'description', label: 'Description', kind: 'text', required: false, hint: 'What the brand requires.' },
    { name: 'estimated_cost', label: 'Estimated cost', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'due_on', label: 'Due on', kind: 'text', required: true, hint: 'YYYY-MM-DD, the date the brand requires the work done.' },
  ],
};

/** Hotels (T-166): the owner's capital expenditure budget, one line per item, naming the PIP item it funds. */
export const HOTELS_CAPEX_BUDGET: TargetDefinition = {
  target: 'HOTELS_CAPEX_BUDGET',
  label: 'Capital expenditure budget',
  fileName: 'capex-budget.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hotels.capex_line',
  recordIdField: 'line',
  recordIdFields: ['fiscal_year', 'line'],
  observedAtFields: [],
  fields: [
    { name: 'fiscal_year', label: 'Fiscal year', kind: 'text', required: true, hint: 'YYYY.' },
    { name: 'line', label: 'Line', kind: 'text', required: true, hint: 'What the budget line pays for.' },
    { name: 'pip_ref', label: 'PIP item', kind: 'text', required: false, hint: 'The PIP item the line funds, e.g. PIP-02; blank when it funds none.' },
    { name: 'amount', label: 'Amount', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/** Small clinics (T-068): visits and revenue by month, site and pseudonymous provider — never patients. */
export const CLINICS_PATIENT_VOLUME: TargetDefinition = {
  target: 'CLINICS_PATIENT_VOLUME',
  label: 'Patient volume',
  fileName: 'patient-volume.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'clinics.volume_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'site', 'provider_ref'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'site', label: 'Site', kind: 'text', required: true, hint: 'Clinic site.' },
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as P07 — never a name or licence number.' },
    { name: 'visits', label: 'Visits', kind: 'decimal', required: true, hint: 'Visits in the month (a count; no patient detail).' },
    { name: 'revenue', label: 'Revenue', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/** Small clinics (T-068): clinical equipment with acquisition date and useful life. */
export const CLINICS_EQUIPMENT: TargetDefinition = {
  target: 'CLINICS_EQUIPMENT',
  label: 'Equipment schedule',
  fileName: 'equipment-schedule.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'clinics.equipment',
  recordIdField: 'asset',
  recordIdFields: ['asset', 'site'],
  observedAtFields: [],
  fields: [
    { name: 'asset', label: 'Asset', kind: 'text', required: true, hint: 'e.g. Panoramic X-ray unit.' },
    { name: 'site', label: 'Site', kind: 'text', required: true, hint: 'Where it is installed.' },
    { name: 'acquired', label: 'Acquired', kind: 'date', required: true, hint: 'Acquisition or installation date.' },
    { name: 'useful_life_years', label: 'Useful life (years)', kind: 'decimal', required: true, hint: 'The manufacturer’s or the accounting useful life.' },
    { name: 'status', label: 'Status', kind: 'text', required: false, hint: 'e.g. in service.' },
  ],
};

/** Small clinics (T-068): share of visits coded at the highest complexity, by quarter, against policy. */
export const CLINICS_CODING_SUMMARY: TargetDefinition = {
  target: 'CLINICS_CODING_SUMMARY',
  label: 'Coding summary',
  fileName: 'coding-summary.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'clinics.coding_quarter',
  recordIdField: 'quarter',
  observedAtFields: [],
  fields: [
    { name: 'quarter', label: 'Quarter', kind: 'text', required: true, hint: 'e.g. 2026-Q3.' },
    { name: 'high_complexity_share', label: 'High-complexity share', kind: 'decimal', required: true, hint: 'A fraction of visits, e.g. 0.36.' },
    { name: 'policy_benchmark', label: 'Policy benchmark', kind: 'decimal', required: true, hint: 'The share the coding policy expects, e.g. 0.15.' },
  ],
};

/**
 * Small clinics (T-161): collections and direct costs by month, service line and pseudonymous provider,
 * from the schedule and billing exports — the owner-operator's share and each line's margin are
 * recomputed from it. Providers never by name (rule 7); the figures stay in deterministic code.
 */
export const CLINICS_SERVICE_LINES: TargetDefinition = {
  target: 'CLINICS_SERVICE_LINES',
  label: 'Service lines by provider',
  fileName: 'service-lines.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'clinics.service_line_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'service_line', 'provider_ref'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'service_line', label: 'Service line', kind: 'text', required: true, hint: 'e.g. Implants, Hygiene, Physiotherapy.' },
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as P01 — never a name or licence number.' },
    { name: 'visits', label: 'Visits', kind: 'decimal', required: true, hint: 'Visits in the month (a count; no patient detail).' },
    { name: 'collected', label: 'Collected', kind: 'money', required: true, hint: `Cash collected on those visits. ${IN_BASE_CURRENCY}` },
    { name: 'direct_cost', label: 'Direct cost', kind: 'money', required: false, hint: `Supplies, lab fees and other costs of those visits, before overheads. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Small clinics (T-161): visits by referral source and month, from the schedule export. Sources are
 * organisations or channels (a hospital, a physician group, a plan, walk-in); a referring clinician
 * appears only by pseudonymous reference.
 */
export const CLINICS_REFERRALS: TargetDefinition = {
  target: 'CLINICS_REFERRALS',
  label: 'Visits by referral source',
  fileName: 'referrals.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'clinics.referral_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'referral_source'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'referral_source', label: 'Referral source', kind: 'text', required: true, hint: 'The referring organisation or channel; never a patient.' },
    { name: 'source_type', label: 'Source type', kind: 'text', required: false, hint: 'e.g. hospital, physician group, plan, self-referral.' },
    { name: 'visits', label: 'Visits', kind: 'decimal', required: true, hint: 'Visits in the month from this source (a count).' },
    { name: 'new_patients', label: 'New patients', kind: 'decimal', required: false, hint: 'Of those, first visits (a count).' },
  ],
};

/**
 * The dental practice variant of small clinics (T-210): gross production by month, site and pseudonymous
 * provider, with the provider's role — the owner dentist, associates and hygiene are split from it, and
 * production per clinical day and per operatory recomputed. Never a name, a licence number or pay (rule 7).
 */
export const DENTAL_PRODUCTION: TargetDefinition = {
  target: 'DENTAL_PRODUCTION',
  label: 'Dental production by provider',
  fileName: 'dental-production.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'dental.production_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'site', 'provider_ref'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'site', label: 'Site', kind: 'text', required: true, hint: 'The practice location.' },
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as D-02 or H-05 — never a name or licence number.' },
    { name: 'provider_role', label: 'Role', kind: 'code', required: true, hint: 'owner (a selling or owner dentist), associate (an employed or contracted dentist) or hygienist.' },
    { name: 'gross_production', label: 'Gross production', kind: 'money', required: true, hint: `Procedures completed in the month at the practice’s full fee, before PPO write-offs and adjustments. ${IN_BASE_CURRENCY}` },
    { name: 'clinical_days', label: 'Clinical days', kind: 'decimal', required: false, hint: 'Days the provider saw patients in the month (a count).' },
  ],
};

/**
 * Dental (T-210): production, adjustments and collections by month and payer — the PPO economics. The
 * write-off rate (adjustments ÷ gross production), the collection ratio and the payer mix across PPO plans,
 * fee-for-service and Medicaid are recomputed from it. Payers and plans, never patients.
 */
export const DENTAL_COLLECTIONS: TargetDefinition = {
  target: 'DENTAL_COLLECTIONS',
  label: 'Dental collections by payer',
  fileName: 'dental-collections.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'dental.collections_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'payer'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'payer', label: 'Payer or plan', kind: 'text', required: true, hint: 'The PPO plan whose fee schedule applies, the Medicaid programme, or "Fee for service"; never a patient.' },
    { name: 'payer_class', label: 'Payer class', kind: 'code', required: true, hint: 'ppo, fee_for_service, medicaid or other.' },
    { name: 'gross_production', label: 'Gross production', kind: 'money', required: true, hint: `Production billed to this payer at the practice’s full fee. ${IN_BASE_CURRENCY}` },
    { name: 'adjustments', label: 'Adjustments and write-offs', kind: 'money', required: true, hint: `Contractual write-offs to the plan’s fee schedule and other adjustments, as a positive amount. ${IN_BASE_CURRENCY}` },
    { name: 'collected', label: 'Collected', kind: 'money', required: true, hint: `Cash collected from the payer and its patients in the month. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Dental (T-210): the patient base by month and site, as the practice-management system reports it —
 * active patients (seen within 18 months), new patients, hygiene recall and reappointment, and the
 * operatories in use. Counts only; no patient detail.
 */
export const DENTAL_PATIENT_BASE: TargetDefinition = {
  target: 'DENTAL_PATIENT_BASE',
  label: 'Patient base and hygiene recall',
  fileName: 'dental-patient-base.csv',
  people: 'AGGREGATE',
  refusesPeopleColumns: true,
  evidenceType: 'dental.patient_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'site'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'site', label: 'Site', kind: 'text', required: true, hint: 'The practice location.' },
    { name: 'active_patients', label: 'Active patients', kind: 'decimal', required: true, hint: 'Patients seen within the last 18 months, at month end (a count).' },
    { name: 'new_patients', label: 'New patients', kind: 'decimal', required: false, hint: 'First visits in the month (a count).' },
    { name: 'recall_due', label: 'Hygiene recalls due', kind: 'decimal', required: false, hint: 'Patients due a hygiene recall in the month (a count).' },
    { name: 'recall_kept', label: 'Hygiene recalls kept', kind: 'decimal', required: false, hint: 'Of those, recalls seen in the month (a count).' },
    { name: 'hygiene_visits', label: 'Hygiene visits', kind: 'decimal', required: false, hint: 'Hygiene appointments completed in the month (a count).' },
    { name: 'reappointed', label: 'Reappointed', kind: 'decimal', required: false, hint: 'Of those, patients who left with their next hygiene appointment booked (a count).' },
    { name: 'operatories', label: 'Operatories', kind: 'decimal', required: false, hint: 'Operatories (treatment rooms) in use at the site (a count).' },
  ],
};

/**
 * Dental (T-210): the associate register — each dentist and hygienist by pseudonymous reference, when they
 * started, and what retains them (an employment agreement, equity, an earnout, a non-compete), with its end
 * date. The instruments' pay terms are never part of it (rule 7).
 */
export const DENTAL_ASSOCIATES: TargetDefinition = {
  target: 'DENTAL_ASSOCIATES',
  label: 'Associate register',
  fileName: 'dental-associates.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'dental.associate',
  recordIdField: 'provider_ref',
  observedAtFields: [],
  fields: [
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'The production export’s pseudonymous reference such as D-02.' },
    { name: 'provider_role', label: 'Role', kind: 'code', required: true, hint: 'owner, associate or hygienist.' },
    { name: 'site', label: 'Site', kind: 'text', required: false, hint: 'The location they mostly work from.' },
    { name: 'started_on', label: 'Started', kind: 'date', required: false, hint: 'When they joined the practice.' },
    { name: 'retention_instrument', label: 'Retention instrument', kind: 'code', required: false, hint: 'none, employment_agreement, equity, earnout, non_compete or retention_agreement. Several: separate with a semicolon. Not the pay terms.' },
    { name: 'instrument_ends_on', label: 'Instrument ends', kind: 'date', required: false, hint: 'When the retention instrument ends or can be terminated without cause; blank when it does not.' },
  ],
};

/**
 * Dental (T-210): each dentist's malpractice cover and state dental board standing, by pseudonymous
 * reference, as the board's public lookup and the carrier's certificate record them. The board's action
 * itself is read only as recorded (none, public action, pending), never assessed.
 */
export const DENTAL_COMPLIANCE: TargetDefinition = {
  target: 'DENTAL_COMPLIANCE',
  label: 'Malpractice cover and board standing',
  fileName: 'dental-compliance.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'dental.dentist_compliance',
  recordIdField: 'provider_ref',
  observedAtFields: [],
  fields: [
    { name: 'provider_ref', label: 'Provider reference', kind: 'text', required: true, hint: 'The production export’s pseudonymous reference such as D-02.' },
    { name: 'state', label: 'State', kind: 'text', required: true, hint: 'The state whose dental board licenses them.' },
    { name: 'malpractice_cover', label: 'Malpractice cover', kind: 'code', required: true, hint: 'yes or no, as the carrier’s certificate records it.' },
    { name: 'malpractice_ends_on', label: 'Cover ends', kind: 'date', required: false, hint: 'The policy period’s end date on the certificate.' },
    { name: 'board_actions', label: 'Board actions', kind: 'code', required: true, hint: 'none, public_action or pending, as the state dental board’s public lookup records it.' },
    { name: 'board_checked_on', label: 'Board checked', kind: 'date', required: false, hint: 'When the board’s lookup was read.' },
  ],
};

/**
 * Two-entity structure evidence (T-210; written for any pack whose buyer cannot own the licensed practice —
 * a DSO beside a dentist-owned practice, an MSO beside a lawyer-owned firm). One row per item: an asset, a
 * contract, staff, a lease, a payer contract, an economic flow or the services agreement between the two
 * entities, and which side holds it. What the law requires is never inferred: it is the ownership regime's
 * register, as counsel states it.
 */
export const STRUCTURE_REGISTER: TargetDefinition = {
  target: 'STRUCTURE_REGISTER',
  label: 'Structure register (management and licensed entities)',
  fileName: 'structure-register.csv',
  people: 'AGGREGATE',
  refusesPeopleColumns: true,
  evidenceType: 'structure.item',
  recordIdField: 'item_ref',
  observedAtFields: [],
  fields: [
    { name: 'item_ref', label: 'Item reference', kind: 'text', required: true, hint: 'The register’s own reference such as S-014.' },
    { name: 'item', label: 'Item', kind: 'text', required: true, hint: 'What it is, e.g. "Patient records", "Lease, 12 Harbour Street", "Dental services agreement".' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'asset, contract, lease, payer_contract, clinical_staff, non_clinical_staff, patient_records, clinical_decisions, economics, ownership or services_agreement; for a law firm also legal_fees, lawyer_staff, nonlawyer_staff, client_trust_account, client_files or technology.' },
    { name: 'held_by', label: 'Held by', kind: 'code', required: true, hint: 'management (the buyer-owned services company, a DSO or MSO) or licensed (the practice owned by licensed professionals).' },
    { name: 'state', label: 'State', kind: 'text', required: true, hint: 'The state it sits in, as the ownership regime register names it.' },
    { name: 'fee_basis', label: 'Fee basis', kind: 'code', required: false, hint: 'For the services agreement: fixed, cost_plus, percent_of_collections or percent_of_profit.' },
    { name: 'term_ends_on', label: 'Term ends', kind: 'date', required: false, hint: 'For an agreement: when its term ends.' },
    { name: 'annual_amount', label: 'Annual amount', kind: 'money', required: false, hint: `Revenue or cost a year, where the item has one. ${IN_BASE_CURRENCY}` },
    { name: 'headcount', label: 'Headcount', kind: 'decimal', required: false, hint: 'For a staff group: how many (a count, never names).' },
    { name: 'notes', label: 'Notes', kind: 'text', required: false, hint: 'Where it is recorded, e.g. "Services agreement §4.2".' },
  ],
};

/**
 * Two-entity structure evidence (T-210): the ownership regime per state, as counsel's memo states it —
 * whether lay ownership of the practice is permitted, which kinds of item must sit with the licensed entity,
 * and whether fee splitting is restricted. Pactlab never decides what a state's law is; it reads this
 * register, cites it, and asks for it when a state has none.
 */
export const STRUCTURE_OWNERSHIP_REGIME: TargetDefinition = {
  target: 'STRUCTURE_OWNERSHIP_REGIME',
  label: 'Ownership regime by state',
  fileName: 'ownership-regime.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'structure.regime',
  recordIdField: 'state',
  observedAtFields: [],
  fields: [
    { name: 'state', label: 'State', kind: 'text', required: true, hint: 'As the structure register names it.' },
    { name: 'regulator', label: 'Regulator', kind: 'text', required: true, hint: 'e.g. the state dental board, or the state bar.' },
    { name: 'lay_ownership', label: 'Lay ownership', kind: 'code', required: true, hint: 'prohibited, restricted or permitted, as counsel states it.' },
    { name: 'licensed_only', label: 'Must sit with the licensed entity', kind: 'text', required: false, hint: 'The kinds (as in the structure register) counsel says only the licensed entity may hold, separated by semicolons, e.g. "patient_records; clinical_decisions; clinical_staff".' },
    { name: 'fee_splitting', label: 'Fee splitting', kind: 'code', required: false, hint: 'prohibited, restricted or permitted: whether a fee measured on the practice’s collections or profit is allowed, as counsel states it.' },
    { name: 'source', label: 'Source', kind: 'text', required: true, hint: 'Counsel’s memo and section, e.g. "Regulatory memo §3.1". Pactlab never fills this in.' },
  ],
};

/** Hospitals (T-069): admissions, patient days and average daily census by month and service line — aggregates. */
export const HOSPITALS_CENSUS: TargetDefinition = {
  target: 'HOSPITALS_CENSUS',
  label: 'Census',
  fileName: 'census.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hospitals.census_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'service_line'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'service_line', label: 'Service line', kind: 'text', required: true, hint: 'e.g. Cardiology.' },
    { name: 'admissions', label: 'Admissions', kind: 'decimal', required: true, hint: 'A count; no patient detail.' },
    { name: 'patient_days', label: 'Patient days', kind: 'decimal', required: true, hint: 'Inpatient days in the month.' },
    { name: 'average_daily_census', label: 'Average daily census', kind: 'decimal', required: false, hint: 'Patient days ÷ days in the month.' },
  ],
};

/** Hospitals (T-069): gross charges and net revenue by month and payer. */
export const HOSPITALS_PAYER_MIX: TargetDefinition = {
  target: 'HOSPITALS_PAYER_MIX',
  label: 'Payer mix',
  fileName: 'payer-mix.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hospitals.payer_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'payer'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'payer', label: 'Payer', kind: 'text', required: true, hint: 'Payer or programme; never a patient.' },
    { name: 'gross_charges', label: 'Gross charges', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
    { name: 'net_revenue', label: 'Net revenue', kind: 'money', required: true, hint: `After contractual allowances. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Hospitals (T-162): the statistics and costs of each filed cost report, one row per fiscal year — beds,
 * bed days available, patient days in total and by programme, total costs and net patient revenue, as the
 * report's worksheets state them. Aggregates only; never a patient.
 */
export const HOSPITALS_COST_REPORT: TargetDefinition = {
  target: 'HOSPITALS_COST_REPORT',
  label: 'Filed cost reports',
  fileName: 'cost-reports.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hospitals.cost_report_year',
  recordIdField: 'fiscal_year',
  observedAtFields: [],
  fields: [
    { name: 'fiscal_year', label: 'Fiscal year', kind: 'text', required: true, hint: 'YYYY, the year the report’s period ends in.' },
    { name: 'period_end', label: 'Period end', kind: 'date', required: false, hint: 'The last day of the reporting period.' },
    { name: 'beds', label: 'Beds', kind: 'decimal', required: false, hint: 'Licensed or available beds as the report states them.' },
    { name: 'bed_days_available', label: 'Bed days available', kind: 'decimal', required: true, hint: 'Beds × days in the period, from the statistics worksheet.' },
    { name: 'patient_days', label: 'Patient days', kind: 'decimal', required: true, hint: 'Inpatient days, every payer.' },
    { name: 'medicare_days', label: 'Medicare days', kind: 'decimal', required: false, hint: 'Of those, Medicare (or the national programme’s) days.' },
    { name: 'medicaid_days', label: 'Medicaid days', kind: 'decimal', required: false, hint: 'Of those, Medicaid (or the state programme’s) days.' },
    { name: 'total_costs', label: 'Total costs', kind: 'money', required: false, hint: `Total operating costs as filed. ${IN_BASE_CURRENCY}` },
    { name: 'net_patient_revenue', label: 'Net patient revenue', kind: 'money', required: false, hint: `As filed. ${IN_BASE_CURRENCY}` },
  ],
};

/** Hospitals (T-162): capital expenditure by fiscal year and category, from the fixed-asset register or cash-flow statement. */
export const HOSPITALS_CAPEX: TargetDefinition = {
  target: 'HOSPITALS_CAPEX',
  label: 'Capital expenditure by year',
  fileName: 'hospital-capex.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'hospitals.capex_year',
  recordIdField: 'fiscal_year',
  recordIdFields: ['fiscal_year', 'category'],
  observedAtFields: [],
  fields: [
    { name: 'fiscal_year', label: 'Fiscal year', kind: 'text', required: true, hint: 'YYYY, the same years as the P&L.' },
    { name: 'category', label: 'Category', kind: 'code', required: true, hint: 'buildings, medical_equipment, it, regulatory or other.' },
    { name: 'amount', label: 'Capital expenditure', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/**
 * Venture Raise (T-083): the cap table in a Carta/Pulley-like export shape,
 * one row per security. Holders are pseudonymous references and a holder
 * type — never names (rule 7).
 */
export const VENTURE_CAP_TABLE: TargetDefinition = {
  target: 'VENTURE_CAP_TABLE',
  label: 'Cap table',
  fileName: 'cap-table.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'venture.cap_table_row',
  recordIdField: 'security_id',
  observedAtFields: [],
  fields: [
    { name: 'security_id', label: 'Security id', kind: 'text', required: true, hint: 'The certificate, grant or instrument id, e.g. CS-1 or SAFE-2.' },
    { name: 'holder_ref', label: 'Holder reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as F-1 or E-07 — never a name.' },
    { name: 'holder_type', label: 'Holder type', kind: 'code', required: true, hint: 'founder, employee, advisor, investor or pool.' },
    { name: 'instrument', label: 'Instrument', kind: 'code', required: true, hint: 'common, preferred, option, pool_unallocated, safe or note.' },
    { name: 'shares', label: 'Shares', kind: 'decimal', required: false, hint: 'Shares or options; empty for SAFEs and notes before they convert.' },
    { name: 'principal', label: 'Principal', kind: 'money', required: false, hint: `Amount invested on a SAFE or note. ${IN_BASE_CURRENCY}` },
    { name: 'valuation_cap', label: 'Valuation cap', kind: 'money', required: false, hint: `Post-money cap of a SAFE or note. ${IN_BASE_CURRENCY}` },
    { name: 'discount_pct', label: 'Discount (%)', kind: 'decimal', required: false, hint: 'Discount to the round price, in percent (e.g. 20).' },
    { name: 'mfn', label: 'Most-favoured-nation', kind: 'code', required: false, hint: 'yes when the SAFE takes better terms given later.' },
    { name: 'pro_rata', label: 'Pro-rata right', kind: 'code', required: false, hint: 'yes or no.' },
    { name: 'vesting', label: 'Subject to vesting', kind: 'code', required: false, hint: 'yes for founder or employee stock that vests.' },
    { name: 'issued_on', label: 'Issued on', kind: 'date', required: false, hint: 'Issue or signing date.' },
  ],
};

/** Venture Raise (T-083): cash and net burn by month, for runway. */
export const VENTURE_FINANCIALS: TargetDefinition = {
  target: 'VENTURE_FINANCIALS',
  label: 'Monthly financials',
  fileName: 'monthly-financials.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'venture.financials_month',
  recordIdField: 'month',
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'cash_balance', label: 'Cash balance', kind: 'money', required: true, hint: `Bank balance at month end. ${IN_BASE_CURRENCY}` },
    { name: 'net_burn', label: 'Net burn', kind: 'money', required: true, hint: `Cash out minus cash in for the month (positive when burning). ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Music rights (T-140): the works and rights register. One row per work (a composition) or
 * recording (a master), with its identifiers and the year it was released. Writers are never
 * named here: splits carry pseudonymous writer references.
 */
export const MUSIC_WORKS: TargetDefinition = {
  target: 'MUSIC_WORKS',
  label: 'Works register',
  fileName: 'works-register.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'music.work',
  recordIdField: 'work_id',
  observedAtFields: [],
  fields: [
    { name: 'work_id', label: 'Work id', kind: 'text', required: true, hint: 'The catalog\'s own id for the work or recording, e.g. W-0042.' },
    { name: 'title', label: 'Title', kind: 'text', required: true, hint: 'The work\'s title as registered.' },
    { name: 'work_type', label: 'Work type', kind: 'code', required: true, hint: 'composition (publishing) or recording (master).' },
    { name: 'iswc', label: 'ISWC', kind: 'text', required: false, hint: 'International Standard Musical Work Code, for compositions.' },
    { name: 'isrc', label: 'ISRC', kind: 'text', required: false, hint: 'International Standard Recording Code, for recordings.' },
    { name: 'pro', label: 'PRO', kind: 'text', required: false, hint: 'Performing rights organisation the work is registered with, e.g. ASCAP, BMI, PRS.' },
    { name: 'publisher', label: 'Publisher or label', kind: 'text', required: false, hint: 'Who publishes the composition or releases the recording.' },
    { name: 'release_year', label: 'Release year', kind: 'decimal', required: true, hint: 'Year the work was first released; the catalog-age bands read it.' },
    { name: 'us_work', label: 'US work', kind: 'code', required: true, hint: 'yes when the grant is governed by US copyright law (termination rights apply), otherwise no.' },
  ],
};

/** Music rights (T-140): each writer's share of a work, from the split sheet or as a statement pays it. */
export const MUSIC_SPLITS: TargetDefinition = {
  target: 'MUSIC_SPLITS',
  label: 'Writer splits',
  fileName: 'writer-splits.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'music.split',
  recordIdField: 'split_id',
  observedAtFields: [],
  fields: [
    { name: 'split_id', label: 'Split id', kind: 'text', required: true, hint: 'Unique id of the split line.' },
    { name: 'work_id', label: 'Work id', kind: 'text', required: true, hint: 'The work, as in the works register.' },
    { name: 'writer_ref', label: 'Writer reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as WR-014 — never a name or IPI number.' },
    { name: 'share_pct', label: 'Share (%)', kind: 'decimal', required: true, hint: 'The writer\'s share of the work, in percent.' },
    { name: 'source', label: 'Source', kind: 'code', required: true, hint: 'split_sheet (as signed) or statement (as the royalty statement pays it).' },
  ],
};

/**
 * Music rights (T-140): the chain of title — every registration, assignment, licence and
 * administration grant behind a work, with the dates the termination windows run from.
 */
export const MUSIC_TITLE_CHAIN: TargetDefinition = {
  target: 'MUSIC_TITLE_CHAIN',
  label: 'Chain of title',
  fileName: 'chain-of-title.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'music.grant',
  recordIdField: 'grant_id',
  observedAtFields: ['executed_on'],
  fields: [
    { name: 'grant_id', label: 'Grant id', kind: 'text', required: true, hint: 'Unique id of the registration or agreement line.' },
    { name: 'work_id', label: 'Work id', kind: 'text', required: true, hint: 'The work, as in the works register.' },
    { name: 'grant_type', label: 'Grant type', kind: 'code', required: true, hint: 'registration, assignment, license, administration or work_for_hire.' },
    { name: 'executed_on', label: 'Executed on', kind: 'date', required: false, hint: 'When the grant was signed (or the registration\'s effective date).' },
    { name: 'publication_date', label: 'Publication date', kind: 'date', required: false, hint: 'When the grant covers publication: the work\'s first publication under it.' },
    { name: 'copyright_secured_on', label: 'Copyright secured on', kind: 'date', required: false, hint: 'For works from before 1978: when copyright was first secured.' },
    { name: 'grantor_ref', label: 'Grantor reference', kind: 'text', required: false, hint: 'A pseudonymous reference to the author or prior owner, e.g. WR-014.' },
    { name: 'reference', label: 'Reference', kind: 'text', required: false, hint: 'Registration number or agreement reference.' },
  ],
};

/** Music rights (T-140): royalty statement lines — income by work, period and source. Absent periods stay absent. */
export const MUSIC_ROYALTY_STATEMENTS: TargetDefinition = {
  target: 'MUSIC_ROYALTY_STATEMENTS',
  label: 'Royalty statements',
  fileName: 'royalty-statements.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'music.royalty_line',
  recordIdField: 'line_id',
  observedAtFields: ['period_end'],
  fields: [
    { name: 'line_id', label: 'Line id', kind: 'text', required: true, hint: 'Unique id of the statement line.' },
    { name: 'period_end', label: 'Period end', kind: 'date', required: true, hint: 'Last day of the statement period.' },
    { name: 'work_id', label: 'Work id', kind: 'text', required: true, hint: 'The work, as in the works register.' },
    { name: 'income_source', label: 'Income source', kind: 'code', required: true, hint: 'performance, mechanical, sync, neighbouring or streaming.' },
    { name: 'payer', label: 'Payer', kind: 'text', required: false, hint: 'The society, administrator, label or licensee that paid.' },
    { name: 'amount', label: 'Net amount', kind: 'money', required: true, hint: `Net to the catalog owner (net publisher's share or net label share). ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Energy generation & rights (T-142): the plant register — one row per power plant, with its
 * capacity, fuel, age, capacity factor and power purchase agreement. Counterparties are businesses.
 */
export const ENERGY_PLANTS: TargetDefinition = {
  target: 'ENERGY_PLANTS',
  label: 'Plant register',
  fileName: 'plant-register.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'energy.plant',
  recordIdField: 'plant_id',
  observedAtFields: [],
  fields: [
    { name: 'plant_id', label: 'Plant id', kind: 'text', required: true, hint: 'The seller\'s own id for the plant, e.g. PL-001.' },
    { name: 'name', label: 'Plant name', kind: 'text', required: true, hint: 'The plant\'s name as the permits and agreements write it.' },
    { name: 'fuel', label: 'Fuel', kind: 'code', required: true, hint: 'coal, gas, wind, solar, hydro, storage or other.' },
    { name: 'capacity_mw', label: 'Net capacity (MW)', kind: 'decimal', required: true, hint: 'Net summer capacity in megawatts.' },
    { name: 'commissioned_year', label: 'Commissioned', kind: 'decimal', required: true, hint: 'Year the plant entered commercial operation.' },
    { name: 'capacity_factor_pct', label: 'Capacity factor (%)', kind: 'decimal', required: false, hint: 'Trailing-year net generation ÷ (capacity × hours), in percent, as the seller reports it.' },
    { name: 'ppa_counterparty', label: 'PPA counterparty', kind: 'text', required: false, hint: 'The offtaker under the power purchase agreement, if any.' },
    { name: 'ppa_expires_on', label: 'PPA expires on', kind: 'date', required: false, hint: 'When the power purchase agreement ends; blank when the plant sells merchant.' },
  ],
};

/**
 * Energy generation & rights (T-142): the oil & gas interest register — mineral, royalty and
 * working interests, each on a lease, with the decimal the division order pays.
 */
export const ENERGY_INTERESTS: TargetDefinition = {
  target: 'ENERGY_INTERESTS',
  label: 'Interest register',
  fileName: 'interest-register.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'energy.interest',
  recordIdField: 'interest_id',
  observedAtFields: [],
  fields: [
    { name: 'interest_id', label: 'Interest id', kind: 'text', required: true, hint: 'The seller\'s own id for the interest, e.g. OG-014.' },
    { name: 'name', label: 'Well or unit', kind: 'text', required: true, hint: 'The well, unit or tract the interest is in.' },
    { name: 'legal_description', label: 'Legal description', kind: 'text', required: false, hint: 'Section, township and range (or survey and abstract), as the title opinion writes it.' },
    { name: 'lease_id', label: 'Lease id', kind: 'text', required: true, hint: 'The lease, as in the lease schedule.' },
    { name: 'interest_type', label: 'Interest type', kind: 'code', required: true, hint: 'working, mineral or royalty.' },
    { name: 'interest_share', label: 'Interest share', kind: 'decimal', required: true, hint: 'The seller\'s share as a decimal: the working interest, or the share of the minerals or royalty owned (e.g. 0.5).' },
    { name: 'division_order_nri', label: 'Division-order decimal', kind: 'decimal', required: true, hint: 'The net revenue interest the division order pays, as a decimal (e.g. 0.09375).' },
    { name: 'operator', label: 'Operator', kind: 'text', required: false, hint: 'The operator of the well or unit.' },
    { name: 'field', label: 'Field', kind: 'text', required: false, hint: 'The field the well or unit sits in. Read by the securitization lens\'s concentration check; blank leaves it unmeasured.' },
    { name: 'basin', label: 'Basin', kind: 'text', required: false, hint: 'The basin the field sits in. Read by the securitization lens\'s concentration check; blank leaves it unmeasured.' },
  ],
};

/** Energy generation & rights (T-142): the lease schedule — acreage, the royalty chain, expiry and whether production holds it. */
export const ENERGY_LEASES: TargetDefinition = {
  target: 'ENERGY_LEASES',
  label: 'Lease schedule',
  fileName: 'lease-schedule.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'energy.lease',
  recordIdField: 'lease_id',
  observedAtFields: [],
  fields: [
    { name: 'lease_id', label: 'Lease id', kind: 'text', required: true, hint: 'Unique id of the lease.' },
    { name: 'lessor_ref', label: 'Lessor reference', kind: 'text', required: false, hint: 'A pseudonymous reference to the lessor, e.g. LR-031 — never a name.' },
    { name: 'net_acres', label: 'Net acres', kind: 'decimal', required: true, hint: 'Net mineral acres under the lease attributable to the interests.' },
    { name: 'royalty_rate', label: 'Lessor royalty', kind: 'decimal', required: true, hint: 'The lease royalty as a decimal (3/16 → 0.1875).' },
    { name: 'overriding_royalty', label: 'Overriding royalty', kind: 'decimal', required: false, hint: 'Overriding royalties burdening the working interest, as a decimal; blank for none.' },
    { name: 'effective_on', label: 'Effective on', kind: 'date', required: false, hint: 'When the lease took effect.' },
    { name: 'expires_on', label: 'Primary term ends', kind: 'date', required: false, hint: 'When the primary term ends, if production does not hold the lease.' },
    { name: 'held_by_production', label: 'Held by production', kind: 'code', required: true, hint: 'yes when production (or a unit) holds the lease past its primary term, otherwise no.' },
  ],
};

/**
 * Energy generation & rights (T-142): production history — volumes and gross revenue by asset,
 * period and product, with whether a plant's power sold under contract or merchant. Absent periods stay absent.
 */
export const ENERGY_PRODUCTION: TargetDefinition = {
  target: 'ENERGY_PRODUCTION',
  label: 'Production history',
  fileName: 'production-history.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'energy.production',
  recordIdField: 'record_id',
  observedAtFields: ['period_end'],
  fields: [
    { name: 'record_id', label: 'Record id', kind: 'text', required: true, hint: 'Unique id of the production line.' },
    { name: 'asset_id', label: 'Asset id', kind: 'text', required: true, hint: 'The plant or interest, as in the plant or interest register.' },
    { name: 'period_end', label: 'Period end', kind: 'date', required: true, hint: 'Last day of the production month.' },
    { name: 'product', label: 'Product', kind: 'code', required: true, hint: 'oil (bbl), gas (mcf), ngl (bbl) or power (MWh).' },
    { name: 'volume', label: 'Volume', kind: 'decimal', required: true, hint: 'Gross (8/8ths) volume for an interest; net generation for a plant.' },
    { name: 'gross_revenue', label: 'Gross revenue', kind: 'money', required: true, hint: `Revenue at 8/8ths for an interest; the plant's power revenue. ${IN_BASE_CURRENCY}` },
    { name: 'sales_type', label: 'Sold under', kind: 'code', required: false, hint: 'contracted (a PPA or hedge) or merchant, for a plant; blank for an interest.' },
  ],
};

/** Energy generation & rights (T-142): the seller's liability schedule — what the seller has booked for each obligation. */
export const ENERGY_LIABILITIES: TargetDefinition = {
  target: 'ENERGY_LIABILITIES',
  label: 'Liability schedule',
  fileName: 'liability-schedule.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'energy.liability',
  recordIdField: 'liability_id',
  observedAtFields: [],
  fields: [
    { name: 'liability_id', label: 'Liability id', kind: 'text', required: true, hint: 'Unique id of the schedule line.' },
    { name: 'asset_id', label: 'Asset id', kind: 'text', required: false, hint: 'The plant or interest it belongs to; blank for a portfolio-wide obligation.' },
    { name: 'kind', label: 'Obligation', kind: 'code', required: true, hint: 'remediation, ccr (coal ash closure), reclamation or aro (asset retirement / decommissioning).' },
    { name: 'description', label: 'Description', kind: 'text', required: false, hint: 'What the obligation is, as the schedule says.' },
    { name: 'booked_amount', label: 'Booked amount', kind: 'money', required: true, hint: `What the seller has booked for it. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Energy securitization lens (T-217): the structure's own stated terms, as the term sheet or note terms write them —
 * one row per structure. Figures are the document's, never estimates; a term the sheet does not state stays blank.
 * Imported only on a pact whose lens selection has `energy.abs` on.
 */
export const ENERGY_ABS_STRUCTURE: TargetDefinition = {
  target: 'ENERGY_ABS_STRUCTURE',
  label: 'Securitization terms',
  fileName: 'abs-structure.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'energy.abs_structure',
  recordIdField: 'structure_id',
  observedAtFields: [],
  fields: [
    { name: 'structure_id', label: 'Structure id', kind: 'text', required: true, hint: 'The structure or note class, e.g. ABS-2026-A.' },
    { name: 'note_amount', label: 'Note amount', kind: 'money', required: true, hint: `The notes' principal at issue, as the term sheet states it. ${IN_BASE_CURRENCY}` },
    { name: 'coupon_pct', label: 'Coupon (%)', kind: 'decimal', required: false, hint: 'The notes\' annual coupon, in percent.' },
    { name: 'annual_debt_service', label: 'Annual debt service', kind: 'money', required: false, hint: `Interest and scheduled amortization over the first year, from the note terms. ${IN_BASE_CURRENCY}` },
    { name: 'min_dscr', label: 'Minimum coverage (×)', kind: 'decimal', required: false, hint: 'The debt-service coverage ratio the structure requires, e.g. 1.30; blank when it states none.' },
    { name: 'eligibility', label: 'Eligibility statement', kind: 'text', required: false, hint: 'The term sheet\'s eligible-collateral statement, as written.' },
    { name: 'pooled_interests', label: 'Pooled interests', kind: 'text', required: false, hint: 'Interest ids in the collateral pool, separated by semicolons; blank when every interest in the register is pooled.' },
    { name: 'pool_pdp_volume', label: 'Pool PDP volume', kind: 'decimal', required: false, hint: 'Proved developed producing reserves the pool presents, as stated (e.g. MBOE).' },
    { name: 'pool_pdnp_volume', label: 'Pool PDNP volume', kind: 'decimal', required: false, hint: 'Proved developed non-producing reserves the pool presents, if any.' },
    { name: 'pool_pud_volume', label: 'Pool PUD volume', kind: 'decimal', required: false, hint: 'Proved undeveloped reserves the pool presents, if any.' },
    { name: 'pool_pdp_value', label: 'Pool PDP value', kind: 'money', required: false, hint: `PDP value the pool presents. ${IN_BASE_CURRENCY}` },
    { name: 'pool_pdnp_value', label: 'Pool PDNP value', kind: 'money', required: false, hint: `PDNP value the pool presents, if any. ${IN_BASE_CURRENCY}` },
    { name: 'pool_pud_value', label: 'Pool PUD value', kind: 'money', required: false, hint: `PUD value the pool presents, if any. ${IN_BASE_CURRENCY}` },
    { name: 'max_field_pct', label: 'Single-field limit (%)', kind: 'decimal', required: false, hint: 'The largest share one field may carry, in percent; blank when the term sheet is silent.' },
    { name: 'max_operator_pct', label: 'Single-operator limit (%)', kind: 'decimal', required: false, hint: 'The largest share one operator may carry, in percent; blank when the term sheet is silent.' },
    { name: 'max_basin_pct', label: 'Single-basin limit (%)', kind: 'decimal', required: false, hint: 'The largest share one basin may carry, in percent; blank when the term sheet is silent.' },
    { name: 'hedge_required_pct', label: 'Hedge requirement (%)', kind: 'decimal', required: false, hint: 'The share of PDP production the structure requires hedged, in percent.' },
    { name: 'hedge_required_months', label: 'Hedge tenor required (months)', kind: 'decimal', required: false, hint: 'How many months the hedges must run.' },
    { name: 'fees', label: 'Fees', kind: 'money', required: false, hint: `Arranger, rating and legal fees the term sheet states. ${IN_BASE_CURRENCY}` },
    { name: 'retained_interest', label: 'Retained interest', kind: 'money', required: false, hint: `The sponsor's retained (risk-retention or residual) interest, as stated. ${IN_BASE_CURRENCY}` },
  ],
};

/** Energy securitization lens (T-217): hedge positions on the securitized volumes, one row per confirmation. Counterparties are businesses. */
export const ENERGY_HEDGES: TargetDefinition = {
  target: 'ENERGY_HEDGES',
  label: 'Hedge positions',
  fileName: 'hedge-positions.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'energy.hedge',
  recordIdField: 'hedge_id',
  observedAtFields: ['starts_on'],
  fields: [
    { name: 'hedge_id', label: 'Hedge id', kind: 'text', required: true, hint: 'The confirmation or trade id.' },
    { name: 'structure_id', label: 'Structure id', kind: 'text', required: false, hint: 'The structure the hedge was put on for; blank when it covers every structure.' },
    { name: 'product', label: 'Product', kind: 'code', required: true, hint: 'oil (bbl), gas (mcf) or ngl (bbl).' },
    { name: 'instrument', label: 'Instrument', kind: 'code', required: false, hint: 'swap, collar or put.' },
    { name: 'monthly_volume', label: 'Monthly volume', kind: 'decimal', required: true, hint: 'Volume hedged each month (bbl or mcf).' },
    { name: 'starts_on', label: 'Starts on', kind: 'date', required: true, hint: 'First day of the hedged period.' },
    { name: 'ends_on', label: 'Ends on', kind: 'date', required: true, hint: 'Last day of the hedged period.' },
    { name: 'floor_price', label: 'Floor or swap price', kind: 'decimal', required: false, hint: 'The swap price, or the floor (put strike) of a collar or put.' },
    { name: 'ceiling_price', label: 'Ceiling price', kind: 'decimal', required: false, hint: 'The ceiling (call strike) of a collar, if any.' },
    { name: 'counterparty', label: 'Counterparty', kind: 'text', required: false, hint: 'The hedge counterparty (a bank or trading house).' },
  ],
};

/**
 * Multifamily syndication (T-106): the sponsor's prior deals, projected and
 * actual side by side. Blank actuals stay blank — absence is shown as absence,
 * never filled in. Deals, not people.
 */
export const SYNDICATION_TRACK_RECORD: TargetDefinition = {
  target: 'SYNDICATION_TRACK_RECORD',
  label: 'Sponsor track record',
  fileName: 'track-record.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'syndication.prior_deal',
  recordIdField: 'deal',
  observedAtFields: ['exited_on', 'acquired_on'],
  fields: [
    { name: 'deal', label: 'Prior deal', kind: 'text', required: true, hint: 'The property or fund, as the sponsor names it in its materials.' },
    { name: 'units', label: 'Units', kind: 'decimal', required: false, hint: 'Apartment units.' },
    { name: 'acquired_on', label: 'Acquired on', kind: 'date', required: false, hint: 'Closing date of the purchase.' },
    { name: 'exited_on', label: 'Exited on', kind: 'date', required: false, hint: 'Sale date; empty while held.' },
    { name: 'status', label: 'Status', kind: 'code', required: true, hint: 'realized or held.' },
    { name: 'projected_irr_pct', label: 'Projected IRR (%)', kind: 'decimal', required: false, hint: 'Investor IRR the offering projected, in percent.' },
    { name: 'actual_irr_pct', label: 'Actual IRR (%)', kind: 'decimal', required: false, hint: 'Investor IRR delivered, in percent; empty when not documented.' },
    { name: 'projected_multiple', label: 'Projected equity multiple', kind: 'decimal', required: false, hint: 'e.g. 1.85.' },
    { name: 'actual_multiple', label: 'Actual equity multiple', kind: 'decimal', required: false, hint: 'Empty when not documented.' },
  ],
};

/**
 * Regulatory & deal certainty (T-091): the merging parties' and rivals' sites
 * by local market — the input to the local-market concentration screen. Sales
 * and union status are per site (aggregates, never people).
 */
export const REGULATORY_FOOTPRINT: TargetDefinition = {
  target: 'REGULATORY_FOOTPRINT',
  label: 'Site footprint',
  fileName: 'footprint.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'regulatory.site',
  recordIdField: 'site_id',
  observedAtFields: [],
  fields: [
    { name: 'site_id', label: 'Site id', kind: 'text', required: true, hint: 'Unique id of the store, plant or facility.' },
    { name: 'party', label: 'Party', kind: 'code', required: true, hint: 'ACQUIRER, TARGET or RIVAL.' },
    { name: 'firm', label: 'Firm', kind: 'text', required: true, hint: 'The firm that owns the site (for rivals, their name).' },
    { name: 'market', label: 'Local market', kind: 'text', required: true, hint: 'The local market the site competes in.' },
    { name: 'region', label: 'Region', kind: 'text', required: true, hint: 'The wider region (for package coherence).' },
    { name: 'banner', label: 'Banner or brand', kind: 'text', required: true, hint: 'Trading banner or brand.' },
    { name: 'full_service', label: 'Full-service competitor', kind: 'code', required: true, hint: 'yes or no: whether the site competes in the relevant market.' },
    { name: 'sales', label: 'Annual sales', kind: 'decimal', required: true, hint: 'Annual sales of the site; shares are computed from it.' },
    { name: 'performance', label: 'Performance measure', kind: 'decimal', required: true, hint: 'e.g. EBITDA margin; used to compare divested and kept sites.' },
    { name: 'unionized', label: 'Unionized', kind: 'code', required: true, hint: 'yes or no.' },
    { name: 'cba_id', label: 'Bargaining agreement', kind: 'text', required: false, hint: 'The collective bargaining agreement covering the site, if any.' },
    { name: 'distribution_center', label: 'Distribution center', kind: 'text', required: true, hint: 'The distribution center that supplies the site.' },
    { name: 'systems', label: 'Store systems', kind: 'text', required: true, hint: 'The operating systems platform the site runs on.' },
  ],
};

/** Regulatory & deal certainty (T-091): the sites in a divestiture (remedy) package, by revision. */
export const REMEDY_PACKAGE: TargetDefinition = {
  target: 'REMEDY_PACKAGE',
  label: 'Divestiture package',
  fileName: 'remedy-package.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'regulatory.remedy_site',
  recordIdField: 'site_id',
  recordIdFields: ['revision', 'site_id'],
  observedAtFields: ['revision_date'],
  fields: [
    { name: 'revision', label: 'Package revision', kind: 'text', required: true, hint: 'The revision number of the package (1, 2, 3…).' },
    { name: 'revision_date', label: 'Revision date', kind: 'date', required: true, hint: 'When this revision was offered.' },
    { name: 'site_id', label: 'Site id', kind: 'text', required: true, hint: 'A site from the footprint.' },
    { name: 'buyer', label: 'Remedy buyer', kind: 'text', required: true, hint: 'Who would buy the divested sites.' },
    { name: 'distribution_center_transferred', label: 'Distribution center transferred', kind: 'code', required: true, hint: 'yes or no: whether the site\'s distribution center goes with it.' },
    { name: 'systems_transferred', label: 'Systems transferred', kind: 'code', required: true, hint: 'yes or no: whether the site\'s store systems go with it.' },
  ],
};

/**
 * Law firm (T-209): the firm's offices, the state each is in and its lawyers (a count). Each state's ownership regime
 * comes from counsel's ownership regime register (`STRUCTURE_OWNERSHIP_REGIME`, T-210c), never from the state code.
 */
export const LAW_OFFICES: TargetDefinition = {
  target: 'LAW_OFFICES',
  label: 'Office register',
  fileName: 'office-register.csv',
  people: 'AGGREGATE',
  refusesPeopleColumns: true,
  evidenceType: 'law.office',
  recordIdField: 'office',
  observedAtFields: [],
  fields: [
    { name: 'office', label: 'Office', kind: 'text', required: true, hint: 'The office, e.g. Phoenix.' },
    { name: 'state', label: 'State', kind: 'code', required: true, hint: 'The US state or district code, e.g. AZ, CA, DC.' },
    { name: 'lawyers', label: 'Lawyers', kind: 'decimal', required: true, hint: 'Lawyers practising from the office (a count).' },
    { name: 'annual_fees', label: 'Annual fees', kind: 'money', required: false, hint: `Fees billed from the office in the latest year. ${IN_BASE_CURRENCY}` },
  ],
};

/**
 * Law firm (T-209), being retired (T-210c): the law pack now imports the shared `STRUCTURE_REGISTER`. Pacts that
 * imported this map keep reading it until the structure register is imported; the target goes in a later contract step.
 *
 * The two-entity map. In most states only lawyers may own a practice, so a platform deal runs
 * through a management services organization (MSO) that owns everything except the practice, beside a
 * lawyer-owned professional entity (PC). One row per item — fee revenue, staff by role, contracts, assets, bank
 * accounts — and the entity it sits in. Staff are counts by role, never people.
 */
export const LAW_ENTITY_MAP: TargetDefinition = {
  target: 'LAW_ENTITY_MAP',
  label: 'Two-entity map (MSO and practice)',
  fileName: 'entity-map.csv',
  people: 'AGGREGATE',
  refusesPeopleColumns: true,
  evidenceType: 'law.entity_item',
  recordIdField: 'item',
  observedAtFields: [],
  fields: [
    { name: 'item', label: 'Item', kind: 'text', required: true, hint: 'What it is, e.g. "Legal fee revenue — Phoenix" or "Associate attorneys".' },
    { name: 'kind', label: 'Kind', kind: 'code', required: true, hint: 'legal_fees, lawyer_staff, client_trust_account, client_files, nonlawyer_staff, lease, technology, vendor_contract, management_fee or other.' },
    { name: 'entity', label: 'Entity', kind: 'code', required: true, hint: 'MSO (the management company) or PC (the lawyer-owned practice).' },
    { name: 'office', label: 'Office', kind: 'text', required: false, hint: 'The office from the office register; blank means firm-wide.' },
    { name: 'annual_amount', label: 'Annual amount', kind: 'money', required: false, hint: `Revenue or cost a year, where the item has one. ${IN_BASE_CURRENCY}` },
    { name: 'headcount', label: 'Headcount', kind: 'decimal', required: false, hint: 'For staff rows: how many (a count, never names).' },
  ],
};

/**
 * Law firm (T-209): fees by month, client, fee arrangement and originating partner — the standard value of the
 * time worked, the amounts billed and collected. Originators appear only by pseudonymous reference (e.g. O-01).
 * `panel` marks work billed under an insurance carrier's panel arrangement. Realization, collection, fee mix,
 * origination and carrier concentration are recomputed from these rows.
 */
export const LAW_MATTER_BILLING: TargetDefinition = {
  target: 'LAW_MATTER_BILLING',
  label: 'Fees by client and originator',
  fileName: 'matter-billing.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'law.billing_month',
  recordIdField: 'month',
  recordIdFields: ['month', 'client', 'fee_arrangement', 'originator'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'client', label: 'Client', kind: 'text', required: true, hint: 'The client billed; for insurance defence, the carrier.' },
    { name: 'fee_arrangement', label: 'Fee arrangement', kind: 'code', required: true, hint: 'hourly, contingency, flat or subscription.' },
    { name: 'originator', label: 'Originating partner reference', kind: 'text', required: true, hint: 'A pseudonymous reference such as O-01 — never a name, email or pay.' },
    { name: 'panel', label: 'Carrier panel', kind: 'code', required: false, hint: 'yes when billed under an insurance carrier\'s panel arrangement.' },
    { name: 'standard_value', label: 'Standard value', kind: 'money', required: true, hint: `Time worked at the firm's standard rates (contingency matters: the time recorded). ${IN_BASE_CURRENCY}` },
    { name: 'billed', label: 'Billed', kind: 'money', required: true, hint: `Fees invoiced. ${IN_BASE_CURRENCY}` },
    { name: 'collected', label: 'Collected', kind: 'money', required: false, hint: `Cash received against those fees. ${IN_BASE_CURRENCY}` },
  ],
};

/** Law firm (T-209): unbilled work in progress and receivables by age band, at each report date (usually each year end). */
export const LAW_AGEING: TargetDefinition = {
  target: 'LAW_AGEING',
  label: 'WIP, unbilled and receivables ageing',
  fileName: 'wip-ar-ageing.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'law.ageing_band',
  recordIdField: 'as_of',
  recordIdFields: ['as_of', 'ledger', 'band'],
  observedAtFields: [],
  fields: [
    { name: 'as_of', label: 'Report date', kind: 'date', required: true, hint: 'YYYY-MM-DD.' },
    { name: 'ledger', label: 'Ledger', kind: 'code', required: true, hint: 'wip (unbilled time and costs) or ar (billed receivables).' },
    { name: 'band', label: 'Age band', kind: 'code', required: true, hint: '0-30, 31-60, 61-90, 91-180 or 181+ days.' },
    { name: 'amount', label: 'Balance', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/** Law firm (T-209): the hourly rates each insurance carrier's panel pays, by year and timekeeper level. */
export const LAW_PANEL_RATES: TargetDefinition = {
  target: 'LAW_PANEL_RATES',
  label: 'Carrier panel rates',
  fileName: 'panel-rates.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'law.panel_rate',
  recordIdField: 'year',
  recordIdFields: ['year', 'carrier', 'timekeeper'],
  observedAtFields: [],
  fields: [
    { name: 'year', label: 'Year', kind: 'text', required: true, hint: 'YYYY.' },
    { name: 'carrier', label: 'Carrier', kind: 'text', required: true, hint: 'The insurance carrier whose panel sets the rate.' },
    { name: 'timekeeper', label: 'Timekeeper level', kind: 'code', required: true, hint: 'partner, associate or paralegal — a level, never a person.' },
    { name: 'hourly_rate', label: 'Hourly rate', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/**
 * Law firm (T-209): the partner register, by pseudonymous reference — age and tenure, what binds each partner to
 * the platform (MSO equity, a compensation guarantee's years, a non-compete), bar status and public discipline.
 * Never a name, bar number or pay.
 */
export const LAW_PARTNERS: TargetDefinition = {
  target: 'LAW_PARTNERS',
  label: 'Partner register',
  fileName: 'partner-register.csv',
  people: 'PSEUDONYMOUS',
  refusesPeopleColumns: true,
  evidenceType: 'law.partner',
  recordIdField: 'partner_ref',
  observedAtFields: [],
  fields: [
    { name: 'partner_ref', label: 'Partner reference', kind: 'text', required: true, hint: 'The pseudonymous reference used in the billing export, e.g. O-01.' },
    { name: 'age', label: 'Age', kind: 'decimal', required: false, hint: 'In whole years.' },
    { name: 'tenure_years', label: 'Tenure (years)', kind: 'decimal', required: false, hint: 'Years at the firm.' },
    { name: 'mso_equity', label: 'MSO equity', kind: 'code', required: false, hint: 'yes when the partner holds or is granted equity in the MSO.' },
    { name: 'guarantee_years', label: 'Compensation guarantee (years)', kind: 'decimal', required: false, hint: 'Years of guaranteed compensation after closing; 0 for none. The amount is never a column.' },
    { name: 'non_compete', label: 'Non-compete', kind: 'code', required: false, hint: 'yes when the partner has signed a non-compete or non-solicitation covenant.' },
    { name: 'bar_status', label: 'Bar status', kind: 'code', required: false, hint: 'active, inactive or suspended, as the state bar records it.' },
    { name: 'discipline', label: 'Public discipline', kind: 'text', required: false, hint: 'none, or the public discipline on record and its year.' },
  ],
};

/**
 * Law firm (T-209): the conflicts-check record — the target's clients screened against the platform's. One row
 * per hit, with how it relates and how it was resolved. The record itself is the evidence.
 */
export const LAW_CONFLICTS: TargetDefinition = {
  target: 'LAW_CONFLICTS',
  label: 'Conflicts check',
  fileName: 'conflicts-check.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'law.conflict_hit',
  recordIdField: 'hit_id',
  observedAtFields: ['checked_on'],
  fields: [
    { name: 'hit_id', label: 'Hit id', kind: 'text', required: true, hint: 'The conflicts system\'s reference for the hit.' },
    { name: 'checked_on', label: 'Checked on', kind: 'date', required: true, hint: 'YYYY-MM-DD.' },
    { name: 'target_client', label: 'Target client', kind: 'text', required: true, hint: 'The target firm\'s client (a business or carrier).' },
    { name: 'platform_client', label: 'Platform client', kind: 'text', required: true, hint: 'The platform\'s existing client it matched.' },
    { name: 'relation', label: 'Relation', kind: 'code', required: true, hint: 'adverse (the target acts against the platform client), same_party or related.' },
    { name: 'matter_status', label: 'Matter status', kind: 'code', required: true, hint: 'open or closed.' },
    { name: 'resolution', label: 'Resolution', kind: 'code', required: true, hint: 'cleared, waiver (informed consent on file) or unresolved.' },
  ],
};

/**
 * Law firm (T-209): client trust (IOLTA) account reconciliations by month — the bank balance, the trust book
 * balance and the total of the client ledgers, and when the three-way reconciliation was done. No client is named.
 */
export const LAW_TRUST_RECONCILIATIONS: TargetDefinition = {
  target: 'LAW_TRUST_RECONCILIATIONS',
  label: 'Trust account reconciliations',
  fileName: 'trust-reconciliations.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'law.trust_reconciliation',
  recordIdField: 'month',
  recordIdFields: ['month', 'account'],
  observedAtFields: [],
  fields: [
    { name: 'month', label: 'Month', kind: 'text', required: true, hint: 'YYYY-MM.' },
    { name: 'account', label: 'Trust account', kind: 'text', required: true, hint: 'The account\'s label, e.g. IOLTA-1 — never its number.' },
    { name: 'bank_balance', label: 'Bank balance', kind: 'money', required: true, hint: `Month-end bank statement balance. ${IN_BASE_CURRENCY}` },
    { name: 'book_balance', label: 'Trust book balance', kind: 'money', required: true, hint: `Month-end trust journal balance. ${IN_BASE_CURRENCY}` },
    { name: 'client_ledgers', label: 'Client ledgers total', kind: 'money', required: true, hint: `Σ the individual client ledgers. ${IN_BASE_CURRENCY}` },
    { name: 'reconciled_on', label: 'Reconciled on', kind: 'date', required: false, hint: 'When the three-way reconciliation was done; blank when it was not.' },
  ],
};

/** Imports every pack offers when its regulatory screen runs at full depth (T-091). */
/**
 * A profit and loss statement, line by line (Kumar, 2026-11-21): every pact can import one, whatever
 * its layout (months or years across, subtotals, title rows). One record per line per period; what each
 * account is comes from the mapping's line kinds, which a person confirms.
 */
export const FINANCIAL_PNL: TargetDefinition = {
  target: 'FINANCIAL_PNL',
  label: 'Profit and loss (P&L)',
  fileName: 'pnl.csv',
  people: 'NONE',
  refusesPeopleColumns: true,
  evidenceType: 'finance.pnl_line',
  recordIdField: 'account',
  recordIdFields: ['account', 'month'],
  observedAtFields: [],
  lineItems: true,
  fields: [
    // Plain words (Kumar, 2026-11-25): "Line name" and "Period", never "Account"; a statement by year is fine.
    { name: 'account', label: 'Line name', kind: 'text', required: true, hint: 'The name of each line, e.g. "Rent income" or "Insurance".' },
    { name: 'month', label: 'Period', kind: 'text', required: true, hint: 'The month (YYYY-MM) or the year (YYYY). When periods run across the columns, Pactlab reads them from the header.' },
    { name: 'amount', label: 'Amount', kind: 'money', required: true, hint: IN_BASE_CURRENCY },
  ],
};

/** Imports every pact offers, whatever its pack. */
export const CORE_IMPORT_TARGETS = ['FINANCIAL_PNL'] as const satisfies readonly ImportTarget[];

export const REGULATORY_TARGETS = ['REGULATORY_FOOTPRINT', 'REMEDY_PACKAGE'] as const satisfies readonly ImportTarget[];

export const IMPORT_TARGET_DEFINITIONS: Readonly<Record<ImportTarget, TargetDefinition>> = {
  BILLING_INVOICE_LINE,
  FINTECH_LOAN_TAPE,
  FINTECH_AML_ALERT,
  FINTECH_PROCESSOR_VOLUME,
  FINTECH_LICENCES,
  MULTIFAMILY_RENT_ROLL,
  MULTIFAMILY_T12,
  MULTIFAMILY_DELINQUENCY,
  MULTIFAMILY_INSPECTION,
  MULTIFAMILY_OCCUPANCY,
  MULTIFAMILY_RENT_ROLL_HISTORY,
  MULTIFAMILY_BTR_HOMES,
  MULTIFAMILY_BTR_EXPENSES,
  MULTIFAMILY_FORWARD_COMMITMENTS,
  MULTIFAMILY_BTR_PRO_FORMA,
  HEALTHCARE_CLAIMS_SUMMARY,
  HEALTHCARE_PROVIDER_ROSTER,
  HEALTHCARE_REMITTANCES,
  HEALTHCARE_CLINICIAN_COLLECTIONS,
  HEALTHCARE_CREDENTIALS,
  HEALTHCARE_PAYER_CONTRACTS,
  TELECOM_SUBSCRIBERS,
  TELECOM_SUBSCRIBER_MOVEMENTS,
  TELECOM_AGREEMENTS,
  TELECOM_REVENUE_STREAMS,
  TELECOM_CAPEX,
  SERVICES_TIMESHEETS,
  SERVICES_HEADCOUNT,
  SERVICES_TIME_BILLING,
  SERVICES_AGEING,
  PHARMA_PATENTS,
  PHARMA_PIPELINE,
  PHARMA_TRIAL_REGISTRY,
  PHARMA_OBLIGATIONS,
  PHARMA_RD_ROSTER,
  PHARMA_DATASET_REGISTER,
  PHARMA_MODEL_REGISTER,
  ECOMMERCE_COHORTS,
  ECOMMERCE_AD_SPEND,
  ECOMMERCE_CHANNEL_ORDERS,
  ECOMMERCE_INVENTORY,
  CRE_RENT_ROLL,
  CRE_CAM_RECONCILIATION,
  CRE_CAPEX_SCHEDULE,
  HOTELS_OPERATING_HISTORY,
  HOTELS_STR_BENCHMARK,
  HOTELS_AGREEMENTS,
  HOTELS_PIP_SCHEDULE,
  HOTELS_CAPEX_BUDGET,
  CRE_OCCUPANCY_HISTORY,
  CLINICS_PATIENT_VOLUME,
  CLINICS_EQUIPMENT,
  CLINICS_CODING_SUMMARY,
  CLINICS_SERVICE_LINES,
  CLINICS_REFERRALS,
  DENTAL_PRODUCTION,
  DENTAL_COLLECTIONS,
  DENTAL_PATIENT_BASE,
  DENTAL_ASSOCIATES,
  DENTAL_COMPLIANCE,
  STRUCTURE_REGISTER,
  STRUCTURE_OWNERSHIP_REGIME,
  HOSPITALS_CENSUS,
  HOSPITALS_PAYER_MIX,
  HOSPITALS_COST_REPORT,
  HOSPITALS_CAPEX,
  VENTURE_CAP_TABLE,
  VENTURE_FINANCIALS,
  SYNDICATION_TRACK_RECORD,
  MUSIC_WORKS,
  MUSIC_SPLITS,
  MUSIC_TITLE_CHAIN,
  MUSIC_ROYALTY_STATEMENTS,
  ENERGY_PLANTS,
  ENERGY_INTERESTS,
  ENERGY_LEASES,
  ENERGY_PRODUCTION,
  ENERGY_LIABILITIES,
  ENERGY_ABS_STRUCTURE,
  ENERGY_HEDGES,
  LAW_OFFICES,
  LAW_ENTITY_MAP,
  LAW_MATTER_BILLING,
  LAW_AGEING,
  LAW_PANEL_RATES,
  LAW_PARTNERS,
  LAW_CONFLICTS,
  LAW_TRUST_RECONCILIATIONS,
  REGULATORY_FOOTPRINT,
  REMEDY_PACKAGE,
  FINANCIAL_PNL,
};

/**
 * Header words that mark named, contact, identity or compensation data. A
 * pack extract carrying them is refused before anything is imported; people
 * appear only as aggregates or pseudonymous references (rule 7).
 */
const PEOPLE_COLUMN_WORDS = [
  'first_name', 'last_name', 'full_name', 'given_name', 'surname', 'employee_name', 'person_name', 'patient_name', 'resident_name', 'tenant_contact',
  'email', 'e_mail', 'phone', 'mobile', 'telephone', 'home_address', 'street_address',
  'ssn', 'social_security', 'national_id', 'national_insurance', 'passport', 'tax_id', 'date_of_birth', 'dob', 'birth_date', 'birthdate',
  'salary', 'compensation', 'bonus', 'wage', 'wages', 'pay_rate', 'payrate', 'base_pay', 'equity_grant',
  'diagnosis', 'medical_record', 'mrn', 'patient_id',
] as const;

const normalizeHeader = (column: string) => column.toLowerCase().trim().replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_|_$/g, '');

/** Columns a pack target refuses, with the reason; empty when the file may be imported. */
export function peopleColumnProblems(definition: TargetDefinition, header: readonly string[]): string[] {
  if (!definition.refusesPeopleColumns) return [];
  return header
    .filter((column) => {
      const name = normalizeHeader(column);
      return PEOPLE_COLUMN_WORDS.some((word) => name === word || name.startsWith(`${word}_`) || name.endsWith(`_${word}`));
    })
    .map((column) => `Column "${column}" looks like named, contact, identity, health or pay data. Remove it: this extract accepts ${definition.people === 'NONE' ? 'no people data' : definition.people === 'AGGREGATE' ? 'aggregates only' : 'pseudonymous references only'}.`);
}

/** Header words that mark a dataset's contents rather than its description: sequences, structures, compounds, genomes. */
const DATA_CONTENT_WORDS = ['sequence', 'sequences', 'fasta', 'smiles', 'inchi', 'inchikey', 'mol_block', 'molfile', 'sdf', 'pdb', 'mmcif', 'cif', 'coordinates', 'atoms', 'residues', 'genotype', 'genotypes', 'variant_calls', 'reads', 'structure_file', 'compound_structure'] as const;
/** A protein or nucleic-acid sequence written out, or a SMILES string: never a dataset's name, licence or id. */
const PROTEIN = /^[ACDEFGHIKLMNPQRSTVWY]{25,}$/;
const NUCLEOTIDE = /^[ACGTUNacgtun]{25,}$/;
const SMILES = /^(?=[^\s]*[=#()[\]])(?=[^\s]*(?:[BCNOPSFI]|Cl|Br|c1|n1|o1))[A-Za-z0-9@+\-[\]()=#$/\\%.]{12,}$/;

/**
 * Why a metadata-only register file is refused (T-199, rule 5): a column named for a dataset's contents, or a
 * cell holding a sequence or a SMILES string. Problems name the row and column, never the value, so nothing of the
 * data reaches a log, a model or the database. Empty for every other target.
 */
export function dataContentProblems(definition: TargetDefinition, header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  if (!definition.metadataOnly) return [];
  const columns = header
    .filter((column) => {
      const name = normalizeHeader(column);
      return DATA_CONTENT_WORDS.some((word) => name === word || name.startsWith(`${word}_`) || name.endsWith(`_${word}`));
    })
    .map((column) => `Column "${column}" looks like the data itself (a sequence, structure or compound). Remove it: this register holds metadata only.`);
  const cells: string[] = [];
  rows.forEach((row, index) => {
    row.forEach((value, column) => {
      const cell = value.trim();
      if (cells.length < 5 && (PROTEIN.test(cell) || NUCLEOTIDE.test(cell) || SMILES.test(cell))) cells.push(`Row ${index + 2}, column "${header[column] ?? column + 1}" holds what looks like a sequence or a compound. Remove it: this register holds metadata only.`);
    });
  });
  return [...columns, ...cells];
}

/** A target's Pactlab standard template: its field names as a CSV header. */
export function targetTemplateCsv(definition: TargetDefinition): string {
  return `${definition.fields.map((field) => field.name).join(',')}\n`;
}

/** Billing systems a seller may export from. Templates live with the connectors. */
export const BILLING_SYSTEMS = [
  'stripe',
  'netsuite',
  'zuora',
  'chargebee',
  'sap_s4hana',
  'sap_ecc',
  'oracle_fusion',
  'quickbooks',
  'pactlab_standard',
  'other',
] as const;
export type BillingSystem = (typeof BILLING_SYSTEMS)[number];

export const BILLING_SYSTEM_LABELS: Readonly<Record<BillingSystem, string>> = {
  stripe: 'Stripe',
  netsuite: 'Oracle NetSuite',
  zuora: 'Zuora',
  chargebee: 'Chargebee',
  sap_s4hana: 'SAP S/4HANA',
  sap_ecc: 'SAP ECC',
  oracle_fusion: 'Oracle Fusion Cloud ERP',
  quickbooks: 'QuickBooks',
  pactlab_standard: 'Pactlab standard template',
  other: 'Another system',
};
