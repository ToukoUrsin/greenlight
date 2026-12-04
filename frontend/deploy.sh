#!/usr/bin/env bash
# Puts the studio's site online at https://tomorrowsstudio.com (Fly app tomorrowstudio; about 3 min, the site is away for about 10 s).
# Production follows main: frontend/deploy/auto.sh (unit arctic-site-deploy on the box) runs this script for every push to main that
# changes the site, with SITE_SRC set to an export of the pushed commit. So the way to change the site is: commit, push to main.
# By hand (no SITE_SRC) it deploys the working tree as it is, and the next push to main that changes the site replaces that with main.
# Stages a copy first: the pages, the sheet service and the re-cut. Files: frontend/deploy/.
# The snapshot (frontend/public/data/snapshot.json) always comes from this checkout, never from the commit: the night publisher keeps
# this copy in step with the live site, git has it only as of the last commit.
# The films are NOT in the image: they live on the machine's /data volume, where the night publisher puts them
# (after a deploy run: bun pipeline/night-publish.ts --heal; auto.sh does). With all films the image passed Fly's 8 GiB limit
# on 4.12.2026 and the machine refused it. For a new, empty volume only: SEED_FILMS=1 copies frontend/public/media in.
# What is live: https://tomorrowsstudio.com/version.txt (the commit, or "working tree" after a deploy by hand).
# SITE_STAGE: where the copy is staged. SITE_DRY=1: stage only, no deploy.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${SITE_SRC:-$ROOT}"
STAGE="${SITE_STAGE:-/tmp/tomorrowstudio-stage}"
# The publisher's own lock (pipeline/night-publish.ts, withLock('site')): no film is pushed to a machine that is being replaced and the
# snapshot is not copied half-written. Held until this script ends; fly itself does not get it (9>&-).
LOCK="${GL_RUNS:-/bulk3/runs/arctichack}/pipeline/night-publish/locks/site.lock"
mkdir -p "$(dirname "$LOCK")"
exec 9>>"$LOCK"
flock -x -w 1500 9 || { echo "the site lock was held for 25 min (a publish?): not deployed"; exit 1; }
if [ "$SRC" = "$ROOT" ] && [ -n "$(git -C "$ROOT" --no-optional-locks status --porcelain -- frontend sheets contracts brief recut ':(exclude)frontend/public/data/snapshot.json' ':(exclude)frontend/tsconfig.tsbuildinfo' 2>/dev/null)" ]; then
  echo "note: the working tree has site changes that are not committed. They go live now, and the next push to main that changes the site removes them again: commit and push them."
fi
rm -rf "$STAGE" && mkdir -p "$STAGE/editor/remotion/public"
rsync -a --exclude node_modules --exclude dist --exclude public/media --exclude '*.tsbuildinfo' "$SRC/frontend" "$STAGE/"
rsync -a --exclude store --exclude PORT "$SRC/sheets" "$STAGE/"
rsync -a "$SRC/contracts" "$SRC/brief" "$SRC/recut" "$STAGE/"
rsync -a "$SRC/editor/remotion/public/fonts" "$STAGE/editor/remotion/public/"
if [ "$SRC" != "$ROOT" ]; then
  cp "$ROOT/frontend/public/data/snapshot.json" "$STAGE/frontend/public/data/snapshot.json"
  if [ -f "$ROOT/frontend/public/data/wall-allow.json" ]; then cp "$ROOT/frontend/public/data/wall-allow.json" "$STAGE/frontend/public/data/"; fi
fi
node -e 'const n = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).biz.length; if (!(n > 0)) { console.error("snapshot has no businesses"); process.exit(1) } console.log("snapshot: " + n + " businesses")' "$STAGE/frontend/public/data/snapshot.json"
if [ -n "${SITE_SHA:-}" ]; then WHAT="$SITE_SHA"; else WHAT="working tree at $(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"; fi
printf '%s %s\n' "$WHAT" "$(date -u +%FT%TZ)" > "$STAGE/frontend/public/version.txt"
mkdir -p "$STAGE/media"
if [ "${SEED_FILMS:-0}" = 1 ]; then rsync -a "$ROOT/frontend/public/media/" "$STAGE/media/"; fi
cp "$SRC/frontend/deploy/Dockerfile" "$SRC/frontend/deploy/fly.toml" "$SRC/frontend/deploy/start.sh" "$STAGE/"
du -sh "$STAGE" | cut -f1
if [ "${SITE_DRY:-0}" = 1 ]; then echo "staged only (SITE_DRY=1): $STAGE"; exit 0; fi
cd "$STAGE"
# The token reaches only this app (hsec TOMORROWSTUDIO_FLY_DEPLOY_TOKEN), and -a is forced: a pushed fly.toml cannot send the deploy elsewhere.
grep -Eq "^app *= *['\"]tomorrowstudio['\"]" fly.toml || { echo "fly.toml names another app: not deployed"; exit 1; }
{ grep -Eq "source *= *['\"]ts_data['\"]" fly.toml && grep -Eq "destination *= *['\"]/data['\"]" fly.toml; } || { echo "fly.toml no longer mounts the volume ts_data at /data (films, orders): not deployed"; exit 1; }
hsec exec --only TOMORROWSTUDIO_FLY_DEPLOY_TOKEN -- sh -c 'FLY_API_TOKEN="$TOMORROWSTUDIO_FLY_DEPLOY_TOKEN" exec fly deploy -a tomorrowstudio --ha=false --now' 9>&- 2>&1 | tail -25
exec 9>&-   # the new machine runs: the publisher may go on

# After every deploy: is the site up, do an owner's pages open, does the film play, can somebody pay?
echo
echo "Smoke test of the live site (frontend/tools/smoke.sh):"
"$SRC/frontend/tools/smoke.sh" || { echo "SMOKE TEST FAILED: read the lines marked FAIL above before anybody is sent a link"; exit 1; }
