#!/bin/bash
# bash demo/film/render.sh [draft|looks|delivery] [name] [extra hyperframes render args, e.g. --start 50 --end 67]
# Builds the project, renders it, masters the sound to -15 LUFS and writes RUNS/review/demo/<name>.mp4 (+ -web.mp4 on delivery).
# delivery refuses to render while build.ts --strict reports a problem (a missing required slot, a stand-in, an unmeasured number). draft and looks render anyway.
set -e
cd "$(dirname "$0")"
Q=${1:-draft}; N=${2:-greenlight-demo-$Q}
OUT=${GL_REVIEW:-/bulk3/runs/arctichack/review/demo}
mkdir -p out "$OUT"
if [ "$Q" = delivery ]; then bun build.ts --strict || { echo "render.sh: not rendering delivery, build.ts --strict found problems (see above)" >&2; exit 1; }; else bun build.ts; fi
npx --yes hyperframes@0.9.104 browser ensure >/dev/null 2>&1 || true
nice -n 10 npx --yes hyperframes@0.9.104 render --quality "$Q" --workers ${GL_WORKERS:-6} -o "out/$N-raw.mp4" "${@:3}"
M=$(ffmpeg -hide_banner -nostats -i "out/$N-raw.mp4" -af loudnorm=I=-15:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
g() { echo "$M" | grep "\"$1\"" | sed 's/.*: "\(.*\)".*/\1/'; }
ffmpeg -y -loglevel error -i "out/$N-raw.mp4" -c:v copy -af "loudnorm=I=-15:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,alimiter=limit=0.75:attack=5:release=60:level=false,aresample=48000" -c:a aac -b:a 192k -movflags +faststart "$OUT/$N.mp4"
if [ "$Q" = delivery ]; then ffmpeg -y -loglevel error -i "$OUT/$N.mp4" -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -c:a aac -b:a 160k -movflags +faststart "$OUT/$N-web.mp4"; fi
for f in "$OUT/$N"*.mp4; do echo "$f $(stat -c %s "$f") bytes $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f") s"; done
