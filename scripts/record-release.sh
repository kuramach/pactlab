#!/usr/bin/env bash
# Record the release that now runs (T-205): its commit, tag and the four image tags, newest first in
# /pactlab/<env>/releases, so rollback.yml can go back without a build. Run by deploy.yml and rollback.yml after
# the smoke test and the bake.
#
#   scripts/record-release.sh <env> <stack> <outputs.json> <sha> <version|""> <run url> <deploy|rollback>
set -euo pipefail
ENV_NAME=${1:?env}; STACK=${2:?stack}; OUTPUTS=${3:?outputs.json}; SHA=${4:?sha}; VERSION=${5:-}; RUN=${6:-}; VIA=${7:-deploy}
PARAMETER="/pactlab/$ENV_NAME/releases"
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
out() { node -e "console.log(require(process.argv[1])[process.argv[2]][process.argv[3]] ?? '')" "$OUTPUTS" "$STACK" "$1"; }
# The newest migration in that commit: what its schema expects.
MIGRATION=$(git ls-tree --name-only "$SHA" packages/db/prisma/migrations/ 2>/dev/null | sed 's#.*/##' | grep -v '\.toml$' | LC_ALL=C sort | tail -1 || true)
aws ssm get-parameter --name "$PARAMETER" --query Parameter.Value --output text > "$WORK/history.json" 2>/dev/null || echo '[]' > "$WORK/history.json"
node -e '
  const [sha, version, web, api, worker, tools, migration, run, via] = process.argv.slice(1);
  process.stdout.write(JSON.stringify({ sha, version: version || null, images: { web, api, worker, tools }, migration: migration || null, at: new Date().toISOString(), run: run || null, via }));
' "$SHA" "$VERSION" "$(out WebImageTag)" "$(out ApiImageTag)" "$(out WorkerImageTag)" "$(out ToolsImageTag)" "$MIGRATION" "$RUN" "$VIA" > "$WORK/record.json"
pnpm --silent --filter @pactlab/cdk exec tsx bin/releases.ts record "$ENV_NAME" "$WORK/history.json" "$WORK/record.json" > "$WORK/next.json"
aws ssm put-parameter --name "$PARAMETER" --type String --overwrite --value "file://$WORK/next.json" >/dev/null
echo "Recorded $VIA of ${VERSION:-${SHA:0:8}} in $PARAMETER"
