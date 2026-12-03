# keel race 20261203T142359Z-keelrerun

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 100, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 2212 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 100/100, keel 100/100

Calls retried because the server was restarting (502/503/refused; tool-wait uses the server ms of the answered try): baseline 0, keel 85

### Calls finished on both sides (1143): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1143 (0) | 1143 (0) |
| **total tool-wait s** | **25157.4** | **10195.6** |
| raw client wall s (incl. transport) | 25691.4 | 10664.8 |
| transport s = client wall - server ms (excluded above, both sides) | 534.0 | 469.2 |
| identical to recorded output / compared | 569 / 1143 (mismatch 574) | 560 / 1143 (mismatch 583) |
| same exit code | 1116 / 1143 | 1116 / 1143 |
| served how | cold 1143 | cold 255, dedupe 3, memo 572, memo-state 43, warm-proc 270 |
| format p50 / p95 s (n) | 2.31 / 212.78 (7) | 3.36 / 89.95 (7) |
| install p50 / p95 s (n) | 0.58 / 1.31 (2) | 1.09 / 1.54 (2) |
| lint p50 / p95 s (n) | 6.21 / 173.37 (44) | 2.13 / 133.97 (44) |
| other p50 / p95 s (n) | 0.01 / 0.07 (712) | 0.00 / 0.26 (712) |
| test p50 / p95 s (n) | 16.87 / 215.64 (306) | 2.72 / 181.23 (306) |
| typecheck p50 / p95 s (n) | 17.09 / 123.20 (72) | 1.39 / 55.43 (72) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1654 (16) | 1513 (327) |
| **total tool-wait s** | **43173.0** | **10410.5** |
| raw client wall s (incl. transport) | 43964.4 | 10896.6 |
| transport s = client wall - server ms (excluded above, both sides) | 791.4 | 486.1 |
| identical to recorded output / compared | 839 / 1638 (mismatch 799) | 573 / 1186 (mismatch 613) |
| same exit code | 1599 / 1638 | 1159 / 1186 |
| served how | cold 1638, error 16 | cold 265, dedupe 3, error 327, memo 596, memo-state 45, warm-proc 277 |
| format p50 / p95 s (n) | 4.80 / 212.78 (9) | 3.36 / 89.95 (7) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 1.09 / 1.54 (2) |
| lint p50 / p95 s (n) | 19.60 / 165.65 (82) | 2.13 / 133.97 (44) |
| other p50 / p95 s (n) | 0.01 / 0.08 (925) | 0.00 / 0.27 (743) |
| test p50 / p95 s (n) | 16.87 / 214.73 (498) | 2.63 / 177.12 (315) |
| typecheck p50 / p95 s (n) | 16.82 / 186.27 (121) | 1.26 / 55.43 (75) |

### Excluding the 596 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 571 (0) | 571 (0) |
| **total tool-wait s** | **25086.5** | **10169.9** |
| raw client wall s (incl. transport) | 25440.1 | 10445.6 |
| transport s = client wall - server ms (excluded above, both sides) | 353.6 | 275.7 |
| identical to recorded output / compared | 206 / 571 (mismatch 365) | 197 / 571 (mismatch 374) |
| same exit code | 561 / 571 | 561 / 571 |
| served how | cold 571 | cold 255, dedupe 3, memo-state 43, warm-proc 270 |
| format p50 / p95 s (n) | 2.31 / 212.78 (6) | 3.36 / 89.95 (6) |
| install p50 / p95 s (n) | 0.58 / 1.31 (2) | 1.09 / 1.54 (2) |
| lint p50 / p95 s (n) | 7.29 / 173.37 (40) | 2.63 / 133.97 (40) |
| other p50 / p95 s (n) | 0.01 / 0.29 (151) | 0.09 / 2.02 (151) |
| test p50 / p95 s (n) | 16.87 / 215.64 (306) | 2.72 / 181.23 (306) |
| typecheck p50 / p95 s (n) | 17.50 / 133.50 (66) | 1.67 / 69.82 (66) |

### keel vs baseline on the same calls

