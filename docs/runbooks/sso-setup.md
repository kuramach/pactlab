# SSO setup

## Choosing a sign-in method

Each organization uses exactly one method (`organizations.auth_method`,
ADR 0001):

- **AUTH0** (default) — Auth0 Organizations, including enterprise SAML/OIDC
  through Auth0. Follow "Onboarding a pilot organization" below.
- **EMAIL_CODE** — Pactlab emails a 6-digit one-time code; no Auth0. For
  organizations that do not want Auth0. No SSO and no MFA beyond the inbox.

### Self-serve sign-ups (ADR 0002)

New organizations from `/signup` wait for approval:

```bash
pnpm org:pending                 # who is waiting (owner, SSO requested?)
pnpm org:approve <slug>          # activates and emails the owner
pnpm org:reject <slug>           # suspends; nobody can enter it
```

With `OPERATOR_EMAIL` set you also get an email per sign-up containing the
approve command. Set `SIGNUP_REQUIRES_APPROVAL=false` to skip approval.

### Moving an organization to company SSO (Auth0)

When a signed-up organization asked for SSO (`sso_requested`):

1. In Auth0, create an Organization for them and add their enterprise
   connection (SAML/OIDC) from their metadata. Record its `org_…` id.
2. In one statement (the database rejects a half-switch):
   `UPDATE organizations SET auth_method = 'AUTH0', auth0_organization_id = '<org_…>' WHERE slug = '<slug>';`
