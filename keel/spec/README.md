# spec/ — branch prediction for tool calls (keel-spec)

An agent's tool-wait can be cut if the computer starts the call before the agent asks. keel-spec is a transparent HTTP proxy
in front of any keeld URL that predicts the next tool invocations of each session, runs them early at low priority in a shadow
session with the same workspace state, and splices the result into the agent's real command when it arrives.

Files
- specmodel.py   segment parser (tool invocations inside agent shell text), spelling/frame equivalences, predictor, leave-one-out
                 accuracy, trace-driven simulator. `python3 spec/specmodel.py loo` -> results/loo.json
- keelspec.py    the proxy. POST /write {session, delta, event}; /nospec/* = pass-through control; GET /spec/stats, /spec/log
- keeld_patch.py 3 insertions into memo/keeld.py: "-spec" sessions at nice 15 on their own slots, POST /cancel, POST /promote
- deploy.sh      `bash spec/deploy.sh <sandbox-id>`: patched keeld :8780 + proxy :8781 on a keel-base sandbox (keeld_base.py = frozen memo/keeld.py)
- mk_replay.py   race/replay/replay.py + --notify-writes -> replay_w.py; replay-notify-writes.patch is the same change for race
- run_ab.sh, run_solo.sh, report.py   the A/B measurement (two identical machines, same sessions, recorded think time)
- smoke.py       `python3 spec/smoke.py $(cat spec/url-a)`: equivalence of spellings, serve/join, taint + fingerprint

How a call is served
1. The real command, e.g. `timeout 600 pnpm test:app --watch=false 2>&1 | grep -E "FAIL|Tests " | head; echo rc=$?`, is parsed into
   segments. A segment = one tool launch (vitest, tsc, eslint, prettier or the pnpm scripts test:app / test:typecheck / test:code / test:other)
   with plain arguments. Its key = canonical spelling + merged-or-not (`2>&1` right after it).
   - Spelling: npx | pnpm exec | pnpm | node_modules/.bin, and vitest run | --run | --watch=false, are one key (outputs checked equal).
   - Frame: `pnpm test:app ARGS` = `vitest ARGS` inside pnpm's frame (`$ vitest ARGS\n` first on stderr, `[ELIFECYCLE] Command failed
     with exit code N.\n` last on stdout when N != 0); the proxy re-adds the frame around the direct tool's bytes.
   - Not servable (runs for real): env prefix, cd, output-file / --fix / -u arguments, a workspace write earlier in the same command.
2. If a speculation for (session, sha256(delta), key) is finished, or still running (then: wait for it, promoted to normal priority),
   the segment is replaced by a stub: `sh -c 'printf %s "$0" | base64 -d | gunzip; exit N' <bytes>`. The rest of the agent's command
   (pipes, redirects to its private /tmp, echo $?, PIPESTATUS) runs for real in the real session on keeld.
3. After every /write and every tool call the predictor proposes keys; those with p >= SPEC_THETA start in shadow sessions
   `<session>-spec<lane>` (2 lanes per session; machine-wide 2 speculative runs, 1 whole-suite run).
4. Cancel: a state change kills every speculation of the old state (POST /cancel = SIGKILL of the process group). A whole-suite
   speculation that nobody joined is killed machine-wide when a real whole-suite call of another form is still running after 3 s (two
   suites side by side make wall-clock test timeouts fire); no whole-suite speculation starts while a real one is in flight.
   A speculation still queued when its real call arrives is dropped. Cheap tools (tsc, eslint, prettier) are never cancelled on a miss.
5. Policy: SPEC_THETA (fixed threshold, default 0.6) or SPEC_EV_R=R (cost-aware: speculate key k in context c only when
   p >= C_k / (C_k + W_ck * R); C = CPU-s of the tool, W = min(typical lead in that context, tool duration), R = CPU-s one wait-second
   is worth; 4 at Boat list prices). `python3 spec/breakeven.py` prints the measured table.

Predictor
Contexts: session start, after a write, after a tool call (by tool), x number of writes so far (0/1/2+). Candidates: the session's own
last and second-last invocation per tool ("run that test again") and the 10 globally most common keys. p = how often, in the training
sessions, that candidate was used before the next workspace change. No learning at serve time, no model call: a table lookup.

Soundness
- Key = hash of the session delta; the shadow session gets exactly that delta. A result is never served across states.
- keeld sessions also contain what commands wrote themselves (debug test files, sed -i). The proxy cannot see that, so any real
  command that may write the workspace taints the session: nothing is served or speculated until
  `git status --porcelain -uall; git diff HEAD; sha256 of untracked files` is equal in the real session and in a fresh session with base+delta.
- Tool writes are not carried from the shadow to the real session (vitest's results.json, tsbuildinfo). Arguments that make a tool
  write sources (-u, --update, --fix, --write) are never servable.
- Launch equivalences are checked on the sandbox by smoke.py, and every A/B round compares each served call with the control arm.

Where it loses (see status/spec.md for the measured numbers; tables: results/ab-*.json, results/breakeven.json, results/loo.json)
- Contention: 4 sessions on one 8-vCPU machine, each arm once on each host: tool-wait +15.3%, machine CPU +33%. Solo sessions: -15.2%
  tool-wait for +0.6% CPU (7 held-out sessions). Speculation needs idle cores; there is no load gate yet.
- Lead time: these recorded agents think 1-4 s between calls, a full test run takes 60-170 s. Starting 2 s early saves 2 s. The gain
  comes from chains (after a write: typecheck, tests, lint asked one after another; the proxy runs them side by side).
- No spare cores, no gain: a whole-suite vitest run uses ~6.7 of 8 vCPU. A second one beside it slows both.
- A miss is not free even when cancelled: the first version (exact spelling only) ran a full suite beside the real one: +79% CPU, tool-wait +18%.
- Under contention (4 sessions on 8 vCPU) a speculated suite that ran beside another suite came back with 8 load-induced test failures
  and was served (r1, s051 call 5: "8 failed | 153 passed" vs "161 passed" in the control). v4 gates whole-suite speculation machine-wide;
  a joined suite can still overlap another session's real suite. The same failure exists without speculation whenever two sessions test at once.
- Versions measured: v1 exact+spelling keys, theta 0.4 (solo*, r1) | v2 + pnpm frames, cancel on miss (v2solo*) | v3 late cancel,
  tsc speculated as pnpm test:typecheck (v3solo*) | v4 machine-wide whole-suite gate (r2).

Wave 3 (v5): cheap tools + load gate, measured on one host per round
- deploy3.sh <id>   keeld (memo's 12:46 keeld frozen as keeld_base3.py + keeld_patch.py) + memo/warm-local.sh (warm tsc) + warm's testd
                    (coverage-selected tests on 2 warm Vitest workers x 3 forks; stack3.sh adds POST /reset to clear its memo between arms)
                    + keel-spec with SPEC_EV_R=4, SPEC_DUR_MS (tool costs on this computer; replaced by the running median of its own runs).
- Load gate (keelspec.py): a speculation starts only when the machine has the idle cores its tool needs (SPEC_NEED, /proc/stat over the
  last 0.5 s, cores reserved for 1 s after a start); otherwise it is dropped, not queued. No speculative test run of any kind while a real,
  unserved test call is in flight (SPEC_TEST_EXCL=1); unjoined ones are cancelled 1 s after such a call starts (SPEC_LATE_S).
  Test workers never outnumber cores: every test, real or speculative, goes through testd's worker queue (6 forks on 8 vCPU).
- run_ab3.sh ROUND TRACES ID URL sn|ns   both arms one after the other on the SAME host, order alternating between rounds; keeld memo,
  sessions and testd memo are reset before each arm. report.py ROUND... (table), served3.py ROUND... (per-call buckets).
- What the numbers mean: part of the gain is prediction (a result that is ready when the agent asks), part is routing: keeld sends ONE tool
  launch per command to a handler and runs compound commands (tsc; eslint; vitest > /tmp/x) cold, while the proxy splices every predicted
  launch. served3.py separates the two by what the control arm did (warm handler / cold).
