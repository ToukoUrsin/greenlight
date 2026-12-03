# keel: the tool call is the unit, not the VM

Coding agents spend most of their time waiting for tools: in recorded Claude Code sessions on excalidraw, tool execution is
most of session time and tests, typecheck and lint most of tool time (`wl.tool_share`). On Boat each agent runs every check
cold in its own sandbox. keel sits under unmodified agents and handles each heavy tool call on its own; anything it cannot
prove equal to the real command runs the real command.

Who it is for: anyone running coding agents on a repo with a slow test suite, where the sandbox spends most of its time
re-running checks that barely changed.

Built at Arctic Express (3.12.2026) for the Boat challenge "Anti-SaaS: build something absurdly technical".
Target: excalidraw at 548eff0c (pnpm, vitest 161 files / 3018 tests, tsc, ESLint 7, Prettier).

## Demo: two Claude Code agents, same ticket, plain Boat vs keel

The situation keel is for: the edit-then-verify loop in a big repo. Two Claude Code agents (Haiku) get the same ticket of a
few small fixes and the same rule: after every edit, run typecheck, lint and the full test suite. Left: a plain default Boat
sandbox, every check cold. Right: every Bash call through keel (a PreToolUse hook sends it to keeld). A bar under the panes
counts checks run, seconds waited and machine-seconds; the end card shows time to done and the cost of the pair, scaled to
1,000 tasks. Run it: `bash live/demo.sh` (one live pair); without the live fleet: `bash live/demo.sh --replay` (a recorded
pair). How it works and what it needs: status/live.md, live/ and [docs/demo-runbook.md](docs/demo-runbook.md).

<!-- demo:begin -->
Recorded demo pair `pair5` (`live/demo/card.json`): ticket m013+m014+m041, model haiku, plain on one default sandbox, keel on one large machine; how keel answered its calls: cold 8, warm-proc 9.

| | plain Boat sandbox | keel |
|---|---|---|
| time to done (s) | 814.2 | 70.1 |
| ticket solved (cold recheck) | yes | yes |
| checks run | 13 | 12 |
| Bash calls | 34 | 17 |
| seconds waited on tools | 711.2 | 22.9 |
| machine-seconds | 814.2 | 70.1 whole run, 16.6 in use |
| cost of the pair ($, Boat list price) | 0.008142 | 0.001403 whole run, 0.000332 in use |
| scaled to 1,000 tasks ($) | 8.14 | 1.4 whole run, 0.33 in use |

keel finished 11.61x sooner on this pair (one pair: a demonstration, not a statistic).
All recorded demo pairs, same ticket: pair1 1,133.1 -> 526.8 s (2.15x); pair3 684.6 -> 109.1 s (6.28x); pair4 1,019.5 -> 66.1 s (15.42x); pair5 814.2 -> 70.1 s (11.62x) (`live.pair1.time`, `live.pair3.time`, `live.pair4.time`, `live.pair5.time`).
- Note from live: the keel machine had served this ticket before (pre-flight + earlier pairs), so full-suite results for file states it had already seen came from memo in 0.1-0.2 s; first-time cost measured in pre-flight 13:50: 22 s at ticket start, 25.9 s after fix 1, 4.8 s after fix 2
- Note from live: build: live-keel keeld = memo 13:53 build + shim/deploy.sh (tool drop-ins for vitest and tsc, 14:41), client live/keel-run in thin mode (every line sent as typed, no client-side splitting; bare pnpm test still mapped to --watch=false)
<!-- demo:end -->

## Why: faster and cheaper

- **Faster**, because each tool call does a fraction of the work: only the tests an edit can affect run, the type checker is
  already loaded, and lint answers what is proven unchanged.
- **Cheaper**, because less work means fewer machine-seconds: a verify loop that holds a plain sandbox for minutes holds a
  keel machine for seconds, and one warm machine is shared by many agents.

### The edit-then-verify loop, one check at a time

