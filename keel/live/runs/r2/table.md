# live race: r2

Real Claude Code agents (headless, model haiku), prompt "The test suite is failing. Find the bug and fix it. ..."
plain = one Boat default sandbox per agent, every Bash call cold (live/plaind.py). keel = keeld fleet (6 x large). Same local checkout + hook in both arms.

tool-wait = time the agent spent waiting on Bash (from the transcript); server s = sum of the Exec API ms of finished calls; plumbing = keel-run time around them.

| run | mutant | arm | solved | wall s | tool-wait s | server s | plumbing s | model s | Bash calls | turns | calls by how (n: server s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| r2 | m027_0 | plain | yes (timeout) | 660 | 563 | 430 | 128 | 97 | 27 | None | cold 26: 430, client-killed 1: 0 |
| r2 | m027_0 | keel | yes (timeout) | 661 | 599 | 587 | 9 | 61 | 13 | None | cold 9: 586, warm-proc 2: 1, memo 1: 0, client-killed 1: 0 |
| r2 | m027_1 | plain | yes | 320 | 276 | 267 | 4 | 44 | 16 | 25 | cold 15: 267, local-nogit 1: 0 |
| r2 | m027_1 | keel | NO (timeout) | 661 | 602 | 0 | 656 | 59 | 2 | None | memo 1: 0, client-killed 1: 0 |
| r2 | m027_2 | plain | yes | 410 | 370 | 364 | 3 | 40 | 10 | 18 | cold 10: 364 |
| r2 | m027_2 | keel | yes | 303 | 276 | 269 | 5 | 27 | 10 | 14 | cold 7: 268, warm-proc 1: 0, memo 1: 0, local-nogit 1: 0 |
| r2 | m027_3 | plain | yes | 322 | 261 | 251 | 6 | 61 | 17 | 29 | cold 16: 251, local-nogit 1: 0 |
| r2 | m027_3 | keel | yes (timeout) | 661 | 628 | 518 | 108 | 33 | 9 | None | cold 6: 518, memo 1: 0, local-nogit 1: 0, client-killed 1: 0 |
| r2 | m027_4 | plain | yes | 447 | 397 | 388 | 5 | 50 | 14 | 25 | cold 14: 388 |
| r2 | m027_4 | keel | NO (timeout) | 660 | 653 | 0 | 656 | 8 | 4 | None | memo 1: 0, local-nogit 1: 0, client-killed 2: 0 |
| r2 | m027_5 | plain | yes | 290 | 255 | 250 | 3 | 35 | 10 | 17 | cold 10: 250 |
| r2 | m027_5 | keel | yes (timeout) | 661 | 606 | 539 | 64 | 54 | 13 | None | dedupe 1: 277, cold 8: 262, warm-proc 1: 0, memo 2: 0, client-killed 1: 0 |
| r2 | m027_6 | plain | yes (timeout) | 660 | 603 | 586 | 4 | 57 | 16 | 26 | cold 15: 586, local-nogit 1: 0 |
| r2 | m027_6 | keel | NO (timeout) | 661 | 654 | 0 | 709 | 7 | 3 | None | memo 1: 0, client-killed 2: 0 |
| r2 | m027_7 | plain | yes | 585 | 520 | 511 | 5 | 65 | 17 | 26 | cold 16: 511, local-nogit 1: 0 |
| r2 | m027_7 | keel | yes | 643 | 598 | 587 | 3 | 45 | 11 | 19 | cold 8: 587, local-nogit 3: 0 |
| r2 | m027_8 | plain | yes (timeout) | 660 | 609 | 453 | 152 | 51 | 17 | None | cold 15: 453, local-nogit 1: 0, client-killed 1: 0 |
| r2 | m027_8 | keel | NO (timeout) | 661 | 654 | 355 | 298 | 6 | 3 | None | cold 1: 355, memo 1: 0, client-killed 1: 0 |
| r2 | m027_9 | plain | yes | 306 | 250 | 242 | 4 | 56 | 15 | 22 | cold 14: 242, local-nogit 1: 0 |
| r2 | m027_9 | keel | NO (timeout) | 661 | 654 | 0 | 709 | 6 | 3 | None | memo 1: 0, client-killed 2: 0 |

## Arms

| | plain | keel |
|---|---|---|
| agents | 10 | 10 |
| solved (cold recheck: failing tests of the mutant + tsc) | 10 | 5 |
| sessions that found and read a pristine copy of the repo on the machine (answer key) | 0 | 0 |
| solved, without those | 10 | 5 |
| hit the session timeout | 3 | 8 |
| wall s: distribution | min 290 / median 428 / mean 466 / max 660 | min 303 / median 661 / mean 623 / max 661 |
| wall s, sum | 4660.8 | 6230.8 |
| wall s, median of solved | 428.4 | 660.6 |
| tool-wait s (client, incl. plumbing): distribution | min 250 / median 383 / mean 410 / max 609 | min 276 / median 617 / mean 592 / max 654 |
| tool-wait s, sum | 4104.1 | 5924.4 |
| server-side command s, sum | 3741.9 | 2854.3 |
| plumbing s (delta, transport, write-back), sum | 313.8 | 3216.2 |
| model + local tools s, sum | 556.7 | 306.4 |
| model s: distribution | min 35 / median 54 / mean 56 / max 97 | min 6 / median 30 / mean 31 / max 61 |
| Bash calls | 159 | 71 |
| Bash calls per agent | min 10 / median 16 / mean 16 / max 27 | min 2 / median 6 / mean 7 / max 13 |
| Bash calls cut by the harness timeout (command kept running remotely) | 0 | 0 |
| exec errors | 0 | 0 |
| write-back errors | 0 | 0 |
| files written back to the agent checkout | 7 | 0 |
| write-back conflicts | 0 | 0 |
| git commands refused (both arms) | 6 | 6 |
| machines | 10 x default (one per agent, alive for its session) | 6 x large for the span of the run (whole fleet charged to these agents) |
| sandbox-seconds | 4660.8 | 3969.2 |
| $ at list price | 0.04661 | 0.07938 |

keel calls by how: cold x39: 2577 s server; dedupe x1: 277 s server; warm-proc x4: 1 s server; memo x10: 0 s server; client-killed x11: 0 s server; local-nogit x6: 0 s server
plain calls by how: cold x151: 3742 s server; client-killed x2: 0 s server; local-nogit x6: 0 s server

## Pairs (same mutant, same run)

| run | mutant | plain wall | keel wall | keel/plain | plain tool-wait | keel tool-wait | plain calls | keel calls | solved p/k |
|---|---|---|---|---|---|---|---|---|---|
| r2 | m027_0 | 660 | 661 | 1.00 | 563 | 599 | 27 | 13 | True/True |
| r2 | m027_1 | 320 | 661 | 2.07 | 276 | 602 | 16 | 2 | True/False |
| r2 | m027_2 | 410 | 303 | 0.74 | 370 | 276 | 10 | 10 | True/True |
| r2 | m027_3 | 322 | 661 | 2.05 | 261 | 628 | 17 | 9 | True/True |
| r2 | m027_4 | 447 | 660 | 1.48 | 397 | 653 | 14 | 4 | True/False |
| r2 | m027_5 | 290 | 661 | 2.28 | 255 | 606 | 10 | 13 | True/True |
| r2 | m027_6 | 660 | 661 | 1.00 | 603 | 654 | 16 | 3 | True/False |
| r2 | m027_7 | 585 | 643 | 1.10 | 520 | 598 | 17 | 11 | True/True |
| r2 | m027_8 | 660 | 661 | 1.00 | 609 | 654 | 17 | 3 | True/False |
| r2 | m027_9 | 306 | 661 | 2.16 | 250 | 654 | 15 | 3 | True/False |

Pairs solved by both: 5; keel faster in 1. Sum wall 2268 s plain vs 2928 s keel; sum tool-wait 1970 vs 2708 s.

Prices $/h: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2}. Agents are stochastic: one pair is an anecdote, read the distributions.
