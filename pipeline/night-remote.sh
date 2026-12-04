#!/bin/bash
# Tomorrows Studio night line: one film made on a worker machine instead of the box.
#   pipeline/night-remote.sh SLUG --studio --gate G --rounds R      same arguments as "bun pipeline/gl.ts make", GL_* variables from the environment
# The night driver starts films through this when RUNS/pipeline/night/remote.json says so. On the box it is one light process: it picks the worker
# with the most room (RUNS/pipeline/night/remote/workers/*.conf), sends RUNS/biz/SLUG there, starts the film detached on the worker
# (pipeline/remote/run-film.sh), prints the film's log as its own stdout (once a minute), brings status.json and logs/ back every minute and the film directory
# every ten minutes and at the end, and exits with the film's exit code. Workers: pipeline/night-remote-worker.sh.
# The connection to a worker may drop: the film keeps running there and this process picks it up again. If this process is killed (TERM), the film on
# the worker is stopped; if it is killed hard, the worker stops the film after 15 minutes without a poll.
set -u
main() {   # one function: bash reads all of it before it runs, so a later edit of this file cannot change a running film
REPO="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"; RUNS="${GL_RUNS:-/bulk3/runs/arctichack}"
RD="$RUNS/pipeline/night/remote"; CFG="$RD/ssh_config"; RUNNER=/home/ubuntu/work/arctichack/pipeline/remote/run-film.sh
SLUG="${1:-}"; shift || true; ARGS=("$@")
case "$SLUG" in ''|*[!a-z0-9._-]*) echo "usage: night-remote.sh SLUG [gl make arguments]" >&2; exit 2;; esac
BIZ="$RUNS/biz/$SLUG"; [ -f "$BIZ/dossier.json" ] || { echo "night-remote: no dossier for $SLUG" >&2; exit 2; }
POLL=${GL_REMOTE_POLL_S:-60}
say() { echo "[off-box $(date -u +%H:%M:%S)] $*"; }
S=(ssh -F "$CFG"); RSH="ssh -F $CFG"
EXC=(--exclude=.gl.lock --exclude=.studio.lock --exclude=.bundles --exclude=/studio/.cache/ --exclude=/studio/.remotion/ --exclude=node_modules/ --exclude='.parts-*' --exclude='*.joining.mp4' --exclude='*.tmp[0-9]*')
# what stays on the worker when a film comes home (box disk): scratch, the review renders, capture screenshots, and the agent's raw log (it comes home gzipped at the end)
PEXC=("${EXC[@]}" --exclude=/studio/.cache/ --exclude=/studio/.remotion/ --exclude=/studio/review/ --exclude=/studio/tmp/ --exclude='/studio/capture*/*.png' --exclude='/studio/agent.*.jsonl' --exclude=/studio/film/node_modules)
W=""; H=""; SLOT=""; TMP="$(mktemp /tmp/glw-poll.XXXXXX)"; LOCKED=0
cleanup() { [ -n "$SLOT" ] && rm -f "$SLOT"; rm -f "$TMP" "$TMP.err"; [ "$LOCKED" = 1 ] && [ "$(cat "$BIZ/.gl.lock" 2>/dev/null)" = "$$" ] && rm -f "$BIZ/.gl.lock"; }
trap cleanup EXIT

# another process already making this film on the box?
if [ -s "$BIZ/.gl.lock" ]; then lp="$(cat "$BIZ/.gl.lock")"; if [ -n "$lp" ] && [ "$lp" != "$$" ] && kill -0 "$lp" 2>/dev/null; then echo "another gl (pid $lp) is working on $BIZ" >&2; exit 1; fi; fi
echo $$ > "$BIZ/.gl.lock"; LOCKED=1

