#!/usr/bin/env python3
"""Turn miner output (~/mut/kept/*.json pulled from the mining sandbox) into workload/mutants/mNNN.
  python3 workload/publish_mutants.py <dir with kept/*.json>
mNNN/delta.json = {path: sha256 of mutated content}, content in workload/blobs/<sha>.
mNNN/meta.json  = file, line, op, description, original/mutated line, failing tests, tests run, timings.
"""
import glob, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1]
offset = int(sys.argv[2]) if len(sys.argv) > 2 else 0   # second miner publishes as m501.. (offset 500)
n = 0
taken = {json.load(open(f))["file"]: os.path.basename(os.path.dirname(f)) for f in glob.glob(f"{HERE}/mutants/m*/meta.json")}
for p in sorted(glob.glob(f"{src}/kept/*.json")):
    k = json.load(open(p))
    mid = "m%03d" % (int(os.path.basename(p).split(".")[0]) + offset)
    if taken.get(k["file"], mid) != mid:
        continue  # one mutant per file across miners
    taken[k["file"]] = mid
    d = f"{HERE}/mutants/{mid}"
    os.makedirs(d, exist_ok=True)
    b = k["content"].encode()
    h = hashlib.sha256(b).hexdigest()
    os.makedirs(f"{HERE}/blobs", exist_ok=True)
    if not os.path.exists(f"{HERE}/blobs/{h}"):
        open(f"{HERE}/blobs/{h}", "wb").write(b)
    json.dump({k["file"]: h}, open(f"{d}/delta.json", "w"), indent=1)
    desc = f"{k['op']} at {k['file']}:{k['line']}: " + (f"{k['orig'].strip()!r} -> {k['new'].strip()!r}" if k["new"] is not None else f"removed {k['orig'].strip()!r}")
    json.dump({"id": mid, "file": k["file"], "line": k["line"], "op": k["op"], "description": desc,
               "package": k["file"].split("/")[1], "orig_line": k["orig"], "new_line": k["new"],
               "failing_tests": k["failing_tests"], "tests_run": k["tests_run"],
               "check": "tsc passes (pnpm test:typecheck exit 0); failing_tests fail when running tests_run (tests chosen by per-test-file coverage of the mutated line)",
               "miner_test_s": k["test_s"], "miner_tsc_s": k["tsc_s"]}, open(f"{d}/meta.json", "w"), indent=1)
    n += 1
print(n, "mutants published")
