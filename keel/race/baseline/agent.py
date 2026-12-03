#!/usr/bin/env python3
"""In-sandbox half of the baseline executor (runs inside each per-agent Boat sandbox).

Usage:
  agent.py exec <b64(gzip(json))> | agent.py exec @/path/payload.json.gz
  agent.py prep            # stamp + file manifest + warm disk (first read of a fork is lazy)
  agent.py reset           # back to base commit, remove files created since prep
  agent.py cpu             # whole-VM cpu seconds burned (/proc/stat, non-idle)
Payload: {"cmd","cwd","timeout_s","writes":{path:b64},"deletes":[path],"restores":[path]}
Prints one line: RACE_RESULT:<b64(gzip(json))> with exit, stdout, stderr, ms (command only,
measured here, inside the sandbox), apply_ms, cpu_s (rusage of the command's process tree).
"""
import base64, gzip, json, os, resource, subprocess, sys, time

REPO = os.path.expanduser("~/excalidraw")
BASE = "548eff0c3dedbee7a1839f66940098e65d9446a2"
STATE = os.path.expanduser("~/race")


def vm_cpu_s():
    with open("/proc/stat") as f:
        p = f.readline().split()[1:]
    v = [int(x) for x in p]
    busy = sum(v) - v[3] - v[4]  # minus idle, iowait
    return busy / os.sysconf("SC_CLK_TCK")


def out(obj):
    print("RACE_RESULT:" + base64.b64encode(gzip.compress(json.dumps(obj).encode())).decode())


def do_exec(arg):
    raw = open(arg[1:], "rb").read() if arg.startswith("@") else base64.b64decode(arg)
    p = json.loads(gzip.decompress(raw))
    t0 = time.monotonic()
    restores = [x for x in p.get("restores", []) if x]
    if restores:
        subprocess.run(["git", "checkout", "-q", BASE, "--"] + restores, cwd=REPO,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for path in p.get("deletes", []):
        try:
            os.unlink(os.path.join(REPO, path))
        except FileNotFoundError:
            pass
    for path, b in p.get("writes", {}).items():
        fp = os.path.join(REPO, path)
        os.makedirs(os.path.dirname(fp), exist_ok=True)
        with open(fp, "wb") as f:
            f.write(base64.b64decode(b))
    apply_ms = (time.monotonic() - t0) * 1000
    cwd = os.path.join(REPO, p.get("cwd") or ".")
    r0 = resource.getrusage(resource.RUSAGE_CHILDREN)
    t1 = time.monotonic()
    timed_out = False
    try:
        cp = subprocess.run(["bash", "-lc", p["cmd"]], cwd=cwd, capture_output=True,
                            timeout=p.get("timeout_s", 600), env={**os.environ, "CI": "true"})
        code, so, se = cp.returncode, cp.stdout, cp.stderr
    except subprocess.TimeoutExpired as e:
        timed_out, code, so, se = True, 124, e.stdout or b"", e.stderr or b""
    ms = (time.monotonic() - t1) * 1000
    r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu = (r1.ru_utime - r0.ru_utime) + (r1.ru_stime - r0.ru_stime)
    out({"exit": code, "stdout": so.decode("utf-8", "replace"), "stderr": se.decode("utf-8", "replace"),
         "ms": round(ms, 1), "apply_ms": round(apply_ms, 1), "cpu_s": round(cpu, 3), "timed_out": timed_out,
         "vm_cpu_s": vm_cpu_s()})


def prep():
    os.makedirs(STATE, exist_ok=True)
    t0 = time.monotonic()
    # corepack/pnpm first-use download and lazy fork disk: pay them here, not in the race (favours baseline)
    subprocess.run("cd ~/excalidraw && pnpm -v && tar cf - node_modules packages excalidraw-app 2>/dev/null | cat > /dev/null",
                   shell=True, executable="/bin/bash", capture_output=True)
    subprocess.run("cd ~/excalidraw && find . -path ./.git -prune -o -type f -print | sort > ~/race/manifest.txt && touch ~/race/stamp",
                   shell=True, executable="/bin/bash")
    out({"prep_ms": round((time.monotonic() - t0) * 1000), "vm_cpu_s": vm_cpu_s()})


def reset():
    t0 = time.monotonic()
    # argv form: a shell whose own command line contains the pattern would be killed by pkill
    subprocess.run(["pkill", "-u", "user", "-f", "vitest|tsc|eslint|prettier"], capture_output=True)
    subprocess.run(["git", "checkout", "-q", "-f", BASE], cwd=REPO, capture_output=True)
    subprocess.run(["git", "clean", "-fdq"], cwd=REPO, capture_output=True)
    dirty = subprocess.run(["git", "status", "--porcelain"], cwd=REPO, capture_output=True, text=True).stdout.strip()
    removed, removed_list = 0, []
    man = set(open(os.path.join(STATE, "manifest.txt")).read().split("\n"))
    newer = subprocess.run("cd ~/excalidraw && find . -path ./.git -prune -o -type f -newer ~/race/stamp -print",
                           shell=True, executable="/bin/bash", capture_output=True, text=True).stdout.split("\n")
    for f in newer:
        if f and f not in man:
            try:
                os.unlink(os.path.join(REPO, f)); removed += 1; removed_list.append(f)
            except OSError:
                pass
    out({"reset_ms": round((time.monotonic() - t0) * 1000), "removed_new_files": removed, "removed": removed_list[:20],
         "clean": dirty == "", "dirty": dirty[:300], "vm_cpu_s": vm_cpu_s()})


if __name__ == "__main__":
    c = sys.argv[1]
    if c == "exec":
        do_exec(sys.argv[2])
    elif c == "prep":
        prep()
    elif c == "reset":
        reset()
    elif c == "cpu":
        out({"vm_cpu_s": vm_cpu_s()})