# Folders the watch moved off /bulk3 are symlinks on the box. This rsync (3.4) does not write through a symlinked directory, -K or not
# ("mkdir .../studio/out failed: Too many levels of symbolic links"), so each such folder is fetched on its own into the place the link points to.
linked() { local l n; for l in "$BIZ"/*; do [ -L "$l" ] && [ -d "$l" ] || continue; n="$(basename "$l")"; case "$n" in *[!A-Za-z0-9._-]*) continue;; esac; echo "$n"; done; }
pull_light() {
  rsync -a -e "$RSH" --include=/status.json --include='/logs/***' --exclude='*' "$H:$BIZ/" "$BIZ/" 2>/dev/null
  local d="$BIZ/studio"; [ -L "$d" ] && d="$(readlink -f "$d")"
  [ -d "$d" ] && rsync -a -e "$RSH" --include=/status.json --include=/progress.json --include=/run.json --include=/result.json --exclude='*' "$H:$BIZ/studio/" "$d/" 2>/dev/null
  return 0
}
pull_full() {
  local n p LN=() LEX=() sub rc=0
  while read -r n; do [ -n "$n" ] && { LN+=("$n"); LEX+=("--exclude=/$n"); }; done < <(linked)
  : > "$TMP.err"
  rsync -a -e "$RSH" "${PEXC[@]}" ${LEX[@]+"${LEX[@]}"} "$H:$BIZ/" "$BIZ/" 2>>"$TMP.err" || rc=1
  for n in ${LN[@]+"${LN[@]}"}; do
    "${S[@]}" "$H" "test -d $BIZ/$n" 2>/dev/null || continue
    sub=(); for p in "${PEXC[@]}"; do case "$p" in "--exclude=/$n/"*) sub+=("--exclude=/${p#--exclude=/$n/}");; --exclude=/*) ;; *) sub+=("$p");; esac; done
    rsync -a -e "$RSH" "${sub[@]}" "$H:$BIZ/$n/" "$(readlink -f "$BIZ/$n")/" 2>>"$TMP.err" || rc=1
  done
  [ "$rc" = 0 ] || return 1
  "${S[@]}" "$H" "test -d $RUNS/review/studio/$SLUG" 2>/dev/null && { mkdir -p "$RUNS/review/studio/$SLUG"; rsync -a -e "$RSH" "$H:$RUNS/review/studio/$SLUG/" "$RUNS/review/studio/$SLUG/" 2>/dev/null; }
  return 0
}
# GL_REMOTE_FETCH=1 with GL_REMOTE_WORKER=wNN: only bring the film's files home from that worker (a film whose fetch failed), nothing is started
if [ "${GL_REMOTE_FETCH:-}" = 1 ]; then
  W="${GL_REMOTE_WORKER:-}"; [ -f "$RD/workers/$W.conf" ] || { echo "night-remote: GL_REMOTE_FETCH needs GL_REMOTE_WORKER" >&2; exit 2; }
  H="glw-$W"; "${S[@]}" "$H" "test -f $BIZ/dossier.json" 2>/dev/null || { say "worker $W has no $SLUG"; exit 1; }
  if pull_full; then say "$SLUG fetched from worker $W"; exit 0; fi
  say "fetch of $SLUG from worker $W failed: $(tail -c 300 "$TMP.err" | tr '\n' ' ')"; exit 1
fi

# GL_REMOTE_ATTACH=1 with GL_REMOTE_WORKER=wNN: the film already runs on that worker and its box-side wrapper died (4 Dec 03:45 UTC: the box's agent
# server restarted and took all 280 wrappers with it, while 251 films ran on). Nothing is sent and nothing is started: the slot is taken and the film is followed.
ATTACH=0; OFF=0
if [ "${GL_REMOTE_ATTACH:-}" = 1 ]; then
  W="${GL_REMOTE_WORKER:-}"; [ -f "$RD/workers/$W.conf" ] || { echo "night-remote: GL_REMOTE_ATTACH needs GL_REMOTE_WORKER" >&2; exit 2; }
  H="glw-$W"; mkdir -p "$RD/slots/$W"; SLOT="$RD/slots/$W/$SLUG"; echo $$ > "$SLOT"; ATTACH=1
  # the log from its present end: what the worker wrote before is history (it also beats the worker's 15 minute no-poll stop at once)
  OFF="$("${S[@]}" "$H" "bash $RUNNER poll $SLUG 999999999999" 2>/dev/null | head -n1 | awk '$1=="GLR"{print $2}')"; OFF="${OFF:-0}"
  say "$SLUG is followed again on worker $W (wrapper lost; log from byte $OFF)"
fi
if [ "$ATTACH" = 0 ]; then
# GL_REMOTE_WORKER=wNN: the worker to prefer (a revise round goes back to the machine that holds the film agent's session and node_modules)
PREF="${GL_REMOTE_WORKER:-}"
pick() {
  local best="" bestr=999999 n max w f pid c r ld
  for c in "$RD"/workers/*.conf; do
    [ -f "$c" ] || continue; w="$(basename "$c" .conf)"
    [ -f "$RD/workers/$w.ready" ] && [ ! -f "$RD/workers/$w.off" ] || continue
    [ $(( $(date +%s) - $(stat -c %Y "$RD/workers/$w.ok" 2>/dev/null || echo 0) )) -le 150 ] || continue
    max="$(sed -n 's/^MAX=//p' "$c")"; max="${max:-8}"
    n=0; for f in "$RD/slots/$w"/*; do [ -f "$f" ] || continue; pid="$(cat "$f" 2>/dev/null)"; if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then n=$((n+1)); else rm -f "$f"; fi; done
    [ "$n" -lt "$max" ] || continue
    if [ -n "$PREF" ] && [ "$w" = "$PREF" ]; then best=$w; break; fi
    # fill and load together (4 Dec 06:10 UTC: w11, w20, w22 and w26 sat at load 35 to 55 on 16 cores with 9 to 11 films all rendering, 65 to 90 minutes in the edit,
    # while 20 workers idled at load 1 to 4): the tender's last load1 (workers/NAME.stat, third field) counts like fill, load 32 = one full worker
    ld="$(awk '{printf "%d", $3 * 31}' "$RD/workers/$w.stat" 2>/dev/null)"; ld="${ld:-0}"
    r=$(( n * 1000 / max + ld )); if [ "$r" -lt "$bestr" ]; then bestr=$r; best=$w; fi
  done
  echo "$best"
}
mkdir -p "$RD/slots"
for try in $(seq 1 90); do
  exec 9>"$RD/pick.lock"; flock 9
  W="$(pick)"
  # the preferred worker is up but full: wait for it up to 5 minutes before taking another
  if [ -n "$PREF" ] && [ "$W" != "$PREF" ] && [ "$try" -le 15 ] && [ -f "$RD/workers/$PREF.ready" ] && [ ! -f "$RD/workers/$PREF.off" ]; then W=""; fi
  if [ -n "$W" ]; then mkdir -p "$RD/slots/$W"; SLOT="$RD/slots/$W/$SLUG"; echo $$ > "$SLOT"; fi
  flock -u 9; exec 9>&-
  [ -n "$W" ] && break
  [ $(( try % 15 )) = 1 ] && say "no worker has room right now: waiting"
  sleep 20
done
[ -n "$W" ] || { say "no worker had room for 30 minutes"; exit 75; }
H="glw-$W"
say "$SLUG runs on worker $W"


# 1. the film directory goes to the worker (the box copy is the truth: a stale copy there is replaced)
# folders the watch moved off /bulk3 are symlinks into a biz-archive on the box (status/watch.md): the worker gets their content, not the link
ARCH=(); AEXC=()
for l in "$BIZ"/*; do
  [ -L "$l" ] && [ -d "$l" ] || continue; n="$(basename "$l")"
  case "$n" in *[!A-Za-z0-9._-]*) continue;; esac
  case "$(readlink "$l")" in */biz-archive/*) ARCH+=("$n"); AEXC+=("--exclude=/$n");; esac
done
push_arch() { local n; for n in ${ARCH[@]+"${ARCH[@]}"}; do rsync -a --delete -e "$RSH" "${EXC[@]}" "$BIZ/$n/" "$H:$BIZ/$n/" 2>>"$TMP.err" || return 1; done; return 0; }
ok=0
for try in 1 2 3; do
  if "${S[@]}" "$H" "mkdir -p $BIZ $RUNS/review/studio && { for n in ${ARCH[*]-}; do [ -L $BIZ/\$n ] && rm -f $BIZ/\$n; done; true; }" 2>"$TMP.err" && rsync -a --delete -e "$RSH" "${EXC[@]}" ${AEXC[@]+"${AEXC[@]}"} "$BIZ/" "$H:$BIZ/" 2>>"$TMP.err" && push_arch; then ok=1; break; fi
  sleep 5
done
[ "$ok" = 1 ] || { say "could not send $SLUG to worker $W: $(tail -c 300 "$TMP.err" | tr '\n' ' ')"; exit 1; }
[ -d "$RUNS/review/studio/$SLUG" ] && rsync -a -e "$RSH" "$RUNS/review/studio/$SLUG/" "$H:$RUNS/review/studio/$SLUG/" 2>/dev/null

# 2. start it there, detached, with the GL_* variables of this process
envtext="$(for v in $(compgen -e | grep '^GL_'); do printf 'export %s=%q\n' "$v" "${!v}"; done)"
argq=""; for a in "${ARGS[@]}"; do argq="$argq $(printf '%q' "$a")"; done
ok=0
for try in 1 2 3; do
  if out="$(printf '%s\n' "$envtext" | "${S[@]}" "$H" "bash $RUNNER start $SLUG$argq" 2>"$TMP.err")"; then ok=1; break; fi
  sleep 5
done
[ "$ok" = 1 ] || { say "could not start $SLUG on worker $W: $(tail -c 300 "$TMP.err" | tr '\n' ' ')"; exit 1; }

fi   # ATTACH=0

stop() { say "stop asked: stopping the film on worker $W"; "${S[@]}" "$H" "bash $RUNNER kill $SLUG" >/dev/null 2>&1; pull_full; exit 143; }
trap stop TERM INT

# 3. follow it
fails=0; none=0; i=0; code=""
while :; do
  sleep "$POLL" & wait $!
  i=$((i+1))
  if "${S[@]}" "$H" "bash $RUNNER poll $SLUG $OFF" > "$TMP" 2>"$TMP.err"; then
    hdr="$(head -n1 "$TMP")"; size=""; st=""; ex=""
    case "$hdr" in "GLR "*) read -r _ size st ex <<<"$hdr";; esac
    if [ -n "$size" ]; then
      [ "$fails" -ge 4 ] && say "worker $W answers again"
      fails=0; tail -n +2 "$TMP"; OFF="$size"
      case "$st" in
        exit) code="${ex:-1}"; break;;
        none) none=$((none+1)); [ "$none" -ge 3 ] && { say "the film process is gone on worker $W with no exit code"; code=1; break; };;
        *) none=0;;
      esac
    else fails=$((fails+1)); fi
  else
    fails=$((fails+1))
    [ "$fails" = 4 ] && say "worker $W does not answer ($(tail -c 160 "$TMP.err" | tr '\n' ' ')): the film keeps running there, trying again"
    [ $(( fails * POLL )) -ge 1500 ] && { say "worker $W did not answer for 25 minutes: giving up on this run"; code=1; break; }
  fi
  if [ $(( i % 10 )) = 0 ]; then pull_full; else pull_light; fi
done

# 4. everything comes home (the agent's raw log gzipped)
"${S[@]}" "$H" "cd $BIZ/studio 2>/dev/null && for f in agent.*.jsonl; do [ -f \"\$f\" ] && gzip -kf \"\$f\"; done" >/dev/null 2>&1
rm -f "$BIZ"/studio/agent.*.jsonl 2>/dev/null
ok=0; for try in 1 2 3 4 5 6; do if pull_full; then ok=1; break; fi; sleep 10; done
[ "$ok" = 1 ] || { say "the film ended on worker $W (exit $code) but its files could not be fetched: $(tail -c 300 "$TMP.err" | tr '\n' ' ')"; exit 1; }
say "$SLUG ended on worker $W with exit $code; files are back in $BIZ"
exit "$code"
}
main "$@"; exit $?
