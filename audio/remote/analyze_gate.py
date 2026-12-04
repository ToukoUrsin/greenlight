import fcntl, os, sys, time, subprocess
# gate (night factory, 4 Dec 2026): at most ALLIN1_SLOTS analyses at once on this machine; 89 at once on 30 CPU cores took over 20 minutes each.
# A caller that finds no free slot within ALLIN1_WAIT_S seconds gets exit 75 and falls back to its fast analysis.
K = int(os.environ.get("ALLIN1_SLOTS", "5")); W = int(os.environ.get("ALLIN1_WAIT_S", "240")); t0 = time.time()
while True:
    for i in range(K):
        f = open("/tmp/allin1-slot-%d" % i, "w")
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            f.close(); continue
        env = dict(os.environ, OMP_NUM_THREADS="6", MKL_NUM_THREADS="6")
        sys.exit(subprocess.call(["timeout", "420", sys.executable, "/workspace/audio/analyze_real.py"] + sys.argv[1:], env=env))
    if time.time() - t0 > W:
        sys.stderr.write("ALLIN1 queue full after %d s\n" % W); sys.exit(75)
    time.sleep(1)
