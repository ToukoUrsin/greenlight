#!/bin/bash
# warm/deploy_on.sh <sandbox-id> [workers=2] [forks=4]: certified warm test handler (testd + warm Vitest workers) on ANY keel-base
# sandbox, one command from the box. Needs on the sandbox an excalidraw checkout with node_modules at the recorded base commit
# (~/excalidraw, else /var/keel/base, else SRC=<path>). Copies warm/testd-pack.tgz + the bearer token, starts N workers (2 at a
# time: forks <= cores), certifies each worker's base run == the recorded cold base run, serves POST /run on :7090 (bearer),
# opens ufw 7090, prints the URL. Rerun = redeploy (git-restores the worker checkouts first). RAM: ~3 GB per worker.
set -e
ID=$1; N=${2:-2}; F=${3:-4}; HERE=$(cd "$(dirname "$0")" && pwd); BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}
cd /tmp
$BOAT --no-update scp $HERE/testd-pack.tgz $ID:/home/user/testd-pack.tgz >/dev/null
$BOAT --no-update scp $HERE/../.keel-token $ID:/home/user/.warm-token >/dev/null
$BOAT --no-update exec $ID --timeout 1200 -- bash -lc "mkdir -p ~/warm && tar xzf ~/testd-pack.tgz -C ~/warm && mv ~/.warm-token ~/warm/.keel-token && chmod 600 ~/warm/.keel-token && SRC=${SRC:-} bash ~/warm/start_warm.sh $N $F" | python3 -c "
import sys, json
for l in sys.stdin:
    try: j = json.loads(l)
    except Exception: print(l, end=''); continue
    if isinstance(j, dict) and 'stdout' in j: print(j.get('stdout', '') + j.get('stderr', ''), end='')
    elif isinstance(j, dict) and j.get('type') in ('stdout', 'stderr'): print(j.get('data', ''), end='')
"
$BOAT --no-update host $ID 7090 2>&1 | tail -3
