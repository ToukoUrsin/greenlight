#!/usr/bin/env python3
"""Differential oracle worker: for each mutant, run the real ESLint command and keel-lint (twice: first
with whatever certificates exist, then again so changed files are served from certificates and rendered
natively) in the same workspace and compare stdout, stderr and exit code byte for byte."""
import json, os, shutil, subprocess, sys, time

pristine, work, mutdir, outdir, binp, manifest, certs, wid, nworkers = sys.argv[1:10]
wid, nworkers = int(wid), int(nworkers)
ARGV = ["--max-warnings=0", "--ext", ".js,.ts,.tsx", "."]
os.makedirs(outdir, exist_ok=True)
env_base = dict(os.environ)
for k in ("FORCE_COLOR", "KEEL_STATS"): env_base.pop(k, None)

# ESLINTD=<path to eslintd.cjs>: keep one warm ESLint per worker for the whole corpus, so the oracle also proves that
# state carried from one mutant to the next (plugin caches) never changes an answer.
daemon = None; SOCK = None
if os.environ.get("ESLINTD"):
    SOCK = "/tmp/rw-eslintd-oracle-%d.sock" % wid
    if os.path.exists(SOCK): os.unlink(SOCK)
    daemon = subprocess.Popen(["node", os.environ["ESLINTD"], SOCK], cwd=work, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env_base)
    for _ in range(300):
        if os.path.exists(SOCK): break
        time.sleep(0.1)

def run(cmd, env=None):
    t = time.time()
    p = subprocess.run(cmd, cwd=work, capture_output=True, env=env or env_base)
    return p.stdout, p.stderr, p.returncode, int((time.time() - t) * 1000)

def apply(files):
    for rel, content in files.items():
        p = os.path.join(work, rel)
        if os.path.lexists(p): os.unlink(p)
        if content is not None:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf8") as f: f.write(content)

def revert(files):
    for rel in files:
        p = os.path.join(work, rel); src = os.path.join(pristine, rel)
        if os.path.lexists(p): os.unlink(p)
        if os.path.exists(src): shutil.copyfile(src, p)  # (hard links cannot cross the bind mount)

def mine(statsf, argv=None, certdir=None):
    env = dict(env_base, KEEL_MANIFEST=manifest, KEEL_CERTS=certdir or certs, KEEL_STATS=statsf)
    if SOCK: env["KEEL_ESLINTD"] = SOCK
    if os.path.exists(statsf): os.unlink(statsf)
    o, e, c, ms = run([binp, "eslint"] + (argv or ARGV), env)
    try: st = json.load(open(statsf))
    except Exception: st = {}
    return o, e, c, ms, st

names = sorted(n for n in os.listdir(mutdir) if n.endswith(".json") and not n.startswith("_"))
mine_names = [n for i, n in enumerate(names) if i % nworkers == wid]
if os.environ.get("ONLY_CACHED"):  # re-check pass: only mutants whose real answer is already cached
    mine_names = [n for n in mine_names if os.path.exists(os.path.join(os.path.dirname(outdir.rstrip("/")), "real-cache", n[:-5], "meta.json"))]
res = open(os.path.join(outdir, f"results.{wid}.jsonl"), "a")
done = set()
try:
    for l in open(os.path.join(outdir, f"results.{wid}.jsonl")): done.add(json.loads(l)["id"])
