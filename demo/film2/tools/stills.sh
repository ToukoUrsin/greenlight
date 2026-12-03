#!/usr/bin/env bash
# Stills through the farm (never a bundle on the box).
#   tools/stills.sh s3:120 s3:300 Film:1680            -> RUNS/review/demo2/s3-f120.png, s3-f300.png, Film-f1680.png
#   OUT=/bulk3/runs/arctichack/review/demo2/s3 tools/stills.sh s3:120:wipe   -> .../s3/wipe.png
# COMP is s1..s5 (frame is local to the scene) or Film (absolute frame).
set -euo pipefail
FILM="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${OUT:-/bulk3/runs/arctichack/review/demo2}"
mkdir -p "$OUT"
exec bun /home/ubuntu/work/arctichack/factory/farm.ts exec --in "$FILM/" --out "$OUT/" --cores 4 --cwd "$FILM" -- bash "$FILM/tools/_stills_inner.sh" "$OUT" "$@"
