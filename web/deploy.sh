#!/usr/bin/env bash
# Deploy the web lane to Fly (app greenlight-arctic, region arn). Stages web/ + creem/ + contracts/ so the image can import the creem lane.
set -euo pipefail
cd "$(dirname "$0")"
REPO="$(cd .. && pwd)"
STAGE="$REPO/web/.stage"
rm -rf "$STAGE" && mkdir -p "$STAGE/web"
rsync -a --exclude node_modules --exclude .stage --exclude data --exclude tools/out ./ "$STAGE/web/"
[ -d "$REPO/creem" ] && rsync -a --exclude node_modules --include '*.ts' --include '*/' --exclude '*' "$REPO/creem/" "$STAGE/creem/" || true
rsync -a "$REPO/contracts/" "$STAGE/contracts/"
cp Dockerfile fly.toml "$STAGE/"
cd "$STAGE"
hsec exec --only FLY_API_TOKEN -- fly deploy --ha=false --now 2>&1 | tail -25
echo "https://greenlight-arctic.fly.dev" > /bulk3/runs/arctichack/env/web_url
