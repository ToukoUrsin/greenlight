#!/bin/bash
# Greenlight remotion gate v2 (offbox engineer, 3.12.2026 14:05 UTC; Touko 15:40 EET: "everything needs to get done but box should never be slowed down").
# Every "remotion still|render|bundle" of a film dir passes through here (node_modules/.bin/remotion is a link to this file).
#   still   box calm (load1 under GL_REMOTION_LOCAL_BELOW, default 40) and one of the 2 local slots free -> on the box at nice 10 (about 7 s);
#           otherwise on the Verda CPU farm (10 to 17 s measured), the file comes back to the same path.
#   render, bundle -> always the farm.
#   The farm fails (exit code, no output, 90 s without an answer for a still) -> the same call runs on the box in one of the 2 local slots (waits its turn).
# GL_OFFBOX=0 forces the box. Log of every call: RUNS/offbox/gate.log. The old 6-slot gate is beside this file: remotion-gate.sh.bak-6slots.
SELF="$(readlink -f "$0")"; TOOLS="$(dirname "$SELF")"; REPO="$(readlink -f "$TOOLS/../..")"
REAL="$REPO/studio/scaffold/node_modules/@remotion/cli/remotion-cli.js"
SLOTS=${GL_REMOTION_LOCAL_SLOTS:-2}
NI=$(( 10 - $(nice) )); [ "$NI" -lt 0 ] && NI=0          # nice 10 in absolute terms (agents of T3 threads start at -10)
BRK=/tmp/greenlight-farm-breaker                          # a farm call that got no answer in time touches it; for 120 s after that every call runs here, with the old 6 slots
farm_open() { [ ! -f "$BRK" ] || [ $(( $(date +%s) - $(stat -c %Y "$BRK" 2>/dev/null || echo 0) )) -gt 120 ]; }
farm_open || SLOTS=${GL_REMOTION_LOCAL_SLOTS_FARM_DOWN:-6}
LOG=/bulk3/runs/arctichack/offbox/gate.log
T0=$(date +%s)
note() { { echo "$(date -u +%H:%M:%S) remotion $SUB route=$1 s=$(( $(date +%s) - T0 )) $2 cwd=$PWD" >> "$LOG"; } 2>/dev/null; }
local_now() {   # one pass over the local slots; returns when none is free
  for i in $(seq 1 "$SLOTS"); do
    exec 9>"/tmp/greenlight-remotion-slot-$i"
    if flock -n 9; then note box "slot=$i"; exec nice -n "$NI" node "$REAL" "$@"; fi
  done
  exec 9>&-
}
local_wait() {  # waits for a local slot (up to 10 min), then runs anyway
  for try in $(seq 1 600); do local_now "$@"; sleep 1; done
  note box "slot=none"; exec nice -n "$NI" node "$REAL" "$@"
}
SUB="$1"
case "$SUB" in still|render|bundle) ;; *) exec nice -n "$NI" node "$REAL" "$@";; esac
[ "$GL_OFFBOX" = "0" ] && local_wait "$@"
farm_open || local_wait "$@"

