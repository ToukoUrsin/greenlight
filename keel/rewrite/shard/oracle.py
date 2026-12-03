#!/usr/bin/env python3
"""Shard oracle dispatcher (on a keel-base sandbox): every (task, test file) runs "shard.mjs oracle" = whole file vs K shards merged,
in its own mount namespace (overlay over the base checkout holding the task's delta).
  python3 oracle.py tasks.json outdir [jobs=5] [ks=2,4] [part=0/1] [only=base|mutants|all]
tasks.json = rewrite/vt/mk_tasks.py output (161 base files + workload mutants x the test files they affect)."""
import concurrent.futures as cf, json, os, subprocess, sys, time
BASE = "/home/user/excalidraw"; HERE = os.path.dirname(os.path.abspath(__file__))
tasks = json.load(open(sys.argv[1])); OUT = sys.argv[2]; JOBS = int(sys.argv[3]) if len(sys.argv) > 3 else 5
KS = sys.argv[4] if len(sys.argv) > 4 else "2,4"; PART = sys.argv[5] if len(sys.argv) > 5 else "0/1"; ONLY = sys.argv[6] if len(sys.argv) > 6 else "all"
PATHV = subprocess.check_output(["bash", "-lc", "echo $PATH"], text=True).strip(); USER = subprocess.check_output(["id", "-un"], text=True).strip()
ASSIGN = os.environ.get("KEEL_ORACLE_ASSIGN", "")   # "rr": every K uses round-robin (results go to rr-results.*.jsonl)
os.makedirs(OUT + "/run", exist_ok=True); os.makedirs(OUT + "/cache", exist_ok=True)
NS = r'''set -e
mount -t overlay overlay -o lowerdir=$BASE,upperdir=$T/u,workdir=$T/w $BASE
while read -r f; do [ -n "$f" ] && rm -f "$BASE/$f"; done < $T/deleted
cd $BASE
set +e
sudo -u $U -H env -i HOME=/home/$U PATH="$P" CI=true KEEL_VT_CACHE=$CACHE KEEL_ORACLE_ASSIGN=$ASSIGN timeout 900 node $HERE/shard.mjs oracle --file "$F" --ks $KS --out $T/rec.json > $T/log 2>&1
exit 0
'''
def job(n, tid, files, test):
    T = "%s/run/%05d" % (OUT, n)
    subprocess.run(["sudo", "rm", "-rf", T]); os.makedirs(T + "/u"); os.makedirs(T + "/w")
    dels = []
    for rel, content in files.items():
        if content is None: dels.append(rel); continue
        os.makedirs(os.path.dirname(T + "/u/" + rel), exist_ok=True); open(T + "/u/" + rel, "w", encoding="utf8").write(content)
    open(T + "/deleted", "w").write("\n".join(dels) + "\n")
    env = dict(os.environ, BASE=BASE, T=T, U=USER, P=PATHV, HERE=HERE, F=test, KS=KS, CACHE=OUT + "/cache", ASSIGN=ASSIGN)
    t0 = time.time()
    p = subprocess.run(["sudo", "-E", "unshare", "-m", "--propagation", "private", "bash", "-c", NS], env=env, capture_output=True, text=True)
    try: rec = json.load(open(T + "/rec.json"))
    except Exception as e: rec = {"file": test, "error": "no record: " + (p.stderr[-200:] or open(T + "/log").read()[-300:] if os.path.exists(T + "/log") else repr(e))}
    rec["task"] = tid; rec["job_s"] = round(time.time() - t0, 1)
    subprocess.run(["sudo", "rm", "-rf", T])
    return rec
if __name__ == "__main__":
    pi, pn = map(int, PART.split("/"))
    jobs = []
    for t in tasks:
        isbase = t["id"].startswith("base:")
        if ONLY == "base" and not isbase or ONLY == "mutants" and isbase: continue
        for test in t["tests"]: jobs.append((t["id"], t["files"], test))
    if os.environ.get("KEEL_ORACLE_PAIRS"):   # only these [task, file] pairs (second pass)
        want = set(map(tuple, json.load(open(os.environ["KEEL_ORACLE_PAIRS"])))); jobs = [j for j in jobs if (j[0], j[2]) in want]
    jobs = [j for n, j in enumerate(jobs) if n % pn == pi]
    resf = "%s/%sresults.%d-%d.%s.jsonl" % (OUT, "rr-" if ASSIGN == "rr" else "", pi, pn, ONLY); done = set()
    if os.path.exists(resf):
        for l in open(resf):
            r = json.loads(l); done.add((r["task"], r["file"]))
    jobs = [j for j in jobs if (j[0], j[2]) not in done]
    with cf.ThreadPoolExecutor(JOBS) as ex, open(resf, "a") as f:
        for fu in cf.as_completed([ex.submit(job, n, *j) for n, j in enumerate(jobs)]):
            try: r = fu.result()
            except Exception as e: r = {"task": "?", "file": "?", "error": repr(e)[:300]}
            f.write(json.dumps(r) + "\n"); f.flush()
    print("done", len(jobs))
