#!/bin/bash
# Tomorrows Studio night line, WORKER side: this file runs on a film worker machine, never on the box.
# The box's pipeline/night-remote.sh calls it over ssh.
#   run-film.sh start SLUG ARGS...   GL_* exports on stdin; starts "bun pipeline/gl.ts make SLUG ARGS" detached and returns
#   run-film.sh poll SLUG OFFSET     first line "GLR <log size> <running|exit N|none>", then the film log from byte OFFSET; counts as the box's heartbeat
#   run-film.sh kill SLUG            stops the film and everything it started
#   run-film.sh count                how many films run here
# A film whose box-side wrapper has not polled for 15 minutes stops by itself (the box or the route is gone).
REPO=/home/ubuntu/work/arctichack; RUNS=/bulk3/runs/arctichack; D=$RUNS/pipeline/night-remote; mkdir -p "$D"
cmd="$1"; SLUG="${2:-}"; shift; shift
if [ "$cmd" = count ]; then n=0; for f in "$D"/*.pid; do [ -s "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null && n=$((n+1)); done; echo $n; exit 0; fi
case "$SLUG" in ''|*[!a-z0-9._-]*) echo "run-film: bad slug" >&2; exit 2;; esac
LOG=$D/$SLUG.log; PIDF=$D/$SLUG.pid; EXITF=$D/$SLUG.exit; ENVF=$D/$SLUG.env; HB=$D/$SLUG.hb
alive() { [ -s "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; }
killfilm() {   # every process that carries this film's marker, whatever session it moved to
  for sig in TERM KILL; do
    for e in /proc/[0-9]*/environ; do p="${e#/proc/}"; p="${p%/environ}"; [ "$p" = "$$" ] && continue
      if tr '\0' '\n' < "$e" 2>/dev/null | grep -qx "GL_REMOTE_FILM=$SLUG"; then kill -$sig "$p" 2>/dev/null; fi
    done
    [ $sig = TERM ] && sleep 4
  done
}
case "$cmd" in
start)
  if alive; then cat >/dev/null; echo "already running"; exit 0; fi
  ( umask 077; cat > "$ENVF" )
  rm -f "$EXITF"; : > "$LOG"; touch "$HB"
  setsid nohup bash "$0" exec "$SLUG" "$@" </dev/null >/dev/null 2>&1 &
  echo $! > "$PIDF"; echo "started";;
exec)
  echo $$ > "$PIDF"
  . "$ENVF"
  CORES=$(nproc)
  # render slots: cores/4 since 4 Dec 06:36 UTC (was cores/5): w13 and w17 had 36 and 21 renders waiting behind 3 slots with 45 to 54 % of their CPU idle
  export GL_REMOTE_FILM="$SLUG" GL_WORKER=1 GL_OFFBOX=0 GL_FARM=0 PATH="/opt/gl/bin:$PATH" PLAYWRIGHT_BROWSERS_PATH=/company/cache/ms-playwright
  export GL_REMOTION_LOCAL_SLOTS=$(( CORES / 4 > 1 ? CORES / 4 : 1 )) GL_RENDER_LOCAL_SLOTS=$(( CORES / 4 > 1 ? CORES / 4 : 1 )) GL_FF_SLOTS=$(( CORES / 2 )) GL_RENDER_SLOTS=2
  cd "$REPO" || { echo 1 > "$EXITF"; exit 1; }
  echo "[worker $(hostname) $(date -u +%H:%M:%S)] bun pipeline/gl.ts make $SLUG $*" >> "$LOG"
  nice -n 5 bun pipeline/gl.ts make "$SLUG" "$@" >> "$LOG" 2>&1 &
  FP=$!
  trap 'echo "[worker] stop asked" >> "$LOG"; echo 143 > "$EXITF"; kill -TERM $FP 2>/dev/null; exit 143' TERM
  ( while kill -0 $FP 2>/dev/null; do sleep 30; age=$(( $(date +%s) - $(stat -c %Y "$HB" 2>/dev/null || echo 0) ))
      if [ "$age" -gt 900 ]; then echo "[worker] the box has not asked about this film for $age s: stopping it" >> "$LOG"; echo 75 > "$EXITF"; killfilm; exit 0; fi; done ) &
  wait $FP; code=$?
  [ -s "$EXITF" ] || echo $code > "$EXITF";;
poll)
  OFF="${1:-0}"; touch "$HB"
  # the film agent's raw log stays here until the end: its Claude gateway errors (the patterns the night driver counts) go into the film log now
  for a in "$RUNS/biz/$SLUG"/studio/agent.*.jsonl; do [ -f "$a" ] || continue
    of="$D/$SLUG.rate.$(basename "$a")"; from=$(cat "$of" 2>/dev/null || echo 0); sz=$(stat -c %s "$a" 2>/dev/null || echo 0); [ "$sz" -gt "$from" ] || continue; echo "$sz" > "$of"
    tail -c +$((from + 1)) "$a" | head -c $((sz - from)) | grep -avE '^.{0,66}"type":"user"|ElevenLabs|elevenlabs|xi-api|concurrent_limit_exceeded|Too Many Requests|capture' \
      | grep -aoE '.{0,80}(API Error: (429|529)|RateLimitError|OverloadedError|"type": *"(rate_limit_error|overloaded_error)"|"error": *"(rate_limit|overloaded)"|"subtype": *"api_retry"|usage limit reached).{0,160}' \
      | head -n 5 | sed 's/^/[agent log] /' >> "$LOG"
  done
  if [ -s "$EXITF" ] && ! alive; then st="exit $(cat "$EXITF")"; elif alive; then st=running; elif [ -s "$EXITF" ]; then st="exit $(cat "$EXITF")"; else st=none; fi
  size=$(stat -c %s "$LOG" 2>/dev/null || echo 0)
  echo "GLR $size $st"
  if [ "$size" -gt "$OFF" ]; then tail -c +$((OFF + 1)) "$LOG" | head -c $((size - OFF)); fi; exit 0;;
kill)
  killfilm; [ -s "$EXITF" ] || echo 143 > "$EXITF"; echo killed;;
*) echo "run-film: unknown command $cmd" >&2; exit 2;;
esac
