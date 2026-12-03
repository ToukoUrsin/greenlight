# keel race micro-20261203T124722Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 5 entries (emptied before the run).

Sessions finished: baseline 10/10, keel 0/10

### Calls finished on both sides (76): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 76 (0) | 76 (0) |
| **total tool-wait s** | **951.2** | **1251.0** |
| raw client wall s (incl. transport) | 979.7 | 1258.0 |
| transport s = client wall - server ms (excluded above, both sides) | 28.6 | 7.1 |
| identical to recorded output / compared | 36 / 76 (mismatch 40) | 36 / 76 (mismatch 40) |
| same exit code | 74 / 76 | 74 / 76 |
| served how | cold 76 | cold 76 |
| other p50 / p95 s (n) | 0.01 / 0.03 (55) | 0.03 / 0.08 (55) |
| test p50 / p95 s (n) | 10.29 / 191.90 (18) | 12.78 / 289.91 (18) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (3) | 14.51 / 25.34 (3) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 76 (0) |
| **total tool-wait s** | **4561.5** | **1251.0** |
| raw client wall s (incl. transport) | 4652.2 | 1258.0 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 7.1 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 36 / 76 (mismatch 40) |
| same exit code | 208 / 210 | 74 / 76 |
| served how | cold 210 | cold 76 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | - |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | - |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | - |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.03 / 0.08 (55) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 12.78 / 289.91 (18) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 14.51 / 25.34 (3) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **62 / 76**, same exit code: 76 / 76

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 10 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **74 / 76**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| other | 55 | 0.8 | 2.0 | 2.50x **keel loses** |
| test | 18 | 925.9 | 1209.1 | 1.31x **keel loses** |
| typecheck | 3 | 24.5 | 39.9 | 1.63x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 76 | 951.2 | 1251.0 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 55 | 0.8 | 2.0 | +1.2 **loss** |
| test | cold | 18 | 925.9 | 1209.1 | +283.2 **loss** |
| typecheck | cold | 3 | 24.5 | 39.9 | +15.4 **loss** |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s003#3 | test | cold | 112.9 | 362.3 | 72.4 | 289.9 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s016#3 | test | cold | 120.0 | 289.9 | 70.8 | 219.1 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#7 | typecheck | cold | 13.2 | 25.3 | 25.3 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s004#23 | test | cold | 7.1 | 12.8 | 12.8 | 0.0 | `cp packages/element/src/dragElements.ts /tmp/dragElements.ba` |
| s004#17 | test | cold | 8.0 | 12.6 | 12.5 | 0.0 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s504#3 | test | cold | 10.3 | 14.8 | 14.8 | 0.0 | `timeout 600000 npx vitest run --reporter=dot --no-color pack` |
| s004#29 | test | cold | 12.7 | 16.9 | 16.9 | 0.0 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s012#2 | typecheck | cold | 11.3 | 14.5 | 14.5 | 0.0 | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s001#2 | test | cold | 216.6 | 219.1 | 85.3 | 133.9 | `grep -n '"test' package.json; timeout 580 pnpm test:app --ru` |
| s504#4 | test | cold | 1.7 | 4.1 | 4.1 | 0.0 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 1 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 1251 (think 0) |
| sandbox-seconds, as replayed | 4693 | 363 |
| $ as replayed | $0.0469 | $0.0073 |
| sandbox-seconds, real think time | 5132 | 362 |
| $ with real think time | $0.0513 | $0.0072 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 1 x large (8 vCPU) / CPU-bound ESTIMATE at equal $ (x 8/27 vCPU; not measured) | 951 | 1251 / 371 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 2173.9 |
| CPU-s of the tool processes (rusage) | 13366.5 | 2180.0 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
