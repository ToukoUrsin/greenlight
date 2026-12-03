#!/usr/bin/env python3
"""Compare two Vitest JSON reports of the same suite test by test:  python3 cmp_full.py <stock.json> <other.json> [max=40]
Prints totals and every test whose verdict differs (used for full-suite keel-vitest runs and for the --no-isolate experiment)."""
import json, os, sys
def load(p):
    r = json.load(open(p)); v = {}; files = {}
    for f in r.get("testResults", []):
        name = f["name"].split("/excalidraw/", 1)[-1]
        files[name] = f.get("status")
        for a in f.get("assertionResults", []): v[name + " > " + a["fullName"]] = a["status"]
    return r, v, files
(ra, a, fa), (rb, b, fb) = load(sys.argv[1]), load(sys.argv[2]); mx = int(sys.argv[3]) if len(sys.argv) > 3 else 40
diff = sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))
out = {"a": {k: ra.get(k) for k in ("numTotalTests", "numPassedTests", "numFailedTests", "numPendingTests", "numTotalTestSuites", "success")},
       "b": {k: rb.get(k) for k in ("numTotalTests", "numPassedTests", "numFailedTests", "numPendingTests", "numTotalTestSuites", "success")},
       "tests_compared": len(set(a) | set(b)), "verdict_differs": len(diff),
       "files_with_a_difference": sorted({k.split(" > ")[0] for k in diff}),
       "file_status_differs": sorted(k for k in set(fa) | set(fb) if fa.get(k) != fb.get(k)),
       "differences": [{"test": k, "a": a.get(k), "b": b.get(k)} for k in diff[:mx]]}
print(json.dumps(out, indent=1))
