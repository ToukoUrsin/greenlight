#!/usr/bin/env python3
"""zbench.py: one test file per memory clone of the vitest zygote vs stock vitest. Runs ON the celld sandbox.
  python3 zbench.py build [mem_mib=3072] [vcpus=2]   image ~/fc/keel-guest-zyg.ext4 (must hold /zygote) -> template "zyg"
  python3 zbench.py stock                            stock full suite once (json reporter) = verdict baseline + wall time
  python3 zbench.py sample [n=12]                    per file: stock single-file wall vs clone e2e (thp, hugetlb), pages, RAM
  python3 zbench.py suite [conc=16] [backing=thp]    all test files as clones, conc at a time: wall, verdicts vs stock
  [ZCONC=8] python3 zbench.py mutants [backing=thp]  20 workload mutants x their test files: clone verdicts vs stock verdicts
Results: ~/keel/zyg/*.json. Stock runs use the sandbox's ~/excalidraw (mutants are written there and reverted)."""
import concurrent.futures as cf, http.client, json, os, statistics, subprocess, sys, threading, time
T = open(os.path.expanduser("~/.keel-token")).read().strip(); REPO = os.path.expanduser("~/excalidraw"); D = os.path.expanduser("~/keel/zyg"); os.makedirs(D, exist_ok=True)
TPL = os.environ.get("TPL", "zyg"); NOSTOCK = os.environ.get("ZNOSTOCK") == "1"; BACKINGS = os.environ.get("ZBACKINGS", "thp,hugetlb").split(",")
def call(method, path, body=None, timeout=900):
    c = http.client.HTTPConnection("127.0.0.1", 7070, timeout=timeout)
    c.request(method, path, json.dumps(body) if body is not None else None, {"Authorization": "Bearer " + T}); return json.loads(c.getresponse().read())
def avail(): return {l.split(":")[0]: int(l.split()[1]) for l in open("/proc/meminfo")}["MemAvailable"] / 1048576
def med(xs): xs = list(xs); return round(statistics.median(xs), 1) if xs else None
def clone(rel, backing=None, files=None):
    body = {"template": TPL, "message": json.dumps({"file": rel, "paths": list(files or {})}), "timeout": 600, "pool": False, "backing": backing}
    if files: body["files"] = files
    t = time.time(); r = call("POST", "/run", body); e = (time.time() - t) * 1e3
    line = [l for l in r.get("stdout", "").split("\n") if l.startswith("{")]
    z = json.loads(line[0]) if line else {"exit": None, "error": (r.get("error") or r.get("stdout", "")[-300:] + r.get("stderr", "")[-300:])}
    return {"file": rel, "e2e_ms": round(e, 1), "pages_dirtied": r.get("pages_dirtied"), "backing": r.get("backing"), "restore_ms": (r.get("timings") or {}).get("restore_ms"),
            "job_ms": (r.get("timings") or {}).get("job_ms"), "z": z}
def verdict_clone(z): return {"state": z.get("file_state"), "tests": {t[0].strip(): t[1] for t in z.get("tests", [])}}
def first_err(z, n=160):   # why a clone's test failed (a timeout under load is not a semantic difference)
    return [(t[3] or "")[:n] for t in z.get("tests", []) if t[1] == "failed"][:2]
def verdict_stock(tr):   # one entry of testResults of vitest's json reporter
    return {"state": {"passed": "pass", "failed": "fail"}.get(tr["status"], tr["status"]), "tests": {a["fullName"].strip(): a["status"] for a in tr["assertionResults"]}}
def same(a, b):
    if a["tests"] != b["tests"]: return False
    return a["state"] == b["state"] or (not a["tests"] and not b["tests"])
def diff(a, b):
    ks = sorted(set(a["tests"]) | set(b["tests"])); return [[k, a["tests"].get(k), b["tests"].get(k)] for k in ks if a["tests"].get(k) != b["tests"].get(k)][:8] + ([["<file state>", a["state"], b["state"]]] if a["state"] != b["state"] else [])