normalised output identical: **943 / 1143**, same exit code: 1143 / 1143

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 69 | s008 #1 `ls -la && cat package.json \| head -80 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 69 | s009 #2 `timeout 900 pnpm test:update --run 2>&1 \| tail -15`  |
| TEST VERDICT differs | 25 | s006 #3 `timeout 900 node_modules/.bin/vitest run 2>&1 \| ta` FAIL only on baseline -; only on keel ['Test <MermaidToExcalidraw/> > should open mermaid popup when active tool is mermaid <D>', 'Test <MermaidToExcalidraw/> > should show a load error when a diagram chunk fails to load <D>']; summary ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] |
| unexplained | 24 | w064 #5 `sed 's/\x1b\[[0-9;]*m//g' /tmp/vt1.log > /tmp/vt1c` line 1: baseline `      1  FAIL  packages/excalidraw/tests/MermaidToExcalidraw` / keel `---` |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 11 | s028 #2 `find . -path ./node_modules -prune -o -newer packa`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 2 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **1023 / 1143**; unexplained or verdict-changing differences: **49**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 7 | 358.8 | 123.0 | 0.34x |
| install | 2 | 1.9 | 2.6 | 1.39x **keel loses** |
| lint | 44 | 1663.2 | 720.6 | 0.43x |
| other | 712 | 100.3 | 319.7 | 3.19x **keel loses** |
| test | 306 | 20615.4 | 8049.9 | 0.39x |
| typecheck | 72 | 2417.8 | 979.8 | 0.41x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 255 | 3182.8 | 6024.9 |
| dedupe | 3 | 535.0 | 443.9 |
| memo | 572 | 70.9 | 25.7 |
| memo-state | 43 | 4338.2 | 1.5 |
| warm-proc | 270 | 17030.6 | 3699.7 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 5 | 145.7 | 107.4 | -38.3 |
| format | memo | 1 | 0.3 | 0.2 | -0.1 |
| format | warm-proc | 1 | 212.8 | 15.4 | -197.4 |
| install | cold | 2 | 1.9 | 2.6 | +0.7 **loss** |
| lint | cold | 36 | 944.6 | 662.6 | -282.0 |
| lint | memo | 4 | 43.5 | 0.0 | -43.4 |
| lint | memo-state | 1 | 241.0 | 0.1 | -240.9 |
| lint | warm-proc | 3 | 434.1 | 57.9 | -376.2 |
| other | cold | 141 | 73.2 | 285.2 | +212.1 **loss** |
| other | dedupe | 1 | 0.0 | 9.0 | +9.0 **loss** |
| other | memo | 561 | 27.1 | 25.5 | -1.6 |
| other | memo-state | 9 | 0.1 | 0.1 | -0.0 |
| test | cold | 58 | 1268.7 | 4296.6 | +3027.8 **loss** |
| test | dedupe | 2 | 535.0 | 434.9 | -100.1 |
| test | memo-state | 29 | 3359.9 | 1.3 | -3358.7 |
| test | warm-proc | 217 | 15451.7 | 3317.1 | -12134.6 |
| typecheck | cold | 13 | 748.7 | 670.5 | -78.1 |
| typecheck | memo | 6 | 0.1 | 0.0 | -0.1 |
| typecheck | memo-state | 4 | 737.1 | 0.0 | -737.1 |
| typecheck | warm-proc | 49 | 931.9 | 309.2 | -622.7 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s004#12 | test | warm-proc | 4.5 | 233.6 | - | - | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s002#11 | test | warm-proc | 6.7 | 225.8 | - | - | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s006-r1#16 | test | cold | 6.1 | 197.5 | 10.2 | 187.2 | `timeout 900 node_modules/.bin/vitest run packages/excalidraw` |
| s523#17 | typecheck | warm-proc | 19.8 | 210.3 | - | - | `(timeout 600 npx vitest run packages/excalidraw/tests/intera` |
| s023#34 | test | cold | 4.4 | 193.4 | 7.4 | 186.0 | `cp packages/excalidraw/components/App.tsx /tmp/App.tsx.bak &` |
| s018-r1#30 | test | cold | 101.6 | 286.7 | 73.2 | 213.5 | `cd .; timeout 900 npx vitest --watch=false --reporter=json -` |
| s009#27 | test | cold | 4.1 | 188.4 | 7.9 | 180.6 | `cd .; F=packages/excalidraw/components/canvases/StaticCanvas` |
| s015-r1#5 | typecheck | cold | 116.1 | 299.9 | 112.1 | 187.8 | `(timeout 600000 npx vitest run > /tmp/vitest1.log 2>&1; echo` |
| s022-r1#4 | test | cold | 8.0 | 188.1 | 10.9 | 177.1 | `timeout 600000 npx vitest run packages/excalidraw/tests/cont` |
| s001-r1#11 | other | cold | 14.4 | 190.6 | 27.4 | 163.1 | `for i in 1 2 3; do timeout 300 pnpm exec vitest --run packag` |

