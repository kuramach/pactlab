/**
 * The property-management platforms a multifamily seller may run, and how each reaches a pact today
 * (T-201, ADR 0078 addendum). What is "verified" here was read from the platform's own pages on
 * 2026-11-29; anything not read is stated as not verified, never assumed.
 *
 * Standard report exports from AppFolio, Yardi, RealPage and Entrata come in through the import pipeline
 * (ADR 0042: the person confirms the structure once and the format is saved and reused with no AI). A
 * platform's own column layout ships as a recognised format only once it has been checked against a
 * sanitized sample export (ADR 0004 decision 3); none has been yet, so each is listed as awaiting one.
 */
export type PmAccess = 'OPEN_API' | 'PARTNER_API' | 'EXPORTS';

export interface PmPlatform {
  readonly id: 'buildium' | 'appfolio' | 'yardi' | 'realpage' | 'entrata';
  readonly name: string;
  /** How Pactlab reads it now. */
  readonly now: PmAccess;
  /** The trust level a pull or an import from it reaches now (ADR 0078 §1). */
  readonly level: 2 | 3 | 4;
  /** What the platform's own pages say about access (read 2026-11-29). */
  readonly access: string;
  /** Whether a live adapter or a recognised export format is built. */
  readonly status: string;
}

export const PROPERTY_MANAGEMENT_PLATFORMS: readonly PmPlatform[] = [
  {
    id: 'buildium',
    name: 'Buildium',
    now: 'OPEN_API',
    level: 4,
    access: 'Open API on the Premium plan, with self-service API keys (buildium.com/pricing, buildium.com/features/open-api).',
    status: 'Fixture account built. The live adapter waits on reading Buildium’s API reference (endpoints, key headers, read-only permissions, paging, rate limits): T-201b.',
  },
  {
    id: 'appfolio',
    name: 'AppFolio',
    now: 'EXPORTS',
    level: 2,
    access: 'API for approved partners only, through the AppFolio Stack partner program (appfolio.com/stack/partners).',
    status: 'Standard report exports import through a confirmed, saved format; a recognised AppFolio format waits on a sanitized sample export. Partner application: runbook.',
  },
  {
    id: 'yardi',
    name: 'Yardi',
    now: 'EXPORTS',
    level: 2,
    access: 'Not verified: yardi.com refused automated reads. Yardi runs an interface partnership program for vendors.',
    status: 'Exports through a confirmed, saved format; a recognised format waits on a sample export.',
  },
  {
    id: 'realpage',
    name: 'RealPage',
    now: 'EXPORTS',
    level: 2,
    access: 'RealPage Exchange App Partner Program: "secure, standardized APIs across all RealPage products" for vendors (realpage.com/exchange).',
    status: 'Exports through a confirmed, saved format; a recognised format waits on a sample export.',
  },
  {
    id: 'entrata',
    name: 'Entrata',
    now: 'EXPORTS',
    level: 2,
    access: 'Not verified: developer.entrata.com renders only in a browser.',
    status: 'Exports through a confirmed, saved format; a recognised format waits on a sample export.',
  },
];
