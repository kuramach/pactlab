#!/usr/bin/env bash
# Print Pactlab's Slack or Teams app manifest for live (docs/runbooks/chat-apps.md), ready to paste.
#   scripts/chat-app-manifest.sh slack                 # paste into api.slack.com/apps → Create New App → From a manifest
#   scripts/chat-app-manifest.sh teams <Microsoft App ID>   # save as manifest.json in the Teams app package
set -euo pipefail
KIND="${1:?slack or teams}"
ORIGIN="${ORIGIN:-https://app.pactlab.ai}"
cd "$(dirname "$0")/.."
case "$KIND" in
  slack) pnpm --silent --filter @pactlab/api exec tsx -e "import('@pactlab/connectors').then(m => console.log(JSON.stringify(m.slackAppManifest({ apiOrigin: '$ORIGIN', webOrigin: '$ORIGIN' }), null, 2)))" ;;
  teams) ID="${2:?the bot's Microsoft App ID}"; [[ "$ID" =~ ^[0-9a-fA-F-]{36}$ ]] || { echo "That doesn't look like a Microsoft App ID (a GUID)." >&2; exit 1; }
    pnpm --silent --filter @pactlab/api exec tsx -e "import('@pactlab/connectors').then(m => console.log(JSON.stringify(m.teamsAppManifest({ botAppId: '$ID', version: '1.0.0', webOrigin: '$ORIGIN' }), null, 2)))" ;;
  *) echo "slack or teams" >&2; exit 2 ;;
esac
