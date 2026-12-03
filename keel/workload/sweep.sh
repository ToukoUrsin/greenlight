#!/bin/bash
# on a recorder sandbox: finish sessions whose runner failed after the agent ended (python3 record.py finish), every 60 s
cd ~/workload
while true; do
  WL_ISOLATE=1 WL_PREFIX=$PREFIX WL_BASE=/home/user/excalidraw python3 record.py finish >> ~/sweep.log 2>&1
  t=0; until [ $t -ge 6 ]; do t=$((t+1)); timeout 10 tail -f /dev/null; done
done
