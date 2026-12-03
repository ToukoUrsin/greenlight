# live race: pair4

Real Claude Code agents (headless, model haiku), prompt "The test suite is failing. Find the bug and fix it. ..."
plain = one Boat default sandbox per agent, every Bash call cold (live/plaind.py). keel = keeld fleet (6 x large). Same local checkout + hook in both arms.

tool-wait = time the agent spent waiting on Bash (from the transcript); server s = sum of the Exec API ms of finished calls; plumbing = keel-run time around them.

| run | mutant | arm | solved | wall s | tool-wait s | server s | plumbing s | model s | Bash calls | turns | calls by how (n: server s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| pair4 | m013+m014+m041 | plain | yes | 1020 | 0 | 950 | 6 | 1020 | 0 | None | cold 19: 950 |
| pair4 | m013+m014+m041 | keel | yes | 66 | 0 | 6 | 6 | 66 | 0 | None | warm-proc+cold+warm-proc 3: 4, cold 10: 2, warm-proc 2: 0 |

## Arms

| | plain | keel |
|---|---|---|
| agents | 1 | 1 |
| solved (cold recheck: failing tests of the mutant + tsc) | 1 | 1 |
| sessions that found and read a pristine copy of the repo on the machine (answer key) | 0 | 0 |
| solved, without those | 1 | 1 |
| hit the session timeout | 0 | 0 |
| wall s: distribution | min 1020 / median 1020 / mean 1020 / max 1020 | min 66 / median 66 / mean 66 / max 66 |
| wall s, sum | 1019.5 | 66.1 |
| wall s, median of solved | 1019.5 | 66.1 |
| tool-wait s (client, incl. plumbing): distribution | min 0 / median 0 / mean 0 / max 0 | min 0 / median 0 / mean 0 / max 0 |
| tool-wait s, sum | 0.0 | 0.0 |
| server-side command s, sum | 950.0 | 5.6 |
| plumbing s (delta, transport, write-back), sum | 6.4 | 5.5 |
| model + local tools s, sum | 1019.5 | 66.1 |
| model s: distribution | min 1020 / median 1020 / mean 1020 / max 1020 | min 66 / median 66 / mean 66 / max 66 |
| Bash calls | 0 | 0 |
| Bash calls per agent | min 0 / median 0 / mean 0 / max 0 | min 0 / median 0 / mean 0 / max 0 |
| Bash calls cut by the harness timeout (command kept running remotely) | 0 | 0 |
| exec errors | 0 | 0 |
| write-back errors | 0 | 0 |
| files written back to the agent checkout | 0 | 0 |
| write-back conflicts | 0 | 0 |
| git commands refused (both arms) | 1 | 0 |
| machines | 1 x default (one per agent, alive for its session) | 6 x large for the span of the run (whole fleet charged to these agents) |
| sandbox-seconds | 1019.5 | 396.6 |
| $ at list price | 0.01019 | 0.00793 |

keel calls by how: warm-proc+cold+warm-proc x3: 4 s server; cold x10: 2 s server; warm-proc x2: 0 s server
plain calls by how: cold x19: 950 s server

## Pairs (same mutant, same run)

| run | mutant | plain wall | keel wall | keel/plain | plain tool-wait | keel tool-wait | plain calls | keel calls | solved p/k |
|---|---|---|---|---|---|---|---|---|---|
| pair4 | m013+m014+m041 | 1020 | 66 | 0.06 | 0 | 0 | 0 | 0 | True/True |

Pairs solved by both: 1; keel faster in 1. Sum wall 1020 s plain vs 66 s keel; sum tool-wait 0 vs 0 s.

Prices $/h: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2}. Agents are stochastic: one pair is an anecdote, read the distributions.
