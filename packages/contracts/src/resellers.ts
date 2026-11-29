import { z } from 'zod';
import { pageQuerySchema } from './pagination';

/**
 * The reseller program (T-093, ADR 0071). Public inputs carry no figures; the portal's views carry the
 * agreed terms and commerce metadata about tagged customers only (never a pact, finding or document).
 */
export const RESELLER_PARTNER_TYPES = ['ADVISORY', 'CONSULTANT', 'ECOSYSTEM', 'OTHER'] as const;
export const RESELLER_COUNTRIES = ['US', 'GB', 'DE', 'FR', 'JP', 'IN', 'AU', 'CA'] as const;
export const RESELLER_LANGUAGES = ['en', 'de', 'fr', 'ja'] as const;
export type ResellerLanguageValue = (typeof RESELLER_LANGUAGES)[number];

const optionalText = (max: number) => z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.string().trim().max(max).nullable().default(null));

export const resellerApplicationSchema = z.strictObject({
  firmName: z.string().trim().min(2).max(200),
  contactName: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  website: z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.url({ protocol: /^https?$/ }).max(300).nullable().default(null)),
  partnerType: z.enum(RESELLER_PARTNER_TYPES),
  country: z.enum(RESELLER_COUNTRIES),
  language: z.enum(RESELLER_LANGUAGES),
  payoutCountry: z.enum(RESELLER_COUNTRIES),
  message: z.string().trim().max(2000).default(''),
  /** A field people never see; a filled one is a bot. */
  website2: z.string().max(300).optional(),
});
export type ResellerApplicationInput = z.infer<typeof resellerApplicationSchema>;

export const resellerApplicationsQuerySchema = pageQuerySchema.extend({ status: z.enum(['SUBMITTED', 'NEEDS_INFO', 'APPROVED', 'REJECTED']).optional(), country: z.enum(RESELLER_COUNTRIES).optional() }).strict();
export const resellerApplicationParamsSchema = z.strictObject({ applicationId: z.uuid() });
export const decideResellerApplicationSchema = z.strictObject({ decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_INFO']), note: optionalText(1000) });
export const claimResellerSchema = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/) });
export const partnerCodeSchema = z.strictObject({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,12}-[A-Z0-9]{4}$/) });
export const acceptAgreementSchema = z.strictObject({ locale: z.enum(RESELLER_LANGUAGES), version: z.number().int().min(1) });
export const payoutRequestSchema = z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/) });
export const connectReturnSchema = z.strictObject({ returnPath: z.string().regex(/^\/reseller(\/[a-z-]*)?$/).default('/reseller') });
export const createRegistrationSchema = z.strictObject({
  prospectName: z.string().trim().min(2).max(200),
  prospectDomain: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/).max(200),
  note: z.string().trim().max(1000).default(''),
});
export const registrationParamsSchema = z.strictObject({ registrationId: z.uuid() });
export const decideRegistrationSchema = z.strictObject({ approve: z.boolean() });
export const registrationsQuerySchema = pageQuerySchema.extend({ status: z.enum(['PENDING', 'APPROVED', 'DENIED']).optional() }).strict();
export const resellerParamsSchema = z.strictObject({ resellerId: z.uuid() });
export const resellerStandingSchema = z.strictObject({ standing: z.enum(['ACTIVE', 'EXITED', 'TERMINATED_FOR_CAUSE']) });
export const reassignCustomerSchema = z.strictObject({ customerOrganizationId: z.uuid(), toResellerId: z.uuid(), reason: z.string().trim().min(3).max(500) });

export interface MoneyView {
  amount: string;
  currency: string;
}

export interface ResellerTermsView {
  version: number;
  ratesByCustomerYear: string[];
  customerDiscount: { percent: string; months: number };
  clearanceDays: number;
  dealRegistrationDays: number;
  payoutMinimum: Record<string, string>;
}

export interface ResellerCustomerView {
  organizationId: string;
  name: string;
  source: string;
  selfDealing: boolean;
  taggedAt: string;
  firstCollectedAt: string | null;
  collected: MoneyView[];
  /** "Year 1 at <rate>% until <date>"; null before the first payment. */
  rate: { year: number; rate: string; until: string | null; ended: boolean } | null;
}

export interface ResellerLedgerLineView {
  id: string;
  at: string;
  customer: string;
  kind: 'COMMISSION' | 'REVERSAL' | 'CLAWBACK';
  charge: MoneyView | null;
  customerYear: number;
  rate: string;
  amount: MoneyView;
  state: 'ACCRUED' | 'PAYABLE' | 'PAID';
  clearsAt: string;
}

export interface ResellerPayoutView {
  id: string;
  amount: MoneyView;
  payout: MoneyView | null;
  /** The conversion Stripe used, when the payout currency differs. */
  fx: { rate: string; date: string } | null;
  status: 'PENDING' | 'PAID' | 'FAILED';
  requestedAt: string;
  settledAt: string | null;
}

