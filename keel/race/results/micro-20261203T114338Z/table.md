# keel race micro-20261203T114338Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 3, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait = server-side ms of each Exec API, transport removed the same way on both sides (baseline: command time inside its sandbox; keel: keeld time incl. its queue). Client wall incl. transport shown too.

keeld fleet memo at start: 202 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 3/3, keel 2/3

### Calls finished on both sides (33): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 33 (0) | 33 (0) |
| **total tool-wait s** | **784.1** | **989.9** |
| raw client wall s (incl. transport) | 794.8 | 993.2 |
| transport s = client wall - server ms (excluded above, both sides) | 10.7 | 3.3 |
| identical to recorded output / compared | 15 / 33 (mismatch 18) | 15 / 33 (mismatch 18) |
| same exit code | 33 / 33 | 33 / 33 |
| served how | cold 33 | cold 12, memo 16, warm-proc 5 |
| lint p50 / p95 s (n) | 46.30 / 107.55 (4) | 64.91 / 111.44 (4) |
| other p50 / p95 s (n) | 0.01 / 0.01 (20) | 0.00 / 78.74 (20) |
| test p50 / p95 s (n) | 118.50 / 160.29 (6) | 4.96 / 150.05 (6) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (3) | 2.39 / 27.33 (3) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 33 (0) |
| **total tool-wait s** | **935.2** | **989.9** |
| raw client wall s (incl. transport) | 950.9 | 993.2 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.3 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 15 / 33 (mismatch 18) |
| same exit code | 43 / 43 | 33 / 33 |
| served how | cold 43 | cold 12, memo 16, warm-proc 5 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | - |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 64.91 / 111.44 (4) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.00 / 78.74 (20) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 4.96 / 150.05 (6) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 2.39 / 27.33 (3) |

### Excluding the 16 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 17 (0) | 17 (0) |
| **total tool-wait s** | **784.0** | **989.9** |
| raw client wall s (incl. transport) | 792.1 | 991.9 |
| transport s = client wall - server ms (excluded above, both sides) | 8.1 | 2.0 |
| identical to recorded output / compared | 5 / 17 (mismatch 12) | 5 / 17 (mismatch 12) |
| same exit code | 17 / 17 | 17 / 17 |
| served how | cold 17 | cold 12, warm-proc 5 |
| lint p50 / p95 s (n) | 46.30 / 107.55 (4) | 64.91 / 111.44 (4) |
| other p50 / p95 s (n) | 0.01 / 0.01 (4) | 78.74 / 210.84 (4) |
| test p50 / p95 s (n) | 118.50 / 160.29 (6) | 4.96 / 150.05 (6) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (3) | 2.39 / 27.33 (3) |

### keel vs baseline on the same calls

normalised output identical: **27 / 33**, same exit code: 33 / 33

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 4 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **32 / 33**; unexplained or verdict-changing differences: **0**

### Where the time goes, like-for-like calls (sum of tool-wait s; keel loses where keel > baseline)

| tool | calls | baseline s | keel s | keel / baseline |
|---|---|---|---|---|
| lint | 4 | 195.9 | 225.9 | 1.15x **keel loses** |
| other | 20 | 0.2 | 300.8 | 1976.52x **keel loses** |
| test | 6 | 549.1 | 431.3 | 0.79x |
| typecheck | 3 | 39.0 | 31.8 | 0.82x |

| keel served how | calls | baseline s for those calls | keel s |
|---|---|---|---|
| cold | 12 | 359.4 | 687.1 |
| memo | 16 | 0.1 | 0.0 |
| warm-proc | 5 | 424.6 | 302.8 |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| lint | cold | 4 | 195.9 | 225.9 | +30.1 **loss** |
| other | cold | 4 | 0.0 | 300.8 | +300.8 **loss** |
| other | memo | 16 | 0.1 | 0.0 | -0.1 |
| test | cold | 3 | 150.4 | 133.0 | -17.4 |
| test | warm-proc | 3 | 398.8 | 298.3 | -100.4 |
| typecheck | cold | 1 | 13.2 | 27.3 | +14.2 **loss** |
| typecheck | warm-proc | 2 | 25.8 | 4.5 | -21.4 |

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#1 | other | cold | 0.0 | 210.8 | 0.0 | 210.8 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s012#1 | other | cold | 0.0 | 78.7 | 0.0 | 78.7 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s502#3 | test | warm-proc | 118.5 | 150.0 | - | - | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s016#10 | lint | cold | 40.4 | 64.9 | 64.9 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#7 | typecheck | cold | 13.2 | 27.3 | 27.3 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s016#1 | other | cold | 0.0 | 11.0 | 0.0 | 11.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s016#8 | lint | cold | 107.5 | 111.4 | 73.2 | 38.2 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s012#17 | lint | cold | 46.3 | 47.4 | 47.4 | 0.0 | `timeout 900000 pnpm test:code >/tmp/lint.log 2>&1; echo "tes` |
| s016#9 | lint | cold | 1.6 | 2.2 | 2.2 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#2 | other | cold | 0.0 | 0.2 | 0.2 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |

### Fair accounting

(a) tool-wait per agent session, the 2 sessions finished on both sides: baseline mean 333 s (median 333) vs keel mean 315 s (median 315)

| session | baseline s | keel s |
|---|---|---|
| s012 | 383 | 412 |
| s016 | 283 | 217 |

### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 3 x default (one per agent) | 3 x large |
| agent session time, sum (recorded think + tool wait) s | 1024 (think 89) | 1037 (think 47) |
| sandbox-seconds, as replayed | 963 | 1240 |
| $ as replayed | $0.0096 | $0.0248 |
| sandbox-seconds, real think time | 1036 | 1327 |
| $ with real think time | $0.0104 | $0.0265 |
| (c) equal $: the baseline's spend buys this many large machines for its 413 s run | - | 1.3 x large (10 vCPU; baseline used 12) |
| like-for-like tool-wait s: keel measured on 3 x large (24 vCPU) / CPU-bound ESTIMATE at equal $ (x 24/10 vCPU; not measured) | 784 | 990 / 2376 |
| CPU-s: baseline /proc/stat of all VMs; keel keeld /stats cpu_s (only what keeld accounts) | - | 1740.8 |
| CPU-s of the tool processes (rusage) | 2753.4 | 1143.3 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
