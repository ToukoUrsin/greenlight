"""fleet.py [KEEL_URL]: prints keel's real fleet as <type>:<count> (e.g. large:20) for the cost model.
Counts the keelds in the front's /stats 'machines', looks each IPv6 up in 'boat list' for its type. Falls back to large:<count>."""
import collections, json, os, subprocess, sys, urllib.request
K = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
url = sys.argv[1] if len(sys.argv) > 1 else open(os.path.join(K, "memo", "url")).read().strip()
tok = open(os.path.join(K, ".keel-token")).read().strip()
st = json.load(urllib.request.urlopen(urllib.request.Request(url + "/stats", headers={"Authorization": "Bearer " + tok}), timeout=30))
ips = [m.split("//")[1].rsplit(":", 1)[0].strip("[]") for m in (st.get("machines") or {})]
if not ips:
    print("large:1"); sys.exit()
types = {}
try:
    lj = json.loads(subprocess.run(["/home/ubuntu/.ascii/bin/boat", "--no-update", "list", "--json"], cwd="/tmp", capture_output=True, text=True, timeout=60).stdout)
    types = {s.get("ip"): s.get("type") for s in lj.get("sandboxes", [])}
except Exception:
    pass
c = collections.Counter(types.get(ip) or "large" for ip in ips)
print(",".join("%s:%d" % kv for kv in c.items()))
