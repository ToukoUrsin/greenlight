| session | cold tool-wait s | keel tool-wait s | test eq exact | test eq mod base-isolation | tc/lint eq | units rerun per apply |
|---|---|---|---|---|---|---|
| s0 | 119.7 | 47.7 | 4/4 | 4/4 | 8/8 | [4, 6] |
| s1 | 108.6 | 60.5 | 4/4 | 4/4 | 8/8 | [2, 26] |
| s2 | 110.6 | 35.2 | 4/4 | 4/4 | 8/8 | [4, 8] |
| s3 | 111.5 | 46.3 | 4/4 | 4/4 | 8/8 | [67, 1] |
| s4 | 101.4 | 53.2 | 4/4 | 4/4 | 8/8 | [72, 1] |
| s5 | 249.3 | 47.1 | 4/4 | 4/4 | 8/8 | [6, 4] |
| s6 | 252.5 | 39.7 | 4/4 | 4/4 | 8/8 | [1, 2] |
| s7 | 264.0 | 42.2 | 4/4 | 4/4 | 8/8 | [11, 2] |
| s8 | 169.5 | 20.0 | 4/4 | 4/4 | 8/8 | [72, 72] |
| s9 | 240.7 | 43.7 | 4/4 | 4/4 | 8/8 | [3, 6] |

| total (10 sessions) | baseline: 1 default sandbox/session, cold | keel: 1 large (8 vCPU), keeld unchanged |
|---|---|---|
| tool-wait sum s | 1728 | 436 (3.97x) |
| tool-wait per session mean s | 172.8 | 43.6 |
| makespan s | 265 (sessions in parallel on own sandboxes: max session) | 61 (all sessions concurrent) |
| CPU-s | 2003 (tool rusage) | 373 (whole machine /proc/stat, incl. strace+keeld) + 360 base build |
| $ | 0.01742 | 0.00121 + 0.00190 base build |
| test verdict identical | - | 40/40 exact, 40/40 after removing 0 base-isolation failures |
| typecheck+lint output identical | - | 80/80 |
| units rerun per mutant edit (of 84) | 84 (whole suite) | mean 18.5, min 1, max 72, list [1, 1, 1, 2, 2, 2, 3, 4, 4, 4, 6, 6, 6, 8, 11, 26, 67, 72, 72, 72] |

per tool tool-wait s (cold | keel): test 1407 | 367, typecheck 320 | 64, lint 1 | 4
base-isolation failures (pass in the full run, fail when the file runs alone): 
