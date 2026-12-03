#!/usr/bin/env python3
"""Live race dashboard.  python3 race/dashboard/server.py [--port 8789] [--host 0.0.0.0]
Open http://<box>:8789/?token=<.keel-token>  (token is then kept in a cookie). Every endpoint needs the token.
Reads race/results/current/calls-{baseline,keel}.jsonl (written live by the replayers) and keeld's /stats
(KEEL_URL env, else race/state/keel-url.txt, else the first URL in status/memo.md).
"""
import argparse, json, os, re, sys, time, urllib.request
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(HERE)
K = os.path.dirname(R)
KEEL_DIR = K
sys.path.insert(0, R)
import cost  # noqa
import report  # noqa  (difference classifier)
sys.path.insert(0, HERE)
import edit  # noqa  ('your edit' box)
from urllib.parse import parse_qs
_cls_cache = {}

TOKEN = open(os.path.join(K, ".keel-token")).read().strip()


def keel_url():
    if os.environ.get("KEEL_URL"):
        return os.environ["KEEL_URL"]
    p = os.path.join(R, "state", "keel-url.txt")
    if os.path.exists(p):
        return open(p).read().strip()
    mu = os.path.join(K, "memo", "url")
    if os.path.exists(mu) and open(mu).read().strip():
        return open(mu).read().strip()
    m = os.path.join(K, "status", "memo.md")
    if os.path.exists(m):
        t = open(m).read()
        x = re.search(r"KEEL_URL=(\S+)", t) or re.search(r"(https?://[\w.\-\[\]:]+:\d+)", t)
        if x:
            return x.group(1).rstrip("/.,)'\"")
    return None


_kcache = {"t": 0, "v": None, "url": None}


def keeld_stats():
    if time.time() - _kcache["t"] < 2:
        return _kcache["v"], _kcache["url"]
    u, v = keel_url(), None
    if u:
        try:
            req = urllib.request.Request(u.rstrip("/") + "/stats", headers={"Authorization": "Bearer " + TOKEN})
            v = json.loads(urllib.request.urlopen(req, timeout=1.5).read())
        except Exception as e:
            v = {"error": str(e)[:200]}
    _kcache.update(t=time.time(), v=v, url=u)
    return v, u


def _w(c, side):
    w = c.get("wall_ms") or 0
    if side == "baseline" and c.get("transport_ms") is not None:
        w = max(0.0, w - c["transport_ms"])
    return w / 1000.0


_rows_cache = {}


def load_rows(p):
    st_ = os.stat(p)
    c = _rows_cache.get(p)
    if c and c[0] == (st_.st_mtime, st_.st_size):
        return c[1]
    rows = []
    for l in open(p):
        try:
            rows.append(json.loads(l))
        except Exception:
            pass
    _rows_cache[p] = ((st_.st_mtime, st_.st_size), rows)
    return rows


_tot_cache = {}


def trace_total(traces, f):
    """exec calls the replayer will run for one trace (background/interrupted ones are skipped)."""
    k = (traces, f)
    if k not in _tot_cache:
        n = 0
        try:
            for l in open(os.path.join(traces, f)):
                e = json.loads(l)
                if e.get("kind") == "exec" and not e.get("background") and not e.get("interrupted"):
                    n += 1
        except Exception:
            n = None
        _tot_cache[k] = n
    return _tot_cache[k]


def row_t(r):
    return r.get("t_end") if r.get("kind") == "call" else r.get("t")


