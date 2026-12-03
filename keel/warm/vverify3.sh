#!/bin/bash
# vverify3.sh <i> <n_instances> [P=3]: this instance verifies every n-th case (offset i) of the 183 with P parallel shards
# (outputs dumped for summarize.py). Resumable. Results: ~/warm/vv3-<k>.jsonl, dumps ~/warm/vdump3/
I=$1; N=$2; P=${3:-3}; cd ~/warm
ids=$(ls ~/warm-coldall/*.json | xargs -n1 basename | sed 's/.json$//' | sort | awk -v i=$I -v n=$N 'NR % n == i')
for k in $(seq 0 $((P-1))); do
  mine=$(echo "$ids" | awk -v k=$k -v p=$P 'NR % p == k')
  (VV_DUMP=/home/user/warm/vdump3 nohup setsid python3 vverify.py /home/user/warm-cases /home/user/warm-coldall /home/user/warm/vv3-$I-$k.jsonl $mine > ~/warm/vv3-$I-$k.log 2>&1 < /dev/null &)
done
