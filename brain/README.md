# brain: how Greenlight learns as a whole

One loop over six decisions. Every cycle reads what the other lanes left on disk and the live event feed, updates one policy per decision, and writes each policy where the lane that acts on it reads it. For agents: a CLI, JSON and short markdown. No dashboard.

| Decision | Reads | Writes | Read by |
|---|---|---|---|
| Who to hunt | dossiers, critic scores, events per segment, RUNS/scout/backtest.json, RUNS/hunter/candidates.jsonl | RUNS/brain/hunt.json | hunter, scout |
| What to make | storyboards, critic sub-scores, the plan judges (RUNS/biz/*/plan/judge-*.md, PLAN.md), watch-through per hook | RUNS/brain/creative.json | director, plan stage |
| How to make it | critic must-fixes (pipeline critic, studio critic files, revision notes) | brain/LESSONS.md, brain/LESSONS.brief.md | studio film agents |
| The models | RUNS/learn/*/results.json, clip-level critic notes, events | RUNS/brain/dataset.json | ltx-train, ltx-serve |
| Price and offer | CREEM events through web /api/events | RUNS/brain/offers.json | web, creem |
| Money | RUNS/ledger.jsonl, RUNS/gpu/usage.jsonl | RUNS/brain/money.json | pipeline, demo |

## Run it

```
bun brain/cli.ts cycle                         # one full cycle (re-runs itself under the Claude gateway for the Fable call)
bun brain/cli.ts cycle --no-llm --no-post      # no Fable call, no POST to the site
bun brain/cli.ts explain                       # the loop in plain words, with today's numbers (--json for the state)
bun brain/cli.ts changes --n 30                # every change of mind: before, after, why
bun brain/cli.ts next                          # who to film next, who to hunt next
bun brain/cli.ts watch --every 15 --until 16:00   # the 15-minute loop (UTC), one cycle at a time
```

Outputs: RUNS/brain/state.json (per decision: policy, signal label, evidence, last change), RUNS/brain/changes.jsonl (one line per change of mind), RUNS/brain/cycles.jsonl, the six files above, brain/LOOP.md (the one page, regenerated with real numbers), status/brain.md (regenerated), and the same state at GET /api/learn under the key `brain`.

## Rules it keeps

- Every policy carries one signal label: real sales, test sales (our own sandbox events), critic score (stand-in for sales), judge score (stand-in for sales), backtest, measured cost, or designed (no data). Test events never move a policy.
- A winner needs a lead larger than twice the standard error of the difference; otherwise the policy is "keep trying all of them". For plan lenses the difference is taken plan by plan (paired), with 4 plans at least.
- A craft rule needs the same root cause as a must-fix in two different films. Rules are append-only (ids BL-nn); a rule that loses its evidence is retired, and its id is not used again.
- A new LoRA is the default only when the blind judge prefers it to the base model by more than the judge's own repeat noise.
- Brain proposes; it never creates a price, edits another lane's code or brief, or sends anything to anyone.

## Files

- cli.ts: commands, the cycle, the change log, LOOP.md and status/brain.md.
- collect.ts: read-only readers for every other lane's output.
- stages.ts: the six decisions (hunt uses learn/bandit.ts for the Thompson draw).
- plans.ts: the plan stage as a lesson: which lens the three judges reward, what the thumb judge stops for, how often the seats agree (`bun brain/plans.ts` prints it).
- lessons.ts: must-fixes into categories and rules (one Fable call on the Claude gateway per cycle with new notes), adoption and the before/after measure.
- lib.ts: paths and small helpers.
