# keel race 20261203T112834Z-keelrerun

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 77 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 10/10, keel 10/10

### Calls finished on both sides (113): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 113 (0) | 113 (0) |
| **total tool-wait s** | **2312.7** | **2975.4** |
| raw client wall s (incl. transport) | 2359.5 | 3122.0 |
| transport s = client wall - server ms (excluded above, both sides) | 46.9 | 146.6 |
| identical to recorded output / compared | 60 / 113 (mismatch 53) | 60 / 113 (mismatch 53) |
| same exit code | 113 / 113 | 113 / 113 |
| served how | cold 113 | cold 91, memo 13, warm-proc 9 |
| install p50 / p95 s (n) | 1.12 / 1.12 (1) | 2.33 / 2.33 (1) |
| lint p50 / p95 s (n) | 3.37 / 46.30 (6) | 13.08 / 119.95 (6) |
| other p50 / p95 s (n) | 0.01 / 0.03 (67) | 0.03 / 27.59 (67) |
| test p50 / p95 s (n) | 17.83 / 189.37 (32) | 21.26 / 214.93 (32) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (7) | 4.50 / 156.31 (7) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 163 (50) |
| **total tool-wait s** | **4561.5** | **2975.4** |
| raw client wall s (incl. transport) | 4652.2 | 3122.0 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 146.6 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 60 / 113 (mismatch 53) |
| same exit code | 208 / 210 | 113 / 113 |
| served how | cold 210 | cold 91, error 50, memo 13, warm-proc 9 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | - |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 2.33 / 2.33 (1) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 13.08 / 119.95 (6) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.03 / 27.59 (67) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 21.26 / 214.93 (32) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 4.50 / 156.31 (7) |

### Excluding the 13 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 100 (0) | 100 (0) |
| **total tool-wait s** | **2312.5** | **2882.3** |
| raw client wall s (incl. transport) | 2357.3 | 3027.9 |
| transport s = client wall - server ms (excluded above, both sides) | 44.8 | 145.6 |
| identical to recorded output / compared | 53 / 100 (mismatch 47) | 53 / 100 (mismatch 47) |
| same exit code | 100 / 100 | 100 / 100 |
| served how | cold 100 | cold 91, warm-proc 9 |
| install p50 / p95 s (n) | 1.12 / 1.12 (1) | 2.33 / 2.33 (1) |
| lint p50 / p95 s (n) | 3.37 / 46.30 (6) | 13.08 / 119.95 (6) |
| other p50 / p95 s (n) | 0.01 / 0.03 (54) | 0.04 / 0.24 (54) |
| test p50 / p95 s (n) | 17.83 / 189.37 (32) | 21.26 / 214.93 (32) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (7) | 4.50 / 156.31 (7) |

### keel vs baseline on the same calls

normalised output identical: **92 / 113**, same exit code: 113 / 113

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 13 | s001 #1 `ls -la && cat package.json \| head -80 && (git stat`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 5 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|`  |
| TEST VERDICT differs | 2 | s003 #11 `timeout 600 npx vitest run packages/excalidraw/com` keel output EMPTY (warm-proc), baseline 9 FAIL lines |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **106 / 113**; unexplained or verdict-changing differences: **2**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 1 | 1.1 | 2.3 | 2.08x **keel loses** |
| lint | 6 | 98.6 | 223.0 | 2.26x **keel loses** |
| other | 67 | 23.1 | 225.3 | 9.76x **keel loses** |
| test | 32 | 2091.7 | 2315.0 | 1.11x **keel loses** |
| typecheck | 7 | 98.2 | 209.7 | 2.14x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 91 | 2173.7 | 2853.4 |
| memo | 13 | 0.1 | 93.1 |
| warm-proc | 9 | 138.9 | 28.9 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 1.1 | 2.3 | +1.2 **loss** |
| lint | cold | 6 | 98.6 | 223.0 | +124.5 **loss** |
| other | cold | 54 | 23.0 | 132.2 | +109.3 **loss** |
| other | memo | 13 | 0.1 | 93.1 | +92.9 **loss** |
| test | cold | 28 | 2023.4 | 2302.4 | +279.0 **loss** |
| test | warm-proc | 4 | 68.3 | 12.5 | -55.8 |
| typecheck | cold | 2 | 27.7 | 193.3 | +165.7 **loss** |
| typecheck | warm-proc | 5 | 70.6 | 16.4 | -54.2 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s003#19 | test | cold | 110.9 | 280.9 | 76.0 | 204.9 | `timeout 900 npx vitest run 2>&1 \| sed 's/\x1b\[[0-9;]*m//g' ` |
| s002#22 | test | cold | 149.9 | 315.1 | 79.2 | 235.9 | `timeout 900 pnpm exec vitest --run 2>&1 \| sed 's/\x1b\[[0-9;` |
| s006#2 | typecheck | cold | 0.0 | 156.3 | 0.0 | 156.3 | `sed -n 80,200p package.json && cat AGENTS.md && ls packages ` |
| s502#3 | test | cold | 118.5 | 214.9 | 88.0 | 126.9 | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s012#6 | other | memo | 0.0 | 92.6 | - | - | `sed -n 680,720p packages/excalidraw/tests/helpers/ui.ts; gre` |
| s006#26 | lint | cold | 37.7 | 119.9 | 119.9 | 0.0 | `timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext ` |
| s012#1 | other | cold | 0.0 | 69.6 | 0.0 | 69.6 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s016#1 | other | cold | 0.0 | 32.7 | 0.0 | 32.7 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s002#12 | test | cold | 10.7 | 33.3 | 33.2 | 0.0 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s012#3 | test | cold | 139.0 | 158.3 | 158.3 | 0.0 | `timeout 900000 pnpm test:app --watch=false 2>&1 \| grep -v "^` |

### Fair accounting

(a) tool-wait per agent session, the 6 sessions finished on both sides: baseline mean 460 s (median 462) vs keel mean 399 s (median 395)

| session | baseline s | keel s |
|---|---|---|
| s002 | 594 | 577 |
| s003 | 501 | 307 |
| s006 | 356 | 483 |
| s008 | 429 | 164 |
| s012 | 383 | 563 |
| s504 | 496 | 299 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 3298 (think 323) |
| sandbox-seconds, as replayed | 4693 | 2138 |
| $ as replayed | $0.0469 | $0.0428 |
| sandbox-seconds, real think time | 5132 | 1984 |
| $ with real think time | $0.0513 | $0.0397 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/27 vCPU; not measured) | 2313 | 2975 / 2645 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | 13692.5 | - |
| CPU-s of the tool processes (rusage) | 13366.5 | 6739.5 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
