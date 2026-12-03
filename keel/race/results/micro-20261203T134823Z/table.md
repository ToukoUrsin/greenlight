# keel race micro-20261203T134823Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 6888 entries (emptied before the run).

Sessions finished: baseline 10/10, keel 10/10

### Calls finished on both sides (121): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 121 (0) | 121 (0) |
| **total tool-wait s** | **2362.9** | **1287.9** |
| raw client wall s (incl. transport) | 2406.3 | 1302.9 |
| transport s = client wall - server ms (excluded above, both sides) | 43.4 | 15.0 |
| identical to recorded output / compared | 63 / 121 (mismatch 58) | 62 / 121 (mismatch 59) |
| same exit code | 121 / 121 | 121 / 121 |
| served how | cold 121 | cold 118, warm-proc 3 |
| other p50 / p95 s (n) | 0.01 / 0.03 (87) | 0.05 / 0.12 (87) |
| test p50 / p95 s (n) | 27.99 / 191.90 (32) | 24.12 / 90.43 (32) |
| typecheck p50 / p95 s (n) | 0.01 / 11.32 (2) | 0.08 / 0.35 (2) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 121 (0) |
| **total tool-wait s** | **4561.5** | **1287.9** |
| raw client wall s (incl. transport) | 4652.2 | 1302.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 15.0 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 62 / 121 (mismatch 59) |
| same exit code | 208 / 210 | 121 / 121 |
| served how | cold 210 | cold 118, warm-proc 3 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | - |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | - |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | - |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.05 / 0.12 (87) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 24.12 / 90.43 (32) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 0.08 / 0.35 (2) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **102 / 121**, same exit code: 121 / 121

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 10 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 5 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| TEST VERDICT differs | 3 | s504 #2 `sed -n 80,200p package.json && cat AGENTS.md && ti` FAIL only on baseline ['packages/excalidraw/tests/element/frame.test.tsx > adding elements to frames > dragging elements into the frame > should not drag an element into a frame behind a non-frame element', "packages/excalidraw/tests/element/frame.test.tsx > arrows in frames > should take an arrow out of its frame when what it's bound to in it leaves it"]; only on keel ['packages/excalidraw/wysiwyg/textWysiwyg.test.tsx > textWysiwyg > autoResize handle > snaps the dragged side of a text being edited to other elements', 'packages/math/tests/curve.test.ts > Math curve > line segment intersection > can be detected where the determinant is overly precise']; summary ['Tests  48 failed \| 2922 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  48 failed \| 2922 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **112 / 121**; unexplained or verdict-changing differences: **3**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| other | 87 | 1.1 | 5.0 | 4.58x **keel loses** |
| test | 32 | 2350.5 | 1282.4 | 0.55x |
| typecheck | 2 | 11.3 | 0.4 | 0.04x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 118 | 2057.1 | 1190.4 |
| warm-proc | 3 | 305.9 | 97.4 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 87 | 1.1 | 5.0 | +3.9 **loss** |
| test | cold | 30 | 2056.0 | 1185.4 | -870.6 |
| test | warm-proc | 2 | 294.5 | 97.1 | -197.4 |
| typecheck | cold | 1 | 0.0 | 0.1 | +0.1 **loss** |
| typecheck | warm-proc | 1 | 11.3 | 0.3 | -11.0 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s006#3 | test | cold | 132.4 | 168.8 | 168.8 | 0.0 | `timeout 900 node_modules/.bin/vitest run 2>&1 \| tail -150` |
| s012#12 | test | cold | 5.4 | 38.3 | 4.7 | 33.6 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s006#6 | test | cold | 8.9 | 19.8 | 19.8 | 0.0 | `timeout 600 node_modules/.bin/vitest run packages/excalidraw` |
| s006#13 | test | cold | 5.7 | 12.1 | 12.1 | 0.0 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s003#11 | test | cold | 10.8 | 15.0 | 15.0 | 0.0 | `timeout 600 npx vitest run packages/excalidraw/components/St` |
| s003#7 | test | cold | 7.2 | 9.4 | 9.4 | 0.0 | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s504#18 | test | cold | 1.0 | 1.3 | 1.2 | 0.0 | `cd .; timeout 600000 npx vitest run --reporter=verbose --no-` |
| s504#4 | test | cold | 1.7 | 1.8 | 1.8 | 0.0 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s006#1 | other | cold | 0.0 | 0.2 | 0.2 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json 2` |
| s006#5 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `cat packages/excalidraw/tests/helpers/mocks.ts 2>/dev/null \|` |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 20 x large |
| agent session time, sum (recorded think + tool wait) s | 5092 (think 530) | 1288 (think 0) |
| sandbox-seconds, as replayed | 4693 | 4151 |
| $ as replayed | $0.0469 | $0.0830 |
| sandbox-seconds, real think time | 5132 | 4039 |
| $ with real think time | $0.0513 | $0.0808 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.0456 (4562 s) | $0.0251 (1254 s) |
| run span s (first call to last session end) | 729 | 208 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 34; baseline s for those; keel s | - | 0; 0 s; 0 s |
| (c) equal $: the baseline's spend buys this many large machines for its 746 s run | - | 3.4 x large (27 vCPU; baseline used 40) |
| like-for-like tool-wait s: keel measured on 20 x large (160 vCPU) / CPU-bound ESTIMATE at equal $ (x 160/27 vCPU; not measured) | 2363 | 1288 / 7632 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 6512.5 |
| CPU-s of the tool processes (rusage) | 13366.5 | 6505.4 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
