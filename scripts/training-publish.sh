#!/usr/bin/env bash
# Publish an approved training video to pactlab.ai/training (T-090, training/README.md). Kumar runs this.
#   scripts/training-publish.sh <video> <version>    # e.g. core-1-run-your-first-pact v1
# Uploads training/<video>/build/{video.mp4,captions.vtt,chapters.vtt,poster.jpg} to the site bucket under
# training/media/<video>/<version>/ (a new version folder per render, so the files are cached for good),
# then prints the media block for training/series.json. The site deploy never prunes training/media/.
# Uses your AWS sign-in (scripts/aws.sh login); the site lives in the dev account (infra/cdk/config/site.ts).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VIDEO="${1:?video id, e.g. core-1-run-your-first-pact}"
VERSION="${2:?version folder, e.g. v1 (a new one for every re-render)}"
[[ "$VIDEO" =~ ^[a-z0-9-]+$ ]] || { echo "Not a video id: $VIDEO" >&2; exit 2; }
[[ "$VERSION" =~ ^v[0-9]+$ ]] || { echo "The version is v1, v2, …" >&2; exit 2; }
BUILD="$ROOT/training/$VIDEO/build"
for file in video.mp4 captions.vtt chapters.vtt poster.jpg media.json; do
  [ -f "$BUILD/$file" ] || { echo "Missing $BUILD/$file: render it first (node scripts/training/render.ts $VIDEO)." >&2; exit 1; }
done

# Only what Kumar approved goes public: the series file says so, in git.
STATUS=$(node -e 'const s=require(process.argv[1]);const e=s.entries.find(x=>x.id===process.argv[2]);console.log(e?e.status:"missing")' "$ROOT/training/series.json" "$VIDEO")
case "$STATUS" in approved | published) ;; *) echo "$VIDEO is '$STATUS' in training/series.json; only an approved video is published." >&2; exit 1 ;; esac
grep -q '^- \[x\] Kumar' "$ROOT/training/$VIDEO/qc.md" || { echo "training/$VIDEO/qc.md has no Kumar sign-off ticked." >&2; exit 1; }

export AWS_PROFILE=pactlab-dev AWS_REGION=us-east-2 AWS_PAGER=""
aws sts get-caller-identity >/dev/null 2>&1 || { echo "Not signed in. Run: scripts/aws.sh login" >&2; exit 1; }
out() { aws cloudformation describe-stacks --stack-name PactlabSite --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
BUCKET=$(out BucketName)
[ -n "$BUCKET" ] && [ "$BUCKET" != None ] || { echo "The site stack has no BucketName output yet; deploy the site once with this change." >&2; exit 1; }
PREFIX="training/media/$VIDEO/$VERSION"
if aws s3api head-object --bucket "$BUCKET" --key "$PREFIX/video.mp4" >/dev/null 2>&1; then
  echo "$PREFIX already exists; a re-render gets a new version folder (v$(( ${VERSION#v} + 1 )))." >&2
  exit 1
fi

put() { aws s3 cp "$BUILD/$1" "s3://$BUCKET/$PREFIX/$1" --content-type "$2" --cache-control 'public, max-age=31536000, immutable' --only-show-errors; }
put video.mp4 video/mp4
put captions.vtt 'text/vtt; charset=utf-8'
put chapters.vtt 'text/vtt; charset=utf-8'
put poster.jpg image/jpeg
echo "Uploaded to https://pactlab.ai/$PREFIX/"

PRODUCT=$(node -e 'try{console.log(require(process.argv[1]).productVersion)}catch{console.log("unknown")}' "$ROOT/training/$VIDEO/captures/manifest.json")
node -e 'const m=require(process.argv[1]);console.log(JSON.stringify({version:process.argv[2],productVersion:process.argv[3],...m},null,2))' "$BUILD/media.json" "$VERSION" "$PRODUCT"
echo "Put that block in training/series.json as this video's \"media\", set its status to \"published\", and open a PR: the site lists it on the next deploy."
