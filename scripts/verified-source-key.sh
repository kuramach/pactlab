#!/usr/bin/env bash
# Store Pactlab's Intuit app (live QuickBooks consent for verified sources, T-200i, docs/runbooks/verified-sources.md)
# for an environment, then restart the API so it reads it.
#   scripts/verified-source-key.sh live              # client id and secret (Intuit developer portal → the app → Keys), production keys
#   scripts/verified-source-key.sh stage sandbox     # the app's sandbox (development) keys instead
#   scripts/verified-source-key.sh live off          # live consent off again (every value becomes `unset`); grants already made stay
# Values are typed hidden, never saved locally, and reach AWS on stdin only. Uses your AWS sign-in (scripts/aws.sh login).
set -euo pipefail
ENV_NAME="${1:?environment: dev, qa, stage or live}"
MODE="${2:-}"
case "$ENV_NAME" in live | prod) CDK_ENV=prod; PROFILE=pactlab-prod; HOST=app.pactlab.ai ;; stage) CDK_ENV=stage; PROFILE=pactlab-stage; HOST=app.stage.pactlab.ai ;; dev | qa) CDK_ENV="$ENV_NAME"; PROFILE=pactlab-dev; HOST="app.$ENV_NAME.pactlab.ai" ;; *) echo "Unknown environment '$ENV_NAME'." >&2; exit 2 ;; esac
case "$MODE" in '') INTUIT_ENV=$([ "$CDK_ENV" = prod ] && echo production || echo sandbox) ;; sandbox | production) INTUIT_ENV="$MODE" ;; off) INTUIT_ENV=unset ;; *) echo "Unknown option '$MODE' (sandbox, production or off)." >&2; exit 2 ;; esac
export AWS_PROFILE="$PROFILE" AWS_REGION=us-east-2 AWS_PAGER=""
STACK="Pactlab$(echo "${CDK_ENV:0:1}" | tr a-z A-Z)${CDK_ENV:1}"
SECRET="pactlab/${CDK_ENV}/verified-sources/quickbooks"

aws sts get-caller-identity >/dev/null 2>&1 || { echo "Not signed in. Run: scripts/aws.sh login" >&2; exit 1; }
aws secretsmanager describe-secret --secret-id "$SECRET" >/dev/null 2>&1 || { echo "$SECRET doesn't exist yet: deploy $ENV_NAME first (it creates it)." >&2; exit 1; }

if [ "$MODE" = off ]; then
  CLIENT_ID=unset; CLIENT_SECRET=unset
else
  ask() {
    local value
    printf '%s (hidden): ' "$1" >&2; IFS= read -rs value; echo >&2
    # A paste often carries a stray space or newline; neither belongs in a key.
    value=$(printf '%s' "$value" | tr -d '[:space:]')
    [ -n "$value" ] || { echo "Nothing entered; nothing changed." >&2; exit 1; }
    [ "$value" = unset ] && { echo "Use '$0 $ENV_NAME off' to turn it off." >&2; exit 1; }
    [[ "$value" =~ ^[A-Za-z0-9_-]{20,128}$ ]] || { echo "That doesn't look like an Intuit key (20-128 letters, digits, - and _). Copy it again. Nothing changed." >&2; exit 1; }
    printf '%s' "$value"
  }
  echo "Intuit ${INTUIT_ENV} keys for ${ENV_NAME}. The app's redirect URI must be https://${HOST}/settings/verified-sources/quickbooks/callback."
  CLIENT_ID=$(ask "Client ID")
  CLIENT_SECRET=$(ask "Client Secret")
  echo "A ${#CLIENT_ID}-character id and a ${#CLIENT_SECRET}-character secret."
fi

# Build the JSON in node (values via the environment, never the command line) and send it to AWS on stdin.
CLIENT_ID="$CLIENT_ID" CLIENT_SECRET="$CLIENT_SECRET" INTUIT_ENV="$INTUIT_ENV" node -e 'process.stdout.write(JSON.stringify({clientId:process.env.CLIENT_ID,clientSecret:process.env.CLIENT_SECRET,environment:process.env.INTUIT_ENV}))' \
  | aws secretsmanager put-secret-value --secret-id "$SECRET" --secret-string file:///dev/stdin --query VersionId --output text >/dev/null
unset CLIENT_ID CLIENT_SECRET
echo "Saved ${SECRET}."

out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
CLUSTER=$(out ClusterName); SERVICE=$(out ApiServiceName)
if [ -z "$SERVICE" ] || [ "$SERVICE" = None ]; then echo "The API reads it on its next deploy."; exit 0; fi
aws ecs update-service --cluster "$CLUSTER" --service "$SERVICE" --force-new-deployment --query 'service.serviceName' --output text >/dev/null
echo "Restarting the API in ${ENV_NAME} so it reads it (a few minutes). Then Sources → Verified sources shows Connect QuickBooks."
