# keel race 20261203T140102Z-keelrerun

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 100, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 1672 entries (emptied before the run).

Sessions finished: baseline 100/100, keel 100/100

### Calls finished on both sides (1638): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1638 (0) | 1638 (0) |
| **total tool-wait s** | **43173.0** | **30249.9** |
| raw client wall s (incl. transport) | 43964.4 | 30426.1 |
| transport s = client wall - server ms (excluded above, both sides) | 791.4 | 176.2 |
| identical to recorded output / compared | 839 / 1638 (mismatch 799) | 825 / 1638 (mismatch 813) |
| same exit code | 1599 / 1638 | 1601 / 1638 |
| served how | cold 1638 | cold 1012, memo 229, memo-state 13, warm-proc 384 |
| format p50 / p95 s (n) | 4.80 / 212.78 (9) | 1.29 / 76.82 (9) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 1.55 / 1.68 (3) |
| lint p50 / p95 s (n) | 19.60 / 165.65 (82) | 1.50 / 74.57 (82) |
| other p50 / p95 s (n) | 0.01 / 0.08 (925) | 0.05 / 0.22 (925) |
| test p50 / p95 s (n) | 16.87 / 214.73 (498) | 6.22 / 220.19 (498) |
| typecheck p50 / p95 s (n) | 16.82 / 186.27 (121) | 1.91 / 152.69 (121) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1654 (16) | 1714 (0) |
| **total tool-wait s** | **43173.0** | **32403.0** |
| raw client wall s (incl. transport) | 43964.4 | 32590.2 |
| transport s = client wall - server ms (excluded above, both sides) | 791.4 | 187.2 |
| identical to recorded output / compared | 839 / 1638 (mismatch 799) | 861 / 1714 (mismatch 853) |
| same exit code | 1599 / 1638 | 1677 / 1714 |
| served how | cold 1638, error 16 | cold 1053, memo 245, memo-state 13, warm-proc 403 |
| format p50 / p95 s (n) | 4.80 / 212.78 (9) | 1.29 / 76.82 (9) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 1.55 / 1.68 (3) |
| lint p50 / p95 s (n) | 19.60 / 165.65 (82) | 1.50 / 74.57 (83) |
| other p50 / p95 s (n) | 0.01 / 0.08 (925) | 0.05 / 0.22 (972) |
| test p50 / p95 s (n) | 16.87 / 214.73 (498) | 6.49 / 223.28 (520) |
| typecheck p50 / p95 s (n) | 16.82 / 186.27 (121) | 1.86 / 157.22 (127) |

### Excluding the 245 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 1409 (0) | 1409 (0) |
| **total tool-wait s** | **43026.0** | **30247.4** |
| raw client wall s (incl. transport) | 43737.1 | 30400.5 |
| transport s = client wall - server ms (excluded above, both sides) | 711.1 | 153.1 |
| identical to recorded output / compared | 708 / 1409 (mismatch 701) | 694 / 1409 (mismatch 715) |
| same exit code | 1379 / 1409 | 1381 / 1409 |
| served how | cold 1409 | cold 1012, memo-state 13, warm-proc 384 |
| format p50 / p95 s (n) | 4.80 / 212.78 (9) | 1.29 / 76.82 (9) |
| install p50 / p95 s (n) | 1.31 / 1.86 (3) | 1.55 / 1.68 (3) |
| lint p50 / p95 s (n) | 37.34 / 165.65 (75) | 1.78 / 74.57 (75) |
| other p50 / p95 s (n) | 0.01 / 0.09 (707) | 0.06 / 0.26 (707) |
| test p50 / p95 s (n) | 17.00 / 214.73 (496) | 6.49 / 220.19 (496) |
| typecheck p50 / p95 s (n) | 17.09 / 186.27 (119) | 2.03 / 152.69 (119) |

### keel vs baseline on the same calls

normalised output identical: **1344 / 1638**, same exit code: 1636 / 1638

