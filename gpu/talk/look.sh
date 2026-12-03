#!/bin/bash
# presenter lane: look at a clip at 100 %. usage: look.sh clip.mp4 OUTPREFIX [MOUTH_Y] [EYES_Y]
#  OUTPREFIX.frames.jpg  4 whole frames at 720x1280 (0.15 s, 1/3, 2/3, end-0.2 s)
#  OUTPREFIX.mouth.jpg   lower face 360x240 at 100 %, 12 fps, 8 per row      OUTPREFIX.eyes.jpg  eyes 480x160 at 100 %, 8 fps
f="$1"; o="$2"; my="${3:-560}"; ey="${4:-380}"
d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
t=$(mktemp -d); i=0
for s in 0.15 $(python3 -c "print($d/3)") $(python3 -c "print(2*$d/3)") $(python3 -c "print(max(0,$d-0.2))"); do
  ffmpeg -y -loglevel error -ss $s -i "$f" -frames:v 1 $t/f$i.png; i=$((i+1)); done
ffmpeg -y -loglevel error -i $t/f0.png -i $t/f1.png -i $t/f2.png -i $t/f3.png -filter_complex hstack=inputs=4 -q:v 2 "$o.frames.jpg"
ffmpeg -y -loglevel error -i "$f" -vf "fps=12,crop=360:240:180:$my,tile=8x5" -frames:v 1 -q:v 2 "$o.mouth.jpg"
ffmpeg -y -loglevel error -i "$f" -vf "fps=8,crop=480:160:120:$ey,tile=4x6" -frames:v 1 -q:v 2 "$o.eyes.jpg"
rm -rf $t; ls "$o".*.jpg
