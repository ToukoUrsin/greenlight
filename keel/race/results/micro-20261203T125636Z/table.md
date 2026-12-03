# keel race micro-20261203T125636Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 5 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 10/10, keel 10/10

### Calls finished on both sides (210): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **1900.9** |
| raw client wall s (incl. transport) | 4652.2 | 1917.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 17.0 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 99 / 210 (mismatch 111) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 185, warm-proc 25 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 56.68 / 56.68 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.76 / 1.11 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 1.52 / 67.08 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.04 / 0.13 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 7.08 / 99.36 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 0.94 / 14.50 (12) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **1900.9** |
| raw client wall s (incl. transport) | 4652.2 | 1917.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 17.0 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 99 / 210 (mismatch 111) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 185, warm-proc 25 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 56.68 / 56.68 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.76 / 1.11 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 1.52 / 67.08 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.04 / 0.13 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 7.08 / 99.36 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 0.94 / 14.50 (12) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **177 / 210**, same exit code: 210 / 210

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 21 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 8 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| TEST VERDICT differs | 1 | s006 #3 `timeout 900 node_modules/.bin/vitest run 2>&1 \| ta` FAIL only on baseline ['Test <MermaidToExcalidraw/> > should open mermaid popup when active tool is mermaid <D>', 'Test <MermaidToExcalidraw/> > should show a load error when a diagram chunk fails to load <D>']; only on keel ["mermaid labels measured with the host's render environment > when inserting from the mermaid dialog <D>"]; summary ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **200 / 210**; unexplained or verdict-changing differences: **1**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 1 | 166.8 | 56.7 | 0.34x |
| install | 2 | 1.7 | 1.9 | 1.10x **keel loses** |
| lint | 16 | 481.7 | 219.1 | 0.45x |
| other | 124 | 58.5 | 53.6 | 0.92x |
| test | 55 | 3676.3 | 1517.6 | 0.41x |
| typecheck | 12 | 176.5 | 52.1 | 0.30x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 185 | 2958.6 | 1553.5 |
| warm-proc | 25 | 1603.0 | 347.5 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 1 | 166.8 | 56.7 | -110.2 |
| install | cold | 2 | 1.7 | 1.9 | +0.2 **loss** |
| lint | cold | 16 | 481.7 | 219.1 | -262.6 |
| other | cold | 124 | 58.5 | 53.6 | -4.9 |
| test | cold | 39 | 2209.1 | 1194.5 | -1014.6 |
| test | warm-proc | 16 | 1467.3 | 323.1 | -1144.2 |
| typecheck | cold | 3 | 40.8 | 27.7 | -13.1 |
| typecheck | warm-proc | 9 | 135.7 | 24.3 | -111.3 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s003#7 | test | cold | 7.2 | 63.6 | 6.3 | 57.2 | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s006#13 | test | cold | 5.7 | 56.1 | 5.4 | 50.7 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s016#10 | lint | cold | 40.4 | 44.2 | 44.2 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s002#20 | test | cold | 3.8 | 6.1 | 6.1 | 0.0 | `sed -i 's/API.getElements()/window.h.elements/; s/API.getApp` |
| s002#18 | test | cold | 3.8 | 5.5 | 5.5 | 0.0 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s016#7 | typecheck | cold | 13.2 | 14.5 | 14.5 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s003#21 | test | cold | 5.8 | 7.0 | 7.0 | 0.0 | `timeout 600 npx vitest run packages/excalidraw/tests/drawSha` |
| s001#11 | other | cold | 33.9 | 35.0 | 35.0 | 0.0 | `for i in 1 2 3; do timeout 300 pnpm exec vitest --run packag` |
| s003#23 | lint | cold | 1.4 | 2.3 | 2.3 | 0.0 | `ls -la node_modules/@typescript-eslint 2>/dev/null; ls -la n` |
| s002#12 | test | cold | 10.7 | 11.5 | 11.5 | 0.0 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |

### Fair accounting

(a) tool-wait per agent session, the 10 sessions finished on both sides: baseline mean 456 s (median 462) vs keel mean 190 s (median 158)

| session | baseline s | keel s |
|---|---|---|
| s001 | 722 | 355 |
| s002 | 594 | 327 |
| s003 | 501 | 152 |
| s004 | 528 | 250 |
| s006 | 356 | 132 |
| s008 | 429 | 76 |
| s012 | 383 | 164 |
| s016 | 283 | 130 |
| s502 | 270 | 103 |
| s504 | 496 | 212 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 14 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 2431 (think 530) |
| sandbox-seconds, as replayed | 4693 | 4990 |
| $ as replayed | $0.0469 | $0.0998 |
| sandbox-seconds, real think time | 5132 | 5771 |
| $ with real think time | $0.0513 | $0.1154 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.0456 (4562 s) | $0.0358 (1790 s) |
| run span s (first call to last session end) | 729 | 356 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 83; baseline s for those; keel s | - | 0; 0 s; 0 s |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 14 x large (112 vCPU) / CPU-bound ESTIMATE at equal $ (x 112/27 vCPU; not measured) | 4562 | 1901 / 7885 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 8002.4 |
| CPU-s of the tool processes (rusage) | 13366.5 | 7983.1 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
