#!/bin/bash
# cfgtest/install.sh (runs ON the machine, from /home/user/cfgtest; deploy.sh copies the files): cfgd :7096 (127.0.0.1) + lint
# config shim. KEELD=1 also patches /home/user/memo/keeld.py (keeld_patch.py), restarts keeld (drops its sessions) and registers
# memo-cfg-test. Needs warm's local testd (/home/user/warmtest, :7091) and rw's shim (/home/user/rwlint).
set -e
D=/home/user/cfgtest; KB=${KEEL_BASE:-/var/keel/base}; cd $D
cp /home/user/warmtest/frame.py /home/user/warmtest/normalize.py /home/user/warmtest/parsecheck.cjs $D/
sudo cat /var/keel/token > $D/.keel-token; chmod 600 $D/.keel-token
chmod 755 $D/eslint-cfg-shim
grep -q 'keel eslint drop-in' $KB/node_modules/.bin/eslint && { echo "base .bin/eslint is a shim, not the original"; exit 1; }
cp $KB/node_modules/.bin/eslint $D/eslint-orig.sh.tmp && mv $D/eslint-orig.sh.tmp $D/eslint-orig.sh; chmod 644 $D/eslint-orig.sh
mkdir -p /home/user/rwlint/cfgsup && cp $D/eslint-orig.sh $D/lint_fmt.cjs /home/user/rwlint/cfgsup/ && chmod 755 /home/user/rwlint/cfgsup && chmod 644 /home/user/rwlint/cfgsup/*
mkdir -p /home/user/rwlint/cfg; chmod 1777 /home/user/rwlint/cfg
find /home/user/rwlint/cfg -maxdepth 1 -name '*.no' -delete   # refusals of an older shim version
python3 $D/eslint-cfg-shim --hash $KB > /home/user/rwlint/cfg/base-hash.tmp && mv /home/user/rwlint/cfg/base-hash.tmp /home/user/rwlint/cfg/base-hash
python3 -c "
import json
m = json.load(open('/home/user/rwlint/manifest.json'))
json.dump({x['path']: x['base']['stderr'] for x in m['modules'] if x.get('base') and x['base'].get('stderr')}, open('/home/user/rwlint/cfg/base-noise.json', 'w'))"
if [ "${SHIM_ONLY:-0}" = 1 ]; then echo "shim only"; exit 0; fi
sudo pkill -f "^python3 $D/cfgd[.]py" || true; sleep 0.3
for m in $(mount | grep -o '/home/user/cfgw/[0-9a-f]*' | sort -u); do sudo umount -l $m || true; done
sudo bash -c "cd $D && KEEL_BASE=$KB PORT=7096 CFG_MAX=${CFG_MAX:-2} CFG_FORKS=${CFG_FORKS:-$(( $(nproc) > 4 ? $(nproc) - 1 : 3 ))} setsid nohup python3 $D/cfgd.py >> $D/cfgd.log 2>&1 < /dev/null &"
for i in $(seq 40); do curl -s -m 2 -H "Authorization: Bearer $(cat $D/.keel-token)" localhost:7096/ | grep -q '"ok": true' && break; sleep 0.25; done
if [ "${KEELD:-0}" = 1 ]; then
  python3 $D/keeld_patch.py /home/user/memo/keeld.py
  sudo pkill -f "^python3 /home/user/memo/keeld[.]py" || true; sleep 0.3
  sudo bash -c "KEEL_PUBLIC_URL=http://[$(ip -6 addr show scope global | grep -o "2[0-9a-f:]*::[0-9a-f]*" | head -1)]:8780 setsid nohup python3 /home/user/memo/keeld.py >> /var/keel/keeld.log 2>&1 < /dev/null &"
  for i in $(seq 120); do curl -s localhost:8780/health >/dev/null && break; sleep 0.5; done
  curl -s -X POST -H "Authorization: Bearer $(cat $D/.keel-token)" -d @$D/handler.json localhost:8780/handlers | head -c 200; echo
fi
curl -s -m 5 -H "Authorization: Bearer $(cat $D/.keel-token)" localhost:7096/ | head -c 300; echo; echo "lint base hash $(cat /home/user/rwlint/cfg/base-hash)"
