# live race: pair1

Real Claude Code agents (headless, model haiku), prompt "The test suite is failing. Find the bug and fix it. ..."
plain = one Boat default sandbox per agent, every Bash call cold (live/plaind.py). keel = keeld fleet (6 x large). Same local checkout + hook in both arms.

tool-wait = time the agent spent waiting on Bash (from the transcript); server s = sum of the Exec API ms of finished calls; plumbing = keel-run time around them.

| run | mutant | arm | solved | wall s | tool-wait s | server s | plumbing s | model s | Bash calls | turns | calls by how (n: server s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| pair1 | m013+m014+m041 | plain | yes | 1133 | 0 | 1080 | 4 | 1133 | 0 | None | cold 13: 1080 |
| pair1 | m013+m014+m041 | keel | yes | 527 | 0 | 462 | 7 | 527 | 0 | None | cold 12: 461, warm-proc 5: 1 |

## Arms

| | plain | keel |
|---|---|---|
| agents | 1 | 1 |
| solved (cold recheck: failing tests of the mutant + tsc) | 1 | 1 |
| sessions that found and read a pristine copy of the repo on the machine (answer key) | 0 | 0 |
| solved, without those | 1 | 1 |
| hit the session timeout | 0 | 0 |
| wall s: distribution | min 1133 / median 1133 / mean 1133 / max 1133 | min 527 / median 527 / mean 527 / max 527 |
| wall s, sum | 1133.1 | 526.8 |
| wall s, median of solved | 1133.1 | 526.8 |
| tool-wait s (client, incl. plumbing): distribution | min 0 / median 0 / mean 0 / max 0 | min 0 / median 0 / mean 0 / max 0 |
| tool-wait s, sum | 0.0 | 0.0 |
| server-side command s, sum | 1080.1 | 462.0 |
| plumbing s (delta, transport, write-back), sum | 4.1 | 6.9 |
| model + local tools s, sum | 1133.1 | 526.8 |
| model s: distribution | min 1133 / median 1133 / mean 1133 / max 1133 | min 527 / median 527 / mean 527 / max 527 |
| Bash calls | 0 | 0 |
| Bash calls per agent | min 0 / median 0 / mean 0 / max 0 | min 0 / median 0 / mean 0 / max 0 |
| Bash calls cut by the harness timeout (command kept running remotely) | 0 | 0 |
| exec errors | 0 | 0 |
| write-back errors | 0 | 0 |
| files written back to the agent checkout | 0 | 0 |
| write-back conflicts | 0 | 0 |
| git commands refused (both arms) | 0 | 0 |
| machines | 1 x default (one per agent, alive for its session) | 6 x large for the span of the run (whole fleet charged to these agents) |
| sandbox-seconds | 1133.1 | 3160.8 |
| $ at list price | 0.01133 | 0.06322 |

keel calls by how: cold x12: 461 s server; warm-proc x5: 1 s server
plain calls by how: cold x13: 1080 s server

## Pairs (same mutant, same run)

| run | mutant | plain wall | keel wall | keel/plain | plain tool-wait | keel tool-wait | plain calls | keel calls | solved p/k |
|---|---|---|---|---|---|---|---|---|---|
| pair1 | m013+m014+m041 | 1133 | 527 | 0.46 | 0 | 0 | 0 | 0 | True/True |

Pairs solved by both: 1; keel faster in 1. Sum wall 1133 s plain vs 527 s keel; sum tool-wait 0 vs 0 s.

Prices $/h: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2}. Agents are stochastic: one pair is an anecdote, read the distributions.
