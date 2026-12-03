# keel race 20261203T103304Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 239 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 10/10, keel 9/10

### Calls finished on both sides (106): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 106 (0) | 106 (0) |
| **total tool-wait s** | **2257.0** | **11165.7** |
| raw client wall s (incl. transport) | 2296.4 | 11178.9 |
| transport s = client wall - server ms (excluded above, both sides) | 39.4 | 13.2 |
| identical to recorded output / compared | 47 / 106 (mismatch 59) | 46 / 106 (mismatch 60) |
| same exit code | 106 / 106 | 106 / 106 |
| served how | cold 106 | cold 102, memo 4 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.95 / 2.47 (2) |
| lint p50 / p95 s (n) | 3.32 / 37.73 (3) | 8.93 / 92.73 (3) |
| other p50 / p95 s (n) | 0.01 / 0.03 (72) | 0.03 / 4.51 (72) |
| test p50 / p95 s (n) | 112.91 / 216.59 (24) | 455.56 / 660.00 (24) |
| typecheck p50 / p95 s (n) | 11.32 / 39.52 (5) | 52.86 / 445.74 (5) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 154 (48) |
| **total tool-wait s** | **4561.5** | **11165.7** |
| raw client wall s (incl. transport) | 4652.2 | 11178.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 13.2 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 46 / 106 (mismatch 60) |
| same exit code | 208 / 210 | 106 / 106 |
| served how | cold 210 | cold 102, error 48, memo 4 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | - |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.95 / 2.47 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 8.93 / 92.73 (3) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.03 / 4.51 (72) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 455.56 / 660.00 (24) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 52.86 / 445.74 (5) |

### Excluding the 4 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 102 (0) | 102 (0) |
| **total tool-wait s** | **2256.9** | **11164.5** |
| raw client wall s (incl. transport) | 2295.6 | 11177.3 |
| transport s = client wall - server ms (excluded above, both sides) | 38.6 | 12.8 |
| identical to recorded output / compared | 44 / 102 (mismatch 58) | 43 / 102 (mismatch 59) |
| same exit code | 102 / 102 | 102 / 102 |
| served how | cold 102 | cold 102 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.95 / 2.47 (2) |
| lint p50 / p95 s (n) | 3.32 / 37.73 (3) | 8.93 / 92.73 (3) |
| other p50 / p95 s (n) | 0.01 / 0.09 (69) | 0.03 / 5.47 (69) |
| test p50 / p95 s (n) | 112.91 / 216.59 (24) | 455.56 / 660.00 (24) |
| typecheck p50 / p95 s (n) | 13.16 / 39.52 (4) | 296.63 / 445.74 (4) |

### keel vs baseline on the same calls

normalised output identical: **80 / 106**, same exit code: 106 / 106

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 15 | s003 #1 `ls -la && cat package.json \| head -80 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 6 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| TEST VERDICT differs | 4 | s002 #2 `grep -E '"(test[^"]*\|lint[^"]*\|fix)"' package.json` FAIL only on baseline -; only on keel -; summary ['      Tests  13 failed \| 2957 passed \| 47 skipped \| 1 todo (3018)'] / ['      Tests  15 failed \| 2955 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **95 / 106**; unexplained or verdict-changing differences: **4**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 2 | 1.7 | 4.4 | 2.60x **keel loses** |
| lint | 3 | 42.1 | 106.7 | 2.54x **keel loses** |
| other | 72 | 1.5 | 41.1 | 26.76x **keel loses** |
| test | 24 | 2137.6 | 10172.2 | 4.76x **keel loses** |
| typecheck | 5 | 74.0 | 841.2 | 11.37x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 102 | 2256.9 | 11164.5 |
| memo | 4 | 0.0 | 1.2 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 2 | 1.7 | 4.4 | +2.7 **loss** |
| lint | cold | 3 | 42.1 | 106.7 | +64.6 **loss** |
| other | cold | 69 | 1.5 | 39.9 | +38.4 **loss** |
| other | memo | 3 | 0.0 | 1.2 | +1.2 **loss** |
| test | cold | 24 | 2137.6 | 10172.2 | +8034.6 **loss** |
| typecheck | cold | 4 | 74.0 | 841.2 | +767.2 **loss** |
| typecheck | memo | 1 | 0.0 | 0.0 | -0.0 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s004#4 | test | cold | 14.2 | 660.0 | 19.4 | 640.6 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s504#3 | test | cold | 10.3 | 608.7 | 16.8 | 591.8 | `timeout 600000 npx vitest run --reporter=dot --no-color pack` |
| s008#4 | test | cold | 35.2 | 582.2 | 45.3 | 536.9 | `timeout 500000 npx vitest run --watch=false packages/excalid` |
| s006#6 | test | cold | 8.9 | 522.7 | 18.8 | 503.9 | `timeout 600 node_modules/.bin/vitest run packages/excalidraw` |
| s003#3 | test | cold | 112.9 | 619.7 | 64.8 | 554.9 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s012#3 | test | cold | 139.0 | 645.5 | 70.7 | 574.8 | `timeout 900000 pnpm test:app --watch=false 2>&1 \| grep -v "^` |
| s002#3 | test | cold | 146.8 | 641.8 | 71.6 | 570.3 | `timeout 900 pnpm exec vitest --run --reporter=dot 2>&1 \| sed` |
| s502#7 | test | cold | 17.8 | 481.8 | 28.6 | 453.2 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s001#3 | test | cold | 216.8 | 660.4 | 71.4 | 589.1 | `timeout 580 pnpm test:app --run 2>&1 \| sed 's/\x1b\[[0-9;]*m` |
| s016#3 | test | cold | 120.0 | 555.9 | 71.7 | 484.2 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |

### Fair accounting

(a) tool-wait per agent session, the 4 sessions finished on both sides: baseline mean 426 s (median 356) vs keel mean 1086 s (median 1089)

| session | baseline s | keel s |
|---|---|---|
| s001 | 722 | 1151 |
| s008 | 429 | 1163 |
| s016 | 283 | 1002 |
| s502 | 270 | 1028 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 1 x xlarge |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 11275 (think 109) |
| sandbox-seconds, as replayed | 4693 | 1295 |
| $ as replayed | $0.0469 | $0.0720 |
| sandbox-seconds, real think time | 5132 | 1277 |
| $ with real think time | $0.0513 | $0.0709 |
| $ with real think time if keel ran on 1 x large (same seconds assumed, not measured) | - | $0.0255 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 1 x xlarge (16 vCPU) / CPU-bound ESTIMATE at equal $ (x 16/27 vCPU; not measured) | 2257 | 11166 / 6617 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | 13692.5 | 130.7 |
| CPU-s of the tool processes (rusage) | 13366.5 | 11539.3 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
