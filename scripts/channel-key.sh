#!/usr/bin/env bash
# Store one message channel's settings for an environment, then restart the API so it reads them.
#   scripts/channel-key.sh live telegram   # bot token and username (BotFather); also names the bot and sets its webhook
#   scripts/channel-key.sh live push       # web push: generates the VAPID key pair itself, nothing to paste
#   scripts/channel-key.sh live slack      # client id, client secret, signing secret (Slack app → Basic Information)
#   scripts/channel-key.sh live teams      # bot app id, client secret, tenant (Azure Bot; tenant only if single-tenant)
#   scripts/channel-key.sh live line       # Messaging API token + secret, LINE Login channel id + secret, basic id (@…)
#   scripts/channel-key.sh live maps       # Google Maps Platform API key (property photos)
#   scripts/channel-key.sh live plaid      # Plaid client ID and secret (Plaid dashboard → Developers → Keys; Production on live)
#   scripts/channel-key.sh live <channel> off   # that channel off again (every value becomes `unset`)
# Values are typed hidden, never saved locally, and reach AWS on stdin only. Uses your AWS sign-in (scripts/aws.sh login).
set -euo pipefail
ENV_NAME="${1:?environment: dev, qa, stage or live}"
CHANNEL="${2:?channel: telegram, push, slack, teams, line, maps or plaid}"
MODE="${3:-}"
case "$ENV_NAME" in live | prod) CDK_ENV=prod; PROFILE=pactlab-prod; HOST=app.pactlab.ai ;; stage) CDK_ENV=stage; PROFILE=pactlab-stage; HOST=app.stage.pactlab.ai ;; dev | qa) CDK_ENV="$ENV_NAME"; PROFILE=pactlab-dev; HOST="app.$ENV_NAME.pactlab.ai" ;; *) echo "Unknown environment '$ENV_NAME'." >&2; exit 2 ;; esac
export AWS_PROFILE="$PROFILE" AWS_REGION=us-east-2 AWS_PAGER=""
STACK="Pactlab$(echo "${CDK_ENV:0:1}" | tr a-z A-Z)${CDK_ENV:1}"

# channel → secret name and its fields (field:prompt; a trailing ? means optional, Enter leaves it unset)
case "$CHANNEL" in
  telegram) NAME=telegram; FIELDS=("token:Bot token from BotFather" "username:Bot username, without @") ;;
  push) NAME=vapid; FIELDS=() ;;
  slack) NAME=slack; FIELDS=("clientId:Slack Client ID" "clientSecret:Slack Client Secret" "signingSecret:Slack Signing Secret") ;;
  teams) NAME=teams; FIELDS=("appId:Azure Bot Microsoft App ID" "appPassword:Azure Bot client secret" "tokenTenant?:Tenant ID (single-tenant bots only; Enter to skip)") ;;
  line) NAME=line; FIELDS=("channelAccessToken:LINE Messaging API long-lived channel access token" "channelSecret:LINE Messaging API channel secret" "loginChannelId:LINE Login channel ID" "loginChannelSecret:LINE Login channel secret" "basicId:LINE Official Account basic ID, with the @") ;;
  maps) NAME=maps; FIELDS=("apiKey:Google Maps Platform API key") ;;
  # The bank feed (T-200d): paid per connection (Kumar approved 2026-11-29); live takes the Production secret.
  plaid) NAME=plaid; FIELDS=("clientId:Plaid client ID" "secret:Plaid secret (Production on live, Sandbox elsewhere)") ;;
  *) echo "Unknown channel '$CHANNEL' (telegram, push, slack, teams, line, maps, plaid)." >&2; exit 2 ;;
esac
SECRET="pactlab/${CDK_ENV}/messaging/${NAME}"

aws sts get-caller-identity >/dev/null 2>&1 || { echo "Not signed in. Run: scripts/aws.sh login" >&2; exit 1; }
aws secretsmanager describe-secret --secret-id "$SECRET" >/dev/null 2>&1 || { echo "$SECRET doesn't exist yet: deploy $ENV_NAME first (it creates it)." >&2; exit 1; }

JSON_ARGS=()
if [ "$MODE" = off ]; then
  case "$NAME" in
    telegram) KEYS=(token username webhookSecret) ;; vapid) KEYS=(publicKey privateKey subject) ;;
    *) KEYS=(); for f in "${FIELDS[@]}"; do KEYS+=("${f%%:*}"); done; KEYS=("${KEYS[@]%\?}") ;;
  esac
  for k in "${KEYS[@]}"; do JSON_ARGS+=("$k" "unset"); done
