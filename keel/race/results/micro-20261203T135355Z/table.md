# keel race micro-20261203T135355Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 1571 entries (emptied before the run).

Sessions finished: baseline 10/10, keel 10/10

### Calls finished on both sides (210): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **1254.4** |
| raw client wall s (incl. transport) | 4652.2 | 1273.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 19.5 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 98 / 210 (mismatch 112) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 159, warm-proc 51 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 0.79 / 0.79 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.92 / 1.51 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 0.92 / 36.83 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.04 / 0.19 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 3.06 / 69.61 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 2.18 / 13.59 (12) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **1254.4** |
| raw client wall s (incl. transport) | 4652.2 | 1273.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 19.5 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 98 / 210 (mismatch 112) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 159, warm-proc 51 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 0.79 / 0.79 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.92 / 1.51 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 0.92 / 36.83 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.04 / 0.19 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 3.06 / 69.61 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 2.18 / 13.59 (12) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **172 / 210**, same exit code: 210 / 210

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 21 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 10 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|`  |
| TEST VERDICT differs | 4 | s003 #3 `timeout 900 npx vitest run 2>&1 \| tail -150` FAIL only on baseline ['packages/excalidraw/components/Stats/stats.test.tsx > stats for a non-generic element > image element']; only on keel ['packages/excalidraw/tests/stickyNotes.test.tsx > sticky notes > Stats > keeps the base height on a width edit and scales the ceiling on a group edit']; summary ['Tests  10 failed \| 2960 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  10 failed \| 2960 passed \| 47 skipped \| 1 todo (3018)'] |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **195 / 210**; unexplained or verdict-changing differences: **4**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 1 | 166.8 | 0.8 | 0.00x |
| install | 2 | 1.7 | 2.4 | 1.42x **keel loses** |
| lint | 16 | 481.7 | 242.8 | 0.50x |
| other | 124 | 58.5 | 181.5 | 3.10x **keel loses** |
| test | 55 | 3676.3 | 767.3 | 0.21x |
| typecheck | 12 | 176.5 | 59.6 | 0.34x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 159 | 1151.7 | 999.9 |
| warm-proc | 51 | 3409.8 | 254.5 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | warm-proc | 1 | 166.8 | 0.8 | -166.1 |
| install | cold | 2 | 1.7 | 2.4 | +0.7 **loss** |
| lint | cold | 15 | 374.1 | 241.9 | -132.2 |
| lint | warm-proc | 1 | 107.5 | 0.8 | -106.7 |
| other | cold | 124 | 58.5 | 181.5 | +123.0 **loss** |
| test | cold | 14 | 664.4 | 531.5 | -132.9 |
| test | warm-proc | 41 | 3011.9 | 235.8 | -2776.1 |
| typecheck | cold | 4 | 53.0 | 42.5 | -10.4 |
| typecheck | warm-proc | 8 | 123.5 | 17.1 | -106.4 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s002#23 | other | cold | 22.4 | 161.4 | 37.1 | 124.3 | `for i in 1 2 3; do timeout 600 pnpm exec vitest --run packag` |
| s002#20 | test | cold | 3.8 | 76.3 | 11.4 | 64.9 | `sed -i 's/API.getElements()/window.h.elements/; s/API.getApp` |
| s502#16 | lint | cold | 121.0 | 188.3 | 124.5 | 63.8 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s002#21 | test | cold | 17.8 | 55.6 | 31.2 | 24.4 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s502#7 | test | cold | 17.8 | 34.5 | 24.6 | 10.0 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s003#7 | test | warm-proc | 7.2 | 9.4 | - | - | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s002#11 | test | warm-proc | 7.0 | 8.9 | - | - | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s016#9 | lint | cold | 1.6 | 2.7 | 2.7 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s004#41 | typecheck | warm-proc | 0.0 | 1.0 | - | - | `cd /bulk2/runs/arctichack/wl && diff -rq base/packages ws/s0` |
| s502#14 | install | cold | 0.6 | 1.5 | 1.5 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |

### Fair accounting

(a) tool-wait per agent session, the 10 sessions finished on both sides: baseline mean 456 s (median 462) vs keel mean 125 s (median 74)

| session | baseline s | keel s |
|---|---|---|
| s001 | 722 | 21 |
| s002 | 594 | 340 |
| s003 | 501 | 25 |
| s004 | 528 | 145 |
| s006 | 356 | 164 |
| s008 | 429 | 25 |
| s012 | 383 | 47 |
| s016 | 283 | 60 |
| s502 | 270 | 340 |
| s504 | 496 | 87 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 20 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 1785 (think 530) |
| sandbox-seconds, as replayed | 4693 | 6895 |
| $ as replayed | $0.0469 | $0.1379 |
| sandbox-seconds, real think time | 5132 | 8507 |
| $ with real think time | $0.0513 | $0.1701 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.0456 (4562 s) | $0.0193 (964 s) |
| run span s (first call to last session end) | 729 | 345 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 83; baseline s for those; keel s | - | 0; 0 s; 0 s |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 20 x large (160 vCPU) / CPU-bound ESTIMATE at equal $ (x 160/27 vCPU; not measured) | 4562 | 1254 / 7434 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 3307.8 |
| CPU-s of the tool processes (rusage) | 13366.5 | 3312.8 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
