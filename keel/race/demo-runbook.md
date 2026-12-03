# keel demo runbook (3 min, laptop in the room) — for docs/demo-runbook.md (owner: story; text from race)

Token: the contents of `.keel-token` (shown here as TOKEN). Never paste it on screen; open the URL before the meeting.

## Before (T-15 min)
1. Open https://box-node-54edd23ac9e43f5b-8789.on.boat.dev/?token=TOKEN (sets a cookie; afterwards plain / works).
   Expect: the race tab replaying the final N=100 at 20x. 401 = wrong token. 502 = dashboard or relay down (see "If it breaks").
2. Open the offline file too, in a second browser tab: race/results/20261203T140102Z-keelrerun/replay.html (copy it to the laptop; no network needed).
3. On the box, clean the cold side's 3 sandboxes (an earlier run can leave files behind):
   `cd ~/work/keel && python3 race/baseline/pool.py reset && curl -s -X POST -H "Authorization: Bearer $(cat .keel-token)" http://127.0.0.1:8791/admin/reset`
4. Click "your edit" once, change nothing, press "run on keel and cold": wakes keel's warm handlers and the cold sandboxes.

## The 3 minutes
- 0:00 race tab (default). Left = baseline (Boat recipe: one sandbox per agent, every call cold), right = keel. Counters: agents
  done, tool calls, tool-wait s, $, identical-to-baseline, calls by how (cold / memo / warm / native). Press **t** for the numbers table.
  Headline (final N=100, 20 x large, memo emptied): tool-wait 43173 -> 30250 s = 1.43x faster, 100/100 sessions both,
  CPU-s 3x less; whole-fleet $ 0.44 -> 0.54 = 1.2x DEARER (span 1339 vs 1017 s), per-use $ 0.43 -> 0.34. Say the loss too.
- 1:00 tab **your edit**: path packages/math/src/point.ts, line 80, change one character, "run on keel and cold".
  Expect (14:40 run, 6-machine front): typecheck 0.24 s vs 24.8 s cold, lint 2.0 s vs 52.1 s, test 0.38 s vs 1.5 s, "identical" on every row.
  Agent-wrapped style (+ full suite): suite 62 s vs 114 s, same 2970 passed (row may say DIFFERS: tail window only).
  A tsconfig.json edit runs cold on keel today (typecheck 13.9 vs 18.4 s, lint 54 vs 36 s = a loss) unless memo deploys the cfgtc build.
- 2:00 tab **stack + claims**: the path of one tool call (router -> memo / native lint / warm tsc / selected tests / clones -> Boat);
  the claims table lists every win AND loss with its result file. Point at one loss.
- 2:40 tab **live agents** (if live/ has a finished run): real Claude Code agents, keel arm vs plain arm, solved + wall time.

## If it breaks
- Network dies / 502 / 401 loops: switch to the offline replay.html tab (plays the recorded race, numbers table on **t**;
  'your edit' shows the recorded result). Nothing else needs the network.
- Dashboard down (on the box): `cd ~/work/keel && python3 race/dashboard/server.py` (port 8789), relay:
  `cd /tmp && boat --no-update forward bx_a62adjb4 --reverse --local 8789 --remote 8789`. Tailscale fallback: http://100.82.99.33:8789/?token=TOKEN
- 'your edit' shows error on keel: keel fleet down (memo/url) -> say so, show the recorded numbers above. Cold side error: race-b00..b02 gone.
- Replay of another run: ?replay=<run dir name>; live race: ?live=1; open a tab directly: ?tab=edit|stack|live; speed: ?speed=20.
