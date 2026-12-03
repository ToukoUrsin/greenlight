#!/usr/bin/env python3
"""Convert workload/mutants/<id>/delta.json (+ workload/blobs) into oracle mutant files.
Usage: python3 import_workload_mutants.py <keel-root> <out-dir>"""
import json, os, sys
root, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
n = 0
for mid in sorted(os.listdir(os.path.join(root, "workload/mutants"))):
    dp = os.path.join(root, "workload/mutants", mid, "delta.json")
    if not os.path.exists(dp): continue
    files = {}
    try:
        for path, sha in json.load(open(dp)).items():
            files[path] = None if sha is None else open(os.path.join(root, "workload/blobs", sha), encoding="utf8").read()
    except Exception as ex:
        print("skip", mid, ex); continue
    json.dump({"id": "w-" + mid, "kind": "workload", "files": files}, open(os.path.join(out, "w-" + mid + ".json"), "w")); n += 1
print("converted", n, "workload mutants")
