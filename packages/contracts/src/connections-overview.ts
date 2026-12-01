import type { Page } from './pagination';

/**
 * The Connections overview (T-202): every source on every pact the caller analyses, one row each, with
 * its trust level, last sync and what it proves. A demo organization's rows are all synthetic.
 */
export interface ConnectionOverviewItem {
  readonly id: string;
  /** CONNECTION (evidence connector) or DOCUMENT_SOURCE (a drive or data room). */
  readonly kind: 'CONNECTION' | 'DOCUMENT_SOURCE';
  readonly provider: string;
  readonly label: string;
  readonly category: string;
  /** The level its records land at (ADR 0078 §1); 5 is derived per figure and never listed here. */
  readonly trustLevel: 1 | 2 | 3 | 4;
  readonly proves: string;
  readonly displayName: string;
  /** A fixture connection: synthetic data, no provider call. */
  readonly synthetic: boolean;
  readonly status: 'CONNECTED' | 'REVOKED' | 'DISABLED';
  readonly verifiedSource: boolean;
  readonly lastSyncAt: string | null;
  readonly lastSyncStatus: string | null;
  readonly dealId: string;
  readonly dealName: string;
}

export interface ConnectionsOverview extends Page<ConnectionOverviewItem> {
  /** The organization may only use fixture connections (a demo organization). */
  readonly fixtureOnly: boolean;
}
