#!/bin/bash
# Run warm/testd.py UNCHANGED on the burst head, with its vtworker pool replaced by burst (bvt.py local faces 7791,7792):
# selection (warm coverage) -> fleet memo (warm) -> burst (the files that must run, spread over the fleet).
# Needs in ~/burst/warm: testd.py frame.py normalize.py covmap.json (burst builds it from workload/oracle covmap.jsonl.gz).
cd ~/burst/warm && cp ../token .keel-token && chmod 600 .keel-token
pkill -f 'python3 testd[.]py'; sleep 0.3
(PORT=7090 WORKERS=7791,7792 COVMAP=$HOME/burst/warm/covmap.json COLD_BASE=$HOME/coldbase-w1/base2 BASE_REPO=/home/user/excalidraw \
  nohup setsid python3 testd.py > ~/burst/testd.log 2>&1 < /dev/null &)
sleep 15; head -c 600 ~/burst/testd.log
