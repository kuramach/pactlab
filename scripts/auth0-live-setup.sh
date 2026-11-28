#!/usr/bin/env bash
# Switch on company SSO for live through the Auth0 production tenant (T-104, docs/runbooks/sso-setup.md,
# "First SSO customer on live"). Kumar's one guided run, on the day the first Firm customer asks.
#   scripts/auth0-live-setup.sh          # the dashboard checklist, then the tenant's settings, saved; asks before each step
#   scripts/auth0-live-setup.sh check    # only the dry check, against the settings already in the live GitHub Environment
#   scripts/auth0-live-setup.sh off      # rollback: unset everything; after the next deploy live is email-code only again
# Public settings (domain, client id, audience) go to the `live` GitHub Environment's variables; the client secret
# and a fresh AUTH0_SECRET go to Secrets Manager (pactlab/prod/auth0/web). No secret is printed, saved locally or
# put on a command line. Uses gh (signed in) and your AWS sign-in (scripts/aws.sh login).
set -euo pipefail
MODE="${1:-setup}"
REPO=kuramach/pactlab
GH_ENV=live
APP=https://app.pactlab.ai
AUDIENCE=https://pactlab-api
SECRET=pactlab/prod/auth0/web
export AWS_PROFILE=pactlab-prod AWS_REGION=us-east-2 AWS_PAGER=""

# Answer y to go ahead; anything else skips that step (nothing is changed by a skipped step).
ask() {
  local reply
  printf '\n%s [y/N] ' "$1"
  IFS= read -r reply
  [ "$reply" = y ] || [ "$reply" = Y ]
}
# The same rules the deploy (infra/cdk/lib/company-sso.ts) and the app's configuration enforce.
valid_domain() { [[ "$1" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; }
valid_client_id() { [[ "$1" =~ ^[A-Za-z0-9_-]{8,128}$ ]]; }

# The dry check: the tenant answers as itself, and the application accepts live's callback URL.
dry_check() {
  local domain="$1" client_id="$2" config issuer authorize status location
  echo "Dry check against ${domain}:"
  config=$(curl -fsS --max-time 15 "https://${domain}/.well-known/openid-configuration") || { echo "  FAIL: https://${domain}/.well-known/openid-configuration did not answer. Is the domain right?" >&2; return 1; }
  issuer=$(printf '%s' "$config" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>console.log(JSON.parse(s).issuer ?? ""))')
  authorize=$(printf '%s' "$config" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>console.log(JSON.parse(s).authorization_endpoint ?? ""))')
  [ "$issuer" = "https://${domain}/" ] || { echo "  FAIL: the tenant's issuer is '${issuer}', not https://${domain}/." >&2; return 1; }
  [ "$authorize" = "https://${domain}/authorize" ] || { echo "  FAIL: the authorization endpoint is '${authorize}', not https://${domain}/authorize." >&2; return 1; }
  echo "  ok: the openid-configuration answers, issuer https://${domain}/"
  # Auth0 refuses an unregistered redirect_uri with an error instead of the login page; nothing is signed in here.
  read -r status location < <(curl -sS --max-time 15 -o /dev/null -w '%{http_code} %{redirect_url}\n' -G "https://${domain}/authorize" \
    --data-urlencode response_type=code --data-urlencode "client_id=${client_id}" --data-urlencode "redirect_uri=${APP}/auth/callback" \
    --data-urlencode scope=openid --data-urlencode "audience=${AUDIENCE}") || true
  if [ "${status:-}" != 302 ] || [[ "${location:-}" == *error* ]]; then
    echo "  FAIL: /authorize did not accept client ${client_id} with ${APP}/auth/callback (HTTP ${status:-none}). Check the application's Allowed Callback URLs and the API audience ${AUDIENCE}." >&2
    return 1
  fi
  echo "  ok: the application accepts ${APP}/auth/callback with audience ${AUDIENCE}"
  echo "  Logout URL and Web Origins (${APP}) are not visible from outside: confirm them in the dashboard."
}

case "$MODE" in
  check)
    DOMAIN=$(gh variable get AUTH0_DOMAIN --env "$GH_ENV" --repo "$REPO")
    CLIENT_ID=$(gh variable get AUTH0_CLIENT_ID --env "$GH_ENV" --repo "$REPO")
    dry_check "$DOMAIN" "$CLIENT_ID"
    exit 0
    ;;
  off)
    echo "Rollback: live goes back to email-code sign-in only after the next deploy. Organizations marked SSO cannot sign in until it is switched on again."
    ask "Remove AUTH0_DOMAIN, AUTH0_CLIENT_ID and AUTH0_AUDIENCE from the ${GH_ENV} GitHub Environment?" && {
      for name in AUTH0_DOMAIN AUTH0_CLIENT_ID AUTH0_AUDIENCE; do gh variable delete "$name" --env "$GH_ENV" --repo "$REPO" || true; done
      echo "Removed."
    }
    ask "Reset ${SECRET} to unset?" && {
      aws sts get-caller-identity >/dev/null 2>&1 || { echo "Not signed in. Run: scripts/aws.sh login" >&2; exit 1; }
      printf '{"clientSecret":"unset","sessionSecret":"unset"}' | aws secretsmanager put-secret-value --secret-id "$SECRET" --secret-string file:///dev/stdin --query VersionId --output text >/dev/null
      echo "Reset."
    }
    echo "Now deploy live (GitHub Actions → deploy → live)."
    exit 0
    ;;
  setup) ;;
  *) echo "Unknown mode '$MODE': setup (default), check or off." >&2; exit 2 ;;
