/**
 * Attribution (T-093 Part 1): how a customer becomes a reseller's. The first valid tag wins and locks
 * for the customer's commission life; a second code cannot re-tag; only an admin reassigns, with a
 * reason, and the reseller sees it. A reseller never earns on their own organizations or on
 * organizations owned by their principals.
 */

export type AttributionSource = 'CODE' | 'LINK' | 'DEAL_REGISTRATION' | 'REASSIGNED';

export interface ExistingAttribution {
  readonly resellerId: string;
  readonly source: AttributionSource;
}

export interface CodeOffered {
  readonly resellerId: string;
  /** Only an approved reseller's live code is valid. */
  readonly valid: boolean;
  readonly via: 'CODE' | 'LINK';
}

export interface DealRegistration {
  readonly id: string;
  readonly resellerId: string;
  readonly status: 'PENDING' | 'APPROVED' | 'DENIED' | 'EXPIRED';
  /** The prospect's email domain, lower case. */
  readonly prospectDomain: string;
  readonly approvedAt: Date | null;
  readonly expiresAt: Date | null;
  /** False while the registering reseller cannot attribute new customers (not certified, T-191). */
  readonly active?: boolean;
}

export interface SigningCustomer {
  readonly organizationId: string;
  /** Lower case; from the owner's work address. */
  readonly emailDomain: string;
  readonly ownerUserIds: readonly string[];
  readonly at: Date;
}

export interface ResellerPrincipals {
  readonly resellerId: string;
  /** The reseller's own organizations. */
  readonly organizationIds: readonly string[];
  /** The people who own or run the reseller. */
  readonly userIds: readonly string[];
}

export type AttributionOutcome =
  | { readonly outcome: 'TAGGED'; readonly resellerId: string; readonly source: AttributionSource; readonly registrationId: string | null; readonly flag: AttributionFlag | null }
  | { readonly outcome: 'ALREADY_TAGGED'; readonly resellerId: string; readonly flag: AttributionFlag | null }
  | { readonly outcome: 'SELF_DEALING'; readonly resellerId: string; readonly flag: AttributionFlag }
  | { readonly outcome: 'NONE'; readonly flag: AttributionFlag | null };

/** What an admin reviews; never an automatic steal. */
export type AttributionFlag = 'SELF_DEALING' | 'SECOND_CODE' | 'INVALID_CODE' | 'REGISTERED_ELSEWHERE';

/** Whether a customer belongs to the reseller or the people behind it. */
export function isSelfDealing(customer: SigningCustomer, principals: ResellerPrincipals): boolean {
  return principals.organizationIds.includes(customer.organizationId) || customer.ownerUserIds.some((id) => principals.userIds.includes(id));
}

/** An approved registration for the customer's domain, live at the moment they sign up. */
export function liveRegistration(registrations: readonly DealRegistration[], customer: SigningCustomer): DealRegistration | null {
  const live = registrations.filter(
    (registration) =>
      registration.status === 'APPROVED' &&
      registration.prospectDomain === customer.emailDomain &&
      registration.approvedAt !== null &&
      registration.approvedAt <= customer.at &&
      registration.expiresAt !== null &&
      customer.at < registration.expiresAt,
  );
  // The earliest approval wins: its timestamp is the evidence.
  live.sort((a, b) => (a.approvedAt?.getTime() ?? 0) - (b.approvedAt?.getTime() ?? 0));
  return live[0] ?? null;
}

/**
 * Decides a customer's tag at signup or checkout. An existing tag always stands. A live, approved deal
 * registration was the earlier valid tag, so it wins over any code. A code tags only when valid and
 * not self-dealing.
 */
export function decideAttribution(input: {
  existing: ExistingAttribution | null;
  code: CodeOffered | null;
  registrations: readonly DealRegistration[];
  customer: SigningCustomer;
  principals: (resellerId: string) => ResellerPrincipals;
}): AttributionOutcome {
  const { existing, code, customer } = input;
  if (existing) {
    const flag: AttributionFlag | null = code && code.resellerId !== existing.resellerId ? 'SECOND_CODE' : null;
    return { outcome: 'ALREADY_TAGGED', resellerId: existing.resellerId, flag };
  }
  const registration = liveRegistration(input.registrations, customer);
  if (registration) {
    // A paused reseller's registration still holds its prospect: nobody else's code takes them, nothing tags.
    if (registration.active === false) return { outcome: 'NONE', flag: code && code.resellerId !== registration.resellerId ? 'REGISTERED_ELSEWHERE' : null };
    if (isSelfDealing(customer, input.principals(registration.resellerId))) return { outcome: 'SELF_DEALING', resellerId: registration.resellerId, flag: 'SELF_DEALING' };
    const flag: AttributionFlag | null = code && code.resellerId !== registration.resellerId ? 'REGISTERED_ELSEWHERE' : null;
    return { outcome: 'TAGGED', resellerId: registration.resellerId, source: 'DEAL_REGISTRATION', registrationId: registration.id, flag };
  }
  if (!code) return { outcome: 'NONE', flag: null };
  if (!code.valid) return { outcome: 'NONE', flag: 'INVALID_CODE' };
  if (isSelfDealing(customer, input.principals(code.resellerId))) return { outcome: 'SELF_DEALING', resellerId: code.resellerId, flag: 'SELF_DEALING' };
  return { outcome: 'TAGGED', resellerId: code.resellerId, source: code.via, registrationId: null, flag: null };
}

/** A reseller's code: human-readable, theirs to share, unique. */
export const RESELLER_CODE = /^[A-Z0-9]{3,12}-[A-Z0-9]{4}$/;

/** A code from the reseller's name plus a random suffix (four of an unambiguous alphabet). */
export function resellerCode(name: string, random: (n: number) => number): string {
  const stem = name.toUpperCase().normalize('NFKD').replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'PARTNER';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const suffix = Array.from({ length: 4 }, () => alphabet[random(alphabet.length)]).join('');
  return `${stem.length >= 3 ? stem : `${stem}PTR`}-${suffix}`;
}
