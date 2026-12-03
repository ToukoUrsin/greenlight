| session | cold tool-wait s | keel tool-wait s | test eq exact | test eq mod base-isolation | tc/lint eq | units rerun per apply |
|---|---|---|---|---|---|---|
| s10 | 111.3 | 32.7 | 4/4 | 4/4 | 8/8 | [12, 1] |

| total (1 sessions) | baseline: 1 default sandbox/session, cold | keel: 1 large (8 vCPU), keeld unchanged |
|---|---|---|
| tool-wait sum s | 111 | 33 (3.40x) |
| tool-wait per session mean s | 111.3 | 32.7 |
| makespan s | 113 (sessions in parallel on own sandboxes: max session) | 33 (all sessions concurrent) |
| CPU-s | 129 (tool rusage) | 44 (whole machine /proc/stat, incl. strace+keeld) + 0 base build |
| $ | 0.00113 | 0.00065 + 0.00000 base build |
| test verdict identical | - | 4/4 exact, 4/4 after removing 0 base-isolation failures |
| typecheck+lint output identical | - | 8/8 |
| units rerun per mutant edit (of 84) | 84 (whole suite) | mean 6.5, min 1, max 12, list [1, 12] |

per tool tool-wait s (cold | keel): test 88 | 20, typecheck 23 | 13, lint 0 | 0
base-isolation failures (pass in the full run, fail when the file runs alone): 
