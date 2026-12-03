# keel race micro-20261203T113228Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 155 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 0/3

### Calls finished on both sides (22): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 22 (0) | 22 (0) |
| **total tool-wait s** | **294.9** | **938.2** |
| raw client wall s (incl. transport) | 301.1 | 940.2 |
| transport s = client wall - server ms (excluded above, both sides) | 6.1 | 2.1 |
| identical to recorded output / compared | 10 / 22 (mismatch 12) | 9 / 22 (mismatch 13) |
| same exit code | 22 / 22 | 22 / 22 |
| served how | cold 22 | cold 9, memo 12, warm-proc 1 |
| other p50 / p95 s (n) | 0.01 / 0.01 (16) | 0.00 / 126.03 (16) |
| test p50 / p95 s (n) | 119.96 / 139.00 (4) | 162.71 / 327.22 (4) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (2) | 0.43 / 25.86 (2) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 22 (0) |
| **total tool-wait s** | **935.2** | **938.2** |
| raw client wall s (incl. transport) | 950.9 | 940.2 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 2.1 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 9 / 22 (mismatch 13) |
| same exit code | 43 / 43 | 22 / 22 |
| served how | cold 43 | cold 9, memo 12, warm-proc 1 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | - |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | - |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.00 / 126.03 (16) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 162.71 / 327.22 (4) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 0.43 / 25.86 (2) |

### Excluding the 12 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 10 (0) | 10 (0) |
| **total tool-wait s** | **294.9** | **921.8** |
| raw client wall s (incl. transport) | 299.1 | 922.8 |
| transport s = client wall - server ms (excluded above, both sides) | 4.2 | 0.9 |
| identical to recorded output / compared | 2 / 10 (mismatch 8) | 1 / 10 (mismatch 9) |
| same exit code | 10 / 10 | 10 / 10 |
| served how | cold 10 | cold 9, warm-proc 1 |
| other p50 / p95 s (n) | 0.01 / 0.01 (4) | 126.03 / 178.27 (4) |
| test p50 / p95 s (n) | 119.96 / 139.00 (4) | 162.71 / 327.22 (4) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (2) | 0.43 / 25.86 (2) |

### keel vs baseline on the same calls

normalised output identical: **16 / 22**, same exit code: 22 / 22

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 3 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **20 / 22**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| other | 16 | 0.1 | 321.2 | 2726.96x **keel loses** |
| test | 4 | 270.3 | 590.6 | 2.18x **keel loses** |
| typecheck | 2 | 24.5 | 26.3 | 1.07x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 9 | 283.5 | 921.4 |
| memo | 12 | 0.1 | 16.3 |
| warm-proc | 1 | 11.3 | 0.4 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 4 | 0.0 | 304.9 | +304.8 **loss** |
| other | memo | 12 | 0.1 | 16.3 | +16.3 **loss** |
| test | cold | 4 | 270.3 | 590.6 | +320.3 **loss** |
| typecheck | cold | 1 | 13.2 | 25.9 | +12.7 **loss** |
| typecheck | warm-proc | 1 | 11.3 | 0.4 | -10.9 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s016#3 | test | cold | 120.0 | 327.2 | 74.0 | 253.2 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s502#1 | other | cold | 0.0 | 178.3 | 0.0 | 178.3 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s012#12 | test | cold | 5.4 | 162.7 | 5.4 | 157.3 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#1 | other | cold | 0.0 | 126.0 | 0.0 | 126.0 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s016#7 | typecheck | cold | 13.2 | 25.9 | 25.9 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s012#8 | other | memo | 0.0 | 9.3 | - | - | `grep -rn "elementStats\\|exc-stats__row\\|exc-stats\b" package` |
| s012#7 | other | memo | 0.0 | 7.0 | - | - | `sed -n 200,260p packages/excalidraw/components/Stats/DragInp` |
| s012#13 | test | cold | 6.0 | 8.1 | 5.4 | 2.7 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s016#2 | other | cold | 0.0 | 0.5 | 0.5 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s016#1 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 938 (think 0) |
| sandbox-seconds, as replayed | 963 | 1222 |
| $ as replayed | $0.0096 | $0.0244 |
| sandbox-seconds, real think time | 1036 | 1219 |
| $ with real think time | $0.0104 | $0.0244 |
| $ with real think time if keel ran on 3 x large (same seconds assumed, not measured) | - | $0.0244 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/10 vCPU; not measured) | 295 | 938 / 2252 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 5207.2 |
| CPU-s of the tool processes (rusage) | 2753.4 | 1061.7 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
