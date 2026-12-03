#!/bin/bash
# presenter lane: one contact sheet for a set of clips (runs on arctic-3d). usage: sheet_all.sh OUT.jpg clip1.mp4 clip2.mp4 ...   (one row per clip, 3 frames per second, id printed on the row)
out="$1"; shift; rows=""; i=0; tmp=$(mktemp -d)
F=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
for f in "$@"; do
  n=$(basename "$f" .mp4)
  dt=""; [ -f $F ] && dt=",drawtext=fontfile=$F:text='$n':x=8:y=8:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6"
  nice -n 10 ffmpeg -y -loglevel error -i "$f" -vf "fps=3,scale=180:320,tile=12x1,pad=2160:320$dt" -frames:v 1 -q:v 3 "$tmp/r$i.jpg" && rows="$rows -i $tmp/r$i.jpg" && i=$((i+1))
done
if [ $i -gt 1 ]; then nice -n 10 ffmpeg -y -loglevel error $rows -filter_complex "vstack=inputs=$i" -frames:v 1 -q:v 3 "$out"; else cp $tmp/r0.jpg "$out"; fi
rm -rf $tmp; ls -la "$out"