def stock_run(files, out):
    t = time.time(); p = subprocess.run(["npx", "vitest", "run", "--reporter=json", "--outputFile=" + out] + files, cwd=REPO, capture_output=True, text=True, env=dict(os.environ, CI="true"))
    w = time.time() - t
    try: j = json.load(open(out))
    except Exception: j = {"testResults": []}
    return w, p.returncode, {os.path.relpath(tr["name"], REPO): verdict_stock(tr) for tr in j["testResults"]}
def stock_full():
    f = D + "/stock-full.json"
    if not os.path.exists(f):
        w, rc, v = stock_run([], D + "/stock-full.raw.json"); json.dump({"wall_s": round(w, 1), "exit": rc, "files": v}, open(f, "w"))
    return json.load(open(f))

cmd = sys.argv[1] if len(sys.argv) > 1 else ""
if cmd == "build":
    mem = int(sys.argv[2]) if len(sys.argv) > 2 else 3072; vc = int(sys.argv[3]) if len(sys.argv) > 3 else 2
    env = os.environ.get("ZYG_ENV", "")
    r = call("POST", "/template", {"name": TPL, "image": os.path.expanduser("~/fc/keel-guest-zyg.ext4"), "mem_mib": mem, "vcpus": vc, "ready_timeout": 300, "settle_ms": 1500,
                                   "init": "cd /home/user/excalidraw && %s exec node --expose-gc /zygote/vitest_zygote.mjs" % env})
    print(json.dumps({k: r.get(k) for k in ("error", "mem_mib", "vcpus", "boot_ms", "ready_ms", "snapshot_ms", "init_output_tail")})[:1500])
    for i in range(90):
        if call("POST", "/run", {"template": TPL, "cmd": "true"}).get("backing") == "thp": break
        time.sleep(1)
elif cmd == "stock":
    s = stock_full(); print(json.dumps({"wall_s": s["wall_s"], "exit": s["exit"], "files": len(s["files"]), "tests": sum(len(v["tests"]) for v in s["files"].values())}))
