#!/usr/bin/env bash
# Register the box's CI runners (T-190, docs/runbooks/home-server.md, "Runner registration"):
#   sudo scripts/home-server/register-runners.sh --version <runner version> --sha256 <tarball sha256>
# Take both from https://github.com/actions/runner/releases (the linux-x64 tarball and its checksum); this
# script does not guess them. Needs the GitHub CLI signed in as a repository admin (registration tokens).
#
# Three instances, `pactlab-home-1..3`, labelled `pactlab-home`, each a system service running as `runner`
# with that user's rootless Docker. Refuses unless GitHub says the repository is private: a self-hosted runner
# on a public repository runs anyone's pull request on the box.
# Re-running replaces the instances in place (--replace). Jobs reach the runners only once the repository
# variable PACTLAB_CI_RUNNER is set (runbook).
set -euo pipefail
cd "$(dirname "$0")/../.."
. scripts/home-server/lib.sh
require_root

VERSION=""
SHA256=""
while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:-}"; shift 2 ;;
    --sha256) SHA256="${2:-}"; shift 2 ;;
    *) die "Unknown option '$1'." ;;
  esac
done
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "--version <x.y.z> from https://github.com/actions/runner/releases is required."
[[ "$SHA256" =~ ^[0-9a-f]{64}$ ]] || die "--sha256 <the linux-x64 tarball's SHA-256 from the release notes> is required."
command -v gh >/dev/null || die "Install the GitHub CLI and sign in (gh auth login) first."

echo "1/4  The repository is private"
require_private_repository
echo "     OK ($REPOSITORY)"

echo "2/4  Runner $VERSION"
file="actions-runner-linux-x64-$VERSION.tar.gz"
cache="/var/cache/pactlab-runner"
mkdir -p "$cache"
[ -s "$cache/$file" ] || curl -fsSL "https://github.com/actions/runner/releases/download/v$VERSION/$file" -o "$cache/$file"
echo "$SHA256  $cache/$file" | sha256sum --check --status || { rm -f "$cache/$file"; die "The runner tarball does not match --sha256."; }
echo "     Checksum OK"

uid="$(id -u "$RUNNER_USER")"
echo "3/4  $RUNNER_INSTANCES instances as $RUNNER_USER"
for n in $(seq 1 "$RUNNER_INSTANCES"); do
  dir="/home/$RUNNER_USER/actions-runner-$n"
  name="$RUNNER_LABEL-$n"
  if [ -f "$dir/.service" ]; then (cd "$dir" && ./svc.sh stop >/dev/null && ./svc.sh uninstall >/dev/null) || true; fi
  install -d -o "$RUNNER_USER" -g "$RUNNER_USER" -m 700 "$dir"
  sudo -u "$RUNNER_USER" tar -xzf "$cache/$file" -C "$dir"
  # Read by the runner into every job: the user's own Docker, and e2e ports of this instance's own, so three
  # jobs on one box never collide (apps/e2e/support/env.ts reads E2E_WEB_PORT and E2E_API_PORT).
  sudo -u "$RUNNER_USER" tee "$dir/.env" >/dev/null <<ENV
DOCKER_HOST=unix:///run/user/$uid/docker.sock
E2E_WEB_PORT=$((3400 + 10 * n))
E2E_API_PORT=$((4400 + 10 * n))
ENV
  token="$(gh api -X POST "repos/$REPOSITORY/actions/runners/registration-token" --jq .token)"
  (cd "$dir" && sudo -u "$RUNNER_USER" ./config.sh --unattended --replace --url "https://github.com/$REPOSITORY" \
    --token "$token" --name "$name" --labels "$RUNNER_LABEL" --work _work)
  unset token
  (cd "$dir" && ./svc.sh install "$RUNNER_USER" >/dev/null && ./svc.sh start >/dev/null)
  echo "     $name: $(cd "$dir" && ./svc.sh status | awk '/Active:/ {print $2}')"
done

echo "4/4  GitHub's view"
gh api "repos/$REPOSITORY/actions/runners" --jq '.runners[] | select(.labels | map(.name) | index("'"$RUNNER_LABEL"'")) | "     \(.name): \(.status)"'
echo
echo "Next: set the repository variable PACTLAB_CI_RUNNER to [\"self-hosted\",\"$RUNNER_LABEL\"] and run ci on a branch."