| class of difference | calls | example |
|---|---|---|
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 112 | s535 #3 `pnpm test:app --run --watch=false 2>&1 \| tail -200`  |
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 81 | s001 #1 `ls -la && cat package.json \| head -80 && (git stat`  |
| TEST VERDICT differs | 48 | s006 #3 `timeout 900 node_modules/.bin/vitest run 2>&1 \| ta` FAIL only on baseline -; only on keel ['Test <MermaidToExcalidraw/> > should open mermaid popup when active tool is mermaid <D>', 'Test <MermaidToExcalidraw/> > should show a load error when a diagram chunk fails to load <D>']; summary ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] |
| unexplained | 34 | s067 #8 `sed 's/\x1b\[[0-9;]*m//g' /tmp/app.log \| grep -E "` line 1: baseline `Error: Image cache update resulted with an error.` / keel `Error restoring element: Error: FORBIDDEN!` |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 16 | s022-r1 #2 `sed -n 80,140p package.json && ls node_modules \| h`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 3 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **1441 / 1638**; unexplained or verdict-changing differences: **82**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| format | 9 | 674.6 | 87.9 | 0.13x |
| install | 3 | 3.8 | 4.1 | 1.10x **keel loses** |
| lint | 82 | 3409.1 | 1201.7 | 0.35x |
| other | 925 | 514.8 | 1556.8 | 3.02x **keel loses** |
| test | 498 | 33803.2 | 23592.0 | 0.70x |
| typecheck | 121 | 4767.7 | 3807.4 | 0.80x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 1012 | 14494.5 | 18947.0 |
| memo | 229 | 147.0 | 2.5 |
| memo-state | 13 | 1805.4 | 338.7 |
| warm-proc | 384 | 26726.1 | 10961.7 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 6 | 211.1 | 85.9 | -125.2 |
| format | memo-state | 1 | 137.3 | 0.0 | -137.3 |
| format | warm-proc | 2 | 326.2 | 2.0 | -324.2 |
| install | cold | 3 | 3.8 | 4.1 | +0.4 **loss** |
| lint | cold | 69 | 2178.7 | 858.5 | -1320.2 |
| lint | memo | 7 | 142.3 | 0.5 | -141.8 |
| lint | memo-state | 1 | 219.2 | 338.3 | +119.1 **loss** |
| lint | warm-proc | 5 | 868.9 | 4.5 | -864.5 |
| other | cold | 706 | 510.0 | 1554.8 | +1044.7 **loss** |
| other | memo | 218 | 4.7 | 2.0 | -2.7 |
| other | memo-state | 1 | 0.0 | 0.0 | -0.0 |
| test | cold | 184 | 8294.8 | 13226.6 | +4931.8 **loss** |
| test | memo | 2 | 0.0 | 0.0 | -0.0 |
| test | memo-state | 10 | 1448.9 | 0.4 | -1448.4 |
| test | warm-proc | 302 | 24059.5 | 10364.9 | -13694.6 |
| typecheck | cold | 44 | 3296.1 | 3217.1 | -79.0 |
| typecheck | memo | 2 | 0.0 | 0.0 | -0.0 |
| typecheck | warm-proc | 75 | 1471.5 | 590.3 | -881.2 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s043#14 | typecheck | cold | 189.7 | 828.1 | 123.7 | 704.3 | `pnpm test:typecheck >/tmp/tc.log 2>&1; echo "typecheck exit ` |
| w079#3 | test | warm-proc | 77.4 | 645.8 | - | - | `timeout 600000 npx vitest run 2>&1 \| grep -E "FAIL\|✗\|×\|Asser` |
| w091#18 | test | cold | 14.0 | 560.7 | 14.6 | 546.2 | `timeout 600000 pnpm exec vitest run packages/excalidraw/acti` |
| w015#3 | test | cold | 67.1 | 580.5 | 111.0 | 469.5 | `timeout 600000 pnpm test:app --watch=false 2>&1 \| grep -E "F` |
| s026#4 | test | cold | 165.2 | 582.6 | 121.0 | 461.6 | `timeout 900 npx vitest run --watch=false --reporter=json --o` |
| w010#12 | test | warm-proc | 10.2 | 357.6 | - | - | `(timeout 900000 npx vitest run > /tmp/full1.log 2>&1 &) ; ls` |
| s009#34 | other | cold | 0.0 | 323.5 | 0.1 | 323.4 | `nproc; uptime; free -g \| head -2; cd .; grep -n "testTimeout` |
| s026#7 | test | cold | 155.5 | 441.7 | 119.2 | 322.4 | `timeout 900 npx vitest run --watch=false --reporter=json --o` |
| s002-r1#23 | other | cold | 35.0 | 287.2 | 38.6 | 248.6 | `for i in 1 2 3; do timeout 600 pnpm exec vitest --run packag` |
| s014-r1#4 | test | warm-proc | 4.7 | 255.3 | - | - | `timeout 300 npx vitest run packages/excalidraw/tests/move.te` |

### Fair accounting

(a) tool-wait per agent session, the 95 sessions finished on both sides: baseline mean 454 s (median 402) vs keel mean 323 s (median 276)

