# workload/oracle: coverage map + selection-soundness oracle (base commit 548eff0c3dedbee7a1839f66940098e65d9446a2)

## 1. Per-test-file statement coverage: oracle/coverage/covmap.jsonl.gz
- One JSON line per test file (161 lines, all vitest test files of the base commit), keys sorted:
  `{"test": "packages/element/tests/binding.test.tsx", "exit": 0, "files": {"packages/element/src/binding.ts": [[12, 40], [55, 55], ...], ...}}`
- `test`: repo-relative test file path (same spelling as `vitest run <file>`). `exit`: exit code of that file run alone (all 0 at base).
- `files`: repo-relative source path -> sorted, merged, 1-based inclusive line ranges = lines of every statement that ran >= 1 time
  while this test file ran alone (v8 coverage, istanbul statement map). Only sources under `packages/**` are instrumented
  (`--coverage.include=packages/**`); excalidraw-app/ sources are NOT in the map (all 123 mutants are under packages/).
  Files only imported for types or never executed are absent; a file whose module top level ran shows those lines.
- Size 1.8 MB gz; 52,219 (test, source) pairs over 488 source files.
- Sanity check done: for all 123 mutants, every test file that fails on the mutant covers the mutated line (0 misses).
- Built by `workload/mine/covmap.sh` (each test file alone: `pnpm vitest run <file> --pool=forks --maxWorkers=1 --coverage.enabled
  --coverage.provider=v8 --coverage.reporter=json --coverage.include="packages/**" --coverage.all=false`, 14 files in parallel) then
  `workload/mine/covexport.py out.jsonl.gz` (22 s). Took 122 s wall on a 16-vCPU Boat sandbox (xlarge) for all 161 files.
- Rebuild for a new base commit: on a fresh sandbox `bash workload/setup-box.sh` (edit the commit in it), write the base vitest json
  (`cd ~/excalidraw && pnpm vitest run --reporter=json --outputFile=/tmp/base.json`, covmap.sh reads the test file list from it),
  `P=14 bash workload/mine/covmap.sh`, `python3 workload/mine/covexport.py covmap.jsonl.gz`. ~3 min on xlarge, ~10 min on 4 vCPU.
- Caveat: coverage is per base commit. After an edit, lines move; map edited line numbers back to base lines (diff hunks) or treat
  any changed file as "covered by every test that covers any line of it" (file-level) for soundness.

## 1b. excalidraw-app/ coverage (12:43): oracle/coverage/covmap-app.jsonl.gz and covmap-all.jsonl.gz
- covmap-app.jsonl.gz: same format, same 161 test files, sources under `excalidraw-app/**` only (`--coverage.include="excalidraw-app/**"`).
  covmap-all.jsonl.gz = per test file, packages/** map + excalidraw-app/** map merged (disjoint keys) -> one map for the whole repo.
- 38 of 42 excalidraw-app sources (.ts/.tsx, not tests/.d.ts) are executed by some test file. Never executed by any test:
  data/firebaseSDK.ts, index.tsx, sentry.ts, share/qrcode.chunk.ts (a change there changes no vitest result; tsc/eslint still see it).
- 88 test files touch excalidraw-app, 87 of them ONLY app_constants.ts (packages/excalidraw/tests/test-utils.ts imports
  STORAGE_KEYS from it). Real app coverage comes from 5 files: excalidraw-app/tests/collab.test.tsx (37 sources, renders App),
  LanguageList (5), firebase (3), appRoutes (1), MobileMenu (1). collab.test vi.mock()s data/firebase.ts, so the real firebase.ts lines
  are covered only by firebase.test.ts (coverage reflects what actually ran; a mocked module is not a dependency of that test).
- Built by `bash workload/mine/covmap-app.sh` on wl-w3a (hardlinked copy of ~/excalidraw, 6 files in parallel at nice 15, ~5 min while
  5 agents recorded on the same box), then `COV=~/cov-app COVROOT=/home/user/covapp-ws/excalidraw/ python3 workload/mine/covexport.py
  covmap-app.jsonl.gz`. All 161 exits 0.

## 2. Ground truth: which test files' results change (oracle/mutants/<mid>.json, oracle/fixes/<sid>.json)
- For every mutant (123) and every recorded agent session's final state (fix delta), a cold full run
  `CI=true pnpm vitest run --reporter=json` on the base commit with that change applied, compared with a full base run, per test file.
- Record: `{"id", "kind": "mutant"|"fix", "changed_files": [repo paths the change touches], "identical_to_base": bool,
  "changed_test_files": [test files whose result differs from base], "detail": {test file: {"file_status": [base, run],
  "tests_changed": n, "examples": {fullName: [base status, run status]}}}, "exit", "wall_s", "files_seen", "host"}`.
  A test file "differs" when its file status differs or any test's status (passed/failed/skipped/todo) differs or tests appear/disappear.
- Soundness rule for warm: for change X, the selected set must contain every file in `changed_test_files` of X.
- Fix delta = mutant + the agent's Edit/Write results + shell-side changes (fscap exec.fs) - files equal to base (*.tsbuildinfo dropped);
  `oracle/fixdeltas/<sid>.json` holds it (`{"delta": {path: sha256 blob in workload/blobs | null=deleted}}`). Most agents restore the
  file exactly: then `identical_to_base: true, changed_test_files: []` without a run (base is deterministic: base run twice per host,
  `oracle/base-<host>.json` has `nondeterministic_files`; cold.md: no flaky test in 3 runs).
- Note "changed vs base", not "changed vs the mutant": for a fix, the oracle says which tests still differ from a clean checkout.
  For the edit that turns mutant into fix, union oracle/mutants/<mid> and oracle/fixes/<sid>.
- Built by `workload/oracle.py` (`prep` locally from traces, `run --shard k/n` on 16-vCPU sandboxes, ~35 s per full run),
  driven by `workload/oracle_remote.sh start|pull <id> k/n`. Rerun: delete the json and start again (resumable).

## 3. Results (12:26 UTC; rerun: python3 workload/oracle/check.py)
- 123/123 mutants have an oracle record. Changed test files per mutant: median 1, mean 5.4, max 84 (of 161).
- For all 123: every test file whose result changed covers the mutated line in covmap.jsonl.gz, i.e. line-level coverage selection
  (tests covering any changed base line) would have been sound on every mutant. All miner-recorded failing tests are inside
  changed_test_files (0 misses).
- Fix deltas: every recorded session whose final state equals base gets identical_to_base without a run; the rest ran on wl-o1.
