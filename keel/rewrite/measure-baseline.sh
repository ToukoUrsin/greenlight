#!/bin/bash
# Cold baseline: 3 runs each of the real lint (pnpm test:code) and prettier (pnpm test:other).
# Run on a keel-base sandbox: bash measure-baseline.sh  -> writes ~/rw/baseline/*.{out,time}
REPO=${REPO:-/home/user/excalidraw}
OUT=${OUT:-/home/user/rw/baseline}
mkdir -p "$OUT"; cd "$REPO"
for i in 1 2 3; do
  s=$(date +%s.%N); pnpm test:code > "$OUT/code.$i.out" 2>&1; rc=$?; e=$(date +%s.%N)
  echo "test:code run=$i exit=$rc secs=$(echo "$e - $s" | bc)" | tee -a "$OUT/times.txt"
done
for i in 1 2 3; do
  s=$(date +%s.%N); pnpm test:other > "$OUT/other.$i.out" 2>&1; rc=$?; e=$(date +%s.%N)
  echo "test:other run=$i exit=$rc secs=$(echo "$e - $s" | bc)" | tee -a "$OUT/times.txt"
done
echo done >> "$OUT/times.txt"
