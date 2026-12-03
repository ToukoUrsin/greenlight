#!/usr/bin/env python3
"""remote-fork: run a warm Firecracker microVM template that lives on Boat sandbox A on sandbox B without copying its
memory or disk first. Memory = userfaultfd pages on demand from A's page server (mesh serve) + recorded working set
prefetched in one stream; disk = lazy FUSE file; everything fetched lands in a local cache shared by later clones.

On A:  remote_fork.py publish --tpl bench [--tpl wtsc]        link celld templates into ~/keel/mesh/pub, start the page server
On B:  remote_fork.py run --src <A ipv6> --tpl bench --cmd 'node -e "console.log(6*7)"' [--ws NAME] [--record NAME]
           [--window PAGES] [--n N] [--parallel P] [--no-local] [--flush]
       remote_fork.py fill --src <A> --tpl bench [--raw] [--only mem]   fetch all of mem + disk (B no longer needs A; baseline copy)
       remote_fork.py serve --tpl bench                          a filled target becomes a source too (--src A,B on a third machine)
--src takes a comma list: the first source that answers is used, the next one when it dies. --no-zstd: pages uncompressed.
Prints one JSON line per clone and a summary. Job protocol and guest agent are substrate/celld's (imported, not copied).
"""
import argparse, json, os, shutil, signal, socket, struct, subprocess, sys, tempfile, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.environ.get("KEEL_SUBSTRATE", os.path.join(HERE, "..", "substrate")))
import celld
MESH = os.path.join(HERE, "mesh"); FC = os.path.expanduser("~/fc/fc")
ROOT = os.environ.get("MESH_ROOT", os.path.expanduser("~/keel/mesh"))
PUB, CACHE, CLONES = ROOT + "/pub", ROOT + "/cache", ROOT + "/clones"
TOKEN = open(os.path.expanduser("~/.keel-token")).read().strip()
PORT = os.environ.get("MESH_PORT", "7171")
os.environ["MESH_TOKEN"] = TOKEN   # mesh reads it from the environment, so it is not in any command line
now = time.perf_counter

def sh(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k)

def publish(tpls):
    os.makedirs(PUB, exist_ok=True)
    for t in tpls:
        src = os.path.expanduser("~/keel/celld/templates/" + t); d = PUB + "/" + t; os.makedirs(d, exist_ok=True)
        for a, b in (("mem", "mem"), ("vmstate", "vmstate"), ("rootfs.ext4", "disk"), ("meta.json", "meta.json")):
            if os.path.lexists(d + "/" + b): os.unlink(d + "/" + b)
            os.symlink(src + "/" + a, d + "/" + b)
        # serve memory from celld's tmpfs copy of the same snapshot when it exists: tmpfs is never evicted, the file's page cache is
        # (a cold source turned a 0.6 s first contact into 10 s)
        try:
            live = os.path.expanduser("~/keel/celld/hugemem/%s.%d.mem" % (t, int(json.load(open(src + "/meta.json"))["created"] * 1000)))
            if os.path.getsize(live) == os.path.getsize(src + "/mem"): os.unlink(d + "/mem"); os.symlink(live, d + "/mem")
        except (OSError, ValueError, KeyError): pass
    if sh("pgrep", "-f", "mesh serve").returncode != 0:
        subprocess.Popen([MESH, "serve", "--root", PUB, "--port", PORT], stdin=subprocess.DEVNULL,
                         stdout=open(ROOT + "/serve.log", "ab"), stderr=subprocess.STDOUT, start_new_session=True)
    print(json.dumps({"published": tpls, "root": PUB, "port": int(PORT)}))

def serve_cache(tpls):
    """a target that holds a complete copy (fill) serves it like the origin does: second source"""
    os.makedirs(PUB, exist_ok=True)
    for t in tpls:
        c = CACHE + "/" + t; d = PUB + "/" + t; os.makedirs(d, exist_ok=True)
        if not os.path.exists(c + "/mem.complete"): raise SystemExit("serve: %s is not filled here (remote_fork.py fill)" % t)
        links = [("mem.cache", "mem"), ("vmstate", "vmstate")] + ([("disk.cache", "disk")] if os.path.exists(c + "/disk.complete") else [])
        for a, b in links + [(f, f) for f in os.listdir(c) if f.startswith("ws.")]:
            if os.path.lexists(d + "/" + b): os.unlink(d + "/" + b)
            os.symlink(c + "/" + a, d + "/" + b)
    sh("sudo", "ufw", "allow", PORT + "/tcp"); sh("sudo", "modprobe", "tcp_bbr"); sh("sudo", "sysctl", "-qw", "net.ipv4.tcp_allowed_congestion_control=reno cubic bbr")
    if sh("pgrep", "-f", "mesh serve --root " + PUB + " --port " + PORT).returncode != 0:
        subprocess.Popen([MESH, "serve", "--root", PUB, "--port", PORT], stdin=subprocess.DEVNULL,
                         stdout=open(ROOT + "/serve.log", "ab"), stderr=subprocess.STDOUT, start_new_session=True)
    print(json.dumps({"serving": tpls, "root": PUB, "port": int(PORT), "disk": [os.path.exists(CACHE + "/" + t + "/disk.complete") for t in tpls]}))

