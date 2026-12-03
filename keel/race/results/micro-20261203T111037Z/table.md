# keel race micro-20261203T111037Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 3 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 3/3

### Calls finished on both sides (34): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 34 (0) | 34 (0) |
| **total tool-wait s** | **437.5** | **642.5** |
| raw client wall s (incl. transport) | 448.5 | 645.0 |
| transport s = client wall - server ms (excluded above, both sides) | 11.0 | 2.5 |
| identical to recorded output / compared | 13 / 34 (mismatch 21) | 13 / 34 (mismatch 21) |
| same exit code | 34 / 34 | 34 / 34 |
| served how | cold 34 | cold 34 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.69 / 0.69 (1) |
| lint p50 / p95 s (n) | 1.04 / 1.04 (1) | 1.48 / 1.48 (1) |
| other p50 / p95 s (n) | 0.01 / 0.09 (24) | 0.01 / 0.42 (24) |
| test p50 / p95 s (n) | 118.50 / 139.00 (5) | 127.75 / 169.09 (5) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (3) | 17.45 / 84.36 (3) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 40 (6) |
| **total tool-wait s** | **935.2** | **642.5** |
| raw client wall s (incl. transport) | 950.9 | 645.0 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 2.5 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 13 / 34 (mismatch 21) |
| same exit code | 43 / 43 | 34 / 34 |
| served how | cold 43 | cold 34, error 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.69 / 0.69 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.48 / 1.48 (1) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.01 / 0.42 (24) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 127.75 / 169.09 (5) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 17.45 / 84.36 (3) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **26 / 34**, same exit code: 34 / 34

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 6 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **33 / 34**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 1 | 0.6 | 0.7 | 1.18x **keel loses** |
| lint | 1 | 1.0 | 1.5 | 1.41x **keel loses** |
| other | 24 | 0.7 | 2.8 | 3.74x **keel loses** |
| test | 5 | 400.7 | 525.4 | 1.31x **keel loses** |
| typecheck | 3 | 34.5 | 112.1 | 3.25x **keel loses** |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 34 | 437.5 | 642.5 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 0.7 | +0.1 **loss** |
| lint | cold | 1 | 1.0 | 1.5 | +0.4 **loss** |
| other | cold | 24 | 0.7 | 2.8 | +2.0 **loss** |
| test | cold | 5 | 400.7 | 525.4 | +124.7 **loss** |
| typecheck | cold | 3 | 34.5 | 112.1 | +77.7 **loss** |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#7 | test | cold | 17.8 | 127.8 | 11.8 | 115.9 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#7 | typecheck | cold | 13.2 | 84.4 | 14.9 | 69.5 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s012#3 | test | cold | 139.0 | 169.1 | 58.1 | 111.0 | `timeout 900000 pnpm test:app --watch=false 2>&1 \| grep -v "^` |
| s012#12 | test | cold | 5.4 | 30.5 | 4.8 | 25.7 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s016#3 | test | cold | 120.0 | 127.8 | 58.2 | 69.5 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s012#2 | typecheck | cold | 11.3 | 17.4 | 17.4 | 0.0 | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s502#13 | other | cold | 0.5 | 1.5 | 1.5 | 0.0 | `find -L node_modules/.pnpm -maxdepth 6 -path '*typescript-es` |
| s502#15 | lint | cold | 1.0 | 1.5 | 1.5 | 0.0 | `timeout 600 node_modules/.bin/eslint --max-warnings=0 --ext ` |
| s016#2 | other | cold | 0.0 | 0.4 | 0.4 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s502#8 | typecheck | cold | 10.0 | 10.3 | 10.3 | 0.0 | `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log 2>&1; echo` |

### Fair accounting

(a) tool-wait per agent session, the 2 sessions finished on both sides: baseline mean 276 s (median 276) vs keel mean 213 s (median 213)

| session | baseline s | keel s |
|---|---|---|
| s016 | 283 | 213 |
| s502 | 270 | 213 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 1 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 701 (think 58) |
| sandbox-seconds, as replayed | 963 | 241 |
| $ as replayed | $0.0096 | $0.0048 |
| sandbox-seconds, real think time | 1036 | 254 |
| $ with real think time | $0.0104 | $0.0051 |
| $ with real think time if keel ran on 1 x large (same seconds assumed, not measured) | - | $0.0051 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 1 x large (8 vCPU) / CPU-bound ESTIMATE at equal $ (x 8/10 vCPU; not measured) | 438 | 642 / 514 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | - |
| CPU-s of the tool processes (rusage) | 2753.4 | 1323.8 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
