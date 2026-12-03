#!/usr/bin/env python3
"""5 synthetic traces (README format) for developing the race before real ones exist in workload/traces.
Not results: run.sh refuses them unless RACE_SYNTHETIC=1. out_sha is null (no recorded output)."""
import hashlib, json, os
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = "/bulk2/runs/arctichack/src/excalidraw"
files = ["packages/math/src/point.ts", "packages/math/src/vector.ts", "packages/math/src/range.ts",
         "packages/math/src/angle.ts", "packages/math/src/line.ts"]
os.makedirs(os.path.join(HERE, "traces"), exist_ok=True)
os.makedirs(os.path.join(HERE, "blobs"), exist_ok=True)
for i, f in enumerate(files):
    src = open(os.path.join(REPO, f), "rb").read() + b"\nexport const __raceSynthetic%d = %d;\n" % (i, i)
    sha = hashlib.sha256(src).hexdigest()
    open(os.path.join(HERE, "blobs", sha), "wb").write(src)
    ev = [{"kind": "meta", "session": "syn%02d" % i, "mutant": None, "base": "548eff0c3dedbee7a1839f66940098e65d9446a2", "model": "synthetic"},
          {"kind": "think", "ms": 3000}, {"kind": "read", "path": f},
          {"kind": "exec", "cmd": "git status --short", "cwd": ".", "ms": None, "exit": 0, "out_sha": None},
          {"kind": "exec", "cmd": "pnpm test:typecheck", "cwd": ".", "ms": None, "exit": 0, "out_sha": None},
          {"kind": "think", "ms": 5000}, {"kind": "write", "path": f, "sha": sha},
          {"kind": "exec", "cmd": "pnpm exec vitest run packages/math --watch=false", "cwd": ".", "ms": None, "exit": 0, "out_sha": None},
          {"kind": "exec", "cmd": "pnpm exec eslint --max-warnings=0 " + f, "cwd": ".", "ms": None, "exit": 0, "out_sha": None},
          {"kind": "think", "ms": 2000},
          {"kind": "exec", "cmd": "pnpm test:typecheck", "cwd": ".", "ms": None, "exit": 0, "out_sha": None}]
    with open(os.path.join(HERE, "traces", "syn%02d.jsonl" % i), "w") as o:
        for e in ev:
            o.write(json.dumps(e) + "\n")
print("wrote", len(files), "synthetic traces")
