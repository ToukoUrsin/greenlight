# keel race micro-20261203T115408Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 215 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 1/3

### Calls finished on both sides (30): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 30 (0) | 30 (0) |
| **total tool-wait s** | **579.4** | **1067.6** |
| raw client wall s (incl. transport) | 588.9 | 1070.2 |
| transport s = client wall - server ms (excluded above, both sides) | 9.5 | 2.6 |
| identical to recorded output / compared | 12 / 30 (mismatch 18) | 10 / 30 (mismatch 20) |
| same exit code | 30 / 30 | 30 / 30 |
| served how | cold 30 | cold 12, memo 16, warm-proc 2 |
| lint p50 / p95 s (n) | 40.42 / 107.55 (3) | 67.23 / 121.22 (3) |
| other p50 / p95 s (n) | 0.01 / 0.01 (20) | 0.00 / 130.75 (20) |
| test p50 / p95 s (n) | 119.96 / 139.00 (4) | 173.80 / 237.34 (4) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (3) | 2.68 / 26.72 (3) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 30 (0) |
| **total tool-wait s** | **935.2** | **1067.6** |
| raw client wall s (incl. transport) | 950.9 | 1070.2 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 2.6 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 10 / 30 (mismatch 20) |
| same exit code | 43 / 43 | 30 / 30 |
| served how | cold 43 | cold 12, memo 16, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | - |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 67.23 / 121.22 (3) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.00 / 130.75 (20) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 173.80 / 237.34 (4) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 2.68 / 26.72 (3) |

### Excluding the 16 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 14 (0) | 14 (0) |
| **total tool-wait s** | **569.3** | **936.5** |
| raw client wall s (incl. transport) | 575.6 | 937.8 |
| transport s = client wall - server ms (excluded above, both sides) | 6.2 | 1.3 |
| identical to recorded output / compared | 3 / 14 (mismatch 11) | 1 / 14 (mismatch 13) |
| same exit code | 14 / 14 | 14 / 14 |
| served how | cold 14 | cold 12, warm-proc 2 |
| lint p50 / p95 s (n) | 40.42 / 107.55 (3) | 67.23 / 121.22 (3) |
| other p50 / p95 s (n) | 0.01 / 0.01 (5) | 0.14 / 173.90 (5) |
| test p50 / p95 s (n) | 119.96 / 139.00 (4) | 173.80 / 237.34 (4) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (2) | 2.68 / 26.72 (2) |

### keel vs baseline on the same calls

normalised output identical: **21 / 30**, same exit code: 30 / 30

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 5 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s016 #7 `npx vitest --watch=false packages/excalidraw/tests`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| TEST VERDICT differs | 1 | s502 #7 `timeout 600 node_modules/.bin/vitest --run package` FAIL only on baseline -; only on keel -; summary ['Tests  280 passed \| 1 skipped (281)'] / ['Test Files  7 passed (7)'] |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **27 / 30**; unexplained or verdict-changing differences: **1**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| lint | 3 | 149.6 | 190.9 | 1.28x **keel loses** |
| other | 20 | 0.2 | 307.1 | 1964.95x **keel loses** |
| test | 4 | 395.3 | 540.2 | 1.37x **keel loses** |
| typecheck | 3 | 34.5 | 29.4 | 0.85x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 12 | 438.1 | 760.0 |
| memo | 16 | 10.1 | 131.1 |
| warm-proc | 2 | 131.3 | 176.5 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| lint | cold | 3 | 149.6 | 190.9 | +41.3 **loss** |
| other | cold | 5 | 0.1 | 176.1 | +176.0 **loss** |
| other | memo | 15 | 0.1 | 131.1 | +131.0 **loss** |
| test | cold | 3 | 275.3 | 366.4 | +91.1 **loss** |
| test | warm-proc | 1 | 120.0 | 173.8 | +53.8 **loss** |
| typecheck | cold | 1 | 13.2 | 26.7 | +13.6 **loss** |
| typecheck | memo | 1 | 10.0 | 0.0 | -9.9 |
| typecheck | warm-proc | 1 | 11.3 | 2.7 | -8.6 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s012#1 | other | cold | 0.0 | 173.9 | 0.0 | 173.9 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s012#5 | other | memo | 0.0 | 130.7 | - | - | `grep -rn "queryStatsProperty" packages/excalidraw/tests/help` |
| s502#3 | test | cold | 118.5 | 237.3 | 69.7 | 167.7 | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s016#3 | test | warm-proc | 120.0 | 173.8 | - | - | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#10 | lint | cold | 40.4 | 67.2 | 67.1 | 0.1 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#8 | lint | cold | 107.5 | 121.2 | 79.9 | 41.4 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s016#7 | typecheck | cold | 13.2 | 26.7 | 26.7 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s502#7 | test | cold | 17.8 | 23.7 | 23.5 | 0.1 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s502#1 | other | cold | 0.0 | 2.0 | 0.0 | 1.9 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s016#9 | lint | cold | 1.6 | 2.4 | 2.4 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |

### Fair accounting

(a) tool-wait per agent session, the 1 sessions finished on both sides: baseline mean 283 s (median 283) vs keel mean 392 s (median 392)

| session | baseline s | keel s |
|---|---|---|
| s016 | 283 | 392 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 6 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 1084 (think 16) |
| sandbox-seconds, as replayed | 963 | 2485 |
| $ as replayed | $0.0096 | $0.0497 |
| sandbox-seconds, real think time | 1036 | 2478 |
| $ with real think time | $0.0104 | $0.0496 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 6 x large (48 vCPU) / CPU-bound ESTIMATE at equal $ (x 48/10 vCPU; not measured) | 579 | 1068 / 5124 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 4669.8 |
| CPU-s of the tool processes (rusage) | 2753.4 | 1460.8 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
