import { LEAD_MAGNETS, LEAD_SEGMENTS } from '@pactlab/domain';
import { z } from 'zod';

/**
 * Marketing leads (T-088, ADR 0077): a website visitor asks for a guide, confirms their address from the
 * email (the confirmation link is the download), and may unsubscribe from any email in one click.
 */
export const leadRequestSchema = z.strictObject({
  email: z.email().max(254).transform((value) => value.trim().toLowerCase()),
  name: z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.string().trim().min(1).max(120).nullable().default(null)),
  segment: z.enum(LEAD_SEGMENTS),
  magnet: z.enum(LEAD_MAGNETS),
  /** The website page the form was on (a path only). */
  sourcePath: z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.string().max(200).regex(/^\/[A-Za-z0-9/_-]*$/).nullable().default(null)),
  /** The honeypot: people leave it empty. */
  website: z.string().max(200).optional(),
});
export type LeadRequestBody = z.infer<typeof leadRequestSchema>;

export const leadTokenSchema = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/) });
export type LeadTokenBody = z.infer<typeof leadTokenSchema>;

/** A confirmed address: the guide and where to download it. */
export interface LeadConfirmedView {
  magnet: (typeof LEAD_MAGNETS)[number];
  title: string;
  downloadUrl: string;
}

/** Operators: lead counts (never addresses), and whether each switch is on. */
export interface LeadSummaryView {
  capture: boolean;
  nurture: boolean;
  total: number;
  confirmed: number;
  unsubscribed: number;
  bySegment: { segment: (typeof LEAD_SEGMENTS)[number]; leads: number; confirmed: number }[];
  byMagnet: { magnet: (typeof LEAD_MAGNETS)[number]; leads: number }[];
  /** Confirmed, still subscribed leads by how many nurture emails they have had. */
  byStep: { step: number; leads: number }[];
}
