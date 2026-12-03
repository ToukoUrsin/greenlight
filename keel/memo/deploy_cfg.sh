#!/usr/bin/env bash
# memo/deploy_cfg.sh <id> [<id>...]: config-hash handlers on keeld machines (deploy_fleet.sh runs it per machine; CFG=0 skips).
#  cfgtc typecheck :7096 (memo-cfg-tsc, config_aware) + cfgtest tests :7097 and lint config shim (memo-cfg-test, config_ok).
#  keeld (memo/keeld.py) already routes guarded calls to these two and nothing else to them: no keeld patch, no keeld restart.
#  Needs the machine's warm tsc :7081 (warm-local.sh), warm testd :7091 and rw's shim (deploy_fleet.sh installs all three).
#  memo-cfg-test is in memo/handlers-fleet.json; memo-cfg-tsc is upserted by cfgtc/deploy.sh (and again by deploy_fleet.sh).
#  CFG_MAX=1 CFG_FORKS=2 by default (16 GB large: vitest forks are 3-4 GB, the box OOMed at 14:25 with more).
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); K=$(cd $HERE/.. && pwd); BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; cd /tmp
b(){ $BOAT --no-update "$@"; }
# cfgtc is deployed only once its killp no longer runs 'sudo kill -9 -PGID': procps-ng 4.0.4 /usr/bin/kill parses that as
# kill(-1, SIGKILL) = every process on the machine (strace-proven on bx_du8peekc 14:45; it killed that machine twice).
cfgtc_safe(){ ! grep -q "'kill', '-9', '-%d'" $K/cfgtc/serve.py; }
for id in "$@"; do
  if cfgtc_safe; then bash $K/cfgtc/deploy.sh $id 7096 >/dev/null || echo "$id cfgtc exit $?"
  else echo "$id cfgtc SKIPPED (cfgtc/serve.py killp: sudo kill -9 -PGID kills the whole machine; needs 'kill -9 -- -PGID')"; fi
  SHIM_ONLY=1 bash $K/cfgtest/deploy.sh $id | tail -2 || echo "$id cfgtest exit $?"
  # cfgtest's install.sh starts cfgd on 7096 = cfgtc's port: start cfgd here on 7097 instead (same command line otherwise)
  b exec $id --timeout 120 -- bash -lc 'D=/home/user/cfgtest; KB=/var/keel/base
    sudo pkill -f "^python3 $D/cfgd[.]py"; sleep 0.3
    for m in $(mount | grep -o "/home/user/cfgw/[0-9a-f]*" | sort -u); do sudo umount -l $m || true; done
    sudo bash -c "cd $D && KEEL_BASE=$KB PORT=7097 CFG_MAX=${CFG_MAX:-1} CFG_FORKS=${CFG_FORKS:-2} setsid nohup python3 $D/cfgd.py >> $D/cfgd.log 2>&1 < /dev/null &"
    sed -i "s#127.0.0.1:7096#127.0.0.1:7097#" $D/oracle.py   # the e2e/oracle copy on this machine talks to cfgd on 7097
    for i in $(seq 40); do curl -s -m 2 -H "Authorization: Bearer $(cat $D/.keel-token)" localhost:7097/ | grep -q "\"ok\": true" && break; sleep 0.25; done
    echo "cfgd7097 $(curl -s -m 2 -H "Authorization: Bearer $(cat $D/.keel-token)" localhost:7097/ | head -c 60) cfgtc7096 $(curl -s -m 2 localhost:7096/health | head -c 60)"' \
    | python3 -c 'import json,sys; [print(json.loads(l).get("stdout","").strip()) for l in sys.stdin if l.startswith("{")]'
  if [ "${REGISTER:-0}" = 1 ]; then
    H=$(python3 -c 'import json,sys; print(json.dumps({"add": [h for h in json.load(open(sys.argv[1]))["replace"] if h["name"].startswith("memo-cfg-")]}))' $HERE/handlers-fleet.json)
    b exec $id --timeout 60 -- bash -lc "curl -s -m 10 -X POST -H \"Authorization: Bearer \$(sudo cat /var/keel/token)\" -d '$H' localhost:8780/handlers | head -c 200; echo"
  fi
done
