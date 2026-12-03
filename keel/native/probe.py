import json, hashlib, sys, time, urllib.request
url = "https://box-node-9971839a09e4361d-7095.on.boat.dev"; tok = open("/home/ubuntu/work/keel/.keel-token").read().strip()
H = {"Authorization": "Bearer " + tok}
def req(m, p, data=None, h=H):
    try: return json.loads(urllib.request.urlopen(urllib.request.Request(url + p, data=data, method=m, headers=h), timeout=120).read())
    except urllib.error.HTTPError as e: return {"http": e.code}
print("no token:", req("GET", "/stats", h={}))
d = json.load(open("/home/ubuntu/work/keel/workload/mutants/m002/delta.json"))
delta = {}
for p, s in d.items():
    data = open("/home/ubuntu/work/keel/workload/blobs/" + s, "rb").read()
    # second probe: break the type of the mutated file's first exported const
    req("PUT", "/blob/" + s, data); delta[p] = s
t = time.time(); r = req("POST", "/run", json.dumps({"tool": "typecheck", "argv": [], "delta": delta, "blob_url": url + "/blob/"}).encode())
print("mutant m002:", r.get("exit"), r.get("how"), r.get("ms"), "client ms", int((time.time() - t) * 1000), repr(r.get("stdout"))[:200], repr(r.get("stderr")))
src = open("/home/ubuntu/work/keel/workload/blobs/" + list(d.values())[0], "rb").read() + b"\nconst keelBad: number = \"x\";\n"
s2 = hashlib.sha256(src).hexdigest(); req("PUT", "/blob/" + s2, src)
t = time.time(); r = req("POST", "/run", json.dumps({"tool": "typecheck", "argv": [], "delta": {list(d)[0]: s2}, "blob_url": url + "/blob/"}).encode())
print("type error:", r.get("exit"), r.get("how"), r.get("ms"), "client ms", int((time.time() - t) * 1000), repr(r.get("stdout"))[:300], repr(r.get("stderr")))
