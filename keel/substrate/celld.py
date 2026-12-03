#!/usr/bin/env python3
"""celld: turn one warm Firecracker microVM into a per-call service by memory-cloning it.

HTTP JSON API (header "Authorization: Bearer <token>"):
  POST /template {"name","image"?, "mem_mib"?:512, "vcpus"?:1, "init"?: "<warm cmd>", "ready_marker"?: "KEEL_READY",
                  "ready_cmd"?: "<cmd that exits 0 when warm>", "ready_timeout"?:300, "settle_ms"?:200}
                 or {"name","from":"<template>", "cmd"|"message", "files"?} = clone a template, run a job, snapshot the result
  POST /run      {"template","cmd"|"message","files"?:{path: "text" | {"b64":..,"mode"?:420} | null(delete)},
                  "delta"?:{path: sha256|null}, "blob_url"?:"http://keeld/blob/"  (README workspace delta; blobs fetched + cached here),
                  "cwd"?, "env"?:{}, "outputs"?:[paths], "timeout"?:60 (s), "pool"?:true}
                 -> {"exit","stdout","stderr","timed_out","outputs":{path:{"b64"}|null},
                     "timings":{"restore_ms","connect_ms","job_ms","account_ms","total_ms","source":"cold|proc|pool"},
                     "pages_dirtied","pages_touched","guest":{...}}
  POST /pool     {"template","size":N,"prefault"?:true|"cmd"|{job}}  keep N restored-and-paused clones ready;  {"procs":N} bare FC processes
  POST /backing  {"template","backing":"4k"|"thp"|"hugetlb"}  how clones map the template memory (also "backing" in /template and /run):
                 4k = page cache; thp = tmpfs with 2 MiB pages (default: fewer read faults, same RAM);
                 hugetlb = hugetlbfs: reads share 2 MiB pages, a write copies 2 MiB -> 3-6x faster calls, 5-40x more RAM per clone
  GET  /templates, GET /stats, GET /health (no auth)
"""
import base64, collections, http.server, json, os, shutil, socket, struct, subprocess, sys, threading, time

ROOT = os.environ.get("CELLD_ROOT", os.path.expanduser("~/keel/celld"))
FC = os.environ.get("CELLD_FC", os.path.expanduser("~/fc/fc"))
KERNEL = os.environ.get("CELLD_KERNEL", os.path.expanduser("~/fc/vmlinux"))
IMAGE = os.environ.get("CELLD_IMAGE", os.path.expanduser("~/fc/keel-guest.ext4"))
PORT = int(os.environ.get("CELLD_PORT", "7070"))
BIND = os.environ.get("CELLD_BIND", "::")
MAX_LIVE = int(os.environ.get("CELLD_MAX_LIVE", "16384"))
VSOCK_PORT = 5000
TPL_DIR, CLONE_DIR, HUGE_DIR = ROOT + "/templates", ROOT + "/clones", ROOT + "/hugemem"
# "no5lvl nopcid": found by mesh (status/mesh.md): a template whose guest booted on EPYC fam 26 model 2 (la57, pcid) does not
# restore on model 68 ("Failed to set KVM vcpu sregs: Invalid argument") unless the guest never turned 5-level paging / PCID on.
BOOT_ARGS = os.environ.get("CELLD_BOOT_ARGS", "console=ttyS0 reboot=k panic=1 pci=off quiet random.trust_cpu=on no5lvl nopcid init=/keel/init")
HUGE = os.environ.get("CELLD_HUGE", "1") != "0"   # serve template memory from a tmpfs with huge=always (2 MiB page-cache pages)
HTLB_DIR = os.environ.get("CELLD_HTLB_DIR", "/mnt/keel-htlb")      # backing "hugetlb": template memory on hugetlbfs
HTLB_EXTRA = int(os.environ.get("CELLD_HTLB_EXTRA", "3072"))       # 2 MiB pages to reserve for the clones' private copies
HTLB_MIN_FREE = int(os.environ.get("CELLD_HTLB_MIN_FREE", "384"))  # below this many free 2 MiB pages a clone uses thp backing instead

def _token():
    t = os.environ.get("CELLD_TOKEN")
    if t: return t.strip()
    for p in (os.environ.get("CELLD_TOKEN_FILE", ""), os.path.expanduser("~/.keel-token"), ROOT + "/.keel-token"):
        if p and os.path.exists(p): return open(p).read().strip()
    sys.exit("celld: no bearer token (CELLD_TOKEN or ~/.keel-token)")
TOKEN = None
now = time.perf_counter

class FcError(Exception): pass

