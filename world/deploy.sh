#!/usr/bin/env bash
# Deploys the pitch screen to https://greenlight-world.fly.dev (about 2 to 4 min). Owner: the director of this build.
# Stages a copy first (the commit job stashes the tree for a moment now and then), with the media from RUNS/world/media.
set -euo pipefail
cd "$(dirname "$0")"
STAGE=/tmp/glworld-stage
MEDIA=${GL_WORLD_MEDIA:-/bulk3/runs/arctichack/world/media}
rm -rf "$STAGE" && mkdir -p "$STAGE"
rsync -a --exclude node_modules --exclude dist --exclude .cache ./ "$STAGE/"
test -f "$STAGE/src/shell.tsx" && test -f "$STAGE/.env.local" || { echo "stage is incomplete, run again"; exit 1; }
rsync -a "$MEDIA/" "$STAGE/media/"
du -sh "$STAGE" | cut -f1
cd "$STAGE"
hsec exec --only FLY_API_TOKEN -- fly deploy --ha=false --now 2>&1 | tail -25