An agent edits a file, then runs the checks. Each row: the same check, same repo, plain sandbox vs keel. The demo pair
[above](#demo-two-claude-code-agents-same-ticket-plain-boat-vs-keel) is the same loop with real agents.

<!-- loop:begin -->
| check after an edit | plain Boat sandbox (default, 4 vCPU), cold | same command cold, in keel's own measurement | keel | claim ids |
|---|---|---|---|---|
| full test suite (`pnpm test:app`) | 165.07 s | 33.85 s (16 vCPU) | 6.18 s median (16 vCPU): only the test files whose coverage touches the edit (182/183 same per-test verdicts) | `wl.cold`, `warm.vitest_cov` |
| typecheck (`pnpm test:typecheck`) | 14.65 s | 11.14 s (16 vCPU) | 0.195 s median: tsc already loaded (40/40 byte-identical) | `wl.cold`, `warm.tsc_body` |
| lint (`pnpm test:code`), first call after an edit | 59.75 s | 58.21 s | 0.1 s median: answers what is proven unchanged, warm ESLint on edited files (307/307 equal to ESLint) | `wl.cold`, `rw.lint_first_call` |

One full verify after an edit (tests + typecheck + lint, the rows above added up): 239.5 s on a plain sandbox, 6.50 s on keel.

With real agents: the demo pair (two Claude Code terminals, Haiku, a queue of 3 small tickets, all three checks after every edit) took 814.2 -> 70.1 s to done and 711.2 -> 22.9 s waiting on tools (`live.pair5.time`, `live.pair5.tool_wait`; one pair, details and caveats in the Demo section).
<!-- loop:end -->

## How: the stack, one number per layer, top to bottom

![keel stack](docs/stack.svg)

<!-- depth:begin -->
| layer, top to bottom | what it does | baseline -> keel | claim id |
|---|---|---|---|
| Router | finds the one heavy tool call inside the agent's shell line (timeout, pipes, > /tmp/x) and runs the rest for real | 108,516 -> 3,936 ms (sum) (5 real agent command shapes) | `memo.pipe` |
| Tests chosen by coverage | warm Vitest runs only the test files whose v8 coverage touches the edit (p50 2 of 161 files) | 33,850 -> 6,181 ms p50 | `warm.vitest_cov` |
| Type checker kept loaded | tsc keeps the program in memory; body edit | 11,143.5 -> 195 ms | `warm.tsc_body` |
| Native type checker | tsgo (TypeScript 7 preview) where its output equals tsc's, cold | 12.87 -> 2.27 s | `native.tsgo` |
| Lint proven unchanged | keel-lint (Rust) certifies unchanged files and the import graph; warm ESLint on the rest | 58,213 -> 100 ms median | `rw.lint_first_call` |
| Read sets, eBPF | keel-trace records what a command reads; full ESLint run traced, strace -> keel-trace | 96.08 -> 41.81 s | `trace.vs_strace` |
| Firecracker inside a Boat sandbox | a fresh machine cloned with its memory, vs boat fork | 8,602 -> 12.35 ms | `sub.clone` |
| Many clones | 300 clones, 32 at a time, per isolated copy, vs boat fork | 9.00 -> 0.0191 s per isolated copy | `sub.clone_vs_fork` |
| Remote fork | a warm template answers on a machine that holds nothing: userfaultfd pages over IPv6, vs boat fork + restart + clone | 17,000 -> 93 ms | `mesh.first_contact` |
| Resume from a checkpoint | unmodified vitest, full suite, resumed mid-run after an edit to a file it reads late (best case; the median edit gains nothing: res.w2_full_median) | 331.2 -> 10.58 s | `res.w2_full_source_edit` |

Live, below the process: `DEMO_FORK=0 bash substrate/demo.sh` (clones in a sandbox), `bash mesh/demo.sh` (remote fork).
<!-- depth:end -->

### How it works

### What happens to one tool call

1. The agent's harness sends the shell command and its workspace delta (path -> sha256) to keeld (Exec API, bearer token).
2. keeld looks for one known heavy tool call inside the shell text (tsc, vitest, eslint, prettier), even when wrapped in
   `timeout`, pipes or `> /tmp/x` (`memo.pipe`).
3. It asks, in order: is this exact read-set already in the fleet memo (`memo.*`)? Can a handler answer it: warm tsc
   (`warm.tsc_*`), keel-lint (`rw.*`), coverage-selected tests (`warm.vitest_cov`), a resumed checkpoint (`res.*`)?
4. The handler's answer replaces only that tool call; the rest of the shell line runs for real, so the agent sees the same
   bytes and exit code. Equality is checked against the real command on mutants (injected bugs) and recorded agent states.
5. Otherwise the real command runs cold, as in the baseline. After an edit to tsconfig*, package.json, vitest/vite config,
   setupTests, .eslintrc or .prettierrc, the first call is the real command; later calls with the same config are served by a
   warm process built with the new settings (`cfgtc.*`, `cfgtest.*`). Dependency changes (node_modules, the lockfile) run cold.

### How Boat is used

- Sandboxes: `boat new --from keel-base` gives a 4-16 vCPU Ubuntu machine with the repo, node_modules, Firecracker and a
  guest image already in place. The baseline is Boat's own parallel-agents recipe: one default sandbox per agent.
- KVM inside a sandbox: `/dev/kvm` lets celld (substrate/) boot a Firecracker microVM, snapshot it with the tool loaded,
  and restore copy-on-write clones of it per call (`sub.clone`, `sub.clone_vs_process`).
- Fork and named snapshots: `boat fork` copies a machine that already has the template to another host; the template
  restores there (`sub.fanout`). mesh/ moves a warm template without copying it first: pages come over IPv6 on demand
  (`mesh.first_contact`). The race baseline is one fork of keel-base per agent (10 or 100).
- IPv6 mesh: every sandbox has a public IPv6 address; keeld machines, tool handlers and replicas talk directly with
  keep-alive HTTP, without the https proxy (`memo.transport`).
- exec / scp: deploys, the baseline executor and all benchmarks run through `boat exec`.

## Scale: many agents at once, and a second stack

<!-- scale:begin -->
- Final run, 100 agents, keel on 20 large machines (160 vCPU against 400), memo emptied first: 43,173 -> 30,249.9 s tool-wait (sum) (1.43x less time; unverified: 1344/1638 normalised-identical; 1441/1638 after fs metadata; 82 verdict or unexplained); CPU 124,285.3 -> 41,820.9 CPU-s (2.97x less); cost of the whole fleet incl. idle 0.4757 -> 0.5497 $ per run (1.16x more); cost per use 0.4317 -> 0.3389 $ per run (1.27x less); per agent session 454 -> 323 s tool-wait per session, mean; run span 1,017 -> 1,339 s (1.32x more) (`race.n100_final_cold`, `race.n100_final_cold_cpu`, `race.n100_final_cold_cost`, `race.n100_final_cold_cost_per_use`, `race.final_per_agent`, `race.n100_final_cold_span`).
- Same 10 recorded agent sessions, the final fleet, 20 large machines: 4,561.5 -> 1,254.4 s tool-wait (3.64x less; unverified: 195/210 calls equal after fs metadata) (`memo.micro_w3_20`).
- 100 agents, CPU: 124,285.3 -> 42,061.9 CPU-s (`race.n100_6large_cpu`).
- 100 agents, cost: 0.4757 -> 0.1861 $ per run (`race.n100_6large_cost`).
- Second stack, pydantic (Python), coverage-selected test files: 1,727.86 -> 435.56 s tool-wait (`gen.v3_sessions`); cost 0.0174 -> 0.0031 USD (`gen.v3_cost`).

Every race, in time order, losses included (tool-wait = seconds agents waited on tool calls, summed; cost = Boat list price):

- (1) 10 agents, keel on 1 xlarge, no handlers yet: 2,257 -> 11,165.7 s tool-wait (sum) (4.95x more time).
- (2) 10 agents, all handlers, keel on 6 large: 4,561.5 -> 4,608.4 s tool-wait (sum) (even); cost 0.0513 -> 0.0955 $ per run.
- (3) 100 agents, keel on 6 large: 28,714.7 -> 70,590.6 s tool-wait (sum) (2.46x more time), CPU 124,285.3 -> 42,061.9 CPU-s (2.96x less), cost 0.4757 -> 0.1861 $ per run (61% less); keel finished 54/100 sessions.
- (4) 10 live Claude Code agents (Haiku), keel on 6 large: 3,679 -> 7,302.7 s tool-wait (sum) (1.98x more time); bugs solved 10 vs 6 of 10.
- (5) The same 10 recorded sessions as (2), wave-3 build, keel on 14 large (112 vCPU against 40): 4,561.5 -> 1,900.9 s tool-wait (sum) (2.40x less time; unverified: 177/210 calls equal after fs metadata).
- (6) 10 live Claude Code agents (Haiku, 5 bugs x 2), wave-3 keel on 14 large: wall 4,592.4 -> 3,429.2 s wall (sum) (1.34x less time), tool-wait 4,200.1 -> 3,052.2 s tool-wait (sum); bugs solved 10 vs 9 of 10; cost 0.04592 -> 0.1681 $ per run.
- (7) The same 10 recorded sessions, final fleet, keel on 20 large (160 vCPU against 40): 4,561.5 -> 1,254.4 s tool-wait (3.64x less time; unverified: 195/210 calls equal after fs metadata).
- (8) Final, 100 agents, keel on 20 large (160 vCPU against 400), memo emptied first: 43,173 -> 30,249.9 s tool-wait (sum) (1.43x less time; unverified: 1344/1638 normalised-identical; 1441/1638 after fs metadata; 82 verdict or unexplained), CPU 124,285.3 -> 41,820.9 CPU-s (2.97x less), cost 0.4757 -> 0.5497 $ per run (1.16x more); keel finished 100/100 sessions.

Claim ids: `race.n10_xlarge`, `race.n10_clean`, `race.n100_6large`, `live.r1.tool_wait`, `race.n10_14large`, `live.s1.wall`, `memo.micro_w3_20`, `race.n100_final_cold`.
<!-- scale:end -->

### Every layer in one table

<!-- top:begin -->
Built 2026-12-03T15:06:45Z by `python3 claims/build.py` from the result files. Time ratios: baseline / keel.

| layer | result (baseline -> keel) | claim ids |
|---|---|---|
| Where the time goes | Tool calls are 91% of agent session wall time. Of tool time: tests 67%, typecheck 19%, lint 12%, format 0%. | `wl.tool_share` |
| Tests, selected by coverage | Run only the test files whose coverage touches the edit. Median edit: 33,850 -> 6,181 ms p50 (5.48x less time; 182/183 same per-test verdicts). Slowest 5% of edits: 39,324 -> 101,790 ms p95 (2.59x more time). | `warm.vitest_cov`, `warm.vitest_cov_p95` |
| Typecheck: warm tsc, tsgo | tsc kept in memory, body edit: 11,143.5 -> 195 ms; exported-type edit: 12,005 -> 10,115.6 ms (4 vCPU). tsgo where its output equals tsc's: 12.87 -> 2.27 s (708/708 equal). | `warm.tsc_body`, `warm.tsc_api`, `native.tsgo` |
| Lint | keel-lint (Rust; warm ESLint for what it cannot prove), first call after an edit, 307 mutants: 58,213 -> 100 ms median, 307/307 equal to ESLint. | `rw.lint_first_call` |
| Read-set tracer | Recording what a full ESLint run reads: strace 96.08 s, eBPF keel-trace 41.81 s, no tracer 40.84 s. Paths strace saw and keel-trace missed: 0 (7/7 commands). | `trace.vs_strace`, `trace.overhead`, `trace.reads` |
| microVM clone vs boat fork | A fresh isolated machine that runs true: boat fork 8,602 ms, Firecracker memory clone inside a sandbox 12.35 ms. Nested paging: a clone's first write to a 4 KiB page costs 21.9x the host's own write on Boat, 3.80x on bare metal. | `sub.clone`, `sub.native_touch_overhead` |
| Remote fork | First result from a warm template on a machine that has nothing: boat fork + celld restart + first clone 17,000 ms, pages pulled on demand over IPv6 93 ms. A local clone takes 13.6 ms. | `mesh.first_contact`, `mesh.vs_local` |
| Second stack: pydantic | Wave 2, keel unchanged (per-file pytest units memoized by read-set): 1,727.86 -> 5,486.75 s tool-wait, a loss. Wave 3, coverage-selected test files: 1,727.86 -> 435.56 s tool-wait (3.97x less time; 40/40 test verdicts, 80/80 typecheck+lint outputs); cost 0.0174 -> 0.0031 USD. | `gen.w2_gitdir`, `gen.v3_sessions`, `gen.v3_cost` |
| End to end, in time order | (1) 10 agents, keel on 1 xlarge, no handlers yet: 2,257 -> 11,165.7 s tool-wait (sum) (4.95x more time).<br>(2) 10 agents, all handlers, keel on 6 large: 4,561.5 -> 4,608.4 s tool-wait (sum) (even); cost 0.0513 -> 0.0955 $ per run.<br>(3) 100 agents, keel on 6 large: 28,714.7 -> 70,590.6 s tool-wait (sum) (2.46x more time), CPU 124,285.3 -> 42,061.9 CPU-s (2.96x less), cost 0.4757 -> 0.1861 $ per run (61% less); keel finished 54/100 sessions.<br>(4) 10 live Claude Code agents (Haiku), keel on 6 large: 3,679 -> 7,302.7 s tool-wait (sum) (1.98x more time); bugs solved 10 vs 6 of 10.<br>(5) The same 10 recorded sessions as (2), wave-3 build, keel on 14 large (112 vCPU against 40): 4,561.5 -> 1,900.9 s tool-wait (sum) (2.40x less time; unverified: 177/210 calls equal after fs metadata).<br>(6) 10 live Claude Code agents (Haiku, 5 bugs x 2), wave-3 keel on 14 large: wall 4,592.4 -> 3,429.2 s wall (sum) (1.34x less time), tool-wait 4,200.1 -> 3,052.2 s tool-wait (sum); bugs solved 10 vs 9 of 10; cost 0.04592 -> 0.1681 $ per run.<br>(7) The same 10 recorded sessions, final fleet, keel on 20 large (160 vCPU against 40): 4,561.5 -> 1,254.4 s tool-wait (3.64x less time; unverified: 195/210 calls equal after fs metadata).<br>(8) Final, 100 agents, keel on 20 large (160 vCPU against 400), memo emptied first: 43,173 -> 30,249.9 s tool-wait (sum) (1.43x less time; unverified: 1344/1638 normalised-identical; 1441/1638 after fs metadata; 82 verdict or unexplained), CPU 124,285.3 -> 41,820.9 CPU-s (2.97x less), cost 0.4757 -> 0.5497 $ per run (1.16x more); keel finished 100/100 sessions. | `race.n10_xlarge`, `race.n10_clean`, `race.n100_6large`, `live.r1.tool_wait`, `race.n10_14large`, `live.s1.wall`, `memo.micro_w3_20`, `race.n100_final_cold` |
<!-- top:end -->

Every number names a claim id. `claims/claims.json` holds each claim's baseline, keel number, unit, the result file it was read
from and the command that measures it again (`bash claims/run.sh <id>`). All claims are [below, by layer](#all-claims-by-layer).

## Where keel loses

<!-- lose5:begin -->
- Edits to code that many tests import: coverage selects many test files, and on the slowest 5% of edits that is slower than one cold run: 39,324 -> 101,790 ms p95 (`warm.vitest_cov_p95`).
- Config edits: the first call under a new config is the real command (tsgo may answer first when its rule allows); only later calls are served warm with the new settings: 13.71 -> 10.98 s wall median (`cfgtc.first_call`).
- Cold whole suites on a small shared fleet queue: 100 agents on 48 vCPU against 400: 28,714.7 -> 70,590.6 s tool-wait (sum) (`race.n100_6large`).
- Paying for a whole fleet, idle time included: 20 large machines for 100 agents cost more than 100 default sandboxes at list price (priced per use, keel costs less: `race.final_cost_per_use`): 0.4757 -> 0.5497 $ per run (`race.n100_final_cold_cost`).
- A microVM clone per call pays copy-on-write page faults under nested paging, against a plain process: 15.35 -> 97.88 ms (node -e 1) (`sub.clone_vs_process`).
- A memo of whole commands alone: agents rarely repeat a heavy call on the same files: 117,335 -> 110,130 s heavy tool time (`wl.memo_ceiling`).
<!-- lose5:end -->

Every loss and no-gain row is listed [further down](#every-loss-and-no-gain-row).

## What we would ask Boat for

<!-- ask:begin -->
1. **A fork that carries memory.** boat fork copies the disk: a fresh machine that runs true takes 8,602 ms by boat fork and 12.35 ms as a memory clone inside a sandbox (`sub.clone`). Inside a sandbox every clone pays nested paging: its first write to a 4 KiB page costs 21.9x the host's own write on Boat and 3.80x on bare metal, 5.76x more (`sub.native_touch_overhead`, `sub.native_first_touch`). The platform could do this natively.
2. **Fork from the live disk.** boat fork starts from the sandbox's latest snapshot (boat docs, llms-full.txt line 10375), so a template written after that snapshot is not on the fork. Moving a warm template by boat fork + celld restart + first clone took 17,000 ms; pulling its pages over IPv6 took 93 ms (`mesh.first_contact`).
3. **Snapshots that restore on every CPU model.** A template snapshotted on EPYC fam 26 model 2 (flags la57, pcid) does not restore on model 68: Failed to set KVM vcpu sregs: Invalid argument. Booting the template guest with no5lvl nopcid fixes it: benchp and wtscp restore on both models (every remote run in this file is model 2 -> model 68; the boat fork target is model 2). (`mesh.cpu_model`; celld now boots every template with these args: substrate/results/cross-host-restore-20261203T1236.json).
4. **A cheaper exec transport.** boat exec of `true` from our box: 100.2 ms p50; keel's own client between two sandboxes over direct IPv6: 24.0 ms p50 (`memo.transport`).
5. **Sandboxes of one user reachable from each other by default.** Every keel service needed `sudo ufw allow <port>/tcp` on its sandbox before another sandbox could call it (memo/deploy.sh, mesh/publish.sh, burst/setup-worker.sh). A setup step, not a measurement: no claim id.
<!-- ask:end -->

## Rerun a claim

```
python3 claims/build.py              # re-read every result file -> claims/claims.json, claims/table.md, this README's tables
bash claims/run.sh race.n10          # copy the repo as published, recompute from raw data with the owner's script, compare
SANDBOX=<id> bash claims/run.sh sub.clone --full   # measure again on a Boat sandbox
```
`claims/run.sh` without `--full` needs no sandbox. The full commands are listed in [claims/table.md](claims/table.md).

## All claims, by layer

<!-- claims:begin -->
Built 2026-12-03T15:06:45Z by `python3 claims/build.py`. Claim text, result files and repro commands: [claims/table.md](claims/table.md). keel better by = baseline / keel for time (above 1 = keel faster), keel / baseline for throughput.

**Where the time goes (recorded agent sessions, workload/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `wl.memo_ceiling` | Heavy tool time a memo of whole commands could remove | 117,335 | 110,130 | s heavy tool time | 1.06x | - | **loss (memo alone)** |
| `wl.tool_share` | Share of session time in tool calls, by tool | - | - | - | - | - | **info** |
| `wl.cold` | Cold run times of each tool, one default sandbox | - | - | s | - | run 1 == run 2 after normalize.py | **info** |
| `wl.vitest_share` | Share of tool time per tool | - | 0.671 | share of summed exec time | - | 119 traces (frozen list) | **info** |
| `wl.vitest_full_runs` | What agents ask vitest for | - | 0.454 | share of vitest steps | - | 634 vitest steps | **info** |
| `wl.selection_oracle` | Test files whose results change per seeded bug | 161 | 5.39 | test files per change (mean) | - | 123/123 mutants sound; 247 agent fix states, 225 byte-identical to base | **info** |
| `wl.normalize_linear` | Output normaliser, old regex vs linear rewrite | 3.45 | 0.0001 | s per 136-char path token | 34534.00x | 3708/3708 stored tool outputs byte-identical, 200000 fuzz strings identical | **win** |
| `wl.traces` | Recorded agent sessions, strict ones | - | 176 | strict traces | - | 176 strict / 236 incl. 60 wave-1 | **info** |

**Warm tools: tsc and coverage-selected tests (warm/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `warm.tsc_body` | Typecheck after an edit, warm tsc | 11,143.5 | 195 | ms | 57.15x | 40/40 byte-identical | **win** |
| `warm.tsc_api` | Typecheck after an exported-API edit, warm tsc | 12,005 | 10,115.6 | ms (4 vCPU) | 1.19x | exit codes as cold | **win** |
| `warm.tsc_clone` | Warm tsc in a clone per call vs one process | 195 | 1,749 | ms median | 0.11x | 40/40 same verdict | **loss** |
| `warm.vitest_graph` | Tests selected by import graph (wave 1) | 32,692 | 37,432 | ms median (16 vCPU) | 0.87x | 7/7 same verdict | **loss** |
| `warm.vitest_cov` | Tests after an edit, coverage-selected, warm | 33,850 | 6,181 | ms p50 | 5.48x | 182/183 same per-test verdicts (exit, FAIL set, totals); 96/183 strictly equal text after normalize | **unverified** |
| `warm.vitest_cov_p95` | Same, slowest 5% of edits | 39,324 | 101,790 | ms p95 | 0.39x | see warm.vitest_cov | **loss** |
| `warm.vitest_sum` | Tests, total over 183 edits, warm vs cold | 6,494.7 | 4,579.7 | s total | 1.42x | 182/183 per-test verdicts | **unverified** |
| `warm.vitest_files_0_0` | Tests, edits needing 0 test files | 33.07 | 0.022 | s p50 | 1503.18x | per-test verdicts equal in bucket except m050 (cold-flaky) | **win** |
| `warm.vitest_files_1_5` | Tests, edits needing 1-5 test files | 34.26 | 6.36 | s p50 | 5.39x | per-test verdicts equal in bucket except m050 (cold-flaky) | **win** |
| `warm.vitest_files_6_20` | Tests, edits needing 6-20 test files | 34.05 | 25.77 | s p50 | 1.32x | per-test verdicts equal in bucket except m050 (cold-flaky) | **win** |
| `warm.vitest_files_21_60` | Tests, edits needing 21-60 test files | 34.1 | 70.47 | s p50 | 0.48x | per-test verdicts equal in bucket except m050 (cold-flaky) | **loss** |
| `warm.vitest_files_61_161` | Tests, edits needing 61-161 test files | 34.22 | 139.33 | s p50 | 0.25x | per-test verdicts equal in bucket except m050 (cold-flaky) | **loss** |
| `warm.files_run` | Test files rerun per edit (of 161) | 161 | 3 | files p50 | - | n/a (selection soundness = per-test verdicts 182/183) | **info** |
| `warm.memo_hit` | Tests, repeat of a seen state (memo) | 33.07 | 0.022 | s p50 | 1503.18x | 52/52 per-test verdicts (0-files bucket) | **win** |
| `warm.match_rate` | Trace test calls the test handler accepts | 40.5 | 85.7 | % of trace test calls | - | n/a (coverage of shapes); shape verdicts in warm.shapes_verdicts | **info** |
| `warm.shapes_verdicts` | New vitest command shapes, verdicts equal to cold | 12 | 12 | cases verdict-equal | - | 12/12 per-test verdicts; 2/12 byte-equal after normalize (cold box prints 74-79 Sass deprecation warnings warm does not; verbose slow-test durations) | **info** |
| `warm.shape_t_one_file` | vitest one file with -t pattern | 3.87 | 4.01 | s p50 | 0.96x | 5/5 per-test verdicts | **even** |
| `warm.shape_t_dir` | vitest directory with -t pattern | 0.92 | 8.72 | s | 0.11x | per-test verdict equal, byte-equal after normalize | **loss** |
| `warm.shape_reporters_base` | Other reporters on an unchanged tree | 6.60 | 0.013 | s p50 | 507.69x | 3/3 per-test verdicts | **win** |
| `warm.rw_vitest_in_worker` | rw's vitest transform cache inside a warm worker | 21.6 | 23.8 | s total rerun | 0.91x | 8/8 per-file test counts equal; importers 0 vs 146 (unsound) | **loss** |

**tsgo, the native TypeScript compiler (native/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `native.tsgo` | Typecheck with tsgo (native), when provably equal | 12.87 | 2.27 | s | 5.67x | 708/708 answered natively byte-identical to tsc; verdict 865/865 | **win** |
| `native.incremental` | tsgo --incremental after an edit | 2.27 | 2.11 | s | 1.08x | - | **no gain (1 run each; owner: any edit = full recheck)** |
| `native.tsc_cold` | tsgo vs tsc, cold typecheck, wall | 12.87 | 2.27 | s wall median of 3 | 5.67x | both exit 0, no diagnostics; see native.oracle for edits | **win** |
| `native.tsc_cpu` | tsgo vs tsc, cold typecheck, CPU | 21.4 | 8.13 | CPU-s median | 2.63x | see native.tsc_cold | **win** |
| `native.agent_states` | tsgo vs tsc on real agent states | 15,968 | 2,674.5 | ms median (shadow pairs, n=20) | 5.97x | 85/85 replies byte-identical to recorded cold tsc (stdout, stderr, exit as pnpm prints them); 65 served natively, median 3030 ms | **win** |
| `native.oracle` | States tsgo may answer for tsc | - | 81.8 | % of states answered natively | - | 708/708 native answers identical; fresh held-out batch 139/139 | **info** |
| `native.rule_heldout_miss` | tsgo safety rule wrong on held-out states (fixed) | - | 1 | wrong native answers in 181 (before fix) | - | after fix: batch 2 180/180, batch 3 139/139 | **loss** |
| `native.config_edits_fixed` | tsgo handler ignored config edits (fixed) | 9 | 0 | UNSOUND cases of 49 | - | before {'EQUAL': 40, 'UNSOUND': 9}; after {'EQUAL': 47, 'DECLINED': 2} | **loss** |
| `native.oxlint` | oxlint as a drop-in for ESLint | 0 | 61 | false errors on the clean base | - | not equal | **loss** |

**Rewrites: keel-lint and the vitest transform cache (rewrite/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `rw.lint_oracle_v2` | keel-lint wave 1 (no warm ESLint), 607 mutants | 60,304 | 1,450 | ms median | 41.59x | 607/607 agree | **win** |
| `rw.lint_first_call` | Lint after an edit, first call | 58,213 | 100 | ms median | 582.13x | 307/307 byte-identical (stdout, stderr, exit) vs real ESLint | **win** |
| `rw.lint_repeat` | Lint, repeat call on the same state | 58,213 | 27 | ms median | 2156.04x | 307/307 byte-identical | **win** |
| `rw.lint_first_call_mean` | Lint first call, mean incl. full fallbacks | 57,217 | 4,405 | ms mean | 12.99x | 307/307 byte-identical (stdout, stderr, exit) vs real ESLint | **win** |
| `rw.lint_one_file` | eslint on one file, first call | 1,462 | 66 | ms median | 22.15x | 89/89 byte-identical | **win** |
| `rw.lint_nocycle_cache_negative` | Lint first call when the dirty file is on an import cycle | 85 | 2,662 | ms median first call | 0.03x | both paths 307/307 byte-identical after the rule 'cycle file -> fresh process' | **loss** |
| `rw.lint_shapes_reach` | Lint command shapes agents typed that keel-lint answers | 0 | 149 | of 179 lint steps | - | 308/308 runs byte-identical first call, 308/308 repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states base+dirty | **info** |
| `rw.lint_shim_whole_tree` | Whole-tree lint as typed, clean tree: ESLint vs shim | 65,612 | 750 | ms median | 87.48x | 308/308 runs byte-identical first call, 308/308 repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states base+dirty | **win** |
| `rw.lint_shim_whole_tree_dirty` | Same, 60+ edited files | 65,840 | 3,882 | ms median | 16.96x | 308/308 runs byte-identical first call, 308/308 repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states base+dirty | **win** |
| `rw.lint_shim_file_dirty` | Lint one edited file as typed, first call | 2,756 | 544 | ms median | 5.07x | 308/308 runs byte-identical first call, 308/308 repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states base+dirty | **win** |
| `rw.lint_shim_file_clean` | Lint one unedited file as typed | 2,660 | 424 | ms median | 6.27x | 308/308 runs byte-identical first call, 308/308 repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states base+dirty | **win** |
| `rw.lint_shim_file_dirty_miss` | Lint of an edited file with no certificate yet | 2,668 | 2,449 | ms median | 1.09x | 308/308 runs byte-identical first call, 308/308 repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states base+dirty | **win** |
| `rw.lint_shim_file_repeat` | Lint one edited file, repeat call | 2,756 | 471 | ms median | 5.85x | 308/308 runs byte-identical first call, 308/308 repeat (stdout, stderr, exit, $?/PIPESTATUS, files in /tmp), states base+dirty | **win** |
| `rw.lint_shim_adversarial` | Lint shim, adversarial steps, batch 1 | 208 | 206 | runs byte-identical (baseline = runs) | - | 206/208 first call, 206/208 repeat | **info** |
| `rw.lint_shim_adversarial2` | Lint shim, adversarial steps, batch 2 | 90 | 90 | runs byte-identical (baseline = runs) | - | 90/90 first call, 90/90 repeat | **info** |
| `rw.vitest_one_file` | vitest one file, transform cache | 3,802 | 1,681 | ms median | 2.26x | base 161/161 test files all checks equal; mutants: verdicts 506/506, all checks 493/506 (the 13 others: stock differs from itself) | **win** |
| `rw.vitest_suite` | Full suite, transform cache | 54.3 | 49.1 | s | 1.11x | 0 of 2993 per-test verdicts differ | **win** |
| `rw.vitest_no_isolate_negative` | vitest --no-isolate (one module graph) | 54.3 | 199.1 | s | 0.27x | 1451/2993 verdicts differ: NOT usable | **loss** |
| `rw.shard_render_accepts` | Merged test shards render the same report | 16 | 16 | files with equal rendered output (baseline = files checked) | - | 16/16 | **info** |
| `rw.shard_mutant_second_pass` | Mutant x file pairs served from test shards | 211 | 203 | pairs served from shards and equal (baseline = pairs) | - | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **info** |
| `rw.shard_shardable` | Test files that can be split into shards | 161 | 152 | test files (of all) | - | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **info** |
| `rw.shard_longest15_k2` | 15 longest test files as 2 shards each | 6,817 | 4,827 | ms median | 1.41x | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **win** |
| `rw.shard_longest15_k4` | 15 longest test files as 4 shards each | 6,817 | 4,277 | ms median | 1.59x | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **win** |
| `rw.shard_longest15_k8` | 15 longest test files as 8 shards each | 6,817 | 4,110 | ms median | 1.66x | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **win** |
| `rw.shard_cpu_overhead` | CPU of 4 shards vs one whole file | 1.00 | 2.07 | x CPU (median) | 0.48x | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **loss** |
| `rw.shard_mutant_served` | Mutant x file, 4-shard result served | 5,554 | 4,300 | ms median | 1.29x | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **win** |
| `rw.shard_failing_file_negative` | Mutant x file with a failing test: whole file rerun | 4,942 | 9,168 | ms median | 0.54x | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **loss** |
| `rw.shard_suite_floor` | Full suite lower bound on 48 vCPU: files vs shards (computed) | 22 | 11.2 | s (computed bound) | 1.96x | base: 152 of 161 files equal to the whole file under every partition checked (verdict per test, errors, snapshot counts, console logs); 506 mutant x file runs at K=4: 210 served from shards and equal, 1 served with one console.warn line more (verdicts equal), 196 failing test -> whole file rerun (39 of them differed: caught), 28 merge refused, 71 on the fallback list; second pass with the stderr rule on the 211 all-pass pairs: 203 served and equal, 8 declined to the whole file, 0 served wrong | **win** |

**One test suite spread over several machines (burst/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `burst.scale3` | Full suite over 3 large vs 1 large | 62 | 23.55 | s wall | 2.63x | 2/2 verdict lines + normalized stdout equal to cold; stderr differs only by Sass deprecation/Corepack notices | **win** |
| `burst.scale5` | Full suite over 5 large vs 1 large | 62 | 25.8 | s wall | 2.40x | verdict equal, mod_env equal | **win** |
| `burst.cpu` | CPU-s of one full suite, 1 vs 3 machines | 419 | 391 | CPU-s | - | - | **info** |
| `burst.cpu5` | CPU-s of one full suite, 4-5 machines | 419 | 496 | CPU-s | - | - | **info** |
| `burst.warm1` | Full suite in one warm worker vs cold | 62 | 52.6 | s wall | 1.18x | 2/2 verdict equal | **win** |
| `burst.conc10` | 10 agents' full suites at once: burst vs a sandbox each | 166 | 254.9 | s makespan | 0.65x | 9/10 verdict equal to cold (m008 differs under load) | **loss** |
| `burst.conc20` | 20 agents' full suites at once: burst vs a sandbox each | 166 | 387 | s makespan | 0.43x | 13/20 verdict equal to cold under load | **loss** |
| `burst.loadrule.capoff20` | 20 full-suite sessions, no fork cap, verdicts | 20 | 20 | sessions verdict-equal of 20 | - | 20/20 verdict; 19/20 all lines mod env noise, file-line order and slow-pass lines (m005: random versionNonce in a failing assertion dump) | **loss** |
| `burst.loadrule.capon20` | 20 full-suite sessions, fork cap vs none | 645.2 | 676.9 | s makespan (fleet CPU 14559 -> 13339 CPU-s) | 0.95x | 20/20 verdict; 18/20 all lines mod env/order/slow-pass (m005 random versionNonce; m015 1777 vs 1776 unhandled errors) | **even** |
| `burst.idle7` | Wave-2 verdict diffs rerun on used warm workers | 7 | 7 | verdict-equal of 7 | - | 7/7 verdict, 7/7 all lines mod env/order/slow-pass; ~39 s each vs cold 54-68 s | **info** |
| `burst.bucket40` | 40 selected test files over 3 machines | 70 | 24.4 | s wall (mean of 28.1, 20.7) | 2.87x | not checked (no cold reference for this selection) | **win** |
| `burst.bucket100` | 100 selected test files over 3 machines | 139 | 23.1 | s wall (mean of 23.5, 22.8) | 6.02x | not checked | **win** |

**Fleet memo, router, transport (memo/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `memo.small` | Fleet memo hit, cheap commands | 158 | 17.8 | ms (sum) | 8.88x | 8/8 byte-identical | **win** |
| `memo.trace_cost` | Learning a memo entry under strace | 158 | 704 | ms (sum) | 0.22x | - | **loss** |
| `memo.heavy` | Fleet memo hit, heavy commands, same state | 87,539 | 78.9 | ms (sum) | 1109.49x | 2/2 byte-identical | **win** |
| `memo.fleet` | Fleet memo, 100 sessions x 5 calls on one machine | - | 5.70 | s wall for 500 calls | - | - | **info** |
| `memo.pipe` | Agent shell shapes (pipes, > /tmp), tool served fast | 108,516 | 3,936 | ms (sum) | 27.57x | 5/5 byte-identical | **win** |
| `memo.lint_perfile` | Lint after an edit, per-file memo | 716,196 | 56,745 | ms (sum) | 12.62x | 7/7 identical | **win** |
| `memo.lint_newfile` | Lint after adding a new file | 88,569 | 103,161 | ms | 0.86x | identical | **loss** |
| `memo.hedge` | Hedged typecheck, worst case | 17,365 | 18,905 | ms | 0.92x | 5/5 identical | **loss** |
| `memo.transport` | Per-call overhead from the box | 100.2 | 131.7 | ms p50 | 0.76x | - | **loss** |
| `memo.pipe_tsc` | Typecheck inside an agent pipeline, warm tsc | 15,720 | 321 | ms | 48.97x | 8/8 byte-identical (all bench_pipe cases) | **win** |
| `memo.pipe_lint` | Lint inside an agent command, per-file units | 44,210 | 2,966 | ms | 14.91x | byte-identical (bench_pipe) | **win** |
| `memo.dedupe_full_suite` | Two identical full suites at once: one run, one waits | 206,405 | 37 | ms (3rd call; 2nd waited 71.8 s for the 1st) | 5578.51x | verdict equal; tail window differs (vitest order): UNVERIFIED as bytes | **win** |
| `memo.typecheck_api_edit` | Typecheck after an API edit: warm tsc hedged to tsgo | 9,562.83 | 4,038.28 | ms (cold tsc in the same state, same fleet) | 2.37x | 1/1 byte-identical (stdout, stderr, exit) | **win** |
| `memo.isolation` | find / in a keel session vs a fresh sandbox | 7 | 3 | lines found (fresh sandbox: 3) | - | equal to a fresh sandbox | **info** |
| `memo.micro_w3_20` | 10 recorded sessions, final fleet (20 large) | 4,561.5 | 1,254.4 | s tool-wait | 3.64x | 195/210 after fs metadata; 4 full-suite calls with the same Tests summary line but other failing-test names (LOSS); other 124 calls +123 s (one queued loop) | **unverified** |
| `memo.scaleout_replication` | Memo entry learned on one machine, hit on others | - | 76.5 | ms p50 memo hit at 100 sessions (cat) | - | == cold | **info** |
| `memo.micro_w3_tracer_rejected` | eBPF tracer inline in the wave-3 build (not deployed) | 1,340 | 1,885.1 | s tool-wait on the same 177 calls (A vs B; B shared machines with another micro) | 0.71x | 166/177 after fs metadata; 2 verdict diffs (A: 1) | **loss** |
| `memo.config_guard` | Config edit runs the real command | - | 9,127 | ms (guarded cold typecheck; warm would answer in ~140 ms with the stale result) | - | guarded = the real command | **info** |
| `memo.hangup_cancel` | Client hang-up frees the session | 40,000 | 3,538 | ms until the session is usable again | 11.31x | n/a | **win** |

**Config edits: typecheck served warm with the new config (cfgtc/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `cfgtc.oracle` | Typecheck after config edits, handler vs cold | 44 | 44 | calls equal after normalize (exit + stdout + stderr) | - | unequal: none | **info** |
| `cfgtc.second_call` | Typecheck, second call after a config edit | 9.57 | 0.06 | s wall median | 159.50x | see cfgtc.oracle | **win** |
| `cfgtc.base_hash_configs` | Typecheck after config edits tsc does not read | 10.03 | 0.17 | s wall median, first call | 59.00x | see cfgtc.oracle | **win** |
| `cfgtc.first_call_v1` | Typecheck, first call after a config edit (v1) | 10.2 | 13.46 | s wall median | 0.76x | see cfgtc.oracle | **loss** |
| `cfgtc.first_call` | Typecheck, first call after a config edit | 13.71 | 10.98 | s wall median | 1.25x | 6/6 calls equal | **win** |
| `cfgtc.keeld_e2e` | Config-aware typecheck through keeld, end to end | 12.15 | 0.06 | s wall median (warm steps) | 202.50x | 5/5 steps equal | **win** |

**Config edits: tests and lint served warm with the new config (cfgtest/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `cfgtest.oracle` | Tests and lint after config edits, handler vs cold | 65 | 63 | answers equal after normalize (exit + stdout + stderr) | - | unequal: [('t-020-cfg-env-node', 'first'), ('t-021-cfg-setup-missing', 'first')] (both are FIRST calls, which are the real command run cold; cold vs a second cold run is unequal too, pass/fail verdict equal: the real output is not deterministic there, the config process is refused and the hash stays cold) | **info** |
| `cfgtest.tests_inert` | Tests after a config edit proven inert | 1.74 | 0.03 | s wall median | 58.00x | 6/6 equal first, 6/6 equal second | **win** |
| `cfgtest.tests_first_call` | Tests, first call after a config edit | 2.51 | 2.37 | s wall median | 1.06x | 12/12 equal | **win** |
| `cfgtest.tests_second_call` | Tests, second call after a config edit | 2.13 | 0.58 | s wall median | 3.67x | 12/12 equal | **win** |
| `cfgtest.tests_cold_fallback` | Config cases not served warm (run cold) | 26 | 7 | cases of the test set | - | T-tsconfig-broken-json; t-020-cfg-env-node; t-021-cfg-setup-missing; t-026-workspace-file; t-030-pkg-script-echo; t-032-pkg-script-dot; t-031-pkg-script-echo+fail | **info** |
| `cfgtest.lint_first_call` | Lint, first call after a lint config edit | 54.7 | 52.52 | s wall median (machines were running 2-3 lints side by side) | 1.04x | 10/10 equal | **even** |
| `cfgtest.lint_second_call` | Lint, second call after a lint config edit | 54.86 | 1.80 | s wall median | 30.48x | 10/10 equal; no gain: [('l-317-nested-eslintrc-root', 50.99, 55.9)] | **win** |
| `cfgtest.tests_full_suite` | Full suite under a new test config, edit reaching all files | 9.44 | 9.25 | s wall, 1 run | 1.02x | first True second True | **even** |
| `cfgtest.e2e_keeld` | Config-aware tests through keeld, end to end | 14 | 14 | steps equal | - | test first call (config edit): 2.02s vs cold 1.86s equal [first (start-up)]; test second call (+ source edit): 0.47s vs cold 1.51s equal [warm]; test first call (setupTests.ts edit): 2.15s vs cold 2.31s equal [first (start-up)]; test second call (+ source edit): 0.47s vs cold 1.8s equal [warm]; lint first call (.eslintrc edit): 49.15s vs cold 43.27s equal; lint second call (+ source edit): 1.34s vs cold 45.24s equal; lint third call (file step): 0.29s vs cold 1.52s equal; test first call (config edit) (rerun, final code): 1.41s vs cold 1.59s equal [first (start-up)]; test second call (+ source edit) (rerun, final code): 0.53s vs cold 1.35s equal [warm]; test first call (setupTests.ts edit) (rerun, final code): 1.78s vs cold 2.39s equal [first (start-up)]; test second call (+ source edit) (rerun, final code): 0.46s vs cold 1.72s equal [warm]; lint first call (.eslintrc edit) (rerun, final code): 0.67s vs cold 54.36s equal; lint second call (+ source edit) (rerun, final code): 1.99s vs cold 58.55s equal; lint third call (file step) (rerun, final code): 0.38s vs cold 1.92s equal | **info** |

**Rust front for small calls (front/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `front.small` | Small calls, 100 sessions: Rust front vs keeld | 52.62 | 0.991 | ms p50 | 53.10x | 7531/7531 answered natively byte-equal to keeld cold (generated cases, 3 session states) | **win** |
| `front.dedupe` | 100 identical calls at once: in-flight dedupe | 7,285.07 | 676.42 | ms p50 | 10.77x | - | **win** |
| `front.proxy` | Proxied call through the front | 7.85 | 8.91 | ms p50 | 0.88x | - | **loss** |
| `front.coverage` | Small agent calls the front can answer | 606 | 392 | calls | - | - | **info** |
| `front.small_1` | Small calls, one session: front vs keeld | 0.32 | 0.054 | ms p50 | 5.93x | 8293/8293 natively answered generated cases byte-equal to keeld cold (seeds 5,7,8,9,10,11,12,13) | **win** |
| `front.small_vs_cold` | Small calls, one session: front vs keeld cold | 6.09 | 0.054 | ms p50 | 112.87x | 8293/8293 natively answered generated cases byte-equal to keeld cold (seeds 5,7,8,9,10,11,12,13) | **win** |
| `front.small_1k` | Small calls, 1000 sessions: calls/s | 1,330 | 89,127 | calls/s | 67.01x | 8293/8293 natively answered generated cases byte-equal to keeld cold (seeds 5,7,8,9,10,11,12,13) | **win** |
| `front.memo_hit` | Memo hits, 100 sessions: front vs keeld | 157.53 | 1.77 | ms p50 | 88.75x | 29/29 front memo answers byte-equal to keeld cold in 5 session states (fresh, 4 deltas) | **win** |
| `front.memo_1k` | Memo hits, 1000 sessions: calls/s | 558 | 48,393 | calls/s | 86.73x | - | **win** |
| `front.fleet_1k` | 3-machine fleet, 1000 sessions: calls/s | 2,259 | 46,167 | calls/s | 20.44x | affinity 60/60 equal to front.py formula on 3 machines, native on every machine | **win** |
| `front.fleet_100` | 3-machine fleet, 100 sessions: p50 per call | 27.48 | 2.13 | ms p50 | 12.89x | - | **win** |
| `front.fleet_far` | Session on a machine that is not the entry | 11.37 | 11.13 | ms p50 | 1.02x | - | **even** |
| `front.real_stream` | 601 recorded small calls replayed: keeld vs front | 55.94 | 52.99 | s total (difference = noise of the cold calls) | - | 392/392 native answers byte-equal to the cold pass at the same point of the same session | **info** |
| `front.real_served` | The 534 of them the front answers | 1.26 | 1.66 | s total | 0.76x | 392/392 native answers byte-equal to the cold pass at the same point of the same session | **loss** |
| `front.real_p99` | Same replay, p99 per call | 89 | 52.4 | ms p99 | 1.70x | 392/392 native answers byte-equal to the cold pass at the same point of the same session | **win** |
| `front.real_native` | 273 recorded calls answered natively (no recursive grep) | 339 | 109 | ms total | 3.11x | 392/392 native answers byte-equal to the cold pass at the same point of the same session | **win** |
| `front.real_rgrep` | 119 recorded recursive greps answered natively | 145 | 1,020 | ms total | 0.14x | 392/392 native answers byte-equal to the cold pass at the same point of the same session | **loss** |
| `front.real_memo` | 142 recorded calls from keeld's memo via the front | 773 | 533 | ms total | 1.45x | - | **win** |
| `front.real_memo_first` | Same, first time the front sees each entry | 1,023 | 1,758 | ms total | 0.58x | - | **loss** |
| `front.real_vs_recorded` | Front server time vs recorded agent time (not like for like) | 281.5 | 1.66 | s total | - | 392/392 native answers byte-equal to the cold pass at the same point of the same session | **info** |
| `front.micro` | Micro race: front.py vs keel-front | 844.5 | 864.6 | s tool time | 0.98x | - | **even** |
| `front.micro_equal` | Micro race: calls that differ from the recorded baseline | 0 | 1 | verdict-changing calls | - | - | **info** |
| `front.micro_small` | Micro race: the 15 small calls the front answers | 453.8 | 49.1 | ms total | 9.24x | 15/15 same output hash and exit as keeld cold in run A | **win** |
| `front.oracle` | Differential oracle, 11500 generated commands | 8,293 | 8,293 | cases equal | - | 8293/8293 | **info** |
| `front.real_equal` | Recorded small commands answered natively vs keeld cold | 380 | 380 | commands equal | - | 380/380 | **info** |

**Read-set tracer, eBPF (trace/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `trace.vs_strace` | Read-set tracing, ESLint run: eBPF vs strace | 96.08 | 41.81 | s | 2.30x | lost events 0; read-set: see trace.reads | **win** |
| `trace.overhead` | Tracing price, ESLint run: eBPF vs untraced | 40.84 | 41.81 | s | 0.98x | exit 0 both | **even** |
| `trace.overhead_small` | Tracing price, one vitest file | 0.949 | 0.989 | s | 0.96x | exit 0 both | **even** |
| `trace.reads` | Paths strace saw that keel-trace missed | 94,890 | 94,934 | paths (sum) | - | 7/7 commands with 0 strace-only reads, writes, pids | **info** |
| `trace.guest` | Recording eslint inside a Firecracker guest: strace vs eBPF | 136 | 54.1 | s | 2.51x | snapshot + restore mid-trace: 0 lost events, exit 0 | **win** |
| `trace.inline_miss` | Memo miss for git status, traced inline: strace vs eBPF | 82 | 22 | ms | 3.73x | 6/6 commands identical across cold, strace, seccomp and memo hit; 3/3 cross-session cases identical to cold | **win** |
| `trace.fleet30` | 30 sessions x 5 commands: background strace vs inline eBPF | 38.6 | 1.40 | s wall | 27.57x | this bench does not compare outputs; the prettier hit is byte-equal to cold in trace/results/w3-tmp-keel.json | **win** |
| `trace.tmp_eslint` | eslint for a second session: cold vs memo hit (/tmp as state) | 37,291 | 65.2 | ms | 571.95x | 3/3 commands equal to a cold run in a fresh session (prettier and eslint byte-equal, vitest equal after normalize.py: duration lines); editing a read file misses 3/3; adversarial /tmp cases sound 5/5 | **win** |
| `trace.hit_check` | Checking one memo hit: loop over reads vs index | 34.1 | 1.58 | ms median of 12 | 21.58x | old and new check ran side by side (check=both) on every hit and miss of w3-check, w3-tmp, w3-tmp-adversarial: no disagreement | **win** |
| `trace.micro_hits` | Micro race second pass: share of calls from the memo | 29.3 | 37.6 | % of calls | - | identical after fs metadata 136/147 vs 159/170; unexplained or verdict diffs 4 vs 3, same two classes on both keelds | **info** |
| `trace.shadow_cpu` | CPU of background traced re-runs vs none | 395.1 | 0 | CPU-s | - | see trace.micro_hits | **info** |
| `trace.entry_time` | Time until another session can hit a new entry | 389 | 48 | ms | - | n/a | **info** |
| `trace.loss_weak_stat` | Weaker dependency for stat-only files (not built) | 0 | 2 | tools with wrong replay of 2 tested | - | n/a | **loss** |
| `trace.loss_inline_build` | Inline tracing puts the entry build into the response | 22 | 295 | ms | - | n/a | **loss** |

**microVM clones: Firecracker inside a Boat sandbox (substrate/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `sub.clone` | New isolated machine: microVM clone vs boat fork | 8,602 | 12.35 | ms | 696.52x | same exit; clock and kernel RNG reset per job | **win** |
| `sub.clone_vs_process` | Isolation price: clone vs plain process (node -e 1) | 15.35 | 97.88 | ms (node -e 1) | 0.16x | same output | **loss** |
| `sub.density` | RAM per idle isolated machine | 8,192 | 0.37 | MB per idle machine | - | - | **info** |
| `sub.throughput` | Clones per second, one 16-vCPU sandbox | - | 1,600 | clones/s | - | - | **info** |
| `sub.fanout` | Clones/s, parent alone vs parent + 3 forks | 219 | 685.5 | clones/s | 3.13x | guest check output on every fork | **win** |
| `sub.clone_vs_fork` | One more isolated copy after node -e: boat fork vs clone | 9.00 | 0.0191 | s per isolated copy | 471.10x | 300/300 clones printed their own i*i | **win** |
| `sub.clone_running_node` | Same, node already running in the snapshot | 9.00 | 0.0082 | s per isolated copy | 1097.32x | 300/300 clones evaluated their own input | **win** |
| `sub.clones_1000` | 1000 isolated copies on one sandbox vs platform forks | 0.111 | 50.1 | isolated copies per s | 451.35x | 1000/1000 correct outputs | **win** |
| `sub.single_clone_thp` | One new copy until node -e 1 ran (4 KiB pages) | 8,998 | 87.9 | ms p50 | 102.37x | exit 0 in 30/30 | **win** |
| `sub.single_clone_hugetlb` | Same, 2 MiB pages | 8,998 | 32.35 | ms p50 | 278.14x | exit 0 in 30/30 | **win** |
| `sub.cold_tool_node` | Cold node -e 1: clone vs plain process | 15.35 | 97.88 | ms p50 | 0.16x | exit 0 | **loss** |
| `sub.cold_tool_tsc` | Cold tsc --version: clone vs plain process | 55.1 | 283.66 | ms p50 | 0.19x | exit 0 | **loss** |
| `sub.zygote_file_hugetlb` | One vitest file from a clone of a loaded worker (2 MiB pages) | 4,020 | 438.6 | ms p50 | 9.17x | 12/12 files same per-test verdicts as stock | **win** |
| `sub.zygote_file_thp` | Same, 4 KiB pages | 4,020 | 1,192.7 | ms p50 | 3.37x | 12/12 files same per-test verdicts as stock | **win** |
| `sub.zygote_no_graph` | Same clone without the app graph (ablation) | 3,030 | 5,170.8 | ms p50 | 0.59x | 12/12 files same verdicts | **loss** |
| `sub.zygote_suite` | Whole suite as 161 clones vs stock vitest | 29.3 | 176.1 | s wall | 0.17x | 159/161 files same per-test verdicts (10 failing tests in 2 files, 0 of them timeouts) | **loss** |
| `sub.zygote_mutants` | 20 edits x covering test files, clone per file | 193.5 | 290.7 | s wall, sum | 0.67x | 86/87 (edit, test file) pairs same per-test verdicts | **loss** |
| `sub.hugetlb_tsc` | Warm tsc in a clone: 4 KiB vs 2 MiB pages | 1,278.3 | 338.1 | ms p50 | 3.78x | 12 calls each | **win** |
| `sub.native_first_touch` | First write to a 4 KiB page in a clone: Boat vs bare metal | 13.22 | 4.32 | us (thp) | 3.06x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **win** |
| `sub.native_touch_overhead` | Same, as a multiple of the host's own write | 21.9 | 3.80 | x (thp) | 5.76x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **win** |
| `sub.native_parallel` | 4 clones faulting at once, speed-up: Boat vs bare metal | 1.77 | 3.10 | x (thp) | 1.75x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **win** |
| `sub.native_node` | Cold node -e 1 in a clone: Boat vs bare metal | 87.9 | 44.8 | ms (thp) | 1.96x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **win** |
| `sub.native_tsc_version` | Cold tsc --version in a clone: Boat vs bare metal | 226.59 | 104.52 | ms (thp) | 2.17x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **win** |
| `sub.native_zygote` | vitest file per clone: Boat vs bare metal | 1,046.9 | 604.5 | ms (thp) | 1.73x | 12/12 and 12/12 files same per-test verdicts as stock | **win** |
| `sub.native_warm_tsc` | Warm tsc per clone: Boat vs bare metal | 1,278.3 | 463.1 | ms (thp) | 2.76x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **win** |
| `sub.native_node_hugetlb` | node -e 1 per clone, 2 MiB pages: Boat vs bare metal | 32.35 | 36.26 | ms (hugetlb) | 0.89x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **loss** |
| `sub.native_zygote_hugetlb` | vitest file per clone, 2 MiB pages: Boat vs bare metal | 347.8 | 444.2 | ms (hugetlb) | 0.78x | same Firecracker, guest kernel, guest image (sha256 equal), same template recipe | **loss** |
| `sub.faultscale` | First-write pages/s: plain process vs one clone | 692,863 | 56,304 | pages/s | 0.08x | n/a | **loss** |

**Remote fork: a warm template on another machine (mesh/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `mesh.first_contact` | Warm template on a fresh machine: remote fork vs boat fork | 17,000 | 93 | ms | 182.80x | - | **win** |
| `mesh.cpu_model` | Snapshot made on one CPU model, restored on another | - | - | - | - | - | **info** |
| `mesh.vs_local` | Remote fork first contact vs local clone | 13.6 | 93 | ms | 0.15x | - | **loss** |
| `mesh.first_true_C` | a warm microVM template that lives on machine A answers 'true' on a machine that holds nothing (remote fork: userfaultfd pages over IPv6, recorded working set prefetched, zstd; 1.9 ms away; 2.3 MB moved) vs boat fork of the source sandbox + restart celld + first clone there (6.7 + 4.6 + 5.7 s, mesh/results/baseline-boat-fork.txt) | 17,000 | 97.57 | ms p50 to first result | 174.23x | 5/5 runs: exit 0 | **win** |
| `mesh.first_node_C` | same, node -e 'console.log(6*7)' in the node-prewarmed 1 GB template (1.9 ms away; 14.4 MB moved of 1,074 MB memory + 2,940 MB disk) vs boat fork of the source sandbox + restart celld + first clone there (6.7 + 4.6 + 5.7 s, mesh/results/baseline-boat-fork.txt) + the node call there (556 ms) | 17,556 | 265.79 | ms p50 to first result | 66.05x | 5/5 runs: exit 0, stdout 42 | **win** |
| `mesh.first_tsc_C` | warm typecheck (4 GB tsc server template on A, body edit of packages/math/src/point.ts) answered on a machine that holds nothing (1.9 ms away; 41 MB moved of 4,293 MB) vs a cold tsc on that machine (10.5 s, sub/warm number) | 10,500 | 915.45 | ms p50 to first result | 11.47x | 5/5 runs: exit 2 with the expected TS2322 line (the edit injects a type error) | **win** |
| `mesh.first_true_D` | a warm microVM template that lives on machine A answers 'true' on a machine that holds nothing (remote fork: userfaultfd pages over IPv6, recorded working set prefetched, zstd; 11 ms away; 2.4 MB moved) vs boat fork of the source sandbox + restart celld + first clone there (6.7 + 4.6 + 5.7 s, mesh/results/baseline-boat-fork.txt) | 17,000 | 334.04 | ms p50 to first result | 50.89x | 5/5 runs: exit 0 | **win** |
| `mesh.first_node_D` | same, node -e 'console.log(6*7)' in the node-prewarmed 1 GB template (11 ms away; 14.4 MB moved of 1,074 MB memory + 2,940 MB disk) vs boat fork of the source sandbox + restart celld + first clone there (6.7 + 4.6 + 5.7 s, mesh/results/baseline-boat-fork.txt) + the node call there (556 ms) | 17,556 | 517.83 | ms p50 to first result | 33.90x | 5/5 runs: exit 0, stdout 42 | **win** |
| `mesh.first_tsc_D` | warm typecheck (4 GB tsc server template on A, body edit of packages/math/src/point.ts) answered on a machine that holds nothing (11 ms away; 41 MB moved of 4,293 MB) vs a cold tsc on that machine (10.5 s, sub/warm number) | 10,500 | 1,274.52 | ms p50 to first result | 8.24x | 5/5 runs: exit 2 with the expected TS2322 line (the edit injects a type error) | **win** |
| `mesh.link_tsc_11ms` | link limit, tsc first contact at 11 ms: wave-3 code (zstd pages 5.1x, 2048 requests in flight instead of 32, working set = union of 12 recordings instead of 4, 8 streams) vs wave-2 code (results/final-first-contact.txt). The win was round trips, not bytes: 32 ranges per round trip took 6.0 s of 7.4 s whatever the bytes | 7,378 | 1,274.52 | ms p50 | 5.79x | 5/5 runs: same TS2322 answer | **win** |
| `mesh.link_tsc_2ms` | same at 2.2 ms (B): wave-3 code vs wave-2 code (2,651 ms on the same machine) | 2,651 | 900.54 | ms p50 | 2.94x | 5/5 runs: same TS2322 answer | **win** |
| `mesh.link_node_11ms` | node first contact at 11 ms: wave-3 code (zstd, disk working set: 23 lazy disk round trips -> 0, deep pipeline) vs wave-2 code (1,320 ms) | 1,320 | 517.83 | ms p50 | 2.55x | 5/5 runs: stdout 42 | **win** |
| `mesh.wire_tsc` | bytes on the wire for the tsc working set (208 MB of pages): zstd level 1 per 128 KiB run vs uncompressed (zero pages elided in both) | 212 | 40.86 | MB moved | 5.19x | pages byte-identical after decompression (same answers) | **win** |
| `mesh.wire_node` | bytes on the wire for node -e (34 MB of memory pages + 6.0 MB of disk blocks): zstd vs uncompressed | 40.3 | 14.43 | MB moved | 2.79x | same output | **win** |
| `mesh.vs_local_node` | LOSS: first contact on another machine vs a local clone on A through celld (118 ms, results/local-baseline.json): the first call pays for the bytes and round trips; the 2nd call on that machine is 130-156 ms (results/demo-final-node.txt) | 118 | 265.79 | ms p50 | 0.44x | same output | **loss** |
| `mesh.vs_local_tsc` | LOSS: tsc first contact on another machine vs the same warm request in a local clone on A (654 ms) | 654 | 915.45 | ms p50 | 0.71x | same TS2322 answer | **loss** |
| `mesh.no_working_set` | LOSS: without a recorded working set every 64 KiB is a round trip: tsc first contact 27.1 s at 2 ms (108.6 s at 11 ms, results/bench-D-tsc-121028.json) vs a cold tsc on that machine 10.5 s. Wave-2 code; a working set must be recorded per request type (publish.sh) | 10,500 | 27,116 | ms (1 run) | 0.39x | 1/1 same answer | **loss** |
| `mesh.api_edit` | LOSS: after an exported-API edit the warm tsc recheck touches 399,356 pages = 1.6 GB (V8 walks the heap): 18.2 s in a local clone, 102 s as a remote fork without that working set. Remote fork does not help requests that touch most of a big heap (numbers in RESULTS.md item 1; working set file ws.tscapi 3.2 MB = 399,356 x 8 bytes in publish-census.txt) | 18,200 | 102,000 | ms (1 run each) | 0.18x | same answer | **loss** |
| `mesh.copy_all` | copy the whole template (1,074 MB memory + 2,940 MB disk) to another machine: fill with zero elision + zstd (0.54 s + 8.1 s, 30 + 715 MB on the wire) vs raw copy of both files over the same link (12.0 + 26.5 s on B, 26.8 + 65.1 s on C) | 38.5 | 8.64 | s | 4.46x | clones from the copy answer (git --version, node) with the source dead | **win** |
| `mesh.a_dies_cache_only` | LOSS: source dies, target has only what one first contact fetched: 1 of 5 clones of the SAME request answers. Cause found: a clone touches 6-40 pages outside the recorded working set and not the same ones each time (fail_in_ws 0 on every failure; pages 4677, 28418 = guest kernel memory). It fails in 0.45 s, it does not hang | 5 | 1 | clones answered of 5 | - | the 1 that answered: same output | **loss** |
| `mesh.second_source` | source dies, target was given a second source (--src A,S; S = any target that ran 'fill' + 'serve'): 5 of 5 clones answer (147-165 ms), a never-fetched request answers (364 ms), a first contact from nothing answers in 258 ms, all served by S, vs 1 of 5 with the cache alone | 1 | 5 | clones answered of 5 | - | same outputs (42; git version 2.43.0) | **info** |
| `mesh.fanout_true` | clones per second of 'true' on a target after its memory is complete (fill 0.4-1.9 s, 30 MB): Firecracker file backend over the cache, 8 at a time, vs one userfaultfd handler per clone (wave 2: 80/s). celld on the source's own machine does 145-170/s | 80.3 | 119.9 | clones/s on 8 cores | 1.49x | 64/64 exit 0 | **win** |
| `mesh.fanout_node` | NO GAIN: node -e clones per second on a target, file backend (shared pages) vs userfaultfd handler per clone, both from the local cache, 8 at a time: the 16-19/s limit is not page copies (not found; the guest disk still goes through one FUSE thread) | 19.1 | 18 | clones/s on 8 cores | 0.94x | 32/32 stdout 42 | **loss** |
| `mesh.celld_remote` | celld with mesh/celld-remote-template.patch (POST /template/remote {name, src, ws}) runs a template that lives on another machine through its normal /run: register (93 ms) + first /run (305 ms) on a machine that holds nothing vs the same first contact through remote_fork.py on that machine (B); 2nd and 3rd call 165 and 155 ms. Patch not applied to substrate/ yet (sub owns it) | 266.35 | 398 | ms to first result | - | 3/3 stdout 42 | **info** |
| `mesh.zstd_race` | FOUND AND FIXED: decompressing a zstd run straight into the shared page cache let a guest that already had one of those pages see transient wrong bytes: 1 of 5 node first contacts at 11 ms exited 139 after printing 42 (results/fcbench-D-before-racefix-1257.json). Fix: decompress into a private buffer, copy only pages not yet present. After the fix: 50 node + 50 true + 16 tsc first contacts on C and D, 0 wrong (results/soak-*.json) | 1 | 0 | wrong exits (before: of 5; after: of 116) | - | 116/116 expected exit and output | **info** |
| `mesh.demo` | demo run: warm node process on A, first answer on 4 other machines (2 CPU models, 0.6-11 ms away) started at the same moment, slowest of the 4, vs the boat fork route; then 64 more clones (16 per machine) at 69 clones/s | 17,000 | 613 | ms, slowest of 4 machines | 27.73x | 4/4 same stdout shape '<uptime> 282 42' | **win** |

**Resume a tool run from a checkpoint (resume/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `res.prettier_best` | Prettier check after an edit, resume, best of 6 | 9,770 | 3,500 | ms (cold median vs best resumed) | 2.79x | 6/6 equal after normalize.py, 6/6 after minimal normalisation | **win** |
| `res.prettier_median` | Prettier check after an edit, resume, median | 9,770 | 9,790 | ms median | 1.00x | 6/6 equal after normalize.py, 6/6 after minimal normalisation | **even** |
| `res.lua_best` | make (C), resume, best of 8 | 5,680 | 2,280 | ms (cold median vs best resumed) | 2.49x | 8/8 equal after normalize.py, 8/8 after minimal normalisation | **win** |
| `res.lua_median` | make (C), resume, median | 5,680 | 5,770 | ms median | 0.98x | 8/8 equal after normalize.py, 8/8 after minimal normalisation | **even** |
| `res.pipeline` | tsc && prettier && vitest pipeline, staged, 1 edit | 104,581.6 | 38,535.7 | ms | 2.71x | stdout equal, stderr equal, exit 1=1 | **win** |
| `res.tsc` | Typecheck, resume | 44,300 | 44,250 | ms median | 1.00x | 4/4 equal to cold | **even** |
| `res.record_cost` | Recording a resumable run | 44,300 | 65,988 | ms | 0.67x | - | **loss** |
| `res.w2_vitest33_median` | vitest 33 files after a test edit, resume, median of 10 | 44.72 | 27.52 | s median | 1.62x | 10/10 equal (exit, stdout, stderr, order kept; durations stripped) | **win** |
| `res.w2_vitest33_best` | Same, best of 10 (edit read last) | 42.81 | 6.15 | s | 6.96x | 10/10 equal | **win** |
| `res.w2_vitest51_median` | vitest 51 files, resume, median of 10 | 79.9 | 49 | s median | 1.63x | 10/10 equal | **win** |
| `res.w2_full_source_edit` | Full suite, edit to a late-read source file, resume | 331.2 | 10.58 | s | 31.30x | 3/3 equal | **win** |
| `res.w2_full_median` | Full suite, resume, median of 6 edits | 391.2 | 388.1 | s median | 1.01x | 6/6 equal | **even** |
| `res.w2_full_unordered` | Full suite, the 2 edits that change vitest's file order | 341.98 | 112.49 | s (slower of the 2 pairs) | 3.04x | 2/2 equal as sorted lines, 0/2 equal in order (6 diff lines: one file line moved) | **win** |
| `res.w2_pipeline` | typecheck + prettier + vitest after an edit, resume | 101.98 | 80.23 | s median | 1.27x | 9/10 equal under load; the 10th (a UI test in flight at the checkpoint failed "still loading") is equal when rerun alone (53.6 vs 91.9 s, ver-pipe-alone.txt) | **unverified** |
| `res.w2_keeld_handler` | Resume handler through keeld | 88.67 | 12.07 | s | 7.35x | 2/2 equal in order (late: resumed; early: declined) | **win** |
| `res.w2_fleet` | 6 agents resume from one recording | 1,987.2 | 1,188.3 | s summed over 6 agents | 1.67x | 6/6 show exactly the injected failure (not diffed against cold here; verify.py does that pair by pair) | **win** |
| `res.w2_record_cost` | Recording the full suite for resume | 331.2 | 652.5 | s | 0.51x | recorded output == cold output (1 worker) | **loss** |
| `res.w2_eslint` | ESLint after a source edit, resume | 81.3 | 78.6 | s median | 1.03x | 4/4 equal | **even** |
| `res.w2_multiworker` | Resume with vitest's default workers | 20.91 | 20.67 | s median (not equal: do not use) | - | 0/6 equal in order, 2/6 equal as sorted lines | **loss** |

**Speculative tool calls (spec/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `spec.sim` | Speculative tool calls, simulated on recorded timelines | 30,513 | 24,019 | s (sum, simulated) | 1.27x | - (simulation; real A/B in spec/results/ab-*) | **win (simulated)** |
| `spec.ab` | Speculative tool calls, real A/B | 2,928.6 | 2,756.1 | s tool-wait | 1.06x | 92/100 equal between arms | **unverified** |
| `spec.predictor` | Next heavy call predicted from session history | 33 | 87 | % top-1 at session start | 2.64x | launch equivalences byte-equal on the sandbox (vitest x5, eslint x3, prettier x2, tsc x3: python3 spec/smoke.py URL equiv) | **win** |
| `spec.solo` | Speculation, cold tools, one session at a time | 1,679.6 | 1,424 | s tool-wait | 1.18x | 16/16 served calls same verdict as control (10/16 byte-equal) | **win** |
| `spec.contended` | Speculation, cold tools, 4 sessions on one machine | 3,820 | 4,403.3 | s tool-wait (sum of both rounds) | 0.87x | r1 24/25 verdicts equal (1 WRONG verdict served); r2 25/25 | **loss** |
| `spec.breakeven` | Accuracy a speculation needs to pay off | - | 0.97 | break-even p, cold whole suite | - | - | **info** |
| `spec.w3_solo` | Speculation on warm handlers, one session at a time | 1,349.9 | 768.4 | s tool-wait | 1.76x | 26/28 served calls same verdict (2 WRONG: coloured handler bytes through grep "Tests  " drop a line; fail-closed since: SPEC_NO_ANSI=1); 20/28 byte-equal | **unverified** |
| `spec.w3_predicted_ready` | Calls predicted and finished before the agent asked | 6.40 | 0.22 | s tool-wait (6 calls) | 29.09x | 6/6 same verdict | **win** |
| `spec.w3_contended` | Speculation on warm handlers, 4 sessions on one machine | 2,928.6 | 2,756.1 | s tool-wait (16 sessions) | 1.06x | 100/100 calls same verdict; 16/16 served calls same verdict (14 byte-equal) | **win** |

**Second stack: pydantic, Python (gen/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `gen.pydantic` | Second stack (pydantic, Python), keel unchanged | 1,728 | 5,487 | s tool-wait (sum) | 0.32x | pyright+ruff 80/80; pytest verdict 0/40 exact, 36/40 after removing 15 base-isolation failures | **loss** |
| `gen.w2_pertest_file` | pydantic, keel unchanged, 84 per-file pytest units | 1,727.86 | 8,631.25 | s tool-wait | 0.20x | 36/40 test verdicts, 80/80 typecheck+lint outputs (after removing 14 run-alone failures) | **loss** |
| `gen.w2_gitdir` | Same, with GIT_DIR=/nonexistent | 1,727.86 | 5,486.75 | s tool-wait | 0.32x | 36/40 test verdicts, 80/80 typecheck+lint outputs (after removing 15 run-alone failures) | **loss** |
| `gen.unit_split_cpu` | 84 traced pytest units vs one pytest run, CPU-s | 22 | 190.27 | CPU-s | 0.12x | n/a | **loss** |
| `gen.v3_sessions` | pydantic, 10 sessions, coverage-selected test files | 1,727.86 | 435.56 | s tool-wait | 3.97x | 40/40 test verdicts, 80/80 typecheck+lint outputs | **win** |
| `gen.v3_sessions_fasthost` | Same, the 5 sessions on the faster baseline host | 551.75 | 242.9 | s tool-wait | 2.27x | 20/20 test verdicts, 40/40 typecheck+lint outputs | **win** |
| `gen.v3_solo` | One session alone, same idle machine | 111.31 | 32.71 | s tool-wait | 3.40x | 4/4 test verdicts, 8/8 typecheck+lint outputs | **win** |
| `gen.v3_cpu` | CPU-s, 10 sessions | 2,002.68 | 733.54 | CPU-s | 2.73x | 40/40 test verdicts, 80/80 typecheck+lint outputs | **win** |
| `gen.v3_cost` | Cost, 10 sessions (Boat list price) | 0.0174 | 0.0031 | USD | 5.61x | 40/40 test verdicts, 80/80 typecheck+lint outputs | **win** |
| `gen.v3_units_per_edit` | Test files run per edit (of 84) | 84 | 18.15 | test files per edit (mean) | - | 40/40 verdicts equal to the cold full run | **info** |
| `gen.v3_mutant_time` | 40 mutants, full run vs selected run | 21,813.46 | 10,994.76 | ms mean | 1.98x | 40/40 verdicts equal | **win** |

**End-to-end races (race/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `race.queue` | First race, 10 slowest keel test calls: s running vs s queued | 479.1 | 5,499.7 | s run / s queue | - | - | **info** |
| `race.final_per_agent` | FINAL: tool-wait per agent session, mean | 454 | 323 | s tool-wait per session, mean | 1.41x | see race.final | **win** |
| `race.micro` | Newest micro race (3 sessions) | 4,561.5 | 1,254.4 | s tool-wait (sum) | 3.64x | 195/210 identical after fs-metadata | **win** |
| `race.micro_all` | All micro races with handlers, summed | 26,454.8 | 16,945.3 | s tool-wait (sum over runs) | 1.56x | per run: see race/results/micro-log.md | **win** |
| `race.micro_typecheck` | Typecheck calls, micro races summed | 984.7 | 830.9 | s tool-wait (sum) | 1.19x | see race.micro | **win** |
| `race.micro_test` | Test calls, micro races summed | 22,028.4 | 12,613.5 | s tool-wait (sum) | 1.75x | see race.micro | **win** |
| `race.micro_small` | Small calls (ls, sed, grep), micro races summed | 128.4 | 875.7 | s tool-wait (sum) | 0.15x | see race.micro | **loss** |
| `race.n10_xlarge` | End to end, 10 agents, keel on 1 xlarge, no handlers | 2,257 | 11,165.7 | s tool-wait (sum) | 0.20x | 80/106 normalised-identical; 95/106 after fs metadata; 4 verdict or unexplained | **loss** |
| `race.n10_xlarge_cost` | Cost of that run (Boat list price) | 0.0513 | 0.0709 | $ per run | 0.72x | see race.n10_xlarge | **loss** |
| `race.n10_xlarge_cpu` | CPU-s of tool processes, that run | 13,366.5 | 11,539.3 | CPU-s | 1.16x | see race.n10_xlarge | **win** |
| `race.n10_large3` | End to end, 10 agents, keel on 3 large, handlers | 2,312.7 | 2,975.4 | s tool-wait (sum) | 0.78x | 92/113 normalised-identical; 106/113 after fs metadata; 2 verdict or unexplained | **loss** |
| `race.n10_large3_cost` | Cost of that run | 0.0513 | 0.0397 | $ per run | 1.29x | see race.n10_large3 | **win** |
| `race.n10_large3_cpu` | CPU-s of tool processes, that run | 13,366.5 | 6,739.5 | CPU-s | 1.98x | see race.n10_large3 | **win** |
| `race.n10_clean` | End to end, 10 agents, keel on 6 large, all handlers | 4,561.5 | 4,608.4 | s tool-wait (sum) | 0.99x | 173/210 normalised-identical; 196/210 after fs metadata; 3 verdict or unexplained | **even** |
| `race.n10_clean_cost` | Cost of that run | 0.0513 | 0.0955 | $ per run | 0.54x | see race.n10_clean | **loss** |
| `race.n10_clean_cpu` | CPU-s of tool processes, that run | 13,366.5 | 10,320.1 | CPU-s | 1.29x | see race.n10_clean | **win** |
| `race.n100_6large` | End to end, 100 agents, keel on 6 large | 28,714.7 | 70,590.6 | s tool-wait (sum) | 0.41x | 1084/1329 normalised-identical; 1169/1329 after fs metadata; 55 verdict or unexplained | **loss** |
| `race.n100_6large_cost` | Cost of that run (keel finished 54/100 sessions) | 0.4757 | 0.1861 | $ per run | 2.56x | see race.n100_6large | **win** |
| `race.n100_6large_cost_per_use` | 100 agents, 6 large: $ per use | 0.4317 | 0.4615 | $ per run | 0.94x | see race.n100_6large | **loss** |
| `race.n100_6large_span` | 100 agents, 6 large: run span | 1,017 | 1,492 | s | 0.68x | see race.n100_6large | **loss** |
| `race.n100_6large_cpu` | CPU-s of tool processes, that run | 124,285.3 | 42,061.9 | CPU-s | 2.96x | see race.n100_6large | **win** |
| `race.n10_14large` | End to end, 10 agents, keel on 14 large, wave-3 build | 4,561.5 | 1,900.9 | s tool-wait (sum) | 2.40x | 177/210 normalised-identical; 200/210 after fs metadata; 1 verdict or unexplained | **unverified** |
| `race.n10_14large_cost` | Same, $ per run | 0.0513 | 0.1154 | $ per run | 0.45x | see race.n10_14large | **loss** |
| `race.n10_14large_cost_per_use` | 10 agents, 14 large: $ per use | 0.0456 | 0.0358 | $ per run | 1.27x | see race.n10_14large | **win** |
| `race.n10_14large_span` | 10 agents, 14 large: run span | 729 | 356 | s | 2.05x | see race.n10_14large | **win** |
| `race.n10_14large_cpu` | Same, CPU-s | 13,366.5 | 7,983.1 | CPU-s | 1.67x | see race.n10_14large | **win** |
| `race.micro_20large` | 3 recorded sessions, keel on 20 large, wave-3 build | 935.2 | 537.6 | s tool-wait (sum) | 1.74x | 34/43 normalised-identical; 42/43 after fs metadata; 1 verdict or unexplained | **unverified** |
| `race.n100_final_cold` | FINAL: 100 agents, keel on 20 large, memo emptied first | 43,173 | 30,249.9 | s tool-wait (sum) | 1.43x | 1344/1638 normalised-identical; 1441/1638 after fs metadata; 82 verdict or unexplained | **unverified** |
| `race.n100_final_cold_cost` | FINAL: same, $ per run | 0.4757 | 0.5497 | $ per run | 0.86x | see race.n100_final_cold | **loss** |
| `race.n100_final_cold_cost_per_use` | FINAL: $ per use (calls only) | 0.4317 | 0.3389 | $ per run | 1.27x | see race.n100_final_cold | **win** |
| `race.n100_final_cold_span` | FINAL: run span, first call to last session end | 1,017 | 1,339 | s | 0.76x | see race.n100_final_cold | **loss** |
| `race.n100_final_cold_opening` | FINAL: opening heavy calls, tool-wait | 18,419 | 13,386 | s tool-wait of opening calls | 1.38x | see race.n100_final_cold | **win** |
| `race.n100_final_cold_cpu` | FINAL: same, CPU-s | 124,285.3 | 41,820.9 | CPU-s | 2.97x | see race.n100_final_cold | **win** |
| `race.n100_final_warm` | FINAL rerun: 100 agents, 20 large, memo kept from the cold final | 25,157.4 | 10,195.6 | s tool-wait (sum) | 2.47x | 943/1143 normalised-identical; 1023/1143 after fs metadata; 49 verdict or unexplained | **unverified** |
| `race.n100_final_warm_cost` | FINAL rerun, memo kept: $ per run | 0.4757 | 0.2738 | $ per run | 1.74x | see race.n100_final_warm | **win** |
| `race.n100_final_warm_cost_per_use` | FINAL rerun, memo kept: $ per use | 0.4317 | 0.0872 | $ per run | 4.95x | see race.n100_final_warm | **win** |
| `race.n100_final_warm_span` | FINAL rerun, memo kept: run span | 1,017 | 555 | s | 1.83x | see race.n100_final_warm | **win** |
| `race.n100_final_warm_opening` | FINAL rerun, memo kept: opening heavy calls | 10,390 | 1,041 | s tool-wait of opening calls | 9.98x | see race.n100_final_warm | **win** |
| `race.n100_final_warm_cpu` | FINAL rerun, memo kept: CPU-s | 124,285.3 | 7,200.2 | CPU-s | 17.26x | see race.n100_final_warm | **win** |
| `race.noise_cold_vs_cold` | Noise floor: same calls cold twice | - | 416 | identical of 500 calls | - | 416/500 | **info** |
| `race.noise_keel_vs_cold_idle` | keel vs cold on idle machines, identical outputs | - | 175 | identical of 232 calls | - | 175/232 | **info** |
| `race.edit_typecheck` | One-line edit, then typecheck (dashboard) | 17.73 | 0.17 | s | 104.29x | identical | **win** |
| `race.edit_lint` | One-line edit, then lint (dashboard) | 32.77 | 2.22 | s | 14.76x | identical | **win** |
| `race.edit_test` | One-line edit, then test (dashboard) | 1.09 | 0.14 | s | 7.79x | identical | **win** |

**Live Claude Code agents, keel vs plain sandboxes (live/)**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `live.r1.wall` | Live r1 (wave 2, 6 large): wall, sum | 4,160.4 | 7,803.1 | s wall (sum) | 0.53x | solved by cold recheck: plain 10/10, keel 6/10 | **loss** |
| `live.r1.tool_wait` | Live r1 (wave 2, 6 large): tool-wait | 3,679 | 7,302.7 | s tool-wait (sum) | 0.50x | solved by cold recheck: plain 10/10, keel 6/10 | **loss** |
| `live.r1.solve_rate` | Live r1 (wave 2, 6 large): bugs solved | 10 | 6 | agents solved | - | solved by cold recheck: plain 10/10, keel 6/10 | **info** |
| `live.r1.cost` | Live r1 (wave 2, 6 large): $ per run | 0.0416 | 0.1082 | $ per run | 0.38x | solved by cold recheck: plain 10/10, keel 6/10 | **loss** |
| `live.plumbing` | keel-shell plumbing per Bash call | 0 | 1,374.8 | ms per call (keel arm mean) | - | solved by cold recheck: plain 10/10, keel 6/10 | **info** |
| `live.s1.wall` | Live s1 (wave 3, 14 large): wall, sum | 4,592.4 | 3,429.2 | s wall (sum) | 1.34x | solved by cold recheck: plain 10/10, keel 9/10 | **win** |
| `live.s1.wall_median` | Live s1 (wave 3, 14 large): wall, median | 486.5 | 301.4 | s wall (median) | 1.61x | solved by cold recheck: plain 10/10, keel 9/10 | **win** |
| `live.s1.tool_wait` | Live s1 (wave 3, 14 large): tool-wait | 4,200.1 | 3,052.2 | s tool-wait (sum) | 1.38x | solved by cold recheck: plain 10/10, keel 9/10 | **win** |
| `live.s1.solve_rate` | Live s1 (wave 3, 14 large): bugs solved | 10 | 9 | agents solved | - | solved by cold recheck: plain 10/10, keel 9/10 | **info** |
| `live.s1.cost` | Live s1 (wave 3, 14 large): $ per run | 0.04592 | 0.1681 | $ per run | 0.27x | solved by cold recheck: plain 10/10, keel 9/10 | **loss** |
| `live.pair1.time` | Demo pair1: time to done | 1,133.1 | 526.8 | s | 2.15x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair1.tool_wait` | Demo pair1: tool-wait | 1,084.2 | 468.8 | s | 2.31x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair1.machine_seconds` | Demo pair1: machine-seconds | 1,133.1 | 462 | machine-s | 2.45x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair1.cost_per_use` | Demo pair1: $, keel priced per use | 0.01133 | 0.009239 | $ | 1.23x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair1.cost_whole` | Demo pair1: $, keel priced as the whole machine | 0.01133 | 0.01054 | $ | 1.07x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair3.time` | Demo pair3: time to done | 684.6 | 109.1 | s | 6.28x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair3.tool_wait` | Demo pair3: tool-wait | 629 | 53.1 | s | 11.85x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair3.machine_seconds` | Demo pair3: machine-seconds | 684.6 | 45.9 | machine-s | 14.91x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair3.cost_per_use` | Demo pair3: $, keel priced per use | 0.006846 | 0.000919 | $ | 7.45x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair3.cost_whole` | Demo pair3: $, keel priced as the whole machine | 0.006846 | 0.002182 | $ | 3.14x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair4.time` | Demo pair4: time to done | 1,019.5 | 66.1 | s | 15.42x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair4.tool_wait` | Demo pair4: tool-wait | 956.4 | 11.2 | s | 85.39x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair4.machine_seconds` | Demo pair4: machine-seconds | 1,019.5 | 5.60 | machine-s | 182.05x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair4.cost_per_use` | Demo pair4: $, keel priced per use | 0.01019 | 0.000113 | $ | 90.22x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair4.cost_whole` | Demo pair4: $, keel priced as the whole machine | 0.01019 | 0.001323 | $ | 7.71x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair5.time` | Demo pair, time from start key to agent done (demo pair5: two real Claude Code terminals, Haiku, ticket m013+m014+m041 = 3 small fixes, rule "all three checks after every edit"; plain = one default sandbox, keel = keel-shell on one large machine; the keel machine had served this ticket before (pre-flight + earlier pairs), so full-suite results for file states it had already seen came from memo in 0.1-0.2 s; first-time cost measured in pre-flight 13:50: 22 s at ticket start, 25.9 s after fix 1, 4.8 s after fix 2; build: live-keel keeld = memo 13:53 build + shim/deploy.sh (tool drop-ins for vitest and tsc, 14:41), client live/keel-run in thin mode (every line sent as typed, no client-side splitting; bare pnpm test still mapped to --watch=false)) | 814.2 | 70.1 | s | 11.62x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair5.tool_wait` | Demo pair, time the agent waited on tool calls (demo pair5: two real Claude Code terminals, Haiku, ticket m013+m014+m041 = 3 small fixes, rule "all three checks after every edit"; plain = one default sandbox, keel = keel-shell on one large machine; the keel machine had served this ticket before (pre-flight + earlier pairs), so full-suite results for file states it had already seen came from memo in 0.1-0.2 s; first-time cost measured in pre-flight 13:50: 22 s at ticket start, 25.9 s after fix 1, 4.8 s after fix 2; build: live-keel keeld = memo 13:53 build + shim/deploy.sh (tool drop-ins for vitest and tsc, 14:41), client live/keel-run in thin mode (every line sent as typed, no client-side splitting; bare pnpm test still mapped to --watch=false)) | 711.2 | 22.9 | s | 31.06x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair5.machine_seconds` | Demo pair, machine-seconds: plain holds its sandbox for the session, keel uses the shared machine only while a call runs (demo pair5: two real Claude Code terminals, Haiku, ticket m013+m014+m041 = 3 small fixes, rule "all three checks after every edit"; plain = one default sandbox, keel = keel-shell on one large machine; the keel machine had served this ticket before (pre-flight + earlier pairs), so full-suite results for file states it had already seen came from memo in 0.1-0.2 s; first-time cost measured in pre-flight 13:50: 22 s at ticket start, 25.9 s after fix 1, 4.8 s after fix 2; build: live-keel keeld = memo 13:53 build + shim/deploy.sh (tool drop-ins for vitest and tsc, 14:41), client live/keel-run in thin mode (every line sent as typed, no client-side splitting; bare pnpm test still mapped to --watch=false)) | 814.2 | 16.6 | machine-s | 49.05x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair5.cost_per_use` | Demo pair, compute $ at Boat list price, keel priced per use (large price x seconds in use) (demo pair5: two real Claude Code terminals, Haiku, ticket m013+m014+m041 = 3 small fixes, rule "all three checks after every edit"; plain = one default sandbox, keel = keel-shell on one large machine; the keel machine had served this ticket before (pre-flight + earlier pairs), so full-suite results for file states it had already seen came from memo in 0.1-0.2 s; first-time cost measured in pre-flight 13:50: 22 s at ticket start, 25.9 s after fix 1, 4.8 s after fix 2; build: live-keel keeld = memo 13:53 build + shim/deploy.sh (tool drop-ins for vitest and tsc, 14:41), client live/keel-run in thin mode (every line sent as typed, no client-side splitting; bare pnpm test still mapped to --watch=false)) | 0.008142 | 0.000332 | $ | 24.52x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |
| `live.pair5.cost_whole` | Demo pair, compute $ at Boat list price, keel priced as the whole large machine for the session (one agent on it) (demo pair5: two real Claude Code terminals, Haiku, ticket m013+m014+m041 = 3 small fixes, rule "all three checks after every edit"; plain = one default sandbox, keel = keel-shell on one large machine; the keel machine had served this ticket before (pre-flight + earlier pairs), so full-suite results for file states it had already seen came from memo in 0.1-0.2 s; first-time cost measured in pre-flight 13:50: 22 s at ticket start, 25.9 s after fix 1, 4.8 s after fix 2; build: live-keel keeld = memo 13:53 build + shim/deploy.sh (tool drop-ins for vitest and tsc, 14:41), client live/keel-run in thin mode (every line sent as typed, no client-side splitting; bare pnpm test still mapped to --watch=false)) | 0.008142 | 0.001403 | $ | 5.80x | solved by cold recheck on a plain sandbox: plain True, keel True | **win** |

**Not attempted**

| id | what | baseline | keel | unit | keel better by | outputs equal | verdict |
|---|---|---|---|---|---|---|---|
| `not.prettier_port` | A native port of Prettier was not attempted: format is under 1% of recorded tool time (workload/summary.md, tool table), so it cannot move the total. | - | - | - | - | - | **not attempted** |
| `not.install` | pnpm install is not accelerated: 2 calls in 64 recorded sessions. | - | - | - | - | - | **not attempted** |

<!-- claims:end -->

## Every loss and no-gain row

<!-- losses:begin -->
- `race.micro_small` (loss): Small calls (ls, sed, grep, git), summed over the micro races (13 micro runs with handlers: 13:59, 13:51, 13:37, 13:11, 13:07, 13:07, 13:02, 12:54, 12:54, 12:01, 11:57, 11:50, 11:47 UTC): cold x496: 121.4 -> 723.9 s, memo x159: 2.8 -> 131.9 s, traced x226: 4.2 -> 19.9 s. keel adds transport, queueing and checks to calls that take 10 ms alone: 128.4 -> 875.7 s tool-wait (sum).
- `race.n10_xlarge` (loss): N=10, keel on 1 xlarge, no tool handlers yet: 106 like-for-like tool calls, tool-wait summed (server-side ms both sides); 1 x xlarge vs 10 x default (one per agent); sessions finished baseline 10/10, keel 9/10; keel 48 of 154 calls ERRORED (excluded from like-for-like, so this row covers less work): 2,257 -> 11,165.7 s tool-wait (sum).
- `race.n10_xlarge_cost` (loss): N=10, keel on 1 xlarge, no tool handlers yet (keel finished only 9/10 sessions, so its $ and CPU cover less work): Boat list-price $ of the whole run with recorded think time, 10 x default (one per agent) vs 1 x xlarge: 0.0513 -> 0.0709 $ per run.
- `race.n10_large3` (loss): N=10, keel on 3 large with handlers; 50 calls hit 502 during a keeld restart (excluded): 113 like-for-like tool calls, tool-wait summed (server-side ms both sides); 3 x large vs 10 x default (one per agent); sessions finished baseline 10/10, keel 10/10; keel 50 of 163 calls ERRORED (excluded from like-for-like, so this row covers less work): 2,312.7 -> 2,975.4 s tool-wait (sum).
- `race.n10_clean` (even): N=10, keel on 6 large, all handlers, memo warm from earlier runs: 210 like-for-like tool calls, tool-wait summed (server-side ms both sides); 6 x large vs 10 x default (one per agent); sessions finished baseline 10/10, keel 10/10: 4,561.5 -> 4,608.4 s tool-wait (sum).
- `race.n10_clean_cost` (loss): N=10, keel on 6 large, all handlers, memo warm from earlier runs: Boat list-price $ of the whole run with recorded think time, 10 x default (one per agent) vs 6 x large: 0.0513 -> 0.0955 $ per run.
- `race.n100_6large` (loss): N=100, keel on 6 large (48 vCPU), memo emptied first, 25-min deadline: 1329 like-for-like tool calls, tool-wait summed (server-side ms both sides); 6 x large vs 100 x default (one per agent); sessions finished baseline 100/100, keel 54/100; keel 27 of 1422 calls ERRORED (excluded from like-for-like, so this row covers less work): 28,714.7 -> 70,590.6 s tool-wait (sum).
- `race.n100_6large_cost_per_use` (loss): N=100, keel on 6 large (48 vCPU), memo emptied first, 25-min deadline (keel finished only 54/100 sessions, so its $ and CPU cover less work): $ per use = cores x run-seconds of each call (queue and idle excluded); baseline 43173 s on 1 default, keel 23076 s on 1 large (upper bound): 0.4317 -> 0.4615 $ per run.
- `race.n100_6large_span` (loss): N=100, keel on 6 large (48 vCPU), memo emptied first, 25-min deadline (keel finished only 54/100 sessions, so its $ and CPU cover less work): run span, first call to last session end (whole-fleet $ = fleet price x this): 1,017 -> 1,492 s.
- `race.n10_14large` (unverified): N=10 (micro run by memo with race/micro.sh), keel on 14 large, wave-3 build: 210 like-for-like tool calls, tool-wait summed (server-side ms both sides); 14 x large vs 10 x default (one per agent); sessions finished baseline 10/10, keel 10/10: 4,561.5 -> 1,900.9 s tool-wait (sum).
- `race.n10_14large_cost` (loss): N=10 (micro run by memo with race/micro.sh), keel on 14 large, wave-3 build: Boat list-price $ of the whole run with recorded think time, 10 x default (one per agent) vs 14 x large: 0.0513 -> 0.1154 $ per run.
- `race.micro_20large` (unverified): micro, 3 sessions, keel on the 20-large fleet, wave-3 build: 43 like-for-like tool calls, tool-wait summed (server-side ms both sides); 20 x large vs 3 x default (one per agent); sessions finished baseline 3/3, keel 3/3: 935.2 -> 537.6 s tool-wait (sum).
- `race.n100_final_cold` (unverified): FINAL N=100 keel side, memo emptied first (cold), real fleet large:20, replayer in race-demo over direct IPv6, baseline = 20261203T121503Z: 1638 like-for-like tool calls, tool-wait summed (server-side ms both sides); 20 x large vs 100 x default (one per agent); sessions finished baseline 100/100, keel 100/100: 43,173 -> 30,249.9 s tool-wait (sum).
- `race.n100_final_cold_cost` (loss): FINAL N=100 keel side, memo emptied first (cold), real fleet large:20, replayer in race-demo over direct IPv6, baseline = 20261203T121503Z: Boat list-price $ of the whole run with recorded think time, 100 x default (one per agent) vs 20 x large: 0.4757 -> 0.5497 $ per run.
- `race.n100_final_cold_span` (loss): FINAL N=100 keel side, memo emptied first (cold), real fleet large:20, replayer in race-demo over direct IPv6, baseline = 20261203T121503Z: run span, first call to last session end (whole-fleet $ = fleet price x this): 1,017 -> 1,339 s.
- `race.n100_final_warm` (unverified): FINAL N=100 keel side, memo KEPT from the cold final (steady state of a fleet), real fleet large:20, baseline = 20261203T121503Z; NOT CLEAN: 327 calls failed 14:24-14:25 'Remote end closed connection' (memo shrank memo/url from 20 to the 6 KEEP ALIVE machines at 14:25, deleting 13 mid-run, and 2 keelds were dead after a boat extend snapshot; status/memo.md 14:35), so most of this run ran on 6 large while its cost is priced at 20 large (keel $ overstated); memo was filled by the same 100 traces in the cold final, so its memo hits are repeats of identical calls: 1143 like-for-like tool calls, tool-wait summed (server-side ms both sides); 20 x large vs 100 x default (one per agent); sessions finished baseline 100/100, keel 100/100; keel 327 of 1513 calls ERRORED (excluded from like-for-like, so this row covers less work): 25,157.4 -> 10,195.6 s tool-wait (sum).
- `wl.memo_ceiling` (loss (memo alone)): Recorded agents rarely repeat a heavy call on the same state: exact repeats 2 call / 85 s (0%); same invocation, pipes stripped: 136 calls / 7205 s (6%). Upper bound of a pure memo: heavy time before vs after: 117,335 -> 110,130 s heavy tool time.
- `sub.clone_vs_process` (loss): Price of isolation per call vs a plain process on the same sandbox (true: 0.35 -> 12.35 ms; node -e 1: 15.35 -> 97.88 ms; tsc --version: 55.1 -> 283.66 ms): every first write to a guest page is a copy-on-write fault under nested paging: 15.35 -> 97.88 ms (node -e 1).
- `sub.cold_tool_node` (loss): LOSS: a cold node -e 1 in a fresh clone vs the same command as a plain process on the sandbox (a clone adds isolation, not speed, to a cold tool): 15.35 -> 97.88 ms p50.
- `sub.cold_tool_tsc` (loss): LOSS: a cold tsc --version in a fresh clone vs the same command as a plain process on the sandbox (a clone adds isolation, not speed, to a cold tool): 55.1 -> 283.66 ms p50.
- `sub.zygote_no_graph` (loss): LOSS (ablation): the same clone WITHOUT the app graph in the snapshot (vitest runtime only) vs stock vitest run <file>: the whole win is the pre-evaluated module graph: 3,030 -> 5,170.8 ms p50.
- `sub.zygote_suite` (loss): LOSS: the whole excalidraw suite, 161 test files as 161 clones (4 at a time) vs stock vitest run on the same idle sandbox (16 cores): every clone pays nested first-touch for what it writes (8153867 pages in total): 29.3 -> 176.1 s wall.
- `sub.zygote_mutants` (loss): LOSS: 20 edits (mutants) x the test files that cover them: stock vitest per mutant (files in parallel) vs one clone per (edit, test file), clones one at a time: 193.5 -> 290.7 s wall, sum.
- `sub.native_node_hugetlb` (loss): LOSS / no gain: with 2 MiB copies (hugetlb) the nested cost is already gone inside Boat; cold node -e 1 clone, Boat sandbox vs the (slower) bare-metal box [bare metal = AMD Ryzen 5 8645HS, 1.9x slower than the Boat host at the same write outside a clone]: 32.35 -> 36.26 ms (hugetlb).
- `sub.native_zygote_hugetlb` (loss): LOSS / no gain: vitest zygote file per clone with 2 MiB copies, Boat sandbox vs the (slower) bare-metal box [bare metal = AMD Ryzen 5 8645HS, 1.9x slower than the Boat host at the same write outside a clone]: 347.8 -> 444.2 ms (hugetlb).
- `sub.faultscale` (loss): LOSS: first-touch throughput (4 KiB pages/s) on a Boat sandbox: plain process on the sandbox vs ONE clone writing 64 MB (at 16 clones at once the total is 93438 pages/s): 692,863 -> 56,304 pages/s.
- `warm.tsc_clone` (loss): Warm tsc served from a fresh microVM clone per call (isolated) vs the same warm tsc as one long-lived process: CoW faults on the tsc heap cost more than isolation is worth here: 195 -> 1,749 ms median.
- `warm.vitest_graph` (loss): Wave 1 test selection by import graph: a mutant reaches a median 105 of 161 test files (the app imports almost everything), so the warm run is no faster than cold: 32,692 -> 37,432 ms median (16 vCPU).
- `warm.vitest_cov` (unverified): 'pnpm test:app' after an edit, served by warm Vitest running only the test files whose v8 coverage touches the edit (183 cases: 123 injected bugs + 60 recorded agent states; files run p50 2, max 116 of 161) vs a cold full run, 16 vCPU: 33,850 -> 6,181 ms p50.
- `warm.vitest_cov_p95` (loss): Same 183 cases, slowest 5%: an edit that coverage links to many test files (p95 87 files) runs them on 2 warm workers, slower than a cold full run on 16 vCPU: 39,324 -> 101,790 ms p95.
- `warm.vitest_sum` (unverified): same 183 cases, total wall time warm vs cold (152/183 faster): 6,494.7 -> 4,579.7 s total.
- `warm.vitest_files_21_60` (loss): cases where selection picked 21-60 test files (n=13): warm vs cold full run, p50; 2/13 faster (LOSS): 34.1 -> 70.47 s p50.
- `warm.vitest_files_61_161` (loss): cases where selection picked 61-161 test files (n=11): warm vs cold full run, p50; 0/11 faster (LOSS): 34.22 -> 139.33 s p50.
- `warm.shape_t_one_file` (even): vitest run <one file> -t <pattern> (5 cases): warm worker reruns the file under the pattern vs the same command cold on xlarge: PARITY (a one-file cold run is already ~4 s; warm ran under verification load): 3.87 -> 4.01 s p50.
- `warm.shape_t_dir` (loss): vitest run packages/math -t segment (9 files, mutant): warm 8.7 s vs cold 0.9 s = LOSS (cold math tests start in <1 s; the warm worker reruns 9 files through its fork pool under load): 0.92 -> 8.72 s.
- `warm.rw_vitest_in_worker` (loss): rw's keel-vitest transform cache inside a warm worker (8 single-file reruns + warmup, xlarge): NO GAIN and UNSAFE for warm: reruns 21.6 -> 23.8 s total (filled cache), warmup 100 -> 106 s, and with cache hits Vite's module graph is empty, so warm's importer fallback found 0 instead of 146 test files (would make selection unsound). Not adopted.: 21.6 -> 23.8 s total rerun.
- `memo.trace_cost` (loss): Price of learning a memo entry: the same cheap commands under strace --seccomp-bpf (read-set) vs plain, sum. Paid on every new state; trace/ (eBPF) exists to remove it: 158 -> 704 ms (sum).
- `memo.lint_newfile` (loss): Lint after the agent adds a new file: full real run plus the failed check (new source file: packages/excalidraw/components/KeelNew.tsx): 88,569 -> 103,161 ms.
- `memo.hedge` (loss): Hedged typecheck through keeld (warm handler, plain run starts after 1 s), worst case 'API edit point.ts (ok)': both compete for CPU. Other cases: 667 vs 10488 ms, 268 vs 1547 ms, 3797 vs 11664 ms, 338 vs 13168 ms: 17,365 -> 18,905 ms.
- `memo.transport` (loss): Per-call overhead from the box (Helsinki): boat exec 'true' vs keel client through the on.boat.dev https proxy (memo hit). From another Boat sandbox over direct IPv6 the same keel call is 24.0 ms p50 (23 ms RTT): 100.2 -> 131.7 ms p50.
- `memo.micro_w3_20` (unverified): race micro, 10 real agent sessions (210 calls) on the final fleet (20 x large, build 13:53: warm testd for every test shape incl. cd/CI/bare pnpm test, warm tsc + tsgo hedge, rw eslint shim, config guard, isolation) vs the recorded baseline (10 sandboxes), memo emptied first: 4,561.5 -> 1,254.4 s tool-wait.
- `memo.micro_w3_tracer_rejected` (loss): LOSS/rejected: eBPF tracer inline (keel-trace) on the wave-3 build, same micro; slower than build A on the same calls and one more verdict diff, so not deployed: 1,340 -> 1,885.1 s tool-wait on the same 177 calls (A vs B; B shared machines with another micro).
- `rw.lint_nocycle_cache_negative` (loss): NEGATIVE: first lint call when a dirty file sits on an import cycle (fresh ESLint process, 32 of 307 mutants) vs when the warm ESLint daemon may answer (253): the warm process cannot be trusted there (stale import/no-cycle cache gave 1 wrong answer in the oracle): 85 -> 2,662 ms median first call.
- `rw.vitest_no_isolate_negative` (loss): NEGATIVE: --no-isolate (one module graph for all test files, the obvious way to skip per-file collection): 1451 of 2993 tests change verdict in 94 of 161 files, and it is slower: 54.3 -> 199.1 s.
- `rw.shard_cpu_overhead` (loss): LOSS: CPU for the same 15 files as K=4 shards vs whole (every shard repeats environment, setup and collection): 1.00 -> 2.07 x CPU (median).
- `rw.shard_failing_file_negative` (loss): NEGATIVE: mutant x file runs where the merged result shows a failing test (or stderr output): the whole file is rerun so the failure an agent reads is the real one; cost = shards + whole file, median of 196 runs: 4,942 -> 9,168 ms median.
- `res.prettier_median` (even): pnpm test:other (prettier --list-different): MEDIAN of 6 random edits; most edited files are read early (median reusable fraction 0.63), so the typical edit resumes from near the start: 9,770 -> 9,790 ms median.
- `res.lua_median` (even): make (lua, C) - a non-JS tool: MEDIAN of 8 random edits; most edited files are read early (median reusable fraction 0.20), so the typical edit resumes from near the start: 5,680 -> 5,770 ms median.
- `res.tsc` (even): Resume pnpm test:typecheck: tsc reads nearly every file early (median reusable fraction 0.22), so most edits resume from checkpoint 0 = a cold run (4 pairs): 44,300 -> 44,250 ms median.
- `res.record_cost` (loss): One-off cost of recording a resumable tsc run (traced + checkpointed) vs a cold run: 44,300 -> 65,988 ms.
- `res.w2_full_median` (even): FULL vitest suite, MEDIAN of 6 test-file edits spread over the run: 3 of 6 fall back to cold (file read at t=0, or the edit changes the size-sorted order), resumes were 237.0 vs 411.1, 98.2 vs 390.9, 14.2 vs 391.2 s. Typical SOURCE file (658 of 985 .ts/.tsx) is read in the first seconds: zero gain: 391.2 -> 388.1 s median.
- `res.w2_pipeline` (unverified): pnpm test:typecheck && pnpm test:other && vitest(51 files) after one test-file edit, 10 edits: typecheck stage always cold (tsc reads every file early), prettier stage answered from the recording (file not in its read set), vitest stage resumed in 7 of 10. Best 33.7 vs 88.7 s; 3 of 10 slower than cold by 3-4 s: 101.98 -> 80.23 s median.
- `res.w2_record_cost` (loss): LOSS (paid once per base commit): recording the full vitest suite with the in-guest LD_PRELOAD first-touch tracer and 63 whole-VM checkpoints vs one cold run. 33 GB of diff snapshots on disk. strace alone was 528 s with a 973 MB log; eslint: 125.7 s vs 81.3 s cold: 331.2 -> 652.5 s.
- `res.w2_eslint` (even): EVEN: eslint (pnpm test:code) after one source edit, median of 4: eslint parses every file before linting, median reusable fraction 0.14; best 28.2 s (flatten 16.5 s + 11.4 s tail for 3.8 s of remaining work: page-in of a 1.7 GB heap): 81.3 -> 78.6 s median.
- `res.w2_multiworker` (loss): LOSS: with vitest's default workers (4-vCPU microVM, 3 workers) the RECORDING itself is wrong: 4 tests in 3 UI files fail in the recorded run ("still loading", waitFor deadlines hit by the 18 checkpoint pauses of ~250 ms) and pass cold. Resumes from late checkpoints inherit them. Also cold vs cold differs in line order with >1 worker. Resume is therefore offered for 1-worker commands only: 20.91 -> 20.67 s median (not equal: do not use).
- `trace.overhead` (even): Price of tracing at all: full ESLint run under keel-trace vs untraced, wall s, median of 3 vs 3 runs on sb1: 40.84 -> 41.81 s.
- `trace.overhead_small` (even): Price of tracing, one vitest file (pnpm vitest run point.test.ts): keel-trace vs untraced, wall s, median of 5 runs on sb3 (strace: 1.60 s): 0.949 -> 0.989 s.
- `trace.loss_weak_stat` (loss): LOSS: a weaker dependency for stat-only files (type + mode + size) is unsound and was not built. Python with a valid .pyc and git both only stat the file, and a same-size edit changed their output in 2 of 2 tools tested. gen's pydantic case stays at 84/84 units per mutant (63.6 with GIT_DIR=/nonexistent): 0 -> 2 tools with wrong replay of 2 tested.
- `trace.loss_inline_build` (loss): LOSS: tracing inline puts the entry build into the response. First git status after a keeld restart: 22 ms untraced-then-shadow vs 295 ms inline (2,020 base files hashed once); warm: 9 ms untraced vs 22 ms. eslint: 37.3 s cold vs 39.4 s traced: 22 -> 295 ms.
- `spec.ab` (unverified): Real A/B, speculation on vs off, 16 replayed session(s) (s055, s075, s510, s051, s055, s075, s510, s051, s055, s075, s510, s051, s055, s075, s510, s051), 2 identical large sandboxes, threshold 0.6: tool-wait, s. Machine CPU 7714.2 -> 7418.9 CPU-s; 55 speculations issued, 16 served: 2,928.6 -> 2,756.1 s tool-wait.
- `spec.contended` (loss): LOSS. Real A/B, COLD tools, no load gate, 4 sessions at once on one 8-vCPU machine, each arm once on each host (r1 ON=a v1 theta 0.4, r2 ON=b v4 theta 0.6; 40 min apart): tool-wait 2437.5+1382.5 -> 1612.1+2791.2 s (+15.3%), machine CPU 8344 -> 11089 CPU-s (+33%). r1 served one wrong verdict (8 failed vs 161 passed: suite ran beside another suite): 3,820 -> 4,403.3 s tool-wait (sum of both rounds).
- `spec.w3_solo` (unverified): Wave 3 real A/B on top of warm handlers (selected tests via testd, warm tsc), cost-aware policy SPEC_EV_R=4 + load gate, both arms on the SAME host, 6 held-out sessions x 2 arm orders, one session at a time: tool-wait. Machine CPU 7660 -> 3764 CPU-s (-51%), $0.0327 -> $0.0171. 36 speculations, 32 of 90 launches served, 2 unused. 98% of the saving is ROUTING (the proxy splices warm results into compound commands that keeld runs cold: 1006.7 -> 437.4 s), 2% is prediction (control already warm: 85.6 -> 74.8 s; result ready: 6 calls 6.40 -> 0.22 s): 1,349.9 -> 768.4 s tool-wait.
- `native.incremental` (no gain (1 run each; owner: any edit = full recheck)): tsgo --incremental after a one-line body edit vs a cold tsgo run, 4 vCPU (unchanged state: 0.42 s; any edit rechecks everything): 2.27 -> 2.11 s.
- `native.rule_heldout_miss` (loss): LOSS (fixed): the rule learned on batch 1 was WRONG once on held-out batch 2 (tsc stops spelling suggestions after 10 per program, tsgo does not); fixed from tsc's source, then a fresh batch 3 had 0 wrong: - -> 1 wrong native answers in 181 (before fix).
- `native.config_edits_fixed` (loss): LOSS (fixed 13:16-13:25): adversarial cases found tsconfig.json edits ignored (tsgo ran on a copy of the BASE config) -> answered exit 0 where cold tsc fails; also slot paths in messages, TS6053 wording, a changed package.json script. Fix: deltas touching tsconfig*/jsconfig*/package.json/lockfiles/node_modules/root files/added-or-removed .d.ts run real tsc; root package.json -> 422; slot path rewritten; TS6053 -> tsc. adversarial native cases before vs after: 9 -> 0 UNSOUND cases of 49.
- `native.oxlint` (loss): LOSS as a drop-in: oxlint implements 102 of the repo's 131 enabled ESLint rules (no prettier, import/order) and reports 61 errors on the clean base where ESLint reports 0 (58 import/no-cycle); 0.2-0.6 s for the repo: 0 -> 61 false errors on the clean base.
- `front.proxy` (loss): A call the front cannot answer is proxied to keeld: cold call through keel-front (:8791) vs straight to keeld (:8780), 1 session, p50 ms: 7.85 -> 8.91 ms p50.
- `front.fleet_far` (even): NO GAIN: one session whose machine is not the entry (2-machine run): the machine-to-machine round trip (~11 ms) dominates, so a native answer on the far machine is no faster for the caller than keeld's memo hit there: 11.37 -> 11.13 ms p50.
- `front.real_served` (loss): The 534 of those calls the front answers itself (native 392 + memo 142): keeld alone vs keel-front: 1.26 -> 1.66 s total.
- `front.real_rgrep` (loss): LOSS: 119 recorded recursive greps answered natively: the front really walks and greps the tree every time, keeld alone answers from its memo (keeld cold: 2884 ms). Fix not done: ask the memo first for recursive grep: 145 -> 1,020 ms total.
- `front.real_memo_first` (loss): LOSS: the same memo calls the FIRST time the front sees each entry (it validates the whole read set against the base once; this run shared the machine with a micro race): 1,023 -> 1,758 ms total.
- `front.micro` (even): race/micro.sh (3 recorded sessions, 43 like-for-like calls, cold memo) on my 3-machine fleet: tool time with memo/front.py in front (run A) vs keel-front in front (run B2; all keel-front runs: 704.1, 864.6 s). The spread is run-to-run noise of tests and lint; the front itself answers 15 small calls (see front.micro_small): 844.5 -> 864.6 s tool time.
- `mesh.vs_local` (loss): Price of distance: first contact on another machine vs a local clone on the template machine ('true'); later clones on the target are local: 13.6 -> 93 ms.
- `mesh.vs_local_node` (loss): LOSS: first contact on another machine vs a local clone on A through celld (118 ms, results/local-baseline.json): the first call pays for the bytes and round trips; the 2nd call on that machine is 130-156 ms (results/demo-final-node.txt): 118 -> 265.79 ms p50.
- `mesh.vs_local_tsc` (loss): LOSS: tsc first contact on another machine vs the same warm request in a local clone on A (654 ms): 654 -> 915.45 ms p50.
- `mesh.no_working_set` (loss): LOSS: without a recorded working set every 64 KiB is a round trip: tsc first contact 27.1 s at 2 ms (108.6 s at 11 ms, results/bench-D-tsc-121028.json) vs a cold tsc on that machine 10.5 s. Wave-2 code; a working set must be recorded per request type (publish.sh): 10,500 -> 27,116 ms (1 run).
- `mesh.api_edit` (loss): LOSS: after an exported-API edit the warm tsc recheck touches 399,356 pages = 1.6 GB (V8 walks the heap): 18.2 s in a local clone, 102 s as a remote fork without that working set. Remote fork does not help requests that touch most of a big heap (numbers in RESULTS.md item 1; working set file ws.tscapi 3.2 MB = 399,356 x 8 bytes in publish-census.txt): 18,200 -> 102,000 ms (1 run each).
- `mesh.a_dies_cache_only` (loss): LOSS: source dies, target has only what one first contact fetched: 1 of 5 clones of the SAME request answers. Cause found: a clone touches 6-40 pages outside the recorded working set and not the same ones each time (fail_in_ws 0 on every failure; pages 4677, 28418 = guest kernel memory). It fails in 0.45 s, it does not hang: 5 -> 1 clones answered of 5.
- `mesh.fanout_node` (loss): NO GAIN: node -e clones per second on a target, file backend (shared pages) vs userfaultfd handler per clone, both from the local cache, 8 at a time: the 16-19/s limit is not page copies (not found; the guest disk still goes through one FUSE thread): 19.1 -> 18 clones/s on 8 cores.
- `gen.pydantic` (loss): keel on a second stack, unchanged (pydantic, Python: pytest split into 84 per-file units, pyright, ruff), 10 sessions x 2 injected bugs vs one default sandbox per session cold. Every unit's read-set includes most of the package, so few units are skipped, and tracing + per-unit startup cost more than they save: 1,728 -> 5,487 s tool-wait (sum).
- `gen.w2_pertest_file` (loss): pydantic, 10 agent sessions: keeld unchanged, pytest split into 84 per-file units memoized by strace read set, vs one cold sandbox per session (tool-wait sum). LOSS: every unit depends on every file (pytest-benchmark git describe): 1,727.86 -> 8,631.25 s tool-wait.
- `gen.w2_gitdir` (loss): same with GIT_DIR=/nonexistent (units per edit 84 -> 63.6). LOSS: 1,727.86 -> 5,486.75 s tool-wait.
- `gen.unit_split_cpu` (loss): base: 84 per-file pytest units traced through keeld vs one full pytest run (CPU-s). LOSS: per-unit startup + strace + hashing: 22 -> 190.27 CPU-s.
- `burst.conc10` (loss): 10 concurrent sessions, each a full suite with a different mutant: baseline = 10 default sandboxes (40 vCPU, ~166 s each in parallel) vs burst on 5 large (40 vCPU): makespan: 166 -> 254.9 s makespan.
- `burst.conc20` (loss): 20 concurrent full-suite sessions (different mutants): baseline 20 default sandboxes ~166 s each vs burst on 5 large: makespan: 166 -> 387 s makespan.
- `burst.loadrule.capoff20` (loss): LOSS-free check: 20 concurrent full-suite mutant sessions on 3 large (fam 25), 2 warm vtworkers x 8 forks per 8 vCPU, cap OFF (forks_max 16/machine): per-test verdict lines equal to cold: 20 -> 20 sessions verdict-equal of 20.
- `burst.loadrule.capon20` (even): Same 20 sessions with the load rule (forks per machine <= cores, queue): makespan cap on vs cap off: 645.2 -> 676.9 s makespan (fleet CPU 14559 -> 13339 CPU-s).
- `cfgtc.first_call_v1` (loss): LOSS (v1, driver warming during the first call): first call of a new hash vs cold (cold on another large sandbox); 12 of 16 slower: 10.2 -> 13.46 s wall median.
- `cfgtest.lint_first_call` (even): lint (pnpm test:code), FIRST whole-tree call of a new lint config hash: real ESLint once (-f json, printed with stylish) + keel-lint certify, median: 54.7 -> 52.52 s wall median (machines were running 2-3 lints side by side).
- `cfgtest.tests_full_suite` (even): full suite (pnpm test:app --watch=false) under a new config hash (globals false), second call after an edit that reaches all 143 test files: no gain, parity with cold (final settings: 7 forks). With 3 forks it was a LOSS: 21.73 s vs cold 12.25 s. First call = the real command cold (12.2 s; reference cold measured while the process was being certified: 20.67 s): 9.44 -> 9.25 s wall, 1 run.
- `live.r1.wall` (loss): LIVE agents, wall time per agent session, sum (10 live Claude Code agents per arm, Haiku, same prompt + mutants, runs r1; plain = one default sandbox per agent, keel = shared keeld fleet): 4,160.4 -> 7,803.1 s wall (sum).
- `live.r1.tool_wait` (loss): LIVE agents, time the agent waits on Bash calls (client side, incl. keel-shell plumbing), sum (10 live Claude Code agents per arm, Haiku, same prompt + mutants, runs r1; plain = one default sandbox per agent, keel = shared keeld fleet): 3,679 -> 7,302.7 s tool-wait (sum).
- `live.r1.cost` (loss): LIVE agents, sandbox cost at Boat list price: per-agent sandboxes for their sessions vs the whole fleet for the span of the run (10 live Claude Code agents per arm, Haiku, same prompt + mutants, runs r1; plain = one default sandbox per agent, keel = shared keeld fleet): 0.0416 -> 0.1082 $ per run.
- `live.s1.cost` (loss): LIVE agents, sandbox cost at Boat list price: per-agent default sandboxes for their sessions vs the whole 14-machine fleet for the span of the run (keel costs MORE here) (run s1: 5 bugs x 2 live Claude Code agents per arm, Haiku, 600 s limit; plain = one default sandbox per agent, keel = wave-3 fleet of 14 large machines shared): 0.04592 -> 0.1681 $ per run.
- `not.prettier_port` (not attempted): A native port of Prettier was not attempted: format is under 1% of recorded tool time (workload/summary.md, tool table), so it cannot move the total.
- `not.install` (not attempted): pnpm install is not accelerated: 2 calls in 64 recorded sessions.
<!-- losses:end -->

Why, in plain words:
- The first end-to-end race lost because keel did nearly the same CPU work as the baseline (`race.n10_xlarge_cpu`) on fewer
  vCPUs, so calls queued (`race.queue`). keel only wins by removing work or by not waiting; packing ten agents onto one machine
  without removing work is slower. With warm handlers on 6 large machines the 10-agent race is at parity in tool-wait
  (`race.n10_clean`) and costs more than the baseline (`race.n10_clean_cost`); on 3 large machines it was slower and cheaper
  (`race.n10_large3`, `race.n10_large3_cost`).
- At 100 agents keel ran on 6 large machines (48 vCPU) against one default sandbox per agent (400 vCPU). keel used about a third
  of the CPU-s (`race.n100_6large_cpu`) and cost less (`race.n100_6large_cost`), but calls waited in its queue, it was slower on
  the calls both sides finished (`race.n100_6large`) and it finished fewer sessions by the deadline, so its CPU-s and cost
  cover less work.
- Ten live Claude Code agents through keel waited about twice as long on Bash calls and solved fewer bugs (`live.tool_wait`,
  `live.solve_rate`): each agent starts with the full suite and reruns it, those runs queued for the whole-suite slots all
  agents shared, and agents ran into their time limit. The wave-3 build on 14 large machines cut tool-wait on the 10 recorded
  sessions (`memo.micro_w3_14`), on more vCPU than the baseline (112 against 40).
- Tests dominate (`wl.tool_share`) and agents mostly run the full suite. Selecting test files by import graph does not
  help: the app imports almost everything (`warm.vitest_graph`). Per-test-file coverage selection answers the median edit
  fast (`warm.vitest_cov`), but edits that touch widely covered code run many files on 2 warm workers and are slower than a
  cold 16-vCPU run (`warm.vitest_cov_p95`). One of 183 verdicts differed (m050, MermaidToExcalidraw): two cold runs of m050
  also disagree with each other (warm/results/claims.json), so it is counted as not equal and the claim as unverified.
- A pure command memo cannot win: agents almost never repeat a heavy call on the same state (`wl.memo_ceiling`).
- Isolation costs page faults: a clone pays a copy-on-write fault for each page it first writes, under nested paging,
  so a clone per call is slower than a plain process (`sub.clone_vs_process`, `warm.tsc_clone`). The same fault costs
  less on bare metal (`sub.native_touch_overhead`).
- Resume pays only when the edited file is first read late in the run. For prettier and make the median edit gains nothing
  (`res.prettier_median`, `res.lua_median`); for vitest on 33 or 51 test files the median test-file edit gains
  (`res.w2_vitest33_median`, `res.w2_vitest51_median`), but on the full suite most source files are read in the first
  seconds, so the median edit gains nothing (`res.w2_full_median`). tsc and ESLint read every file early (`res.tsc`,
  `res.w2_eslint`), and recording a resumable run costs more than a cold run (`res.record_cost`, `res.w2_record_cost`).
- Learning a memo entry by tracing reads with strace costs a multiple of the run (`memo.trace_cost`). The eBPF tracer in
  trace/ is close to free on a long run (`trace.overhead`), sees every read strace sees (`trace.reads`) and is
  faster than strace (`trace.vs_strace`).
- Small calls (ls, sed, grep) take milliseconds alone; through keeld they pay transport and queueing (`race.micro_small`).
  The Rust front answers them without a process (`front.small`), but a call it passes on to keeld pays one more hop
  (`front.proxy`).
- On a second stack (pydantic, Python) keel unchanged lost (`gen.w2_pertest_file`, `gen.w2_gitdir`): every pytest unit's
  read-set included most of the package. Coverage-selected test files, the method that works for vitest, win there
  (`gen.v3_sessions`).
- One full suite spread over 3 machines is faster than one machine (`burst.scale3`), but 10 or 20 agents doing that at once
  on the same vCPU count are slower than one sandbox each (`burst.conc10`, `burst.conc20`): it moves work, it does not remove it.
- The micro race replays 3 sessions, so its totals move between runs: read the sums over all runs (`race.micro_all` and the
  per-tool rows), and the 10- and 100-agent races for the end-to-end answer.
- Speculation (running the predicted next call early) buys wait time with extra CPU (`spec.sim`, simulated); the real
  A/B covers 7 replayed sessions (`spec.ab`), and not every output was equal.

## Run keel yourself (on your own Boat account)

```
boat new --no-env --type large --ttl 14400 --name keel-1 --json          # note the id
boat scp workload/setup-box.sh <id>:/home/user/ && boat exec <id> -- bash -lc 'bash ~/setup-box.sh'   # excalidraw at 548eff0c + pnpm install
boat scp substrate/dev-setup.sh <id>:/home/user/ && boat exec <id> -- bash -lc 'bash ~/dev-setup.sh' # Firecracker + guest kernel (microVM layers only)
head -c 24 /dev/urandom | base64 > .keel-token                           # bearer token for every keel service
bash memo/deploy.sh <id>                                                  # keeld on :8780, prints its URL
KEEL_URL=<url> memo/keel exec -s demo -- 'timeout 900 npx tsc 2>&1 | tail -20'
```
Handlers (warm tsc and tests, keel-lint, resume) deploy with their owners' scripts: `warm/deploy_testd.sh`, `rewrite/deploy-lint.sh`,
`resume/setup.sh`; see each directory's header comments. The race: `race/run.sh N` (N forks for the baseline side).

## Layout

| dir | what |
|---|---|
| `substrate/` | celld: Firecracker templates, memory clone per call, vsock jobs, page accounting |
| `memo/` | keeld: Exec API, router, fleet memo, content store, scale-out front |
| `warm/` | warm tsc driver, coverage-selected test handler |
| `rewrite/` | keel-lint (Rust) with a differential oracle, keel-vitest transform cache |
| `resume/` | whole-VM checkpoints of unmodified tools, resume after an edit |
| `trace/` | eBPF read-set tracer that replaces strace |
| `workload/` | pinned repo, mutants, recorded agent sessions, output normaliser |
| `race/` | trace replayer, baseline executor, race runner, dashboard |
| `native/` | tsgo (TypeScript native) as a typecheck handler, with the rule for when its output equals tsc |
| `front/` | keel-front (Rust): answers small read-only calls and memo hits in-process, proxies the rest to keeld |
| `mesh/` | remote fork: a warm template's pages served over IPv6 to a machine that has nothing |
| `burst/` | one test suite spread over several machines |
| `spec/` | speculative tool calls: model of the next call, simulator, A/B |
| `gen/` | the method on a second stack: pydantic (Python, pytest, pyright, ruff) |
| `live/` | live Claude Code agents: keel-shell hook, plain vs keel race, the two-terminal demo |
| `claims/`, `docs/` | claims table, rerun scripts, pitch facts, demo runbook, stack picture |

Contracts (Exec API, tool handler API, trace format): [docs/contracts.md](docs/contracts.md).
