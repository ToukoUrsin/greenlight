#!/usr/bin/env python3
"""Byte-identity oracle for the eslint drop-in shim on the lint steps agents typed (rewrite/lint_steps.py output).
  python3 shim_oracle.py steps.json [workdir=/home/user/rwso] [workers=7] [states=base,dirty]   (on a keel-base sandbox)
Each (state, step) runs twice in its own mount namespace at the SAME path (/home/user/excalidraw = overlay over base, private
tmpfs /tmp): once with the real node_modules/.bin/eslint, once with the shim bound over it. Compared byte for byte: stdout,
stderr, the shell's exit, $? / PIPESTATUS after the step, and every file the step left in /tmp (agents' > /tmp/lint.log).
state dirty = every file named by any step gets 'var keelUnusedVar = 1;' appended (lint findings in exactly the files agents lint)."""
import concurrent.futures as cf, glob, hashlib, json, os, random, shutil, subprocess, sys, time
BASE = "/home/user/excalidraw"; H = "/home/user/rwlint"
W = sys.argv[2] if len(sys.argv) > 2 else "/home/user/rwso"; NW = int(sys.argv[3]) if len(sys.argv) > 3 else 7
STATES = (sys.argv[4] if len(sys.argv) > 4 else "base,dirty").split(",")
doc = json.load(open(sys.argv[1])); steps = doc["steps"]
PATHV = subprocess.check_output(["bash", "-lc", "echo $PATH"], text=True).strip()
USER = subprocess.check_output(["id", "-un"], text=True).strip()
INJECT = "\nvar keelUnusedVar = 1;\n"
os.makedirs(W + "/certs", exist_ok=True); os.chmod(W + "/certs", 0o1777)
def state_upper(state):
    d = W + "/state/" + state
    if os.path.isdir(d): return d
    os.makedirs(d)
    if state == "dirty":
        files = set()
        for s in steps:
            for a in s["args"]:
                if os.path.isfile(os.path.join(BASE, a)) and a.endswith((".ts", ".tsx", ".js")): files.add(os.path.normpath(a))
        for a in sorted(files):
            os.makedirs(os.path.dirname(d + "/" + a), exist_ok=True)
            open(d + "/" + a, "w").write(open(BASE + "/" + a).read() + INJECT)
    return d
NS = r'''set -e
mount -t overlay overlay -o lowerdir=$BASE,upperdir=$T/u,workdir=$T/w $BASE
if [ "$VAR" = shim ]; then mount --bind $H/eslint-shim $BASE/node_modules/.bin/eslint; fi
mount -t tmpfs tmpfs /tmp; chmod 1777 /tmp
cp $T/step.sh /tmp/keel-step.sh; chmod 644 /tmp/keel-step.sh   # same script path in both variants (bash prints it in its own error messages)
cd $BASE
set +e
sudo -u $U -H env -i HOME=/home/$U PATH="$P" CI=true KEEL_CERTS=$CERTS KEEL_STATS_DIR=$T/stats bash /tmp/keel-step.sh > $T/out 2> $T/err
echo $? > $T/rc
(cd /tmp && find . -maxdepth 1 -type f ! -name keel-step.sh | sort | while read f; do echo "== $f"; cat "$f"; done) > $T/files 2>/dev/null
exit 0
'''
def run(state, i, var):
    T = "%s/run/%s-%03d-%s" % (W, state, i, var)
    subprocess.run(["sudo", "rm", "-rf", T]); os.makedirs(T + "/w"); os.makedirs(T + "/stats"); os.chmod(T + "/stats", 0o1777)
    shutil.copytree(state_upper(state), T + "/u")
    open(T + "/step.sh", "w").write("cd %s\n%s\necho \"__rc=$? ps=${PIPESTATUS[*]}\"\n" % (BASE, steps[i]["step"]))
    env = dict(os.environ, BASE=BASE, T=T, VAR=var, H=H, U=USER, P=PATHV, CERTS=W + "/certs")
    t0 = time.time()
    p = subprocess.run(["sudo", "-E", "unshare", "-m", "--propagation", "private", "bash", "-c", NS], env=env, capture_output=True, text=True, timeout=1500)
    ms = round((time.time() - t0) * 1000)
    rd = lambda n: open(T + "/" + n, "rb").read() if os.path.exists(T + "/" + n) else b"<missing>"
    stats = []
    for f in sorted(glob.glob(T + "/stats/*.json")):
        try: stats.append(json.load(open(f)))
        except Exception: stats.append({"mode": "unreadable"})
    res = dict(ms=ms, rc=rd("rc").decode().strip(), out=rd("out"), err=rd("err"), files=rd("files"), ns_err=p.stderr[-300:] if p.returncode else "", stats=stats)
    subprocess.run(["sudo", "rm", "-rf", T + "/u", T + "/w"])
    return res
def task(state, i):
    if "$F" in steps[i]["step"]:
        return dict(state=state, i=i, step=steps[i]["step"], n=steps[i]["n"], skipped="uses a shell variable set earlier in the command line")
    real = run(state, i, "real"); shim = run(state, i, "shim"); shim2 = run(state, i, "shim")
    eq = all(real[k] == shim[k] for k in ("rc", "out", "err", "files")); eq2 = all(real[k] == shim2[k] for k in ("rc", "out", "err", "files"))
    sha = lambda b: hashlib.sha256(b).hexdigest()[:16]
    st = shim["stats"][-1] if shim["stats"] else {}
    rec = dict(state=state, i=i, step=steps[i]["step"], n=steps[i]["n"], launcher=steps[i]["launcher"], args=steps[i]["args"], equal=eq, equal_repeat=eq2,
               real_ms=real["ms"], shim_ms=shim["ms"], shim_repeat_ms=shim2["ms"], rc=real["rc"], out_bytes=len(real["out"]), err_bytes=len(real["err"]),
               files_bytes=len(real["files"]), out_sha=sha(real["out"]), shim_calls=len(shim["stats"]), mode=st.get("mode"), reason=st.get("reason"),
               repeat_mode=(shim2["stats"][-1].get("mode") if shim2["stats"] else None), ns_err=real["ns_err"] or shim["ns_err"])
    if not (eq and eq2):
        dd = "%s/diff/%s-%03d" % (W, state, i); os.makedirs(dd, exist_ok=True)
        for nm, r in (("real", real), ("shim", shim), ("shim2", shim2)):
            for k in ("out", "err", "files"): open("%s/%s.%s" % (dd, nm, k), "wb").write(r[k])
    return rec
if __name__ == "__main__":
    done = set()
    resf = W + "/results.jsonl"
    if os.path.exists(resf):
        for l in open(resf):
            r = json.loads(l); done.add((r["state"], r["i"]))
    for s in STATES: state_upper(s)   # build the states before the worker threads start (they copy them)
    todo = [(s, i) for s in STATES for i in range(len(steps)) if (s, i) not in done]
    random.Random(1).shuffle(todo)
    with cf.ThreadPoolExecutor(NW) as ex, open(resf, "a") as f:
        for fu in cf.as_completed([ex.submit(task, s, i) for s, i in todo]):
            try: r = fu.result()
            except Exception as e: r = dict(state="?", i=-1, error=repr(e)[:300])
            f.write(json.dumps(r) + "\n"); f.flush()
    print("done", len(todo))
