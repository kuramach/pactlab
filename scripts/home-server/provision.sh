#!/usr/bin/env bash
# Provision the home box from a fresh Ubuntu Server LTS install (T-190, docs/runbooks/home-server.md).
# Run once as root from a checkout of this repository, on the box, by Kumar:
#   sudo scripts/home-server/provision.sh [--cockpit]
# Safe to run again (every step checks first). It never registers a runner, never writes a secret and never
# touches AWS: those are separate, ordered steps in the runbook.
#
# What it does:
#   - Docker from Docker's own apt repository, run ROOTLESS per user: the system daemon is turned off and
#     nobody joins the `docker` group (that group is root on the box, and would let CI read the env secrets).
#   - Two users with no sudo: `runner` (CI only) and `envs` (environment stacks), each with its own Docker,
#     home directories closed to each other, and lingering so their services return after a reboot.
#   - SSH by key only, from the tailnet only; the firewall refuses every other inbound connection.
#   - Wake-on-LAN on both 2.5GbE ports; security updates and their reboots unattended.
#   - The system libraries Playwright's Chromium needs, so CI jobs never need sudo.
set -euo pipefail
cd "$(dirname "$0")/../.."
. scripts/home-server/lib.sh
require_root

COCKPIT=false
for argument in "$@"; do
  case "$argument" in --cockpit) COCKPIT=true ;; *) die "Unknown option '$argument'." ;; esac
done
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "This script is for Ubuntu Server LTS (found ${ID:-unknown})."
[ "$(uname -m)" = x86_64 ] || die "Expected the x86_64 box (found $(uname -m))."
ADMIN_USER="${SUDO_USER:-}"
[ -n "$ADMIN_USER" ] && [ "$ADMIN_USER" != root ] || die "Run with sudo from your own admin account (its SSH key is the one kept)."
[ -s "/home/$ADMIN_USER/.ssh/authorized_keys" ] || die "Add your SSH public key to /home/$ADMIN_USER/.ssh/authorized_keys first: password sign-in is turned off below."

step() { echo; echo "== $*"; }

step "Packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl gnupg jq git xz-utils uidmap dbus-user-session slirp4netns \
  fuse-overlayfs postgresql-client ethtool ufw unattended-upgrades openssh-server

step "Docker (Docker's apt repository)"
install -m 0755 -d /etc/apt/keyrings
if [ ! -s /etc/apt/keyrings/docker.asc ]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  >/etc/apt/sources.list.d/docker.list
apt-get update -q
apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin docker-ce-rootless-extras
# Rootless only: the system daemon (and its socket) stay off.
systemctl disable --now docker.service docker.socket 2>/dev/null || true
rm -f /var/run/docker.sock

step "Users: $RUNNER_USER (CI) and $ENVS_USER (environments)"
for user in "$RUNNER_USER" "$ENVS_USER"; do
  id "$user" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$user"
  passwd --lock "$user" >/dev/null
  chmod 700 "/home/$user"
  for group in sudo docker; do gpasswd --delete "$user" "$group" >/dev/null 2>&1 || true; done
  # useradd gives each user its own subordinate id range (login.defs), so one user's containers never
  # map onto the other's files. Rootless Docker needs it.
  grep -q "^$user:" /etc/subuid && grep -q "^$user:" /etc/subgid || die "$user has no /etc/subuid and /etc/subgid range."
  loginctl enable-linger "$user"
done

step "Rootless Docker per user"
for user in "$RUNNER_USER" "$ENVS_USER"; do
  uid="$(id -u "$user")"
  for _ in $(seq 1 20); do [ -d "/run/user/$uid" ] && break; sleep 1; done
  as_user=(sudo -iu "$user" env XDG_RUNTIME_DIR="/run/user/$uid" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus")
  if ! "${as_user[@]}" systemctl --user is-enabled docker.service >/dev/null 2>&1; then
    "${as_user[@]}" dockerd-rootless-setuptool.sh install
  fi
  "${as_user[@]}" systemctl --user enable --now docker.service
  profile="/home/$user/.profile"
  grep -q DOCKER_HOST "$profile" 2>/dev/null || echo "export DOCKER_HOST=unix:///run/user/$uid/docker.sock" >>"$profile"
done

step "SSH: keys only, no root, $ADMIN_USER only"
cat >/etc/ssh/sshd_config.d/10-pactlab.conf <<SSHD
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowUsers $ADMIN_USER
SSHD
sshd -t
systemctl reload ssh

step "Tailscale"
if ! command -v tailscale >/dev/null; then curl -fsSL https://tailscale.com/install.sh | sh; fi
tailscale status >/dev/null 2>&1 || echo "   Not signed in yet: run 'sudo tailscale up' and approve the box in the Tailscale admin console."

step "Firewall: nothing inbound except SSH (and Cockpit) over the tailnet"
ufw --force default deny incoming
ufw --force default allow outgoing
ufw allow in on tailscale0 to any port 22 proto tcp
if [ "$COCKPIT" = true ]; then
  apt-get install -y -q --no-install-recommends cockpit
  ufw allow in on tailscale0 to any port 9090 proto tcp
fi
ufw --force enable

step "Wake-on-LAN on every wired port"
cat >/etc/systemd/system/pactlab-wol@.service <<'UNIT'
[Unit]
Description=Wake-on-LAN (magic packet) on %i
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/sbin/ethtool -s %i wol g

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
for path in /sys/class/net/*; do
  name="$(basename "$path")"
  [ -e "$path/device" ] && [ ! -d "$path/wireless" ] || continue
  systemctl enable --now "pactlab-wol@$name.service"
  echo "   $name: $(cat "$path/address")  $(ethtool "$name" | awk '/Wake-on:/ {print}' | tail -1)"
done

step "Security updates, with unattended reboots at 04:30"
cat >/etc/apt/apt.conf.d/52pactlab-unattended <<'APT'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
APT
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT

step "Playwright's system libraries for Chromium (the version apps/e2e pins)"
PLAYWRIGHT="$(jq -r '.devDependencies["@playwright/test"]' apps/e2e/package.json)"
NODE_VERSION="$(sed -n 's/^ARG NODE_IMAGE=node:\([0-9.]*\)-.*/\1/p' infra/docker/Dockerfile)"
[ -n "$PLAYWRIGHT" ] && [ -n "$NODE_VERSION" ] || die "Could not read the Playwright or Node version from the repository."
NODE_DIR="/opt/pactlab-node-$NODE_VERSION"
if [ ! -x "$NODE_DIR/bin/node" ]; then
  work="$(mktemp -d)"
  file="node-v$NODE_VERSION-linux-x64.tar.xz"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$file" -o "$work/$file"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" -o "$work/SHASUMS256.txt"
  (cd "$work" && grep " $file\$" SHASUMS256.txt | sha256sum --check --status) || die "Node $NODE_VERSION failed its checksum."
  mkdir -p "$NODE_DIR" && tar -xJf "$work/$file" -C "$NODE_DIR" --strip-components=1
  rm -rf "$work"
fi
PATH="$NODE_DIR/bin:$PATH" npx --yes "playwright@$PLAYWRIGHT" install-deps chromium

echo
echo "Provisioned. Next (runbook, in order): Tailscale sign-in, the BIOS checks (Wake-on-LAN, Auto Power On),"
echo "the private-flip checklist, then scripts/home-server/register-runners.sh."
