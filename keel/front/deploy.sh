#!/usr/bin/env bash
# front/deploy.sh <sandbox-id> [entry|rollback|status|leaf|unleaf]   |   front/deploy.sh <entry-id> fleet <other-keeld-id>...
#   fleet    = leaf on every other keeld machine + entry with LEAF_PORT=8795: every session gets native/memo answers on its machine.
#   entry    (default) put keel-front in place of memo/front.py on that keeld machine: same port, same KEEL_BACKENDS in the same
#            order (read from the running front.py, so session affinity sha256(session) mod N does not move), ~1 s gap.
#            The keeld on that machine is found by address; its sessions get native/memo/dedupe answers, the other
#            machines' sessions are proxied unchanged. If no front.py runs: KEEL_BACKENDS (default http://127.0.0.1:8780), PORT (8790).
#   leaf     (optional, on the OTHER keeld machines) keel-front on :8795 in front of that machine's own keeld only. Then
#            LEAF_PORT=8795 bash deploy.sh <entry-id> entry   points the entry at the leaves (same order -> same affinity), so
#            sessions of every machine get native/memo answers, not only the entry machine's. (tested across two sandboxes at two sites,
#            results/fleet-*.jsonl; the leaf port is hosted with 'boat host' because sandboxes reach only hosted ports.)
#   rollback stop keel-front, start memo/front.py again with the saved environment.
#   status   /health + the "front" block of /stats.
# Needs front/bin/keel-front (built on a keel-base sandbox: cd front && cargo build --release; copy target/release/keel-front).
set -euo pipefail
ID=$1; MODE=${2:-entry}; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd)
cd /tmp
b(){ $BOAT --no-update "$@"; }
x(){ b exec $ID --timeout 120 -- bash -lc "$1" | python3 -c 'import sys,json; d=json.load(sys.stdin); sys.stdout.write(d.get("stdout","")); sys.stderr.write(d.get("stderr",""))'; }
LEAF=${LEAF_PORT:-}
case $MODE in
leaf)
  x 'mkdir -p /home/user/front/bin'
  b scp $HERE/bin/keel-front $ID:/home/user/front/bin/keel-front.new >/dev/null
  x 'cd /home/user/front/bin; chmod +x keel-front.new; sudo fuser -k -n tcp 8795 2>/dev/null; sleep 0.3; mv -f keel-front.new keel-front
sudo bash -c "ulimit -n 1000000; KEEL_BACKENDS=http://127.0.0.1:8780 KEEL_LOCAL=0 PORT=8795 nohup /home/user/front/bin/keel-front >> /var/keel/front-leaf.log 2>&1 &"
sleep 0.7; curl -s localhost:8795/health; echo'
  b host $ID 8795 --public --json >/dev/null 2>&1 || true   # other sandboxes reach only hosted ports (bearer token required by keel-front)
  ;;
entry)
  x 'mkdir -p /home/user/front/bin'
  b scp $HERE/bin/keel-front $ID:/home/user/front/bin/keel-front.new >/dev/null
  ENTRY='
set -e
cd /home/user/front/bin; chmod +x keel-front.new; mv -f keel-front.new keel-front
P=$(pgrep -f "^python3 [^ ]*front[.]py" | head -1 || true)
if [ -n "$P" ]; then
  sudo cat /proc/$P/environ | tr "\0" "\n" | grep -E "^(KEEL_BACKENDS|PORT|KEEL_TOKEN_FILE)=" | sed "s/=\(.*\)$/='"'"'\1'"'"'/" | sudo tee /var/keel/front.py.env >/dev/null
  sudo readlink -f /proc/$P/cwd | sudo tee /var/keel/front.py.cwd >/dev/null
  sudo cat /proc/$P/cmdline | tr "\0" " " | sudo tee /var/keel/front.py.cmd >/dev/null
fi
[ -f /var/keel/front.py.env ] || echo "KEEL_BACKENDS='"'"'${KEEL_BACKENDS:-http://127.0.0.1:8780}'"'"'
PORT='"'"'${PORT:-8790}'"'"'" | sudo tee /var/keel/front.py.env >/dev/null
sudo cat /var/keel/front.py.env
sudo cp /var/keel/front.py.env /var/keel/front.env
if [ -n "__LEAF__" ]; then   # swap each remote backend for its leaf front when one answers there
  . <(sudo cat /var/keel/front.py.env); NEW=""
  for u in $(echo $KEEL_BACKENDS | tr "," " "); do
    h=$(echo $u | sed -E "s#^http://\[?([^]/]*)\]?:[0-9]+.*#\1#")
    if ! ip -6 addr | grep -q " $h/" && curl -s -m 2 "${u%:*}:__LEAF__/health" | grep -q keel-front; then u="${u%:*}:__LEAF__"; fi
    NEW="$NEW,$u"
  done
  { sudo grep -v "^KEEL_BACKENDS=" /var/keel/front.py.env || true; echo "KEEL_BACKENDS='"'"'${NEW#,}'"'"'"; } | sudo tee /var/keel/front.env
fi
sudo pkill -f "^python3 [^ ]*front[.]py" || true
sudo fuser -k -n tcp $(. <(sudo cat /var/keel/front.py.env); echo ${PORT:-8790}) 2>/dev/null || true
sleep 0.3
sudo bash -c "set -a; . /var/keel/front.env; set +a; ulimit -n 1000000; KEEL_LOCAL=auto nohup /home/user/front/bin/keel-front >> /var/keel/front.log 2>&1 &"
sleep 0.7; sudo tail -1 /var/keel/front.log; . <(sudo cat /var/keel/front.py.env); curl -s localhost:${PORT:-8790}/health; echo'
  x "${ENTRY//__LEAF__/$LEAF}"
  ;;
unleaf)  # stop the leaf on that machine (after a rollback of the entry)
  x 'sudo fuser -k -n tcp 8795 2>/dev/null; sleep 0.2; curl -s -m 2 localhost:8795/health || echo leaf stopped'
  ;;
fleet)   # deploy.sh <entry-id> fleet <other-keeld-id>... : leaves on the others, then the entry pointing at them
  shift 2
  for id in "$@"; do bash "$0" $id leaf & done; wait
  LEAF_PORT=8795 bash "$0" $ID entry
  ;;
rollback)
  x '
sudo fuser -k -n tcp $(. <(sudo cat /var/keel/front.py.env 2>/dev/null); echo ${PORT:-8790}) 2>/dev/null || true; sleep 0.3
CMD=$(sudo cat /var/keel/front.py.cmd 2>/dev/null || echo "python3 /home/user/memo/front.py"); CWD=$(sudo cat /var/keel/front.py.cwd 2>/dev/null || echo /home/user/memo)
sudo bash -c "set -a; . /var/keel/front.py.env; set +a; cd $CWD; nohup $CMD >> /var/keel/frontpy.log 2>&1 &"
sleep 1; . <(sudo cat /var/keel/front.py.env); curl -s localhost:${PORT:-8790}/health; echo'
  ;;
status)
  x '. <(sudo cat /var/keel/front.py.env 2>/dev/null); P=${PORT:-8790}; curl -s localhost:$P/health; echo; curl -s -H "Authorization: Bearer $(sudo cat /var/keel/token)" localhost:$P/stats | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin).get(\"front\")))"'
  ;;
esac
