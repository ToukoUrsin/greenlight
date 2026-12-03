#!/usr/bin/env python3
"""Ground truth for test selection: for each change (a mutant, or an agent's final fix state), a cold full
vitest run on the base commit with that change applied, compared per test file with a base run.
  python3 oracle.py prep                 (local) fix deltas from traces -> oracle/fixdeltas/<sid>.json
  python3 oracle.py run --shard k/n      (sandbox) base run x2, then every item -> oracle/{mutants,fixes}/<id>.json
Env: WL_BASE = clean checkout with node_modules (default /home/user/excalidraw)."""
import argparse, glob, hashlib, json, os, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get("WL_BASE", "/home/user/excalidraw")
OUT = f"{HERE}/oracle"


def sha_file(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest() if os.path.exists(p) else None


def prep():
    """final file state of each recorded session (mutant + Edit/Write + shell-side fs deltas), minus what equals base"""
    os.makedirs(f"{OUT}/fixdeltas", exist_ok=True)
    n = 0
    for t in sorted(glob.glob(f"{HERE}/traces/*.jsonl")):
        sid = os.path.basename(t)[:-6]
        recs = [json.loads(l) for l in open(t)]
        mid = recs[0]["mutant"]
        final = dict(json.load(open(f"{HERE}/mutants/{mid}/delta.json")))
        for r in recs:
            if r["kind"] == "write" and r.get("sha"):
                final[r["path"]] = r["sha"]
            if r["kind"] == "exec" and r.get("fs"):
                final.update(r["fs"])
        final = {p: h for p, h in final.items() if not p.endswith(".tsbuildinfo") and h != sha_file(f"{BASE}/{p}")}
        json.dump({"session": sid, "mutant": mid, "fs_capture": recs[0].get("fs_capture", False), "delta": final},
                  open(f"{OUT}/fixdeltas/{sid}.json", "w"), indent=1)
        n += 1
    print(n, "fix deltas")


def vitest(ws, tag):
    out = f"/tmp/oracle-{tag}.json"
    if os.path.exists(out):
        os.remove(out)
    t = time.time()
    q = subprocess.run(f"pnpm vitest run --reporter=json --outputFile={out}", shell=True, cwd=ws, capture_output=True, text=True,
                       env=dict(os.environ, CI="true"), timeout=1200)
    wall = time.time() - t
    res = {}
    if os.path.exists(out):
        j = json.load(open(out))
        for f in j["testResults"]:
            path = os.path.relpath(f["name"], ws)
            res[path] = {"status": f["status"], "tests": {a["fullName"]: a["status"] for a in f["assertionResults"]},
                         "message": (f.get("message") or "")[:300]}
    return {"exit": q.returncode, "wall_s": round(wall, 1), "files": res, "stderr_tail": q.stderr[-500:] if not res else ""}


def diff(base, run):
    changed = {}
    for f in sorted(set(base["files"]) | set(run["files"])):
        a, b = base["files"].get(f), run["files"].get(f)
        if a is None or b is None:
            changed[f] = {"why": "file missing in " + ("base" if a is None else "run")}
            continue
        flips = {k: [a["tests"].get(k), b["tests"].get(k)] for k in set(a["tests"]) | set(b["tests"]) if a["tests"].get(k) != b["tests"].get(k)}
        if a["status"] != b["status"] or flips:
            changed[f] = {"file_status": [a["status"], b["status"]], "tests_changed": len(flips), "examples": dict(list(sorted(flips.items()))[:5])}
    return changed


def apply(ws, delta, blobdir):
    for p, h in delta.items():
        fp = f"{ws}/{p}"
        if os.path.exists(fp):
            os.remove(fp)
        if h is not None:
            os.makedirs(os.path.dirname(fp), exist_ok=True)
            open(fp, "wb").write(open(f"{blobdir}/{h}", "rb").read())


def revert(ws, delta):
    for p in delta:
        fp, bp = f"{ws}/{p}", f"{BASE}/{p}"
        if os.path.exists(fp):
            os.remove(fp)
        if os.path.exists(bp):
            shutil.copy2(bp, fp)


def run(shard):
    k, n = map(int, shard.split("/"))
    ws = os.environ.get("ORACLE_WS", "/home/user/oracle-ws/excalidraw")
    if not os.path.exists(ws):
        os.makedirs(ws)
        subprocess.run(["rsync", "-a", "--exclude", "node_modules", "--exclude", ".git", f"{BASE}/", f"{ws}/"], check=True)
        subprocess.run(f"cd {BASE} && for d in node_modules */node_modules */*/node_modules; do [ -d $d ] && mkdir -p {ws}/$(dirname $d) && cp -al $d {ws}/$d; done; true", shell=True)
        # pnpm .bin shims embed the checkout path
        subprocess.run(f"grep -rlF {BASE} {ws}/node_modules/.bin {ws}/*/node_modules/.bin {ws}/*/*/node_modules/.bin 2>/dev/null | while read f; do sed 's#{BASE}#{ws}#g' $f > $f.new && chmod --reference=$f $f.new && mv $f.new $f; done", shell=True)
    os.makedirs(f"{OUT}/mutants", exist_ok=True); os.makedirs(f"{OUT}/fixes", exist_ok=True)
    bp = f"{OUT}/base-{os.uname().nodename}.json"
    if not os.path.exists(bp):
        b1, b2 = vitest(ws, "base1"), vitest(ws, "base2")
        json.dump({"run1": b1, "nondeterministic_files": diff(b1, b2), "run2_wall_s": b2["wall_s"]}, open(bp, "w"))
    base = json.load(open(bp))["run1"]
    print("base", base["wall_s"], len(base["files"]), "files", flush=True)
    items = [("mutants", os.path.basename(d), json.load(open(f"{d}/delta.json"))) for d in sorted(glob.glob(f"{HERE}/mutants/m*"))]
    items += [("fixes", os.path.basename(p)[:-5], json.load(open(p))["delta"]) for p in sorted(glob.glob(f"{OUT}/fixdeltas/*.json"))]
    order = list(enumerate(items))
    if os.environ.get("ORACLE_REVERSE") == "1":  # a second box working the same shard from the other end
        order.reverse()
    for i, (kind, iid, delta) in order:
        o = f"{OUT}/{kind}/{iid}.json"
        if i % n != k or os.path.exists(o):
            continue
        rec = {"id": iid, "kind": {"mutants": "mutant", "fixes": "fix"}[kind], "changed_files": sorted(delta), "base_commit": "548eff0c3dedbee7a1839f66940098e65d9446a2"}
        if not delta:
            rec.update(identical_to_base=True, changed_test_files=[], detail={}, note="final state equals base: no run needed (base is deterministic)")
        else:
            apply(ws, delta, f"{HERE}/blobs")
            try:
                r = vitest(ws, iid)
            finally:
                revert(ws, delta)
            d = diff(base, r)
            rec.update(identical_to_base=False, changed_test_files=sorted(d), detail=d, exit=r["exit"], wall_s=r["wall_s"],
                       files_seen=len(r["files"]), host=os.uname().nodename)
            if not r["files"]:
                rec["error"] = r["stderr_tail"]
        json.dump(rec, open(o, "w"), indent=1)
        print(kind, iid, len(rec["changed_test_files"]), rec.get("wall_s"), flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("action", choices=["prep", "run", "local"])
    ap.add_argument("--shard", default="0/1")
    a = ap.parse_args()
    if a.action == "local":  # fix deltas equal to base need no run
        prep()
        os.makedirs(f"{OUT}/fixes", exist_ok=True)
        for p in sorted(glob.glob(f"{OUT}/fixdeltas/*.json")):
            d = json.load(open(p))
            o = f"{OUT}/fixes/{d['session']}.json"
            if not d["delta"] and not os.path.exists(o):
                json.dump({"id": d["session"], "kind": "fix", "changed_files": [], "base_commit": "548eff0c3dedbee7a1839f66940098e65d9446a2",
                           "identical_to_base": True, "changed_test_files": [], "detail": {}, "fs_capture": d["fs_capture"],
                           "note": "final state equals base: no run needed (base is deterministic)"}, open(o, "w"), indent=1)
        todo = [os.path.basename(p)[:-5] for p in glob.glob(f"{OUT}/fixdeltas/*.json") if not os.path.exists(f"{OUT}/fixes/{os.path.basename(p)}")]
        print("fix deltas needing a run:", " ".join(sorted(todo)))
    else:
        prep() if a.action == "prep" else run(a.shard)