| session | baseline s | keel s |
|---|---|---|
| s001 | 255 | 54 |
| s001-r1 | 370 | 643 |
| s002 | 460 | 85 |
| s002-r1 | 889 | 940 |
| s003 | 386 | 190 |
| s003-r1 | 684 | 58 |
| s004 | 346 | 77 |
| s004-r1 | 670 | 311 |
| s005 | 895 | 511 |
| s005-r1 | 873 | 433 |
| s006 | 659 | 34 |
| s006-r1 | 282 | 30 |
| s007 | 630 | 371 |
| s007-r1 | 407 | 282 |
| s008 | 519 | 18 |
| s008-r1 | 283 | 45 |
| s009 | 506 | 1220 |
| s009-r1 | 958 | 1048 |
| s011 | 441 | 8 |
| s011-r1 | 350 | 46 |
| s012 | 361 | 200 |
| s012-r1 | 329 | 202 |
| s014 | 445 | 78 |
| s014-r1 | 412 | 385 |
| s015 | 406 | 270 |
| s015-r1 | 232 | 223 |
| s016 | 402 | 112 |
| s016-r1 | 334 | 327 |
| s017 | 323 | 499 |
| s017-r1 | 345 | 123 |
| s018 | 480 | 356 |
| s018-r1 | 370 | 477 |
| s019 | 264 | 234 |
| s019-r1 | 294 | 106 |
| s020 | 544 | 238 |
| s022 | 995 | 356 |
| s022-r1 | 778 | 407 |
| s023 | 707 | 296 |
| s024 | 739 | 380 |
| s026 | 688 | 1336 |
| s027 | 204 | 29 |
| s028 | 467 | 258 |
| s030 | 447 | 579 |
| s031 | 328 | 533 |
| s032 | 675 | 61 |
| s034 | 565 | 544 |
| s035 | 629 | 346 |
| s036 | 371 | 126 |
| s038 | 370 | 351 |
| s039 | 573 | 201 |
| s040 | 222 | 318 |
| s043 | 352 | 1180 |
| s044 | 452 | 4 |
| s047 | 645 | 364 |
| s048 | 364 | 51 |
| s051 | 338 | 199 |
| s055 | 244 | 14 |
| s056 | 313 | 743 |
| s059 | 565 | 779 |
| s060 | 490 | 276 |
| s063 | 638 | 217 |
| s067 | 488 | 120 |
| s071 | 402 | 240 |
| s075 | 353 | 408 |
| s501 | 446 | 320 |
| s502 | 503 | 378 |
| s505 | 381 | 449 |
| s507 | 390 | 172 |
| s508 | 315 | 422 |
| s510 | 518 | 131 |
| s511 | 304 | 35 |
| s512 | 488 | 214 |
| s516 | 409 | 238 |
| s523 | 231 | 356 |
| s524 | 288 | 23 |
| s527 | 333 | 245 |
| s528 | 724 | 116 |
| s531 | 488 | 382 |
| s532 | 342 | 35 |
| s535 | 354 | 246 |
| w003 | 433 | 347 |
| w007 | 312 | 124 |
| w010 | 513 | 768 |
| w011 | 253 | 281 |
| w015 | 279 | 790 |
| w019 | 256 | 295 |
| w042 | 276 | 363 |
| w064 | 567 | 287 |
| w079 | 400 | 713 |
| w083 | 808 | 459 |
| w087 | 284 | 114 |
| w091 | 264 | 776 |
| w099 | 618 | 258 |
| w103 | 299 | 359 |
| w511 | 291 | 34 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 100 x default (one per agent) | 20 x large |
| agent session time, sum (recorded think + tool wait) s | 47224 (think 4051) | 36579 (think 4176) |
| sandbox-seconds, as replayed | 44358 | 26770 |
| $ as replayed | $0.4436 | $0.5354 |
| sandbox-seconds, real think time | 47575 | 27486 |
| $ with real think time | $0.4757 | $0.5497 |
| $ per use (calls only, queue/idle excluded): baseline = command s x 1 default; keel = run s x 1 large per call (upper bound) | $0.4317 (43173 s) | $0.3389 (16944 s) |
| run span s (first call to last session end) | 1017 | 1339 |
| heavy calls (test/typecheck/lint) keel answered without running them (memo, dedupe, memo-state/file): calls of 730; baseline s for those; keel s | - | 22; 1810 s; 339 s |
| (c) equal $: the baseline's spend buys this many large machines for its 1087 s run | - | 21.9 x large (175 vCPU; baseline used 400) |
| like-for-like tool-wait s: keel measured on 20 x large (160 vCPU) / CPU-bound ESTIMATE at equal $ (x 160/175 vCPU; not measured) | 43173 | 30250 / 27657 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | 129161.8 | 41830.1 |
| CPU-s of the tool processes (rusage) | 124285.3 | 41820.9 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 3.5 s (measured at pool creation).
