#!/bin/bash
# run vverify.py in P parallel shards (one per warm worker) over every case that has a cold reference; resumable
P=${P:-2}; cd ~/warm
ids=$(ls ~/warm-coldall/*.json | xargs -n1 basename | sed 's/.json$//' | sort)
for k in $(seq 0 $((P-1))); do
  mine=$(echo "$ids" | awk -v k=$k -v p=$P 'NR % p == k')
  (nohup setsid python3 vverify.py /home/user/warm-cases /home/user/warm-coldall /home/user/warm/vverify-$k.jsonl $mine > ~/warm/vverify-$k.log 2>&1 < /dev/null &)
done