def get(src, obj, out):
    r = sh(MESH, "get", "--host", src, "--port", PORT, "--object", obj, "--out", out)
    if r.returncode: raise SystemExit("mesh get %s failed: %s" % (obj, r.stderr.strip()))

def disk_stats(cdir):
    try: return struct.unpack("<5Q", open(cdir + "/disk.stats", "rb").read(40))
    except OSError: return (0,) * 5

def ensure_template(src, tpl):
    """vmstate (26 KB) + a mounted lazy disk; returns (cache dir, disk path, setup ms, what was done)"""
    cdir = CACHE + "/" + tpl; os.makedirs(cdir, exist_ok=True); os.makedirs(CLONES, exist_ok=True); t0 = now(); did = []
    if not os.path.exists(cdir + "/vmstate"): get(src, tpl + "/vmstate", cdir + "/vmstate"); did.append("vmstate")
    if os.path.exists(cdir + "/disk.complete"): return cdir, cdir + "/disk.cache", (now() - t0) * 1e3, did + ["disk=local"]
    mnt = cdir + "/mnt"; os.makedirs(mnt, exist_ok=True)
    if not os.path.exists(mnt + "/rootfs.ext4"):
        subprocess.Popen([MESH, "disk", "--mount", mnt, "--host", src, "--port", PORT, "--object", tpl + "/disk", "--cache", cdir],
                         stdin=subprocess.DEVNULL, stdout=open(cdir + "/disk.log", "ab"), stderr=subprocess.STDOUT, start_new_session=True)
        end = now() + 10
        while not os.path.exists(mnt + "/rootfs.ext4"):
            if now() > end: raise SystemExit("lazy disk mount failed: " + open(cdir + "/disk.log").read()[-500:])
            time.sleep(0.001)
        did.append("disk-mount")
    return cdir, mnt + "/rootfs.ext4", (now() - t0) * 1e3, did

class Clone:
    def __init__(self): self.dir = tempfile.mkdtemp(prefix="c", dir=CLONES); self.proc = None; self.h = None
    def log(self):
        try: return open(self.dir + "/fc.log", errors="replace").read()[-1500:]
        except OSError: return ""
    def connect(self, timeout=10): return celld.Cell.connect(self, max(timeout, 120))   # a first contact may wait for pages
    def destroy(self):
        for p in (self.proc, self.h):
            if p and p.poll() is None: p.kill()
        shutil.rmtree(self.dir, ignore_errors=True)

