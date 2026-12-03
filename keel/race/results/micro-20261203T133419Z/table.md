# keel race micro-20261203T133419Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 6573 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 3/3

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **537.6** |
| raw client wall s (incl. transport) | 950.9 | 541.4 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.8 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 17 / 43 (mismatch 26) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 31, memo 9, memo-state 1, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.04 / 1.04 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.81 / 82.06 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.04 / 0.16 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 14.44 / 153.78 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 13.63 / 15.96 (4) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **537.6** |
| raw client wall s (incl. transport) | 950.9 | 541.4 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.8 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 17 / 43 (mismatch 26) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 31, memo 9, memo-state 1, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.04 / 1.04 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.81 / 82.06 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.04 / 0.16 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 14.44 / 153.78 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 13.63 / 15.96 (4) |

### Excluding the 9 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 34 (0) | 34 (0) |
| **total tool-wait s** | **935.1** | **537.5** |
| raw client wall s (incl. transport) | 949.5 | 540.7 |
| transport s = client wall - server ms (excluded above, both sides) | 14.4 | 3.2 |
| identical to recorded output / compared | 11 / 34 (mismatch 23) | 11 / 34 (mismatch 23) |
| same exit code | 34 / 34 | 34 / 34 |
| served how | cold 34 | cold 31, memo-state 1, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.04 / 1.04 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.81 / 82.06 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (16) | 0.05 / 0.16 (16) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 14.44 / 153.78 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 13.63 / 15.96 (4) |

### keel vs baseline on the same calls

normalised output identical: **34 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 8 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| TEST VERDICT differs | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| ` FAIL only on baseline -; only on keel ['ColorInput error handling > shows error for invalid hex length (too short) <D>', 'packages/excalidraw/tests/colorInput.test.tsx > ColorInput error handling > shows error for invalid hex length (too short)']; summary ['Tests  22 failed \| 2948 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  23 failed \| 2947 passed \| 47 skipped \| 1 todo (3018)'] |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **42 / 43**; unexplained or verdict-changing differences: **1**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 1 | 0.6 | 1.0 | 1.79x **keel loses** |
| lint | 6 | 317.9 | 190.3 | 0.60x |
| other | 25 | 0.8 | 1.5 | 1.95x **keel loses** |
| test | 7 | 566.9 | 313.8 | 0.55x |
| typecheck | 4 | 49.0 | 31.0 | 0.63x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 31 | 770.3 | 536.1 |
| memo | 9 | 0.0 | 0.0 |
| memo-state | 1 | 139.0 | 0.0 |
| warm-proc | 2 | 25.8 | 1.4 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 1.0 | +0.5 **loss** |
| lint | cold | 6 | 317.9 | 190.3 | -127.6 |
| other | cold | 16 | 0.7 | 1.4 | +0.7 **loss** |
| other | memo | 9 | 0.0 | 0.0 | -0.0 |
| test | cold | 6 | 427.9 | 313.8 | -114.2 |
| test | memo-state | 1 | 139.0 | 0.0 | -139.0 |
| typecheck | cold | 2 | 23.2 | 29.6 | +6.4 **loss** |
| typecheck | warm-proc | 2 | 25.8 | 1.4 | -24.5 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#8 | typecheck | cold | 10.0 | 13.6 | 13.6 | 0.0 | `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log 2>&1; echo` |
| s016#10 | lint | cold | 40.4 | 43.8 | 43.8 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#7 | typecheck | cold | 13.2 | 16.0 | 16.0 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s502#15 | lint | cold | 1.0 | 1.7 | 1.7 | 0.0 | `timeout 600 node_modules/.bin/eslint --max-warnings=0 --ext ` |
| s502#14 | install | cold | 0.6 | 1.0 | 1.0 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |
| s016#9 | lint | cold | 1.6 | 1.8 | 1.8 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#1 | other | cold | 0.0 | 0.2 | 0.1 | 0.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s502#1 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s502#13 | other | cold | 0.5 | 0.6 | 0.6 | 0.0 | `find -L node_modules/.pnpm -maxdepth 6 -path '*typescript-es` |
| s502#10 | other | cold | 0.0 | 0.1 | 0.0 | 0.0 | `cd ./node_modules/.pnpm/@excalidraw+eslint-config@1.0.3_*/no` |

### Fair accounting

(a) tool-wait per agent session, the 3 sessions finished on both sides: baseline mean 312 s (median 283) vs keel mean 179 s (median 184)

| session | baseline s | keel s |
|---|---|---|
| s012 | 383 | 164 |
| s016 | 283 | 184 |
| s502 | 270 | 190 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 20 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 626 (think 89) |
| sandbox-seconds, as replayed | 963 | 3842 |
| $ as replayed | $0.0096 | $0.0768 |
| sandbox-seconds, real think time | 1036 | 4636 |
| $ with real think time | $0.0104 | $0.0927 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.0094 (935 s) | $0.0094 (471 s) |
| run span s (first call to last session end) | 387 | 192 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 17; baseline s for those; keel s | - | 1; 139 s; 0 s |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 20 x large (160 vCPU) / CPU-bound ESTIMATE at equal $ (x 160/10 vCPU; not measured) | 935 | 538 / 8601 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 2595.9 |
| CPU-s of the tool processes (rusage) | 2753.4 | 2595.9 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
