#!/usr/bin/env python3
"""Do warm's renderer and burst's injector accept merged shard units?   python3 render_check.py files.txt out.json [k=4]
Starts warm/vtworker.mjs UNCHANGED (argv[0] dir must hold a copy as vtworker.mjs), then per test file:
  A = vtworker's own fresh rerun of the file, B = the whole-file unit from "shard.mjs one" injected, C = the K-shard merged unit
  ("shard.mjs run") injected; each rendered by vtworker /run with only=[file]. Compared after removing ANSI and timings."""
import json, os, re, subprocess, sys, time, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = "/home/user/excalidraw"; PORT = 7719
files = [l.strip() for l in open(sys.argv[1]) if l.strip()]; OUT = sys.argv[2]; K = sys.argv[3] if len(sys.argv) > 3 else "4"
T = "/home/user/rwsh/rc"; os.makedirs(T, exist_ok=True)
env = dict(os.environ, REPO=REPO, PORT=str(PORT), VT_WORKERS="4", CI="true")
vt = subprocess.Popen(["node", HERE + "/vtworker.mjs"], env=env, stdout=open(T + "/vt.log", "w"), stderr=subprocess.STDOUT, cwd=REPO)
def call(path, body=None):
    rq = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path), data=json.dumps(body).encode() if body is not None else None, method="POST" if body is not None else "GET", headers={"content-type": "application/json"})
    return json.loads(urllib.request.urlopen(rq, timeout=900).read())
t0 = time.time()
while True:
    try: info = call("/"); break
    except Exception:
        if vt.poll() is not None or time.time() - t0 > 900: print("vtworker did not start", open(T + "/vt.log").read()[-500:]); sys.exit(1)
        time.sleep(2)
ANSI = re.compile(r"\x1b\[[0-9;]*m"); TIME = re.compile(r"\b\d+(\.\d+)?\s?(ms|s)\b")
def norm(s):
    # Vitest's default reporter prints a passing test's own line only when it took longer than slowTestThreshold (300 ms), so
    # those lines come and go with machine load in stock Vitest too: dropped. Failing tests, counts, errors and logs all stay.
    s = ANSI.sub("", s)
    return "\n".join(TIME.sub("T", l) for l in s.split("\n") if not re.match(r"\s*(Start at|Duration)\b", l) and not re.match(r"\s{3,}✓ ", l))
rows = []
cenv = dict(os.environ, CI="true", KEEL_VT_RUNMODE="1", KEEL_VT_CACHE="/home/user/rwsh/o/cache")
for f in files:
    row = {"file": f}
    try:
        a = call("/run", {"delta": {}, "files": [f], "inject": {}, "only": [f]})
        subprocess.run(["node", "--import", HERE + "/../vt/preload.mjs", HERE + "/shard.mjs", "one", "--file", f, "--out", T + "/whole.json"], env=cenv, cwd=REPO, capture_output=True, timeout=600)
        p = subprocess.run(["node", HERE + "/shard.mjs", "run", "--file", f, "--k", K, "--no-verify-stderr", "--out", T + "/merged.json"], env=cenv, cwd=REPO, capture_output=True, text=True, timeout=900)
        w = json.load(open(T + "/whole.json")); m = json.load(open(T + "/merged.json"))
        row["shard"] = m.get("shard")
        b = call("/run", {"delta": {}, "files": [], "inject": {f: {"file": w["file"], "snap": w["snap"], "logs": w["logs"]}}, "only": [f]})
        c = call("/run", {"delta": {}, "files": [], "inject": {f: {"file": m["file"], "snap": m["snap"], "logs": m["logs"]}}, "only": [f]})
        for name, x, y in (("vtworker_rerun_vs_whole_unit", a, b), ("whole_unit_vs_merged_shards", b, c), ("vtworker_rerun_vs_merged_shards", a, c)):
            row[name] = {"exit": x["exit"] == y["exit"], "stdout": norm(x["stdout"]) == norm(y["stdout"]), "stderr": norm(x["stderr"]) == norm(y["stderr"])}
        row["exit"] = a["exit"]; row["stdout_bytes"] = len(a["stdout"]); row["rendered_tail"] = ANSI.sub("", c["stdout"])[-260:]
        if not row["vtworker_rerun_vs_merged_shards"]["stdout"]:
            open(T + "/" + f.replace("/", "_") + ".a", "w").write(norm(a["stdout"])); open(T + "/" + f.replace("/", "_") + ".c", "w").write(norm(c["stdout"]))
    except Exception as e:
        row["error"] = repr(e)[:300]
    rows.append(row); json.dump({"vtworker": info, "k": int(K), "rows": rows}, open(OUT, "w"), indent=1)
vt.terminate()
ok = lambda n: sum(1 for r in rows if n in r and all(r[n].values()))
print(json.dumps({"files": len(rows), "errors": sum(1 for r in rows if "error" in r), "vtworker_rerun_vs_whole_unit": ok("vtworker_rerun_vs_whole_unit"), "whole_unit_vs_merged_shards": ok("whole_unit_vs_merged_shards"), "vtworker_rerun_vs_merged_shards": ok("vtworker_rerun_vs_merged_shards")}))
