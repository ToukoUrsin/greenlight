#!/bin/bash
# Greenlight CPU governor (director, 3.12.2026; Touko 14:43 EET: box under load 80).
# Any process of the Greenlight film/demo lanes (cwd under RUNS/biz, RUNS/demo*, or the repo's studio/demo/audio/editor dirs) that uses more than 6 cores
# is pinned to 4 cores and reniced to 10. Never touches gpu/train-ads, paper, or other projects.
while true; do
  ps -u ubuntu -o pid=,pcpu=,nlwp= --sort=-pcpu | head -40 | while read pid cpu nl; do
    c=${cpu%.*}; [ -z "$c" ] && continue; [ "$c" -lt 600 ] && continue
    cwd=$(readlink /proc/$pid/cwd 2>/dev/null) || continue
    case "$cwd" in
      /bulk3/runs/arctichack/biz/*|/bulk2/runs/arctichack/biz/*|/bulk3/runs/arctichack/demo*|/bulk3/runs/arctichack/review*|/home/ubuntu/work/arctichack/studio*|/home/ubuntu/work/arctichack/demo*|/home/ubuntu/work/arctichack/audio*|/home/ubuntu/work/arctichack/editor*)
        a=$(( (RANDOM % 19) * 4 )); taskset -a -cp $a-$((a+3)) $pid >/dev/null 2>&1; renice -n 10 -p $pid >/dev/null 2>&1
        echo "$(date -u +%H:%M:%S) pinned $pid cpu=$cpu threads=$nl cwd=$cwd to $a-$((a+3))";;
    esac
  done
  sleep 8
done
