#!/usr/bin/env python3
"""native/redteam_check.py [handler_url]: re-run the red team's native cases (redteam/cases/n-*.json) against the native handler and
compare with the red team's COLD results (redteam/results/cold/<coldkey>.json) and their earlier handler run (results/handler/<id>.json).
Classes as redteam/compare.py: UNSOUND (answered, exit or verdict differs from cold), OUTPUT_DIFF, DECLINED, EQUAL. Writes
native/results/redteam-after.jsonl and prints before/after."""
import base64, hashlib, json, os, sys, glob, time, urllib.request, collections
HERE = os.path.dirname(os.path.abspath(__file__)); RT = os.path.join(HERE, "..", "redteam")
sys.path.insert(0, RT); sys.path.insert(0, os.path.join(HERE, "..", "workload"))
import compare as C
from run import coldkey
url = (sys.argv[1] if len(sys.argv) > 1 else "https://box-node-9971839a09e4361d-7095.on.boat.dev").rstrip("/")
TOK = open(os.path.join(HERE, "..", ".keel-token")).read().strip(); H = {"Authorization": "Bearer " + TOK}
def req(m, p, data=None):
    try: return 200, json.loads(urllib.request.urlopen(urllib.request.Request(url + p, data=data, method=m, headers=H), timeout=900).read())
    except urllib.error.HTTPError as e: return e.code, {"error": e.read().decode()[:300]}
def cls(c, r, status):
    co = json.load(open(os.path.join(RT, "results", "cold", coldkey(c) + ".json"))) if os.path.exists(os.path.join(RT, "results", "cold", coldkey(c) + ".json")) else None
    if status == "declined": return "DECLINED"
    if status == "error": return "HANDLER_ERROR"
    if co is None or co.get("exit") is None: return "NO_COLD"
    if r.get("exit") != co["exit"] or C.sig(c["target"], c["cmd"], r) != C.sig(c["target"], c["cmd"], co): return "UNSOUND"
    if C.nz(c["cmd"], (r.get("stdout") or "") + (r.get("stderr") or "")) != C.nz(c["cmd"], (co.get("stdout") or "") + (co.get("stderr") or "")): return "OUTPUT_DIFF"
    return "EQUAL"
rows = []; before = collections.Counter(); after = collections.Counter()
for f in sorted(glob.glob(os.path.join(RT, "cases", "n-*.json"))):
    c = json.load(open(f))
    hb = os.path.join(RT, "results", "handler", c["id"] + ".json")
    if os.path.exists(hb):
        h = json.load(open(hb)); b = cls(c, h, h.get("status", "ok"))
    else: b = "NOT_RUN"
    delta = {}; skip = None
    for p, v in c["delta"].items():
        if v is None: delta[p] = None; continue
        if isinstance(v, dict) and "symlink" in v: skip = "symlink"; break
        data = v.encode() if isinstance(v, str) else base64.b64decode(v["b64"])
        s = hashlib.sha256(data).hexdigest(); req("PUT", "/blob/" + s, data); delta[p] = s
    if skip: a, r, how = "SKIP_" + skip, {}, None
    else:
        t = time.time()
        code, r = req("POST", "/run", json.dumps({"tool": "typecheck", "argv": [], "cwd": c["cwd"], "delta": delta, "blob_url": url + "/blob/"}).encode())
        st = "declined" if code == 422 else ("error" if code != 200 else "ok")
        a = cls(c, r, st); how = r.get("how")
    before[b] += 1; after[a] += 1
    row = {"id": c["id"], "before": b, "after": a, "how": how, "gated": (r.get("detail") or {}).get("gated"), "exit": r.get("exit")}
    rows.append(row); print(json.dumps(row), flush=True)
open(os.path.join(HERE, "results", "redteam-after.jsonl"), "w").write("".join(json.dumps(x) + "\n" for x in rows))
print("BEFORE", dict(before)); print("AFTER ", dict(after))