def fc_api(sock, method, path, body=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else b""
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); s.settimeout(timeout)
    try:
        end = now() + 5
        while True:
            try: s.connect(sock); break
            except (ConnectionRefusedError, FileNotFoundError):  # socket file is bound a moment before it listens
                if now() > end: raise
                time.sleep(0.0003)
        s.sendall(("%s %s HTTP/1.1\r\nHost: localhost\r\nAccept: application/json\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % (method, path, len(data))).encode() + data)
        buf = b""
        while b"\r\n\r\n" not in buf:
            c = s.recv(65536)
            if not c: break
            buf += c
        head, _, rest = buf.partition(b"\r\n\r\n")
        status = int(head.split(b" ", 2)[1]) if head else 0
        clen = 0
        for line in head.split(b"\r\n")[1:]:
            k, _, v = line.partition(b":")
            if k.strip().lower() == b"content-length": clen = int(v)
        while len(rest) < clen:
            c = s.recv(65536)
            if not c: break
            rest += c
        if status >= 300 or status == 0: raise FcError("%s %s -> %s %s" % (method, path, status, rest.decode(errors="replace")))
        return rest
    finally:
        s.close()

_seq = [0]; _seq_lock = threading.Lock()
live = set(); live_lock = threading.Lock()
stats = collections.Counter()

class Cell:
    """One Firecracker process in its own working directory (relative drive and vsock paths resolve there)."""
    def __init__(self):
        with _seq_lock: _seq[0] += 1; n = _seq[0]
        self.dir = "%s/c%06d" % (CLONE_DIR, n); os.mkdir(self.dir)
        self.api = self.dir + "/api.sock"; self.tpl = None; self.t_spawn = now()
        self.proc = subprocess.Popen([FC, "--api-sock", "api.sock", "--level", "Error"], cwd=self.dir, stdin=subprocess.DEVNULL,
                                     stdout=open(self.dir + "/fc.log", "wb"), stderr=subprocess.STDOUT, close_fds=False)
        with live_lock: live.add(self)
    def wait_api(self, timeout=10):
        end = now() + timeout
        while not os.path.exists(self.api):
            if self.proc.poll() is not None: raise FcError("firecracker exited: " + self.log())
            if now() > end: raise FcError("firecracker api socket timeout")
            time.sleep(0.0003)
    def load(self, tpl, resume=True, huge=True, backing=None):
        # the snapshot holds the guest's view of one exact disk. image_fp = hash of the ext4 superblock (random UUID per mkfs),
        # which survives a boat fork; size+mtime_ns (image_id, older templates) does not: a fork changes the file's mtime
        if tpl.get("image_fp"):
            if image_fp(tpl["image"]) != tpl["image_fp"]: raise FcError("template %s is stale: its disk image changed after the snapshot; rebuild it" % tpl["name"])
        elif tpl.get("image_id"):
            st = os.stat(tpl["image"])
            if [st.st_size, st.st_mtime_ns] != tpl["image_id"]: raise FcError("template %s is stale: its disk image changed after the snapshot; rebuild it" % tpl["name"])
        os.symlink(tpl["image"], self.dir + "/rootfs.ext4")
        self.tpl = tpl; self.backing = backing or (tpl.get("backing") or "thp" if huge else "4k")
        if self.backing == "hugetlb" and tpl.get("mem_htlb") and not htlb_admit(self, tpl):
            self.backing = "thp"; stats["hugetlb_fallback_low_pool"] += 1   # a clone that runs out of 2 MiB pages would hang: fall back
        if self.backing == "hugetlb": self.mem = htlb_mem(tpl)
        else: self.mem = (self.backing == "thp" and live_mem(tpl)) or tpl["mem"]
        if self.mem == tpl["mem"]: self.backing = "4k"
        fc_api(self.api, "PUT", "/snapshot/load", {"snapshot_path": tpl["vmstate"], "mem_backend": {"backend_path": self.mem, "backend_type": "File"}, "resume_vm": resume})
    def resume(self): fc_api(self.api, "PATCH", "/vm", {"state": "Resumed"})
    def pause(self): fc_api(self.api, "PATCH", "/vm", {"state": "Paused"})
    def connect(self, timeout=10):
        end = now() + timeout; err = None; self.connect_tries = 0
        while now() < end:
            self.connect_tries += 1
            s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            try:
                s.settimeout(max(0.05, min(2.0, end - now())))
                s.connect(self.dir + "/v.sock"); s.sendall(b"CONNECT %d\n" % VSOCK_PORT)
                line = b""
                while not line.endswith(b"\n"):
                    c = s.recv(1)
                    if not c: break
                    line += c
                if line.startswith(b"OK"): return s
                err = "vsock handshake: %r" % line
            except OSError as e: err = str(e)
            s.close()
            if self.proc.poll() is not None: raise FcError("firecracker exited: " + self.log())
            time.sleep(0.002)
        raise FcError("vsock connect failed: %s" % err)
    def pages(self):
        """(pages_dirtied, pages_touched) of guest memory: in the private mapping of the template memory file,
        Anonymous = pages this clone wrote (copy-on-write copies, really its own RAM), Rss = pages it touched at all."""
        anon = rss = pmd = 0; inmem = False; mem = getattr(self, "mem", None)
        if getattr(self, "backing", None) == "hugetlb": return self.pages_hugetlb()
        try:
            with open("/proc/%d/smaps" % self.proc.pid) as f:
                for line in f:
                    c = line[0]
                    if c.isdigit() or ("a" <= c <= "f"):
                        inmem = bool(mem) and line.rstrip().endswith(mem)
                    elif inmem:
                        if line.startswith("Anonymous:"): anon += int(line.split()[1])
                        elif line.startswith("Rss:"): rss += int(line.split()[1])
                        elif line.startswith("ShmemPmdMapped:"): pmd += int(line.split()[1])
                        elif line.startswith("Private_Hugetlb:"): v = int(line.split()[1]); anon += v; rss += v   # hugetlbfs-backed template: 2 MiB private copies
                        elif line.startswith("Shared_Hugetlb:"): v = int(line.split()[1]); rss += v; pmd += v
        except OSError: return None, None
        # a 2 MiB mapping counts as 512 pages in Rss although it took one fault: report it as touched 4 KiB pages + huge mappings
        self.huge_maps = pmd // 2048
        return anon // 4, (rss - pmd) // 4
    def pages_hugetlb(self):
        """hugetlbfs backing: a write copies a whole 2 MiB page. Private copies (pagemap: present, not file) x 512 = pages
        dirtied; shared read-only 2 MiB mappings are reported as huge_maps."""
        priv = shared = 0
        try:
            for line in open("/proc/%d/maps" % self.proc.pid):
                if line.rstrip().endswith(self.mem):
                    a, b = (int(x, 16) for x in line.split()[0].split("-"))
                    fd = os.open("/proc/%d/pagemap" % self.proc.pid, os.O_RDONLY)
                    try:
                        for va in range(a, b, 2 << 20):
                            e = struct.unpack("<Q", os.pread(fd, 8, va // 4096 * 8))[0]
                            if e >> 63 & 1:
                                if e >> 61 & 1: shared += 1
                                else: priv += 1
                    finally: os.close(fd)
        except (OSError, struct.error): return None, None
        self.huge_maps = shared; t = getattr(self, "tpl", None)
        if t is not None and priv > t.get("htlb_hwm", 0): t["htlb_hwm"] = priv   # worst clone so far, used by htlb_admit
        return priv * 512, priv * 512

    def log(self):
        try: return open(self.dir + "/fc.log", "rb").read()[-2000:].decode(errors="replace")
        except OSError: return ""
    def destroy(self):
        with live_lock: live.discard(self)
        try: self.proc.kill(); self.proc.wait()
        except Exception: pass
        with htlb_adm_lock: htlb_adm.pop(self, None)
        shutil.rmtree(self.dir, ignore_errors=True)

def frame(t, payload=b""): return t + struct.pack("<I", len(payload)) + payload

BLOB_DIR = ROOT + "/blobs"
def blob(sha, url):
    """content of a blob from the keel content store (README contract: GET <blob_url><sha256>), cached on disk"""
    p = "%s/%s" % (BLOB_DIR, sha)
    try: return open(p, "rb").read()
    except OSError: pass
    import urllib.request, hashlib
    data = urllib.request.urlopen(urllib.request.Request(url.rstrip("/") + "/" + sha, headers={"Authorization": "Bearer " + TOKEN}), timeout=30).read()
    if hashlib.sha256(data).hexdigest() != sha: raise FcError("blob %s: content does not match its sha256" % sha)
    os.makedirs(BLOB_DIR, exist_ok=True); tmp = "%s.%d.tmp" % (p, threading.get_ident()); open(tmp, "wb").write(data); os.rename(tmp, p)
    return data

def encode_job(req):
    out = [frame(b"T", struct.pack("<Q", time.time_ns())), frame(b"R", os.urandom(64))]
    for path, sha in (req.get("delta") or {}).items():   # workspace delta from the README contract: path -> sha256 | null
        p = path.encode()
        if sha is None: out.append(frame(b"D", p))
        else: out.append(frame(b"W", struct.pack("<IH", 0, len(p)) + p + blob(sha, req.get("blob_url") or "")))
    if req.get("cwd"): out.append(frame(b"K", req["cwd"].encode()))
    for k, v in (req.get("env") or {}).items(): out.append(frame(b"V", ("%s=%s" % (k, v)).encode()))
    for path, v in (req.get("files") or {}).items():
        p = path.encode()
        if v is None: out.append(frame(b"D", p)); continue
        mode = 0
        if isinstance(v, dict): mode = int(v.get("mode") or 0); data = base64.b64decode(v["b64"]) if "b64" in v else v.get("text", "").encode()
        else: data = v.encode()
        out.append(frame(b"W", struct.pack("<IH", mode, len(p)) + p + data))
    for path in req.get("outputs") or []: out.append(frame(b"O", path.encode()))
    if req.get("cmd") is not None: out.append(frame(b"C", req["cmd"].encode()))
    elif req.get("message") is not None: out.append(frame(b"M", req["message"].encode()))
    out.append(frame(b"G"))
    return b"".join(out)

def read_frames(s, deadline):
    buf = b""
    while True:
        while len(buf) < 5:
            s.settimeout(max(0.001, deadline - now())); c = s.recv(1 << 16)
            if not c: return
            buf += c
        t = buf[:1]; n = struct.unpack("<I", buf[1:5])[0]
        while len(buf) < 5 + n:
            s.settimeout(max(0.001, deadline - now())); c = s.recv(max(1 << 16, min(1 << 22, 5 + n - len(buf))))
            if not c: return
            buf += c
        yield t, buf[5:5 + n]; buf = buf[5 + n:]

def run_job(cell, req, on_chunk=None, payload=None):
    timeout = float(req.get("timeout") or 60); deadline = now() + timeout
    res = {"exit": None, "stdout": "", "stderr": "", "timed_out": False, "outputs": {}, "guest": {}}
    so, se = [], []
    t0 = now(); s = cell.connect(min(10, timeout)); t1 = now()
    try:
        s.sendall(payload or encode_job(req))
        for t, p in read_frames(s, deadline):
            if t == b"o": so.append(p); on_chunk and on_chunk("stdout", p)
            elif t == b"e": se.append(p); on_chunk and on_chunk("stderr", p)
            elif t == b"x": res["exit"] = struct.unpack("<i", p)[0]
            elif t == b"f": pl = struct.unpack("<H", p[:2])[0]; res["outputs"][p[2:2 + pl].decode()] = {"b64": base64.b64encode(p[2 + pl:]).decode()}
            elif t == b"n": res["outputs"][p.decode()] = None
            elif t == b"m":
                try: res["guest"] = json.loads(p)
                except ValueError: pass
            elif t == b"z": break
    except socket.timeout:
        res["timed_out"] = True; res["exit"] = 124
    finally:
        s.close()
    if res["exit"] is None and not res["timed_out"]: res["exit"] = 255; se.append(b"celld: guest closed the job connection\n")
    res["stdout"] = b"".join(so).decode(errors="replace"); res["stderr"] = b"".join(se).decode(errors="replace")
    res["_connect_ms"] = (t1 - t0) * 1e3; res["_job_ms"] = (now() - t1) * 1e3
    return res

# ---------- templates ----------
templates = {}
huge_ok = [False]; huge_lock = threading.Lock(); huge_busy = set()

def huge_setup():
    if not HUGE: return
    os.makedirs(HUGE_DIR, exist_ok=True)
    if not os.path.ismount(HUGE_DIR):
        subprocess.call("sudo mount -t tmpfs -o huge=always,size=70%%,uid=%d,gid=%d tmpfs %s" % (os.getuid(), os.getgid(), HUGE_DIR), shell=True)
    huge_ok[0] = os.path.ismount(HUGE_DIR)

def huge_copy(tpl):
    """copy the template memory file into the huge tmpfs; clones then map 2 MiB page-cache pages (fewer nested faults)."""
    dst = "%s/%s.%d.mem" % (HUGE_DIR, tpl["name"], int(tpl["created"] * 1000))
    try:
        for f in os.listdir(HUGE_DIR):   # copies of older builds of this template first: they hold RAM
            if f.startswith(tpl["name"] + ".") and HUGE_DIR + "/" + f != dst: os.unlink(HUGE_DIR + "/" + f)
        if not os.path.exists(dst) or os.path.getsize(dst) != tpl["mem_bytes"]:   # a complete copy (e.g. from before a restart) is adopted as is
            if tpl["mem_bytes"] > float(os.environ.get("CELLD_HUGE_COPY_FRAC", "0.4")) * meminfo()["MemAvailable"] * 1024: return   # not enough RAM for a copy: clones use the disk file (4k)
            shutil.copyfile(tpl["mem"], dst + ".tmp"); os.rename(dst + ".tmp", dst)
        tpl["mem_live"] = dst
    except OSError as e: sys.stderr.write("huge copy failed: %s\n" % e)
    finally: huge_busy.discard(tpl["name"])

htlb_lock = threading.Lock()
def meminfo():
    return {l.split(":")[0]: int(l.split()[1]) for l in open("/proc/meminfo")}

htlb_adm = {}; htlb_adm_lock = threading.Lock()   # clone -> 2 MiB pages set aside for its writes
def htlb_admit(cell, tpl):
    """A clone that runs out of 2 MiB pages hangs in its page fault (seen: 8 parallel 1 GB jobs on a 6 GB pool). So a clone
    gets hugetlb backing only if the pool covers this template's worst clone so far (x1.25) next to every clone already
    admitted; otherwise the caller falls back to thp. Unknown templates are assumed to need HTLB_MIN_FREE pages."""
    need = int(max(tpl.get("htlb_hwm", 0), HTLB_MIN_FREE) * 1.25)
    with htlb_adm_lock:
        try: files = sum(os.path.getsize(HTLB_DIR + "/" + f) for f in os.listdir(HTLB_DIR)) >> 21
        except OSError: files = 0
        m = meminfo()
        if m["HugePages_Total"] - files - sum(htlb_adm.values()) < need or m["HugePages_Free"] < need: return False
        htlb_adm[cell] = need; return True

def htlb_mem(tpl):
    """template memory on hugetlbfs: clones map it privately, reads share the 2 MiB pages, a write copies 2 MiB.
    ~100x fewer (nested) page faults than 4 KiB pages; the price is RAM: 2 MiB per written region, from a reserved pool."""
    p = tpl.get("mem_htlb")
    if p and os.path.exists(p): return p
    import mmap
    with htlb_lock:
        dst = "%s/%s.%d.mem" % (HTLB_DIR, tpl["name"], int(tpl["created"] * 1000)); need = tpl["mem_bytes"] >> 21
        if not os.path.exists(dst):
            if not os.path.ismount(HTLB_DIR):
                subprocess.call("sudo mkdir -p %s && sudo mount -t hugetlbfs -o uid=%d,gid=%d,pagesize=2M none %s" % (HTLB_DIR, os.getuid(), os.getgid(), HTLB_DIR), shell=True)
            for f in os.listdir(HTLB_DIR):
                if f.startswith(tpl["name"] + "."): os.unlink(HTLB_DIR + "/" + f)
            mi = meminfo()
            if mi["HugePages_Free"] < need + HTLB_EXTRA:
                subprocess.call("sudo sysctl -w vm.nr_hugepages=%d >/dev/null" % (mi["HugePages_Total"] + need + HTLB_EXTRA - mi["HugePages_Free"]), shell=True)
            mi = meminfo()
            if mi["HugePages_Free"] < need + HTLB_EXTRA:   # memory too fragmented: drop the page cache, compact, try once more
                subprocess.call("sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null; echo 1 | sudo tee /proc/sys/vm/compact_memory >/dev/null; sudo sysctl -w vm.nr_hugepages=%d >/dev/null"
                                % (mi["HugePages_Total"] + need + HTLB_EXTRA - mi["HugePages_Free"]), shell=True)
            if meminfo()["HugePages_Free"] < need + 64: raise FcError("hugetlb: only %d free 2 MiB pages, template needs %d" % (meminfo()["HugePages_Free"], need))
            fd = os.open(dst + ".tmp", os.O_CREAT | os.O_RDWR, 0o644)
            try:
                os.ftruncate(fd, tpl["mem_bytes"]); m = mmap.mmap(fd, tpl["mem_bytes"])
                with open(tpl["mem"], "rb") as f:
                    off = 0
                    while off < tpl["mem_bytes"]:
                        b = f.read(1 << 24); m[off:off + len(b)] = b; off += len(b)
                m.close()
            finally: os.close(fd)
            os.rename(dst + ".tmp", dst)
        tpl["mem_htlb"] = dst
        return dst

def htlb_gc(name):
    try:
        for f in os.listdir(HTLB_DIR):
            if f.startswith(name + "."): os.unlink(HTLB_DIR + "/" + f)
    except OSError: pass

def set_backing(name, backing):
    if backing not in ("4k", "thp", "hugetlb"): raise FcError("backing must be 4k, thp or hugetlb")
    tpl = templates[name]; tpl["backing"] = backing
    if backing == "hugetlb": htlb_mem(tpl)
    else: tpl.pop("mem_htlb", None); htlb_gc(name)   # give the template's 2 MiB pages back to the pool
    json.dump({k: v for k, v in tpl.items() if k not in ("mem_live", "mem_htlb")}, open("%s/%s/meta.json" % (TPL_DIR, name), "w"))
    drop_pool(name)
    return tpl

def huge_gc(name=None):
    """drop hugepage copies of deleted templates (name given: of that template)"""
    if not huge_ok[0]: return
    for f in os.listdir(HUGE_DIR):
        if (name is not None and f.startswith(name + ".")) or (name is None and f.rsplit(".", 2)[0] not in templates):
            try: os.unlink(HUGE_DIR + "/" + f)
            except OSError: pass

def live_mem(tpl):
    """path of the hugepage copy if it is ready; else start the copy in the background and return None (use the disk file)."""
    if not huge_ok[0]: return None
    m = tpl.get("mem_live")
    if m: return m
    with huge_lock:
        if tpl["name"] not in huge_busy:
            huge_busy.add(tpl["name"]); threading.Thread(target=huge_copy, args=(tpl,), daemon=True).start()
    return None
def image_fp(path):
    import hashlib
    fd = os.open(path, os.O_RDONLY)
    try: return hashlib.sha1(os.pread(fd, 1024, 1024)).hexdigest() + ":%d" % os.fstat(fd).st_size
    finally: os.close(fd)

def load_templates():
    for n in sorted(os.listdir(TPL_DIR)):
        try:
            t = templates[n] = json.load(open("%s/%s/meta.json" % (TPL_DIR, n))); t.pop("mem_live", None); t.pop("mem_htlb", None)
            if t.get("image_id") and not t.get("image_fp"):   # older template: adopt the fingerprint only while size+mtime still prove it is the pinned image
                st = os.stat(t["image"])
                if [st.st_size, st.st_mtime_ns] == t["image_id"]: t["image_fp"] = image_fp(t["image"]); json.dump(t, open("%s/%s/meta.json" % (TPL_DIR, n), "w"))
        except (OSError, ValueError): pass

def snapshot_to(cell, name, meta):
    d = "%s/%s" % (TPL_DIR, name); tmp = d + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    t0 = now(); cell.pause()
    fc_api(cell.api, "PUT", "/snapshot/create", {"snapshot_type": "Full", "snapshot_path": tmp + "/vmstate", "mem_file_path": tmp + "/mem"}, timeout=600)
    # the snapshot holds the guest's view of this exact disk: pin the image file (hard link) so rebuilding the image
    # at the same path cannot swap the disk under a template
    try: os.link(os.path.realpath(meta["image"]), tmp + "/rootfs.ext4"); meta = dict(meta, image_src=meta.get("image_src") or meta["image"], image=d + "/rootfs.ext4")
    except OSError: pass
    st = os.stat(meta["image"] if os.path.exists(tmp + "/rootfs.ext4") is False else tmp + "/rootfs.ext4")
    meta = dict(meta, name=name, vmstate=d + "/vmstate", mem=d + "/mem", snapshot_ms=round((now() - t0) * 1e3, 1),
                mem_bytes=os.path.getsize(tmp + "/mem"), created=time.time(), image_id=[st.st_size, st.st_mtime_ns], image_fp=image_fp(tmp + "/rootfs.ext4" if os.path.exists(tmp + "/rootfs.ext4") else meta["image"]))
    json.dump(meta, open(tmp + "/meta.json", "w"))
    drop_pool(name)
    shutil.rmtree(d, ignore_errors=True); os.rename(tmp, d)
    if huge_ok[0]: t1 = now(); huge_copy(meta); meta["huge_copy_ms"] = round((now() - t1) * 1e3, 1)
    htlb_gc(name)
    templates[name] = meta
    if meta.get("backing") == "hugetlb": htlb_mem(meta)
    return meta

def build_template(req):
    name = req["name"]
    if req.get("from"):
        src = templates[req["from"]]; cell = Cell()
        try:
            cell.wait_api(); cell.load(src)
            res = run_job(cell, req) if (req.get("cmd") is not None or req.get("message") is not None or req.get("files")) else None
            time.sleep(float(req.get("settle_ms", 200)) / 1e3)
            meta = snapshot_to(cell, name, {k: src.get(k) for k in ("image", "image_src", "mem_mib", "vcpus", "init")} | {"from": req["from"], "backing": req.get("backing") or src.get("backing") or "thp"})
            if res: meta = dict(meta, job={k: v for k, v in res.items() if not k.startswith("_")})
            return meta
        finally: cell.destroy()
    image = os.path.abspath(os.path.expanduser(req.get("image") or IMAGE)); mem = int(req.get("mem_mib") or 512); vcpus = int(req.get("vcpus") or 1)
    cell = Cell(); out = []
    try:
        cell.wait_api(); os.symlink(image, cell.dir + "/rootfs.ext4"); t0 = now()
        fc_api(cell.api, "PUT", "/boot-source", {"kernel_image_path": KERNEL, "boot_args": req.get("boot_args") or BOOT_ARGS})
        fc_api(cell.api, "PUT", "/drives/rootfs", {"drive_id": "rootfs", "path_on_host": "rootfs.ext4", "is_root_device": True, "is_read_only": True})
        fc_api(cell.api, "PUT", "/machine-config", {"vcpu_count": vcpus, "mem_size_mib": mem})
        fc_api(cell.api, "PUT", "/vsock", {"guest_cid": 3, "uds_path": "v.sock"})
        fc_api(cell.api, "PUT", "/actions", {"action_type": "InstanceStart"})
        s = cell.connect(30); boot_ms = (now() - t0) * 1e3
        s.sendall(frame(b"P") + frame(b"G")); list(read_frames(s, now() + 10)); s.close()
        t1 = now(); rt = float(req.get("ready_timeout") or 300)
        if req.get("init"):
            s = cell.connect(10); s.sendall(frame(b"S", req["init"].encode()))
            marker = (req.get("ready_marker") or "KEEL_READY").encode(); acc = b""; ok = False
            if req.get("ready_cmd"):
                def drain():
                    try:
                        for t, p in read_frames(s, now() + rt + 60): out.append(p)
                    except Exception: pass
                threading.Thread(target=drain, daemon=True).start()
                while now() - t1 < rt:
                    r = run_job(cell, {"cmd": req["ready_cmd"], "timeout": 30})
                    if r["exit"] == 0: ok = True; break
                    time.sleep(0.25)
            else:
                try:
                    for t, p in read_frames(s, now() + rt):
                        if t in (b"o", b"e"):
                            out.append(p); acc = (acc + p)[-65536:]
                            if marker in acc: ok = True; break
                except socket.timeout: pass
            s.close()
            if not ok: raise FcError("warm process not ready within %ss; output tail: %s" % (rt, b"".join(out)[-2000:].decode(errors="replace")))
        ready_ms = (now() - t1) * 1e3
        prewarm = []
        for c in req.get("prewarm") or []:  # run once before the snapshot so the guest page cache holds the tool (shared by every clone)
            r = run_job(cell, {"cmd": c, "timeout": rt}); prewarm.append({"cmd": c, "exit": r["exit"], "ms": round(r["_job_ms"], 1)})
        time.sleep(float(req.get("settle_ms", 200)) / 1e3)
        meta = snapshot_to(cell, name, {"image": image, "mem_mib": mem, "vcpus": vcpus, "init": req.get("init"), "boot_args": req.get("boot_args") or BOOT_ARGS, "boot_ms": round(boot_ms, 1), "ready_ms": round(ready_ms, 1), "prewarm": prewarm, "backing": req.get("backing") or "thp"})
        return dict(meta, init_output_tail=b"".join(out)[-4000:].decode(errors="replace"))
    except Exception as e:
        raise FcError("%s | fc log: %s" % (e, cell.log()))
    finally: cell.destroy()

# ---------- pools ----------
reaper_q = collections.deque(); reaper_wake = threading.Event()
pools = {}; pool_target = {}; pool_prefault = {}; proc_pool = collections.deque(); proc_target = [0]
pool_lock = threading.Lock(); pool_wake = threading.Event()

def drop_pool(name):
    with pool_lock: old = list(pools.pop(name, None) or [])
    reaper_q.extend(old); reaper_wake.set()

def pool_filler(primary):
    while True:
        pool_wake.wait(0.5); pool_wake.clear()
        c = None
        try:
            while primary and len(proc_pool) < proc_target[0]:
                c = Cell(); c.wait_api(); proc_pool.append(c); c = None
            for name, target in list(pool_target.items()):
                if name not in templates: continue
                pf = pool_prefault.get(name)
                if not pf and not primary: continue   # plain restores are fast: one thread; prefault jobs take job time: all threads
                with pool_lock: q = pools.setdefault(name, collections.deque())
                while len(q) < pool_target.get(name, 0):
                    c = take_proc()
                    if pf:  # run a no-op (or representative) job in the clone, then park it paused: its working set is already mapped
                        c.load(templates[name], resume=True); run_job(c, pf if isinstance(pf, dict) else {"cmd": pf, "timeout": 120}); c.pause()
                    else: c.load(templates[name], resume=False)
                    c.base_pages = c.pages()[0] or 0
                    c.epoch = templates[name]["created"]
                    with pool_lock:
                        ok = pools.get(name) is q and len(q) < pool_target.get(name, 0)
                        if ok: q.append(c); c = None
                    if not ok: break
        except Exception as e:
            sys.stderr.write("pool filler: %s: %s\n" % (type(e).__name__, e)); time.sleep(0.5)
        finally:
            if c is not None: c.destroy()

def take_proc():
    try: c = proc_pool.popleft(); pool_wake.set(); c.pooled = True; return c
    except IndexError:
        c = Cell(); c.wait_api(); c.pooled = False; return c

def acquire(tpl, use_pool=True, huge=True, backing=None):
    """-> (resumed cell, source)"""
    if backing and backing != (tpl.get("backing") or "thp"): use_pool_tpl = False   # pooled clones use the template's default backing
    else: use_pool_tpl = use_pool
    if use_pool_tpl:
        q = pools.get(tpl["name"])
        while q:
            try: c = q.popleft()
            except IndexError: break
            pool_wake.set()
            if getattr(c, "epoch", None) != tpl["created"] or c.proc.poll() is not None: c.destroy(); continue
            c.resume(); return c, "pool"
    c = take_proc() if use_pool else None
    if c is None: c = Cell(); c.wait_api(); c.pooled = False
    c.load(tpl, huge=huge, backing=backing); return c, ("proc" if c.pooled else "cold")

def reaper():   # tearing a VM down takes ~7 ms (kernel RCU waits), so several threads
    while True:
        reaper_wake.wait(0.2); reaper_wake.clear()
        while True:
            try: c = reaper_q.popleft()
            except IndexError: break
            reaper_wake.set(); c.destroy()

def do_run(req, on_chunk=None):
    tpl = templates.get(req.get("template"))
    if not tpl: raise KeyError("unknown template %r" % req.get("template"))
    if len(live) >= MAX_LIVE: raise FcError("too many live clones (%d)" % len(live))
    payload = encode_job(req) if req.get("delta") else None   # fetch blobs before a clone exists
    t0 = now(); cell = None
    try:
        cell, source = acquire(tpl, req.get("pool", True), req.get("huge", True), req.get("backing")); t1 = now()
        res = run_job(cell, req, on_chunk, payload); t2 = now()
        if req.get("account", True):
            res["pages_dirtied"], res["pages_touched"] = cell.pages()
            res["huge_maps"] = getattr(cell, "huge_maps", 0); res["backing"] = cell.backing
            if getattr(cell, "base_pages", 0): res["pages_dirtied_before_job"] = cell.base_pages
        t3 = now()
        res["timings"] = {"restore_ms": round((t1 - t0) * 1e3, 3), "connect_ms": round(res.pop("_connect_ms"), 3), "job_ms": round(res.pop("_job_ms"), 3),
                          "account_ms": round((t3 - t2) * 1e3, 3), "total_ms": round((t3 - t0) * 1e3, 3), "source": source, "connect_tries": cell.connect_tries}
        stats["runs"] += 1; stats["runs_" + source] += 1; stats["pages_dirtied"] += res.get("pages_dirtied") or 0
        return res
    finally:
        if cell: reaper_q.append(cell); reaper_wake.set()

def get_stats():
    mi = meminfo()
    return {"hugepages_2m": {"total": mi.get("HugePages_Total"), "free": mi.get("HugePages_Free")}, "backing": {k: v.get("backing") or "thp" for k, v in templates.items()}, "live_cells": len(live), "pool": {k: len(v) for k, v in pools.items()}, "pool_prefault": pool_prefault, "pool_target": pool_target, "proc_pool": len(proc_pool), "proc_target": proc_target[0],
            "templates": sorted(templates), "huge": {k: bool(v.get("mem_live")) for k, v in templates.items()} if huge_ok[0] else False, "counters": dict(stats), "mem_available_mb": mi["MemAvailable"] // 1024, "mem_total_mb": mi["MemTotal"] // 1024}

class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"; wbufsize = 1 << 16   # one send per response (headers+body), else Nagle + delayed ACK add 40 ms
    def setup(self):
        super().setup(); self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    def log_message(self, *a): pass
    def send_json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); self.wfile.flush()
    def auth(self):
        if self.headers.get("Authorization", "") == "Bearer " + TOKEN: return True
        self.send_json(401, {"error": "bearer token required"}); return False
    def do_GET(self):
        if self.path == "/health": return self.send_json(200, {"ok": True})
        if not self.auth(): return
        if self.path == "/stats": return self.send_json(200, get_stats())
        if self.path == "/templates": return self.send_json(200, templates)
        self.send_json(404, {"error": "not found"})
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0); raw = self.rfile.read(n)
        if not self.auth(): return
        try:
            req = json.loads(raw or b"{}")
            if self.path == "/run":
                if req.get("stream"): return self.stream_run(req)
                return self.send_json(200, do_run(req))
            if self.path == "/template": return self.send_json(200, build_template(req))
            if self.path == "/backing":
                t = set_backing(req["template"], req["backing"]); return self.send_json(200, {"template": t["name"], "backing": t["backing"], "hugepages_free": meminfo().get("HugePages_Free")})
            if self.path == "/pool":
                if "procs" in req: proc_target[0] = int(req["procs"])
                if "template" in req:
                    if req["template"] not in templates: raise KeyError("unknown template")
                    pool_target[req["template"]] = int(req.get("size", 0))
                    pf = req.get("prefault"); pool_prefault[req["template"]] = ("true" if pf is True else pf) or None   # true | "cmd" | {job}
                    if req.get("reset"): drop_pool(req["template"])
                pool_wake.set()
                if req.get("wait"):
                    end = now() + float(req.get("wait_s", 120))
                    while now() < end and (len(proc_pool) < proc_target[0] or any(len(pools.get(k, ())) < v for k, v in pool_target.items())): time.sleep(0.01)
                return self.send_json(200, get_stats())
            self.send_json(404, {"error": "not found"})
        except KeyError as e: self.send_json(404, {"error": str(e)})
        except Exception as e: self.send_json(500, {"error": "%s: %s" % (type(e).__name__, e)})
    def stream_run(self, req):
        # newline-delimited JSON: {"stdout": ".."} / {"stderr": ".."} chunks as they arrive, then the full result object
        self.send_response(200); self.send_header("Content-Type", "application/x-ndjson"); self.send_header("Transfer-Encoding", "chunked"); self.end_headers(); self.wfile.flush()
        def emit(obj):
            b = json.dumps(obj).encode() + b"\n"; self.wfile.write(b"%x\r\n%s\r\n" % (len(b), b)); self.wfile.flush()
        try: res = do_run(req, lambda k, p: emit({k: p.decode(errors="replace")}))
        except Exception as e: res = {"error": "%s: %s" % (type(e).__name__, e)}
        emit({"result": res}); self.wfile.write(b"0\r\n\r\n"); self.wfile.flush()
    def do_DELETE(self):
        if not self.auth(): return
        if self.path.startswith("/template/"):
            name = self.path.split("/", 2)[2]; pool_target.pop(name, None); drop_pool(name)
            t = templates.pop(name, None)
            if t:
                shutil.rmtree("%s/%s" % (TPL_DIR, name), ignore_errors=True)
                huge_gc(name); htlb_gc(name)
            return self.send_json(200, {"deleted": name})
        self.send_json(404, {"error": "not found"})

class Server(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6; daemon_threads = True; request_queue_size = 1024
    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0); super().server_bind()

def main():
    global TOKEN
    TOKEN = _token()
    os.makedirs(TPL_DIR, exist_ok=True)
    for pid in filter(str.isdigit, os.listdir("/proc")):  # kill cells left by a previous celld
        try:
            if os.readlink("/proc/%s/cwd" % pid).startswith(CLONE_DIR): os.kill(int(pid), 9)
        except OSError: pass
    shutil.rmtree(CLONE_DIR, ignore_errors=True)
    subprocess.call("chmod 666 /dev/kvm 2>/dev/null || sudo chmod 666 /dev/kvm", shell=True)
    os.makedirs(CLONE_DIR, exist_ok=True)
    huge_setup(); load_templates(); huge_gc()
    for i in range(int(os.environ.get("CELLD_FILLERS", "4"))): threading.Thread(target=pool_filler, args=(i == 0,), daemon=True).start()
    for i in range(int(os.environ.get("CELLD_REAPERS", "8"))): threading.Thread(target=reaper, daemon=True).start()
    srv = Server((BIND, PORT), H)
    sys.stderr.write("celld on [%s]:%d root=%s templates=%s\n" % (BIND, PORT, ROOT, sorted(templates)))
    srv.serve_forever()

if __name__ == "__main__": main()
