#!/usr/bin/env bash
# live/render_remote.sh <cast> <card.json> <out.mp4> [render.py options] : render the cast to mp4 on a Boat sandbox (ffmpeg does not run on the box).
# Sandbox: LIVE_RENDER_BOX (default live-a04, set up with ffmpeg + pillow + pyte under /home/user/render). Also writes <out>.frame.png (one frame).
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); BOAT="/home/ubuntu/.ascii/bin/boat --no-update"; ID=${LIVE_RENDER_BOX:-bx_njr639ca}
CAST=$(realpath "$1"); CARD=$(realpath "$2"); OUT=$(realpath -m "$3"); shift 3; T=r$$
cd /tmp
$BOAT scp $HERE/render.py $ID:/home/user/render/render.py >/dev/null && $BOAT scp $CAST $ID:/home/user/render/$T.cast >/dev/null && $BOAT scp $CARD $ID:/home/user/render/$T.json >/dev/null || { echo "copy to sandbox failed"; exit 1; }
$BOAT exec $ID --timeout 900 -- bash -lc "cd /home/user/render && venv/bin/python render.py $T.cast $T.mp4 --card $T.json $* && ffmpeg -y -loglevel error -ss ${LIVE_FRAME_AT:-40} -i $T.mp4 -frames:v 1 $T.png" | tail -1 | python3 -c 'import json,sys; d=json.loads(sys.stdin.read() or "{}"); print(d.get("stdout","")[-400:], d.get("stderr","")[-400:], "exit", d.get("exitCode"))'
$BOAT scp $ID:/home/user/render/$T.mp4 $OUT >/dev/null && $BOAT scp $ID:/home/user/render/$T.png $OUT.frame.png >/dev/null && ls -la $OUT
