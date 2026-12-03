# Pitch facts (built 2026-12-03T15:06:45Z from claims/claims.json by `python3 docs/mkfacts.py`; do not edit by hand)

keel took = baseline / keel for time, CPU-s and $ ("less" = keel used less). Every row reruns with `bash claims/run.sh <id>` (no sandbox).

Order (lead's final pitch order): the verify loop headline, how is that possible (one number per layer, top to bottom), statistics, where keel loses + the asks, the demo pair last.

Two sentences:

- FASTER because each tool call does a fraction of the work: only the tests an edit can affect run, the type checker is already loaded, lint answers what is proven unchanged.
- CHEAPER because less work means fewer machine-seconds: a verify loop that holds a plain sandbox for minutes holds a keel machine for seconds, and one warm machine is shared by many agents.

Who it is for: anyone running coding agents on a repo with a slow test suite, where the sandbox spends most of its time re-running checks that barely changed.

## The edit-then-verify loop (same text as README.md)

| check after an edit | plain Boat sandbox (default, 4 vCPU), cold | same command cold, in keel's own measurement | keel | claim ids |
|---|---|---|---|---|
| full test suite (`pnpm test:app`) | 165.07 s | 33.85 s (16 vCPU) | 6.18 s median (16 vCPU): only the test files whose coverage touches the edit (182/183 same per-test verdicts) | `wl.cold`, `warm.vitest_cov` |
| typecheck (`pnpm test:typecheck`) | 14.65 s | 11.14 s (16 vCPU) | 0.195 s median: tsc already loaded (40/40 byte-identical) | `wl.cold`, `warm.tsc_body` |
| lint (`pnpm test:code`), first call after an edit | 59.75 s | 58.21 s | 0.1 s median: answers what is proven unchanged, warm ESLint on edited files (307/307 equal to ESLint) | `wl.cold`, `rw.lint_first_call` |

One full verify after an edit (tests + typecheck + lint, the rows above added up): 239.5 s on a plain sandbox, 6.50 s on keel.

With real agents: the demo pair (two Claude Code terminals, Haiku, a queue of 3 small tickets, all three checks after every edit) took 814.2 -> 70.1 s to done and 711.2 -> 22.9 s waiting on tools (`live.pair5.time`, `live.pair5.tool_wait`; one pair, details and caveats in the Demo section).

## How is that possible: one number per layer, top to bottom (same text as README.md)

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

## Statistics: many agents, a second stack (same text as README.md)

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

## 12 win rows (loop, scale, stack)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `warm.vitest_cov` | Tests after an edit, coverage-selected, warm | 33,850 | 6,181 | ms p50 | 5.48x less | 182/183 same per-test verdicts (exit, FAIL set, totals); 96/183 strictly equal text after normalize | unverified |
| 2 | `warm.tsc_body` | Typecheck after an edit, warm tsc | 11,143.5 | 195 | ms | 57.15x less | 40/40 byte-identical | win |
| 3 | `rw.lint_first_call` | Lint after an edit, first call | 58,213 | 100 | ms median | 582.13x less | 307/307 byte-identical (stdout, stderr, exit) vs real ESLint | win |
| 4 | `native.tsgo` | Typecheck with tsgo (native), when provably equal | 12.87 | 2.27 | s | 5.67x less | 708/708 answered natively byte-identical to tsc; verdict 865/865 | win |
| 5 | `memo.micro_w3_20` | 10 recorded sessions, final fleet (20 large) | 4,561.5 | 1,254.4 | s tool-wait | 3.64x less | 195/210 after fs metadata; 4 full-suite calls with the same Tests summary line but other failing-test names (LOSS); other 124 calls +123 s (one queued loop) | unverified |
| 6 | `race.n100_final_cold` | FINAL: 100 agents, keel on 20 large, memo emptied first | 43,173 | 30,249.9 | s tool-wait (sum) | 1.43x less | 1344/1638 normalised-identical; 1441/1638 after fs metadata; 82 verdict or unexplained | unverified |
| 7 | `race.n100_final_cold_cpu` | FINAL: same, CPU-s | 124,285.3 | 41,820.9 | CPU-s | 2.97x less | see race.n100_final_cold | win |
| 8 | `trace.vs_strace` | Read-set tracing, ESLint run: eBPF vs strace | 96.08 | 41.81 | s | 2.30x less | lost events 0; read-set: see trace.reads | win |
| 9 | `sub.clone` | New isolated machine: microVM clone vs boat fork | 8,602 | 12.35 | ms | 696.52x less | same exit; clock and kernel RNG reset per job | win |
| 10 | `mesh.first_contact` | Warm template on a fresh machine: remote fork vs boat fork | 17,000 | 93 | ms | 182.80x less | - | win |
| 11 | `gen.v3_sessions` | pydantic, 10 sessions, coverage-selected test files | 1,727.86 | 435.56 | s tool-wait | 3.97x less | 40/40 test verdicts, 80/80 typecheck+lint outputs | win |
| 12 | `res.w2_full_source_edit` | Full suite, edit to a late-read source file, resume | 331.2 | 10.58 | s | 31.30x less | 3/3 equal | win |

Full text, result file and commands:

- `warm.vitest_cov`: 'pnpm test:app' after an edit, served by warm Vitest running only the test files whose v8 coverage touches the edit (183 cases: 123 injected bugs + 60 recorded agent states; files run p50 2, max 116 of 161) vs a cold full run, 16 vCPU. Result file: `warm/results/tests-verify-wave2-summary.json`. Rerun from raw data: `bash claims/run.sh warm.vitest_cov`. Measure again: `python3 warm/vverify.py <cases_dir> <cold_dir> warm/results/tests-verify-wave2.jsonl   # testd vs cold full run (warm/coldrun.py) on xlarge; summary -> warm/results/tests-verify-wave2-summary.json`.
- `warm.tsc_body`: pnpm test:typecheck after an edit: warm in-process tsc driver (program kept in memory) vs cold tsc, median of 40 edits (16 vCPU). Result file: `warm/results/verify-tc-proc-xlarge.jsonl`. Rerun from raw data: `bash claims/run.sh warm.tsc_body`. Measure again: `warm/verify.py on an xlarge (40 body edits, cold vs warm) -> warm/results/verify-tc-proc-xlarge.jsonl`.
- `rw.lint_first_call`: pnpm test:code after an edit, FIRST call on that state: keel-lint (certificates per file + import-graph proof for import/no-cycle, warm ESLint only on dirty files) vs real ESLint, median of 307 mutants. Result file: `rewrite/results/oracle-v3-summary.json`. Rerun from raw data: `bash claims/run.sh rw.lint_first_call`. Measure again: `on a keel-base sandbox: bash rewrite/oracle.sh 520 12 1 && python3 rewrite/oracle_summary.py rewrite/results/oracle3`.
- `native.tsgo`: Typecheck with tsgo (TypeScript 7 native) instead of tsc, cold, default 4 vCPU sandbox, wall s median of 3 (CPU 21.4 -> 8.13 CPU-s). Answered only when a safety rule on tsgo's output allows: 708 of 865 oracle cases (mutants, generated type-breaking edits, recorded agent states). Result file: `native/results/summary.json`. Rerun from raw data: `bash claims/run.sh native.tsgo`. Measure again: `bash native/bench_cold.sh   # on a default keel-base sandbox; python3 native/summarize.py -> native/results/summary.json; oracle: python3 native/eval_rule.py native/results/oracle-*.jsonl`.
- `memo.micro_w3_20`: race micro, 10 real agent sessions (210 calls) on the final fleet (20 x large, build 13:53: warm testd for every test shape incl. cd/CI/bare pnpm test, warm tsc + tsgo hedge, rw eslint shim, config guard, isolation) vs the recorded baseline (10 sandboxes), memo emptied first. Result file: `race/results/micro-20261203T135355Z/table.md`. Rerun from raw data: `bash claims/run.sh memo.micro_w3_20`. Measure again: `KEEL_MEMO=cold KEEL_URL=$(cat memo/url) KEEL_MACHINES=large:20 bash race/micro.sh s016,s001,s008,s502,s012,s003,s002,s504,s006,s004`.
- `race.n100_final_cold`: FINAL N=100 keel side, memo emptied first (cold), real fleet large:20, replayer in race-demo over direct IPv6, baseline = 20261203T121503Z: 1638 like-for-like tool calls, tool-wait summed (server-side ms both sides); 20 x large vs 100 x default (one per agent); sessions finished baseline 100/100, keel 100/100. Result file: `race/results/20261203T140102Z-keelrerun/table.md`. Rerun from raw data: `bash claims/run.sh race.n100_final_cold`. Measure again: `python3 race/report.py race/results/20261203T140102Z-keelrerun --keel-machines $(cat race/results/20261203T140102Z-keelrerun/keel-machines.txt)`.
- `race.n100_final_cold_cpu`: FINAL N=100 keel side, memo emptied first (cold), real fleet large:20, replayer in race-demo over direct IPv6, baseline = 20261203T121503Z: CPU seconds of the tool processes (rusage), work keel removed minus work it added. Result file: `race/results/20261203T140102Z-keelrerun/table.md`. Rerun from raw data: `bash claims/run.sh race.n100_final_cold_cpu`. Measure again: `python3 race/report.py race/results/20261203T140102Z-keelrerun --keel-machines $(cat race/results/20261203T140102Z-keelrerun/keel-machines.txt)`.
- `trace.vs_strace`: Read-set tracing of a full ESLint run (pnpm test:code): eBPF keel-trace vs strace -f --seccomp-bpf (what memo used), wall s, median of 3 vs 1 runs on sb1. Result file: `trace/results/sb1/speed.jsonl`. Rerun from raw data: `bash claims/run.sh trace.vs_strace`. Measure again: `cd ~/trace && python3 bench.py speed git-status,grep,prettier,vitest-one,tsc,eslint 5 plain,keel,strace   # on a trace- sandbox -> trace/results/<host>/speed.jsonl`.
- `sub.clone`: A fresh isolated machine that runs 'true': Firecracker memory clone inside a Boat sandbox vs boat fork --wait (2 forks, median). Result file: `substrate/results/report-latest.md`. Rerun from raw data: `bash claims/run.sh sub.clone`. Measure again: `bash substrate/bench.sh <sub-dev sandbox id>   # tables -> substrate/results/report-latest.md`.
- `mesh.first_contact`: First result ('true') from a warm microVM template on a machine that has nothing yet (B, 2.2 ms): remote fork (pages on demand over IPv6 + working-set prefetch) vs boat fork of the template machine + restart celld + first clone. Result file: `mesh/results/RESULTS.md`. Rerun from raw data: `bash claims/run.sh mesh.first_contact`. Measure again: `python3 mesh/remote_fork.py run ...   # on a target sandbox; see mesh/demo.sh and mesh/results/final-first-contact.txt`.
- `gen.v3_sessions`: pydantic, 10 agent sessions: coverage-per-test-file selection (generic core 96 lines + pytest plugin 54 lines), misses in ONE pytest run, vs one cold sandbox per session (tool-wait sum). Result file: `gen/results/v3/keel.json`. Rerun from raw data: `bash claims/run.sh gen.v3_sessions`. Measure again: `see gen/results/v3/README`.
- `res.w2_full_source_edit`: FULL vitest suite (161 files, pnpm test:app --watch=false, 2-vCPU microVM) after a syntax error in a SOURCE file that is first read late (excalidraw-app/data/firebaseSDK.ts, reusable 0.993): resumed from checkpoint 63/63 vs a QUIET cold run (331.2 s; the cold run of this pair, next to 5 other VMs, took 446.5 s). Two more late source files: 211.2 vs 446.2 s, 221.1 vs 445.6 s (same load). Such files are rare: 658 of 985 source files give zero gain. Result file: `resume/out/w2/ver-vtfull-p-src.txt`. Rerun from raw data: `bash claims/run.sh res.w2_full_source_edit`. Measure again: `boat exec bx_p3bfq8sn -- "cd ~/res && python3 src/verify.py vtfull-p --par 3 --min-fraction 0.2 --tag=-src --src-kind syntaxerror --files /home/user/excalidraw/excalidraw-app/data/firebaseSDK.ts,/home/user/excalidraw/excalidraw-app/collab/Portal.tsx,/home/user/excalidraw/excalidraw-app/data/localStorage.ts"`.

## 6 loss rows

Where keel loses (same text as README.md):

- Edits to code that many tests import: coverage selects many test files, and on the slowest 5% of edits that is slower than one cold run: 39,324 -> 101,790 ms p95 (`warm.vitest_cov_p95`).
- Config edits: the first call under a new config is the real command (tsgo may answer first when its rule allows); only later calls are served warm with the new settings: 13.71 -> 10.98 s wall median (`cfgtc.first_call`).
- Cold whole suites on a small shared fleet queue: 100 agents on 48 vCPU against 400: 28,714.7 -> 70,590.6 s tool-wait (sum) (`race.n100_6large`).
- Paying for a whole fleet, idle time included: 20 large machines for 100 agents cost more than 100 default sandboxes at list price (priced per use, keel costs less: `race.final_cost_per_use`): 0.4757 -> 0.5497 $ per run (`race.n100_final_cold_cost`).
- A microVM clone per call pays copy-on-write page faults under nested paging, against a plain process: 15.35 -> 97.88 ms (node -e 1) (`sub.clone_vs_process`).
- A memo of whole commands alone: agents rarely repeat a heavy call on the same files: 117,335 -> 110,130 s heavy tool time (`wl.memo_ceiling`).

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `warm.vitest_cov_p95` | Same, slowest 5% of edits | 39,324 | 101,790 | ms p95 | 2.59x more | see warm.vitest_cov | loss |
| 2 | `race.n100_6large` | End to end, 100 agents, keel on 6 large | 28,714.7 | 70,590.6 | s tool-wait (sum) | 2.46x more | 1084/1329 normalised-identical; 1169/1329 after fs metadata; 55 verdict or unexplained | loss |
| 3 | `race.n100_final_cold_cost` | FINAL: same, $ per run | 0.4757 | 0.5497 | $ per run | 1.16x more | see race.n100_final_cold | loss |
| 4 | `sub.clone_vs_process` | Isolation price: clone vs plain process (node -e 1) | 15.35 | 97.88 | ms (node -e 1) | 6.37x more | same output | loss |
| 5 | `wl.memo_ceiling` | Heavy tool time a memo of whole commands could remove | 117,335 | 110,130 | s heavy tool time | 1.06x less | - | loss (memo alone) |
| 6 | `live.r1.tool_wait` | Live r1 (wave 2, 6 large): tool-wait | 3,679 | 7,302.7 | s tool-wait (sum) | 1.98x more | solved by cold recheck: plain 10/10, keel 6/10 | loss |

Full text, result file and commands:

- `warm.vitest_cov_p95`: Same 183 cases, slowest 5%: an edit that coverage links to many test files (p95 87 files) runs them on 2 warm workers, slower than a cold full run on 16 vCPU. Result file: `warm/results/tests-verify-wave2-summary.json`. Rerun from raw data: `bash claims/run.sh warm.vitest_cov_p95`. Measure again: `python3 warm/vverify.py <cases_dir> <cold_dir> warm/results/tests-verify-wave2.jsonl   # testd vs cold full run (warm/coldrun.py) on xlarge; summary -> warm/results/tests-verify-wave2-summary.json`.
- `race.n100_6large`: N=100, keel on 6 large (48 vCPU), memo emptied first, 25-min deadline: 1329 like-for-like tool calls, tool-wait summed (server-side ms both sides); 6 x large vs 100 x default (one per agent); sessions finished baseline 100/100, keel 54/100; keel 27 of 1422 calls ERRORED (excluded from like-for-like, so this row covers less work). Result file: `race/results/20261203T121503Z/table.md`. Rerun from raw data: `bash claims/run.sh race.n100_6large`. Measure again: `python3 race/report.py race/results/20261203T121503Z --keel-machines $(cat race/results/20261203T121503Z/keel-machines.txt)`.
- `race.n100_final_cold_cost`: FINAL N=100 keel side, memo emptied first (cold), real fleet large:20, replayer in race-demo over direct IPv6, baseline = 20261203T121503Z: Boat list-price $ of the whole run with recorded think time, 100 x default (one per agent) vs 20 x large. Result file: `race/results/20261203T140102Z-keelrerun/table.md`. Rerun from raw data: `bash claims/run.sh race.n100_final_cold_cost`. Measure again: `python3 race/report.py race/results/20261203T140102Z-keelrerun --keel-machines $(cat race/results/20261203T140102Z-keelrerun/keel-machines.txt)`.
- `sub.clone_vs_process`: Price of isolation per call vs a plain process on the same sandbox (true: 0.35 -> 12.35 ms; node -e 1: 15.35 -> 97.88 ms; tsc --version: 55.1 -> 283.66 ms): every first write to a guest page is a copy-on-write fault under nested paging. Result file: `substrate/results/report-latest.md`. Rerun from raw data: `bash claims/run.sh sub.clone_vs_process`. Measure again: `bash substrate/bench.sh <sub-dev sandbox id>`.
- `wl.memo_ceiling`: Recorded agents rarely repeat a heavy call on the same state: exact repeats 2 call / 85 s (0%); same invocation, pipes stripped: 136 calls / 7205 s (6%). Upper bound of a pure memo: heavy time before vs after. Result file: `workload/summary.md`. Rerun from raw data: `bash claims/run.sh wl.memo_ceiling`. Measure again: `python3 workload/summary.py   # rewrites workload/summary.md from workload/traces`.
- `live.r1.tool_wait`: LIVE agents, time the agent waits on Bash calls (client side, incl. keel-shell plumbing), sum (10 live Claude Code agents per arm, Haiku, same prompt + mutants, runs r1; plain = one default sandbox per agent, keel = shared keeld fleet). Result file: `live/runs/r1/summary.json`. Rerun from raw data: `bash claims/run.sh live.r1.tool_wait`. Measure again: `python3 live/race.py run --run <new> --mutants <same 10>; python3 live/report.py r1`.

## Demo pair (live/demo/card.json, same text as README.md)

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

## End-to-end races in time order (full text and commands: claims/table.md)

### 10 recorded agent sessions, keel on 1 xlarge, no handlers yet (10:33)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `race.n10_xlarge` | End to end, 10 agents, keel on 1 xlarge, no handlers | 2,257 | 11,165.7 | s tool-wait (sum) | 4.95x more | 80/106 normalised-identical; 95/106 after fs metadata; 4 verdict or unexplained | loss |
| 2 | `race.n10_xlarge_cpu` | CPU-s of tool processes, that run | 13,366.5 | 11,539.3 | CPU-s | 1.16x less | see race.n10_xlarge | win |
| 3 | `race.n10_xlarge_cost` | Cost of that run (Boat list price) | 0.0513 | 0.0709 | $ per run | 1.38x more | see race.n10_xlarge | loss |

### 10 recorded sessions, all handlers, keel on 6 large (11:58)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `race.n10_clean` | End to end, 10 agents, keel on 6 large, all handlers | 4,561.5 | 4,608.4 | s tool-wait (sum) | 1.01x more | 173/210 normalised-identical; 196/210 after fs metadata; 3 verdict or unexplained | even |
| 2 | `race.n10_clean_cpu` | CPU-s of tool processes, that run | 13,366.5 | 10,320.1 | CPU-s | 1.29x less | see race.n10_clean | win |
| 3 | `race.n10_clean_cost` | Cost of that run | 0.0513 | 0.0955 | $ per run | 1.86x more | see race.n10_clean | loss |

### 100 recorded sessions, keel on 6 large (12:15)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `race.n100_6large` | End to end, 100 agents, keel on 6 large | 28,714.7 | 70,590.6 | s tool-wait (sum) | 2.46x more | 1084/1329 normalised-identical; 1169/1329 after fs metadata; 55 verdict or unexplained | loss |
| 2 | `race.n100_6large_cpu` | CPU-s of tool processes, that run | 124,285.3 | 42,061.9 | CPU-s | 2.96x less | see race.n100_6large | win |
| 3 | `race.n100_6large_cost` | Cost of that run (keel finished 54/100 sessions) | 0.4757 | 0.1861 | $ per run | 2.56x less | see race.n100_6large | win |

### 10 live Claude Code agents (Haiku), plain sandbox each vs keel on 6 large (12:46)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `live.r1.tool_wait` | Live r1 (wave 2, 6 large): tool-wait | 3,679 | 7,302.7 | s tool-wait (sum) | 1.98x more | solved by cold recheck: plain 10/10, keel 6/10 | loss |
| 2 | `live.r1.wall` | Live r1 (wave 2, 6 large): wall, sum | 4,160.4 | 7,803.1 | s wall (sum) | 1.88x more | solved by cold recheck: plain 10/10, keel 6/10 | loss |
| 3 | `live.r1.solve_rate` | Live r1 (wave 2, 6 large): bugs solved | 10 | 6 | agents solved | - | solved by cold recheck: plain 10/10, keel 6/10 | info |
| 4 | `live.r1.cost` | Live r1 (wave 2, 6 large): $ per run | 0.0416 | 0.1082 | $ per run | 2.60x more | solved by cold recheck: plain 10/10, keel 6/10 | loss |

### 10 recorded sessions, wave-3 build, keel on 14 large (12:56)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `race.n10_14large` | End to end, 10 agents, keel on 14 large, wave-3 build | 4,561.5 | 1,900.9 | s tool-wait (sum) | 2.40x less | 177/210 normalised-identical; 200/210 after fs metadata; 1 verdict or unexplained | unverified |

### 10 live Claude Code agents (Haiku, 5 bugs x 2), wave-3 keel on 14 large (13:18)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `live.s1.wall` | Live s1 (wave 3, 14 large): wall, sum | 4,592.4 | 3,429.2 | s wall (sum) | 1.34x less | solved by cold recheck: plain 10/10, keel 9/10 | win |
| 2 | `live.s1.wall_median` | Live s1 (wave 3, 14 large): wall, median | 486.5 | 301.4 | s wall (median) | 1.61x less | solved by cold recheck: plain 10/10, keel 9/10 | win |
| 3 | `live.s1.tool_wait` | Live s1 (wave 3, 14 large): tool-wait | 4,200.1 | 3,052.2 | s tool-wait (sum) | 1.38x less | solved by cold recheck: plain 10/10, keel 9/10 | win |
| 4 | `live.s1.solve_rate` | Live s1 (wave 3, 14 large): bugs solved | 10 | 9 | agents solved | - | solved by cold recheck: plain 10/10, keel 9/10 | info |
| 5 | `live.s1.cost` | Live s1 (wave 3, 14 large): $ per run | 0.0459 | 0.1681 | $ per run | 3.66x more | solved by cold recheck: plain 10/10, keel 9/10 | loss |

### Demo pair (live/demo/card.json): two Claude Code terminals, 3-ticket queue

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `live.pair5.time` | Demo pair5: time to done | 814.2 | 70.1 | s | 11.62x less | solved by cold recheck on a plain sandbox: plain True, keel True | win |
| 2 | `live.pair5.tool_wait` | Demo pair5: tool-wait | 711.2 | 22.9 | s | 31.06x less | solved by cold recheck on a plain sandbox: plain True, keel True | win |
| 3 | `live.pair5.machine_seconds` | Demo pair5: machine-seconds | 814.2 | 16.6 | machine-s | 49.05x less | solved by cold recheck on a plain sandbox: plain True, keel True | win |
| 4 | `live.pair5.cost_whole` | Demo pair5: $, keel priced as the whole machine | 0.0081 | 0.0014 | $ | 5.80x less | solved by cold recheck on a plain sandbox: plain True, keel True | win |
| 5 | `live.pair5.cost_per_use` | Demo pair5: $, keel priced per use | 0.0081 | 0.0003 | $ | 24.52x less | solved by cold recheck on a plain sandbox: plain True, keel True | win |

### 10 recorded sessions, final fleet, keel on 20 large (13:54)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `memo.micro_w3_20` | 10 recorded sessions, final fleet (20 large) | 4,561.5 | 1,254.4 | s tool-wait | 3.64x less | 195/210 after fs metadata; 4 full-suite calls with the same Tests summary line but other failing-test names (LOSS); other 124 calls +123 s (one queued loop) | unverified |

### FINAL: 100 recorded sessions, keel side rerun on the final fleet (20 large, by 15:00)

| # | claim id | what | baseline | keel | unit | keel took | outputs equal | verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `race.n100_final_cold` | FINAL: 100 agents, keel on 20 large, memo emptied first | 43,173 | 30,249.9 | s tool-wait (sum) | 1.43x less | 1344/1638 normalised-identical; 1441/1638 after fs metadata; 82 verdict or unexplained | unverified |
| 2 | `race.n100_final_cold_cpu` | FINAL: same, CPU-s | 124,285.3 | 41,820.9 | CPU-s | 2.97x less | see race.n100_final_cold | win |
| 3 | `race.n100_final_cold_cost` | FINAL: same, $ per run | 0.4757 | 0.5497 | $ per run | 1.16x more | see race.n100_final_cold | loss |

## What we would ask Boat for (same text as README.md)

1. **A fork that carries memory.** boat fork copies the disk: a fresh machine that runs true takes 8,602 ms by boat fork and 12.35 ms as a memory clone inside a sandbox (`sub.clone`). Inside a sandbox every clone pays nested paging: its first write to a 4 KiB page costs 21.9x the host's own write on Boat and 3.80x on bare metal, 5.76x more (`sub.native_touch_overhead`, `sub.native_first_touch`). The platform could do this natively.
2. **Fork from the live disk.** boat fork starts from the sandbox's latest snapshot (boat docs, llms-full.txt line 10375), so a template written after that snapshot is not on the fork. Moving a warm template by boat fork + celld restart + first clone took 17,000 ms; pulling its pages over IPv6 took 93 ms (`mesh.first_contact`).
3. **Snapshots that restore on every CPU model.** A template snapshotted on EPYC fam 26 model 2 (flags la57, pcid) does not restore on model 68: Failed to set KVM vcpu sregs: Invalid argument. Booting the template guest with no5lvl nopcid fixes it: benchp and wtscp restore on both models (every remote run in this file is model 2 -> model 68; the boat fork target is model 2). (`mesh.cpu_model`; celld now boots every template with these args: substrate/results/cross-host-restore-20261203T1236.json).
4. **A cheaper exec transport.** boat exec of `true` from our box: 100.2 ms p50; keel's own client between two sandboxes over direct IPv6: 24.0 ms p50 (`memo.transport`).
5. **Sandboxes of one user reachable from each other by default.** Every keel service needed `sudo ufw allow <port>/tcp` on its sandbox before another sandbox could call it (memo/deploy.sh, mesh/publish.sh, burst/setup-worker.sh). A setup step, not a measurement: no claim id.
