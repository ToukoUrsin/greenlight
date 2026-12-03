#!/usr/bin/env bash
# Runs on a farm machine: bundle once, then one still per COMP:FRAME[:NAME]. Called by tools/stills.sh.
set -euo pipefail
OUT="$1"; shift
CLI=/home/ubuntu/work/arctichack/studio/scaffold/node_modules/@remotion/cli/remotion-cli.js
B=$(mktemp -d)
node "$CLI" bundle src/index.ts --out-dir="$B" --log=error
mkdir -p "$OUT"
for spec in "$@"; do
  IFS=: read -r comp frame name <<< "$spec"
  name="${name:-$comp-f$frame}"
  node "$CLI" still "$B" "$comp" "$OUT/$name.png" --frame="$frame" --log=error
  echo "STILL $OUT/$name.png"
done
rm -rf "$B"
