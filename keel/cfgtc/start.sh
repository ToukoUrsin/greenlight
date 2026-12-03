#!/bin/bash
# cfgtc/start.sh [port=7096] [base_url=http://127.0.0.1:7081/run]: (on the target sandbox) install tsgo if missing, (re)start cfgtc/serve.py.
# Does not touch keeld, the warm tsc drivers (:7081/:7082) or native (:7095).
PORT=${1:-7096}; BASE=${2:-http://127.0.0.1:7081/run}; S=/home/user/cfgtc
chmod 600 $S/token
if [ ! -x /home/user/tsgo/node_modules/.bin/tsgo ]; then mkdir -p /home/user/tsgo && cd /home/user/tsgo && npm init -y >/dev/null && npm i @typescript/native-preview@7.0.0-dev.20260707.2 >/dev/null 2>&1; fi
pkill -f "node --max-old-space-size=4096 $S/tsc_driver.js" 2>/dev/null
P=$S/pid-$PORT; if [ -f $P ]; then pkill -g $(cat $P) 2>/dev/null; kill $(cat $P) 2>/dev/null; sleep 0.5; fi
# drivers / overlays of a previous instance
for m in $(mount | grep -o "/home/user/cfgtc-run[^ ]*/m" ); do sudo umount -l $m; done; sudo rm -rf /home/user/cfgtc-run/cfg /home/user/cfgtc-run/race
cd $S
# CFG_MAX: config-hash drivers kept warm (LRU); a seeded driver holds ~1.2-2.7 GB RSS, keeld machines also run testd workers
PORT=$PORT BASE_URL=$BASE CFG_MAX=${CFG_MAX:-2} KEEL_TOKEN_FILE=$S/token setsid nohup python3 $S/serve.py > $S/serve-$PORT.log 2>&1 < /dev/null &
echo $! > $P; disown; sleep 1.5
cat $S/serve-$PORT.log; curl -s localhost:$PORT/health; echo
