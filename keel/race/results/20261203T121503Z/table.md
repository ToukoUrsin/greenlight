# keel race 20261203T121503Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 100, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 704 entries (emptied before the run).

Sessions finished: baseline 100/100, keel 54/100

### Calls finished on both sides (1329): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1329 (0) | 1329 (0) |
| **total tool-wait s** | **28714.7** | **70590.6** |
| raw client wall s (incl. transport) | 29353.0 | 70721.3 |
| transport s = client wall - server ms (excluded above, both sides) | 638.3 | 130.6 |
| identical to recorded output / compared | 686 / 1329 (mismatch 643) | 679 / 1329 (mismatch 650) |
| same exit code | 1297 / 1329 | 1299 / 1329 |
| served how | cold 1329 | cold 1000, dedupe 2, memo 77, warm-proc 250 |
| format p50 / p95 s (n) | 4.80 / 113.40 (4) | 9.71 / 505.78 (4) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 1.24 / 1.29 (3) |
| lint p50 / p95 s (n) | 7.52 / 85.48 (53) | 13.74 / 281.36 (53) |
| other p50 / p95 s (n) | 0.01 / 0.08 (791) | 0.03 / 0.27 (791) |
| test p50 / p95 s (n) | 14.29 / 213.35 (386) | 47.84 / 674.35 (386) |
| typecheck p50 / p95 s (n) | 16.82 / 123.20 (92) | 3.99 / 435.75 (92) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1654 (16) | 1422 (27) |
| **total tool-wait s** | **43173.0** | **75347.4** |
| raw client wall s (incl. transport) | 43964.4 | 75486.1 |
| transport s = client wall - server ms (excluded above, both sides) | 791.4 | 138.7 |
| identical to recorded output / compared | 839 / 1638 (mismatch 799) | 708 / 1395 (mismatch 687) |
| same exit code | 1599 / 1638 | 1365 / 1395 |
| served how | cold 1638, error 16 | cold 1057, dedupe 2, error 27, memo 78, warm-proc 258 |
| format p50 / p95 s (n) | 4.80 / 212.78 (9) | 9.71 / 505.78 (4) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 1.24 / 1.29 (3) |
| lint p50 / p95 s (n) | 19.60 / 165.65 (82) | 13.74 / 281.36 (53) |
| other p50 / p95 s (n) | 0.01 / 0.08 (925) | 0.03 / 0.26 (834) |
| test p50 / p95 s (n) | 16.87 / 214.73 (498) | 52.99 / 674.35 (404) |
| typecheck p50 / p95 s (n) | 16.82 / 186.27 (121) | 4.09 / 480.52 (97) |

### Excluding the 78 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1252 (0) | 1252 (0) |
| **total tool-wait s** | **28713.6** | **70589.0** |
| raw client wall s (incl. transport) | 29328.6 | 70712.5 |
| transport s = client wall - server ms (excluded above, both sides) | 615.0 | 123.5 |
| identical to recorded output / compared | 639 / 1252 (mismatch 613) | 632 / 1252 (mismatch 620) |
| same exit code | 1223 / 1252 | 1225 / 1252 |
| served how | cold 1252 | cold 1000, dedupe 2, warm-proc 250 |
| format p50 / p95 s (n) | 4.80 / 113.40 (4) | 9.71 / 505.78 (4) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 1.24 / 1.29 (3) |
| lint p50 / p95 s (n) | 7.52 / 85.48 (53) | 13.74 / 281.36 (53) |
| other p50 / p95 s (n) | 0.01 / 0.09 (715) | 0.03 / 0.30 (715) |
| test p50 / p95 s (n) | 14.29 / 213.35 (386) | 47.84 / 674.35 (386) |
| typecheck p50 / p95 s (n) | 16.82 / 130.13 (91) | 3.99 / 480.52 (91) |

### keel vs baseline on the same calls

normalised output identical: **1084 / 1329**, same exit code: 1327 / 1329

