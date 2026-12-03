#!/usr/bin/env bash
# memo/deploy_fleet.sh <front-id> <id> [<id>...] : the whole keel fleet in one command, on keel-base sandboxes.
#  per machine (in parallel): keeld (memo/deploy.sh), 2 warm tsc drivers (memo/warm-local.sh 2), native tsgo handler :7095
#  (native/deploy.sh, promoted, DECLINE_UNSAFE=1 -> 422 -> cold), rw's eslint shim (rewrite/deploy-shim.sh; keeld binds it over
#  node_modules/.bin/eslint in every run). Then peers (memo entries replicate to every machine), front.py on <front-id>:8790,
#  handlers (upsert). Prints the front URL (put it in memo/url). Restarting keeld drops its sessions.
#  CFG=0 skips memo/deploy_cfg.sh, SHIMS=0 skips shim/deploy.sh (KEEL_SHIMS=1), TESTD_N=2 two warm test workers.
#  env: NO_FRONT=1 (only the per-machine part), ONLY_FRONT=1 (only peers + front + handlers), SKIP_TOOLS=1 (keeld + peers + front only), LOG=dir (per-machine logs, default /tmp/memo-fleet-logs)
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); K=$(cd $HERE/.. && pwd); BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; FRONT=$1; shift
LOG=${LOG:-/tmp/memo-fleet-logs}; mkdir -p $LOG
cd /tmp; b(){ $BOAT --no-update "$@"; }
ip6(){ b exec $1 --timeout 30 -- bash -lc 'ip -6 addr show scope global | grep -o "2[0-9a-f:]*::[0-9a-f]*" | head -1' | python3 -c 'import json,sys; print(json.loads(sys.stdin.read().strip().splitlines()[-1])["stdout"].strip())'; }
one(){ id=$1
  $HERE/deploy.sh $id || echo "deploy.sh exit $?"
  b exec $id --timeout 300 -- bash -lc 'mkdir -p /home/user/memowarm; cp /home/user/memo/warm-local.sh /home/user/memowarm/; bash /home/user/memowarm/warm-local.sh 2' || echo "warm-local exit $?"
  if [ "${SKIP_TOOLS:-0}" != 1 ]; then
    bash $K/native/deploy.sh $id 7095 promoted && b exec $id --timeout 120 -- bash -lc 'DECLINE_UNSAFE=1 bash /home/user/native-src/start.sh 7095 promoted' || echo "native exit $?"
    bash $K/rewrite/deploy-shim.sh $id || echo "rw shim exit $?"
    if [ "${WARM_TESTD:-1}" = 1 ]; then   # warm's test handler, local (1 worker x 3 forks, ~3 GB), certified vs cold base
      b exec $id --timeout 60 -- bash -lc 'mkdir -p /home/user/warmtest' >/dev/null
      b scp $K/warm/testd-pack.tgz $id:/home/user/warmtest/testd-pack.tgz >/dev/null; b scp $K/warm/testd-local.sh $id:/home/user/warmtest/testd-local.sh >/dev/null
      b exec $id --timeout 900 -- bash -lc "cd /home/user/warmtest && tar xzf testd-pack.tgz && bash testd-local.sh ${TESTD_N:-1} 3" || echo "testd exit $?"   # TESTD_N=2: 2 warm workers (wide selections)
    fi
    [ "${CFG:-1}" = 1 ] && { bash $HERE/deploy_cfg.sh $id || echo "cfg exit $?"; }   # config-hash handlers (cfgtc :7096, cfgtest :7097)
    [ "${SHIMS:-1}" = 1 ] && { bash $K/shim/deploy.sh $id || echo "shim exit $?"; }   # vitest/tsc drop-ins, keeld restarted with KEEL_SHIMS=1 (code is in memo/keeld.py)
  fi
  b exec $id --timeout 30 -- bash -lc 'curl -s -m 5 localhost:8780/health; echo; ls -la /home/user/rwlint/eslint-shim; curl -s -m 5 localhost:7095/health; echo'
}
[ "${ONLY_FRONT:-0}" = 1 ] || { for id in "$@"; do one $id > $LOG/$id.log 2>&1 & done; wait; }
[ "${NO_FRONT:-0}" = 1 ] && { echo "machines done (NO_FRONT=1: peers/front/handlers skipped)"; exit 0; }
URLS=""; for id in "$@"; do URLS="$URLS,http://[$(ip6 $id)]:8780"; done; URLS=${URLS#,}
PEERS=$(python3 -c 'import json,sys; print(json.dumps(sys.argv[1].split(",")))' "$URLS")
for id in "$@"; do SELF="http://[$(ip6 $id)]:8780"
  b exec $id --timeout 60 -- bash -lc "T=\$(sudo cat /var/keel/token); curl -s -X POST -H \"Authorization: Bearer \$T\" -d '{\"self\": \"$SELF\", \"peers\": $PEERS}' localhost:8780/peers" >/dev/null & done; wait
b exec $FRONT --timeout 60 -- bash -lc "sudo pkill -f '^python3 /home/user/memo/front[.]py'; sleep 0.3; sudo ufw allow 8790/tcp >/dev/null 2>&1; sudo bash -c 'KEEL_BACKENDS=$URLS PORT=8790 nohup python3 /home/user/memo/front.py >> /var/keel/front.log 2>&1 &'" >/dev/null || true
URL=$(b host $FRONT 8790 --public --json 2>/dev/null | tail -1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["url"])')
sleep 2
# handlers (memo/handlers-fleet.json, replaces the list on every machine): tests -> memo-test-1 (warm's testd on this machine)
# or warm's remote warm-test-*, least busy first; typecheck -> warm tsc driver first (0.2 s body edits), after 1 s the hedge
# partner memo-native-tsc (tsgo 2-3 s; declines unsafe -> local cold tsc); its own pattern never matches. Lint: no handler,
# rw's eslint shim is bound into every run. 127.0.0.1 handlers must be named memo-*.
curl -s -X POST -H "Authorization: Bearer $(cat $K/.keel-token)" -d @$HERE/handlers-fleet.json $URL/handlers > $LOG/handlers.json
if [ "${CFG:-1}" = 1 ] && ! grep -q "'kill', '-9', '-%d'" $K/cfgtc/serve.py; then   # cfgtc's config-aware typecheck (see deploy_cfg.sh)
  curl -s -X POST -H "Authorization: Bearer $(cat $K/.keel-token)" -d '{"add":[{"name":"memo-cfg-tsc","pattern":"^\\s*(?:pnpm (?:run )?test:typecheck|npx tsc|pnpm (?:exec )?tsc)\\b","tool":"typecheck","url":"http://127.0.0.1:7096","how":"warm-proc","argv":[],"timeout_s":900,"config_aware":true}]}' $URL/handlers >> $LOG/handlers.json
fi
echo $URL