except Exception: pass
for n in mine_names:
    m = json.load(open(os.path.join(mutdir, n)))
    if m["id"] in done: continue
    apply(m["files"])
    try:
        # the real command's answer is cached per mutant, so a fixed keel-lint can be re-checked in seconds
        cdir = os.path.join(os.path.dirname(outdir.rstrip("/")), "real-cache", m["id"])
        if os.path.exists(os.path.join(cdir, "meta.json")):
            meta = json.load(open(os.path.join(cdir, "meta.json")))
            ro = open(os.path.join(cdir, "out"), "rb").read(); re_ = open(os.path.join(cdir, "err"), "rb").read(); rc = meta["exit"]; rms = meta["ms"]
        else:
            ro, re_, rc, rms = run(["node_modules/.bin/eslint"] + ARGV)
            os.makedirs(cdir, exist_ok=True)
            open(os.path.join(cdir, "out"), "wb").write(ro); open(os.path.join(cdir, "err"), "wb").write(re_)
            json.dump({"exit": rc, "ms": rms}, open(os.path.join(cdir, "meta.json"), "w"))
        rec = {"id": m["id"], "kind": m["kind"], "nfiles": len(m["files"]), "real_exit": rc, "real_ms": rms,
               "real_problem_lines": sum(1 for l in ro.decode("utf8", "replace").split("\n") if l.startswith("  ") and ("  error  " in l or "  warning  " in l)),
               "rules": sorted(set(l.rsplit("  ", 1)[-1] for l in ro.decode("utf8", "replace").split("\n") if l.startswith("  ") and ("  error  " in l or "  warning  " in l)))}
        for tag in ("a", "b"):
            o, e, c, ms, st = mine(os.path.join(outdir, f"stats.{wid}.json"))
            agree = (o == ro and e == re_ and c == rc)
            rec[tag] = {"agree": agree, "ms": ms, "mode": st.get("mode"), "reason": st.get("reason"), "fallback_files": st.get("fallback_files"),
                        "cert_hits": st.get("cert_hits"), "fast_base": st.get("fast_base"), "targets": st.get("targets"),
                        "tainted": st.get("fallback_tainted_unchanged"), "ms_native": st.get("ms_native"), "nocycle_skipped": st.get("nocycle_skipped", False),
                        "via": st.get("eslint_via"), "ms_eslint": st.get("ms_eslint")}
            if not agree:
                d = os.path.join(outdir, "disagree", m["id"] + "." + tag); os.makedirs(d, exist_ok=True)
                for name, data in (("real.out", ro), ("real.err", re_), ("mine.out", o), ("mine.err", e)):
                    open(os.path.join(d, name), "wb").write(data)
                open(os.path.join(d, "codes"), "w").write(f"real={rc} mine={c}\n{json.dumps(st)}\n")
        # agents also lint one file or one directory: same check for those invocations (fresh certificate dir,
        # so the first is a real first call and the second a certificate hit)
        if os.environ.get("SUBSET") and names.index(n) % int(os.environ["SUBSET"]) == 0 and len(m["files"]) == 1 and not m["kind"].startswith("tree:"):
            f = list(m["files"])[0]
            sub = {}
            for label, argv in (("file", ["--max-warnings=0", "--ext", ".js,.ts,.tsx", f]), ("file_noflags", [f]), ("dir", ["--max-warnings=0", "--ext", ".js,.ts,.tsx", os.path.dirname(f)])):
                ro2, re2, rc2, rms2 = run(["node_modules/.bin/eslint"] + argv)
                cd = os.path.join(outdir, "subcerts", m["id"] + "." + label)
                r1 = mine(os.path.join(outdir, f"stats.{wid}.json"), argv, cd); r2 = mine(os.path.join(outdir, f"stats.{wid}.json"), argv, cd)
                ok = all((x[0], x[1], x[2]) == (ro2, re2, rc2) for x in (r1, r2))
                sub[label] = {"agree": ok, "real_ms": rms2, "first_ms": r1[3], "repeat_ms": r2[3], "via": r1[4].get("eslint_via"), "mode_first": r1[4].get("mode"), "mode_repeat": r2[4].get("mode"), "reason": r1[4].get("reason")}
                if not ok:
                    d = os.path.join(outdir, "disagree", m["id"] + ".sub." + label); os.makedirs(d, exist_ok=True)
                    for name, data in (("real.out", ro2), ("real.err", re2), ("mine1.out", r1[0]), ("mine1.err", r1[1]), ("mine2.out", r2[0]), ("mine2.err", r2[1])):
                        open(os.path.join(d, name), "wb").write(data)
                    open(os.path.join(d, "codes"), "w").write(f"real={rc2} mine={r1[2]},{r2[2]} argv={argv}\n")
            rec["sub"] = sub
        res.write(json.dumps(rec) + "\n"); res.flush()
    finally:
        revert(m["files"])
if daemon: daemon.kill()