| class of difference | calls | example |
|---|---|---|
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 102 | s512 #3 `timeout 900 npx vitest run 2>&1 \| tail -150`  |
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 68 | s006 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| TEST VERDICT differs | 39 | s017-r1 #4 `timeout 900 pnpm test:app --watch=false 2>&1 \| tai` FAIL only on baseline ['Sidebar > <Sidebar.Header/> > <Sidebar.Header> should render close button <D>']; only on keel -; summary ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 17 | s022-r1 #2 `sed -n 80,140p package.json && ls node_modules \| h`  |
| unexplained | 16 | s022-r1 #16 `find / -name "useFontCatalog*" -not -path "*/proc/` line 4: baseline `app_constants.ts` / keel `<ROOT>/packages/excalidraw/components/FontPicker/useFontCata` |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 3 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **1169 / 1329**; unexplained or verdict-changing differences: **55**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 4 | 120.8 | 523.3 | 4.33x **keel loses** |
| install | 3 | 3.8 | 3.7 | 1.00x |
| lint | 53 | 1580.9 | 4017.6 | 2.54x **keel loses** |
| other | 791 | 339.7 | 1952.2 | 5.75x **keel loses** |
| test | 386 | 23799.6 | 58671.7 | 2.47x **keel loses** |
| typecheck | 92 | 2870.0 | 5422.1 | 1.89x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 1000 | 12893.2 | 40797.2 |
| dedupe | 2 | 236.3 | 737.9 |
| memo | 77 | 1.1 | 1.6 |
| warm-proc | 250 | 15584.2 | 29053.9 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 4 | 120.8 | 523.3 | +402.5 **loss** |
| install | cold | 3 | 3.8 | 3.7 | -0.0 |
| lint | cold | 53 | 1580.9 | 4017.6 | +2436.8 **loss** |
| other | cold | 715 | 338.6 | 1950.6 | +1612.0 **loss** |
| other | memo | 76 | 1.1 | 1.6 | +0.5 **loss** |
| test | cold | 200 | 9074.1 | 29878.2 | +20804.2 **loss** |
| test | dedupe | 2 | 236.3 | 737.9 | +501.6 **loss** |
| test | warm-proc | 184 | 14489.3 | 28055.6 | +13566.3 **loss** |
| typecheck | cold | 25 | 1775.1 | 4423.7 | +2648.7 **loss** |
| typecheck | memo | 1 | 0.0 | 0.0 | -0.0 |
| typecheck | warm-proc | 66 | 1095.0 | 998.4 | -96.6 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| w010#12 | test | cold | 10.2 | 764.6 | 82.2 | 682.3 | `(timeout 900000 npx vitest run > /tmp/full1.log 2>&1 &) ; ls` |
| w042#2 | test | cold | 116.3 | 865.1 | 132.1 | 733.0 | `grep -E '"test[^"]*"\|"fix\|"lint' package.json; timeout 60000` |
| s027#18 | test | warm-proc | 92.1 | 824.0 | - | - | `timeout 600000 pnpm test:app --watch=false 2>&1 \| grep -E "F` |
| s005#5 | test | warm-proc | 27.4 | 756.1 | - | - | `timeout 600000 pnpm vitest run packages/history packages/exc` |
| s011#3 | test | warm-proc | 7.6 | 703.9 | - | - | `timeout 580 npx vitest run packages/excalidraw/tests/renderE` |
| w019#8 | typecheck | cold | 130.1 | 810.8 | 95.4 | 715.4 | `npx vitest --watch=false 2>&1 \| grep -E "FAIL\|Test Files\|Tes` |
| s527#11 | typecheck | cold | 153.8 | 824.0 | 94.3 | 729.6 | `npx vitest run --watch=false 2>&1 \| grep -E "Test Files\|Test` |
| s009#7 | test | warm-proc | 6.6 | 674.4 | - | - | `timeout 600 pnpm exec vitest run packages/excalidraw/tests/r` |
| s006-r1#27 | test | cold | 105.2 | 766.6 | 67.7 | 698.9 | `timeout 900 node_modules/.bin/vitest run 2>&1 \| sed 's/\x1b\` |
| s032#3 | test | cold | 145.7 | 788.9 | 86.2 | 702.7 | `timeout 900000 npx vitest --run --reporter=dot 2>&1 \| sed 's` |

### Fair accounting

(a) tool-wait per agent session, the 51 sessions finished on both sides: baseline mean 391 s (median 354) vs keel mean 778 s (median 767)

| session | baseline s | keel s |
|---|---|---|
| s002 | 460 | 1169 |
| s003 | 386 | 566 |
| s003-r1 | 684 | 445 |
| s004 | 346 | 729 |
| s004-r1 | 670 | 719 |
| s006 | 659 | 1025 |
| s006-r1 | 282 | 1088 |
| s007 | 630 | 1161 |
| s007-r1 | 407 | 966 |
| s008 | 519 | 421 |
| s008-r1 | 283 | 757 |
| s011 | 441 | 1217 |
| s011-r1 | 350 | 253 |
| s012 | 361 | 929 |
| s012-r1 | 329 | 1276 |
| s016-r1 | 334 | 932 |
| s018 | 480 | 1419 |
| s018-r1 | 370 | 1478 |
| s019 | 264 | 548 |
| s020 | 544 | 412 |
| s027 | 204 | 924 |
| s031 | 328 | 1438 |
| s035 | 629 | 1216 |
| s036 | 371 | 584 |
| s038 | 370 | 979 |
| s039 | 573 | 1218 |
| s040 | 222 | 550 |
| s044 | 452 | 424 |
| s047 | 645 | 881 |
| s048 | 364 | 946 |
| s055 | 244 | 216 |
| s056 | 313 | 1300 |
| s060 | 490 | 403 |
| s075 | 353 | 1014 |
| s502 | 503 | 214 |
| s507 | 390 | 403 |
| s508 | 315 | 502 |
| s511 | 304 | 355 |
| s512 | 488 | 246 |
| s516 | 409 | 767 |
| s523 | 231 | 355 |
| s524 | 288 | 458 |
| s527 | 333 | 1111 |
| s532 | 342 | 369 |
| s535 | 354 | 829 |
| w011 | 253 | 524 |
| w015 | 279 | 645 |
| w019 | 256 | 1188 |
| w087 | 284 | 819 |
| w091 | 264 | 254 |
| w511 | 291 | 1029 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 100 x default (one per agent) | 6 x large |
| agent session time, sum (recorded think + tool wait) s | 47224 (think 4051) | 77304 (think 1956) |
| sandbox-seconds, as replayed | 44358 | 8953 |
| $ as replayed | $0.4436 | $0.1791 |
| sandbox-seconds, real think time | 47575 | 9304 |
| $ with real think time | $0.4757 | $0.1861 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.4317 (43173 s) | $0.4615 (23076 s) |
| run span s (first call to last session end) | 1017 | 1492 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 554; baseline s for those; keel s | - | 3; 236 s; 738 s |
| (c) equal $: the baseline's spend buys this many large machines for its 1087 s run | - | 21.9 x large (175 vCPU; baseline used 400) |
| like-for-like tool-wait s: keel measured on 6 x large (48 vCPU) / CPU-bound ESTIMATE at equal $ (x 48/175 vCPU; not measured) | 28715 | 70591 / 19362 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | 129161.8 | 51018.5 |
| CPU-s of the tool processes (rusage) | 124285.3 | 42061.9 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 3.5 s (measured at pool creation).
