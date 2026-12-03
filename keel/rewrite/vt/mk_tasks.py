#!/usr/bin/env python3
"""Build the oracle task list: python3 mk_tasks.py <keel-dir> <files.txt from base_run.sh> > tasks.json
Base tasks: one per test file on the unmodified commit. Mutant tasks: every workload mutant with the test files its
meta.json says it affects (tests_run)."""
import glob, json, os, sys
keel, files = sys.argv[1], [l.strip() for l in open(sys.argv[2]) if l.strip()]
tasks = [{"id": "base:" + f, "files": {}, "tests": [f]} for f in files]
for m in sorted(glob.glob(keel + "/workload/mutants/m*/meta.json")):
    d = os.path.dirname(m); meta = json.load(open(m)); delta = json.load(open(d + "/delta.json"))
    fs = {p: (open(keel + "/workload/blobs/" + s, encoding="utf8").read() if s else None) for p, s in delta.items()}
    tasks.append({"id": meta["id"], "files": fs, "tests": meta.get("tests_run", []), "failing": meta.get("failing_tests", [])})
json.dump(tasks, sys.stdout)
