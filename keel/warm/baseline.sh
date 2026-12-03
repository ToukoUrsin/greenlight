#!/bin/bash
# Cold baselines on a fresh keel-base sandbox: run 0 = first touch (lazy forked disk), runs 1..N = reported.
# usage: bash baseline.sh [runs]   -> ~/warm/base/{tc,vt}-<i>.{out,ms,exit}, summary in ~/warm/base/summary.txt
cd ~/excalidraw
mkdir -p ~/warm/base; O=~/warm/base
N=$1; [ -z "$N" ] && N=3
pnpm -v >/dev/null 2>&1
ms(){ echo $(( ($(date +%s%N)-$1)/1000000 )); }
for i in $(seq 0 $N); do
  t=$(date +%s%N); pnpm test:typecheck > $O/tc-$i.out 2>&1; e=$?; echo "$(ms $t)" > $O/tc-$i.ms; echo $e > $O/tc-$i.exit
  echo "typecheck run $i: $(cat $O/tc-$i.ms) ms exit $e" | tee -a $O/summary.txt
done
for i in $(seq 0 $N); do
  t=$(date +%s%N); pnpm test:app --watch=false > $O/vt-$i.out 2>&1; e=$?; echo "$(ms $t)" > $O/vt-$i.ms; echo $e > $O/vt-$i.exit
  echo "vitest run $i: $(cat $O/vt-$i.ms) ms exit $e" | tee -a $O/summary.txt
done
echo DONE >> $O/summary.txt
