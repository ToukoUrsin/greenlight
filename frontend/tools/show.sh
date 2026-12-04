#!/usr/bin/env bash
# One command to show the product on this machine: the sheet service, a fresh build of the pages,
# and the demo business reset to its first sheet. Safe to run again; it reuses what is already up.
#   frontend/tools/show.sh [slug] [reset]      (default slug: kaffaroastery; 'reset' forgets that business's edits)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SLUG="${1:-kaffaroastery}"
PORT=4180

up() { curl -s -m 2 -o /dev/null "$1"; }

if ! up http://localhost:5180/health; then
  (cd "$ROOT" && nohup bun sheets/server.ts >/tmp/gl-sheets-server.log 2>&1 &)
  for _ in $(seq 20); do up http://localhost:5180/health && break; sleep 0.5; done
fi
up http://localhost:5180/health || { echo "sheet service did not start; see /tmp/gl-sheets-server.log"; exit 1; }

"$ROOT/frontend/tools/sync_world.sh" >/dev/null || true
(cd "$ROOT/frontend" && node node_modules/.bin/vite build >/tmp/gl-show-build.log 2>&1) || { echo "build failed; see /tmp/gl-show-build.log"; exit 1; }

if ! up "http://localhost:$PORT/"; then
  (cd "$ROOT/frontend" && nohup node node_modules/.bin/vite preview --port "$PORT" --host --strictPort >/tmp/gl-show-preview.log 2>&1 &)
  for _ in $(seq 20); do up "http://localhost:$PORT/" && break; sleep 0.5; done
fi
up "http://localhost:$PORT/" || { echo "page server did not start; see /tmp/gl-show-preview.log"; exit 1; }

# Only when asked: back to the first sheet, so the walk-through starts clean. Takes on disk are left alone.
if [ "${2:-}" = "reset" ]; then
  curl -s -m 5 -X DELETE "http://localhost:5180/sheet/$SLUG" >/dev/null || true
fi

cat <<TXT
Ready. Walk it in this order:
  1  http://localhost:$PORT/                  the landing page (leave a site in the form at the bottom), then "Log in" in the header
  2  http://localhost:$PORT/login             the owner's door: the code is filled in for a demo owner; "Open my page"
  3  http://localhost:$PORT/v/$SLUG           the owner's page, four sections: Your ad (press R for unpaid, W for a test payment),
                                              Changes (change the last line, play Take 2), Files, About you (correct a line)
  4  http://localhost:$PORT/portal            our own pages (typed, never linked): Today, Pipeline, Businesses, Customers, Money.
                                              Click any business for its file; the order from step 1 and the owner's changes are under "What needs us"
  5  http://localhost:$PORT/studio/$SLUG      that business's full file: the sheet with sources, every revision, the payment
TXT
