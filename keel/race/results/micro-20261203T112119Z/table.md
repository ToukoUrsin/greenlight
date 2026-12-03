# keel race micro-20261203T112119Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 75 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 1/3

### Calls finished on both sides (38): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 38 (0) | 38 (0) |
| **total tool-wait s** | **651.4** | **1134.7** |
| raw client wall s (incl. transport) | 663.6 | 1138.2 |
| transport s = client wall - server ms (excluded above, both sides) | 12.2 | 3.4 |
| identical to recorded output / compared | 16 / 38 (mismatch 22) | 16 / 38 (mismatch 22) |
| same exit code | 38 / 38 | 38 / 38 |
| served how | cold 38 | cold 15, memo 21, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.01 / 0.01 (1) |
| lint p50 / p95 s (n) | 1.04 / 46.30 (2) | 0.04 / 60.15 (2) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.02 / 139.78 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 93.14 / 240.04 (7) |
| typecheck p50 / p95 s (n) | 11.32 / 14.52 (3) | 0.53 / 8.70 (3) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 38 (0) |
| **total tool-wait s** | **935.2** | **1134.7** |
| raw client wall s (incl. transport) | 950.9 | 1138.2 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.4 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 38 (mismatch 22) |
| same exit code | 43 / 43 | 38 / 38 |
| served how | cold 43 | cold 15, memo 21, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.01 / 0.01 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 0.04 / 60.15 (2) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.02 / 139.78 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 93.14 / 240.04 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 0.53 / 8.70 (3) |

### Excluding the 21 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 17 (0) | 17 (0) |
| **total tool-wait s** | **627.8** | **750.3** |
| raw client wall s (incl. transport) | 633.9 | 751.8 |
| transport s = client wall - server ms (excluded above, both sides) | 6.1 | 1.5 |
| identical to recorded output / compared | 6 / 17 (mismatch 11) | 6 / 17 (mismatch 11) |
| same exit code | 17 / 17 | 17 / 17 |
| served how | cold 17 | cold 15, warm-proc 2 |
| lint p50 / p95 s (n) | 46.30 / 46.30 (1) | 60.15 / 60.15 (1) |
| other p50 / p95 s (n) | 0.01 / 0.01 (8) | 0.06 / 0.31 (8) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 93.14 / 240.04 (7) |
| typecheck p50 / p95 s (n) | 14.52 / 14.52 (1) | 8.70 / 8.70 (1) |

### keel vs baseline on the same calls

normalised output identical: **30 / 38**, same exit code: 38 / 38

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 6 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **37 / 38**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 1 | 0.6 | 0.0 | 0.01x |
| lint | 2 | 47.3 | 60.2 | 1.27x **keel loses** |
| other | 25 | 0.8 | 384.0 | 508.95x **keel loses** |
| test | 7 | 566.9 | 680.9 | 1.20x **keel loses** |
| typecheck | 3 | 35.8 | 9.6 | 0.27x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 15 | 595.5 | 704.6 |
| memo | 21 | 23.6 | 384.4 |
| warm-proc | 2 | 32.3 | 45.7 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | memo | 1 | 0.6 | 0.0 | -0.6 |
| lint | cold | 1 | 46.3 | 60.2 | +13.9 **loss** |
| lint | memo | 1 | 1.0 | 0.0 | -1.0 |
| other | cold | 8 | 0.1 | 0.6 | +0.5 **loss** |
| other | memo | 17 | 0.7 | 383.4 | +382.8 **loss** |
| test | cold | 6 | 549.1 | 643.8 | +94.7 **loss** |
| test | warm-proc | 1 | 17.8 | 37.0 | +19.2 **loss** |
| typecheck | memo | 2 | 21.3 | 0.9 | -20.4 |
| typecheck | warm-proc | 1 | 14.5 | 8.7 | -5.8 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#6 | other | memo | 0.0 | 143.0 | - | - | `sed -n 1,60p packages/excalidraw/tests/charts.test.tsx && se` |
| s016#6 | other | memo | 0.0 | 139.8 | - | - | `sed -n 380,520p packages/excalidraw/data/library.ts; grep -n` |
| s016#3 | test | cold | 120.0 | 240.0 | 71.8 | 168.3 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s012#6 | other | memo | 0.0 | 99.7 | - | - | `sed -n 680,720p packages/excalidraw/tests/helpers/ui.ts; gre` |
| s502#3 | test | cold | 118.5 | 168.7 | 97.8 | 70.9 | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s502#7 | test | warm-proc | 17.8 | 37.0 | - | - | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s012#17 | lint | cold | 46.3 | 60.2 | 60.1 | 0.0 | `timeout 900000 pnpm test:code >/tmp/lint.log 2>&1; echo "tes` |
| s012#13 | test | cold | 6.0 | 11.7 | 11.7 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#12 | test | cold | 5.4 | 9.0 | 9.0 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#5 | other | memo | 0.0 | 0.4 | - | - | `grep -rn "queryStatsProperty" packages/excalidraw/tests/help` |

### Fair accounting

(a) tool-wait per agent session, the 1 sessions finished on both sides: baseline mean 383 s (median 383) vs keel mean 405 s (median 405)

| session | baseline s | keel s |
|---|---|---|
| s012 | 383 | 405 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 1165 (think 31) |
| sandbox-seconds, as replayed | 963 | 1218 |
| $ as replayed | $0.0096 | $0.0244 |
| sandbox-seconds, real think time | 1036 | 1305 |
| $ with real think time | $0.0104 | $0.0261 |
| $ with real think time if keel ran on 3 x large (same seconds assumed, not measured) | - | $0.0261 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/10 vCPU; not measured) | 651 | 1135 / 2723 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 4965.9 |
| CPU-s of the tool processes (rusage) | 2753.4 | 2696.2 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
