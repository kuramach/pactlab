import type { NormalizedEvidence, ProviderResponse } from '@pactlab/domain';
import type { SecretStore } from '../credentials';
import { sha256, type RawResponse } from '../ledger/quickbooks';

/**
 * CRM sources (T-200g, ADR 0078 §3d, §8): Salesforce and HubSpot, read server to server so closed-won can
 * be checked against the ledger's first invoices. One canonical shape for both, so the comparison never
 * branches on the provider.
 */

/** The CRM account (a HubSpot portal): what it says about itself. */
export const CRM_ACCOUNT_EVIDENCE = 'crm.account';
/** One deal or opportunity: its account, close date, stage, amount and whether it was won. */
export const CRM_DEAL_EVIDENCE = 'crm.deal';
/** One historical value of a deal's amount, close date or stage (HubSpot `propertiesWithHistory`): never who set it. */
export const CRM_DEAL_HISTORY_EVIDENCE = 'crm.deal_history';

export class CrmError extends Error {
  override readonly name = 'CrmError';
  constructor(
    readonly code: 'UNAUTHORIZED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'MALFORMED' | 'NOT_ALLOWED',
    message: string,
  ) {
    super(message);
  }
}

/** The canonical deal both CRMs normalize into. Money is a decimal string; dates are YYYY-MM-DD; times ISO 8601. */
export interface CrmDealCanonical extends Record<string, string | null> {
  readonly kind: 'DEAL';
  readonly record_id: string;
  readonly customer_ref: string | null;
  readonly customer_name: string | null;
  readonly close_date: string | null;
  readonly stage: string | null;
  readonly won: 'true' | 'false';
  readonly closed: 'true' | 'false';
  readonly amount: string | null;
  readonly currency: string | null;
  readonly created_at: string | null;
  readonly updated_at: string | null;
}

/** Amounts are read back to decimal strings exactly as written; anything else is null, never a guess. */
export function decimalString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : typeof value === 'string' ? value.trim() : '';
  return /^-?\d+(\.\d+)?$/.test(text) ? text : null;
}

/** A date from an ISO date or date-time (or epoch milliseconds), as YYYY-MM-DD in UTC; null when unreadable. */
export function isoDay(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = /^\d{10,15}$/.test(value) ? Number(value) : Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString().slice(0, 10);
}

export function isoTime(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  // Salesforce writes offsets without a colon (`…000+0000`).
  const parsed = /^\d{10,15}$/.test(value) ? Number(value) : Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

export function deal(system: string, site: string, resource: string, canonical: CrmDealCanonical, responseKey: string): NormalizedEvidence {
  return {
    evidenceType: CRM_DEAL_EVIDENCE,
    sourceSystem: system,
    sourceRecordId: `${resource}:${canonical.record_id}`,
    observedAt: canonical.updated_at,
    canonical,
    locator: { kind: 'provider_record', system, site, resource, id: canonical.record_id },
    quote: JSON.stringify(canonical),
    responseKey,
  };
}

/** Records every provider response with its hash; returns the key the records name. */
export function responseRecorder(provider: string, accountRef: string) {
  const responses: ProviderResponse[] = [];
  const record = (raw: RawResponse): string => {
    const key = `r${responses.length + 1}`;
    responses.push({ key, provider, accountRef, endpoint: raw.endpoint, pulledAt: raw.pulledAt, requestId: raw.requestId, httpStatus: raw.httpStatus, bytes: Buffer.byteLength(raw.body, 'utf8'), sha256: sha256(raw.body), body: raw.body });
    return key;
  };
  return { responses, record };
}

/** Status codes every CRM read maps the same way; the body is never logged. */
export function refusalOf(provider: string, status: number): CrmError | null {
  if (status === 401 || status === 403) return new CrmError('UNAUTHORIZED', `${provider} refused the connection; the seller may need to connect again`);
  if (status === 429) return new CrmError('RATE_LIMITED', `${provider} asked Pactlab to slow down`);
  if (status !== 200) return new CrmError('UNAVAILABLE', `${provider} answered ${status}`);
  return null;
}

export const MAX_BODY_BYTES = 20 * 1024 * 1024;

export interface CrmTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Epoch milliseconds; Salesforce states no lifetime, so its tokens are refreshed when refused. */
  readonly expiresAt: number | null;
}

/** The sign-in is gone (the seller connects again), or the provider could not be reached. */
export class CrmOAuthError extends Error {
  override readonly name = 'CrmOAuthError';
  constructor(readonly reason: 'REVOKED' | 'UNAVAILABLE') {
    super(`CRM sign-in: ${reason}`);
  }
}

const EARLY_MS = 60_000;

/**
 * A verified connection's access token at pull time: the stored one while it has a minute left, else a
 * refresh, stored back with any replacement refresh token. Tokens are never logged or returned.
 */
export function crmAccessToken(refresh: (refreshToken: string) => Promise<CrmTokens>, secrets: SecretStore, credentialRef: string, now: () => number = Date.now): () => Promise<string> {
  let current: CrmTokens | null = null;
  // A token with no stated lifetime is refreshed once per pull, then reused for the rest of it.
  let fresh = false;
  return async () => {
    if (!current) {
      try {
        current = JSON.parse(await secrets.get(credentialRef)) as CrmTokens;
      } catch {
        throw new CrmError('UNAUTHORIZED', 'The CRM connection has no stored credential; the seller may need to connect again');
      }
    }
    if (fresh || (current.expiresAt !== null && current.expiresAt - now() > EARLY_MS)) return current.accessToken;
    try {
      current = await refresh(current.refreshToken);
      fresh = current.expiresAt === null;
      await secrets.put(credentialRef, JSON.stringify(current));
      return current.accessToken;
    } catch (error) {
      if (error instanceof CrmOAuthError && error.reason === 'UNAVAILABLE') throw new CrmError('UNAVAILABLE', 'The CRM could not be reached');
      throw new CrmError('UNAUTHORIZED', 'The CRM refused the connection; the seller may need to connect again');
    }
  };
}
