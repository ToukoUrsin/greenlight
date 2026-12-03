# keel race micro-20261203T124719Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 15 entries (emptied before the run).

Sessions finished: baseline 10/10, keel 0/10

### Calls finished on both sides (90): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 90 (0) | 90 (0) |
| **total tool-wait s** | **1372.7** | **1742.0** |
| raw client wall s (incl. transport) | 1407.3 | 1749.7 |
| transport s = client wall - server ms (excluded above, both sides) | 34.6 | 7.7 |
| identical to recorded output / compared | 40 / 90 (mismatch 50) | 42 / 90 (mismatch 48) |
| same exit code | 88 / 90 | 88 / 90 |
| served how | cold 90 | cold 7, traced 83 |
| lint p50 / p95 s (n) | 2.94 / 2.94 (1) | 2.99 / 2.99 (1) |
| other p50 / p95 s (n) | 0.01 / 0.04 (63) | 0.02 / 0.05 (63) |
| test p50 / p95 s (n) | 12.74 / 191.90 (23) | 11.78 / 344.69 (23) |
| typecheck p50 / p95 s (n) | 11.32 / 27.64 (3) | 12.32 / 23.86 (3) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 90 (0) |
| **total tool-wait s** | **4561.5** | **1742.0** |
| raw client wall s (incl. transport) | 4652.2 | 1749.7 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 7.7 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 42 / 90 (mismatch 48) |
| same exit code | 208 / 210 | 88 / 90 |
| served how | cold 210 | cold 7, traced 83 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | - |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | - |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 2.99 / 2.99 (1) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.02 / 0.05 (63) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 11.78 / 344.69 (23) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 12.32 / 23.86 (3) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **73 / 90**, same exit code: 90 / 90

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 11 | s001 #1 `ls -la && cat package.json \| head -80 && (git stat`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 3 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| TEST VERDICT differs | 1 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|` FAIL only on baseline -; only on keel ['export > exports SVG at the export scale <D>']; summary ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **86 / 90**; unexplained or verdict-changing differences: **1**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| lint | 1 | 2.9 | 3.0 | 1.02x **keel loses** |
| other | 63 | 1.0 | 1.6 | 1.58x **keel loses** |
| test | 23 | 1329.8 | 1701.2 | 1.28x **keel loses** |
| typecheck | 3 | 39.0 | 36.2 | 0.93x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 7 | 969.5 | 1287.1 |
| traced | 83 | 403.2 | 454.9 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| lint | traced | 1 | 2.9 | 3.0 | +0.0 |
| other | traced | 63 | 1.0 | 1.6 | +0.6 **loss** |
| test | cold | 6 | 958.2 | 1274.8 | +316.6 **loss** |
| test | traced | 17 | 371.6 | 426.4 | +54.8 **loss** |
| typecheck | cold | 1 | 11.3 | 12.3 | +1.0 **loss** |
| typecheck | traced | 2 | 27.7 | 23.9 | -3.8 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s006#3 | test | cold | 132.4 | 405.1 | 60.7 | 344.3 | `timeout 900 node_modules/.bin/vitest run 2>&1 \| tail -150` |
| s003#3 | test | cold | 112.9 | 344.7 | 73.4 | 271.3 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s004#1 | test | traced | 191.9 | 271.6 | 62.2 | 209.4 | `ls && cat package.json \| head -60 && (pnpm test:update --run` |
| s008#3 | test | cold | 189.4 | 209.2 | 51.5 | 157.7 | `timeout 580000 npx vitest run --watch=false 2>&1 \| tail -150` |
| s002#2 | test | cold | 151.4 | 157.8 | 53.0 | 104.8 | `grep -E '"(test[^"]*\|lint[^"]*\|fix)"' package.json; timeout ` |
| s004#17 | test | traced | 8.0 | 11.1 | 11.0 | 0.1 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s012#2 | typecheck | cold | 11.3 | 12.3 | 12.3 | 0.0 | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s004#16 | test | traced | 6.9 | 7.6 | 7.4 | 0.2 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s504#4 | test | traced | 1.7 | 2.0 | 2.0 | 0.1 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s004#30 | test | traced | 2.4 | 2.4 | 2.4 | 0.1 | `timeout 300 pnpm vitest run packages/element/src/__tests__/t` |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 1 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 1742 (think 0) |
| sandbox-seconds, as replayed | 4693 | 415 |
| $ as replayed | $0.0469 | $0.0083 |
| sandbox-seconds, real think time | 5132 | 413 |
| $ with real think time | $0.0513 | $0.0083 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 1 x large (8 vCPU) / CPU-bound ESTIMATE at equal $ (x 8/27 vCPU; not measured) | 1373 | 1742 / 516 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 2697.0 |
| CPU-s of the tool processes (rusage) | 13366.5 | 2768.8 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
