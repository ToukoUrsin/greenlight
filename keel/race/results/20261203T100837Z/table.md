# keel race 20261203T100837Z

Traces: race/synthetic/traces2, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait: baseline = time inside the sandbox (Boat exec transport removed, generous to baseline); keel = client wall time (conservative).

keeld fleet memo at start: 93 entries (kept from earlier runs: memo hits may come from them).

Sessions finished: baseline 10/10, keel 10/10

### Calls finished on both sides (90): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 90 (0) | 90 (0) |
| **total tool-wait s** | **181.4** | **1136.6** |
| raw client wall s (incl. transport) | 220.2 | 1136.6 |
| Boat exec transport s (excluded above) | 38.8 | 0.0 |
| identical to recorded output / compared | 0 / 0 (mismatch 0) | 0 / 0 (mismatch 0) |
| same exit code | 90 / 90 | 90 / 90 |
| served how | cold 90 | memo 10, traced 80 |
| format p50 / p95 s (n) | 0.80 / 1.36 (10) | 5.34 / 9.30 (10) |
| lint p50 / p95 s (n) | 1.44 / 3.08 (10) | 12.75 / 18.11 (10) |
| other p50 / p95 s (n) | 0.01 / 0.35 (40) | 0.52 / 25.47 (40) |
| test p50 / p95 s (n) | 1.24 / 2.51 (20) | 18.28 / 23.19 (20) |
| typecheck p50 / p95 s (n) | 10.78 / 23.22 (10) | 40.98 / 48.99 (10) |

### All calls each side finished

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 90 (0) | 90 (0) |
| **total tool-wait s** | **181.4** | **1136.6** |
| raw client wall s (incl. transport) | 220.2 | 1136.6 |
| Boat exec transport s (excluded above) | 38.8 | 0.0 |
| identical to recorded output / compared | 0 / 0 (mismatch 0) | 0 / 0 (mismatch 0) |
| same exit code | 90 / 90 | 90 / 90 |
| served how | cold 90 | memo 10, traced 80 |
| format p50 / p95 s (n) | 0.80 / 1.36 (10) | 5.34 / 9.30 (10) |
| lint p50 / p95 s (n) | 1.44 / 3.08 (10) | 12.75 / 18.11 (10) |
| other p50 / p95 s (n) | 0.01 / 0.35 (40) | 0.52 / 25.47 (40) |
| test p50 / p95 s (n) | 1.24 / 2.51 (20) | 18.28 / 23.19 (20) |
| typecheck p50 / p95 s (n) | 10.78 / 23.22 (10) | 40.98 / 48.99 (10) |

### Excluding the 10 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 80 (0) | 80 (0) |
| **total tool-wait s** | **178.0** | **1131.7** |
| raw client wall s (incl. transport) | 214.5 | 1131.7 |
| Boat exec transport s (excluded above) | 36.5 | 0.0 |
| identical to recorded output / compared | 0 / 0 (mismatch 0) | 0 / 0 (mismatch 0) |
| same exit code | 80 / 80 | 80 / 80 |
| served how | cold 80 | traced 80 |
| format p50 / p95 s (n) | 0.80 / 1.36 (10) | 5.34 / 9.30 (10) |
| lint p50 / p95 s (n) | 1.44 / 3.08 (10) | 12.75 / 18.11 (10) |
| other p50 / p95 s (n) | 0.01 / 0.03 (30) | 0.53 / 45.22 (30) |
| test p50 / p95 s (n) | 1.24 / 2.51 (20) | 18.28 / 23.19 (20) |
| typecheck p50 / p95 s (n) | 10.78 / 23.22 (10) | 40.98 / 48.99 (10) |

### keel vs baseline on the same calls

normalised output identical: **90 / 90**, same exit code: 90 / 90


### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 1 x xlarge |
| agent session time, sum (recorded think + tool wait) s | 711 (think 530) | 1667 (think 530) |
| sandbox-seconds, as replayed | 260 | 158 |
| $ as replayed | $0.0026 | $0.0088 |
| sandbox-seconds, real think time | 752 | 210 |
| $ with real think time | $0.0075 | $0.0117 |
| CPU-s burned (whole machines, /proc/stat or keeld) | 316.1 | 689.8 |
| CPU-s of the tool processes (rusage) | 279.5 | 689.8 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
