#!/bin/bash
# resume/verify.sh [ID ...]   for each recorded run: resumed output == cold output with the same edit?
# Executes both sides for every (command, edited file) pair; prints one summary line + one line per pair.
# Results land on the sandbox in ~/res/w/r/ID/verify-<mode>.jsonl and are copied to resume/out/.
# Recorded ids (resume/measure.sh shm records them): wave 2 = keeltrace recordings, untraced resumed tail:
#   lua-p prettier-p lint-p vt3p (vitest, 33 logic test files) vt2p (51 files incl. UI components) vtfull-p (all 161 files);
#   pipe = "typecheck && prettier && vitest(51)" answered stage by stage from tsc, prettier-p, vt2p.
# Wave 1 = strace recordings (lua-s prettier tsc vt3s vt2s). Stat rule: strict; vitest ids add --rule vitest-env.
. "$(dirname "$0")/lib.sh"
ids="${@:-lua-p prettier-p vt3p vt2p}"
mkdir -p "$HERE/out"
for id in $ids; do
  modes=("")
  case $id in
    tsc) extra="--src-kind typeerror --n 4";;
    prettier*) extra="--n 6 --filter '\\.(json|md|scss|css|yml|html)\$'";;
    lua*) extra="--n 8 --filter '\\.[ch]\$'";;
    lint*) extra="--n 4 --src-kind syntaxerror --filter '\\.tsx?\$'";;
    vt*s) extra="--n 6 --min-fraction 0.2 --filter '\\.test\\.tsx?\$'"; modes=("--weak --rule vitest-env");;
    pipe) id=vt2p; extra="--seq tsc,prettier-p,vt2p --n 10 --par 2 --filter '\\.test\\.tsx?\$' --tag=-pipe"; modes=("--rule vitest-env");;
    vt*) extra="--n ${N:-10} --par 2 --min-fraction 0.2 --filter '\\.test\\.tsx?\$'"; modes=("--rule vitest-env");;
    *) extra="--n 6";;
  esac
  for mode in "${modes[@]}"; do
    tag=$(echo "$mode" | tr -d ' -')
    bx "cd ~/res && python3 src/verify.py $id $extra $mode" | tee "$HERE/out/verify-$id-${tag:-strict}.txt"
  done
done
