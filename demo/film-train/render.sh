#!/bin/bash
# bash demo/film-train/render.sh [looks|draft]
# One command: reads ../numbers-train.json (build.ts), renders the 41 s opening and the end card (HyperFrames),
# joins them to 73.9 s of picture (75.3 s of sound, plus the last line) from Thursday's film, masters the sound to -15 LUFS and writes
#   $TRAIN_SCRATCH/tomorrows-train.mp4  and a copy at  $RUNS/demo/out/tomorrows-train.mp4
# Then qa.sh writes frame sheets and a loudness plot next to it. Uploads nothing.
# Fresh numbers first:  bun demo/numbers-train.ts && bash demo/film-train/render.sh
# Needs the box (Thursday's film and the run data are on /bulk3). At most 8 cores: 6 Chrome workers, ffmpeg -threads 8.
set -e
cd "$(dirname "$0")"
Q=${1:-looks}
RUNS=${RUNS:-/bulk3/runs/arctichack}
SCR=${TRAIN_SCRATCH:-/bulk2/runs/train-scratch/video}
THU=${THURSDAY_FILM:-$RUNS/demo/out/tomorrows-studio-submission-v2.mp4}
RAW="$SCR/out/opening-raw.mp4"; JOIN="$SCR/out/join.mov"; OUT="$SCR/tomorrows-train.mp4"
mkdir -p "$SCR/out"
bun build.ts
[ -s assets/media/wall.mp4 ] || bash prep.sh
if [ "$SKIP_RENDER" != 1 ]; then
  nice -n 10 npx --yes hyperframes@0.9.104 render --quality "$Q" --workers ${GL_WORKERS:-6} -o "$RAW"
fi
FF="nice -n 10 ffmpeg -y -hide_banner -threads 8"
# The cut (seconds). Opening picture 0-40.9, its sound 0-40.0; Thursday's sound fades in from 10.1 under our last card (J-cut, 0.5 s crossfade),
# Thursday's picture at 11.5 (its logo), through hunt, factory and wall to 66.0; then learn 86.0-105.4 (32 and 16 beats of the
# 96 bpm bed are skipped, so the music stays in step); then our end card under Thursday's last line (115.4-119.6).
O_V=40.9; O_A=40.0; XF=0.5; A1=10.1; V1=11.5; E1=66.0; S2=86.0; E2=105.4; S3=115.4; E3=119.6; END_AT=41.0; END_LEN=4.2
# level the opening (music only) to -16.5 LUFS, so the voice that follows does not come in quieter than the music before it
I=$(HEAVY_OK=1 $FF -nostats -t $O_A -i "$RAW" -af ebur128 -f null - 2>&1 | awk '/Integrated loudness:/{f=1} f&&/I:/{print $2; exit}')
G=$(awk -v i="$I" 'BEGIN{printf "%.2f", -16.5 - i}')
echo "render.sh: opening measures $I LUFS, gain $G dB"
LBL="drawtext=fontfile=assets/fonts/ibm-plex-mono-latin-500-normal.ttf:text='FILMED THURSDAY 3.12.':fontsize=24:fontcolor=0xE4B62B:x=w-tw-110:y=74:box=1:boxcolor=0x0B0D0C@0.86:boxborderw=14"
AF="aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
HEAVY_OK=1 $FF -loglevel error -i "$RAW" -i "$THU" -filter_complex "
[0:v]trim=0:$O_V,setpts=PTS-STARTPTS,fps=30,format=yuv420p,setsar=1[v1];
[1:v]trim=$V1:$E1,setpts=PTS-STARTPTS,fps=30,format=yuv420p,setsar=1,$LBL[v2];
[1:v]trim=$S2:$E2,setpts=PTS-STARTPTS,fps=30,format=yuv420p,setsar=1,$LBL[v3];
[0:v]trim=$END_AT:$(awk "BEGIN{print $END_AT+$END_LEN}"),setpts=PTS-STARTPTS,fps=30,format=yuv420p,setsar=1[v4];
[v1][v2][v3][v4]concat=n=4:v=1:a=0[v];
[0:a]atrim=0:$O_A,asetpts=PTS-STARTPTS,$AF,volume=${G}dB,afade=t=in:d=0.05[a1];
[1:a]atrim=$A1:$E1,asetpts=PTS-STARTPTS,$AF,afade=t=out:st=$(awk "BEGIN{print $E1-$A1-0.03}"):d=0.03[a2];
[1:a]atrim=$S2:$E2,asetpts=PTS-STARTPTS,$AF,afade=t=in:d=0.03,afade=t=out:st=$(awk "BEGIN{print $E2-$S2-0.2}"):d=0.2[a3];
[1:a]atrim=$S3:$E3,asetpts=PTS-STARTPTS,$AF,afade=t=in:d=0.03,apad=whole_dur=$END_LEN,atrim=0:$END_LEN[a4];
[a1][a2]acrossfade=d=$XF:c1=tri:c2=tri[a12];[a12][a3][a4]concat=n=3:v=0:a=1[a]" -map "[v]" -map "[a]" -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -r 30 -g 60 -c:a pcm_s16le "$JOIN"
# master: two-pass loudnorm to -15 LUFS, the limiter Thursday's film used; the picture is copied
M=$(HEAVY_OK=1 $FF -nostats -i "$JOIN" -af loudnorm=I=-15:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
g() { echo "$M" | grep "\"$1\"" | sed 's/.*: "\(.*\)".*/\1/'; }
HEAVY_OK=1 $FF -loglevel error -i "$JOIN" -c:v copy -af "loudnorm=I=-15:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,alimiter=limit=0.75:attack=5:release=60:level=false,aresample=48000" -c:a aac -b:a 192k -movflags +faststart "$OUT"
rm -f "$JOIN"
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT")
awk -v d="$D" 'BEGIN{ if (d > 120.0) { print "render.sh: " d " s is over 2:00" > "/dev/stderr"; exit 1 } }'
cp "$OUT" "$RUNS/demo/out/tomorrows-train.mp4"
echo "render.sh: $OUT $(stat -c %s "$OUT") bytes $D s; copy at $RUNS/demo/out/tomorrows-train.mp4"
bash qa.sh "$OUT"
