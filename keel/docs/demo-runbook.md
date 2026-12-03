# Live pitch runbook: 3:00 pitch + 2:00 Q&A (16:15 UTC, judge's room)

Two screens or two windows: A = the deck (`deck/index.html?present=1`, keys in status/deck.md), B = the demo pair
(tmux from `bash live/demo.sh`). Rebuild numbers just before: `bash claims/refresh.sh && python3 deck/build.py`.

## Before walking in
- B: `bash live/demo.sh` (2 real Claude Code TUIs, Haiku: left a plain default Boat sandbox, right keel-shell; same 3-ticket
  queue live/demo/ticket.txt, rule: after every edit run typecheck, lint, full suite). Press ENTER to start both early enough
  that the keel side is done by 2:20; the plain side keeps running, and that is the point. Needs live-keel, live-a09 and the
  Claude gateway (status/live.md lists the sandboxes kept alive).
- Optional live depth demos in two more panes, typed but not run: `DEMO_FORK=0 bash substrate/demo.sh`, `bash mesh/demo.sh`.

## The 3:00 (lead's final order)
| clock | screen | what |
|---|---|---|
| 0:00-0:20 | A, verify loop step | Headline: the edit-then-verify loop, seconds on keel vs minutes plain (README "The edit-then-verify loop"; card.json numbers if the pair is done). |
| 0:20-1:40 | A, stack steps, top to bottom | How is that possible: one number per layer (README "How is that possible" block). Optional at the Firecracker layer: run the substrate demo pane (clones), at the remote-fork layer the mesh pane. |
| 1:40-2:20 | A, statistics step | micro race, final N=100 (tool-wait, CPU, cost), pydantic (README "Statistics"). |
| 2:20-2:40 | A, loses + ask step | 5 loss lines, 5 asks (README "Where keel loses", "What we would ask Boat for"). |
| 2:40-3:00 | B | The two terminals: keel done, plain still checking; the card at the bottom (time to done, cost of the pair, scaled to 1,000 tasks). |

## Fallbacks
- Pair not started, dead, or the network is down: `bash live/demo.sh --replay` (recorded pair, live/demo/pair.cast when it
  exists, else live/results/demo-pair.json); or deck step 11 (live/demo/pair.mp4).
- Deck will not load: deck/keel-deck.pdf. Depth demo hangs for more than 5 s: Ctrl-C and read the row from the deck.
- Race dashboard (replay of the 100-agent run, "your edit"): URL in race/state/demo-url.txt plus `?token=` and .keel-token.

## Q&A (2:00)
docs/qa.md: 8 likely questions, at most 2 sentences each, every number with a claim id; the deck shows them as overlay cards.
Any number on request: `bash claims/run.sh <id>` (rereads its result file, no sandbox, a few seconds).
