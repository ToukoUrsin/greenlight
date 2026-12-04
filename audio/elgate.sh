#!/bin/bash
# ElevenLabs gate (night factory, 4 Dec 2026). Usage: audio/elgate.sh CMD ARGS...
# The subscription answers a sixth request at once with HTTP 429 concurrent_limit_exceeded (music, sound effects and speech share the limit).
# Every ElevenLabs request made on this machine runs through here: at most GL_EL_SLOTS (default 5) at once, the others WAIT for a free slot, then run.
# The slot is a flock on /tmp/greenlight-el-slot-N held on fd 9 by CMD and its children: it is free again the moment they exit, however they exit.
# Wrap only the request itself (the curl), never a whole program. TypeScript callers: audio/elgate.ts (gated, withElSlot, elFetch).
# After GL_EL_WAIT_S (default 3600) without a slot the command runs anyway; the caller's own 429 retry is the backstop (it also covers other machines).
SLOTS=${GL_EL_SLOTS:-5}; MAXWAIT=${GL_EL_WAIT_S:-3600}; DIR=${GL_EL_SLOT_DIR:-/tmp}
LOG="${GL_RUNS:-/bulk3/runs/arctichack}/audio/elgate.log"
t0=$(date +%s)
start=$(( RANDOM % SLOTS ))                               # start at a random slot so waiters do not all poll slot 1 first
while :; do
  for k in $(seq 0 $(( SLOTS - 1 ))); do
    i=$(( (start + k) % SLOTS + 1 ))
    exec 9>>"$DIR/greenlight-el-slot-$i"
    if flock -n 9; then
      w=$(( $(date +%s) - t0 ))
      [ "$w" -ge 3 ] && { echo "$(date -u +%FT%TZ) slot=$i waited_s=$w pid=$$ ${GL_EL_TAG:-}" >> "$LOG"; } 2>/dev/null
      exec "$@"
    fi
  done
  exec 9>&-
  [ $(( $(date +%s) - t0 )) -ge "$MAXWAIT" ] && break
  sleep "0.$(( RANDOM % 4 + 2 ))"
done
{ echo "$(date -u +%FT%TZ) slot=none waited_s=$(( $(date +%s) - t0 )) pid=$$ ran-without-slot ${GL_EL_TAG:-}" >> "$LOG"; } 2>/dev/null
exec "$@"
