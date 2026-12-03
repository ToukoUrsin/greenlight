#!/usr/bin/env python3
"""fan-out probe: run ON a fork of the celld sandbox. Starts celld from the forked disk and restores clones from the
template that was snapshotted on the parent (possibly another host / CPU). Prints one JSON line."""
import http.client, json, os, subprocess, sys, time
T0 = time.perf_counter()
here = os.path.dirname(os.path.abspath(__file__)); tpl = sys.argv[1] if len(sys.argv) > 1 else "bench"
TOKEN = open(os.path.expanduser("~/.keel-token")).read().strip()
def cpu(key): return [l.split(":", 1)[1].strip() for l in open("/proc/cpuinfo") if l.startswith(key)][0]
out = {"template": tpl, "cpu": cpu("model name"), "cpu_family": cpu("cpu family"), "cpu_model": cpu("model\t"), "cpu_stepping": cpu("stepping"),
       "cpu_microcode": cpu("microcode"), "cpu_flags_n": len(cpu("flags").split()), "hostname": os.uname().nodename}
r = subprocess.run(["bash", here + "/run-celld.sh"], capture_output=True, text=True); out["celld_start_ms"] = round((time.perf_counter() - T0) * 1e3)
if r.returncode: out["error"] = r.stdout + r.stderr; print(json.dumps(out)); sys.exit(1)
def call(path, body):
    c = http.client.HTTPConnection("127.0.0.1", int(os.environ.get("CELLD_PORT", "7070")), timeout=300)
    c.request("POST", path, json.dumps(body), {"Authorization": "Bearer " + TOKEN}); return json.loads(c.getresponse().read())
try:   # did the fork change the pinned image's mtime? (it broke the first stale check, see celld.load)
    m = json.load(open(os.path.expanduser("~/keel/celld/templates/%s/meta.json" % tpl))); st = os.stat(m["image"])
    out["image_stat_on_fork"] = [st.st_size, st.st_mtime_ns]; out["image_id_in_template"] = m.get("image_id"); out["image_fp_in_template"] = bool(m.get("image_fp"))
except Exception as e: out["image_stat_error"] = str(e)
cmd = "node -e 'console.log(6*7)'"; lat = []
for i in range(12):
    t = time.perf_counter(); r = call("/run", {"template": tpl, "cmd": cmd, "pool": False}); w = (time.perf_counter() - t) * 1e3
    if r.get("error") or r.get("exit") != 0 or r.get("stdout") != "42\n":
        out["error"] = json.dumps(r)[:1500]; break
    lat.append(round(w, 1))
    if i == 0: out["first_call_ms"] = round(w, 1); out["first_call_timings"] = r["timings"]; out["pages_touched"] = r["pages_touched"]
out["call_ms"] = lat
if len(lat) > 2: out["later_p50_ms"] = sorted(lat[1:])[len(lat[1:]) // 2]
out["restored_ok"] = "error" not in out
out["since_probe_start_ms"] = round((time.perf_counter() - T0) * 1e3)
print(json.dumps(out))
