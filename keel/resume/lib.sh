# shared by the wrappers: which Boat sandbox runs the microVMs
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SB="${KEEL_RES_SANDBOX:-$(cat "$HERE/.sandbox")}"
boat() { (cd /tmp && /home/ubuntu/.ascii/bin/boat --no-update "$@"); }
bx() { boat exec "$SB" --timeout "${T:-1800}" -- bash -lc "$1" | python3 "$HERE/bxparse.py"; }
push() { tar czf /tmp/res-src.tgz -C "$HERE" --exclude=out --exclude=.sandbox . && boat scp /tmp/res-src.tgz "$SB":/home/user/res/src.tgz >/dev/null && cp "$HERE/../workload/normalize.py" /tmp/res-normalize.py 2>/dev/null && boat scp /tmp/res-normalize.py "$SB":/home/user/res/normalize.py >/dev/null; bx 'cd ~/res && mkdir -p src && tar xzf src.tgz -C src && cp -f normalize.py src/ 2>/dev/null; true'; }
