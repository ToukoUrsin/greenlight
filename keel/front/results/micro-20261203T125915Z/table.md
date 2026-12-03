# keel race micro-20261203T125915Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 1892 entries (emptied before the run).

Sessions finished: baseline 3/3, keel 3/3

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **864.7** |
| raw client wall s (incl. transport) | 950.9 | 867.9 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.3 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 43 (mismatch 27) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 25, native 15, warm-proc 3 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.26 / 1.26 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.74 / 195.77 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.01 / 0.14 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 64.72 / 146.59 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 1.84 / 27.84 (4) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **864.7** |
| raw client wall s (incl. transport) | 950.9 | 867.9 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.3 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 43 (mismatch 27) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 25, native 15, warm-proc 3 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.26 / 1.26 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.74 / 195.77 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.01 / 0.14 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 64.72 / 146.59 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 1.84 / 27.84 (4) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### keel vs baseline on the same calls

normalised output identical: **33 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 8 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **41 / 43**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 1 | 0.6 | 1.3 | 2.17x **keel loses** |
| lint | 6 | 317.9 | 351.6 | 1.11x **keel loses** |
| other | 25 | 0.8 | 1.1 | 1.40x **keel loses** |
| test | 7 | 566.9 | 480.2 | 0.85x |
| typecheck | 4 | 49.0 | 30.6 | 0.62x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 25 | 899.2 | 861.9 |
| native | 15 | 0.1 | 0.0 |
| warm-proc | 3 | 35.8 | 2.7 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 1.3 | +0.7 **loss** |
| lint | cold | 6 | 317.9 | 351.6 | +33.7 **loss** |
| other | cold | 10 | 0.7 | 1.0 | +0.4 **loss** |
| other | native | 15 | 0.1 | 0.0 | -0.0 |
| test | cold | 7 | 566.9 | 480.2 | -86.7 |
| typecheck | cold | 1 | 13.2 | 27.8 | +14.7 **loss** |
| typecheck | warm-proc | 3 | 35.8 | 2.7 | -33.1 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#16 | lint | cold | 121.0 | 195.8 | 74.5 | 121.3 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s016#3 | test | cold | 120.0 | 146.6 | 81.9 | 64.7 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#7 | typecheck | cold | 13.2 | 27.8 | 27.8 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s012#12 | test | cold | 5.4 | 11.0 | 11.0 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#13 | test | cold | 6.0 | 11.3 | 11.3 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s016#8 | lint | cold | 107.5 | 111.8 | 65.1 | 46.7 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s502#7 | test | cold | 17.8 | 21.7 | 21.7 | 0.0 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#10 | lint | cold | 40.4 | 41.4 | 41.4 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s502#14 | install | cold | 0.6 | 1.3 | 1.3 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |
| s016#9 | lint | cold | 1.6 | 1.7 | 1.7 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |

### Fair accounting

(a) tool-wait per agent session, the 3 sessions finished on both sides: baseline mean 312 s (median 283) vs keel mean 288 s (median 285)

| session | baseline s | keel s |
|---|---|---|
| s012 | 383 | 250 |
| s016 | 283 | 329 |
| s502 | 270 | 285 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 953 (think 89) |
| sandbox-seconds, as replayed | 963 | 991 |
| $ as replayed | $0.0096 | $0.0198 |
| sandbox-seconds, real think time | 1036 | 1037 |
| $ with real think time | $0.0104 | $0.0207 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/10 vCPU; not measured) | 935 | 865 / 2075 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 888.7 |
| CPU-s of the tool processes (rusage) | 2753.4 | 3466.9 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
