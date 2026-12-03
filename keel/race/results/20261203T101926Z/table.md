# keel race 20261203T101926Z

Traces: /home/ubuntu/work/keel/workload/traces, sessions per side: 2, think scale: 0.0, normaliser: workload/normalize.py
Baseline: Boat parallel-agents recipe, one default sandbox per session forked from keel-base, every call cold in its own checkout.
Tool-wait: baseline = time inside the sandbox (Boat exec transport removed, generous to baseline); keel = client wall time (conservative).

Sessions finished: baseline 2/2

### All calls each side finished

| metric | baseline |
|---|---|
| tool calls (errors) | 36 (0) |
| **total tool-wait s** | **1428.4** |
| raw client wall s (incl. transport) | 1446.1 |
| Boat exec transport s (excluded above) | 17.7 |
| identical to recorded output / compared | 12 / 36 (mismatch 24) |
| same exit code | 36 / 36 |
| served how | cold 36 |
| lint p50 / p95 s (n) | 1.49 / 1.56 (3) |
| other p50 / p95 s (n) | 0.02 / 0.10 (19) |
| test p50 / p95 s (n) | 137.61 / 234.26 (12) |
| typecheck p50 / p95 s (n) | 13.35 / 24.06 (2) |

(no fleet memo hits on the keel side, so the memo-excluded table equals the one above)

### Cost and CPU

| | baseline |
|---|---|
| machines | 2 x default (one per agent) |
| agent session time, sum (recorded think + tool wait) s | 1508 (think 80) |
| sandbox-seconds, as replayed | 1454 |
| $ as replayed | $0.0145 |
| sandbox-seconds, real think time | 1516 |
| $ with real think time | $0.0152 |
| CPU-s burned (whole machines, /proc/stat or keeld) | 4601.9 |
| CPU-s of the tool processes (rusage) | 4451.7 |

Note: per vCPU-hour, small/default/large all cost $0.009 and xlarge $0.0125 (+39%): consolidating onto xlarge pays a premium.
Prices: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2} per hour, boat-docs/llms-full.txt:11026-11029 (docs.boat.dev/machines); per-second billing: line 3405. Fork-ready time per baseline sandbox: 4.0 s (measured at pool creation).
