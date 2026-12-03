#!/bin/bash
# Runs ON the Boat sandbox (resume/setup.sh puts it at ~/res/src). Reproduces every number in status/res.md.
#   bash ~/res/src/measure.sh short     lua make, prettier, tsc: cold / traced / record(+checkpoints) / verify
#   bash ~/res/src/measure.sh long      vitest subset (1 worker) and the typecheck && prettier && vitest pipeline
#   bash ~/res/src/measure.sh shm       WAVE 2: keeltrace recordings on tmpfs, untraced resume: the status table (parts: shm-vt3 ...)
#   bash ~/res/src/measure.sh shm-w1    wave 1: strace recordings with checkpoints on tmpfs
#   bash ~/res/src/measure.sh lint      eslint (slow under strace: reported as a negative result)
# Output: ~/res/w/m-*.json|txt (one JSON per line). Timings are wall seconds inside 2-vCPU/4-GB microVMs.
cd ~/res
K="python3 src/keelres.py"; V="python3 src/verify.py"
VT="pnpm test:app --watch=false --maxWorkers=1 --no-file-parallelism packages/math packages/common packages/element packages/utils packages/excalidraw/actions packages/excalidraw/components"
PIPE="pnpm test:typecheck && pnpm test:other && $VT"
VT3="pnpm test:app --watch=false --maxWorkers=1 --no-file-parallelism packages/math packages/common packages/element packages/utils packages/excalidraw/actions"
tool() {  # id cwd interval budget filter srckind n cmd...
  id=$1; cwd=$2; iv=$3; bud=$4; filt=$5; kind=$6; n=$7; shift 7
  $K cold --cwd $cwd --cmd "$*" > w/m-$id-cold.json 2> w/m-$id.err                       # untraced, no dirty tracking
  $K run $id-nock --no-ck --cwd $cwd --cmd "$*" > w/m-$id-traced.json 2>> w/m-$id.err    # strace only
  rm -rf w/r/$id-nock
  $K run $id --flat --interval $iv --budget $bud --cwd $cwd --cmd "$*" > w/m-$id-rec.json 2>> w/m-$id.err
  $K setcold $id $(python3 -c "import json;print(json.load(open('w/m-$id-cold.json'))['wall_s'])")   # break-even needs the cold time
  $K plan $id --filter "$filt" > w/m-$id-plan.txt; $K plan $id --weak --filter "$filt" >> w/m-$id-plan.txt
  $V $id --n $n --par 2 --filter "$filt" --src-kind $kind > w/m-$id-verify-strict.txt 2>> w/m-$id.err
  $V $id --n $n --par 2 --filter "$filt" --src-kind $kind --weak > w/m-$id-verify-weak.txt 2>> w/m-$id.err
}
FT='\.test\.tsx?$'
wall() { python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['wall_s'])" $1; }
xc() {   # id run-args...   the same command once under BOTH tracers (no checkpoints): what keeltrace misses -> supp.json
  [ -e w/r/$1 ] || $K run $1 --tracer both --no-ck "${@:2}" > w/$1.json 2> w/$1.err
}
ver() {  # outfile verify-args...   skipped with NOVERIFY=1 (record now, verify later)
  o=$1; shift; [ -n "$NOVERIFY" ] || $V "$@" > $o 2> ${o%.txt}.err
}
rec() {  # id interval cold_s strace_id run-args...   record with keeltrace on tmpfs, set cold time, cross-check, move to disk
  id=$1; iv=$2; cold=$3; xc=$4; shift 4
  if [ -z "$REUSE" ] || [ ! -f w/r/$id/manifest.json ]; then
    $K run $id --shm --interval $iv --budget 0 "$@" > w/rec-$id.json 2> w/rec-$id.err
  fi
  $K setcold $id $cold
  [ -f w/r/$xc/touches.json ] && $K supp $id $xc > w/supp-$id.json
  [ -L w/r/$id ] && $K persist $id > w/persist-$id.json
  return 0
}
case "$1" in
  short)
    tool lua /home/user/lua 0.5 0.2 '\.[ch]$' harmless 8 make
    tool prettier /home/user/excalidraw 1 0.15 '\.(json|md|scss|css|yml|html)$' harmless 6 pnpm test:other
    tool tsc /home/user/excalidraw 4 0.15 '\.tsx?$' typeerror 4 pnpm test:typecheck ;;
  long)
    # vitest opens every test file up front (environment pragma scan), so strict and weak-stat both collapse to the
    # start for test-file edits; --rule vitest-env is the declared prescan rule that recovers the gain (see keelres.py)
    # vt3: the same vitest command without packages/excalidraw/components. Those UI tests have 5 s timeouts that fire while
    # recording (3 s pauses + slow guest), so vt2 and pipe recordings contain failures a cold run does not: they are the
    # measured "does not hold" case; vt3 is the timing-insensitive one.
    $K cold --cmd "$VT3" > w/cold-vt3.json 2> w/rec-vt3.err &
    $K run vt3 --flat --interval 5 --budget 0 --cmd "$VT3" > w/rec-vt3.json 2>> w/rec-vt3.err
    wait
    $K plan vt3 --filter '\.test\.tsx?$' > w/plan-vt3.txt; $K plan vt3 --weak --rule vitest-env --filter '\.test\.tsx?$' >> w/plan-vt3.txt
    $V vt3 --n 6 --par 3 --weak --rule vitest-env --min-fraction 0.2 --filter '\.test\.tsx?$' > w/ver-vt3-rule.txt 2>> w/rec-vt3.err
    $K cold --cmd "$VT" > w/m-vt-cold.json 2> w/m-vt.err &
    $K run vt2 --flat --interval 6 --budget 0 --cmd "$VT" > w/m-vt-rec.json 2>> w/m-vt.err
    wait
    F='\.test\.tsx?$'
    $K plan vt2 --filter "$F" > w/m-vt-plan.txt; $K plan vt2 --weak --filter "$F" >> w/m-vt-plan.txt; $K plan vt2 --weak --rule vitest-env --filter "$F" >> w/m-vt-plan.txt
    $V vt2 --n 6 --par 3 --weak --rule vitest-env --min-fraction 0.2 --filter "$F" > w/m-vt-verify-rule.txt 2>> w/m-vt.err
    $V vt2 --n 3 --par 3 --weak --filter "$F" > w/m-vt-verify-weak.txt 2>> w/m-vt.err
    $K run pipe --flat --interval 4 --budget 0.15 --cmd "$PIPE" > w/m-pipe-rec.json 2> w/m-pipe.err
    $K plan pipe > w/m-pipe-plan.txt; $K plan pipe --weak --filter "$F" >> w/m-pipe-plan.txt
    $V pipe --n 5 --par 3 --weak --filter '\.test\.tsx?$|\.snap$|locales/.*\.json$|\.md$' > w/m-pipe-verify-weak.txt 2>> w/m-pipe.err ;;
  shm)
    # WAVE 2 (the status table). Recording = keeltrace (guest/keeltrace.c, LD_PRELOAD first-touch aggregator, no strace),
    # Diff checkpoints on host tmpfs, then moved to disk. Resume = flat checkpoint (built once per checkpoint, shared),
    # tracer switched off before thaw. Stat rule = strict (any touch of the edited path), exception --rule vitest-env.
    # Run one part with: measure.sh shm-vt3 | shm-lint | shm-small | shm-vt2 | shm-full | shm-pipe.  REUSE=1 keeps recordings.
    for s in shm-small shm-vt3 shm-lint shm-vt2 shm-full shm-pipe; do bash "$0" $s; done ;;
  shm-small)
    xc xc-prettier --cmd 'pnpm test:other'
    rec prettier-p 0.5 6.34 xc-prettier --cmd 'pnpm test:other'
    ver w/ver-prettier-p.txt prettier-p --n 10 --par 2 --filter '\.(json|md|scss|css|yml|html)$'
    rec lua-p 0.5 5.09 - --cwd /home/user/lua --cmd make
    ver w/ver-lua-p.txt lua-p --n 10 --par 2 --filter '\.[ch]$' ;;
  shm-vt3)
    xc xc-vt3 --cmd "$VT3"
    $K cold --cmd "$VT3" > w/cold-vt3p.json 2> /dev/null
    rec vt3p 3 $(wall w/cold-vt3p.json) xc-vt3 --cmd "$VT3"
    $K plan vt3p --rule vitest-env --filter "$FT" > w/plan-vt3p.txt; $K plan vt3p --filter '\.tsx?$' >> w/plan-vt3p.txt
    ver w/ver-vt3p.txt vt3p --n 10 --par 2 --rule vitest-env --min-fraction 0.2 --filter "$FT" ;;
  shm-lint)
    # eslint: strace alone took 148-183 s for an 84 s job and never finished with checkpoints in wave 1
    xc xc-lint --cmd 'pnpm test:code'
    rec lint-p 8 84.3 xc-lint --cmd 'pnpm test:code'
    $K plan lint-p --filter '\.tsx?$' > w/plan-lint-p.txt
    ver w/ver-lint-p.txt lint-p --n 4 --par 2 --filter '\.tsx?$' --src-kind syntaxerror ;;
  shm-vt2)
    xc xc-vt2 --cmd "$VT"
    rec vt2p 6 85.0 xc-vt2 --cmd "$VT"
    $K plan vt2p --rule vitest-env --filter "$FT" > w/plan-vt2p.txt
    ver w/ver-vt2p.txt vt2p --n 10 --par 2 --rule vitest-env --min-fraction 0.2 --filter "$FT" ;;
  shm-full)
    # the demo: the whole Excalidraw vitest suite (161 files, 3018 tests), default config. xc-vtfull = the same command under both tracers.
    xc xc-vtfull --cmd 'pnpm test:app --watch=false'
    rec vtfull-p 10 331.2 xc-vtfull --cmd 'pnpm test:app --watch=false'
    $K plan vtfull-p --rule vitest-env --filter "$FT" > w/plan-vtfull-p.txt; $K plan vtfull-p --filter '\.tsx?$' >> w/plan-vtfull-p.txt
    $K plan vtfull-p --filter '\.tsx?$' --list | grep -v '\.test\.' | tail -40 > w/plan-vtfull-p-src.txt
    ver w/ver-vtfull-p.txt vtfull-p --n 6 --par 3 --rule vitest-env --min-fraction 0.2 --filter "$FT" ;;
  shm-pipe)
    # typecheck && prettier && vitest(51 files), answered stage by stage; 10 edited test files, each against the cold pipeline
    ver w/ver-pipe-p.txt vt2p --seq tsc,prettier-p,vt2p --n 10 --par 2 --rule vitest-env --filter "$FT" --tag=-pipe ;;
  shm-w1)
    # WAVE 1 (strace recordings, kept for comparison). Same recordings with Diff snapshots written to host tmpfs (--shm): pauses 23-200 ms instead of 0.3-3 s.
    # These are the numbers in the status table. Needs ~16 GB in /dev/shm; keelres.py persist ID moves one to disk.
    $K run prettier --shm --interval 0.5 --budget 0 --cmd 'pnpm test:other' > w/s-prettier-rec.json 2> w/s-prettier.err; $K setcold prettier 6.34
    F='\.(json|md|scss|css|yml|html)$'
    $K plan prettier --filter "$F" > w/s-prettier-plan.txt
    $V prettier --n 6 --par 2 --filter "$F" > w/s-prettier-verify-strict.txt 2>> w/s-prettier.err
    $V prettier --n 6 --par 2 --filter "$F" --weak > w/s-prettier-verify-weak.txt 2>> w/s-prettier.err
    $K run lua-s --shm --interval 0.5 --budget 0 --cwd /home/user/lua --cmd make > w/s-lua-rec.json 2> w/s-lua.err; $K setcold lua-s 5.09
    $K plan lua-s --filter '\.[ch]$' > w/s-lua-plan.txt
    $V lua-s --n 8 --par 2 --filter '\.[ch]$' > w/s-lua-verify-strict.txt 2>> w/s-lua.err
    $V lua-s --n 8 --par 2 --filter '\.[ch]$' --weak > w/s-lua-verify-weak.txt 2>> w/s-lua.err
    F='\.test\.tsx?$'
    $K run vt3-nock --no-ck --cmd "$VT3" > w/m-vt3-traced.json 2> w/m-vt3-traced.err        # control: strace alone
    $K run vt3s --shm --interval 5 --budget 0 --cmd "$VT3" > w/rec-vt3s.json 2> w/rec-vt3s.err; $K setcold vt3s 41.05
    $K plan vt3s --weak --rule vitest-env --filter "$F" > w/plan-vt3s.txt
    ver w/ver-vt3s-rule.txt vt3s --n 6 --par 2 --weak --rule vitest-env --min-fraction 0.2 --filter "$F"
    $K run vt2s --shm --interval 12 --budget 0 --cmd "$VT" > w/rec-vt2s.json 2> w/rec-vt2s.err; $K setcold vt2s 85.0
    $K plan vt2s --weak --rule vitest-env --filter "$F" > w/plan-vt2s.txt
    ver w/ver-vt2s-rule.txt vt2s --n 6 --par 2 --weak --rule vitest-env --min-fraction 0.2 --filter "$F"
    # the pipeline, stage by stage (needs the tsc recording from 'short'): edit one test file, compare with the cold pipeline
    P=/$(cd sq && find home/user/excalidraw/packages -name vector.test.ts | head -1); E=/tmp/keel-seq-edit.ts
    { cat sq$P; printf '\nit("keel injected failure", () => {\n  expect("resumed").toBe("cold");\n});\n'; } > $E
    $K cold --cmd "$PIPE" --edit $P=$E --out w/seq-cold > w/seq-cold.json 2> w/seq-cold.err &
    $K rerun-seq tsc,prettier,vt2s --weak --rule vitest-env --edit $P=$E --out w/seq-res > w/seq-res.json 2> w/seq-res.err
    wait ;;
  lint)
    tool lint /home/user/excalidraw 10 0.15 '\.tsx?$' syntaxerror 4 pnpm test:code ;;
  *) echo "usage: measure.sh short|long|shm|lint"; exit 2 ;;
esac
echo "DONE $1 $(date -u +%T)" >> w/m-done