def side_state(d, side, now, at=None):
    """at = seconds since this side's run_start: state as it was then (replay mode)."""
    p = os.path.join(d, "calls-%s.jsonl" % side)
    if not os.path.exists(p):
        return None
    rows = load_rows(p)
    rs = next((r for r in rows if r.get("kind") == "run_start"), {})
    if at is not None:
        cut = rs.get("t", 0) + at
        rows = [r for r in rows if r.get("kind") == "run_start" or (row_t(r) or 0) <= cut]
        now = min(now, cut)
    re_ = next((r for r in rows if r.get("kind") == "run_end"), None)
    starts = {r["session"]: r["t"] for r in rows if r.get("kind") == "session_start"}
    ends = {r["session"]: r["t"] for r in rows if r.get("kind") == "session_end"}
    calls = [r for r in rows if r.get("kind") == "call"]
    wait = 0.0
    dots = []
    hows = {}
    for c in calls:
        w = cost.wait_s(c) * 1000.0
        if not c.get("error"):
            wait += w / 1000.0
        h = c.get("how") or "error"
        hows[h] = hows.get(h, 0) + 1
        dots.append([h, round(w / 1000.0, 2), c.get("tool"), None, c.get("session"), c.get("cmd", "")[:60], "%s#%s" % (c.get("session"), c.get("idx"))])
    pool = {}
    try:
        pool = json.load(open(os.path.join(d, "pool.json")))
    except Exception:
        pass
    ready = [s.get("ready_s") for s in pool.get("sandboxes", []) if s.get("ready_s")]
    fork_s = sum(ready) / len(ready) if ready else 0
    tnow = re_["t"] if re_ else now
    trs = {r["session"]: r.get("trace") for r in load_rows(p) if r.get("kind") == "session_start"}
    per = {}
    for c in calls:
        x = per.setdefault(c["session"], [0, 0.0])
        x[0] += 1
        x[1] += 0 if c.get("error") else cost.wait_s(c)
    agents = []
    for s_ in sorted(trs):
        tot = trace_total(rs.get("traces") or "", trs[s_] or "")
        agents.append([s_, per.get(s_, [0, 0])[0], tot, round(per.get(s_, [0, 0.0])[1], 1),
                       "done" if s_ in ends else ("run" if s_ in starts else "wait")])
    if side == "baseline":
        ss = sum((ends.get(s, tnow) - t0) + fork_s for s, t0 in starts.items())
        usd = cost.dollars(pool.get("type", "default"), ss)
        machines = "%d x %s" % (len(starts), pool.get("type", "default"))
    else:
        km = []
        try:
            km = cost.parse_machines(open(os.path.join(d, "keel-machines.txt")).read().strip())
        except Exception:
            pass
        span = tnow - rs.get("t", tnow)
        ss = sum(n * span for t, n in km)
        usd = sum(cost.dollars(t, n * span) for t, n in km) if km else None
        machines = ", ".join("%d x %s" % (n, t) for t, n in km) or "?"
    return {"sessions_total": rs.get("n"), "sessions_done": len(ends), "sessions_running": len(starts) - len(ends),
            "calls": len(calls), "errors": sum(1 for c in calls if c.get("error")), "wait_s": wait,
            "usd": usd, "sandbox_s": ss, "machines": machines,
            "mismatch": sum(1 for c in calls if c.get("match") is False),
            "identical": sum(1 for c in calls if c.get("match") is True),
            "exit_mismatch": sum(1 for c in calls if not c.get("error") and c.get("exit_match") is False),
            "hows": hows, "dots": dots[-800:], "agents": agents, "elapsed_s": tnow - rs.get("t", tnow), "done": re_ is not None,
            "traces": rs.get("traces"), "think_scale": rs.get("think_scale"),
            "_out": {"%s#%s" % (c["session"], c["idx"]): (c.get("out_sha"), c.get("exit"), cost.wait_s(c), c.get("cmd"), c.get("tool")) for c in calls if not c.get("error")}}


def run_dir(run):
    if run and re.match(r"^[\w.-]+$", run) and os.path.isdir(os.path.join(R, "results", run)):
        return os.path.realpath(os.path.join(R, "results", run))
    return os.path.realpath(os.path.join(R, "results", "current"))


def state(run=None, at=None, live=True):
    d = run_dir(run)
    now = time.time()
    ks, ku = keeld_stats() if live else (None, None)
    b_at = at
    try:   # baseline recorded earlier (copied run / keel side replayed again): show it at the keel side's elapsed time, a fair live race
        rb, rk = load_rows(os.path.join(d, "calls-baseline.jsonl")), load_rows(os.path.join(d, "calls-keel.jsonl"))
        tb = next(r["t"] for r in rb if r.get("kind") == "run_start")
        tk = next(r["t"] for r in rk if r.get("kind") == "run_start")
        if tk - tb > 60 and b_at is None:
            ke = next((r["t"] for r in rk if r.get("kind") == "run_end"), None)
            b_at = (ke or now) - tk
    except Exception:
        pass
    b, k = side_state(d, "baseline", now, b_at), side_state(d, "keel", now, at)
    if b and k:
        bo, ko = b["_out"], k["_out"]
        common = [x for x in ko if x in bo]
        k["cross_compared"] = len(common)
        k["cross_mismatch"] = sum(1 for x in common if bo[x][:2] != ko[x][:2])
        k["common_base_wait_s"] = sum(bo[x][2] for x in common)
        k["common_keel_wait_s"] = sum(ko[x][2] for x in common)
        expl = bad = 0
        for x in common:
            if bo[x][:2] == ko[x][:2]:
                continue
            ck = (d, x, bo[x][0], ko[x][0])
            if ck not in _cls_cache:
                sess, idx = x.rsplit("#", 1)
                bb = {"session": sess, "idx": int(idx), "out_sha": bo[x][0], "tool": bo[x][4], "cmd": bo[x][3]}
                kk = {"session": sess, "idx": int(idx), "out_sha": ko[x][0], "tool": ko[x][4], "cmd": ko[x][3]}
                try:
                    _cls_cache[ck] = report.classify(d, bb, kk, [os.path.join(K, "workload", "blobs")])[0]
                except Exception as ex:
                    _cls_cache[ck] = "unexplained (%s)" % ex
            c = _cls_cache[ck]
            if c.startswith("unexplained") or c.startswith("TEST VERDICT"):
                bad += 1
            else:
                expl += 1
        k["cross_explained"], k["cross_bad"] = expl, bad
        for dt in k["dots"]:   # ring = keel's normalised output or exit differs from the baseline's for the same call
            if dt[6] in bo and dt[6] in ko:
                dt[3] = bo[dt[6]][:2] == ko[dt[6]][:2]
    for s in (b, k):
        if s:
            s.pop("_out", None)
    return {"run": os.path.basename(d), "now": now, "at": at, "baseline": b, "keel": k, "keeld": ks, "keeld_url": bool(ku)}