esac

for tool in gh aws curl openssl node; do command -v "$tool" >/dev/null || { echo "Needs ${tool}." >&2; exit 1; }; done

cat <<EOF
Company SSO for live: the Auth0 dashboard checklist (subscribe to the plan first; see the runbook).

  1. The PRODUCTION tenant: a new tenant, never the dev tenant.
  2. Applications → Create Application → Regular Web Application ("Pactlab live").
       Allowed Callback URLs:  ${APP}/auth/callback
       Allowed Logout URLs:    ${APP}
       Allowed Web Origins:    ${APP}
  3. Applications → APIs → Create API, identifier (audience) exactly: ${AUDIENCE}  (signing RS256)
  4. Organizations enabled, and the application set so users sign in to an organization
     (its Organizations settings: business users), so every token carries org_id.
EOF
ask "Is everything above done in the dashboard?" || { echo "Finish the dashboard first; nothing changed."; exit 0; }

printf '\nTenant domain (no https://, e.g. pactlab.us.auth0.com, or your custom domain): '
IFS= read -r DOMAIN
DOMAIN=$(printf '%s' "$DOMAIN" | tr -d '[:space:]' | tr 'A-Z' 'a-z')
valid_domain "$DOMAIN" || { echo "'${DOMAIN}' is not a host name (no scheme, no path). Nothing changed." >&2; exit 1; }
printf 'Client ID of the Regular Web Application: '
IFS= read -r CLIENT_ID
CLIENT_ID=$(printf '%s' "$CLIENT_ID" | tr -d '[:space:]')
valid_client_id "$CLIENT_ID" || { echo "That client id holds characters a client id doesn't (letters, digits, - and _). Nothing changed." >&2; exit 1; }
printf 'Client Secret (hidden), then Enter: '
IFS= read -rs CLIENT_SECRET
echo
CLIENT_SECRET=$(printf '%s' "$CLIENT_SECRET" | tr -d '[:space:]')
[[ "$CLIENT_SECRET" =~ ^[A-Za-z0-9_-]{32,256}$ ]] || { unset CLIENT_SECRET; echo "That secret is not the shape of an Auth0 client secret (32+ letters, digits, - and _). Copy it again. Nothing changed." >&2; exit 1; }
echo "A ${#CLIENT_SECRET}-character secret: it looks right."

if ask "Run the dry check against ${DOMAIN} now (recommended; nothing is saved by it)?"; then
  dry_check "$DOMAIN" "$CLIENT_ID" || { unset CLIENT_SECRET; echo "Nothing saved. Fix the dashboard and run again." >&2; exit 1; }
fi

if ask "Set AUTH0_DOMAIN, AUTH0_CLIENT_ID and AUTH0_AUDIENCE (${AUDIENCE}) in the ${GH_ENV} GitHub Environment?"; then
  gh variable set AUTH0_DOMAIN --env "$GH_ENV" --repo "$REPO" --body "$DOMAIN"
  gh variable set AUTH0_CLIENT_ID --env "$GH_ENV" --repo "$REPO" --body "$CLIENT_ID"
  gh variable set AUTH0_AUDIENCE --env "$GH_ENV" --repo "$REPO" --body "$AUDIENCE"
  echo "Set."
fi

if ask "Generate a fresh AUTH0_SECRET and save it with the client secret in ${SECRET}?"; then
  aws sts get-caller-identity >/dev/null 2>&1 || { unset CLIENT_SECRET; echo "Not signed in. Run: scripts/aws.sh login" >&2; exit 1; }
  # 32 random bytes, hex: the session-cookie key. Generated here, never shown.
  SESSION_SECRET=$(openssl rand -hex 32)
  # Both values are letters, digits, - and _ (checked above), so the JSON needs no escaping.
  # It travels on stdin to the AWS CLI, never on a command line (where other processes could see it).
  printf '{"clientSecret":"%s","sessionSecret":"%s"}' "$CLIENT_SECRET" "$SESSION_SECRET" |
    aws secretsmanager put-secret-value --secret-id "$SECRET" --secret-string file:///dev/stdin --query VersionId --output text >/dev/null ||
    { unset CLIENT_SECRET SESSION_SECRET; echo "Could not save ${SECRET}. It exists after live's first deploy with T-104; deploy, then run again." >&2; exit 1; }
  unset SESSION_SECRET
  echo "Saved ${SECRET}."
fi
unset CLIENT_SECRET

cat <<EOF

Next:
  1. Deploy live (GitHub Actions → deploy → live). With all three variables set the web offers
     "Continue with Auth0 or company SSO"; a half-set group stops the deploy, naming what is missing.
  2. Add the customer's connection and bind their organization: docs/runbooks/sso-setup.md.
  3. scripts/auth0-live-setup.sh check   (any time; read-only)
Rollback: scripts/auth0-live-setup.sh off, then deploy.
EOF
