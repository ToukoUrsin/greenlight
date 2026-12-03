#!/usr/bin/env python3
"""Per-agent sandbox pool for the baseline (Boat parallel-agents recipe: one sandbox per agent).

  pool.py create N [--type default]   fork N sandboxes from saved snapshot keel-base (paced, <=24 starts/min), install agent, prep
  pool.py install                      (re)install agent.py + prep on every pool sandbox
  pool.py reset                        reset every checkout to base (reuse between runs, no new starts)
  pool.py cpu                          print whole-VM cpu seconds per sandbox (JSON)
  pool.py delete                       delete all pool sandboxes
Pool file: race/state/pool.json
"""
import base64, gzip, json, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
KEEL = os.path.dirname(os.path.dirname(HERE))
POOL = os.environ.get("RACE_POOL", os.path.join(KEEL, "race", "state", "pool.json"))
BOAT = "/home/ubuntu/.ascii/bin/boat"


def boat(args, timeout=900):
    return subprocess.run([BOAT, "--no-update"] + args, cwd="/tmp", capture_output=True, text=True, timeout=timeout)


def parse_boat_json(text):
    """boat exec --json: one object (timeout<=600) or JSONL frames (timeout>600 / streaming)."""
    lines = [l for l in text.strip().split("\n") if l.strip()]
    out, err, meta = [], [], {}
    for l in lines:
        try:
            j = json.loads(l)
        except Exception:
            continue
        if "stdout" in j and isinstance(j.get("stdout"), str):
            out.append(j["stdout"]); err.append(j.get("stderr") or ""); meta = j
        elif j.get("type") == "stdout":
            out.append(j.get("data", ""))
        elif j.get("type") == "stderr":
            err.append(j.get("data", ""))
        elif j.get("type") == "exit":
            meta = j
    return "".join(out), "".join(err), meta


def find_result(stdout):
    for line in stdout.split("\n"):
        if line.startswith("RACE_RESULT:"):
            return json.loads(gzip.decompress(base64.b64decode(line[12:])))
    return None


def agent_call(sid, sub, timeout=600):
    r = boat(["exec", sid, "--timeout", str(timeout), "--json", "--", "bash", "-lc", "python3 ~/race/agent.py " + sub], timeout + 60)
    so, se, meta = parse_boat_json(r.stdout)
    res = find_result(so)
    return res if res is not None else {"error": (so[-300:] + se[-300:] + r.stderr[-300:])}


def install(sid, prep=True):
    src = base64.b64encode(open(os.path.join(HERE, "agent.py"), "rb").read()).decode()
    boat(["exec", sid, "--timeout", "60", "--json", "--", "bash", "-lc",
          "mkdir -p ~/race && echo %s | base64 -d > ~/race/agent.py" % src])
    return agent_call(sid, "prep") if prep else {"pushed": True}


def load():
    return json.load(open(POOL)) if os.path.exists(POOL) else {"type": "default", "sandboxes": []}


def save(p):
    os.makedirs(os.path.dirname(POOL), exist_ok=True)
    json.dump(p, open(POOL, "w"), indent=1)


def create(n, typ):
    p = load()
    p["type"] = typ
    have = len(p["sandboxes"])
    lock = __import__("threading").Lock()

    def one(i):
        t0 = time.time()
        r = boat(["new", "--no-env", "--from", "keel-base", "--type", typ, "--ttl", "14400", "--name", "race-b%02d" % i, "--json"], 300)
        sid = None
        for line in r.stdout.strip().split("\n"):
            try:
                j = json.loads(line)
                sid = sid or j.get("id")
            except Exception:
                pass
        if not sid or r.returncode != 0:
            print("create failed:", r.stdout[-300:], r.stderr[-300:], file=sys.stderr, flush=True)
            return
        with lock:
            p["sandboxes"].append({"id": sid, "name": "race-b%02d" % i, "created": t0, "ready_s": round(time.time() - t0, 2)})
            save(p)
        print("created", sid, "in %.1fs" % (time.time() - t0), flush=True)

    # starts are paced (2.2 s apart = 27/min, under Boat's 30/min); readiness waits overlap
    ths = []
    for i in range(have, have + n):
        t = __import__("threading").Thread(target=one, args=(i,))
        t.start()
        ths.append(t)
        time.sleep(float(os.environ.get("POOL_PACE_S", "2.2")))
    for t in ths:
        t.join()
    with ThreadPoolExecutor(16) as ex:
        res = list(ex.map(install, [s["id"] for s in p["sandboxes"][have:]]))
    for s, r in zip(p["sandboxes"][have:], res):
        s["prep"] = r
        print(s["id"], r, flush=True)
    save(p)


def each(fn):
    p = load()
    with ThreadPoolExecutor(16) as ex:
        return dict(zip([s["id"] for s in p["sandboxes"]], ex.map(fn, [s["id"] for s in p["sandboxes"]])))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "create":
        typ = sys.argv[sys.argv.index("--type") + 1] if "--type" in sys.argv else "default"
        create(int(sys.argv[2]), typ)
    elif cmd == "push":   # update agent.py only, keep the prep manifest/stamp
        print(json.dumps(each(lambda s: install(s, prep=False))))
    elif cmd == "install":
        print(json.dumps(each(install), indent=1))
    elif cmd == "reset":
        print(json.dumps(each(lambda s: agent_call(s, "reset"))))
    elif cmd == "cpu":
        print(json.dumps(each(lambda s: agent_call(s, "cpu"))))
    elif cmd == "delete":   # delete [--keep K]: delete every pool sandbox after the first K (default 0)
        p = load()
        keep = int(sys.argv[sys.argv.index("--keep") + 1]) if "--keep" in sys.argv else 0
        for s in p["sandboxes"][keep:]:
            if s["name"].startswith("race-"):
                print(s["id"], boat(["delete", s["id"], "--yes"]).returncode, flush=True)
        p["sandboxes"] = p["sandboxes"][:keep]
        save(p)
