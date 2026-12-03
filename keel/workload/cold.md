# Cold wall times on the base commit (548eff0c), Boat sandbox default type (4 vCPU / 8 GB)

Sandbox: wl-cold (bx_8qdr46r7), built with workload/setup-box.sh (same steps as keel-base: clone, checkout, pnpm 11.28.12, `pnpm install --frozen-lockfile`; node v24.22.1).
Page cache dropped before every run. Repro: `boat scp workload/cold.sh <id>:/home/user/ && boat exec <id> --timeout 3000 -- bash -lc 'bash ~/cold.sh 2'`

| call | run 1 (s) | run 2 (s) | exit |
|---|---|---|---|
| pnpm test:typecheck (tsc) | 14.65 | 14.83 | 0 |
| pnpm test:app --watch=false (vitest, 161 files, 3018 tests, 47 skipped) | 165.07 | 167.74 | 0 |
| pnpm test:code (eslint) | 59.75 | 53.23 | 0 |
| pnpm test:other (prettier --list-different) | 3.59 | 3.71 | 0 |
| pnpm install --frozen-lockfile, node_modules present (no-op) | 0.85 | 0.88 | 0 |
| pnpm install --frozen-lockfile, node_modules deleted, warm store (relink) | 5.55 | 4.96 | 0 |

test:app runs carried `--reporter=default --reporter=json` (to list failures); the JSON reporter adds little.
For comparison on xlarge (16 vCPU, wl-mine): tsc 10.05 s, full vitest 31.97 s (3018 tests, 0 failed).

Flaky tests on the base commit: none seen in 3 full runs (2 on 4 vCPU, 1 on 16 vCPU): 2970 passed, 0 failed, 47 skipped every time.
eslint prints a harmless jsx-ast-utils "MetaProperty" warning to stderr twice; exit is 0. normalize.py keeps it (it is deterministic).

## Determinism after normalize.py
Run 1 vs run 2 of each call above, `python3 workload/normalize.py <tool> < log`: identical for typecheck, test:app (168 lines; first line differs only by my --outputFile name), test:code, test:other, both installs.
What normalize had to remove to get there (all observed in these runs): vitest console blocks in worker order, and history.test.tsx "image insertion" logging an Image cache error in one run only; "slow test" lines that appear only when a test crosses the time threshold; core-js postinstall chatter on relink.
Repro: logs are ~/cold/<call>.<run>.log on the sandbox after cold.sh.
