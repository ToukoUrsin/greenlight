#!/usr/bin/env python3
"""Trace replayer: runs N recorded agent sessions concurrently against an Exec API (keeld or the baseline).

  replay.py --url http://127.0.0.1:8791 --side baseline --n 10 --out race/results/X/calls-baseline.jsonl \
            [--traces workload/traces] [--think-scale 0] [--run-id X]

Per session: workspace = base + mutant delta (workload/mutants/<id>/delta.json) + the trace's writes.
Each exec event -> POST /exec with the session's current delta; we record wall ms at the client, the
server's own ms, how, exit, and whether normalise(stdout+stderr) equals the recorded output.
Think gaps are slept (scaled by --think-scale; 0 = skip). Rows are appended + flushed as they happen
(the dashboard tails the file).
"""
import argparse, glob, hashlib, importlib.util, json, os, re, sys, threading, time, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
KEEL = os.path.dirname(HERE)
TOKEN = open(os.path.join(KEEL, ".keel-token")).read().strip()

_norm = None
_tool_for_cmd = None
NORM_SRC = "fallback"
_np = os.path.join(KEEL, "workload", "normalize.py")
if os.path.exists(_np):
    try:
        spec = importlib.util.spec_from_file_location("keel_normalize", _np)
        _m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(_m)
        _norm = _m.normalize
        _tool_for_cmd = getattr(_m, "tool_for_cmd", None)
        NORM_SRC = "workload/normalize.py"
    except Exception as e:
        print("normalize.py failed to load, using fallback:", e, file=sys.stderr)

WS_RE = re.compile(r"/bulk2/runs/arctichack/wl/ws/[^/\s'\"]+")   # workload/record.py WSROOT/<session>
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def tool_of(cmd):
    if _tool_for_cmd:
        return _tool_for_cmd(cmd)
    c = cmd
    if "test:typecheck" in c or re.search(r"\btsc\b", c):
        return "typecheck"
    if "test:app" in c or "vitest" in c or re.match(r"\s*pnpm\s+(run\s+)?test\b(?!:)", c):
        return "test"
    if "test:code" in c or "eslint" in c:
        return "lint"
    if "test:other" in c or "prettier" in c:
        return "format"
    if "install" in c and ("pnpm" in c or "npm" in c or "yarn" in c):
        return "install"
    return (c.strip().split() or ["sh"])[0]


def normalize(tool, text):
    if _norm:
        return _norm(tool, text)
    t = ANSI.sub("", text)
    t = re.sub(r"\b\d+(\.\d+)?\s*(ms|s)\b", "<T>", t)
    return t