def span(d):
    m = 0
    for side in ("baseline", "keel"):
        p = os.path.join(d, "calls-%s.jsonl" % side)
        if os.path.exists(p):
            rows = load_rows(p)
            t0 = next((r["t"] for r in rows if r.get("kind") == "run_start"), None)
            if t0:
                m = max([m] + [(row_t(r) or t0) - t0 for r in rows])
    return m


def frames(run, n=150):
    d = run_dir(run)
    T = span(d)
    out = []
    for i in range(n + 1):
        s = state(run, T * i / n, live=False)
        for side in ("baseline", "keel"):
            if s.get(side):
                s[side]["dots"] = [x[:4] for x in s[side]["dots"]]
        out.append(s)
    tbl = os.path.join(d, "table.md")
    return {"run": os.path.basename(d), "span_s": T, "frames": out, "table": open(tbl).read() if os.path.exists(tbl) else ""}


def runs():
    res = os.path.join(R, "results")
    out = []
    for x in sorted(os.listdir(res)):
        p = os.path.join(res, x)
        if x != "current" and os.path.isdir(p) and os.path.exists(os.path.join(p, "calls-baseline.jsonl")):
            n = next((json.loads(l).get("n") for l in open(os.path.join(p, "calls-baseline.jsonl")) if l.strip()), None)
            out.append({"run": x, "n": n, "keel": os.path.exists(os.path.join(p, "calls-keel.jsonl")), "demo": x == demo_run()})
    return out


def demo_run():
    p = os.path.join(R, "state", "demo-run.txt")   # the run the page replays by default (best final N=100)
    return open(p).read().strip() if os.path.exists(p) else None


def claims_md():
    p = os.path.join(KEEL_DIR, "claims", "table.md")
    return open(p).read() if os.path.exists(p) else ""


def live_runs():
    """live/runs/<run>/<arm>-<mutant>/{result.json,calls.jsonl}: real Claude Code agents, keel arm vs plain arm (owner: live)."""
    base, out = os.path.join(KEEL_DIR, "live", "runs"), []
    if not os.path.isdir(base):
        return out
    for run in sorted(os.listdir(base), reverse=True):
        d = os.path.join(base, run)
        rows = {}
        for x in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if "-" not in x or not os.path.isdir(os.path.join(d, x)):
                continue
            arm, mut = x.split("-", 1)
            res, calls = {}, []
            try:
                res = json.load(open(os.path.join(d, x, "result.json")))
            except Exception:
                pass
            try:
                calls = [json.loads(l) for l in open(os.path.join(d, x, "calls.jsonl")) if l.strip()]
            except Exception:
                pass
            if not res and not calls:
                continue
            wait = sum((c.get("ms") or 0) for c in calls) / 1000.0
            rows.setdefault(mut, {})[arm] = "%s %s s wall, %d calls, %.0f s tool-wait" % (
                {True: "solved", False: "NOT solved"}.get(res.get("solved"), "running"), res.get("wall_s", "-"), len(calls), wait)
        if rows:
            lines = ["%-6s | %-48s | %s" % ("task", "keel arm", "plain arm")] + ["%-6s | %-48s | %s" % (m, v.get("keel", "-"), v.get("plain", "-")) for m, v in sorted(rows.items())]
            out.append({"run": run, "table": "\n".join(lines)})
    return out


