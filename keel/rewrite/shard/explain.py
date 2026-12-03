#!/usr/bin/env python3
"""Why does a sharded file differ from the whole file under one task?  python3 explain.py tasks.json <task id> <test file> <outdir> [k=4]
Same overlay namespace as oracle.py; keeps whole.json and merged.json (shard.mjs run --no-verify-fail, round-robin) and prints the
console logs (type, content) that are in one and not in the other, with counts."""
import collections, json, os, subprocess, sys
BASE = "/home/user/excalidraw"; HERE = os.path.dirname(os.path.abspath(__file__))
tasks = json.load(open(sys.argv[1])); tid, test, OUT = sys.argv[2], sys.argv[3], sys.argv[4]; K = sys.argv[5] if len(sys.argv) > 5 else "4"
t = next(x for x in tasks if x["id"] == tid); T = OUT + "/x"; subprocess.run(["sudo", "rm", "-rf", T]); os.makedirs(T + "/u"); os.makedirs(T + "/w"); os.makedirs(OUT + "/cache", exist_ok=True)
dels = []
for rel, content in t["files"].items():
    if content is None: dels.append(rel); continue
    os.makedirs(os.path.dirname(T + "/u/" + rel), exist_ok=True); open(T + "/u/" + rel, "w", encoding="utf8").write(content)
open(OUT + "/nolist.json", "w").write("{}")
open(T + "/deleted", "w").write("\n".join(dels) + "\n")
NS = r'''set -e
mount -t overlay overlay -o lowerdir=$BASE,upperdir=$T/u,workdir=$T/w $BASE
while read -r f; do [ -n "$f" ] && rm -f "$BASE/$f"; done < $T/deleted
cd $BASE
set +e
E="sudo -u $U -H env -i HOME=/home/$U PATH=$P CI=true KEEL_VT_CACHE=$CACHE KEEL_VT_RUNMODE=1"
$E node --import $HERE/../vt/preload.mjs $HERE/shard.mjs one --file "$F" --out $OUT/whole.json > $OUT/whole.log 2>&1
$E node $HERE/shard.mjs run --file "$F" --k $K --no-verify-fail --no-verify-stderr --fallback-list $OUT/nolist.json --out $OUT/merged.json > $OUT/merged.log 2>&1
exit 0
'''
PATHV = subprocess.check_output(["bash", "-lc", "echo $PATH"], text=True).strip(); USER = subprocess.check_output(["id", "-un"], text=True).strip()
subprocess.run(["sudo", "-E", "unshare", "-m", "--propagation", "private", "bash", "-c", NS], env=dict(os.environ, BASE=BASE, T=T, U=USER, P=PATHV, HERE=HERE, F=test, K=K, OUT=OUT, CACHE=OUT + "/cache"))
w = json.load(open(OUT + "/whole.json")); m = json.load(open(OUT + "/merged.json"))
cw = collections.Counter((l.get("type"), l.get("content")) for l in w.get("logs") or []); cm = collections.Counter((l.get("type"), l.get("content")) for l in m.get("logs") or [])
print(json.dumps({"task": tid, "file": test, "how": m.get("shard"), "whole_fail": w.get("fail"), "merged_fail": m.get("fail"), "whole_logs": sum(cw.values()), "merged_logs": sum(cm.values()),
  "only_or_more_in_whole": [{"n_whole": cw[k], "n_merged": cm[k], "type": k[0], "content": (k[1] or "")[:400]} for k in cw if cw[k] > cm[k]][:6],
  "only_or_more_in_merged": [{"n_whole": cw[k], "n_merged": cm[k], "type": k[0], "content": (k[1] or "")[:400]} for k in cm if cm[k] > cw[k]][:6]}, indent=1))
