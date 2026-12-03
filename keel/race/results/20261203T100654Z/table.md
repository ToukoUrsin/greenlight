# keel race 20261203T100654Z

Traces: race/synthetic/traces2, sessions per side: 10, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait: baseline = time inside the sandbox (Boat exec transport removed, generous to baseline); keel = client wall time (conservative).

### All calls

| metric | baseline |
|---|---|
| tool calls (errors) | 90 (0) |
| **total tool-wait s** | **191.4** |
| raw client wall s (incl. transport) | 243.3 |
| Boat exec transport s (excluded above) | 52.0 |
| identical output / compared | 0 / 0 (mismatch 0) |
| same exit code | 90 / 90 |
| served how | cold 90 |
| format p50 / p95 s (n) | 0.71 / 1.66 (10) |
| lint p50 / p95 s (n) | 1.70 / 2.85 (10) |
| other p50 / p95 s (n) | 0.02 / 0.37 (40) |
| test p50 / p95 s (n) | 1.40 / 2.46 (20) |
| typecheck p50 / p95 s (n) | 12.31 / 23.60 (10) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### Cost and CPU

| | baseline |
|---|---|
| machines | 10 x default (one per agent) |
| sandbox-seconds, as replayed | 284 |
| $ as replayed | $0.0028 |
| sandbox-seconds, real think time | 762 |
| $ with real think time | $0.0076 |
| CPU-s burned (whole machines, /proc/stat or keeld) | 308.0 |
| CPU-s of the tool processes (rusage) | 293.5 |

Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines). Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
