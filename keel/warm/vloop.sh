#!/bin/bash
# vloop.sh <idfile> <k> : shard k loops vverify.py over the ids in idfile until each has a result (cold refs arrive over time)
cd ~/warm; ids=$(cat $1); k=$2
while true; do
  VV_DUMP=/home/user/warm/vdump python3 vverify.py /home/user/warm-cases /home/user/warm-coldall /home/user/warm/vverify-s$k.jsonl $ids >> ~/warm/vverify-s$k.log 2>&1
  n=$(cat vverify-s$k.jsonl 2>/dev/null | wc -l); t=$(echo $ids | wc -w)
  [ "$n" -ge "$t" ] && break
  sleep 30
done
echo DONE >> ~/warm/vverify-s$k.log