def fork_once(a, cdir, disk, req, tag=""):
    c = Clone(); t0 = now(); tm = {}; st = {}
    try:
        os.symlink(disk, c.dir + "/rootfs.ext4")
        local = (not a.no_local) and os.path.exists(cdir + "/mem.complete")
        if not local:
            cmd = [MESH, "uffd", "--sock", c.dir + "/uffd.sock", "--host", a.src, "--port", PORT, "--object", a.tpl + "/mem",
                   "--cache", cdir, "--stats", c.dir + "/stats.json", "--window", str(a.window), "--seg", str(a.seg), "--wait-ms", str(a.wait_ms), "--hedge-ms", str(a.hedge_ms), "--streams", str(a.streams)]
            if a.ws and os.path.exists(cdir + "/ws." + a.ws): cmd += ["--ws", cdir + "/ws." + a.ws]
            if a.record: cmd += ["--record", c.dir + "/rec"]
            c.h = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=open(c.dir + "/uffd.log", "wb"), stderr=subprocess.STDOUT)
        c.proc = subprocess.Popen([FC, "--api-sock", "api.sock", "--level", "Error"], cwd=c.dir, stdin=subprocess.DEVNULL, stdout=open(c.dir + "/fc.log", "wb"), stderr=subprocess.STDOUT)
        end = now() + 10
        while not (os.path.exists(c.dir + "/api.sock") and (local or os.path.exists(c.dir + "/uffd.sock"))):
            if now() > end or (c.h and c.h.poll() is not None): raise RuntimeError("spawn failed: " + c.log() + open(c.dir + "/uffd.log").read()[-300:])
            time.sleep(0.0003)
        tm["spawn_ms"] = (now() - t0) * 1e3; t1 = now()
        be = {"backend_type": "File", "backend_path": cdir + "/mem.cache"} if local else {"backend_type": "Uffd", "backend_path": "uffd.sock"}
        celld.fc_api(c.dir + "/api.sock", "PUT", "/snapshot/load", {"snapshot_path": cdir + "/vmstate", "mem_backend": be, "resume_vm": True})
        tm["load_ms"] = (now() - t1) * 1e3
        res = {}
        def job():
            try: res.update(celld.run_job(c, req))
            except Exception as e: res.update(exit=255, stderr="remote-fork: %s" % e, stdout="")
        th = threading.Thread(target=job, daemon=True); th.start()
        while th.is_alive():   # the page server can die under us: the handler then exits 3 and the clone cannot finish
            th.join(0.005)
            if c.h and c.h.poll() is not None and c.h.returncode != 0 and th.is_alive():
                res.update(exit=255, stdout="", stderr="remote-fork: page source lost"); break
        tm["total_ms"] = (now() - t0) * 1e3; tm["connect_ms"] = res.get("_connect_ms"); tm["job_ms"] = res.get("_job_ms")
        if c.proc.poll() is None: c.proc.kill()
        if c.h:
            if c.h.poll() is None: c.h.send_signal(signal.SIGTERM)
            try: c.h.wait(2)
            except subprocess.TimeoutExpired: c.h.kill()
            try: st = json.load(open(c.dir + "/stats.json"))
            except (OSError, ValueError): st = {}
            if a.record and os.path.exists(c.dir + "/rec"): shutil.copy(c.dir + "/rec", cdir + "/ws." + a.record); st["recorded_pages"] = os.path.getsize(c.dir + "/rec") // 8
        out = {"tag": tag, "mode": "local-file" if local else "uffd", "exit": res.get("exit"), "stdout": (res.get("stdout") or "")[:300], "stderr": (res.get("stderr") or "")[:300]}
        out.update({k: round(v, 2) for k, v in tm.items() if v is not None}); out["uffd"] = st
        return out
    finally: c.destroy()

