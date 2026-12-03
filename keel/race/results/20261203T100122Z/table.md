# keel race current

Traces: /home/ubuntu/work/keel/race/synthetic/traces, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait: baseline = time inside the sandbox (Boat exec transport removed, generous to baseline); keel = client wall time (conservative).

keeld fleet memo at start: 75 entries (kept from earlier runs: memo hits may come from them).

### All calls

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 50 (0) | 50 (0) |
| **total tool-wait s** | **305.6** | **1574.4** |
| raw client wall s (incl. transport) | 332.3 | 1574.4 |
| Boat exec transport s (excluded above) | 26.7 | 0.0 |
| identical output / compared | 0 / 0 (mismatch 0) | 0 / 0 (mismatch 0) |
| same exit code | 50 / 50 | 50 / 50 |
| served how | cold 50 | memo 24, traced 26 |
| lint p50 / p95 s (n) | 1.36 / 2.51 (10) | 13.88 / 14.85 (10) |
| other p50 / p95 s (n) | 0.39 / 0.39 (10) | 0.49 / 0.52 (10) |
| test p50 / p95 s (n) | 2.40 / 3.69 (10) | 105.56 / 106.62 (10) |
| typecheck p50 / p95 s (n) | 12.62 / 20.21 (20) | 0.45 / 56.21 (20) |

### Excluding the 24 calls keel served from fleet memo (same calls dropped on both sides)

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 26 (0) | 26 (0) |
| **total tool-wait s** | **135.5** | **1562.3** |
| raw client wall s (incl. transport) | 152.0 | 1562.3 |
| Boat exec transport s (excluded above) | 16.5 | 0.0 |
| identical output / compared | 0 / 0 (mismatch 0) | 0 / 0 (mismatch 0) |
| same exit code | 26 / 26 | 26 / 26 |
| served how | cold 26 | traced 26 |
| lint p50 / p95 s (n) | 1.41 / 1.76 (8) | 14.31 / 14.85 (8) |
| test p50 / p95 s (n) | 2.40 / 3.69 (10) | 105.56 / 106.62 (10) |
| typecheck p50 / p95 s (n) | 12.84 / 16.12 (8) | 43.96 / 76.54 (8) |

### keel vs baseline on the same calls

normalised output identical: **50 / 50**, same exit code: 50 / 50


### Cost and CPU

| | baseline | keel |
|---|---|---|
| machines | 10 x default (one per agent) | 1 x xlarge |
| sandbox-seconds, as replayed | 373 | 198 |
| $ as replayed | $0.0037 | $0.0110 |
| sandbox-seconds, real think time | 446 | 208 |
| $ with real think time | $0.0045 | $0.0116 |
| CPU-s burned (whole machines, /proc/stat or keeld) | 562.9 | - |
| CPU-s of the tool processes (rusage) | 518.7 | 719.8 |

Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines). Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
