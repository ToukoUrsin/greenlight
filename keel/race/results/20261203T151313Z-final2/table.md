# keel race 20261203T151313Z-final2

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 100, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 0 entries (emptied before the run).

Sessions finished: baseline 100/100, keel 100/100

### Calls finished on both sides (1514): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1514 (0) | 1514 (0) |
| **total tool-wait s** | **39670.4** | **19306.7** |
| raw client wall s (incl. transport) | 40401.3 | 19470.0 |
| transport s = client wall - server ms (excluded above, both sides) | 730.9 | 163.2 |
| identical to recorded output / compared | 762 / 1514 (mismatch 752) | 746 / 1514 (mismatch 768) |
| same exit code | 1481 / 1514 | 1483 / 1514 |
| served how | cold 1514 | cold 866, memo 140, warm-proc 508 |
| format p50 / p95 s (n) | 113.40 / 212.78 (8) | 3.39 / 7.05 (8) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 2.20 / 2.74 (3) |
| lint p50 / p95 s (n) | 7.29 / 173.37 (70) | 2.32 / 80.52 (70) |
| other p50 / p95 s (n) | 0.01 / 0.07 (865) | 0.12 / 0.39 (865) |
| test p50 / p95 s (n) | 17.00 / 215.39 (459) | 4.38 / 187.38 (459) |
| typecheck p50 / p95 s (n) | 17.29 / 189.66 (109) | 2.57 / 70.39 (109) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1654 (16) | 1614 (27) |
| **total tool-wait s** | **43173.0** | **20704.0** |
| raw client wall s (incl. transport) | 43964.4 | 20875.9 |
| transport s = client wall - server ms (excluded above, both sides) | 791.4 | 171.8 |
| identical to recorded output / compared | 839 / 1638 (mismatch 799) | 783 / 1587 (mismatch 804) |
| same exit code | 1599 / 1638 | 1556 / 1587 |
| served how | cold 1638, error 16 | cold 915, error 27, memo 142, warm-proc 530 |
| format p50 / p95 s (n) | 4.80 / 212.78 (9) | 3.39 / 7.05 (8) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 2.20 / 2.74 (3) |
| lint p50 / p95 s (n) | 19.60 / 165.65 (82) | 2.32 / 80.52 (70) |
| other p50 / p95 s (n) | 0.01 / 0.08 (925) | 0.13 / 0.38 (912) |
| test p50 / p95 s (n) | 16.87 / 214.73 (498) | 4.40 / 192.70 (480) |
| typecheck p50 / p95 s (n) | 16.82 / 186.27 (121) | 2.62 / 70.39 (114) |

### Excluding the 142 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1374 (0) | 1374 (0) |
| **total tool-wait s** | **39572.8** | **19302.8** |
| raw client wall s (incl. transport) | 40253.6 | 19453.7 |
| transport s = client wall - server ms (excluded above, both sides) | 680.9 | 150.9 |
| identical to recorded output / compared | 679 / 1374 (mismatch 695) | 663 / 1374 (mismatch 711) |
| same exit code | 1350 / 1374 | 1352 / 1374 |
| served how | cold 1374 | cold 866, warm-proc 508 |
| format p50 / p95 s (n) | 113.40 / 212.78 (8) | 3.39 / 7.05 (8) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 2.20 / 2.74 (3) |
| lint p50 / p95 s (n) | 7.52 / 173.37 (68) | 2.67 / 80.52 (68) |
| other p50 / p95 s (n) | 0.01 / 0.07 (729) | 0.15 / 0.50 (729) |
| test p50 / p95 s (n) | 17.00 / 215.39 (458) | 4.38 / 187.38 (458) |
| typecheck p50 / p95 s (n) | 17.50 / 189.66 (108) | 2.62 / 70.39 (108) |

### keel vs baseline on the same calls

normalised output identical: **1247 / 1514**, same exit code: 1512 / 1514