elif cmd == "sample":
    s = stock_full(); files = sorted(s["files"]); n = int(sys.argv[2]) if len(sys.argv) > 2 else 12
    pick = [files[i * len(files) // n] for i in range(n)]; rows = []
    for rel in pick:
        if NOSTOCK: w, v = 0, {rel: s["files"][rel]}   # another host: no repo checkout there, verdicts compared with the Boat stock run
        else: w, rc, v = stock_run([rel], D + "/one.json")
        row = {"file": rel, "tests": len(s["files"][rel]["tests"]), "stock_single_file_ms": round(w * 1e3)}
        for b in BACKINGS:
            c = clone(rel, b); z = c["z"]
            row[b] = {"e2e_ms": c["e2e_ms"], "pages_dirtied": c["pages_dirtied"], "mb": round((c["pages_dirtied"] or 0) * 4 / 1024), "backing": c["backing"], "in_guest": z.get("timings"), "same_as_stock": same(verdict_clone(z), v.get(rel, {"state": None, "tests": {}}))}
        rows.append(row); print(json.dumps(row), flush=True)
    summ = {"n": n, "template": TPL, "all_same_as_stock": all(r[b]["same_as_stock"] for r in rows for b in BACKINGS), "stock_single_file_p50_ms": med(r["stock_single_file_ms"] for r in rows)} | {b: {"e2e_p50_ms": med(r[b]["e2e_ms"] for r in rows), "mb_p50": med(r[b]["mb"] for r in rows), "pages_p50": med(r[b]["pages_dirtied"] or 0 for r in rows), "in_guest_tests_ms_p50": med((r[b]["in_guest"] or {}).get("tests_ms") or 0 for r in rows), "in_guest_import_ms_p50": med((r[b]["in_guest"] or {}).get("import_ms") or 0 for r in rows)} for b in BACKINGS}
    summ["stock_sum_s"] = round(sum(r["stock_single_file_ms"] for r in rows) / 1e3, 1)
    for b in BACKINGS: summ[b + "_sum_s"] = round(sum(r[b]["e2e_ms"] for r in rows) / 1e3, 1)
    print("SUMMARY", json.dumps(summ)); json.dump({"rows": rows, "summary": summ}, open(os.environ.get("ZOUT") or D + "/sample%s.json" % ("" if TPL == "zyg" else "-" + TPL), "w"), indent=1)
elif cmd == "suite":
    s = stock_full(); files = sorted(s["files"]); conc = int(sys.argv[2]) if len(sys.argv) > 2 else 16; backing = sys.argv[3] if len(sys.argv) > 3 else "thp"
    base = avail(); low = [base]; stop = [False]
    def mem():
        while not stop[0]: low.append(avail()); time.sleep(0.1)
    th = threading.Thread(target=mem); th.start(); t = time.time()
    # longest first (by number of tests in the stock run) so the tail is short
    order = sorted(files, key=lambda f: -len(s["files"][f]["tests"]))
    with cf.ThreadPoolExecutor(conc) as ex: rs = list(ex.map(lambda f: clone(f, backing), order))
    wall = time.time() - t; stop[0] = True; th.join()
    bad = []
    for c in rs:
        a = verdict_clone(c["z"]); b = s["files"][c["file"]]
        if not same(a, b): bad.append({"file": c["file"], "diff [test, clone, stock]": diff(a, b), "clone_error": (c["z"].get("error") or "")[:300], "clone_test_errors": first_err(c["z"]), "timeouts": sum(1 for t in c["z"].get("tests", []) if t[1] == "failed" and "timed out" in (t[3] or "").lower()), "clone_failed": sum(1 for t in c["z"].get("tests", []) if t[1] == "failed"), "file_errors": [e[:300] for e in c["z"].get("file_errors", [])][:2], "mocked": c["z"].get("mocked")})
    out = {"files": len(rs), "conc": conc, "backing_asked": backing, "backings": {b: sum(1 for c in rs if c["backing"] == b) for b in set(c["backing"] for c in rs)}, "wall_s": round(wall, 1), "stock_full_suite_wall_s": s["wall_s"],
           "tests": sum(len(c["z"].get("tests", [])) for c in rs), "stock_tests": sum(len(v["tests"]) for v in s["files"].values()), "files_same_verdicts": len(rs) - len(bad), "files_different": len(bad), "files_different_only_by_timeouts": sum(1 for b in bad if b["clone_failed"] and b["timeouts"] == b["clone_failed"]),
           "failed_tests_in_clones": sum(b["clone_failed"] for b in bad), "of_which_timeouts": sum(b["timeouts"] for b in bad),
           "clone_e2e_p50_ms": med(c["e2e_ms"] for c in rs), "clone_e2e_max_ms": max(c["e2e_ms"] for c in rs), "pages_dirtied_p50": med(c["pages_dirtied"] or 0 for c in rs), "pages_dirtied_sum": sum(c["pages_dirtied"] or 0 for c in rs),
           "mb_per_clone_p50": med((c["pages_dirtied"] or 0) * 4 / 1024 for c in rs), "mb_per_clone_max": round(max((c["pages_dirtied"] or 0) for c in rs) * 4 / 1024), "peak_extra_ram_gb": round(base - min(low), 2),
           "in_guest_run_ms_sum": round(sum((c["z"].get("timings") or {}).get("run_ms", 0) for c in rs)), "in_guest_tests_ms_sum": round(sum((c["z"].get("timings") or {}).get("tests_ms", 0) for c in rs)),
           "in_guest_import_test_file_ms_sum": round(sum((c["z"].get("timings") or {}).get("import_ms") or 0 for c in rs)), "modules_loaded_in_clone_p50": med(c["z"].get("loaded_in_clone") or 0 for c in rs),
           "restore_ms_p50": med(c["restore_ms"] or 0 for c in rs), "cpu_count": os.cpu_count(),
           "different": bad}
    print(json.dumps({k: v for k, v in out.items() if k != "different"})); [print("DIFF", json.dumps(b)[:700]) for b in bad[:30]]
    json.dump({"summary": out, "rows": [{k: v for k, v in c.items() if k != "z"} | {"timings": c["z"].get("timings"), "exit": c["z"].get("exit"), "evicted": c["z"].get("evicted"), "loaded_in_clone": c["z"].get("loaded_in_clone"), "tests": len(c["z"].get("tests", []))} for c in rs]}, open(D + "/suite-%s-c%d.json" % (backing, conc), "w"), indent=1)
elif cmd == "mutants":
    M = json.load(open(os.path.expanduser("~/keel/mutants20.json"))); rows = []; walls = []; cwalls = []; ZCONC = int(os.environ.get("ZCONC", "8")); backing = sys.argv[2] if len(sys.argv) > 2 else "thp"
    for mid, m in sorted(M.items()):
        orig = {p: (open(os.path.join(REPO, p)).read() if os.path.exists(os.path.join(REPO, p)) else None) for p in m["files"]}
        try:
            for p, c in m["files"].items(): open(os.path.join(REPO, p), "w").write(c)
            w, rc, v = stock_run(m["tests_run"], D + "/mut.json")
        finally:
            for p, c in orig.items():
                if c is None: os.unlink(os.path.join(REPO, p))
                else: open(os.path.join(REPO, p), "w").write(c)
        walls.append(w); t = time.time()
        with cf.ThreadPoolExecutor(ZCONC) as ex: cs = list(ex.map(lambda f: clone(f, backing, m["files"]), m["tests_run"]))
        cwalls.append(time.time() - t)
        for c in cs:
            a = verdict_clone(c["z"]); b = v.get(c["file"], {"state": None, "tests": {}})
            rows.append({"mutant": mid, "file": c["file"], "same": same(a, b), "stock_failed": sum(1 for x in b["tests"].values() if x == "failed"), "clone_failed": sum(1 for x in a["tests"].values() if x == "failed"),
                         "clone_e2e_ms": c["e2e_ms"], "evicted": c["z"].get("evicted"), "setup_affected": c["z"].get("setup_affected"), "pages_dirtied": c["pages_dirtied"], "diff": diff(a, b) if not same(a, b) else None, "clone_test_errors": first_err(c["z"]) if not same(a, b) else None, "err": (c["z"].get("error") or "")[:200]})
        print(mid, "stock %.1f s for %d files | clones %.1f s | same %d/%d" % (w, len(m["tests_run"]), cwalls[-1], sum(1 for r in rows[-len(cs):] if r["same"]), len(cs)), flush=True)
    summ = {"mutants": len(M), "clones_at_a_time": ZCONC, "backing": backing, "pairs": len(rows), "same": sum(1 for r in rows if r["same"]), "pairs_where_stock_fails": sum(1 for r in rows if r["stock_failed"]), "pairs_where_clone_fails": sum(1 for r in rows if r["clone_failed"]),
            "stock_wall_s_sum": round(sum(walls), 1), "clone_wall_s_sum": round(sum(cwalls), 1), "clone_e2e_p50_ms": med(r["clone_e2e_ms"] for r in rows),
            "evicted_modules_p50": med(r["evicted"] or 0 for r in rows), "pages_dirtied_p50": med(r["pages_dirtied"] or 0 for r in rows)}
    print("SUMMARY", json.dumps(summ)); [print("DIFF", json.dumps(r)[:600]) for r in rows if not r["same"]][:20]
    json.dump({"summary": summ, "rows": rows}, open(D + "/mutants-%s%s.json" % (backing, "" if ZCONC == 8 else "-c%d" % ZCONC), "w"), indent=1)
else: print(__doc__)
