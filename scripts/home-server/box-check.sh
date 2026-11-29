#!/usr/bin/env bash
# The box's unattended-return check (T-190, runbook "Reboot test"): run as root after a power cycle,
# without touching anything, and it says whether CI and every environment came back on their own.
#   sudo scripts/home-server/box-check.sh
# Exits non-zero when anything is missing, so it can also run from a timer or over SSH.
set -uo pipefail
cd "$(dirname "$0")/../.."
. scripts/home-server/lib.sh
require_root

failed=0
check() { if eval "$2" >/dev/null 2>&1; then echo "ok    $1"; else echo "FAIL  $1"; failed=1; fi; }

echo "Up since $(uptime -s)"
check "no system Docker daemon (rootless only)" "! systemctl is-active --quiet docker.service"
check "firewall on" "ufw status | grep -q 'Status: active'"
check "tailscale connected" "tailscale status"
for user in "$RUNNER_USER" "$ENVS_USER"; do
  uid="$(id -u "$user")"
  check "$user lingers (services start at boot)" "loginctl show-user $user --property=Linger | grep -q yes"
  check "$user's rootless Docker" "sudo -u $user env XDG_RUNTIME_DIR=/run/user/$uid DOCKER_HOST=unix:///run/user/$uid/docker.sock docker info"
done
for n in $(seq 1 "$RUNNER_INSTANCES"); do
  check "runner $RUNNER_LABEL-$n" "systemctl list-units --plain --no-legend --state=active 'actions.runner.*' | grep -q -- '\.$RUNNER_LABEL-$n\.service'"
done
check "the runner user cannot read the env secrets" "! sudo -u $RUNNER_USER test -r /home/$ENVS_USER/.config/pactlab"
envs_uid="$(id -u "$ENVS_USER")"
status="$(sudo -iu "$ENVS_USER" env XDG_RUNTIME_DIR="/run/user/$envs_uid" DOCKER_HOST="unix:///run/user/$envs_uid/docker.sock" ~"$ENVS_USER"/src/pactlab/scripts/home-server/env.sh status 2>&1)"
echo "$status" | sed 's/^/      /'
echo "$status" | grep -q 'FAILING\|not running' && failed=1
for env in $HOME_ENVIRONMENTS; do echo "$status" | grep -q "^$env  /health OK" || { echo "FAIL  $env /health"; failed=1; }; done
exit "$failed"