def main():
    p = argparse.ArgumentParser(); p.add_argument("action", choices=["publish", "run", "fill", "flush", "serve"])
    p.add_argument("--src", default="::1"); p.add_argument("--tpl", action="append"); p.add_argument("--cmd"); p.add_argument("--message"); p.add_argument("--files")
    p.add_argument("--ws"); p.add_argument("--record"); p.add_argument("--window", type=int, default=16); p.add_argument("--n", type=int, default=1)
    p.add_argument("--parallel", type=int, default=1); p.add_argument("--no-local", action="store_true"); p.add_argument("--flush", action="store_true")
    p.add_argument("--seg", type=int, default=1024); p.add_argument("--wait-ms", type=int, default=100)
    p.add_argument("--raw", action="store_true"); p.add_argument("--only"); p.add_argument("--no-zstd", action="store_true"); p.add_argument("--hedge-ms", type=int, default=40); p.add_argument("--no-disk-ws", action="store_true"); p.add_argument("--streams", type=int, default=8); p.add_argument("--timeout", type=float, default=60); p.add_argument("--quiet", action="store_true")
    a = p.parse_args(); tpls = a.tpl or ["bench"]
    if a.no_zstd: os.environ["MESH_Z"] = "0"
    if a.action == "publish": return publish(tpls)
    if a.action == "serve": return serve_cache(tpls)
    a.tpl = tpls[0]; cdir = CACHE + "/" + a.tpl
    if a.flush or a.action == "flush":   # forget everything fetched so far: the next run is a first contact
        sh("fusermount3", "-u", cdir + "/mnt"); sh("pkill", "-f", "mesh disk --mount " + cdir + "/mnt"); time.sleep(0.05)
        shutil.rmtree(cdir, ignore_errors=True); os.makedirs(cdir)
        if a.action == "flush": return
    if a.action == "fill":
        os.makedirs(cdir, exist_ok=True)
        for o in ([a.only] if a.only else ["mem", "disk"]):
            r = sh(MESH, "fetch", "--host", a.src, "--port", PORT, "--object", a.tpl + "/" + o, "--cache", cdir, *(["--raw"] if a.raw else []))
            print(r.stdout.strip() or r.stderr.strip())
        return
    t0 = now()
    if a.ws and not os.path.exists(cdir + "/ws." + a.ws):
        os.makedirs(cdir, exist_ok=True)
        try: get(a.src, "%s/ws.%s" % (a.tpl, a.ws), cdir + "/ws." + a.ws)
        except SystemExit: print(json.dumps({"warning": "no working set %s published for %s" % (a.ws, a.tpl)}), file=sys.stderr)
    dpf = None; dws = cdir + "/ws.%s.disk" % a.ws
    if a.ws and not a.no_disk_ws and not os.path.exists(cdir + "/disk.complete") and not os.path.exists(dws + ".started"):
        # disk working set: the blocks this request type reads from the guest image, fetched in one stream while the VM starts
        try:
            if not os.path.exists(dws): get(a.src, "%s/ws.%s.disk" % (a.tpl, a.ws), dws)
            open(dws + ".started", "w").close()
            dpf = subprocess.Popen([MESH, "prefetch", "--host", a.src, "--port", PORT, "--object", a.tpl + "/disk", "--cache", cdir, "--list", dws],
                                   stdin=subprocess.DEVNULL, stdout=open(dws + ".out", "wb"), stderr=subprocess.STDOUT)
        except SystemExit: pass
    cdir, disk, setup_ms, did = ensure_template(a.src, a.tpl)
    setup_ms = (now() - t0) * 1e3
    req = {"timeout": a.timeout}
    if a.cmd is not None: req["cmd"] = a.cmd
    if a.message is not None: req["message"] = a.message
    if a.files: req["files"] = json.load(open(a.files))
    outs = []; lock = threading.Lock(); idx = [0]
    def worker():
        while True:
            with lock:
                if idx[0] >= a.n: return
                k = idx[0]; idx[0] += 1
            d0 = disk_stats(cdir)
            try: o = fork_once(a, cdir, disk, req, tag=str(k))
            except Exception as e: o = {"tag": str(k), "exit": 255, "error": str(e)[:600], "uffd": {}, "total_ms": 0}
            d1 = disk_stats(cdir)
            o["disk"] = {"remote_fetches": d1[2] - d0[2], "rx_bytes": d1[3] - d0[3]}
            if k == 0:
                o["setup_ms"] = round(setup_ms, 2); o["setup"] = did; o["first_result_ms"] = round(setup_ms + o.get("total_ms", 0), 2)
                if dpf:
                    try: dpf.wait(20); o["disk_prefetch"] = json.loads(open(dws + ".out").read().splitlines()[-1])
                    except Exception as e: o["disk_prefetch"] = {"error": str(e)[:100]}
            with lock: outs.append(o)
            if not a.quiet: print(json.dumps(o), flush=True)
    tw = now(); ths = [threading.Thread(target=worker) for _ in range(a.parallel)]
    [t.start() for t in ths]; [t.join() for t in ths]; wall = (now() - tw) * 1e3
    if a.record:   # the disk working set of this request type = every page of the image the cache holds now (run after --flush)
        try:
            m = open(cdir + "/disk.map", "rb").read()
            with open(cdir + "/ws.%s.disk" % a.record, "wb") as f: f.write(b"".join(struct.pack("<Q", i * 4096) for i, b in enumerate(m) if b))
        except OSError: pass
    tot = sorted(o.get("total_ms", 0) for o in outs); ok = sum(1 for o in outs if o["exit"] is not None and o["exit"] != 255)
    if not tot: tot = [0]
    print(json.dumps({"summary": True, "tpl": a.tpl, "n": a.n, "parallel": a.parallel, "ok": ok, "wall_ms": round(wall, 1), "setup_ms": round(setup_ms, 1),
                      "total_ms_p50": tot[len(tot) // 2], "total_ms_max": tot[-1], "total_ms_min": tot[0],
                      "clones_per_s": round(ok / (wall / 1e3), 1) if wall else 0,
                      "rx_bytes": sum(o["uffd"].get("rx_bytes_fault", 0) + o["uffd"].get("rx_bytes_prefetch", 0) for o in outs) + sum(o["disk"]["rx_bytes"] + (o.get("disk_prefetch") or {}).get("rx_bytes", 0) for o in outs)}))

if __name__ == "__main__": main()