elif [ "$NAME" = vapid ]; then
  # A fresh P-256 key pair, base64url, as web push (RFC 8292) expects. Rotating it means people turn alerts on again.
  read -r PUB PRIV < <(node -e "const c=require('crypto');const k=c.generateKeyPairSync('ec',{namedCurve:'prime256v1'});const j=k.privateKey.export({format:'jwk'});const pub=Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')]).toString('base64url');console.log(pub,j.d)")
  JSON_ARGS=(publicKey "$PUB" privateKey "$PRIV" subject "mailto:kumar@pactlab.ai")
  echo "Generated a new web push key pair."
else
  for f in "${FIELDS[@]}"; do
    key="${f%%:*}"; prompt="${f#*:}"; optional=false
    [[ "$key" == *\? ]] && { optional=true; key="${key%\?}"; }
    printf '%s (hidden): ' "$prompt"; IFS= read -rs v; echo
    v=$(printf '%s' "$v" | tr -d '[:space:]')
    if [ -z "$v" ]; then
      $optional && { JSON_ARGS+=("$key" "unset"); continue; }
      echo "Nothing entered; nothing changed." >&2; exit 1
    fi
    [ "$v" = unset ] && { echo "Use '$0 $ENV_NAME $CHANNEL off' to turn it off." >&2; exit 1; }
    JSON_ARGS+=("$key" "$v"); echo "  ${#v} characters."
  done
  if [ "$NAME" = telegram ]; then
    WEBHOOK=$(openssl rand -base64 48 | tr -d '=+/\n' | cut -c1-64)
    JSON_ARGS+=(webhookSecret "$WEBHOOK")
  fi
fi

# Build the JSON in node (values via the environment, never the command line) and send it to AWS on stdin.
SECRET_JSON=$(ARGS="$(printf '%s\n' "${JSON_ARGS[@]}")" node -e 'const a=process.env.ARGS.split("\n").filter((x,i,arr)=>i<arr.length-1||x!=="");const o={};for(let i=0;i<a.length;i+=2)o[a[i]]=a[i+1];process.stdout.write(JSON.stringify(o))')
printf '%s' "$SECRET_JSON" | aws secretsmanager put-secret-value --secret-id "$SECRET" --secret-string file:///dev/stdin --query VersionId --output text >/dev/null
unset SECRET_JSON JSON_ARGS
echo "Saved ${SECRET}."

# Telegram: the bot's public name and description, and its webhook (the Telegram Bot API; values never echoed).
if [ "$NAME" = telegram ] && [ "$MODE" != off ]; then
  TOKEN=$(aws secretsmanager get-secret-value --secret-id "$SECRET" --query SecretString --output text | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0)).token)')
  # Telegram's own answer, not just a status code: a refused call says why (2026-11-28, a webhook silently never set).
  api() { curl -s "https://api.telegram.org/bot${TOKEN}/$1" "${@:2}" | node -e 'const r=JSON.parse(require("fs").readFileSync(0));process.stdout.write(r.ok?"ok":"FAILED: "+(r.description||"no reason given"))'; }
  echo "Naming the bot: $(api setMyName -d name=Pactlab) / $(api setMyShortDescription --data-urlencode 'short_description=Test the pact before you sign it.') / $(api setMyDescription --data-urlencode 'description=Test the pact before you sign it. Pactlab tells you here when a pact needs you, with no deal details.')"
  BODY=$(WEBHOOK="$WEBHOOK" HOST="$HOST" node -e 'process.stdout.write(JSON.stringify({url:`https://${process.env.HOST}/v1/webhooks/telegram`,secret_token:process.env.WEBHOOK,allowed_updates:["message","my_chat_member"]}))')
  RESULT=$(printf '%s' "$BODY" | api setWebhook -H 'content-type: application/json' --data-binary @-)
  echo "Webhook https://${HOST}/v1/webhooks/telegram: ${RESULT}"
  SET=$(curl -s "https://api.telegram.org/bot${TOKEN}/getWebhookInfo" | node -e 'process.stdout.write((JSON.parse(require("fs").readFileSync(0)).result||{}).url||"")')
  [ "$SET" = "https://${HOST}/v1/webhooks/telegram" ] || { echo "The webhook is NOT set (Telegram says: ${SET:-none}). Nothing will reach Pactlab; run this again, or see docs/runbooks/contact-channels.md." >&2; }
  echo "Set the bot's profile photo in BotFather: /setuserpic, then apps/api/assets/brand/pactlab-icon.png (send it as a photo, not a file)."
  unset BODY RESULT SET
  unset TOKEN WEBHOOK
fi

out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
CLUSTER=$(out ClusterName); SERVICE=$(out ApiServiceName)
if [ -z "$SERVICE" ] || [ "$SERVICE" = None ]; then echo "The API reads it on its next deploy."; exit 0; fi
aws ecs update-service --cluster "$CLUSTER" --service "$SERVICE" --force-new-deployment --query 'service.serviceName' --output text >/dev/null
echo "Restarting the API in ${ENV_NAME} so it reads it (a few minutes)."
