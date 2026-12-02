import { z } from 'zod';

/**
 * The website's Book a demo form (T-214g, site review item 21): five fields and an optional note, posted
 * through the app to `POST /v1/demo-requests`. Nothing else about the visitor is taken.
 */
export const DEMO_REQUEST_ROLES = ['BUYING', 'SELLING', 'ADVISING'] as const;
export type DemoRequestRole = (typeof DEMO_REQUEST_ROLES)[number];
export const DEMO_REQUEST_LOCALES = ['en', 'de', 'fr', 'ja'] as const;

const optionalText = (max: number) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.string().trim().min(1).max(max).nullable().default(null));

export const demoRequestSchema = z.strictObject({
  email: z.email().max(254).transform((value) => value.trim().toLowerCase()),
  name: z.string().trim().min(1).max(120),
  company: z.string().trim().min(1).max(200),
  role: z.enum(DEMO_REQUEST_ROLES),
  /** An industry slug from the site's list; empty means "not said". */
  industry: z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.string().regex(/^[a-z0-9-]{2,60}$/).nullable().default(null)),
  note: optionalText(1000),
  /** The language of the page the form was on. */
  locale: z.enum(DEMO_REQUEST_LOCALES).default('en'),
  /** The honeypot: people leave it empty. */
  website: z.string().max(200).optional(),
});
export type DemoRequestBody = z.infer<typeof demoRequestSchema>;

/** Operators: one request, as the console lists it. */
export interface DemoRequestView {
  id: string;
  email: string;
  name: string;
  company: string;
  role: DemoRequestRole;
  industry: string | null;
  note: string | null;
  locale: (typeof DEMO_REQUEST_LOCALES)[number];
  /** When the team email went out; null when no team address is configured or the send failed. */
  notifiedAt: string | null;
  createdAt: string;
}
