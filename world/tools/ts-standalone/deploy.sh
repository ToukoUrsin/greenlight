#!/usr/bin/env bash
# Veikka's Times Square game on its own link: https://tomorrowstudio-game.fly.dev
# Takes timesquare/ from origin/timesquare as it is (his own interface and sound, no gl-host.js shim), builds it in the
# Fly builder (vite) and serves the static build with nginx. Usage: world/tools/ts-standalone/deploy.sh [git-ref]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(git -C "$HERE" rev-parse --show-toplevel)"
REF="${1:-origin/timesquare}"
STAGE=/tmp/tsq-standalone
git -C "$ROOT" fetch -q origin timesquare || true
rm -rf "$STAGE" && mkdir -p "$STAGE"
git -C "$ROOT" archive "$REF" timesquare | tar -x -C "$STAGE" --strip-components=1 --exclude='timesquare/docs'
cp "$HERE"/{Dockerfile,nginx.conf,fly.toml} "$STAGE/"
printf 'node_modules\ndist\nwasm\ntools\n' > "$STAGE/.dockerignore"
git -C "$ROOT" log -1 --format='%h %ci %s' "$REF" -- timesquare > "$STAGE/public/BUILD.txt"
cd "$STAGE"
hsec exec --only FLY_API_TOKEN -- fly deploy --ha=false --now 2>&1 | tail -25
