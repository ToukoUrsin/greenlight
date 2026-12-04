#!/bin/bash
# Greenlight ffmpeg gate v2 (offbox engineer, 3.12.2026 14:10 UTC; Touko: "everything needs to get done but box should never be slowed down").
# Usage: ffgate.sh CMD ARGS...
#   A big ffmpeg job (a whole-file decode, analysis or encode: no "-ss ... -frames:v 1" seek of one frame) whose inputs are plain files after -i and whose
#   output is stdout, null or one file as the last argument runs on the Verda CPU farm (bun factory/farm.ts ffmpeg); stdout, stderr and the output file come
#   back as if it had run here. A failed farm call runs here.
#   Everything else (single-frame seeks, ffprobe, other commands) runs here: at most GL_FF_SLOTS (default 4) at once, each at nice 10; others wait (up to 10 min).
# GL_OFFBOX=0 forces the box. The old 10-slot gate is beside this file: ffgate.sh.bak-10slots.
SLOTS=${GL_FF_SLOTS:-4}
NI=$(( 10 - $(nice) )); [ "$NI" -lt 0 ] && NI=0          # nice 10 in absolute terms
BRK=/tmp/greenlight-farm-breaker                          # a farm call that got no answer in time touches it; for 120 s after that every call runs here, with the old 10 slots
farm_open() { [ ! -f "$BRK" ] || [ $(( $(date +%s) - $(stat -c %Y "$BRK" 2>/dev/null || echo 0) )) -gt 120 ]; }
farm_open || SLOTS=${GL_FF_SLOTS_FARM_DOWN:-10}
local_wait() {
  for try in $(seq 1 1200); do
    for i in $(seq 1 "$SLOTS"); do
      exec 8>"/tmp/greenlight-ff-slot-$i"
      if flock -n 8; then exec nice -n "$NI" "$@"; fi
    done
    sleep 0.5
  done
  exec 8>&-
  exec nice -n "$NI" "$@"
}
if [ "$1" = ffmpeg ] && [ "$GL_OFFBOX" != 0 ] && [ "$GL_LOOK_REMOTE" != 1 ] && farm_open; then
  REPO="$(readlink -f "$(dirname "$(readlink -f "$0")")/../..")"
  ok=1; seek=0; one=0; many=0; aud=0; nin=0; nout=0; prev=""; last="${@: -1}"
  for a in "${@:2}"; do
    case "$a" in *fontfile=*|*movie=*|*subtitles=*|*ass=*|*textfile=*|*lut3d=*|*%0*d*|pipe:0|concat|concat:*|*_script) ok=0;; esac
    if [ "$prev" = "-i" ]; then nin=$((nin+1)); [ -f "$a" ] || ok=0; fi
    [ "$prev" = "-ss" ] && seek=1
    case "$a" in *tile=*|*thumbnail*|*select=*) many=1;; esac; { [ "$prev" = "-t" ] || [ "$prev" = "-to" ]; } && many=1   # a contact sheet or a pick out of a span decodes the whole span, although one image comes out
    { [ "$prev" = "-frames:v" ] || [ "$prev" = "-vframes" ]; } && [ "$a" = 1 ] && one=1
    [ "$prev" = "-f" ] && case "$a" in f32le|f64le|s16le|s24le|s32le) aud=1;; esac
    if [ "$prev" != "-i" ]; then case "$a" in -*) ;; *.mp4|*.mov|*.mkv|*.webm|*.wav|*.mp3|*.m4a|*.aac|*.flac|*.jpg|*.jpeg|*.png|*.webp|*.gif|*.json|*.txt|*.srt) nout=$((nout+1));; esac; fi
    prev="$a"
  done
  [ "$nin" -ge 1 ] || ok=0
  [ "$seek" = 1 ] && [ "$one" = 1 ] && [ "$many" = 0 ] && ok=0                       # one frame after a seek: cheaper here than the trip
  case "$last" in -|pipe:1) [ "$aud" = 1 ] && ok=0;; esac                                # raw audio to a pipe (the dsp and mix readers, hundreds a minute): a fraction of a second here, the trip costs more
  case "$last" in -|pipe:1) [ "$nout" = 0 ] || ok=0;; -*) ok=0;; *) [ "$nout" = 1 ] || ok=0;; esac
  if [ "$ok" = 1 ] && [ -f "$REPO/factory/farm.ts" ]; then
    tmp="$(mktemp -d /tmp/gl-ffgate.XXXXXX)"; t0=$(date +%s)
    GL_FARM_QUIET=1 timeout "${GL_FF_FARM_LIMIT:-180}" bun "$REPO/factory/farm.ts" ffmpeg --cores 4 -- "${@:2}" >"$tmp/out" 2>"$tmp/err" </dev/null
    code=$?
    if [ "$code" = 0 ] && grep -q '^FARM .*"code":0' "$tmp/err"; then
      cat "$tmp/out"; grep -v '^FARM \|^farm: ' "$tmp/err" >&2
      { echo "$(date -u +%H:%M:%S) ffgate route=farm s=$(( $(date +%s) - t0 )) $(grep -o '"machine":"[^"]*"' "$tmp/err") last=$last" >> /bulk3/runs/arctichack/offbox/gate.log; } 2>/dev/null
      rm -rf "$tmp"; exit 0
    fi
    { echo "$(date -u +%H:%M:%S) ffgate route=farm-failed code=$code $({ grep -m1 -iE 'error|refused|timed out|denied|no machine' "$tmp/err" || tail -c 200 "$tmp/err"; } | cut -c1-260 | tr '\n' ' ') last=$last" >> /bulk3/runs/arctichack/offbox/gate.log; } 2>/dev/null
    { [ "$code" = 124 ] || [ "$code" = 254 ]; } && touch "$BRK"
    rm -rf "$tmp"
  fi
fi
local_wait "$@"
