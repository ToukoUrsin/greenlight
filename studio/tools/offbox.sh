#!/bin/bash
# Greenlight: send any CPU job off the box in one line (offbox engineer, 3.12.2026; Touko 15:40 EET: "everything needs to get done but box should never be slowed down").
#   studio/tools/offbox.sh [--in PATH]... [--out PATH]... [--cores N] -- CMD ARGS...
# CMD runs on the Verda CPU farm (bun factory/farm.ts exec) in the same working directory and with the same absolute paths. Files named in ARGS go there
# by themselves; a directory it reads needs --in DIR/; what it writes needs --out FILE or --out DIR/ (it comes back to the same path). stdout, stderr and the
# exit code come back as if it had run here. There: 22 to 44 cores a machine, ffmpeg and ffprobe 6.1, node 22, bun, python3 = Python 3.12 with numpy 2.5.4,
# scipy 1.18.1, soundfile, librosa, pillow. No GPU, no secrets, no repo node_modules besides studio/scaffold and editor.
# The farm does not answer, or the job fails there for a reason of the place (a missing module or file, a full disk): the same CMD runs here at nice 10 with 4 math threads.
#   studio/tools/offbox.sh --out /bulk3/runs/arctichack/biz/SLUG/hero/audio/curve.json -- python3 work/curve.py a.wav b.wav
#   studio/tools/offbox.sh --out out/sheet.jpg -- ffmpeg -v error -y -i out/final.mp4 -vf "fps=1,scale=480:-2,tile=5x4" -frames:v 1 out/sheet.jpg
REPO="$(readlink -f "$(dirname "$(readlink -f "$0")")/../..")"
head=(); cores=4
while [ $# -gt 0 ] && [ "$1" != "--" ]; do [ "$1" = "--cores" ] && cores="$2"; head+=("$1"); shift; done
[ "$1" = "--" ] && shift
[ $# -gt 0 ] || { echo "usage: offbox.sh [--in PATH]... [--out PATH]... [--cores N] -- CMD ARGS..." >&2; exit 2; }
here() { NI=$(( 10 - $(nice) )); [ "$NI" -lt 0 ] && NI=0; export OMP_NUM_THREADS=4 OPENBLAS_NUM_THREADS=4 MKL_NUM_THREADS=4 NUMEXPR_NUM_THREADS=4; exec nice -n "$NI" "$@"; }
BRK=/tmp/greenlight-farm-breaker; [ -f "$BRK" ] && [ $(( $(date +%s) - $(stat -c %Y "$BRK" 2>/dev/null || echo 0) )) -le 120 ] && here "$@"
[ "$GL_OFFBOX" = 0 ] && here "$@"
auto=(); for a in "$@"; do case "$a" in -*) ;; *) [ -f "$a" ] && case "$(readlink -f "$a")" in /usr/*|/bin/*|/opt/*|/home/ubuntu/.*) ;; *) auto+=(--in "$(readlink -f "$a")");; esac;; esac; done
tmp="$(mktemp -d /tmp/gl-offbox.XXXXXX)"; t0=$(date +%s)
GL_FARM_QUIET=1 timeout "${GL_OFFBOX_TIMEOUT:-3000}" bun "$REPO/factory/farm.ts" exec "${head[@]}" "${auto[@]}" --cores "$cores" --cwd "$PWD" -- sh -c 'PATH=/workspace/farm/py/bin:$PATH; export OMP_NUM_THREADS='"$cores"' OPENBLAS_NUM_THREADS='"$cores"' MKL_NUM_THREADS='"$cores"'; exec "$@"' sh "$@" >"$tmp/out" 2>"$tmp/err" </dev/null
code=$?
farm="$(grep '^FARM ' "$tmp/err" | tail -1)"
place=0
case "$farm" in ""|*'"code":254'*|*'"code":255'*) place=1;; esac
[ "$code" = 254 ] && touch "$BRK"
[ "$code" != 0 ] && grep -qi 'ModuleNotFoundError\|No such file or directory\|command not found\|not found$\|ENOSPC\|No space left\|Cannot find module\|Permission denied' "$tmp/err" && place=1
{ echo "$(date -u +%H:%M:%S) offbox route=$([ "$place" = 1 ] && echo farm-failed || echo farm) code=$code s=$(( $(date +%s) - t0 )) $(echo "$farm" | grep -o '"machine":"[^"]*"') cmd=$(echo "$*" | cut -c1-120) cwd=$PWD" >> /bulk3/runs/arctichack/offbox/gate.log; } 2>/dev/null
if [ "$place" = 0 ]; then cat "$tmp/out"; grep -v '^FARM \|^farm: ' "$tmp/err" >&2; rm -rf "$tmp"; exit "$code"; fi
rm -rf "$tmp"
here "$@"