| class of difference | calls | example |
|---|---|---|
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 102 | s040 #2 `grep -n '"test' package.json; cat AGENTS.md \| head`  |
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 80 | s003 #1 `ls -la && cat package.json \| head -80 && ls node_m`  |
| TEST VERDICT differs | 47 | s003-r1 #3 `timeout 900 npx vitest run 2>&1 \| tail -150` FAIL only on baseline ['packages/excalidraw/components/Stats/stats.test.tsx > stats for a non-generic element > image element']; only on keel ['packages/excalidraw/tests/stickyNotes.test.tsx > sticky notes > Stats > keeps the base height on a width edit and scales the ceiling on a group edit']; summary ['Tests  10 failed \| 2960 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  10 failed \| 2960 passed \| 47 skipped \| 1 todo (3018)'] |
| unexplained | 24 | s022 #22 `grep -E "^ FAIL\|AssertionError\|Error:" /tmp/vitest` line 1: baseline `Error: Image cache update resulted with an error.` / keel `Error restoring element: Error: FORBIDDEN!` |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 12 | s022 #2 `sed -n 80,140p package.json && ls node_modules \| h`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 2 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **1339 / 1514**; unexplained or verdict-changing differences: **71**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 8 | 673.9 | 27.0 | 0.04x |
| install | 3 | 3.8 | 6.6 | 1.76x **keel loses** |
| lint | 70 | 2873.6 | 977.3 | 0.34x |
| other | 865 | 182.9 | 295.6 | 1.62x **keel loses** |
| test | 459 | 31456.0 | 16543.8 | 0.53x |
| typecheck | 109 | 4480.2 | 1456.5 | 0.33x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 866 | 7473.3 | 9656.2 |
| memo | 140 | 97.6 | 3.9 |
| warm-proc | 508 | 32099.5 | 9646.6 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 4 | 8.0 | 12.6 | +4.6 **loss** |
| format | warm-proc | 4 | 665.9 | 14.4 | -651.5 |
| install | cold | 3 | 3.8 | 6.6 | +2.9 **loss** |
| lint | cold | 61 | 1619.7 | 885.8 | -733.9 |
| lint | memo | 2 | 91.3 | 0.0 | -91.3 |
| lint | warm-proc | 7 | 1162.5 | 91.5 | -1071.1 |
| other | cold | 724 | 79.0 | 262.0 | +183.0 **loss** |
| other | memo | 136 | 6.3 | 3.9 | -2.4 |
| other | warm-proc | 5 | 97.5 | 29.7 | -67.8 |
| test | cold | 65 | 5762.6 | 8488.4 | +2725.7 **loss** |
| test | memo | 1 | 0.0 | 0.0 | -0.0 |
| test | warm-proc | 393 | 25693.4 | 8055.4 | -17638.0 |
| typecheck | cold | 9 | 0.1 | 0.8 | +0.6 **loss** |
| typecheck | memo | 1 | 0.0 | 0.0 | -0.0 |
| typecheck | warm-proc | 99 | 4480.1 | 1455.7 | -3024.4 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| w079#3 | test | cold | 77.4 | 317.2 | 314.6 | 2.6 | `timeout 600000 npx vitest run 2>&1 \| grep -E "FAIL\|✗\|×\|Asser` |
| s005-r1#10 | test | cold | 1.1 | 222.8 | 222.8 | 0.0 | `nproc; uptime; timeout 600000 pnpm vitest run --maxWorkers=2` |
| w015#3 | test | cold | 67.1 | 275.0 | 275.0 | 0.0 | `timeout 600000 pnpm test:app --watch=false 2>&1 \| grep -E "F` |
| s015#2 | test | cold | 178.8 | 370.1 | 370.1 | 0.0 | `grep -E '"test[^"]*"\|"fix' package.json; timeout 600000 npx ` |
| s036#3 | test | cold | 159.6 | 337.7 | 334.8 | 2.8 | `grep -n '"test\\|"fix\\|lint\\|typecheck' package.json \| head -` |
| s523#17 | typecheck | warm-proc | 19.8 | 192.0 | 192.0 | 0.0 | `(timeout 600 npx vitest run packages/excalidraw/tests/intera` |
| s012#3 | test | cold | 137.3 | 308.5 | 308.5 | 0.0 | `timeout 900000 pnpm test:app --watch=false 2>&1 \| grep -v "^` |
| s043#14 | typecheck | warm-proc | 189.7 | 358.0 | 353.6 | 4.4 | `pnpm test:typecheck >/tmp/tc.log 2>&1; echo "typecheck exit ` |
| s008#7 | test | cold | 9.3 | 148.6 | 111.2 | 37.4 | `timeout 300000 npx vitest run --watch=false packages/excalid` |
| s030#2 | test | cold | 151.8 | 287.8 | 287.8 | 0.0 | `timeout 580000 pnpm test:update --run 2>&1 \| tail -150` |

### Fair accounting

