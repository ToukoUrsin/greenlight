#!/usr/bin/env python3
"""Proof that normalize.ROOT (linear) == normalize.ROOT_RE (old backtracking regex) and that the whole normalize() output is
unchanged: python3 workload/normalize_check.py
  1. every stored raw tool output of every trace (exec.raw_sha blobs), for its own tool class and for "test" and "other":
     old normalize (ROOT_RE, run in a subprocess pool with a 20 s cap) vs new normalize -> byte-identical
  2. 200,000 random path-like strings: ROOT_RE.sub vs ROOT.sub -> identical
  3. normalize.selfcheck(): pathological tokens within 2 s"""
import glob, json, multiprocessing as mp, os, random, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import normalize as N


def old_norm(a):
    tool, h = a
    N.ROOT = N.ROOT_RE  # the old regex, in this worker process only
    return N.normalize(tool, open(f"{HERE}/blobs/{h}", "rb").read())


def main():
    items = set()
    for p in glob.glob(f"{HERE}/traces/*.jsonl"):
        for l in open(p):
            r = json.loads(l)
            if r["kind"] == "exec" and r.get("raw_sha") and os.path.exists(f"{HERE}/blobs/{r['raw_sha']}"):
                for tool in {r.get("tool", "other"), "test", "other"}:
                    items.add((tool, r["raw_sha"]))
    items = sorted(items)
    pool = mp.Pool(min(16, os.cpu_count() or 4))
    jobs = [(a, pool.apply_async(old_norm, (a,))) for a in items]
    same, diff, hung, worst = 0, [], [], 0.0
    for a, j in jobs:
        t = time.time(); new = N.normalize(a[0], open(f"{HERE}/blobs/{a[1]}", "rb").read()); worst = max(worst, time.time() - t)
        try:
            old = j.get(timeout=20)
        except mp.TimeoutError:
            hung.append(a); continue
        if old == new:
            same += 1
        else:
            diff.append(a)
    pool.terminate()
    random.seed(7)
    atoms = ["a", "b", "x.y", "packages", "excalidraw-app", "node_modules", "package.json", "tsconfig.json", "", "file:", "tmp", "work", "ws", ".."]
    seps = ["/", "/", "/", " ", ":", '"', "'", "(", ")", ",", "\n", "//"]
    fz = 0
    for _ in range(200000):
        s = "".join(random.choice(atoms) + random.choice(seps) for _ in range(random.randint(1, 12)))
        if N.ROOT_RE.sub("<R>/", s) != N.ROOT.sub("<R>/", s):
            print("FUZZ DIFF", repr(s)); break
        fz += 1
    # 4. scaling on one slash-heavy token with no repo dir in it ("/seg0/seg1/.../segK:x"): old regex is exponential in K
    import subprocess
    scale = []
    for k in (12, 16, 20, 24, 3000):
        s = "/" + "/".join("seg%d" % i for i in range(k)) + ":x"
        t = time.time(); N.ROOT.sub("<R>/", s); new_s = time.time() - t
        old_s = None
        if k <= 24:
            q = subprocess.run([sys.executable, "-c", "import sys,time; sys.path.insert(0, %r); import normalize as N; s=%r; t=time.time(); "
                                "N.ROOT_RE.sub('<R>/', s); print(time.time()-t)" % (HERE, s)], capture_output=True, text=True, timeout=120)
            old_s = float(q.stdout.strip())
        scale.append({"segments": k, "chars": len(s), "old_s": None if old_s is None else round(old_s, 4), "new_s": round(new_s, 5),
                      "note": "" if old_s is not None else "old not run: ~2x per extra segment, would not finish"})
    res = {"stored_outputs": len(items), "identical": same, "different": len(diff), "old_hung_20s": len(hung),
           "new_max_s": round(worst, 3), "fuzz_identical": fz, "selfcheck_s": round(N.selfcheck(), 3), "scaling": scale,
           "traces_scanned": len(glob.glob(f"{HERE}/traces/*.jsonl")), "measured_at": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime())}
    os.makedirs(f"{HERE}/results", exist_ok=True)
    json.dump(res, open(f"{HERE}/results/normalize-check.json", "w"), indent=1)
    print(json.dumps(res))


if __name__ == "__main__":
    main()
