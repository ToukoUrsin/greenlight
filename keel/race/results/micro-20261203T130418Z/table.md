# keel race micro-20261203T130418Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 1601 entries (emptied before the run).

Sessions finished: baseline 10/10, keel 6/10

### Calls finished on both sides (177): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 177 (0) | 177 (0) |
| **total tool-wait s** | **3476.5** | **1885.1** |
| raw client wall s (incl. transport) | 3550.1 | 1901.2 |
| transport s = client wall - server ms (excluded above, both sides) | 73.5 | 16.2 |
| identical to recorded output / compared | 79 / 177 (mismatch 98) | 79 / 177 (mismatch 98) |
| same exit code | 175 / 177 | 175 / 177 |
| served how | cold 177 | cold 8, traced 147, warm-proc 22 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 59.02 / 59.02 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.93 / 1.68 (2) |
| lint p50 / p95 s (n) | 3.32 / 107.55 (14) | 0.79 / 74.07 (14) |
| other p50 / p95 s (n) | 0.01 / 0.04 (108) | 0.10 / 0.21 (108) |
| test p50 / p95 s (n) | 14.22 / 191.90 (43) | 10.25 / 123.33 (43) |
| typecheck p50 / p95 s (n) | 13.16 / 27.64 (9) | 0.93 / 30.47 (9) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 177 (0) |
| **total tool-wait s** | **4561.5** | **1885.1** |
| raw client wall s (incl. transport) | 4652.2 | 1901.2 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 16.2 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 79 / 177 (mismatch 98) |
| same exit code | 208 / 210 | 175 / 177 |
| served how | cold 210 | cold 8, traced 147, warm-proc 22 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 59.02 / 59.02 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.93 / 1.68 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 0.79 / 74.07 (14) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.10 / 0.21 (108) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 10.25 / 123.33 (43) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 0.93 / 30.47 (9) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **143 / 177**, same exit code: 177 / 177

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 21 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 8 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|`  |
| TEST VERDICT differs | 2 | s006 #3 `timeout 900 node_modules/.bin/vitest run 2>&1 \| ta` FAIL only on baseline ['Test <MermaidToExcalidraw/> > should open mermaid popup when active tool is mermaid <D>', 'Test <MermaidToExcalidraw/> > should show a load error when a diagram chunk fails to load <D>']; only on keel ["mermaid labels measured with the host's render environment > when inserting from the mermaid dialog <D>"]; summary ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **166 / 177**; unexplained or verdict-changing differences: **2**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 1 | 166.8 | 59.0 | 0.35x |
| install | 2 | 1.7 | 2.6 | 1.54x **keel loses** |
| lint | 14 | 374.6 | 273.6 | 0.73x |
| other | 108 | 2.0 | 12.6 | 6.45x **keel loses** |
| test | 43 | 2813.0 | 1487.2 | 0.53x |
| typecheck | 9 | 118.4 | 50.0 | 0.42x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 8 | 1274.8 | 977.0 |
| traced | 147 | 846.4 | 721.0 |
| warm-proc | 22 | 1355.4 | 187.1 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 1 | 166.8 | 59.0 | -107.8 |
| install | traced | 2 | 1.7 | 2.6 | +0.9 **loss** |
| lint | cold | 2 | 228.6 | 177.8 | -50.8 |
| lint | traced | 12 | 146.0 | 95.8 | -50.2 |
| other | traced | 108 | 2.0 | 12.6 | +10.7 **loss** |
| test | cold | 5 | 879.4 | 740.2 | -139.2 |
| test | traced | 22 | 655.9 | 565.3 | -90.6 |
| test | warm-proc | 16 | 1277.8 | 181.7 | -1096.1 |
| typecheck | traced | 3 | 40.8 | 44.6 | +3.8 **loss** |
| typecheck | warm-proc | 6 | 77.6 | 5.4 | -72.2 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s006#13 | test | traced | 5.7 | 115.6 | 8.8 | 106.8 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s002#2 | test | cold | 151.4 | 246.5 | 125.0 | 121.5 | `grep -E '"(test[^"]*\|lint[^"]*\|fix)"' package.json; timeout ` |
| s001#3 | test | cold | 216.8 | 261.0 | 127.3 | 133.7 | `timeout 580 pnpm test:app --run 2>&1 \| sed 's/\x1b\[[0-9;]*m` |
| s016#10 | lint | traced | 40.4 | 72.4 | 71.4 | 0.9 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#7 | typecheck | traced | 13.2 | 30.5 | 29.4 | 1.1 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s003#7 | test | traced | 7.2 | 21.3 | 20.4 | 0.9 | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s003#21 | test | traced | 5.8 | 17.7 | 17.5 | 0.3 | `timeout 600 npx vitest run packages/excalidraw/tests/drawSha` |
| s004#4 | test | traced | 14.2 | 22.5 | 22.1 | 0.4 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s004#5 | test | traced | 22.5 | 28.9 | 28.6 | 0.3 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s004#17 | test | traced | 8.0 | 14.2 | 13.9 | 0.2 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |

### Fair accounting

(a) tool-wait per agent session, the 6 sessions finished on both sides: baseline mean 393 s (median 406) vs keel mean 141 s (median 141)

| session | baseline s | keel s |
|---|---|---|
| s003 | 501 | 98 |
| s008 | 429 | 78 |
| s012 | 383 | 187 |
| s016 | 283 | 215 |
| s502 | 270 | 83 |
| s504 | 496 | 183 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 14 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 2108 (think 223) |
| sandbox-seconds, as replayed | 4693 | 5252 |
| $ as replayed | $0.0469 | $0.1050 |
| sandbox-seconds, real think time | 5132 | 5245 |
| $ with real think time | $0.0513 | $0.1049 |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 14 x large (112 vCPU) / CPU-bound ESTIMATE at equal $ (x 112/27 vCPU; not measured) | 3477 | 1885 / 7819 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 6898.0 |
| CPU-s of the tool processes (rusage) | 13366.5 | 6898.0 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
