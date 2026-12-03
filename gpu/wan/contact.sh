#!/bin/bash
# contact.sh IN.mp4 OUT.jpg [input.jpg] : input photo + first / middle / last frame side by side, 400 px tall
set -e
in="$1"; out="$2"; src="$3"
n=$(ffprobe -v error -select_streams v:0 -count_packets -show_entries stream=nb_read_packets -of csv=p=0 "$in")
mid=$((n/2)); last=$((n-1))
args=(); f=""
if [ -n "$src" ]; then args+=(-i "$src"); fi
args+=(-i "$in")
vi=$([ -n "$src" ] && echo 1 || echo 0)
fc=""
if [ -n "$src" ]; then fc="[0:v]scale=-2:400[s];"; fi
fc="$fc[$vi:v]select='eq(n,0)+eq(n,$mid)+eq(n,$last)',scale=-2:400,tile=3x1:padding=6:color=white[t]"
if [ -n "$src" ]; then fc="$fc;[s][t]hstack=inputs=2[o]"; else fc="$fc;[t]null[o]"; fi
ffmpeg -y -loglevel error "${args[@]}" -filter_complex "$fc" -map "[o]" -frames:v 1 -q:v 3 "$out"
