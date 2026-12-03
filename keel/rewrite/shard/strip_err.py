#!/usr/bin/env python3
"""python3 strip_err.py results.jsonl: drop rows with an error so oracle.py reruns them (it resumes by (task, file))."""
import json, sys
rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]; keep = [r for r in rows if not r.get("error")]
open(sys.argv[1], "w").write("".join(json.dumps(r) + "\n" for r in keep)); print("dropped", len(rows) - len(keep))
