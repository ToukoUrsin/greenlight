#!/usr/bin/env python3
"""native/trace_cases.py <workload_dir> <outdir>: one oracle case per distinct workspace state at which a recorded agent ran
the typecheck (tsc / pnpm test:typecheck in the shell line). State = mutant delta + every write so far in the session."""
import json, os, re, shutil, sys, hashlib
wl, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
TC = re.compile(r"(pnpm (run )?test:typecheck|\btsc\b)")
seen = set(); n = 0; calls = 0; missing = 0
for t in sorted(os.listdir(os.path.join(wl, "traces"))):
    if not t.endswith(".jsonl"): continue
    state = {}
    for l in open(os.path.join(wl, "traces", t)):
        e = json.loads(l)
        if e["kind"] == "meta" and e.get("mutant"):
            dp = os.path.join(wl, "mutants", e["mutant"], "delta.json")
            if os.path.exists(dp): state.update(json.load(open(dp)))
        elif e["kind"] == "write": state[e["path"]] = e.get("sha")
        elif e["kind"] == "delete": state[e["path"]] = None
        elif e["kind"] == "exec" and e.get("tool") == "typecheck" and TC.search(e["cmd"]):
            calls += 1
            key = hashlib.sha256(json.dumps(sorted(state.items())).encode()).hexdigest()
            if key in seen: continue
            if any(s and not os.path.exists(os.path.join(wl, "blobs", s)) for s in state.values()): missing += 1; continue
            seen.add(key)
            cid = "t%03d-%s" % (n, t[:-6]); n += 1; d = os.path.join(out, cid); os.makedirs(d, exist_ok=True)
            files = {}
            for i, (p, s) in enumerate(sorted(state.items())):
                if s is None: files[p] = None
                else: shutil.copy(os.path.join(wl, "blobs", s), os.path.join(d, "f%d" % i)); files[p] = "f%d" % i
            json.dump({"id": cid, "class": "agent-trace", "file": None, "files": files, "cmd": e["cmd"][:200], "trace_exit": e.get("exit")}, open(os.path.join(d, "meta.json"), "w"))
print(json.dumps({"typecheck_calls": calls, "distinct_states": n, "skipped_missing_blob": missing}))
