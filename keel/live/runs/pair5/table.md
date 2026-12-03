# live race: pair5

Real Claude Code agents (headless, model haiku), prompt "The test suite is failing. Find the bug and fix it. ..."
plain = one Boat default sandbox per agent, every Bash call cold (live/plaind.py). keel = keeld fleet (6 x large). Same local checkout + hook in both arms.

tool-wait = time the agent spent waiting on Bash (from the transcript); server s = sum of the Exec API ms of finished calls; plumbing = keel-run time around them.

| run | mutant | arm | solved | wall s | tool-wait s | server s | plumbing s | model s | Bash calls | turns | calls by how (n: server s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| pair5 | m013+m014+m041 | plain | yes | 814 | 0 | 702 | 9 | 814 | 0 | None | cold 34: 702 |
| pair5 | m013+m014+m041 | keel | yes | 70 | 0 | 17 | 6 | 70 | 0 | None | warm-proc 9: 14, cold 8: 3 |

## Arms

| | plain | keel |
|---|---|---|
| agents | 1 | 1 |
| solved (cold recheck: failing tests of the mutant + tsc) | 1 | 1 |
| sessions that found and read a pristine copy of the repo on the machine (answer key) | 0 | 0 |
| solved, without those | 1 | 1 |
| hit the session timeout | 0 | 0 |
| wall s: distribution | min 814 / median 814 / mean 814 / max 814 | min 70 / median 70 / mean 70 / max 70 |
| wall s, sum | 814.2 | 70.1 |
| wall s, median of solved | 814.2 | 70.1 |
| tool-wait s (client, incl. plumbing): distribution | min 0 / median 0 / mean 0 / max 0 | min 0 / median 0 / mean 0 / max 0 |
| tool-wait s, sum | 0.0 | 0.0 |
| server-side command s, sum | 702.2 | 16.6 |
| plumbing s (delta, transport, write-back), sum | 9.1 | 6.3 |
| model + local tools s, sum | 814.2 | 70.1 |
| model s: distribution | min 814 / median 814 / mean 814 / max 814 | min 70 / median 70 / mean 70 / max 70 |
| Bash calls | 0 | 0 |
| Bash calls per agent | min 0 / median 0 / mean 0 / max 0 | min 0 / median 0 / mean 0 / max 0 |
| Bash calls cut by the harness timeout (command kept running remotely) | 0 | 0 |
| exec errors | 0 | 0 |
| write-back errors | 0 | 0 |
| files written back to the agent checkout | 0 | 0 |
| write-back conflicts | 0 | 0 |
| git commands refused (both arms) | 0 | 0 |
| machines | 1 x default (one per agent, alive for its session) | 6 x large for the span of the run (whole fleet charged to these agents) |
| sandbox-seconds | 814.2 | 420.6 |
| $ at list price | 0.00814 | 0.00841 |

keel calls by how: warm-proc x9: 14 s server; cold x8: 3 s server
plain calls by how: cold x34: 702 s server

## Pairs (same mutant, same run)

| run | mutant | plain wall | keel wall | keel/plain | plain tool-wait | keel tool-wait | plain calls | keel calls | solved p/k |
|---|---|---|---|---|---|---|---|---|---|
| pair5 | m013+m014+m041 | 814 | 70 | 0.09 | 0 | 0 | 0 | 0 | True/True |

Pairs solved by both: 1; keel faster in 1. Sum wall 814 s plain vs 70 s keel; sum tool-wait 0 vs 0 s.

Prices $/h: {"small": 0.018, "default": 0.036, "large": 0.072, "xlarge": 0.2}. Agents are stochastic: one pair is an anecdote, read the distributions.
