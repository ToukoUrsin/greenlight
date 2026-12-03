#!/bin/bash
# rewrite/lint-local.sh [port=7090] [slots=2]
# Run the keel-lint handler (tool "lint", README Tool handler API) on THIS machine: a keeld box or any keel-base sandbox.
# Needs next to it: bin/keel-lint, results/manifest.base.json, server.py, eslintd.cjs (rewrite/deploy-lint.sh copies them).
# Starts promoted (evidence: 607-mutant oracle + shadow run on rw-serve); every AUDIT_EVERY-th call is re-run with the real
# command AFTER the answer is sent, and one disagreement demotes it to shadow (real answers served) on this machine.
# KEEL_INITIAL_MODE=shadow makes this machine earn its own promotion (PROMOTE_AFTER agreements, each costs a real run).
set -e
HERE=$(cd "$(dirname "$0")" && pwd); PORT=${1:-7090}; SLOTS=${2:-2}
H=/home/user/rwlint; mkdir -p $H
[ -f $H/sv.pid ] && sudo kill $(cat $H/sv.pid) 2>/dev/null || true; sleep 0.3
install -m 755 $HERE/bin/keel-lint $H/keel-lint; cp $HERE/server.py $HERE/eslintd.cjs $H/; cp $HERE/results/manifest.base.json $H/manifest.json
if [ -f /var/keel/token ]; then sudo cat /var/keel/token > $H/.keel-token; else cp $HERE/.keel-token $H/.keel-token; fi; chmod 600 $H/.keel-token
BASE=${KEEL_BASE:-/home/user/excalidraw}   # pristine base checkout with node_modules, same filesystem as $H
KEEL_RW_HOME=$H KEEL_LINT=$H/keel-lint KEEL_MANIFEST=$H/manifest.json KEEL_CERTS=$H/certs KEEL_BASE=$BASE KEEL_SLOTS=$SLOTS PORT=$PORT \
  KEEL_INITIAL_MODE=${KEEL_INITIAL_MODE:-promoted} AUDIT_EVERY=${AUDIT_EVERY:-25} PROMOTE_AFTER=${PROMOTE_AFTER:-20} \
  setsid nohup python3 $H/server.py > $H/server.log 2>&1 < /dev/null &
echo $! > $H/sv.pid
for i in $(seq 1 90); do curl -s -m 2 -H "Authorization: Bearer $(cat $H/.keel-token)" localhost:$PORT/health && break; sleep 1; done; echo
echo "keeld handler entry: {\"name\":\"rw-lint-local\",\"pattern\":\"^pnpm test:code$\",\"tool\":\"lint\",\"argv\":[],\"url\":\"http://127.0.0.1:$PORT\",\"how\":\"native\",\"timeout_s\":600}"
