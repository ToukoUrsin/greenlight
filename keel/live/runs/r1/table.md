# live race: r1

Real Claude Code agents (headless, model haiku), prompt "The test suite is failing. Find the bug and fix it. ..."
plain = one Boat default sandbox per agent, every Bash call cold (live/plaind.py). keel = keeld fleet (6 x large). Same local checkout + hook in both arms.

tool-wait = time the agent spent waiting on Bash (from the transcript); server s = sum of the Exec API ms of finished calls; plumbing = keel-run time around them.

| run | mutant | arm | solved | wall s | tool-wait s | server s | plumbing s | model s | Bash calls | turns | calls by how (n: server s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| r1 | m003 | plain | yes | 238 | 205 | 196 | 6 | 33 | 15 | 17 | cold 15: 196 |
| r1 | m003 | keel | yes | 520 | 407 | 387 | 10 | 112 | 26 | 42 | cold 23: 320, warm-proc 3: 67 |
| r1 | m007 | plain | yes | 348 | 313 | 298 | 4 | 35 | 12 | 17 | cold 12: 298 |
| r1 | m007 | keel | NO (timeout) | 901 | 891 | 0 | 0 | 9 | 2 | None |  |
| r1 | m010 | plain | yes | 363 | 312 | 301 | 6 | 51 | 20 | 25 | cold 20: 301 |
| r1 | m010 | keel | NO (timeout) | 900 | 883 | 916 | 2 | 18 | 6 | None | cold 6: 916 |
| r1 | m011 | plain | yes | 301 | 285 | 277 | 2 | 16 | 6 | 9 | cold 6: 277 |
| r1 | m011 | keel | NO (timeout) | 901 | 893 | 0 | 0 | 8 | 3 | None | cold 1: 0 |
| r1 | m013 | plain | yes | 414 | 372 | 364 | 5 | 43 | 13 | 21 | cold 13: 364 |
| r1 | m013 | keel | yes | 652 | 557 | 529 | 7 | 95 | 21 | 31 | cold 16: 509, warm-proc 4: 20, memo 1: 0 |
| r1 | m015 | plain | yes | 434 | 419 | 416 | 2 | 15 | 6 | 9 | cold 6: 416 |
| r1 | m015 | keel | NO (timeout) | 901 | 895 | 0 | 0 | 6 | 3 | None | memo 1: 0 |
| r1 | m019 | plain | yes | 415 | 398 | 393 | 2 | 17 | 9 | 11 | cold 9: 393 |
| r1 | m019 | keel | yes (timeout) | 901 | 882 | 748 | 132 | 19 | 8 | None | cold 5: 744, warm-proc 1: 4, memo 1: 0, client-killed 1: 0 |
| r1 | m021 | plain | yes | 544 | 523 | 518 | 3 | 21 | 9 | 12 | cold 9: 518 |
| r1 | m021 | keel | yes | 813 | 792 | 787 | 3 | 21 | 9 | 13 | cold 8: 787, memo 1: 0 |
| r1 | m023 | plain | yes (timeout) (LEAK: read the pristine copy) | 901 | 667 | 499 | 149 | 234 | 91 | None | cold 89: 499, local-nogit 1: 0, client-killed 1: 0 |
| r1 | m023 | keel | yes | 629 | 435 | 408 | 17 | 195 | 40 | 90 | cold 38: 408, warm-proc 1: 0, memo 1: 0 |
| r1 | m025 | plain | yes | 202 | 185 | 179 | 3 | 17 | 9 | 13 | cold 8: 179, local-nogit 1: 0 |
| r1 | m025 | keel | yes | 686 | 668 | 662 | 3 | 18 | 9 | 13 | cold 7: 662, warm-proc 1: 0, memo 1: 0 |

## Arms

| | plain | keel |
|---|---|---|
| agents | 10 | 10 |
| solved (cold recheck: failing tests of the mutant + tsc) | 10 | 6 |
| sessions that found and read a pristine copy of the repo on the machine (answer key) | 1 | 0 |
| solved, without those | 9 | 6 |
| hit the session timeout | 1 | 5 |
| wall s: distribution | min 202 / median 389 / mean 416 / max 901 | min 520 / median 857 / mean 780 / max 901 |
| wall s, sum | 4160.4 | 7803.1 |
| wall s, median of solved | 388.55 | 669.05 |
| tool-wait s (client, incl. plumbing): distribution | min 185 / median 342 / mean 368 / max 667 | min 407 / median 837 / mean 730 / max 895 |
| tool-wait s, sum | 3679.0 | 7302.7 |
| server-side command s, sum | 3440.7 | 4436.7 |
| plumbing s (delta, transport, write-back), sum | 183.0 | 174.6 |
| model + local tools s, sum | 481.4 | 500.4 |
| model s: distribution | min 15 / median 27 / mean 48 / max 234 | min 6 / median 19 / mean 50 / max 195 |
| Bash calls | 190 | 127 |
| Bash calls per agent | min 6 / median 10 / mean 19 / max 91 | min 2 / median 8 / mean 13 / max 40 |
| Bash calls cut by the harness timeout (command kept running remotely) | 0 | 6 |
| exec errors | 0 | 0 |
| write-back errors | 0 | 0 |
| files written back to the agent checkout | 28 | 0 |
| write-back conflicts | 0 | 0 |
| git commands refused (both arms) | 2 | 0 |
| machines | 10 x default (one per agent, alive for its session) | 6 x large for the span of the run (whole fleet charged to these agents) |
| sandbox-seconds | 4160.4 | 5410.5 |
| $ at list price | 0.0416 | 0.10821 |

keel calls by how: cold x104: 4345 s server; warm-proc x10: 92 s server; memo x6: 0 s server; client-killed x1: 0 s server
plain calls by how: cold x187: 3441 s server; local-nogit x2: 0 s server; client-killed x1: 0 s server

## Pairs (same mutant, same run)

| run | mutant | plain wall | keel wall | keel/plain | plain tool-wait | keel tool-wait | plain calls | keel calls | solved p/k |
|---|---|---|---|---|---|---|---|---|---|
| r1 | m003 | 238 | 520 | 2.18 | 205 | 407 | 15 | 26 | True/True |
| r1 | m007 | 348 | 901 | 2.59 | 313 | 891 | 12 | 2 | True/False |
| r1 | m010 | 363 | 900 | 2.48 | 312 | 883 | 20 | 6 | True/False |
| r1 | m011 | 301 | 901 | 2.99 | 285 | 893 | 6 | 3 | True/False |
| r1 | m013 | 414 | 652 | 1.57 | 372 | 557 | 13 | 21 | True/True |
| r1 | m015 | 434 | 901 | 2.08 | 419 | 895 | 6 | 3 | True/False |
| r1 | m019 | 415 | 901 | 2.17 | 398 | 882 | 9 | 8 | True/True |
| r1 | m021 | 544 | 813 | 1.49 | 523 | 792 | 9 | 9 | True/True |
| r1 | m023 | 901 | 629 | 0.70 | 667 | 435 | 91 | 40 | True/True |
| r1 | m025 | 202 | 686 | 3.40 | 185 | 668 | 9 | 9 | True/True |

Pairs solved by both: 6; keel faster in 1. Sum wall 2714 s plain vs 4201 s keel; sum tool-wait 2350 vs 3741 s.

Prices $/h: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2}. Agents are stochastic: one pair is an anecdote, read the distributions.
