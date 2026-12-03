#!/bin/bash
# On a recorder sandbox: stop a runner from claiming more sessions (hold) or release the hold.
#   bash hold.sh hold | release
cd ~/workload/raw || exit 1
if [ "$1" = hold ]; then
  for n in $(seq 1 999); do s=$(printf "s%03d" $n); [ -e $s/claimed ] || { mkdir -p $s && touch $s/claimed $s/hold; }; done
else
  for d in s*/; do [ -f $d/hold ] && python3 -c "import shutil,sys;shutil.rmtree(sys.argv[1])" $d; done
fi
ls | wc -l
