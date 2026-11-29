#!/usr/bin/env bash
# Shared by the home-server scripts (T-190, docs/runbooks/home-server.md). Sourced, never run.

# The only environments the box ever holds. Live stays on AWS: no script here accepts it.
HOME_ENVIRONMENTS="dev qa stage"
RUNNER_USER=runner
ENVS_USER=envs
RUNNER_LABEL=pactlab-home
RUNNER_INSTANCES=3
REPOSITORY="${PACTLAB_REPOSITORY:-kuramach/pactlab}"

die() { echo "$*" >&2; exit 1; }

home_environment() {
  case "${1:-}" in
    dev | qa | stage) ;;
    live | prod | production) die "Live stays on AWS: the home box never runs it, and holds no production credentials." ;;
    *) die "Unknown environment '${1:-}': use dev, qa or stage." ;;
  esac
}

require_root() { [ "$(id -u)" = 0 ] || die "Run this as root (sudo)."; }
require_user() { [ "$(id -un)" = "$1" ] || die "Run this as the '$1' user (sudo -iu $1)."; }

# GitHub warns never to attach a self-hosted runner to a public repository: anyone could open a pull request
# and run code on the box. Refuse unless GitHub itself says the repository is private.
require_private_repository() {
  local private
  private="$(gh api "repos/$REPOSITORY" --jq .private 2>/dev/null)" || die "Could not read $REPOSITORY with the GitHub CLI (gh auth login first)."
  [ "$private" = true ] || die "$REPOSITORY is public. Flip it private first (runbook: the private-flip checklist); no runner is attached to a public repository."
}