def http(method, url, body=None, timeout=1800):
    data = json.dumps(body).encode() if isinstance(body, (dict, list)) else body
    req = urllib.request.Request(url, data=data, method=method, headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


class Out:
    def __init__(self, path):
        self.f = open(path, "a")
        self.lock = threading.Lock()

    def write(self, row):
        with self.lock:
            self.f.write(json.dumps(row) + "\n")
            self.f.flush()


def load_trace(path):
    ev = [json.loads(l) for l in open(path) if l.strip()]
    meta = next((e for e in ev if e.get("kind") == "meta"), {"session": os.path.basename(path).split(".")[0]})
    return meta, ev


def run_session(a, sname, path, out, uploaded, ulock, blob_dirs):
    try:
        _run_session(a, sname, path, out, uploaded, ulock, blob_dirs)
    except Exception as ex:   # e.g. the server died while we uploaded a blob: end the session, keep the others going
        out.write({"kind": "session_end", "side": a.side, "run": a.run_id, "session": sname, "t": time.time(),
                   "wall_s": None, "think_rec_ms": 0, "calls": None, "error": str(ex)[:300]})


def _run_session(a, sname, path, out, uploaded, ulock, blob_dirs):
    meta, ev = load_trace(path)
    delta = {}
    mut = meta.get("mutant")
    if mut:
        mp = os.path.join(KEEL, "workload", "mutants", mut, "delta.json")
        if os.path.exists(mp):
            delta.update(json.load(open(mp)))

    def ensure(sha):
        if sha is None:
            return
        with ulock:
            if sha in uploaded:
                return
        for d in blob_dirs:
            bp = os.path.join(d, sha)
            if os.path.exists(bp):
                req = urllib.request.Request(a.url + "/blob/" + sha, data=open(bp, "rb").read(), method="PUT",
                                             headers={"Authorization": "Bearer " + TOKEN})
                urllib.request.urlopen(req, timeout=120).read()
                with ulock:
                    uploaded.add(sha)
                return
        raise FileNotFoundError("blob %s not found in %s" % (sha, blob_dirs))

    for sha in delta.values():
        ensure(sha)

    def notify(event):
        if not a.notify_writes:
            return
        try:
            http("POST", a.url + "/write", {"session": sname, "delta": dict(delta), "event": event}, timeout=10)
        except Exception:
            pass

    notify("start")
    t_sess = time.time()
    out.write({"kind": "session_start", "side": a.side, "run": a.run_id, "session": sname, "trace": os.path.basename(path),
               "mutant": mut, "t": t_sess})
    idx, think_rec, n_exec = 0, 0, 0
    for e in ev:
        k = e.get("kind")
        if k == "think":
            think_rec += e.get("ms", 0)
            if a.think_scale > 0:
                time.sleep(e.get("ms", 0) * a.think_scale / 1000.0)
        elif k == "write":
            if e.get("failed") or "sha" not in e:   # the agent's edit was rejected: workspace unchanged
                continue
            ensure(e.get("sha"))
            delta[e["path"]] = e.get("sha")
            notify("write")
        elif k == "exec":
            idx += 1
            if e.get("background") or e.get("interrupted"):
                # background jobs (dev servers, watchers) and calls the agent interrupted have no comparable result
                out.write({"kind": "skip", "side": a.side, "run": a.run_id, "session": sname, "idx": idx, "cmd": e["cmd"],
                           "why": "background" if e.get("background") else "interrupted"})
                continue
            e = dict(e, cmd=WS_RE.sub(a.ws_target, e["cmd"]))   # recording workspace path -> replay checkout
            tool = tool_of(e["cmd"])
            row = {"kind": "call", "side": a.side, "run": a.run_id, "session": sname, "trace": os.path.basename(path), "idx": idx,
                   "cmd": e["cmd"], "tool": tool, "rec_ms": e.get("ms"), "rec_exit": e.get("exit"), "t_start": time.time()}
            t0 = time.time()
            try:
                body = {"session": sname, "cmd": e["cmd"], "cwd": e.get("cwd") or ".", "delta": dict(delta), "timeout_s": a.timeout}
                try:
                    for attempt in range(7):   # server restarting (502/503 from the proxy, connection refused): retry for ~35 s
                        try:
                            r = http("POST", a.url + "/exec", body)
                            break
                        except urllib.error.HTTPError as he0:
                            if he0.code not in (502, 503) or attempt == 6:
                                raise
                        except urllib.error.URLError:
                            if attempt == 6:
                                raise
                        row["retries"] = attempt + 1
                        time.sleep(5)
                except urllib.error.HTTPError as he:
                    if he.code != 409:
                        raise
                    for sha in json.loads(he.read() or b"{}").get("missing", []):   # server lost blobs: re-upload, retry once
                        with ulock:
                            uploaded.discard(sha)
                        ensure(sha)
                    r = http("POST", a.url + "/exec", body)
                wall = (time.time() - t0) * 1000
                so, se = r.get("stdout") or "", r.get("stderr") or ""
                text = so + (("\n" + se) if se else "")   # same join as workload/record.py
                ntext = normalize(tool, text)
                nsha = hashlib.sha256(ntext.encode()).hexdigest()
                op = os.path.join(a.outs_dir, nsha)
                if not os.path.exists(op):   # every normalised output, by sha: lets report.py diff keel vs baseline
                    with open(op + ".tmp%d" % threading.get_ident(), "w") as f_:
                        f_.write(ntext)
                    os.replace(op + ".tmp%d" % threading.get_ident(), op)
                rec = e.get("out_sha")
                match = None if not rec else (nsha == rec)
                if match is False and a.keep_mismatch:
                    os.makedirs(a.keep_mismatch, exist_ok=True)
                    open(os.path.join(a.keep_mismatch, "%s-%s-%d.txt" % (a.side, sname, idx)), "w").write(normalize(tool, text))
                    for d0 in blob_dirs:
                        if os.path.exists(os.path.join(d0, rec)):
                            open(os.path.join(a.keep_mismatch, "%s-%s-%d.recorded.txt" % (a.side, sname, idx)), "wb").write(open(os.path.join(d0, rec), "rb").read())
                            break
                d = r.get("detail") or {}
                row.update({"wall_ms": round(wall, 1), "ms": r.get("ms"), "how": r.get("how"), "exit": r.get("exit"),
                            "exit_match": (e.get("exit") is None) or (r.get("exit") == e.get("exit")),
                            "match": match, "out_sha": nsha, "transport_ms": d.get("transport_ms"), "cpu_s": d.get("cpu_s"),
                            "sandbox": d.get("sandbox"), "detail": {k2: v for k2, v in d.items() if k2 not in ("sandbox",)}})
            except Exception as ex:
                row.update({"wall_ms": round((time.time() - t0) * 1000, 1), "error": str(ex)[:500], "how": "error"})
                try:
                    row["error"] += " " + ex.read().decode()[:500]
                except Exception:
                    pass
            row["t_end"] = time.time()
            if e.get("fs"):   # meta.fs_capture: files the command itself wrote (e.g. snapshot updates) become part of the workspace
                for pth, sha in e["fs"].items():
                    if sha is not None:
                        ensure(sha)
                    delta[pth] = sha
                notify("fs")
            n_exec += 1
            out.write(row)
            if a.max_calls and n_exec >= a.max_calls:
                break
    out.write({"kind": "session_end", "side": a.side, "run": a.run_id, "session": sname, "t": time.time(),
               "wall_s": round(time.time() - t_sess, 2), "think_rec_ms": think_rec, "calls": n_exec})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--side", required=True)
    ap.add_argument("--n", type=int, default=10)
    ap.add_argument("--traces", default=os.path.join(KEEL, "workload", "traces"))
    ap.add_argument("--blobs", action="append", default=[])
    ap.add_argument("--out", required=True)
    ap.add_argument("--run-id", default=time.strftime("%Y%m%dT%H%M%S"))
    ap.add_argument("--think-scale", type=float, default=0.0)
    ap.add_argument("--timeout", type=int, default=1200)
    ap.add_argument("--notify-writes", action="store_true", help="POST /write {session, delta} when the workspace changes (keel-spec)")
    ap.add_argument("--max-calls", type=int, default=0, help="per session, 0 = all")
    ap.add_argument("--keep-mismatch", default="")
    ap.add_argument("--session-prefix", default="")
    ap.add_argument("--trace-files", default="", help="comma list of trace file names inside --traces")
    ap.add_argument("--ws-target", default="/home/user/excalidraw", help="checkout path that replaces the recording workspace path in commands")
    a = ap.parse_args()
    a.url = a.url.rstrip("/")
    paths = sorted(glob.glob(os.path.join(a.traces, "*.jsonl")))
    if a.trace_files:   # exact set of an earlier run (rerun-side.sh), so new traces do not change the sessions
        paths = [os.path.join(a.traces, f) for f in a.trace_files.split(",")]
    if not paths:
        sys.exit("no traces in " + a.traces)
    blob_dirs = a.blobs + [os.path.join(os.path.dirname(os.path.abspath(a.traces)), "blobs"), os.path.join(KEEL, "workload", "blobs")]
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    a.outs_dir = os.path.join(os.path.dirname(os.path.abspath(a.out)), "outs")
    os.makedirs(a.outs_dir, exist_ok=True)
    out = Out(a.out)
    out.write({"kind": "run_start", "side": a.side, "run": a.run_id, "t": time.time(), "n": a.n, "url": a.url, "traces": a.traces,
               "think_scale": a.think_scale, "normalizer": NORM_SRC,
               "trace_files": [os.path.basename(p) for p in paths[:a.n]]})
    uploaded, ulock, th = set(), threading.Lock(), []
    for i in range(a.n):
        p = paths[i % len(paths)]
        base = os.path.basename(p).rsplit(".", 1)[0]
        sname = a.session_prefix + base + ("" if i < len(paths) else "-r%d" % (i // len(paths)))
        t = threading.Thread(target=run_session, args=(a, sname, p, out, uploaded, ulock, blob_dirs), daemon=True)
        t.start()
        th.append(t)
    for t in th:
        t.join()
    out.write({"kind": "run_end", "side": a.side, "run": a.run_id, "t": time.time()})


if __name__ == "__main__":
    main()
