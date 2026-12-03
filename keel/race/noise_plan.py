"""noise_plan.py <run> [batch]: traces whose keel-vs-baseline difference in <run> was a TEST VERDICT or unexplained,
grouped longest first into batches; prints one line per batch: <max-calls> <trace files comma list>."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import report
d, bs = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 10
blobs = [os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "workload", "blobs")]
B = {(c["session"], c["idx"]): c for c in map(json.loads, open(d + "/calls-baseline.jsonl")) if c.get("kind") == "call" and not c.get("error")}
mx, trace = {}, {}
for c in map(json.loads, open(d + "/calls-keel.jsonl")):
    if c.get("kind") != "call" or c.get("error"):
        continue
    b = B.get((c["session"], c["idx"]))
    if not b or b["out_sha"] == c["out_sha"]:
        continue
    cl, _ = report.classify(d, b, c, blobs)
    if cl.startswith("TEST") or cl.startswith("unex"):
        mx[c["trace"]] = max(mx.get(c["trace"], 0), c["idx"])
order = sorted(mx, key=lambda t: -mx[t])
for i in range(0, len(order), bs):
    grp = order[i:i + bs]
    print(max(mx[t] for t in grp) + 1, ",".join(grp))
