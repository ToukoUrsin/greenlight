#!/bin/bash
# bash demo/film-train/prep.sh : cuts the footage the opening needs into assets/media (git-ignored) from the run data.
# Needs the box (RUNS on /bulk3). ffmpeg is capped at 8 threads. Wall slugs: one per line in $WALL_SLUGS
# (films that are on the public front page wall; the list stays out of the repo).
set -e
cd "$(dirname "$0")"
RUNS=${RUNS:-/bulk3/runs/arctichack}
WALL_SLUGS=${WALL_SLUGS:-/bulk2/runs/train-scratch/video/wall-slugs.txt}
PACK=${PACK_SLUG:-holdfastcoffeeco}
PHONE=${PHONE_PNG:-../../status/train/page-audit/A-unthrottled-holdfastcoffeeco.png}
M=assets/media; mkdir -p $M
FF="nice -n 10 ffmpeg -y -hide_banner -loglevel error -threads 8"
# 1. the wall: 40 night films, 10 x 4 tiles of 192x341, cropped to 1920x1080, 8.4 s, no sound
mapfile -t SL < "$WALL_SLUGS"; SL=("${SL[@]:0:40}")
[ "${#SL[@]}" = 40 ] || { echo "prep.sh: need 40 slugs in $WALL_SLUGS, got ${#SL[@]}" >&2; exit 1; }
IN=(); FC=""; LAY=""; LBL=""
for i in "${!SL[@]}"; do
  IN+=(-ss 1.5 -t 8.4 -i "$RUNS/biz/${SL[$i]}/preview.mp4")
  FC+="[$i:v]fps=30,scale=192:342,setsar=1[v$i];"; LBL+="[v$i]"
  LAY+="$(( (i%10)*192 ))_$(( (i/10)*342 ))"; [ $i -lt 39 ] && LAY+="|"
done
HEAVY_OK=1 $FF "${IN[@]}" -filter_complex "${FC}${LBL}xstack=inputs=40:layout=$LAY:fill=black,crop=1920:1080:0:144[o]" -map "[o]" -an -c:v libx264 -preset veryfast -crf 18 -pix_fmt yuv420p -r 30 $M/wall.mp4
# 2. the change request: the last 4 s of the film before and after (mortarsnow take 1), last frame held 5 s
HEAVY_OK=1 $FF -ss 13.5 -i "$RUNS/biz/mortarsnow/final.mp4" -t 4 -vf "fps=30,scale=540:960,tpad=stop_mode=clone:stop_duration=5" -an -c:v libx264 -preset veryfast -crf 17 -pix_fmt yuv420p $M/change-before.mp4
HEAVY_OK=1 $FF -ss 13.5 -i "$RUNS/biz/mortarsnow/takes/1/final.mp4" -t 4 -vf "fps=30,scale=540:960,tpad=stop_mode=clone:stop_duration=5" -an -c:v libx264 -preset veryfast -crf 17 -pix_fmt yuv420p $M/change-after.mp4
# 3. the owner page on a phone (a screenshot the page audit took), the buyer's pack posters
cp "$PHONE" $M/phone.png
cp "$RUNS/biz/$PACK/delivery/$PACK-poster-16x9.jpg" $M/pack-wide.jpg
cp "$RUNS/biz/$PACK/delivery/$PACK-poster-9x16.jpg" $M/pack-tall.jpg
ls -la $M
