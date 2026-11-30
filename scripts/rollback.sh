#!/usr/bin/env bash
# One-command rollback (T-205): dispatch rollback.yml for an environment, to a release tag or the previous
# successful release, and print the run's link. The run waits for the same GitHub Environment approval as a deploy.
#
#   scripts/rollback.sh <dev|qa|stage|live> [release tag or commit] [--dry-run]
set -euo pipefail
ENV_NAME=${1:-}; shift || true
case "$ENV_NAME" in dev|qa|stage|live) ;; prod) ENV_NAME=live ;; *) echo "usage: scripts/rollback.sh <dev|qa|stage|live> [release] [--dry-run]" >&2; exit 2 ;; esac
RELEASE=""; DRY=false
for ARG in "$@"; do case "$ARG" in --dry-run) DRY=true ;; *) RELEASE=$ARG ;; esac; done
command -v gh >/dev/null || { echo "Needs the GitHub CLI (gh), signed in." >&2; exit 2; }
BEFORE=$(gh run list --workflow rollback.yml --limit 1 --json databaseId --jq '.[0].databaseId // 0' 2>/dev/null || echo 0)
gh workflow run rollback.yml --ref main -f environment="$ENV_NAME" -f release="$RELEASE" -f dry_run="$DRY"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  RUN=$(gh run list --workflow rollback.yml --limit 1 --json databaseId,url --jq ".[0] | select(.databaseId != $BEFORE) | .url" 2>/dev/null || true)
  [ -n "$RUN" ] && break
  sleep 2
done
echo "Rollback of $ENV_NAME to ${RELEASE:-the previous release}${DRY:+$( [ "$DRY" = true ] && echo ' (dry run)')} dispatched."
echo "${RUN:-Run link not found yet: gh run list --workflow rollback.yml}"
[ "$ENV_NAME" = dev ] || echo "It waits for the $ENV_NAME environment's approval in GitHub before it changes anything."
