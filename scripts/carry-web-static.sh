#!/usr/bin/env bash
# Hot deploys (T-205, ADR 0079): build the web image a release runs from the one the bake just pushed
# (<tag>-build), with the previous three releases' page files (/_next/static) layered in, so a tab opened before
# the deploy still loads its chunks. Files the new build has are never replaced. Run by deploy.yml; needs Docker.
#
#   scripts/carry-web-static.sh <registry> <env> <tag> <previous web tag|none>
#
# Each image lists the files it brought in apps/web/.next/static-releases/<time>-<tag>.txt (outside /_next, so never
# served); the next build keeps the newest three lists of the image before it, and their files.
set -euo pipefail
REGISTRY=${1:?registry}; ENV_NAME=${2:?env}; TAG=${3:?tag}; PREVIOUS=${4:-none}
KEEP=3
REPO="$REGISTRY/pactlab-$ENV_NAME-web"
NEW="$REPO:$TAG-build"
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/new" "$WORK/prev" "$WORK/ctx/carried" "$WORK/ctx/static-releases"

extract() {  # <image> <dir>: its /_next/static files and its release lists
  docker pull --quiet --platform linux/arm64 "$1" >/dev/null
  local id; id=$(docker create --platform linux/arm64 "$1")
  docker cp "$id:/app/apps/web/.next/static" "$2/static"
  docker cp "$id:/app/apps/web/.next/static-releases" "$2/releases" 2>/dev/null || mkdir -p "$2/releases"
  docker rm "$id" >/dev/null
}
files_in() { (cd "$1" && find . -type f | sed 's#^\./##' | LC_ALL=C sort); }

extract "$NEW" "$WORK/new"
files_in "$WORK/new/static" > "$WORK/ctx/static-releases/$(date -u +%Y%m%d%H%M%S)-$TAG.txt"

CARRIED=0
if [ "$PREVIOUS" != none ] && [ "$PREVIOUS" != "$TAG" ]; then
  extract "$REPO:$PREVIOUS" "$WORK/prev"
  # An image from before T-205 has no lists: all its files are one release.
  if [ -z "$(ls -A "$WORK/prev/releases")" ]; then files_in "$WORK/prev/static" > "$WORK/prev/releases/00000000000000-$PREVIOUS.txt"; fi
  for LIST in $(ls "$WORK/prev/releases" | LC_ALL=C sort | tail -n "$KEEP"); do
    cp "$WORK/prev/releases/$LIST" "$WORK/ctx/static-releases/$LIST"
    while IFS= read -r FILE; do
      case "$FILE" in ''|/*|*..*) continue ;; esac              # never outside the static folder
      [ -e "$WORK/new/static/$FILE" ] && continue               # the new build's own file wins
      [ -e "$WORK/prev/static/$FILE" ] || continue
      [ -e "$WORK/ctx/carried/$FILE" ] && continue
      mkdir -p "$WORK/ctx/carried/$(dirname -- "$FILE")"   # -- : Next.js build ids can start with "-"
      cp "$WORK/prev/static/$FILE" "$WORK/ctx/carried/$FILE"
      CARRIED=$((CARRIED + 1))
    done < "$WORK/prev/releases/$LIST"
  done
fi

cat > "$WORK/ctx/Dockerfile" <<DOCKERFILE
FROM $NEW
COPY --chown=node:node carried/ /app/apps/web/.next/static/
COPY --chown=node:node static-releases/ /app/apps/web/.next/static-releases/
DOCKERFILE
docker buildx build --platform linux/arm64 --provenance=false --tag "$REPO:$TAG" --push "$WORK/ctx"
echo "web $TAG: carried $CARRIED page files from ${PREVIOUS} (its last $KEEP releases); release lists: $(ls "$WORK/ctx/static-releases" | wc -l | tr -d ' ')"
