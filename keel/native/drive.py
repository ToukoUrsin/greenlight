#!/usr/bin/env python3
"""native/drive.py <handler_url> <cases_dir> <oracle_results.jsonl> [limit] : end-to-end check of the handler.
For each case: PUT the new file as a blob, POST /run {"tool":"typecheck","argv":[],"delta":{file: sha}}, and compare the reply
byte for byte (stdout, stderr, exit) with the recorded COLD tsc answer of that case, framed as 'pnpm test:typecheck' prints it.
Prints per-case how/ms/equal and a summary."""
import hashlib, json, os, sys, time, urllib.request
url, cases, res = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
limit = int(sys.argv[4]) if len(sys.argv) > 4 else 10**9
TOKEN = os.environ.get("KEEL_TOKEN") or open(os.path.expanduser("~/.keel-token")).read().strip()
H = {"Authorization": "Bearer " + TOKEN}
def req(method, path, data=None):
    r = urllib.request.Request(url + path, data=data, method=method, headers=H)
    try: return json.loads(urllib.request.urlopen(r, timeout=900).read())
    except urllib.error.HTTPError as e: return {"http": e.code, "error": e.read().decode()[:200]}
truth = {}
for l in open(res):
    r = json.loads(l); truth[r["id"]] = r["tsc"]
dirs = {}
for d in os.listdir(cases):   # case dirs may have been renamed after generation: index by the id inside meta.json
    dirs[json.load(open(os.path.join(cases, d, "meta.json")))["id"]] = d
out = []; t_all = time.time()
for cid in sorted(truth)[:limit]:
    cdir = os.path.join(cases, dirs[cid])
    meta = json.load(open(os.path.join(cdir, "meta.json")))
    delta = {}
    for rel, name in (meta.get("files") or {meta["file"]: "new"}).items():
        if name is None: delta[rel] = None; continue
        data = open(os.path.join(cdir, name), "rb").read()
        sha = hashlib.sha256(data).hexdigest(); req("PUT", "/blob/" + sha, data); delta[rel] = sha
    t = time.time()
    r = req("POST", "/run", json.dumps({"tool": "typecheck", "argv": [], "delta": delta, "blob_url": url + "/blob/"}).encode())
    wall = int((time.time() - t) * 1000)
    tr = truth[cid]; exp_out = tr["out"] + ("[ELIFECYCLE] Command failed with exit code %d.\n" % tr["exit"] if tr["exit"] else "")
    eq = r.get("exit") == tr["exit"] and r.get("stdout") == exp_out and r.get("stderr") == "$ tsc\n"
    rec = {"id": cid, "class": meta["class"], "how": r.get("how"), "wall_ms": wall, "equal_to_cold": eq, "safe": r.get("detail", {}).get("safe"),
           "reason": r.get("detail", {}).get("unsafe_reason"), "agree": r.get("detail", {}).get("agree"), "mode_after": r.get("detail", {}).get("mode_after"), "cold_tsc_ms": tr["ms"],
           "tsgo_ms": r.get("detail", {}).get("tsgo_ms"), "real_ms": r.get("detail", {}).get("real_ms"), "tsc_exit": tr["exit"]}
    if "error" in r: rec["error"] = r["error"]
    out.append(rec); print(json.dumps(rec), flush=True)
import collections
c = collections.Counter((o["how"], o["equal_to_cold"]) for o in out)
med = lambda xs: sorted(xs)[len(xs) // 2] if xs else None
print("SUMMARY n=%d by (how, equal_to_cold): %s" % (len(out), dict((str(k), v) for k, v in c.items())))
for how in sorted(set(o["how"] for o in out), key=str):
    xs = [o["wall_ms"] for o in out if o["how"] == how]
    print("  how=%s n=%d median_ms=%s p90_ms=%s" % (how, len(xs), med(xs), sorted(xs)[int(len(xs) * .9)] if xs else None))
print("  total wall %.1f s" % (time.time() - t_all))