3. Make sure each member's Pactlab user `auth0_subject` is their Auth0 user
   id (`auth0|…` or the connection's id) — email-code subjects
   (`pactlab|…`) do not carry over.
4. Members now use "Continue with Auth0 or company SSO"; email codes stop
   working for that organization.

### Onboarding an email-code organization (operator)

1. Create the `organizations` row with `auth_method = 'EMAIL_CODE'` and
   `auth0_organization_id` NULL (the database rejects any other combination),
   through the reviewed admin procedure.
2. For each user: a `users` row with `auth0_subject = 'pactlab|<user id>'`
   and a lowercased `email`; then the organization and deal memberships.
3. Confirm the user receives a code at /login and lands only in that
   organization. Confirm an Auth0 user of another organization gets 404 on
   its deals.

### Revoking email-code sessions

Logout revokes immediately. To cut off a user, set their membership to
`SUSPENDED`/`REVOKED` (principal resolution then fails on the next request)
or set `revoked_at` on their `auth_sessions` rows. Rotating
`AUTH_TOKEN_SECRET` invalidates every email-code session at once.

**Status: ready to switch on (T-104).** The API verifies Auth0-issued tokens
and maps the organization claim (`org_id`, Auth0 Organizations) to a Pactlab
organization; the web signs in through Auth0 (`apps/web/lib/auth0.ts`) when
the deployment has Auth0 configured. Live has no Auth0 tenant until the first
Firm customer asks: then follow "First SSO customer on live" below.
Per-organization connection setup is operator-run in the Auth0 dashboard.

## First SSO customer on live

Live runs email-code sign-in only until this is done. Everything is built and
tested; switching on takes under an hour. Agents never create the tenant or a
subscription: these steps are Kumar's.

### How live decides

Live reads the tenant's public settings from the `live` GitHub Environment's
variables (`AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE`; the deploy
passes them as `pactlab:prod:auth0*` context) and the secrets from Secrets
Manager (`pactlab/prod/auth0/web`: `clientSecret` and `sessionSecret`, the
web's `AUTH0_CLIENT_SECRET` and `AUTH0_SECRET`). Nothing is in the repository.

| Variables set                   | Result                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| none                            | email-code only, exactly as before                                                                          |
| all three                       | organizations marked `AUTH0` sign in through the production tenant; email-code organizations are unaffected |
| some                            | the deploy stops at synthesis, naming what is missing                                                       |
| all three, secret still `unset` | the web stops at start naming `AUTH0_CLIENT_SECRET` / `AUTH0_SECRET`; the circuit breaker rolls back        |

An organization marked `AUTH0` never falls back to email codes: codes are
issued only for `EMAIL_CODE` organizations, and an email-code session never
resolves to an SSO organization (tested in
`apps/api/src/email-login/email-login.api.test.ts`).

### 1. The plan

From auth0.com/pricing as read on 2026-11-28. **Re-check on the day**; prices
and limits change.

| Plan              | Price             | Limits                                                               |
| ----------------- | ----------------- | -------------------------------------------------------------------- |
| Free              | $0                | up to 25,000 users, **1** enterprise SSO connection, 5 Organizations |
| B2B Essentials    | $150 a month      | 500 users, 3 connections, unlimited Organizations                    |
| B2B Professional  | $800 a month      | 500 users, 5 connections                                             |
| Extra connections | $100 a month each | up to 30                                                             |

So: the **first** customer runs on Free; the **second** means Essentials.

### 2. The script

```bash
scripts/aws.sh login            # pactlab-prod
scripts/auth0-live-setup.sh     # asks before each step; never prints a secret
```

It prints the dashboard checklist (production tenant, never the dev tenant; a
Regular Web Application; the API with audience `https://pactlab-api`;
Allowed Callback URLs `https://app.pactlab.ai/auth/callback`; Allowed Logout
URLs and Web Origins `https://app.pactlab.ai`; Organizations enabled), then
asks for the domain, client id and secret (hidden), runs a dry check (the
tenant's `/.well-known/openid-configuration` answers with the right issuer, and
`/authorize` accepts the callback URL and audience), sets the GitHub
Environment variables, generates `AUTH0_SECRET` and saves both secrets.

Then deploy live (GitHub Actions → deploy → `live`). The secret
`pactlab/prod/auth0/web` exists from the first live deploy that includes
T-104; if the script cannot save it, deploy first and run it again.
`scripts/auth0-live-setup.sh check` reruns the dry check at any time.

### 3. The customer's connection

In the production tenant, Authentication → Enterprise, add the customer's
connection from their metadata (never paste their signing secrets into
tickets or chat):

- **Okta:** SAML (their Okta app's metadata URL) or OIDC (their issuer,
  client id and secret).
- **Microsoft Entra ID:** the Microsoft Azure AD connection (their tenant
  domain, application id and secret), or SAML from their enterprise app.
- **Google Workspace:** the Google Workspace connection (their domain).

The Free plan allows one enterprise connection; a second customer needs
Essentials first.

### 4. Bind the organization

1. Organizations → Create, for the customer; add the connection to it, with
   auto-membership if they want it. Do not add a database (password)
   connection: an IdP failure must never fall back to a weaker login.
   Record its `org_…` id.
2. In Pactlab, switch their organization in one statement through the
   reviewed admin procedure (above, "Moving an organization to company SSO").
3. Set each member's `auth0_subject` to their Auth0 user id (after their first
   sign-in, from Auth0 → User Management); email-code subjects do not carry
   over.

### 5. Test

1. A member of the customer signs in at https://app.pactlab.ai/login with
   "Continue with Auth0 or company SSO", lands only in their organization and
   sees its deals.
2. The same person asking for an email code gets none.
3. An email-code organization still signs in with a code, unchanged.
4. A user of the customer receives 404 on another organization's deals.

### Rollback

```bash
scripts/auth0-live-setup.sh off   # removes the three variables, resets the secret to unset
```

Then deploy live: it is back to email-code only. Move any SSO organization
back to `EMAIL_CODE` first (and its members to `pactlab|<user id>` subjects),
or its members cannot sign in at all until SSO returns.

## Onboarding a pilot organization (operator)

1. In the Auth0 tenant for the target environment, create an Organization for
   the partner. Record its `org_…` id.
2. Add the partner's enterprise connection (SAML or OIDC) to that
   Organization. Use the partner's metadata; never paste their signing
   secrets into tickets.
3. Restrict the Organization to that connection — no database (password)
   connection for SSO organizations, so an IdP failure never falls back to a
   weaker login.
4. Create the Pactlab `organizations` row with `auth0_organization_id` set to
   the recorded id (one-off, through the reviewed admin procedure; no direct
   production SQL from laptops).
5. Have the partner admin call the API with their token; confirm it resolves
   to their organization only.
6. Confirm a user from another Auth0 Organization receives 403 on the
   partner's deals.

## Offboarding

Disable the Auth0 Organization's connection, then remove memberships. Tokens
expire at their TTL; record the time both steps completed.
