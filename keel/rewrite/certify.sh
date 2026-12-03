#!/bin/bash
# Build the base certificate (manifest.json) from one real ESLint run on the pinned base commit.
# Usage: certify.sh [repo-root] [out-dir]     (run on a keel-base sandbox, ~60 s)
set -euo pipefail
REPO=${1:-/home/user/excalidraw}
OUT=${2:-/home/user/rw}
BIN=${KEEL_LINT:-$OUT/target/release/keel-lint}
cd "$REPO"
set +e
node_modules/.bin/eslint --max-warnings=0 --ext .js,.ts,.tsx -f json . > "$OUT/base.json" 2> "$OUT/base.err"
echo "base eslint exit=$?"
set -e
# ESLint plugins print per-file noise on stderr (jsx-ast-utils). Attribute it file by file, or refuse.
python3 - "$REPO" "$OUT" <<'PY'
import json, subprocess, sys, os
repo, out = sys.argv[1], sys.argv[2]
full = open(os.path.join(out, "base.err")).read()
tail = "ESLint found too many warnings (maximum: 0).\n"
if full.endswith(tail): full = full[:-len(tail)]
res = json.load(open(os.path.join(out, "base.json")))
noise = {}
if full:
    cands = []
    for r in res:
        p = r["filePath"]
        try: s = open(p, encoding="utf8", errors="replace").read()
        except OSError: continue
        if "import.meta" in s and p.endswith((".tsx", ".js")): cands.append(p)
    for p in cands:
        e = subprocess.run(["node_modules/.bin/eslint", "--max-warnings=0", "--ext", ".js,.ts,.tsx", "-f", "json", p], cwd=repo, capture_output=True, text=True).stderr
        if e.endswith(tail): e = e[:-len(tail)]
        if e: noise[os.path.relpath(p, repo)] = e
    joined = "".join(noise.get(os.path.relpath(r["filePath"], repo), "") for r in res)
    if joined != full:
        print("certify: cannot attribute ESLint stderr noise to files; refusing to certify", file=sys.stderr); sys.exit(3)
json.dump(noise, open(os.path.join(out, "noise.json"), "w"))
print("stderr noise attributed to", len(noise), "file(s):", list(noise))
PY
"$BIN" certify --root "$REPO" --eslint-json "$OUT/base.json" --noise-json "$OUT/noise.json" --out "$OUT/manifest.json"
"$BIN" graph --manifest "$OUT/manifest.json"
