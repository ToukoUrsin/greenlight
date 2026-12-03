#!/bin/bash
# bash demo/film/farm-render.sh [draft|looks|delivery] [name] [extra hyperframes render args, e.g. --start 50 --end 67]
# Same as render.sh, but the HyperFrames render runs on the farm (factory/farm.ts exec), never on the box (director 14:48 EET).
# Builds on the box, stages the project without out/ and snaps/ under /bulk2, renders on one farm machine (FARM_M, default arctic-video),
# masters the sound to -14 LUFS (YouTube reference) on the box (audio only, niced) and writes RUNS/review/demo/<name>.mp4.
set -e
cd "$(dirname "$0")"; R=$(cd ../.. && pwd)
Q=${1:-draft}; N=${2:-greenlight-demo-$Q}
OUT=${GL_REVIEW:-/bulk3/runs/arctichack/review/demo}
ST=/bulk2/runs/arctichack/demo-render/film
CH=/home/ubuntu/.cache/hyperframes/chrome/chrome-headless-shell/linux-158.0.8127.88
mkdir -p "$OUT" "$ST"
if [ "$Q" = delivery ]; then bun build.ts --strict || { echo "farm-render.sh: not rendering delivery, build.ts --strict found problems" >&2; exit 1; }; else bun build.ts; fi
rsync -a --delete --exclude out --exclude snaps ./ "$ST/"
mkdir -p "$ST/out"; rm -f "$ST/out/$N-raw.mp4"
EXTRA="${*:3}"
GL_FARM_ONLY=${FARM_M:-arctic-video} bun "$R/factory/farm.ts" exec --in "$ST/" --in "$CH/" --out "$ST/out/$N-raw.mp4" --cores ${FARM_CORES:-16} -- \
  bash -c "mkdir -p \$HOME/.cache/hyperframes/chrome/chrome-headless-shell && ln -sfn $CH \$HOME/.cache/hyperframes/chrome/chrome-headless-shell/linux-158.0.8127.88 && cd $ST && bun x hyperframes@0.9.104 render --quality $Q --workers ${FARM_WORKERS:-10} -o out/$N-raw.mp4 $EXTRA 2>&1 | tail -15"
test -s "$ST/out/$N-raw.mp4" || { echo "farm-render.sh: no output from the farm" >&2; exit 1; }
RAW="$ST/out/$N-raw.mp4"
M=$(nice -n 10 ffmpeg -hide_banner -nostats -i "$RAW" -vn -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
g() { echo "$M" | grep "\"$1\"" | sed 's/.*: "\(.*\)".*/\1/'; }
nice -n 10 ffmpeg -y -loglevel error -i "$RAW" -c:v copy -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,alimiter=limit=0.84:attack=5:release=60:level=false,aresample=48000" -c:a aac -b:a 192k -movflags +faststart "$OUT/$N.mp4"
echo "$OUT/$N.mp4 $(stat -c %s "$OUT/$N.mp4") bytes $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/$N.mp4") s"