# ---- can this call run on the farm? a film dir (src + package.json, node_modules a link to the scaffold's, or absent) under RUNS or the repo
remote_ok=1
case "$PWD" in /bulk3/runs/arctichack/*|/bulk2/runs/arctichack/*|/home/ubuntu/work/arctichack/*) ;; *) remote_ok=0;; esac
[ -f package.json ] && [ -d src ] || remote_ok=0
[ -d node_modules ] && [ ! -L node_modules ] && remote_ok=0
[ -L node_modules ] && [ "$(readlink -f node_modules)" != "$REPO/studio/scaffold/node_modules" ] && remote_ok=0
pos=(); ins=(); conc=""; outdir=""
for a in "${@:2}"; do
  case "$a" in
    --props=*) p="${a#--props=}"; case "$p" in \{*) ;; *) [ -f "$p" ] && ins+=(--in "$(readlink -f "$p")");; esac;;
    --concurrency=*) conc="${a#--concurrency=}";;
    --out-dir=*) outdir="${a#--out-dir=}";;
    --public-dir=*|--config=*|--env-file=*|--browser-executable=*|--webpack-*|--bundle-cache=*) remote_ok=0;;
    -*) ;;
    *) pos+=("$a");;
  esac
done
entry="${pos[0]}"; out=""
[ -n "$entry" ] && [ -e "$entry" ] || remote_ok=0
if [ "$SUB" = bundle ]; then
  out="${outdir:-build}"; out="$(readlink -m "$out")/"
else
  out="${pos[2]}"
  case "$out" in *.jpg|*.jpeg|*.png|*.webp|*.pdf|*.mp4|*.mov|*.webm|*.mkv|*.gif|*.mp3|*.wav|*.aac|*.m4a) out="$(readlink -m "$out")";; *) remote_ok=0;; esac
fi
[ -n "$entry" ] && [ -d "$entry" ] && ins+=(--in "$(readlink -f "$entry")/")       # render of a ready bundle dir
if [ "$remote_ok" = 1 ]; then
  while IFS= read -r l; do t="$(readlink -f "$l")"; [ -e "$t" ] || continue; case "$t" in "$PWD"/*) ;; *) [ -d "$t" ] && t="$t/"; ins+=(--in "$t");; esac
  done < <(find "$PWD" -maxdepth 4 -type l ! -name node_modules 2>/dev/null | head -60)
fi

# ---- stills: the box when it is calm and a slot is free
if [ "$SUB" = still ]; then
  load=$(cut -d. -f1 /proc/loadavg)
  if [ "$remote_ok" = 0 ] || [ "$load" -lt "${GL_REMOTION_LOCAL_BELOW:-40}" ]; then local_now "$@"; fi
fi
[ "$remote_ok" = 1 ] || local_wait "$@"

# ---- the farm
case "$SUB" in still) cores=4; limit=90;; bundle) cores=4; limit=150;; render) cores=$(( ${conc:-6} + 2 )); limit=1500;; esac
tmp="$(mktemp -d /tmp/gl-rgate.XXXXXX)"
GL_FARM_QUIET=1 timeout "$limit" bun "$REPO/factory/farm.ts" exec --in "$PWD/" "${ins[@]}" --out "$out" --cores "$cores" --cwd "$PWD" -- node "$REAL" "$@" >"$tmp/out" 2>"$tmp/err" </dev/null
code=$?
have=0; if [ "$SUB" = bundle ]; then [ -f "${out}index.html" ] && have=1; else [ -s "$out" ] && have=1; fi
if [ "$code" = 0 ] && [ "$have" = 1 ]; then
  cat "$tmp/out"; grep -v '^FARM \|^farm: ' "$tmp/err" >&2
  note farm "$(grep -o '"machine":"[^"]*"\|"run_seconds":[0-9.]*\|"queue_seconds":[0-9.]*\|"transfer_seconds":[0-9.]*' "$tmp/err" | tr '\n' ' ')"
  rm -rf "$tmp"; exit 0
fi
{ [ "$code" = 124 ] || [ "$code" = 254 ]; } && [ "$SUB" != render ] && touch "$BRK"
note farm-failed "code=$code have=$have $(tail -c 300 "$tmp/err" | tr '\n' ' ')"
# an error of the film's own code (same on the box): hand it back at once instead of failing a second time on the box
if [ "$code" = 1 ] && grep -q 'Could not find composition with ID\|SyntaxError\|Module build failed\|Transform failed\|ReferenceError\|TypeError' "$tmp/err" "$tmp/out" && ! grep -qi 'ENOSPC\|no space left\|ENOENT\|ECONNRE\|net::ERR' "$tmp/err" "$tmp/out"; then
  cat "$tmp/out"; grep -v '^FARM \|^farm: ' "$tmp/err" >&2; rm -rf "$tmp"; exit 1
fi
rm -rf "$tmp"
local_wait "$@"
