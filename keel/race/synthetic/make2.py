#!/usr/bin/env python3
"""10 synthetic 'fix a bug' sessions (README trace format) shaped like a coding agent's loop, for when real traces
(workload/traces) are not there yet. Not results. Each session: look around, run the relevant test file, edit the
source (a harmless appended export), re-run the test, typecheck, lint + prettier the file, git diff.
Think gaps are typical agent model times (6-20 s). out_sha is null (no recording)."""
import hashlib, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = "/bulk2/runs/arctichack/src/excalidraw"
PAIRS = json.loads(sys.argv[1])
OUT = os.path.join(HERE, "traces2")
os.makedirs(OUT, exist_ok=True)
os.makedirs(os.path.join(HERE, "blobs"), exist_ok=True)
for i, (src, test, sym) in enumerate(PAIRS):
    body = open(os.path.join(REPO, src), "rb").read() + b"\nexport const __raceSyntheticFix%d = %d;\n" % (i, i)
    sha = hashlib.sha256(body).hexdigest()
    open(os.path.join(HERE, "blobs", sha), "wb").write(body)
    X = lambda cmd: {"kind": "exec", "cmd": cmd, "cwd": ".", "ms": None, "exit": None, "out_sha": None}
    ev = [{"kind": "meta", "session": "fix%02d" % i, "mutant": None, "base": "548eff0c3dedbee7a1839f66940098e65d9446a2", "model": "synthetic-v2"},
          {"kind": "think", "ms": 6000}, X("git status --short"),
          {"kind": "think", "ms": 4000}, X("grep -rn %s packages --include=*.ts -l | head -20" % sym),
          {"kind": "read", "path": src}, X("sed -n 1,80p " + src),
          {"kind": "think", "ms": 8000}, X("pnpm test:app --watch=false " + test),
          {"kind": "think", "ms": 20000}, {"kind": "write", "path": src, "sha": sha},
          X("pnpm test:app --watch=false " + test),
          {"kind": "think", "ms": 6000}, X("pnpm test:typecheck"),
          {"kind": "think", "ms": 5000}, X("pnpm exec eslint --max-warnings=0 " + src),
          X("pnpm exec prettier --list-different " + src),
          {"kind": "think", "ms": 4000}, X("git diff --stat")]
    with open(os.path.join(OUT, "fix%02d.jsonl" % i), "w") as o:
        for e in ev:
            o.write(json.dumps(e) + "\n")
print("wrote", len(PAIRS), "traces to", OUT)
