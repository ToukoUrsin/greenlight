#!/bin/bash
# grid.sh DIR_A DIR_B OUT_PREFIX [LABEL_A] [LABEL_B]: runs on the GPU machine (never on the box).
# For every NAME.mp4 in both dirs: a side-by-side pair (A left, B right, labelled) and one review sheet
# (per row: A first|mid|last, B first|mid|last). Writes OUT_PREFIX_pairs.mp4 (all pairs in turn), OUT_PREFIX_sheet.jpg.
set -euo pipefail
A="$1"; B="$2"; O="$3"; LA="${4:-base}"; LB="${5:-gl-wan-v1}"
F=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
T=$(mktemp -d); rows=(); pairs=()
for a in "$A"/*.mp4; do
  n=$(basename "$a" .mp4); b="$B/$n.mp4"; [ -f "$b" ] || continue
  ffmpeg -y -loglevel error -i "$a" -i "$b" -filter_complex \
    "[0:v]scale=540:960,drawtext=fontfile=$F:text='$LA':x=20:y=20:fontsize=34:fontcolor=white:box=1:boxcolor=black@0.5:boxborderw=8[l];[1:v]scale=540:960,drawtext=fontfile=$F:text='$LB':x=20:y=20:fontsize=34:fontcolor=white:box=1:boxcolor=black@0.5:boxborderw=8[r];[l][r]hstack,pad=1080:1000:0:0:black,drawtext=fontfile=$F:text='$n':x=20:y=968:fontsize=24:fontcolor=white" \
    -c:v libx264 -pix_fmt yuv420p -crf 20 -r 30 "$T/pair_$n.mp4"
  pairs+=("$T/pair_$n.mp4")
  for s in a b; do
    src=$([ $s = a ] && echo "$a" || echo "$b")
    k=$(ffprobe -v error -select_streams v:0 -count_packets -show_entries stream=nb_read_packets -of csv=p=0 "$src")
    ffmpeg -y -loglevel error -i "$src" -vf "select='eq(n,0)+eq(n,$((k/2)))+eq(n,$((k-1)))',scale=-2:320,tile=3x1:padding=4:color=white" -frames:v 1 "$T/$s.png"
  done
  ffmpeg -y -loglevel error -i "$T/a.png" -i "$T/b.png" -filter_complex "[0:v]pad=iw+24:ih:0:0:white[x];[x][1:v]hstack" "$T/row_$n.png"
  rows+=("$T/row_$n.png")
done
printf "file '%s'\n" "${pairs[@]}" > "$T/list.txt"
ffmpeg -y -loglevel error -f concat -safe 0 -i "$T/list.txt" -c copy "${O}_pairs.mp4"
args=(); for r in "${rows[@]}"; do args+=(-i "$r"); done
ffmpeg -y -loglevel error "${args[@]}" -filter_complex "vstack=inputs=${#rows[@]}" -q:v 3 "${O}_sheet.jpg"
cp "$T"/pair_*.mp4 "$(dirname "$O")/" 2>/dev/null || true
echo "${O}_pairs.mp4 ${O}_sheet.jpg (${#rows[@]} pairs)"
