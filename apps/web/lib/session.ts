import type { OrganizationRole, Permission } from '@pactlab/domain';
import { cache } from 'react';
import { tokenOrganization } from './auth-flow';
import { auth0Session, identityAccessToken } from './auth0';
import { publicEnv } from './env';
import { nativeSessionToken } from './native-session';

/** Response of `GET /v1/me`. */
export interface MeOrganization {
  id: string;
  name: string;
  slug: string;
  /** Null for organizations that sign in with an emailed code. */
  auth0OrganizationId: string | null;
  authMethod: 'AUTH0' | 'EMAIL_CODE';
  /** The language members read in when they have chosen none (T-172b); null is English. */
  defaultLocale?: string | null;
  role: OrganizationRole;
  permissions: Permission[];
}

/** A pact in another organization the user joined by invitation (T-094 B12). */
export interface MeGuestPact {
  organizationId: string;
  organizationName: string;
  dealId: string;
  dealName: string;
  role: string;
}

export interface MeResponse {
  /** `locale`: the person's own language (T-172b), stored on them; null follows the organization's default. */
  user: { id: string; displayName: string; email?: string | null; locale?: string | null; platformOperator?: boolean };
  organizations: MeOrganization[];
  guestPacts: MeGuestPact[];
  /** A shared-demo link opened this session (T-113). */
  demo?: boolean;
}

export type MeResult =
  { kind: 'ok'; data: MeResponse } | { kind: 'signed-out' } | { kind: 'error' };

/** The caller and their organizations, fetched server-side with the session token. */
export const getMe = cache(async (): Promise<MeResult> => {
  const token = await identityAccessToken();
  if (!token) return { kind: 'signed-out' };
  let response: Response;
  try {
    response = await fetch(new URL('/v1/me', publicEnv().NEXT_PUBLIC_API_ORIGIN), {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return { kind: 'error' };
  }
  if (response.ok) return { kind: 'ok', data: (await response.json()) as MeResponse };
  if (response.status === 401) return { kind: 'signed-out' };
  return { kind: 'error' };
});

export type SessionContext =
  | {
      kind: 'signed-out';
      permissions: ReadonlySet<Permission>;
      /** The browser still holds a Pactlab session the API no longer accepts: signed out elsewhere, idle, or past the organization's limit (T-112). */
      ended?: boolean;
    }
  | {
      kind: 'signed-in';
      /** A shared-demo link opened this session (T-113): show the demo banner. */
      demo: boolean;
      displayName: string;
      /** The signed-in address, when the API knows it (email-code sign-in). */
      email: string | null;
      /** The person's own language, stored on them (T-172b); null when they have chosen none. */
      locale: string | null;
      /** The organization the session's token is scoped to; null if not (yet) resolvable. */
      organization: MeOrganization | null;
      /** On another organization's pacts by invitation, not a member (ADR 0014). */
      guest: boolean;
      /** A guest's own organization (the one they signed up with), shown as theirs in the shell (T-213a); null for a member. */
      homeOrganizationName: string | null;
      /** A guest's host: the organization whose pact they were invited to; null for a member. */
      hostOrganizationName: string | null;
      /** The Pactlab team: shows the admin console link. Visibility only; the API enforces it. */
      operator: boolean;
      permissions: ReadonlySet<Permission>;
    };

/**
 * A guest session (ADR 0014): scoped to another organization's pacts, with no
 * membership there. Shown by name, marked as a guest, with no organization
 * permissions; the API enforces what the deal roles allow.
 */
function guestOrganization(me: MeResponse, organizationId: string | null): MeOrganization | null {
  const pact = (me.guestPacts ?? []).find((entry) => entry.organizationId === organizationId);
  return pact
    ? { id: pact.organizationId, name: `${pact.organizationName} (guest)`, slug: '', auth0OrganizationId: null, authMethod: 'EMAIL_CODE', defaultLocale: null, role: 'MEMBER', permissions: [] }
    : null;
}

/**
 * Signed-in user and active organization for the shell. The active
 * organization is the one the session's token is scoped to (Auth0 `org_id`
 * or email-code `pactlab_org`), matched against the caller's memberships
 * from the API — never a client value.
 */
export const getSessionContext = cache(async (): Promise<SessionContext> => {
  const session = await auth0Session();
  const nativeToken = session ? null : await nativeSessionToken();
  if (!session && !nativeToken) return { kind: 'signed-out', permissions: new Set() };
  const me = await getMe();
  if (nativeToken && me.kind === 'signed-out') return { kind: 'signed-out', permissions: new Set(), ended: true };
  const nativeOrganization = nativeToken ? tokenOrganization(nativeToken) : null;
  const member =
    me.kind !== 'ok'
      ? null
      : session
        ? (session.user.org_id
            ? me.data.organizations.find((org) => org.auth0OrganizationId === session.user.org_id)
            : undefined) ?? null
        : (me.data.organizations.find((org) => org.id === nativeOrganization) ?? null);
  const guest = !member && me.kind === 'ok' && !session ? guestOrganization(me.data, nativeOrganization) : null;
  const organization = member ?? guest;
  // A guest's own organization is the one they belong to; the host's name is never shown as theirs (T-213a).
  const host = guest && me.kind === 'ok' ? ((me.data.guestPacts ?? []).find((entry) => entry.organizationId === nativeOrganization)?.organizationName ?? null) : null;
  const home = guest && me.kind === 'ok' ? (me.data.organizations[0]?.name ?? null) : null;
  return {
    kind: 'signed-in',
    displayName:
      me.kind === 'ok'
        ? me.data.user.displayName
        : (session?.user.name ?? session?.user.email ?? 'Signed in'),
    email: (me.kind === 'ok' ? me.data.user.email : null) ?? session?.user.email ?? null,
    locale: me.kind === 'ok' ? (me.data.user.locale ?? null) : null,
    organization,
    guest: guest !== null,
    homeOrganizationName: home,
    hostOrganizationName: host,
    operator: me.kind === 'ok' && me.data.user.platformOperator === true,
    demo: me.kind === 'ok' && me.data.demo === true,
    permissions: new Set(organization?.permissions ?? []),
  };
});

/**
 * Server-side session permissions from `GET /v1/me` for the active
 * organization. Drives UI visibility only; the API enforces authorization.
 */
export async function getSessionPermissions(): Promise<ReadonlySet<Permission>> {
  return (await getSessionContext()).permissions;
}


export { shownOrganization } from './shown-organization';
