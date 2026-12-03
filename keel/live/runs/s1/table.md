# live race: s1

Real Claude Code agents (headless, model haiku), prompt "The test suite is failing. Find the bug and fix it. ..."
plain = one Boat default sandbox per agent, every Bash call cold (live/plaind.py). keel = keeld fleet (14 x large). Same local checkout + hook in both arms.

tool-wait = time the agent spent waiting on Bash (from the transcript); server s = sum of the Exec API ms of finished calls; plumbing = keel-run time around them.

| run | mutant | arm | solved | wall s | tool-wait s | server s | plumbing s | model s | Bash calls | turns | calls by how (n: server s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| s1 | m003_0 | plain | yes (timeout) | 600 | 574 | 565 | 6 | 26 | 13 | None | cold 13: 565 |
| s1 | m003_0 | keel | yes | 267 | 236 | 225 | 7 | 32 | 15 | 17 | cold 12: 161, warm-proc 3: 64 |
| s1 | m003_1 | plain | yes | 316 | 260 | 250 | 6 | 56 | 19 | 25 | cold 19: 250 |
| s1 | m003_1 | keel | NO (timeout) | 600 | 517 | 292 | 217 | 83 | 25 | None | cold 23: 292, memo 1: 0, error 1: 0 |
| s1 | m007_0 | plain | yes | 295 | 258 | 251 | 4 | 36 | 13 | 18 | cold 13: 251 |
| s1 | m007_0 | keel | yes | 415 | 386 | 377 | 6 | 28 | 13 | 16 | cold 12: 377, memo 1: 0 |
| s1 | m007_1 | plain | yes | 301 | 265 | 259 | 4 | 36 | 11 | 17 | cold 11: 259 |
| s1 | m007_1 | keel | yes | 244 | 206 | 197 | 6 | 38 | 13 | 18 | cold 13: 197 |
| s1 | m010_0 | plain | yes (timeout) | 602 | 575 | 425 | 148 | 27 | 10 | None | cold 9: 425, client-killed 1: 0 |
| s1 | m010_0 | keel | yes | 198 | 156 | 150 | 4 | 41 | 13 | 19 | cold 12: 150, memo 1: 0 |
| s1 | m010_1 | plain | yes | 559 | 487 | 473 | 8 | 72 | 19 | 27 | cold 19: 473 |
| s1 | m010_1 | keel | yes | 573 | 523 | 454 | 64 | 50 | 16 | 22 | cold 12: 451, warm-proc 2: 3, memo 1: 0, error 1: 0 |
| s1 | m011_0 | plain | yes | 556 | 519 | 512 | 4 | 38 | 12 | 18 | cold 12: 512 |
| s1 | m011_0 | keel | yes | 336 | 316 | 311 | 3 | 20 | 7 | 10 | cold 6: 311, memo 1: 0 |
| s1 | m011_1 | plain | yes | 456 | 441 | 438 | 1 | 15 | 5 | 8 | cold 5: 438 |
| s1 | m011_1 | keel | yes | 185 | 174 | 171 | 2 | 11 | 5 | 8 | cold 4: 171, memo 1: 0 |
| s1 | m013_0 | plain | yes | 517 | 475 | 465 | 6 | 42 | 16 | 24 | cold 16: 465 |
| s1 | m013_0 | keel | yes | 355 | 306 | 294 | 9 | 49 | 14 | 25 | cold 14: 294 |
| s1 | m013_1 | plain | yes | 390 | 346 | 339 | 4 | 44 | 12 | 19 | cold 12: 339 |
| s1 | m013_1 | keel | yes | 256 | 232 | 226 | 4 | 24 | 11 | 13 | cold 10: 226, memo 1: 0 |

## Arms

| | plain | keel |
|---|---|---|
| agents | 10 | 10 |
| solved (cold recheck: failing tests of the mutant + tsc) | 10 | 9 |
| sessions that found and read a pristine copy of the repo on the machine (answer key) | 0 | 0 |
| solved, without those | 10 | 9 |
| hit the session timeout | 2 | 1 |
| wall s: distribution | min 295 / median 486 / mean 459 / max 602 | min 185 / median 301 / mean 343 / max 600 |
| wall s, sum | 4592.4 | 3429.2 |
| wall s, median of solved | 486.5 | 267.0 |
| tool-wait s (client, incl. plumbing): distribution | min 258 / median 458 / mean 420 / max 575 | min 156 / median 271 / mean 305 / max 523 |
| tool-wait s, sum | 4200.1 | 3052.2 |
| server-side command s, sum | 3977.2 | 2698.2 |
| plumbing s (delta, transport, write-back), sum | 191.0 | 321.0 |
| model + local tools s, sum | 392.3 | 377.0 |
| model s: distribution | min 15 / median 37 / mean 39 / max 72 | min 11 / median 35 / mean 38 / max 83 |
| Bash calls | 130 | 132 |
| Bash calls per agent | min 5 / median 12 / mean 13 / max 19 | min 5 / median 13 / mean 13 / max 25 |
| Bash calls cut by the harness timeout (command kept running remotely) | 0 | 0 |
| exec errors | 0 | 2 |
| write-back errors | 0 | 0 |
| files written back to the agent checkout | 8 | 10 |
| write-back conflicts | 0 | 0 |
| git commands refused (both arms) | 3 | 0 |
| machines | 10 x default (one per agent, alive for its session) | 14 x large for the span of the run (whole fleet charged to these agents) |
| sandbox-seconds | 4592.4 | 8404.4 |
| $ at list price | 0.04592 | 0.16809 |

keel calls by how: cold x118: 2631 s server; warm-proc x5: 67 s server; memo x7: 0 s server; error x2: 0 s server
plain calls by how: cold x129: 3977 s server; client-killed x1: 0 s server

## Pairs (same mutant, same run)

| run | mutant | plain wall | keel wall | keel/plain | plain tool-wait | keel tool-wait | plain calls | keel calls | solved p/k |
|---|---|---|---|---|---|---|---|---|---|
| s1 | m003_0 | 600 | 267 | 0.44 | 574 | 236 | 13 | 15 | True/True |
| s1 | m003_1 | 316 | 600 | 1.90 | 260 | 517 | 19 | 25 | True/False |
| s1 | m007_0 | 295 | 415 | 1.41 | 258 | 386 | 13 | 13 | True/True |
| s1 | m007_1 | 301 | 244 | 0.81 | 265 | 206 | 11 | 13 | True/True |
| s1 | m010_0 | 602 | 198 | 0.33 | 575 | 156 | 10 | 13 | True/True |
| s1 | m010_1 | 559 | 573 | 1.02 | 487 | 523 | 19 | 16 | True/True |
| s1 | m011_0 | 556 | 336 | 0.60 | 519 | 316 | 12 | 7 | True/True |
| s1 | m011_1 | 456 | 185 | 0.41 | 441 | 174 | 5 | 5 | True/True |
| s1 | m013_0 | 517 | 355 | 0.69 | 475 | 306 | 16 | 14 | True/True |
| s1 | m013_1 | 390 | 256 | 0.66 | 346 | 232 | 12 | 11 | True/True |

Pairs solved by both: 9; keel faster in 7. Sum wall 4276 s plain vs 2829 s keel; sum tool-wait 3940 vs 2535 s.

Prices $/h: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2}. Agents are stochastic: one pair is an anecdote, read the distributions.
