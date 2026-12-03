# keel: 3-minute pitch (spoken) + 2 min Q&A

Setup before you walk in: desktop with two terminals ready (`bash live/demo.sh`, left plain Boat sandbox, right keel), deck open in Chrome (deck2, `?present=1`; keys: Right next, Enter proof, P recorded pair, Q Q&A cards, N notes), "your edit" page in a second tab. Numbers marked [pair] come from live/demo/card.json of the newest run; say what the screen shows.

| clock | screen | say |
|---|---|---|
| 0:00 | desktop, two terminals | "Two Claude Code agents. Same model, same ticket: three small bugs in Excalidraw. Same rule for both: after every edit run typecheck, lint and the full test suite. Left is a plain Boat sandbox. Right is keel. I start both now." (Enter) |
| 0:15 | deck: 91% | "We recorded 247 agent sessions on this repo. 91 percent of the time the agent is waiting for a tool call, mostly tests. And between two edits almost nothing changed." |
| 0:30 | deck: 91% stays (thesis line is on the title) | "So the VM is the wrong unit. The tool call is. keel sits under the agent, which is unmodified, and makes each call do a fraction of the work." |
| 0:45 | zoom: tests | "After an edit only the tests that reach that code run. 3 files of 161. 34 seconds becomes 6. The agent can type any shell line: we swap the tool binary inside the call, so pipes and loops still work." |
| 1:00 | zoom: checker | "The type checker stays loaded. 11 seconds becomes 0.2." |
| 1:10 | zoom: machine + other host | "Now below the process. Your sandboxes have KVM, so we run Firecracker inside them. A new isolated machine is a memory clone: 12 milliseconds. boat fork is 8.6 seconds. And a warm process answers on another host in 93 milliseconds: its memory comes over the network page by page." |
| 1:35 | zoom: resume | "And we checkpoint an unmodified vitest while it runs. After an edit it continues from the last checkpoint before it read that file. 331 seconds becomes 10." |
| 1:50 | deck: scale | "100 real sessions replayed at once on 20 machines: 1.4 times faster with a third of the CPU. Cheaper per second used. Count the idle fleet and it's 16 percent dearer. It loses when an edit touches code every test imports." |
| 2:10 | desktop | "Back to the agents. keel is done, all three fixes, checked after every edit. Plain is still in its first test run. Earlier today, on a ticket the keel machine had never seen: [80 seconds against 620]. On this one: [70 against 814], at a sixth of the compute cost." |
| 2:35 | "your edit" tab | "Every number has a baseline and a rerun command in the repo. One ask for Boat: a fork that carries memory. Then all of this is one API call. Type an edit yourself." |
| 2:55 | deck: end card | "Thanks." |

## Q&A (2 min), one or two sentences each
- **Is the answer the same as the real tool?** Lint 307 of 307 byte-identical, typecheck 40 of 40, test verdicts 182 of 183. In the 100-agent replay 82 percent of outputs are identical; the baseline run twice gives 83. Test verdicts differ in 2.9 percent of calls against 1.0, mostly flaky tests under load.
- **Config edits?** A session that edits tsconfig or the vitest config gets its own warm process built from its files. First call is the real command, the next is 0.06 seconds against 9.6.
- **Cost at 1, 10, 100 agents?** One pair: $0.0014 for the whole keel machine against $0.0081 for the plain sandbox. 100 agents on 20 machines: 21 percent cheaper per second used, 16 percent dearer if the whole idle fleet is counted.
- **Why not a bigger sandbox?** The baseline had 400 vCPU, keel 160. keel used a third of the CPU. The gain is work removed, not cores added.
- **Why Firecracker inside the sandbox?** A clone is 12 ms and shares memory pages. boat fork is seconds and copies disk only.
- **Other stacks?** pydantic with no repo-specific code: 1,728 seconds of tool wait becomes 436.
- **Where does it lose?** Edits that reach 21 or more test files, a small fleet under 100 agents (calls queue), and a clone per call pays page faults.
- **What should Boat change?** Fork with memory, fork from live disk, snapshots that restore on every CPU model.
