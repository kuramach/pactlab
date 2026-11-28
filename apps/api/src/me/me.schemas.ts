import type { AppLanguage } from '@pactlab/contracts';
import type { OrganizationRole, Permission } from '@pactlab/domain';

export interface MeOrganizationView {
  id: string;
  name: string;
  slug: string;
  /** Auth0 organization reference, used to request an org-scoped Auth0 token; null for email-code organizations. */
  auth0OrganizationId: string | null;
  /** How members of this organization sign in. */
  authMethod: 'AUTH0' | 'EMAIL_CODE';
  /** The language members read in when they have chosen none (T-172b); null is English. */
  defaultLocale: AppLanguage | null;
  role: OrganizationRole;
  permissions: Permission[];
}

/** A pact the user is a guest on (T-094 B12): another organization's pact, joined by invitation. */
export interface MeGuestPactView {
  organizationId: string;
  organizationName: string;
  dealId: string;
  dealName: string;
  role: string;
}

export interface MeResponse {
  /** `email` lets the app say who is signed in, e.g. on an invitation for another address. */
  /** `platformOperator`: the Pactlab team, who see the admin console in their menu (the API still checks every admin call). */
  /** `locale`: the person's own language (T-172b), on every device; null follows the organization's default. */
  user: { id: string; displayName: string; email: string | null; locale: AppLanguage | null; platformOperator: boolean };
  organizations: MeOrganizationView[];
  /** Pacts in other organizations this user joined as a guest; switch to one to open it. */
  guestPacts: MeGuestPactView[];
  /** True when a shared-demo link opened this session (T-113): the app shows the demo banner. */
  demo?: boolean;
}
