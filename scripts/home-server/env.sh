#!/usr/bin/env bash
# The home environments (T-190, docs/runbooks/home-server.md), run as the `envs` user on the box:
#   env.sh init <env>               secrets file (generated values; AWS keys left for you) and the source clone
#   env.sh edge                     start Caddy and the Cloudflare tunnel
#   env.sh deploy <env> [ref]       build that commit, migrate, then move the services (default: origin/main)
#   env.sh seed <env> [--reset]     dev, qa: synthetic seed + demo organization; stage: demo organization only
#   env.sh follow-main              deploy dev when origin/main moved (the systemd timer runs it)
#   env.sh backup <env>             a pg_dump of the environment's database, keeping the last 7
#   env.sh status                   what runs, and each environment's /health through Caddy
#   env.sh timers                   install the dev follow-main and nightly backup timers (user units)
# Live is never here: it stays on AWS, and the box holds no production credentials.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
. "$ROOT/scripts/home-server/lib.sh"
require_user "$ENVS_USER"

CONFIG="$HOME/.config/pactlab"
STATE="$HOME/.local/state/pactlab"
SOURCE="$HOME/src/pactlab"
COMPOSE_DIR="$ROOT/infra/home-server/compose"
export DOCKER_HOST="${DOCKER_HOST:-unix:///run/user/$(id -u)/docker.sock}"
export PACTLAB_CADDY_ROOT="$STATE/caddy-root.crt"
mkdir -p "$STATE"

secrets_file() { echo "$CONFIG/$1.secrets.env"; }

compose() {
  local env="$1" tag; shift
  tag="$(cat "$STATE/$env.release" 2>/dev/null || echo none)"
  PACTLAB_SECRETS="$(secrets_file "$env")" PACTLAB_TAG="${PACTLAB_TAG:-$tag}" docker compose \
    --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/env.yml" \
    --env-file "$ROOT/infra/home-server/env/$env.env" --env-file "$(secrets_file "$env")" "$@"
}

edge() { docker compose --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/edge.yml" --env-file "$ROOT/infra/home-server/env/edge.env" "$@"; }

# /health of one environment, through Caddy exactly as the tunnel reaches it.
health() { edge exec -T caddy wget -qO- --header "Host: app.$1.pactlab.ai" http://localhost/health >/dev/null 2>&1; }

require_secrets() {
  local file key
  file="$(secrets_file "$1")"
  [ -f "$file" ] || die "No $file: run env.sh init $1 first."
  [ "$(stat -c %a "$file")" = 600 ] || die "$file must be mode 600 (chmod 600 it)."
  for key in DB_OWNER_PASSWORD DB_PASSWORD AUTH_TOKEN_SECRET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY DOCUMENT_BUCKET DOCUMENT_KMS_KEY_ID; do
    grep -q "^$key=." "$file" || die "$file has no value for $key (runbook: secrets per environment)."
  done
  # The box never holds production credentials: a key is accepted only for the stage account it was made in.
  if grep -qi '^AWS_PROFILE=.*prod' "$file"; then die "$file names a production profile: never on the box."; fi
}

cmd_init() {
  local env="$1" file
  home_environment "$env"
  install -d -m 700 "$CONFIG"
  file="$(secrets_file "$env")"
  if [ ! -f "$file" ]; then
    umask 077
    {
      echo "# $env secrets on the home box (T-190). Names: infra/home-server/env/secrets.env.example. Never copied off the box."
      for key in DB_OWNER_PASSWORD DB_PASSWORD AUTH_TOKEN_SECRET; do echo "$key=$(openssl rand -hex 32)"; done
      for key in AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY DOCUMENT_BUCKET DOCUMENT_KMS_KEY_ID; do echo "$key="; done
    } >"$file"
    chmod 600 "$file"
    echo "Wrote $file. Add the four AWS values (runbook: secrets per environment)."
  else
    echo "$file exists; left as it is."
  fi
  if [ ! -d "$SOURCE/.git" ]; then
    mkdir -p "$(dirname "$SOURCE")"
    # Read-only deploy key (runbook): this user can fetch the repository and nothing else.
    git clone --quiet "git@github.com:$REPOSITORY.git" "$SOURCE"
  fi
}

cmd_edge() {
  grep -q '^CLOUDFLARED_VERSION=.' "$ROOT/infra/home-server/env/edge.env" || die "Pin CLOUDFLARED_VERSION in infra/home-server/env/edge.env first."
  local credentials="$CONFIG/cloudflared/credentials.json"
  [ -f "$credentials" ] || die "No $credentials (runbook: create the tunnel)."
  CLOUDFLARED_CREDENTIALS="$credentials" edge up -d --wait
  # The web servers trust Caddy's internal CA when they call their own API (compose/env.yml).
  edge exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$PACTLAB_CADDY_ROOT.new"
  grep -q "BEGIN CERTIFICATE" "$PACTLAB_CADDY_ROOT.new" || die "Caddy's internal CA is not there yet; run env.sh edge again in a moment."
  chmod 644 "$PACTLAB_CADDY_ROOT.new" && mv "$PACTLAB_CADDY_ROOT.new" "$PACTLAB_CADDY_ROOT"
  echo "Edge up: Caddy and the tunnel."
}

cmd_deploy() {
  local env="$1" ref="${2:-origin/main}" sha tag work branch_note=""
  home_environment "$env"
  require_secrets "$env"
  [ -f "$PACTLAB_CADDY_ROOT" ] || die "Start the edge first: env.sh edge."
  git -C "$SOURCE" fetch --quiet --prune origin
  sha="$(git -C "$SOURCE" rev-parse --verify "$ref^{commit}")" || die "Unknown ref '$ref'."
  # The promotion rules of ADR 0019: qa deploys main only; dev and stage any branch (stage says so).
  if ! git -C "$SOURCE" merge-base --is-ancestor "$sha" origin/main; then
    case "$env" in
      qa) die "qa deploys main only; $ref is not on origin/main." ;;
      stage) branch_note=" (a branch, not main: one customer branch on stage at a time)" ;;
    esac
  fi
  tag="${sha:0:12}"
  echo "1/4  Build $tag for $env$branch_note"
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' RETURN
  git -C "$SOURCE" archive "$sha" | tar -x -C "$work"
  # The box is x86_64; AWS builds arm64. Same Dockerfile, same targets.
  (cd "$work" && REGISTRY=pactlab-home ENV_NAME="$env" TAG="$tag" APP_ENV="$env" ORIGIN="https://app.$env.pactlab.ai" \
    docker buildx bake -f infra/docker/docker-bake.hcl --set '*.platform=linux/amd64' --load server tools web)
  echo "2/4  Database and Redis"
  PACTLAB_TAG="$tag" compose "$env" up -d --wait postgres redis
  echo "3/4  Migrate"
  PACTLAB_TAG="$tag" compose "$env" run --rm migrate
  echo "4/4  Services"
  PACTLAB_TAG="$tag" compose "$env" up -d --wait --remove-orphans api worker web
  echo "$tag" >"$STATE/$env.release"
  for _ in $(seq 1 30); do health "$env" && break; sleep 5; done
  health "$env" || die "$env is up but /health does not answer through Caddy."
  echo "$env runs $tag. Open https://app.$env.pactlab.ai"
}

