# keel race micro-20261203T114124Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 201 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 3/3

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **752.1** |
| raw client wall s (incl. transport) | 950.9 | 756.7 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 4.6 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 43 (mismatch 27) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 17, memo 20, warm-proc 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.79 / 0.79 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 47.61 / 213.44 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.00 / 0.14 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 21.19 / 114.30 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 2.39 / 15.35 (4) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **752.1** |
| raw client wall s (incl. transport) | 950.9 | 756.7 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 4.6 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 43 (mismatch 27) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 17, memo 20, warm-proc 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.79 / 0.79 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 47.61 / 213.44 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.00 / 0.14 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 21.19 / 114.30 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 2.39 / 15.35 (4) |

### Excluding the 20 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 23 (0) | 23 (0) |
| **total tool-wait s** | **923.4** | **751.4** |
| raw client wall s (incl. transport) | 934.5 | 753.9 |
| transport s = client wall - server ms (excluded above, both sides) | 11.0 | 2.6 |
| identical to recorded output / compared | 6 / 23 (mismatch 17) | 5 / 23 (mismatch 18) |
| same exit code | 23 / 23 | 23 / 23 |
| served how | cold 23 | cold 17, warm-proc 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.79 / 0.79 (1) |
| lint p50 / p95 s (n) | 46.30 / 121.02 (5) | 52.26 / 213.44 (5) |
| other p50 / p95 s (n) | 0.01 / 0.01 (7) | 0.02 / 0.14 (7) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 21.19 / 114.30 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (3) | 2.39 / 15.35 (3) |

### keel vs baseline on the same calls

normalised output identical: **33 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 7 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| TEST VERDICT differs | 1 | s502 #7 `timeout 600 node_modules/.bin/vitest --run package` FAIL only on baseline -; only on keel -; summary ['Tests  280 passed \| 1 skipped (281)'] / - |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **41 / 43**; unexplained or verdict-changing differences: **1**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| install | 1 | 0.6 | 0.8 | 1.36x **keel loses** |
| lint | 6 | 317.9 | 391.5 | 1.23x **keel loses** |
| other | 25 | 0.8 | 0.6 | 0.76x |
| test | 7 | 566.9 | 340.3 | 0.60x |
| typecheck | 4 | 49.0 | 18.9 | 0.39x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 17 | 481.1 | 504.0 |
| memo | 20 | 11.7 | 0.8 |
| warm-proc | 6 | 442.4 | 247.4 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 0.8 | +0.2 **loss** |
| lint | cold | 5 | 316.9 | 391.5 | +74.6 **loss** |
| lint | memo | 1 | 1.0 | 0.0 | -1.0 |
| other | cold | 7 | 0.1 | 0.2 | +0.2 **loss** |
| other | memo | 18 | 0.7 | 0.3 | -0.4 |
| test | cold | 3 | 150.4 | 96.1 | -54.3 |
| test | warm-proc | 4 | 416.6 | 244.2 | -172.3 |
| typecheck | cold | 1 | 13.2 | 15.3 | +2.2 **loss** |
| typecheck | memo | 1 | 10.0 | 0.4 | -9.6 |
| typecheck | warm-proc | 2 | 25.8 | 3.2 | -22.7 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#16 | lint | cold | 121.0 | 213.4 | 77.3 | 136.2 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s016#10 | lint | cold | 40.4 | 47.6 | 47.6 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s012#17 | lint | cold | 46.3 | 52.3 | 52.0 | 0.2 | `timeout 900000 pnpm test:code >/tmp/lint.log 2>&1; echo "tes` |
| s502#7 | test | warm-proc | 17.8 | 21.2 | - | - | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#7 | typecheck | cold | 13.2 | 15.3 | 15.3 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s016#9 | lint | cold | 1.6 | 1.8 | 1.8 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s502#14 | install | cold | 0.6 | 0.8 | 0.8 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |
| s016#2 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s012#1 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s502#2 | other | memo | 0.0 | 0.0 | - | - | `sed -n 80,200p package.json && cat AGENTS.md && ls node_modu` |

### Fair accounting

(a) tool-wait per agent session, the 3 sessions finished on both sides: baseline mean 312 s (median 283) vs keel mean 251 s (median 266)

| session | baseline s | keel s |
|---|---|---|
| s012 | 383 | 266 |
| s016 | 283 | 144 |
| s502 | 270 | 343 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 841 (think 89) |
| sandbox-seconds, as replayed | 963 | 1036 |
| $ as replayed | $0.0096 | $0.0207 |
| sandbox-seconds, real think time | 1036 | 1153 |
| $ with real think time | $0.0104 | $0.0231 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/10 vCPU; not measured) | 935 | 752 / 1805 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 2825.9 |
| CPU-s of the tool processes (rusage) | 2753.4 | 1685.7 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