def export_html(run):
    """Self-contained page: the recorded race as frames, plays offline (no server, no token)."""
    html = open(os.path.join(HERE, "index.html")).read()
    data = json.dumps(frames(run)).replace("</", "<\\/")
    sp = os.path.join(KEEL_DIR, "docs", "stack.svg")
    extra = "window.STACK=" + json.dumps(open(sp).read() if os.path.exists(sp) else "").replace("</", "<\\/") + ";window.CLAIMS=" + json.dumps(claims_md()).replace("</", "<\\/") + ";window.LIVE=" + json.dumps(live_runs()).replace("</", "<\\/") + ";"
    return html.replace("<script>", "<script>window.OFFLINE=" + data + ";" + extra + "</script><script>", 1)


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def authed(self):
        if self.headers.get("Authorization") == "Bearer " + TOKEN:
            return True
        c = self.headers.get("Cookie") or ""
        if ("keeltok=" + TOKEN) in c:
            return True
        q = self.path.split("?", 1)[1] if "?" in self.path else ""
        return ("token=" + TOKEN) in q

    def send(self, code, body, ctype, extra=None):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        if not self.authed():
            return self.send(401, "token required", "text/plain")
        if self.path.split("?")[0] == "/api/edit":
            try:
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
                if not keel_url():
                    raise ValueError("no keeld URL")
                j = edit.start(str(b["path"]).strip(), int(b["line"]), str(b["text"]), keel_url(), style=str(b.get("style") or "plain"),
                               suite=bool(b.get("suite")), custom=b.get("custom"))
                return self.send(200, json.dumps(j), "application/json")
            except Exception as ex:
                return self.send(400, json.dumps({"error": str(ex)[:300]}), "application/json")
        self.send(404, "no", "text/plain")

    def do_GET(self):
        if not self.authed():
            return self.send(401, "token required: /?token=...", "text/plain")
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            return self.send(200, open(os.path.join(HERE, "index.html"), "rb").read(), "text/html; charset=utf-8",
                             {"Set-Cookie": "keeltok=%s; Path=/; HttpOnly; SameSite=Strict" % TOKEN})
        q = {k_: v_[0] for k_, v_ in parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "").items()}
        if path == "/api/state":
            return self.send(200, json.dumps(state(q.get("run"), float(q["at"]) if q.get("at") else None)), "application/json")
        if path == "/api/runs":
            return self.send(200, json.dumps(runs()), "application/json")
        if path == "/api/frames":
            return self.send(200, json.dumps(frames(q.get("run"), int(q.get("n", 150)))), "application/json")
        if path == "/api/line":
            try:
                return self.send(200, json.dumps({"line": edit.line_of(q.get("path", ""), int(q.get("line", "0"))), "test_file": edit.test_for(q.get("path", ""))}), "application/json")
            except Exception as ex:
                return self.send(400, json.dumps({"error": str(ex)}), "application/json")
        if path.startswith("/api/edit/"):
            j = edit.JOBS.get(path.rsplit("/", 1)[1])
            return self.send(200 if j else 404, json.dumps(j or {"error": "no such job"}), "application/json")
        if path == "/export":
            return self.send(200, export_html(q.get("run")), "text/html; charset=utf-8",
                             {"Content-Disposition": "attachment; filename=keel-race-%s.html" % (q.get("run") or "current")})
        if path == "/api/stack.svg":
            p = os.path.join(KEEL_DIR, "docs", "stack.svg")
            return self.send(200, open(p, "rb").read() if os.path.exists(p) else b"", "image/svg+xml")
        if path == "/api/claims":
            return self.send(200, claims_md(), "text/plain; charset=utf-8")
        if path == "/api/live":
            return self.send(200, json.dumps(live_runs()), "application/json")
        if path == "/api/table":
            p = os.path.join(R, "results", "current", "table.md")
            return self.send(200, open(p).read() if os.path.exists(p) else "", "text/plain; charset=utf-8")
        self.send(404, "no", "text/plain")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8789)
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--export", help="write a self-contained offline replay page for this results/<run> to stdout and exit")
    a = ap.parse_args()
    if a.export:
        sys.stdout.write(export_html(a.export))
        sys.exit(0)
    s = ThreadingHTTPServer((a.host, a.port), H)
    s.daemon_threads = True
    print("dashboard on http://%s:%d/?token=<.keel-token>" % (a.host, a.port), flush=True)
    s.serve_forever()
