#!/usr/bin/env bash
# Diagnose Pactlab's Telegram bot on live: is the stored token valid, is the webhook set, what was the last error?
# Never prints the token.  Usage: scripts/telegram-check.sh   (after: scripts/aws.sh login)
set -euo pipefail
export AWS_PROFILE=pactlab-prod AWS_REGION=us-east-2 AWS_PAGER=""
aws sts get-caller-identity >/dev/null 2>&1 || { echo "Not signed in. Run: scripts/aws.sh login"; exit 1; }
J=$(aws secretsmanager get-secret-value --secret-id pactlab/prod/messaging/telegram --query SecretString --output text)
TOKEN=$(printf '%s' "$J" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0)).token)')
USER=$(printf '%s' "$J" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0)).username)')
HOOKSET=$(printf '%s' "$J" | node -e 'const j=JSON.parse(require("fs").readFileSync(0));process.stdout.write(j.webhookSecret&&j.webhookSecret!=="unset"?"yes":"NO")')
echo "Stored username: $USER   webhook secret stored: $HOOKSET"
[ "$TOKEN" = unset ] && { echo "TOKEN IS NOT SET on live: run scripts/channel-key.sh live telegram"; exit 1; }
echo "--- getMe (is the token valid?)"
curl -s "https://api.telegram.org/bot${TOKEN}/getMe" | node -e 'const r=JSON.parse(require("fs").readFileSync(0));console.log(r.ok?"OK: token works for @"+r.result.username:"FAILED: "+r.description+"  (token revoked or wrong: run scripts/channel-key.sh live telegram with the current token)")'
echo "--- getWebhookInfo (does Telegram know where to send messages?)"
curl -s "https://api.telegram.org/bot${TOKEN}/getWebhookInfo" | node -e 'const r=JSON.parse(require("fs").readFileSync(0)).result||{};console.log("url: "+(r.url||"(NONE: webhook not set)"));console.log("waiting updates: "+r.pending_update_count);if(r.last_error_message)console.log("LAST ERROR: "+r.last_error_message+" at "+new Date(r.last_error_date*1000).toISOString());else console.log("last error: none")'
unset TOKEN J
