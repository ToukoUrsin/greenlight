#!/usr/bin/env bash
# Puts the studio's site online at https://tomorrowstudio.fly.dev (about 3 min).
# Stages a copy first: the pages, the sheet service, the re-cut and the films from frontend/public/media
# (fill that with tools/mirror_media.py). Files: frontend/deploy/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/tomorrowstudio-stage
test -f "$ROOT/frontend/public/media/manifest.json" || { echo "no films: run python3 frontend/tools/mirror_media.py first"; exit 1; }
rm -rf "$STAGE" && mkdir -p "$STAGE/editor/remotion/public"
rsync -a --exclude node_modules --exclude dist --exclude public/media --exclude '*.tsbuildinfo' "$ROOT/frontend" "$STAGE/"
rsync -a --exclude store --exclude PORT "$ROOT/sheets" "$STAGE/"
rsync -a "$ROOT/contracts" "$ROOT/brief" "$ROOT/recut" "$STAGE/"
rsync -a "$ROOT/editor/remotion/public/fonts" "$STAGE/editor/remotion/public/"
rsync -a "$ROOT/frontend/public/media/" "$STAGE/media/"
cp "$ROOT/frontend/deploy/Dockerfile" "$ROOT/frontend/deploy/fly.toml" "$ROOT/frontend/deploy/start.sh" "$STAGE/"
du -sh "$STAGE" | cut -f1
cd "$STAGE"
hsec exec --only FLY_API_TOKEN -- fly deploy --ha=false --now 2>&1 | tail -25