### Fair accounting

(a) tool-wait per agent session, the 77 sessions finished on both sides: baseline mean 437 s (median 386) vs keel mean 105 s (median 29)

| session | baseline s | keel s |
|---|---|---|
| s001 | 255 | 15 |
| s001-r1 | 370 | 233 |
| s003 | 386 | 35 |
| s003-r1 | 684 | 37 |
| s005 | 895 | 0 |
| s005-r1 | 873 | 192 |
| s006 | 659 | 8 |
| s006-r1 | 282 | 339 |
| s007 | 630 | 28 |
| s007-r1 | 407 | 47 |
| s008 | 519 | 26 |
| s008-r1 | 283 | 15 |
| s009 | 506 | 497 |
| s009-r1 | 958 | 488 |
| s011 | 441 | 14 |
| s011-r1 | 350 | 13 |
| s012 | 361 | 29 |
| s012-r1 | 329 | 12 |
| s014 | 445 | 20 |
| s014-r1 | 412 | 33 |
| s015 | 406 | 106 |
| s015-r1 | 232 | 301 |
| s016 | 402 | 123 |
| s016-r1 | 334 | 199 |
| s017 | 323 | 9 |
| s017-r1 | 345 | 248 |
| s018 | 480 | 308 |
| s018-r1 | 370 | 310 |
| s019 | 264 | 22 |
| s019-r1 | 294 | 25 |
| s020 | 544 | 256 |
| s022 | 995 | 31 |
| s022-r1 | 778 | 416 |
| s023 | 707 | 543 |
| s027 | 204 | 17 |
| s028 | 467 | 14 |
| s030 | 447 | 301 |
| s032 | 675 | 47 |
| s035 | 629 | 10 |
| s038 | 370 | 160 |
| s040 | 222 | 15 |
| s044 | 452 | 35 |
| s047 | 645 | 20 |
| s048 | 364 | 5 |
| s051 | 338 | 8 |
| s055 | 244 | 5 |
| s056 | 313 | 0 |
| s060 | 490 | 0 |
| s063 | 638 | 12 |
| s067 | 488 | 256 |
| s071 | 402 | 139 |
| s075 | 353 | 24 |
| s501 | 446 | 516 |
| s502 | 503 | 160 |
| s505 | 381 | 39 |
| s507 | 390 | 29 |
| s508 | 315 | 215 |
| s510 | 518 | 0 |
| s511 | 304 | 18 |
| s512 | 488 | 14 |
| s516 | 409 | 0 |
| s523 | 231 | 215 |
| s524 | 288 | 0 |
| s527 | 333 | 20 |
| s528 | 724 | 11 |
| s531 | 488 | 226 |
| s532 | 342 | 0 |
| s535 | 354 | 30 |
| w007 | 312 | 135 |
| w011 | 253 | 18 |
| w015 | 279 | 35 |
| w019 | 256 | 11 |
| w087 | 284 | 0 |
| w091 | 264 | 30 |
| w099 | 618 | 258 |
| w103 | 299 | 27 |
| w511 | 291 | 15 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 100 x default (one per agent) | 20 x large |
| agent session time, sum (recorded think + tool wait) s | 47224 (think 4051) | 13250 (think 2839) |
| sandbox-seconds, as replayed | 44358 | 11109 |
| $ as replayed | $0.4436 | $0.2222 |
| sandbox-seconds, real think time | 47575 | 13688 |
| $ with real think time | $0.4757 | $0.2738 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.4317 (43173 s) | $0.0872 (4361 s) |
| run span s (first call to last session end) | 1017 | 555 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 434; baseline s for those; keel s | - | 48; 4917 s; 436 s |
| (c) equal $: the baseline's spend buys this many large machines for its 1087 s run | - | 21.9 x large (175 vCPU; baseline used 400) |
| like-for-like tool-wait s: keel measured on 20 x large (160 vCPU) / CPU-bound ESTIMATE at equal $ (x 160/175 vCPU; not measured) | 25157 | 10196 / 9322 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | 129161.8 | - |
| CPU-s of the tool processes (rusage) | 124285.3 | 7200.2 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 3.5 s (measured at pool creation).
