#!/bin/bash
# cfgtc/deploy.sh <sandbox-id> [port=7096] [base_url=http://127.0.0.1:7081/run]
# Installs the config-hash typecheck handler (cfgtc/serve.py + tsc_driver.js) on a keeld machine and registers it in keeld as
# memo-cfg-tsc (config_aware: only calls whose session state touches a config file reach it, see cfgtc/keeld-config-aware.patch).
# Runs next to the existing handlers; restarts nothing else.
set -e
ID=$1; PORT=${2:-7096}; BASE=${3:-http://127.0.0.1:7081/run}
B=/home/ubuntu/.ascii/bin/boat; D=$(cd "$(dirname "$0")" && pwd); cd /tmp
$B --no-update exec $ID --timeout 60 -- bash -lc "mkdir -p /home/user/cfgtc" >/dev/null
for f in serve.py tsc_driver.js shellcmd.py rule.py start.sh keeld_patch.py; do $B --no-update scp $D/$f $ID:/home/user/cfgtc/ >/dev/null 2>&1; done
$B --no-update scp $D/../.keel-token $ID:/home/user/cfgtc/token >/dev/null 2>&1
$B --no-update exec $ID --timeout 300 -- bash /home/user/cfgtc/start.sh $PORT $BASE
# keeld's guard sends config-touching calls to the real command only; KEELD_PATCH=1 lets it try config_aware handlers first
# (cfgtc/keeld_patch.py, idempotent). That is a keeld code change: keeld restarts (same environment, cwd and log as before).
if [ "${KEELD_PATCH:-0}" = 1 ]; then
  $B --no-update exec $ID --timeout 120 -- bash -lc 'set -e; F=/home/user/memo/keeld.py; P=$(pgrep -f "^python3 $F" | head -1); [ -n "$P" ] || { echo "no keeld running"; exit 1; }
    grep -q cfgtc-config-aware $F || { cp $F $F.pre-cfgtc; python3 /home/user/cfgtc/keeld_patch.py $F; }
    python3 -c "import ast,sys; ast.parse(open(sys.argv[1]).read())" $F
    if [ $(stat -c %Y $F) -gt $(sudo stat -c %Y /proc/$P) ]; then
      ENVS=$(sudo cat /proc/$P/environ | tr "\0" "\n" | grep "^KEEL_" | tr "\n" " "); CWD=$(sudo readlink /proc/$P/cwd)
      sudo pkill -f "^python3 /home/user/memo/keeld[.]py" || true; sleep 0.5
      sudo setsid bash -c "cd $CWD && $ENVS nohup python3 $F >> /var/keel/keeld.log 2>&1 < /dev/null &" < /dev/null > /dev/null 2>&1
      for i in $(seq 120); do curl -s -m 2 localhost:8780/health >/dev/null && break; sleep 0.5; done; echo "keeld restarted with the cfgtc patch"
    else echo "running keeld already has the cfgtc patch"; fi'
fi
REG='{"add":[{"name":"memo-cfg-tsc","pattern":"^\\s*(?:pnpm (?:run )?test:typecheck|npx tsc|pnpm (?:exec )?tsc)\\b","tool":"typecheck","url":"http://127.0.0.1:'$PORT'","how":"warm-proc","argv":[],"timeout_s":900,"config_aware":true}]}'
if [ "${REGISTER:-1}" = 1 ]; then
  $B --no-update exec $ID --timeout 60 -- bash -lc "curl -s -m 10 -X POST -H \"Authorization: Bearer \$(cat /home/user/cfgtc/token)\" -d '$REG' localhost:8780/handlers | head -c 300; echo" || echo "keeld registration failed (keeld not on :8780?)"
fi
echo "handler entry: $REG"
