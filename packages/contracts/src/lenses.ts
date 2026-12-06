import { COMPANY_TYPES } from '@pactlab/domain';
import { z } from 'zod';

/**
 * Pack lens selection (T-218, ADR 0083). Ids are validated against the lens registry by the API, which knows the
 * company type; here only their shape.
 */
export const lensIdSchema = z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/, 'A lens id such as energy.abs').max(80);

/** The starting selection made when the pact is created: one entry per lens offered to its company type. */
export const lensStartSchema = z.array(z.strictObject({ id: lensIdSchema, enabled: z.boolean() })).max(40);
export type LensStart = z.infer<typeof lensStartSchema>;

export const orgLensDefaultParamsSchema = z.strictObject({ companyType: z.enum(COMPANY_TYPES), lensId: lensIdSchema });
export const orgLensDefaultBodySchema = z.strictObject({ enabled: z.boolean() });
export type OrgLensDefaultBody = z.infer<typeof orgLensDefaultBodySchema>;

export const dealLensParamsSchema = z.strictObject({ dealId: z.uuid(), lensId: lensIdSchema });
/** An override always says why (3–1,000 characters); who and when are recorded. */
export const dealLensOverrideBodySchema = z.strictObject({ enabled: z.boolean(), reason: z.string().trim().min(3).max(1000) });
export type DealLensOverrideBody = z.infer<typeof dealLensOverrideBodySchema>;

export const lensesQuerySchema = z.strictObject({ companyType: z.enum(COMPANY_TYPES).optional() });

/** A lens's help, rendered from the registry wherever the selection can change. */
export interface LensHelpView {
  readonly id: string;
  readonly version: number;
  readonly companyType: string;
  readonly title: string;
  readonly appliesWhen: string;
  readonly introduction: string;
  readonly example: string;
  readonly evidenceAsked: string;
  readonly whenOn: string;
}

export type LensSourceView = 'PLATFORM_DEFAULT' | 'ORG_DEFAULT' | 'PACT_CREATION' | 'PACT_OVERRIDE';

export interface PactLensView {
  readonly lens: LensHelpView;
  readonly enabled: boolean;
  readonly source: LensSourceView;
  readonly defaultEnabled: boolean;
  /** The pact's latest choice for the lens: who, when, and the reason for an override. */
  readonly choice: { readonly enabled: boolean; readonly origin: 'CREATION' | 'OVERRIDE'; readonly reason: string | null; readonly setBy: string; readonly setByName: string | null; readonly setAt: string } | null;
}

export interface PactLensesView {
  readonly companyType: string | null;
  readonly lenses: readonly PactLensView[];
  /** The deal lead and anyone who may write the pact may override a lens. */
  readonly canOverride: boolean;
}

export interface OrgLensDefaultsView {
  readonly items: readonly { readonly companyType: string; readonly lenses: readonly { readonly lens: LensHelpView; readonly enabled: boolean; readonly source: 'PLATFORM_DEFAULT' | 'ORG_DEFAULT' }[] }[];
  readonly canEdit: boolean;
}

/** What a valuation run records (`valuation_runs.lens_selection`). */
export interface LensSelectionStampView {
  readonly lenses: readonly { readonly id: string; readonly version: number; readonly enabled: boolean; readonly source: LensSourceView }[];
}
