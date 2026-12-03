#!/bin/bash
# native/start.sh <port> <mode> [fallback_url]: (on the target sandbox) install tsgo if missing, (re)start native/serve.py.
PORT=$1; MODE=$2; FB=$3; S=/home/user/native-src
[ -f ~/.keel-token ] || cp $S/.keel-token ~/.keel-token; chmod 600 ~/.keel-token
if [ ! -x /home/user/tsgo/node_modules/.bin/tsgo ]; then mkdir -p /home/user/tsgo && cd /home/user/tsgo && npm init -y >/dev/null && npm i @typescript/native-preview@7.0.0-dev.20260707.2 >/dev/null 2>&1; fi
P=$S/pid-$PORT; if [ -f $P ]; then kill $(cat $P) 2>/dev/null; sleep 0.5; fi
cd $S
PORT=$PORT KEEL_INITIAL_MODE=$MODE FALLBACK_URL=$FB setsid nohup python3 $S/serve.py > $S/serve-$PORT.log 2>&1 < /dev/null &
echo $! > $P; disown; sleep 2
cat $S/serve-$PORT.log; curl -s localhost:$PORT/health; echo
