#!/usr/bin/env python3
"""local_baseline.py (on the SOURCE sandbox): baseline c = a local memory clone of the same templates through celld /run,
timed end to end at an HTTP client on the sandbox. usage: python3 local_baseline.py [n=20]"""
import json, os, subprocess, sys, time, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); N = int(sys.argv[1]) if len(sys.argv) > 1 else 20
T = open(os.path.expanduser("~/.keel-token")).read().strip()
files = json.loads(subprocess.run(["python3", HERE + "/tsc_req.py"], capture_output=True, text=True).stdout)
def post(body):
    r = urllib.request.Request("http://127.0.0.1:7070/run", data=json.dumps(body).encode(), headers={"Authorization": "Bearer " + T})
    return json.loads(urllib.request.urlopen(r, timeout=600).read())
REQ = {"true": ({"template": "benchp", "cmd": "true"}, N), "node": ({"template": "benchp", "cmd": 'node -e "console.log(6*7)"'}, N),
       "tsc": ({"template": "wtscp", "message": '{"paths":["packages/math/src/point.ts"]}', "files": files, "timeout": 300}, max(3, N // 4))}
out = {}
for k, (body, n) in REQ.items():
    ms = []
    for i in range(n + 1):
        t = time.perf_counter(); r = post(body); e = (time.perf_counter() - t) * 1e3
        if i: ms.append(e)   # first call warms celld's thp copy of the template
    ms.sort(); out[k] = {"n": n, "ms_p50": round(ms[len(ms) // 2], 1), "ms_min": round(ms[0], 1), "ms_max": round(ms[-1], 1), "exit": r["exit"], "out": r["stdout"][:70], "backing": r.get("backing")}
    print(k, out[k], flush=True)
os.makedirs(HERE + "/results", exist_ok=True); json.dump(out, open(HERE + "/results/local-baseline.json", "w"), indent=1)
