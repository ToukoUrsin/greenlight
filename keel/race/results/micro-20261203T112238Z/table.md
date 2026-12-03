# keel race micro-20261203T112238Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 75 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 0/3

### Calls finished on both sides (30): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 30 (0) | 30 (0) |
| **total tool-wait s** | **428.1** | **922.5** |
| raw client wall s (incl. transport) | 436.6 | 925.3 |
| transport s = client wall - server ms (excluded above, both sides) | 8.5 | 2.8 |
| identical to recorded output / compared | 12 / 30 (mismatch 18) | 12 / 30 (mismatch 18) |
| same exit code | 30 / 30 | 30 / 30 |
| served how | cold 30 | cold 12, memo 16, warm-proc 2 |
| other p50 / p95 s (n) | 0.01 / 0.01 (22) | 0.02 / 89.42 (22) |
| test p50 / p95 s (n) | 17.80 / 139.00 (6) | 99.72 / 143.05 (6) |
| typecheck p50 / p95 s (n) | 9.99 / 11.32 (2) | 0.26 / 0.45 (2) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 30 (0) |
| **total tool-wait s** | **935.2** | **922.5** |
| raw client wall s (incl. transport) | 950.9 | 925.3 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 2.8 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 12 / 30 (mismatch 18) |
| same exit code | 43 / 43 | 30 / 30 |
| served how | cold 43 | cold 12, memo 16, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | - |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | - |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.02 / 89.42 (22) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 99.72 / 143.05 (6) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 0.26 / 0.45 (2) |

### Excluding the 16 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 14 (0) | 14 (0) |
| **total tool-wait s** | **418.0** | **774.6** |
| raw client wall s (incl. transport) | 423.3 | 776.0 |
| transport s = client wall - server ms (excluded above, both sides) | 5.3 | 1.4 |
| identical to recorded output / compared | 3 / 14 (mismatch 11) | 3 / 14 (mismatch 11) |
| same exit code | 14 / 14 | 14 / 14 |
| served how | cold 14 | cold 12, warm-proc 2 |
| other p50 / p95 s (n) | 0.01 / 0.01 (7) | 0.19 / 161.06 (7) |
| test p50 / p95 s (n) | 17.80 / 139.00 (6) | 99.72 / 143.05 (6) |
| typecheck p50 / p95 s (n) | 11.32 / 11.32 (1) | 0.45 / 0.45 (1) |

### keel vs baseline on the same calls

normalised output identical: **23 / 30**, same exit code: 30 / 30

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 5 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **29 / 30**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| other | 22 | 0.2 | 412.2 | 2450.85x **keel loses** |
| test | 6 | 406.6 | 509.5 | 1.25x **keel loses** |
| typecheck | 2 | 21.3 | 0.7 | 0.03x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 12 | 388.9 | 774.0 |
| memo | 16 | 10.1 | 147.9 |
| warm-proc | 2 | 29.1 | 0.6 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 7 | 0.1 | 264.6 | +264.6 **loss** |
| other | memo | 15 | 0.1 | 147.6 | +147.5 **loss** |
| test | cold | 5 | 388.8 | 509.4 | +120.6 **loss** |
| test | warm-proc | 1 | 17.8 | 0.1 | -17.7 |
| typecheck | memo | 1 | 10.0 | 0.3 | -9.7 |
| typecheck | warm-proc | 1 | 11.3 | 0.4 | -10.9 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s016#1 | other | cold | 0.0 | 161.1 | 0.0 | 161.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s012#13 | test | cold | 6.0 | 116.5 | 5.5 | 111.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s502#1 | other | cold | 0.0 | 89.4 | 0.0 | 89.4 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s016#6 | other | memo | 0.0 | 86.7 | - | - | `sed -n 380,520p packages/excalidraw/data/library.ts; grep -n` |
| s502#6 | other | memo | 0.0 | 36.9 | - | - | `sed -n 1,60p packages/excalidraw/tests/charts.test.tsx && se` |
| s502#3 | test | cold | 118.5 | 143.0 | 71.5 | 71.6 | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s016#3 | test | cold | 120.0 | 139.8 | 68.7 | 71.1 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s012#1 | other | cold | 0.0 | 13.9 | 0.0 | 13.9 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s012#10 | other | memo | 0.0 | 11.7 | - | - | `sed -n 60,115p packages/excalidraw/components/Stats/index.ts` |
| s012#9 | other | memo | 0.0 | 9.0 | - | - | `sed -n 180,320p packages/excalidraw/components/Stats/index.t` |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 922 (think 0) |
| sandbox-seconds, as replayed | 963 | 1166 |
| $ as replayed | $0.0096 | $0.0233 |
| sandbox-seconds, real think time | 1036 | 1163 |
| $ with real think time | $0.0104 | $0.0233 |
| $ with real think time if keel ran on 3 x large (same seconds assumed, not measured) | - | $0.0233 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/10 vCPU; not measured) | 428 | 922 / 2214 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 4394.4 |
| CPU-s of the tool processes (rusage) | 2753.4 | 1671.9 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
