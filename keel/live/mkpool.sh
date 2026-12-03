#!/usr/bin/env bash
# live/mkpool.sh N : N fresh plain-arm sandboxes (default type, from the keel-base snapshot, 2 h ttl) + plaind on each.
# Uses N Boat starts. Overwrites live/state/plain-pool.json.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); BOAT="/home/ubuntu/.ascii/bin/boat --no-update"; N=${1:-1}; cd /tmp
echo '[' > /tmp/live-pool.json
for i in $(seq 0 $((N-1))); do
  name=live-a$(printf %02d $i)
  j=$($BOAT new --from keel-base --no-env --type default --ttl 7200 --name $name --json | tail -1)
  [ $i -gt 0 ] && echo ',' >> /tmp/live-pool.json
  echo "$j" | python3 -c 'import json,sys; o=json.load(sys.stdin); print(json.dumps({"name": sys.argv[1], "id": o["id"], "ip": o["ip"]}))' $name >> /tmp/live-pool.json
done
echo ']' >> /tmp/live-pool.json
python3 -c 'import json,sys; json.dump(json.load(open("/tmp/live-pool.json")), open(sys.argv[1], "w"), indent=1)' $HERE/state/plain-pool.json
bash $HERE/deploy_plain.sh
