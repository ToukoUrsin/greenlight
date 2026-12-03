#!/usr/bin/env bash
# live/deploy_plain.sh : install plaind (plain arm Exec API) on every sandbox of live/state/plain-pool.json, expose :8791,
# write the public URL back into the pool file. Sandboxes: boat new --from keel-base --no-env --type default --name live-aNN
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); BOAT="/home/ubuntu/.ascii/bin/boat --no-update"; cd /tmp
one() {
  id=$1
  $BOAT exec $id --timeout 60 -- bash -lc 'mkdir -p /home/user/live/blobs' >/dev/null
  $BOAT scp $HERE/plaind.py $id:/home/user/live/plaind.py >/dev/null
  $BOAT scp $HERE/../.keel-token $id:/home/user/live/token >/dev/null
  $BOAT exec $id --timeout 300 -- bash -lc 'cd /home/user && chmod 600 live/token && sudo loginctl enable-linger user;
    if [ ! -d /var/lib/live-base ]; then
      if [ -d live/base ]; then sudo mv live/base /var/lib/live-base; else sudo rsync -a --exclude node_modules --exclude .git excalidraw/ /var/lib/live-base/; fi;
      sudo chown root:root /var/lib/live-base; sudo chmod 700 /var/lib/live-base; fi;
    sudo rsync -a --delete --exclude node_modules --exclude .git /var/lib/live-base/ excalidraw/; sudo chown user:user excalidraw; sudo chmod 755 excalidraw;
    sudo ufw allow 8791/tcp >/dev/null 2>&1; pkill -f "^python3 /home/user/live/plaind" ; sleep 0.2;
    (setsid nohup python3 /home/user/live/plaind.py 8791 > /home/user/live/plaind.log 2>&1 &); sleep 1; curl -s localhost:8791/health; nproc; ls -d excalidraw/.git 2>&1 | head -1' | tail -1 | python3 -c 'import json,sys; print(json.loads(sys.stdin.read())["stdout"].replace("\n"," "))'
  $BOAT host $id 8791 --public --json 2>/dev/null | tail -1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["url"])' > /tmp/live-url-$id
}
ids=$(python3 -c 'import json,sys; print(" ".join(s["id"] for s in json.load(open(sys.argv[1]))))' $HERE/state/plain-pool.json)
for id in $ids; do one $id & done; wait
python3 - $HERE/state/plain-pool.json <<'EOF'
import json, sys
p = json.load(open(sys.argv[1]))
for s in p:
    s["url"] = open("/tmp/live-url-" + s["id"]).read().strip()
json.dump(p, open(sys.argv[1], "w"), indent=1)
print(json.dumps(p, indent=1))
EOF
