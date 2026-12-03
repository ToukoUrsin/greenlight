# presenter lane: pick the least busy ComfyUI on this machine (one per GPU, ports 8188+i). Runs ON arctic-talk1/2.
# python3 pick.py --peek   -> "LOAD PORT" (no claim)      python3 pick.py --claim -> "LOAD PORT" and a 90 s claim on that port
import fcntl, glob, json, os, subprocess, sys, time, urllib.request
D = "/workspace/talk/claims"; os.makedirs(D, exist_ok=True)
n = int(subprocess.run(["nvidia-smi", "-L"], capture_output=True, text=True).stdout.count("GPU "))
with open(D + "/.lock", "w") as lk:
    fcntl.flock(lk, fcntl.LOCK_EX)
    best = None
    for i in range(n):
        p = 8188 + i
        try:
            q = json.loads(urllib.request.urlopen("http://127.0.0.1:%d/queue" % p, timeout=3).read())
            load = len(q.get("queue_running", [])) + len(q.get("queue_pending", []))
        except Exception:
            continue
        now = time.time()
        for f in glob.glob("%s/%d_*" % (D, p)):
            if now - os.path.getmtime(f) > 90: os.remove(f)
            else: load += 1
        if best is None or load < best[0]: best = (load, p)
    if best is None: print("999 0"); sys.exit(0)
    if "--claim" in sys.argv: open("%s/%d_%d_%d" % (D, best[1], os.getpid(), int(time.time() * 1000)), "w").close()
    print("%d %d" % best)
