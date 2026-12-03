# keel race micro-20261203T130037Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 48 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 10/10, keel 0/10

### Calls finished on both sides (147): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 147 (0) | 147 (0) |
| **total tool-wait s** | **2295.0** | **1677.4** |
| raw client wall s (incl. transport) | 2352.2 | 1689.4 |
| transport s = client wall - server ms (excluded above, both sides) | 57.2 | 12.0 |
| identical to recorded output / compared | 65 / 147 (mismatch 82) | 63 / 147 (mismatch 84) |
| same exit code | 145 / 147 | 145 / 147 |
| served how | cold 147 | cold 93, dedupe 1, memo 43, memo-state 10 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.10 / 1.68 (2) |
| lint p50 / p95 s (n) | 3.32 / 37.73 (6) | 6.14 / 68.74 (6) |
| other p50 / p95 s (n) | 0.01 / 0.04 (98) | 0.02 / 0.08 (98) |
| test p50 / p95 s (n) | 12.74 / 191.90 (34) | 13.97 / 95.39 (34) |
| typecheck p50 / p95 s (n) | 13.16 / 39.52 (7) | 27.53 / 54.81 (7) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 147 (0) |
| **total tool-wait s** | **4561.5** | **1677.4** |
| raw client wall s (incl. transport) | 4652.2 | 1689.4 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 12.0 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 63 / 147 (mismatch 84) |
| same exit code | 208 / 210 | 145 / 147 |
| served how | cold 210 | cold 93, dedupe 1, memo 43, memo-state 10 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | - |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.10 / 1.68 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 6.14 / 68.74 (6) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.02 / 0.08 (98) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 13.97 / 95.39 (34) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 27.53 / 54.81 (7) |

### Excluding the 43 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 104 (0) | 104 (0) |
| **total tool-wait s** | **2294.4** | **1677.3** |
| raw client wall s (incl. transport) | 2341.2 | 1685.3 |
| transport s = client wall - server ms (excluded above, both sides) | 46.8 | 8.0 |
| identical to recorded output / compared | 41 / 104 (mismatch 63) | 39 / 104 (mismatch 65) |
| same exit code | 104 / 104 | 104 / 104 |
| served how | cold 104 | cold 93, dedupe 1, memo-state 10 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.10 / 1.68 (2) |
| lint p50 / p95 s (n) | 3.32 / 37.73 (6) | 6.14 / 68.74 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (57) | 0.03 / 0.08 (57) |
| test p50 / p95 s (n) | 14.22 / 191.90 (33) | 15.77 / 95.39 (33) |
| typecheck p50 / p95 s (n) | 13.16 / 39.52 (6) | 27.53 / 54.81 (6) |

### keel vs baseline on the same calls

normalised output identical: **116 / 147**, same exit code: 147 / 147

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 18 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 6 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| TEST VERDICT differs | 2 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|` FAIL only on baseline -; only on keel ['export > exports SVG at the export scale <D>']; summary ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] |
| unexplained | 2 | s502 #8 `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log ` line 1: baseline `tsc exit 0` / keel `$ tsc` |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **136 / 147**; unexplained or verdict-changing differences: **4**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 2 | 1.7 | 2.8 | 1.63x **keel loses** |
| lint | 6 | 53.3 | 97.5 | 1.83x **keel loses** |
| other | 98 | 2.0 | 3.0 | 1.49x **keel loses** |
| test | 34 | 2122.3 | 1388.4 | 0.65x |
| typecheck | 7 | 115.6 | 185.8 | 1.61x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 93 | 651.6 | 1581.6 |
| dedupe | 1 | 216.8 | 95.4 |
| memo | 43 | 0.6 | 0.1 |
| memo-state | 10 | 1425.9 | 0.3 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 2 | 1.7 | 2.8 | +1.1 **loss** |
| lint | cold | 6 | 53.3 | 97.5 | +44.2 **loss** |
| other | cold | 57 | 1.4 | 2.9 | +1.5 **loss** |
| other | memo | 41 | 0.6 | 0.1 | -0.5 |
| test | cold | 23 | 490.9 | 1292.7 | +801.9 **loss** |
| test | dedupe | 1 | 216.8 | 95.4 | -121.4 |
| test | memo | 1 | 0.0 | 0.0 | -0.0 |
| test | memo-state | 9 | 1414.6 | 0.3 | -1414.3 |
| typecheck | cold | 5 | 104.3 | 185.7 | +81.4 **loss** |
| typecheck | memo | 1 | 0.0 | 0.0 | -0.0 |
| typecheck | memo-state | 1 | 11.3 | 0.0 | -11.3 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s002#3 | test | cold | 146.8 | 402.5 | 66.9 | 335.6 | `timeout 900 pnpm exec vitest --run --reporter=dot 2>&1 \| sed` |
| s003#3 | test | cold | 112.9 | 335.7 | 69.9 | 265.9 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s012#12 | test | cold | 5.4 | 57.6 | 11.2 | 46.4 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s004#5 | test | cold | 22.5 | 67.5 | 29.2 | 38.3 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s502#7 | test | cold | 17.8 | 60.6 | 28.8 | 31.8 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#7 | typecheck | cold | 13.2 | 54.8 | 37.0 | 17.8 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s504#4 | test | cold | 1.7 | 43.1 | 2.9 | 40.2 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s006#13 | test | cold | 5.7 | 37.1 | 10.0 | 27.1 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s006#26 | lint | cold | 37.7 | 68.7 | 68.7 | 0.0 | `timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext ` |
| s006#6 | test | cold | 8.9 | 32.0 | 15.5 | 16.4 | `timeout 600 node_modules/.bin/vitest run packages/excalidraw` |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 1 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 1677 (think 0) |
| sandbox-seconds, as replayed | 4693 | 412 |
| $ as replayed | $0.0469 | $0.0082 |
| sandbox-seconds, real think time | 5132 | 411 |
| $ with real think time | $0.0513 | $0.0082 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 1 x large (8 vCPU) / CPU-bound ESTIMATE at equal $ (x 8/27 vCPU; not measured) | 2295 | 1677 / 497 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 2448.5 |
| CPU-s of the tool processes (rusage) | 13366.5 | 1251.2 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
