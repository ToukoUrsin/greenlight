# keel race micro-20261203T115134Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 203 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 3/3

Calls retried because the server was restarting (502/503/refused; tool-wait uses the server ms of the answered try): baseline 0, keel 2

### Calls finished on both sides (39): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 39 (0) | 39 (0) |
| **total tool-wait s** | **772.5** | **503.6** |
| raw client wall s (incl. transport) | 785.7 | 535.4 |
| transport s = client wall - server ms (excluded above, both sides) | 13.2 | 31.8 |
| identical to recorded output / compared | 16 / 39 (mismatch 23) | 16 / 39 (mismatch 23) |
| same exit code | 39 / 39 | 39 / 39 |
| served how | cold 39 | cold 22, memo 11, warm-proc 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.01 / 0.01 (1) |
| lint p50 / p95 s (n) | 46.30 / 121.02 (3) | 45.17 / 119.29 (3) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.01 / 0.16 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 4.25 / 246.28 (7) |
| typecheck p50 / p95 s (n) | 11.32 / 14.52 (3) | 0.44 / 2.43 (3) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 39 (0) |
| **total tool-wait s** | **935.2** | **503.6** |
| raw client wall s (incl. transport) | 950.9 | 535.4 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 31.8 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 39 (mismatch 23) |
| same exit code | 43 / 43 | 39 / 39 |
| served how | cold 43 | cold 22, memo 11, warm-proc 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.01 / 0.01 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 45.17 / 119.29 (3) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.01 / 0.16 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 4.25 / 246.28 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 0.44 / 2.43 (3) |

### Excluding the 11 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 28 (0) | 28 (0) |
| **total tool-wait s** | **760.3** | **502.8** |
| raw client wall s (incl. transport) | 769.6 | 533.6 |
| transport s = client wall - server ms (excluded above, both sides) | 9.3 | 30.8 |
| identical to recorded output / compared | 11 / 28 (mismatch 17) | 11 / 28 (mismatch 17) |
| same exit code | 28 / 28 | 28 / 28 |
| served how | cold 28 | cold 22, warm-proc 6 |
| lint p50 / p95 s (n) | 46.30 / 121.02 (2) | 45.17 / 119.29 (2) |
| other p50 / p95 s (n) | 0.01 / 0.01 (17) | 0.01 / 0.06 (17) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 4.25 / 246.28 (7) |
| typecheck p50 / p95 s (n) | 11.32 / 14.52 (2) | 0.23 / 2.43 (2) |

### keel vs baseline on the same calls

normalised output identical: **31 / 39**, same exit code: 39 / 39

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 6 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **38 / 39**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 1 | 0.6 | 0.0 | 0.01x |
| lint | 3 | 168.4 | 164.5 | 0.98x |
| other | 25 | 0.8 | 0.8 | 1.00x |
| test | 7 | 566.9 | 335.3 | 0.59x |
| typecheck | 3 | 35.8 | 3.1 | 0.09x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 22 | 317.9 | 230.8 |
| memo | 11 | 12.2 | 0.8 |
| warm-proc | 6 | 442.4 | 272.0 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | memo | 1 | 0.6 | 0.0 | -0.6 |
| lint | cold | 2 | 167.3 | 164.5 | -2.9 |
| lint | memo | 1 | 1.0 | 0.0 | -1.0 |
| other | cold | 17 | 0.2 | 0.4 | +0.2 **loss** |
| other | memo | 8 | 0.5 | 0.3 | -0.2 |
| test | cold | 3 | 150.4 | 65.9 | -84.5 |
| test | warm-proc | 4 | 416.6 | 269.4 | -147.2 |
| typecheck | memo | 1 | 10.0 | 0.4 | -9.6 |
| typecheck | warm-proc | 2 | 25.8 | 2.7 | -23.2 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s012#15 | test | warm-proc | 160.3 | 246.3 | - | - | `timeout 900000 pnpm test:app --watch=false 2>&1 \| sed 's/\x1` |
| s016#2 | other | cold | 0.0 | 0.2 | 0.2 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s502#2 | other | memo | 0.0 | 0.0 | - | - | `sed -n 80,200p package.json && cat AGENTS.md && ls node_modu` |
| s502#9 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la node_modules/@excalidraw/ && ls -ld /home/user/excali` |
| s502#1 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s016#1 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s502#10 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `cd ./node_modules/.pnpm/@excalidraw+eslint-config@1.0.3_*/no` |
| s012#5 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `grep -rn "queryStatsProperty" packages/excalidraw/tests/help` |
| s012#6 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `sed -n 680,720p packages/excalidraw/tests/helpers/ui.ts; gre` |
| s012#11 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `sed -n 80,130p packages/excalidraw/components/Stats/stats.te` |

### Fair accounting

(a) tool-wait per agent session, the 2 sessions finished on both sides: baseline mean 326 s (median 326) vs keel mean 250 s (median 250)

| session | baseline s | keel s |
|---|---|---|
| s012 | 383 | 360 |
| s502 | 270 | 140 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 576 (think 72) |
| sandbox-seconds, as replayed | 963 | 1128 |
| $ as replayed | $0.0096 | $0.0226 |
| sandbox-seconds, real think time | 1036 | 1172 |
| $ with real think time | $0.0104 | $0.0234 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/10 vCPU; not measured) | 772 | 504 / 1209 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 257.1 |
| CPU-s of the tool processes (rusage) | 2753.4 | 935.8 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
