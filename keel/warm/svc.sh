#!/bin/bash
# usage: svc.sh start|stop <name> <cmd...>  ; pidfile in ~/warm/<name>.pid, log ~/warm/<name>.log
a=$1; n=$2; shift 2
cd ~/warm
if [ -f $n.pid ]; then kill $(cat $n.pid) 2>/dev/null; sleep 0.3; rm -f $n.pid; fi
[ "$a" = stop ] && exit 0
setsid nohup "$@" > $n.log 2>&1 < /dev/null &
echo $! > $n.pid
