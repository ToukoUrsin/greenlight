#!/usr/bin/env bash
# spec/deploy.sh <sandbox-id> : keeld (memo/deploy.sh, with spec/keeld_patch.py applied) + keel-spec proxy on :8781 in front of it.
# Prints the public proxy URL. Speculation is per request: header X-Keel-Spec: on|off (default SPEC_DEFAULT=on).
set -euo pipefail
ID=$1; BOAT=${BOAT:-/home/ubuntu/.ascii/bin/boat}; HERE=$(cd "$(dirname "$0")" && pwd); KEEL=$(dirname "$HERE")
T=$(mktemp -d /tmp/spec-deploy.XXXX); mkdir $T/memo
cp $KEEL/memo/*.py $KEEL/memo/*.js $KEEL/memo/*.sh $T/memo/ 2>/dev/null || true
[ -f $HERE/keeld_base.py ] || cp $KEEL/memo/keeld.py $HERE/keeld_base.py    # frozen copy of memo/keeld.py: all A/B rounds use one keeld (rm it to take memo's latest)
python3 $HERE/keeld_patch.py ${KEELD_BASE:-$HERE/keeld_base.py} $T/memo/keeld.py     # wave 3: KEELD_BASE=spec/keeld_base3.py (memo's 12:46 keeld, with handlers)
cp $T/memo/keeld.py $HERE/keeld_spec.py     # the exact keeld that was deployed
ln -s $KEEL/warm $T/warm; ln -s $KEEL/workload $T/workload; ln -s $KEEL/.keel-token $T/.keel-token
BOAT=$BOAT bash $T/memo/deploy.sh $ID
cd /tmp
b(){ $BOAT --no-update "$@"; }
b exec $ID --timeout 60 -- bash -lc 'mkdir -p /home/user/spec' >/dev/null
for f in keelspec.py specmodel.py model.json cpu.sh; do b scp $HERE/$f $ID:/home/user/spec/$f >/dev/null; done
b scp $KEEL/.keel-token $ID:/home/user/spec/token >/dev/null
b exec $ID --timeout 60 -- bash -lc 'chmod 600 /home/user/spec/token; pkill -f "^python3 /home/user/spec/keelspec[.]py" || true; sleep 0.3
cd /home/user/spec; KEEL_TOKEN_FILE=/home/user/spec/token SPEC_UPSTREAM=http://127.0.0.1:8780 SPEC_PORT=8781 SPEC_EV_R='"${SPEC_EV_R:-}"' SPEC_DUR_MS='"${SPEC_DUR_MS:-}"' SPEC_NEED='"${SPEC_NEED:-}"' SPEC_GATE='"${SPEC_GATE:-1}"' SPEC_NO_ANSI='"${SPEC_NO_ANSI:-1}"' SPEC_THETA='"${SPEC_THETA:-0.6}"' SPEC_LANES='"${SPEC_LANES:-2}"' setsid nohup python3 /home/user/spec/keelspec.py >> /home/user/spec/proxy.log 2>&1 < /dev/null &
sleep 1; curl -s localhost:8781/health'
b host $ID 8781 --public --json 2>/dev/null | tail -1
rm -rf $T