export interface ResellerPortalView {
  reseller: { name: string; code: string; codeStatus: 'ACTIVE' | 'REVOKED'; referralLink: string; standing: string; language: ResellerLanguageValue; payoutCurrency: string; strategic: boolean };
  /** The schedule this reseller agreed to (their version, not the latest). */
  terms: ResellerTermsView;
  agreement: { accepted: boolean; version: number; locale: string | null; acceptedAt: string | null };
  connect: { connected: boolean; ready: boolean; enabled: boolean };
  balances: { currency: string; inClearance: string; payable: string; paid: string }[];
  /** Equity is shown only as recorded after Kumar and counsel approved it; never computed. */
  equityGrant: Record<string, unknown> | null;
  /** T-191: only CERTIFIED activates the link, the code, new attribution and the kit. */
  certification: { state: CertificationStateValue; certifiedVersion: number | null; commerceActive: boolean };
}

export interface ResellerApplicationView {
  id: string;
  firmName: string;
  contactName: string;
  email: string;
  website: string | null;
  partnerType: string;
  country: string;
  language: string;
  payoutCountry: string;
  message: string;
  status: 'SUBMITTED' | 'NEEDS_INFO' | 'APPROVED' | 'REJECTED';
  decisionNote: string | null;
  createdAt: string;
  code: string | null;
}

// --- Certification (T-191, ADR 0073) -----------------------------------------------------------------

export const CERTIFICATION_STATES = ['IN_TRAINING', 'CERTIFIED', 'RECERT_REQUIRED', 'REVOKED'] as const;
export type CertificationStateValue = (typeof CERTIFICATION_STATES)[number];
export const EXAM_REFUSALS = ['MODULES_INCOMPLETE', 'COOLDOWN', 'ALREADY_CERTIFIED', 'REVOKED', 'NO_EXAM_PUBLISHED'] as const;

export const trainingModuleParamsSchema = z.strictObject({ module: z.coerce.number().int().min(1).max(4) });
export const moduleWatchedSchema = z.strictObject({ via: z.enum(['PLAYER', 'MANUAL']) });
export const attemptParamsSchema = z.strictObject({ attemptId: z.uuid() });
/** Question id → the index of the option as it was shown. Grading happens on the server. */
export const submitAttemptSchema = z.strictObject({ answers: z.record(z.string().regex(/^[A-Za-z0-9_-]{1,16}$/), z.number().int().min(0).max(9)) });
export const publishExamSchema = z.strictObject({ version: z.number().int().min(2) });
export const certificationActionSchema = z.strictObject({ action: z.enum(['REVOKE', 'REINSTATE', 'EXEMPT']), reason: z.string().trim().min(3).max(500) });
export const certificationAdminQuerySchema = pageQuerySchema.extend({ state: z.enum(CERTIFICATION_STATES).optional() }).strict();
/** A module's video: a pasted Vimeo or YouTube link (only provider and id are kept), or null to clear it. */
export const trainingVideoSchema = z.strictObject({ url: z.url({ protocol: /^https?$/ }).max(300).nullable() });
export const kitAssetParamsSchema = z.strictObject({ asset: z.enum(['pactlab-logo.png', 'pactlab-icon.png']) });

export interface TrainingModuleView {
  module: number;
  unlocked: boolean;
  watched: boolean;
  watchedAt: string | null;
  video: { provider: 'VIMEO' | 'YOUTUBE'; embedId: string } | null;
}

export interface ExamAttemptSummaryView {
  id: string;
  examVersion: number;
  status: 'OPEN' | 'PASSED' | 'FAILED' | 'EXPIRED';
  startedAt: string;
  finishedAt: string | null;
  score: number | null;
  total: number | null;
  passMark: number | null;
  /** Sections to restudy (never the answers). */
  restudy: { section: string; title: string; module: number }[];
}

export interface CertificationView {
  state: CertificationStateValue;
  currentVersion: number | null;
  certifiedVersion: number | null;
  certifiedAt: string | null;
  /** Only CERTIFIED activates commerce. */
  commerceActive: boolean;
  modules: TrainingModuleView[];
  exam: {
    draw: number;
    passMark: number;
    timeLimitMinutes: number;
    cooldownHours: number;
    eligible: boolean;
    refusal: (typeof EXAM_REFUSALS)[number] | null;
    retryAt: string | null;
    openAttemptId: string | null;
  } | null;
  attempts: ExamAttemptSummaryView[];
  certificateAvailable: boolean;
}

/** What a candidate sees of an open attempt: prompts and options in the drawn order; never the answers. */
export interface ExamAttemptView {
  id: string;
  examVersion: number;
  status: 'OPEN' | 'PASSED' | 'FAILED' | 'EXPIRED';
  deadlineAt: string;
  questions: { questionId: string; section: string; sectionTitle: string; prompt: string; options: string[] }[];
}
