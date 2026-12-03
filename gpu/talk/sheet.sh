#!/bin/bash
# presenter lane: stills for looking at a clip (runs on arctic-3d). usage: sheet.sh clip.mp4  -> clip.sheet.jpg (whole frame, 6 fps) and clip.mouth.jpg (lower face, 12 fps)
f="$1"; b="${f%.mp4}"
nice -n 10 ffmpeg -y -loglevel error -i "$f" -vf "fps=6,scale=270:480,tile=10x4" -frames:v 1 -q:v 3 "$b.sheet.jpg"
nice -n 10 ffmpeg -y -loglevel error -i "$f" -vf "fps=12,crop=${2:-300:260:210:${3:-430}},tile=10x7" -frames:v 1 -q:v 2 "$b.mouth.jpg"
