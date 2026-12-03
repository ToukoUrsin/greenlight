# keel race micro-20261203T130034Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 88 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 10/10, keel 2/10

### Calls finished on both sides (170): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 170 (0) | 170 (0) |
| **total tool-wait s** | **2867.1** | **2095.8** |
| raw client wall s (incl. transport) | 2936.0 | 2107.1 |
| transport s = client wall - server ms (excluded above, both sides) | 68.9 | 11.2 |
| identical to recorded output / compared | 80 / 170 (mismatch 90) | 80 / 170 (mismatch 90) |
| same exit code | 168 / 170 | 168 / 170 |
| served how | cold 170 | cold 7, dedupe 1, memo 64, memo-state 12, traced 86 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.14 / 1.31 (2) |
| lint p50 / p95 s (n) | 3.37 / 107.55 (10) | 6.61 / 283.31 (10) |
| other p50 / p95 s (n) | 0.01 / 0.04 (107) | 0.01 / 0.22 (107) |
| test p50 / p95 s (n) | 10.66 / 191.90 (43) | 0.28 / 136.14 (43) |
| typecheck p50 / p95 s (n) | 13.16 / 39.52 (8) | 44.22 / 97.23 (8) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 170 (0) |
| **total tool-wait s** | **4561.5** | **2095.8** |
| raw client wall s (incl. transport) | 4652.2 | 2107.1 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 11.2 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 80 / 170 (mismatch 90) |
| same exit code | 208 / 210 | 168 / 170 |
| served how | cold 210 | cold 7, dedupe 1, memo 64, memo-state 12, traced 86 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | - |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.14 / 1.31 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 6.61 / 283.31 (10) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.01 / 0.22 (107) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 0.28 / 136.14 (43) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 44.22 / 97.23 (8) |

### Excluding the 64 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 106 (0) | 106 (0) |
| **total tool-wait s** | **2756.9** | **2094.7** |
| raw client wall s (incl. transport) | 2804.9 | 2102.0 |
| transport s = client wall - server ms (excluded above, both sides) | 48.0 | 7.3 |
| identical to recorded output / compared | 44 / 106 (mismatch 62) | 42 / 106 (mismatch 64) |
| same exit code | 106 / 106 | 106 / 106 |
| served how | cold 106 | cold 7, dedupe 1, memo-state 12, traced 86 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.14 / 1.31 (2) |
| lint p50 / p95 s (n) | 3.37 / 107.55 (10) | 6.61 / 283.31 (10) |
| other p50 / p95 s (n) | 0.01 / 0.03 (55) | 0.04 / 0.26 (55) |
| test p50 / p95 s (n) | 17.83 / 191.90 (32) | 19.23 / 136.14 (32) |
| typecheck p50 / p95 s (n) | 13.16 / 39.52 (7) | 44.22 / 97.23 (7) |

### keel vs baseline on the same calls

normalised output identical: **138 / 170**, same exit code: 170 / 170

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 19 | s001 #1 `ls -la && cat package.json \| head -80 && (git stat`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 7 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| unexplained | 2 | s502 #8 `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log ` line 1: baseline `tsc exit 0` / keel `$ tsc` |
| TEST VERDICT differs | 1 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|` FAIL only on baseline -; only on keel ['export > exports SVG at the export scale <D>']; summary ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **159 / 170**; unexplained or verdict-changing differences: **3**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 2 | 1.7 | 2.5 | 1.44x **keel loses** |
| lint | 10 | 258.9 | 495.3 | 1.91x **keel loses** |
| other | 107 | 2.0 | 5.8 | 2.83x **keel loses** |
| test | 43 | 2488.8 | 1299.4 | 0.52x |
| typecheck | 8 | 115.7 | 293.0 | 2.53x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 7 | 340.1 | 814.5 |
| dedupe | 1 | 162.3 | 136.1 |
| memo | 64 | 110.2 | 1.1 |
| memo-state | 12 | 1789.6 | 0.5 |
| traced | 86 | 464.9 | 1143.6 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | traced | 2 | 1.7 | 2.5 | +0.7 **loss** |
| lint | cold | 2 | 163.6 | 342.7 | +179.1 **loss** |
| lint | traced | 8 | 95.3 | 152.5 | +57.2 **loss** |
| other | memo | 52 | 0.8 | 0.1 | -0.8 |
| other | traced | 55 | 1.2 | 5.7 | +4.5 **loss** |
| test | cold | 1 | 112.9 | 274.3 | +161.4 **loss** |
| test | dedupe | 1 | 162.3 | 136.1 | -26.2 |
| test | memo | 11 | 109.3 | 1.0 | -108.3 |
| test | memo-state | 11 | 1778.3 | 0.5 | -1777.8 |
| test | traced | 19 | 325.9 | 887.4 | +561.4 **loss** |
| typecheck | cold | 4 | 63.5 | 197.4 | +133.9 **loss** |
| typecheck | memo | 1 | 0.0 | 0.0 | -0.0 |
| typecheck | memo-state | 1 | 11.3 | 0.0 | -11.3 |
| typecheck | traced | 2 | 40.8 | 95.5 | +54.7 **loss** |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s504#17 | test | traced | 156.0 | 331.8 | 61.0 | 270.8 | `cd .; timeout 600000 npx vitest run --reporter=dot --no-colo` |
| s016#8 | lint | cold | 107.5 | 283.3 | 56.6 | 226.7 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s003#3 | test | cold | 112.9 | 274.3 | 66.0 | 208.3 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s001#7 | typecheck | cold | 39.5 | 97.2 | 20.7 | 76.5 | `(pnpm test:typecheck > /tmp/tc.log 2>&1; echo "typecheck exi` |
| s006#16 | test | traced | 9.8 | 63.8 | 15.5 | 48.2 | `timeout 900 node_modules/.bin/vitest run packages/excalidraw` |
| s012#12 | test | traced | 5.4 | 57.2 | 10.8 | 46.5 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s002#10 | test | traced | 6.7 | 55.2 | 12.7 | 42.5 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s504#4 | test | traced | 1.7 | 44.3 | 3.1 | 41.2 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s004#17 | test | traced | 8.0 | 49.6 | 12.3 | 37.3 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s016#7 | typecheck | traced | 13.2 | 49.2 | 34.7 | 14.5 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |

### Fair accounting

(a) tool-wait per agent session, the 2 sessions finished on both sides: baseline mean 405 s (median 405) vs keel mean 336 s (median 336)

| session | baseline s | keel s |
|---|---|---|
| s004 | 528 | 282 |
| s016 | 283 | 391 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 1 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 2238 (think 142) |
| sandbox-seconds, as replayed | 4693 | 394 |
| $ as replayed | $0.0469 | $0.0079 |
| sandbox-seconds, real think time | 5132 | 408 |
| $ with real think time | $0.0513 | $0.0082 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 1 x large (8 vCPU) / CPU-bound ESTIMATE at equal $ (x 8/27 vCPU; not measured) | 2867 | 2096 / 621 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 2991.5 |
| CPU-s of the tool processes (rusage) | 13366.5 | 1769.1 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
