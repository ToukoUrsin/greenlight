"""'Your edit' for the demo: one-line change to a file of the base checkout, then typecheck / lint / the file's tests answered
by keel (KEEL_URL) and by the cold baseline (one Boat sandbox per command, race/baseline/server.py), with ms, how and whether
the normalised outputs are identical."""
import hashlib, importlib.util, json, os, re, subprocess, threading, time, urllib.request, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
K = os.path.dirname(os.path.dirname(HERE))
TOKEN = open(os.path.join(K, ".keel-token")).read().strip()
REPO = "/bulk2/runs/arctichack/src/excalidraw"
BASE = "548eff0c3dedbee7a1839f66940098e65d9446a2"
BASE_URL = os.environ.get("BASE_URL", "http://127.0.0.1:8791")
spec = importlib.util.spec_from_file_location("keel_normalize", os.path.join(K, "workload", "normalize.py"))
_m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(_m)
JOBS = {}
_files = None


def files():
    global _files
    if _files is None:
        _files = subprocess.run(["git", "-C", REPO, "ls-tree", "-r", "--name-only", BASE], capture_output=True, text=True).stdout.split("\n")
    return _files


def base_text(path):
    if path not in set(files()):
        raise ValueError("not a file of the base checkout: " + path)
    return subprocess.run(["git", "-C", REPO, "show", "%s:%s" % (BASE, path)], capture_output=True, text=True, check=True).stdout


def line_of(path, n):
    ls = base_text(path).split("\n")
    return ls[n - 1] if 0 < n <= len(ls) else ""


def test_for(path):
    fs = set(files())
    if re.search(r"\.test\.tsx?$", path):
        return path
    d, b = os.path.split(path)
    stem = re.sub(r"\.tsx?$", "", b)
    for c in (d + "/" + stem + ".test.tsx", d + "/" + stem + ".test.ts", d + "/tests/" + stem + ".test.tsx", d + "/tests/" + stem + ".test.ts",
              os.path.dirname(d) + "/tests/" + stem + ".test.tsx", os.path.dirname(d) + "/tests/" + stem + ".test.ts"):
        if c in fs:
            return c
    return None


def http(method, url, body=None, timeout=900, raw=False):
    data = body if raw else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(url, data=data, method=method, headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


CMDS = {   # plain = the bare command; agent = how recorded agents wrap it (cd, timeout, 2>&1, tail): keel must see through the wrapper
    "plain": {"typecheck": "pnpm test:typecheck", "lint": "pnpm test:code", "test": "pnpm exec vitest run {tf}", "suite": "pnpm test:app --watch=false"},
    "agent": {"typecheck": "cd /home/user/excalidraw && timeout 900 pnpm test:typecheck 2>&1 | tail -30",
              "lint": "timeout 900 pnpm test:code 2>&1 | tail -40",
              "test": "timeout 600 npx vitest run {tf} 2>&1 | tail -60",
              "suite": "cd /home/user/excalidraw && timeout 900 pnpm test:app --watch=false 2>&1 | tail -40"},
}


def start(path, line, text, keel_url, style="plain", suite=False, custom=None):
    src = base_text(path)
    ls = src.split("\n")
    if not (0 < line <= len(ls)):
        raise ValueError("line %d out of range (1..%d)" % (line, len(ls)))
    old = ls[line - 1]
    ls[line - 1] = text
    new = "\n".join(ls).encode()
    sha = hashlib.sha256(new).hexdigest()
    C = CMDS.get(style) or CMDS["plain"]
    cmds = [("typecheck", C["typecheck"]), ("lint", C["lint"])]
    tf = test_for(path)
    if tf:
        cmds.append(("test", C["test"].format(tf=tf)))
    if suite:
        cmds.append(("suite", C["suite"]))
    if custom and custom.strip():
        cmds.append(("custom", custom.strip()[:500]))
    jid = uuid.uuid4().hex[:8]
    job = {"id": jid, "path": path, "line": line, "old": old, "new": text, "sha": sha, "test_file": tf, "style": style, "t0": time.time(), "results": {}, "tools": [t for t, _ in cmds]}
    JOBS[jid] = job
    for side, url in (("keel", keel_url), ("baseline", BASE_URL)):
        try:   # upload the edited file once per side, before the parallel calls (no concurrent PUTs of one blob)
            http("PUT", url.rstrip("/") + "/blob/" + sha, new, raw=True, timeout=60)
        except Exception:
            pass
        for tool, cmd in cmds:
            job["results"]["%s/%s" % (side, tool)] = {"state": "running", "cmd": cmd}
            threading.Thread(target=_run, args=(job, side, url, tool, cmd, path, new, sha), daemon=True).start()
    return job


def _run(job, side, url, tool, cmd, path, new, sha):
    key = "%s/%s" % (side, tool)
    t0 = time.time()
    try:
        # baseline: 3 sandboxes (race-b00..b02) = 3 sessions; suite/custom share the test one (its ms is measured inside the sandbox)
        bs = "demo-%s" % (tool if tool in ("typecheck", "lint") else "test")
        r = http("POST", url.rstrip("/") + "/exec", {"session": bs if side == "baseline" else "demo-%s-%s" % (tool, job["id"]),
                                                     "cmd": cmd, "cwd": ".", "delta": {path: sha}, "timeout_s": 900})
        so, se = r.get("stdout") or "", r.get("stderr") or ""
        nt = _m.normalize({"suite": "test", "custom": "other"}.get(tool, tool), so + (("\n" + se) if se else ""))
        job["results"][key] = {"state": "done", "cmd": cmd, "ms": r.get("ms"), "wall_ms": round((time.time() - t0) * 1000), "how": r.get("how"),
                               "exit": r.get("exit"), "out_sha": hashlib.sha256(nt.encode()).hexdigest(), "tail": nt[-700:]}
    except Exception as ex:
        msg = str(ex)
        try:
            msg += " " + ex.read().decode()[:300]
        except Exception:
            pass
        job["results"][key] = {"state": "error", "cmd": cmd, "error": msg[:400], "wall_ms": round((time.time() - t0) * 1000)}
    for tool_ in job.get("tools", ("typecheck", "lint", "test")):
        a, b = job["results"].get("keel/" + tool_), job["results"].get("baseline/" + tool_)
        if a and b and a.get("state") == "done" and b.get("state") == "done":
            a["identical"] = b["identical"] = (a["out_sha"] == b["out_sha"] and a["exit"] == b["exit"])