cmd_seed() {
  local env="$1" reset="${2:-}"
  home_environment "$env"
  require_secrets "$env"
  case "$reset" in '' | --reset) ;; *) die "Unknown option '$reset': use --reset." ;; esac
  [ -f "$STATE/$env.release" ] || die "Deploy $env first."
  # Synthetic data only (rule 7): the full seed runs in dev and qa; stage gets only the demo organization,
  # as on AWS (src/ops/seed-deployed.ts refuses stage itself).
  if [ "$env" != stage ]; then compose "$env" run --rm ops ./node_modules/.bin/tsx src/ops/seed-deployed.ts; fi
  compose "$env" run --rm ops ./node_modules/.bin/tsx src/ops/demo-org.ts ${reset:+"$reset"}
}

cmd_follow_main() {
  local main
  [ -f "$(secrets_file dev)" ] || exit 0
  git -C "$SOURCE" fetch --quiet origin main
  main="$(git -C "$SOURCE" rev-parse origin/main)"
  [ "${main:0:12}" = "$(cat "$STATE/dev.release" 2>/dev/null)" ] && exit 0
  cmd_deploy dev origin/main
}

cmd_backup() {
  local env="$1" dir
  home_environment "$env"
  [ -f "$STATE/$env.release" ] || { echo "$env is not deployed; nothing to back up."; return 0; }
  dir="$HOME/backups/$env"
  install -d -m 700 "$dir"
  compose "$env" exec -T postgres pg_dump -U pactlab_owner -d pactlab -Fc >"$dir/$(date -u +%Y%m%dT%H%M%SZ).dump"
  ls -1t "$dir"/*.dump | tail -n +8 | xargs -r rm -f
  echo "Backed up $env ($(ls -1 "$dir"/*.dump | wc -l) kept in $dir)."
}

cmd_status() {
  local env
  edge ps --format '{{.Service}} {{.State}}' 2>/dev/null | sed 's/^/edge  /' || echo "edge  not running"
  for env in $HOME_ENVIRONMENTS; do
    if [ -f "$(secrets_file "$env")" ] && [ -f "$STATE/$env.release" ]; then
      compose "$env" ps --format '{{.Service}} {{.State}}' | sed "s/^/$env  /"
      if health "$env"; then echo "$env  /health OK ($(cat "$STATE/$env.release"))"; else echo "$env  /health FAILING"; fi
    else
      echo "$env  not deployed"
    fi
  done
}

cmd_timers() {
  local units="$HOME/.config/systemd/user" env
  install -d "$units"
  cp "$ROOT"/infra/home-server/systemd/pactlab-* "$units/"
  systemctl --user daemon-reload
  systemctl --user enable --now pactlab-dev-follow.timer
  for env in $HOME_ENVIRONMENTS; do systemctl --user enable --now "pactlab-backup@$env.timer"; done
  systemctl --user list-timers 'pactlab-*' --no-pager
}

command="${1:-}"
shift || true
case "$command" in
  init) cmd_init "${1:-}" ;;
  edge) cmd_edge ;;
  deploy) cmd_deploy "${1:-}" "${2:-origin/main}" ;;
  seed) cmd_seed "${1:-}" "${2:-}" ;;
  follow-main) cmd_follow_main ;;
  backup) cmd_backup "${1:-}" ;;
  status) cmd_status ;;
  timers) cmd_timers ;;
  *) sed -n '2,11p' "$0" >&2; exit 2 ;;
esac
