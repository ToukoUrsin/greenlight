#!/usr/bin/env bash
# Crop every source photo to 480x832 (9:16 portrait, cover + center crop) for Wan 2.2 I2V at 480p.
set -euo pipefail
mkdir -p /workspace/gl/photos480
for f in /workspace/gl/photos/*.jpg; do
  b=$(basename "$f")
  ffmpeg -y -loglevel error -i "$f" -vf "scale=480:832:force_original_aspect_ratio=increase,crop=480:832" -q:v 2 "/workspace/gl/photos480/$b"
done
ls /workspace/gl/photos480 | wc -l