(a) tool-wait per agent session, the 84 sessions finished on both sides: baseline mean 445 s (median 388) vs keel mean 198 s (median 192)

| session | baseline s | keel s |
|---|---|---|
| s001 | 255 | 25 |
| s001-r1 | 370 | 30 |
| s002 | 460 | 46 |
| s002-r1 | 889 | 253 |
| s003 | 386 | 302 |
| s003-r1 | 684 | 236 |
| s004 | 346 | 241 |
| s004-r1 | 670 | 253 |
| s005 | 895 | 412 |
| s005-r1 | 873 | 349 |
| s006 | 659 | 149 |
| s006-r1 | 282 | 137 |
| s007 | 630 | 313 |
| s007-r1 | 407 | 315 |
| s008 | 519 | 209 |
| s008-r1 | 283 | 236 |
| s009 | 506 | 181 |
| s009-r1 | 958 | 298 |
| s011 | 441 | 206 |
| s011-r1 | 350 | 13 |
| s012 | 361 | 319 |
| s012-r1 | 329 | 140 |
| s014 | 445 | 184 |
| s014-r1 | 412 | 163 |
| s015 | 406 | 373 |
| s015-r1 | 232 | 317 |
| s016 | 402 | 359 |
| s016-r1 | 334 | 233 |
| s017 | 323 | 146 |
| s017-r1 | 345 | 229 |
| s018 | 480 | 426 |
| s018-r1 | 370 | 436 |
| s019 | 264 | 37 |
| s019-r1 | 294 | 144 |
| s020 | 544 | 409 |
| s022 | 995 | 152 |
| s022-r1 | 778 | 185 |
| s026 | 688 | 531 |
| s027 | 204 | 216 |
| s028 | 467 | 111 |
| s031 | 328 | 380 |
| s032 | 675 | 198 |
| s034 | 565 | 265 |
| s035 | 629 | 219 |
| s038 | 370 | 116 |
| s040 | 222 | 5 |
| s043 | 352 | 517 |
| s044 | 452 | 339 |
| s047 | 645 | 149 |
| s048 | 364 | 27 |
| s051 | 338 | 130 |
| s055 | 244 | 13 |
| s056 | 313 | 275 |
| s060 | 490 | 255 |
| s063 | 638 | 12 |
| s067 | 488 | 157 |
| s071 | 402 | 186 |
| s075 | 353 | 142 |
| s501 | 446 | 148 |
| s502 | 503 | 27 |
| s505 | 381 | 219 |
| s507 | 390 | 36 |
| s508 | 315 | 106 |
| s510 | 518 | 257 |
| s511 | 304 | 21 |
| s512 | 488 | 30 |
| s516 | 409 | 285 |
| s523 | 231 | 200 |
| s524 | 288 | 11 |
| s527 | 333 | 262 |
| s531 | 488 | 249 |
| s532 | 342 | 253 |
| s535 | 354 | 164 |
| w007 | 312 | 26 |
| w011 | 253 | 105 |
| w015 | 279 | 303 |
| w019 | 256 | 162 |
| w042 | 276 | 92 |
| w064 | 567 | 214 |
| w083 | 808 | 171 |
| w087 | 284 | 161 |
| w091 | 264 | 212 |
| w099 | 618 | 163 |
| w511 | 291 | 24 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 100 x default (one per agent) | 12 x large |
| agent session time, sum (recorded think + tool wait) s | 47224 (think 4051) | 24035 (think 3331) |
| sandbox-seconds, as replayed | 44358 | 6405 |
| $ as replayed | $0.4436 | $0.1281 |
| sandbox-seconds, real think time | 47575 | 6838 |
| $ with real think time | $0.4757 | $0.1368 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.4317 (43173 s) | $0.3916 (19582 s) |
| run span s (first call to last session end) | 1017 | 534 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 664; baseline s for those; keel s | - | 4; 91 s; 0 s |
| (c) equal $: the baseline's spend buys this many large machines for its 1087 s run | - | 21.9 x large (175 vCPU; baseline used 400) |
| like-for-like tool-wait s: keel measured on 12 x large (96 vCPU) / CPU-bound ESTIMATE at equal $ (x 96/175 vCPU; not measured) | 39670 | 19307 / 10591 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | 129161.8 | 24356.3 |
| CPU-s of the tool processes (rusage) | 124285.3 | 25523.1 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 3.5 s (measured at pool creation).
