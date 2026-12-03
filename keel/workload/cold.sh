#!/bin/bash
# Cold wall times of the heavy calls on a fresh sandbox. Run on the sandbox: bash cold.sh [runs]
# Output: ~/cold/results.tsv (cmd, run, seconds, exit) + logs + vitest json per run.
cd ~/excalidraw
RUNS=${1:-2}
mkdir -p ~/cold; : > ~/cold/results.tsv
t() { # name, cmd
  local name=$1; shift
  for r in $(seq 1 $RUNS); do
    sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null 2>&1 || true
    local s=$(date +%s.%N)
    bash -c "$*" > ~/cold/$name.$r.log 2>&1; local ex=$?
    local e=$(date +%s.%N)
    printf "%s\t%s\t%.2f\t%s\n" "$name" $r $(echo "$e - $s" | bc) $ex >> ~/cold/results.tsv
  done
}
t typecheck "pnpm test:typecheck"
t test_app "pnpm test:app --watch=false --reporter=default --reporter=json --outputFile=\$HOME/cold/vitest.\$(date +%s%N).json"
t test_code "pnpm test:code"
t test_other "pnpm test:other"
t install_noop "pnpm install --frozen-lockfile"
t install_relink "rm -rf node_modules packages/*/node_modules excalidraw-app/node_modules examples/*/node_modules && pnpm install --frozen-lockfile"
cat ~/cold/results.tsv
