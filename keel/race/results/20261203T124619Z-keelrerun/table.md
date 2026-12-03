# keel race 20261203T124619Z-keelrerun

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 1306 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 3/3

### Calls finished on both sides (9): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 9 (0) | 9 (0) |
| **total tool-wait s** | **388.8** | **39.5** |
| raw client wall s (incl. transport) | 392.2 | 40.2 |
| transport s = client wall - server ms (excluded above, both sides) | 3.4 | 0.7 |
| identical to recorded output / compared | 2 / 9 (mismatch 7) | 2 / 9 (mismatch 7) |
| same exit code | 9 / 9 | 9 / 9 |
| served how | cold 9 | cold 4, memo 1, memo-state 1, warm-proc 3 |
| other p50 / p95 s (n) | 0.01 / 0.01 (5) | 0.09 / 0.22 (5) |
| test p50 / p95 s (n) | 119.96 / 139.00 (3) | 13.29 / 24.17 (3) |
| typecheck p50 / p95 s (n) | 11.32 / 11.32 (1) | 1.39 / 1.39 (1) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 9 (0) |
| **total tool-wait s** | **935.2** | **39.5** |
| raw client wall s (incl. transport) | 950.9 | 40.2 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 0.7 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 2 / 9 (mismatch 7) |
| same exit code | 43 / 43 | 9 / 9 |
| served how | cold 43 | cold 4, memo 1, memo-state 1, warm-proc 3 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | - |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | - |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.09 / 0.22 (5) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 13.29 / 24.17 (3) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 1.39 / 1.39 (1) |

### Excluding the 1 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 8 (0) | 8 (0) |
| **total tool-wait s** | **388.8** | **39.5** |
| raw client wall s (incl. transport) | 392.0 | 40.1 |
| transport s = client wall - server ms (excluded above, both sides) | 3.2 | 0.6 |
| identical to recorded output / compared | 1 / 8 (mismatch 7) | 1 / 8 (mismatch 7) |
| same exit code | 8 / 8 | 8 / 8 |
| served how | cold 8 | cold 4, memo-state 1, warm-proc 3 |
| other p50 / p95 s (n) | 0.01 / 0.01 (4) | 0.20 / 0.22 (4) |
| test p50 / p95 s (n) | 119.96 / 139.00 (3) | 13.29 / 24.17 (3) |
| typecheck p50 / p95 s (n) | 11.32 / 11.32 (1) | 1.39 / 1.39 (1) |

### keel vs baseline on the same calls

normalised output identical: **4 / 9**, same exit code: 9 / 9

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 3 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| TEST VERDICT differs | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| ` FAIL only on baseline -; only on keel ['ColorInput error handling > shows error for invalid hex length (too short) <D>', 'packages/excalidraw/tests/colorInput.test.tsx > ColorInput error handling > shows error for invalid hex length (too short)']; summary ['Tests  22 failed \| 2948 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  23 failed \| 2947 passed \| 47 skipped \| 1 todo (3018)'] |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **8 / 9**; unexplained or verdict-changing differences: **1**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| other | 5 | 0.1 | 0.6 | 10.47x **keel loses** |
| test | 3 | 377.5 | 37.6 | 0.10x |
| typecheck | 1 | 11.3 | 1.4 | 0.12x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 4 | 0.0 | 0.6 |
| memo | 1 | 0.0 | 0.0 |
| memo-state | 1 | 139.0 | 0.1 |
| warm-proc | 3 | 249.8 | 38.9 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 4 | 0.0 | 0.6 | +0.5 **loss** |
| other | memo | 1 | 0.0 | 0.0 | -0.0 |
| test | memo-state | 1 | 139.0 | 0.1 | -138.9 |
| test | warm-proc | 2 | 238.5 | 37.5 | -201.0 |
| typecheck | warm-proc | 1 | 11.3 | 1.4 | -9.9 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s016#2 | other | cold | 0.0 | 0.2 | 0.2 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s012#1 | other | cold | 0.0 | 0.2 | 0.1 | 0.1 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s502#1 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s016#1 | other | cold | 0.0 | 0.1 | 0.0 | 0.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s502#2 | other | memo | 0.0 | 0.0 | - | - | `sed -n 80,200p package.json && cat AGENTS.md && ls node_modu` |
| s012#2 | typecheck | warm-proc | 11.3 | 1.4 | - | - | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s502#3 | test | warm-proc | 118.5 | 24.2 | - | - | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s016#3 | test | warm-proc | 120.0 | 13.3 | - | - | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s012#3 | test | memo-state | 139.0 | 0.1 | - | - | `timeout 900000 pnpm test:app --watch=false 2>&1 \| grep -v "^` |

### Fair accounting

(a) tool-wait per agent session, the 3 sessions finished on both sides: baseline mean 312 s (median 283) vs keel mean 13 s (median 14)

| session | baseline s | keel s |
|---|---|---|
| s012 | 383 | 2 |
| s016 | 283 | 14 |
| s502 | 270 | 24 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 6 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 51 (think 12) |
| sandbox-seconds, as replayed | 963 | 148 |
| $ as replayed | $0.0096 | $0.0030 |
| sandbox-seconds, real think time | 1036 | 169 |
| $ with real think time | $0.0104 | $0.0034 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 6 x large (48 vCPU) / CPU-bound ESTIMATE at equal $ (x 48/10 vCPU; not measured) | 389 | 40 / 190 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 4001.6 |
| CPU-s of the tool processes (rusage) | 2753.4 | 0.3 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
