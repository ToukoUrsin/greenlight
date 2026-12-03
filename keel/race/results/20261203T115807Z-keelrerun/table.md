# keel race 20261203T115807Z-keelrerun

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 215 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 10/10, keel 10/10

### Calls finished on both sides (210): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **4608.4** |
| raw client wall s (incl. transport) | 4652.2 | 4629.0 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 20.6 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 98 / 210 (mismatch 112) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 160, memo 26, warm-proc 24 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 124.61 / 124.61 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.23 / 1.74 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 5.31 / 152.49 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.03 / 6.50 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 18.22 / 197.16 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 2.96 / 40.29 (12) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **4608.4** |
| raw client wall s (incl. transport) | 4652.2 | 4629.0 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 20.6 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 98 / 210 (mismatch 112) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 160, memo 26, warm-proc 24 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 124.61 / 124.61 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.23 / 1.74 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 5.31 / 152.49 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.03 / 6.50 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 18.22 / 197.16 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 2.96 / 40.29 (12) |

### Excluding the 26 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 184 (0) | 184 (0) |
| **total tool-wait s** | **4549.8** | **4601.5** |
| raw client wall s (incl. transport) | 4634.1 | 4619.7 |
| transport s = client wall - server ms (excluded above, both sides) | 84.4 | 18.2 |
| identical to recorded output / compared | 82 / 184 (mismatch 102) | 82 / 184 (mismatch 102) |
| same exit code | 182 / 184 | 182 / 184 |
| served how | cold 184 | cold 160, warm-proc 24 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 124.61 / 124.61 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.23 / 1.74 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (15) | 5.31 / 152.49 (15) |
| other p50 / p95 s (n) | 0.01 / 0.04 (100) | 0.04 / 15.27 (100) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 18.22 / 197.16 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 39.52 (11) | 2.96 / 102.16 (11) |

### keel vs baseline on the same calls

normalised output identical: **173 / 210**, same exit code: 210 / 210

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 20 | s002 #1 `ls -la && cat package.json \| head -80 && (git stat`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 10 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 3 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| TEST VERDICT differs | 3 | s006 #3 `timeout 900 node_modules/.bin/vitest run 2>&1 \| ta` FAIL only on baseline ['Test <MermaidToExcalidraw/> > should open mermaid popup when active tool is mermaid <D>', 'Test <MermaidToExcalidraw/> > should show a load error when a diagram chunk fails to load <D>']; only on keel -; summary ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **196 / 210**; unexplained or verdict-changing differences: **3**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 1 | 166.8 | 124.6 | 0.75x |
| install | 2 | 1.7 | 3.0 | 1.75x **keel loses** |
| lint | 16 | 481.7 | 758.8 | 1.58x **keel loses** |
| other | 124 | 58.5 | 317.1 | 5.42x **keel loses** |
| test | 55 | 3676.3 | 3204.9 | 0.87x |
| typecheck | 12 | 176.5 | 200.0 | 1.13x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 160 | 3136.3 | 3684.4 |
| memo | 26 | 11.8 | 6.9 |
| warm-proc | 24 | 1413.4 | 917.2 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 1 | 166.8 | 124.6 | -42.2 |
| install | cold | 2 | 1.7 | 3.0 | +1.3 **loss** |
| lint | cold | 15 | 480.6 | 758.7 | +278.1 **loss** |
| lint | memo | 1 | 1.0 | 0.0 | -1.0 |
| other | cold | 100 | 57.8 | 310.4 | +252.6 **loss** |
| other | memo | 24 | 0.7 | 6.7 | +6.0 **loss** |
| test | cold | 39 | 2388.6 | 2321.6 | -67.0 |
| test | warm-proc | 16 | 1287.7 | 883.3 | -404.4 |
| typecheck | cold | 3 | 40.8 | 166.0 | +125.2 **loss** |
| typecheck | memo | 1 | 10.0 | 0.1 | -9.9 |
| typecheck | warm-proc | 8 | 125.7 | 33.8 | -91.8 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s004#39 | other | cold | 0.0 | 120.0 | 0.0 | 120.0 | `grep -n '"test' package.json; grep -n '"lint\\|"fix\\|"test:ap` |
| s504#17 | test | cold | 156.0 | 275.7 | 155.9 | 119.8 | `cd .; timeout 600000 npx vitest run --reporter=dot --no-colo` |
| s003#3 | test | cold | 112.9 | 223.9 | 142.6 | 81.3 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s502#16 | lint | cold | 121.0 | 231.7 | 104.6 | 127.1 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s006#2 | typecheck | cold | 0.0 | 102.2 | 0.0 | 102.2 | `sed -n 80,200p package.json && cat AGENTS.md && ls packages ` |
| s016#1 | other | cold | 0.0 | 83.8 | 0.0 | 83.8 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s502#3 | test | warm-proc | 118.5 | 197.2 | - | - | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s008#3 | test | cold | 189.4 | 251.2 | 144.5 | 106.7 | `timeout 580000 npx vitest run --watch=false 2>&1 \| tail -150` |
| s016#10 | lint | cold | 40.4 | 91.6 | 91.6 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#8 | lint | cold | 107.5 | 152.5 | 93.3 | 59.2 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |

### Fair accounting

(a) tool-wait per agent session, the 10 sessions finished on both sides: baseline mean 456 s (median 462) vs keel mean 461 s (median 431)

| session | baseline s | keel s |
|---|---|---|
| s001 | 722 | 397 |
| s002 | 594 | 610 |
| s003 | 501 | 345 |
| s004 | 528 | 670 |
| s006 | 356 | 314 |
| s008 | 429 | 435 |
| s012 | 383 | 422 |
| s016 | 283 | 427 |
| s502 | 270 | 479 |
| s504 | 496 | 511 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 6 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 5139 (think 530) |
| sandbox-seconds, as replayed | 4693 | 4051 |
| $ as replayed | $0.0469 | $0.0810 |
| sandbox-seconds, real think time | 5132 | 4776 |
| $ with real think time | $0.0513 | $0.0955 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 6 x large (48 vCPU) / CPU-bound ESTIMATE at equal $ (x 48/27 vCPU; not measured) | 4562 | 4608 / 8193 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | 13692.5 | 11822.5 |
| CPU-s of the tool processes (rusage) | 13366.5 | 10320.1 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
