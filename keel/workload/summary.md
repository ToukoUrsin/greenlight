# Recorded sessions: summary

Regenerate: `python3 workload/summary.py`. Sessions: Claude Code headless (model in each trace meta), prompt as in the task, tools run for real in a local workspace (base + mutant).

- sessions recorded: **247**, solved (mutant's failing tests pass again and tsc passes, rechecked after the session): **234**; of these with the agent looking outside its workspace (LEAK: listed/diffed a pristine checkout or another session): **7**
- exec calls per session: mean 15.9, total 3918
- session wall split (sum over sessions; overlapping parallel calls counted once): tool execs **91%** (111610 s), model (incl. API latency) **9%** (10801 s), read/write/grep tools 0% (40 s)
- heavy calls (test/typecheck/lint/format/install): 1711, 117335 s. Exact repeats (same command line, same workspace state, earlier in the same session): **2** calls, 85 s (0% of heavy time) = what a pure memo on the command line can save. Same tool invocation (pipes/filters/timeouts stripped) on the same state: **136** calls, 7205 s (6%) = what a memo keyed on the invocation can save. Heavy calls made after the agent's first edit: 939 (64153 s, 55%) = calls that need a warm/incremental tool, not a memo.

Caveats (read before quoting a number):
- Tool times are as the agent saw them, with 4 sessions sharing a machine (16-vCPU Boat xlarge sandboxes, or the shared 80-core box), so a full vitest run took 60-120 s here vs 166 s cold alone on 4 vCPU / 32 s alone on 16 vCPU (workload/cold.md). Use the traces for *which* calls happen and in what order; race/ replays them for clean timings.
- "solved" = after the session, the mutant's failing tests (meta.failing_tests) pass against the base commit's snapshots and `pnpm test:typecheck` passes. s001-s004 were checked before the snapshot revert was added. "replay-solved" (when present) = the trace's own writes applied to base+mutant pass the same check (`python3 workload/record.py reverify`).
- LEAK = the agent read or diffed source under a pristine checkout or another session's workspace (it could find the bug by diffing). Those sessions are real but not a fair "find the bug" sample.
- Sessions marked "pre-fix" ran before 10:24 UTC, when workspaces still had pnpm .bin shims pointing at the base checkout: eslint could see two plugin copies and fail, and some agents spent calls debugging that. Later sessions rewrite the shims.
- Wave 2 (wNNN, and vNNN = a second session on mNNN): the agent runs as a separate unix user in /work/ws/<random>/excalidraw on a
  Boat sandbox and cannot read the pristine checkout, the mutants or other sessions (EACCES); every exec has exec.fs. 5 sessions shared
  each 16-vCPU box, so tool times are even more inflated than in wave 1 (a full vitest run often 2-5 min). Wave-2 workspaces carry a
  pnpm workspace-state file pointing at themselves, so pnpm does not relink node_modules on the first call (wave-1 agents paid ~5 s
  for that once). "solved" for wave 2 in GOOD.txt also accepts "final state byte-identical to base" because the post-session recheck
  ran under the same load and can fail on test timeouts (workload/traces/good-check.json has both fields).
- Command shapes are counted per heavy *step*: one Bash call with `tsc; eslint ...` is two steps.

## Exec calls by tool class (normalize.tool_for_cmd)

| tool | calls | calls/session | total s | share of summed exec time | mean s |
|---|---|---|---|---|---|
| other | 2207 | 8.9 | 2419 | 2% | 1.1 |
| test | 1198 | 4.9 | 80103 | 67% | 66.9 |
| typecheck | 341 | 1.4 | 22632 | 19% | 66.4 |
| lint | 151 | 0.6 | 14028 | 12% | 92.9 |
| format | 19 | 0.1 | 562 | 0% | 29.6 |
| install | 2 | 0.0 | 10 | 0% | 5.2 |

## Top commands (by total time)

| command | calls | total s | mean s |
|---|---|---|---|
| `npx vitest` | 584 | 38449 | 65.8 |
| `pnpm test:app` | 195 | 22399 | 114.9 |
| `pnpm test:typecheck` | 188 | 13130 | 69.8 |
| `pnpm exec vitest` | 202 | 11170 | 55.3 |
| `pnpm vitest` | 112 | 6644 | 59.3 |
| `pnpm test:code` | 54 | 6060 | 112.2 |
| `npx eslint` | 54 | 4719 | 87.4 |
| `pnpm test:update` | 31 | 3700 | 119.4 |
| `npx tsc` | 73 | 3271 | 44.8 |
| `pnpm exec eslint` | 25 | 1915 | 76.6 |
| `node_modules/.bin/vitest` | 25 | 1750 | 70.0 |
| `do` | 11 | 924 | 84.0 |
| `pnpm test:all` | 4 | 919 | 229.7 |
| `yarn --version` | 9 | 496 | 55.1 |
| `node_modules/.bin/eslint` | 9 | 477 | 53.0 |

## What agents ask the heavy tools for (command shapes; python3 workload/shapes.py)

Heavy steps in 247 traces: vitest 1306, eslint 366, tsc 336, prettier 252, install 2 (one command line with a && b counts both steps).

### What scope they ask for

| tool | scope | steps | share of tool |
|---|---|---|---|
| vitest | full | 597 | 46% |
| vitest | 1 file | 207 | 16% |
| vitest | 1 file +t | 115 | 9% |
| vitest | 2 files | 111 | 8% |
| vitest | 5+ files | 86 | 7% |
| vitest | 3 files | 71 | 5% |
| vitest | dir | 40 | 3% |
| vitest | 4 files | 35 | 3% |
| vitest | full +u | 33 | 3% |
| vitest | 2 files +u | 2 | 0% |
| vitest | 1 file +u | 2 | 0% |
| vitest | 2 files +t | 2 | 0% |
| vitest | full +t | 2 | 0% |
| vitest | 4 files +t | 1 | 0% |
| vitest | 5+ files +u | 1 | 0% |
| vitest | 1 file +t +u | 1 | 0% |
| eslint | all | 147 | 40% |
| eslint | 1 file | 128 | 35% |
| eslint | 2 files | 68 | 19% |
| eslint | 3 files | 17 | 5% |
| eslint | 4 files | 4 | 1% |
| eslint | 5 files | 1 | 0% |
| eslint | 6 files | 1 | 0% |
| tsc | project | 336 | 100% |
| prettier | 1 file | 217 | 86% |
| prettier | all | 27 | 11% |
| prettier | 2 files | 6 | 2% |
| prettier | 3 files | 1 | 0% |
| prettier | 7 files | 1 | 0% |
| install | frozen | 2 | 100% |

### What the output goes into (first pipe stage)

| tool | output into | steps | share of tool |
|---|---|---|---|
| vitest | sed(ansi) | 558 | 43% |
| vitest | tail | 310 | 24% |
| vitest | grep | 261 | 20% |
| vitest | >file | 166 | 13% |
| vitest | other | 6 | 0% |
| vitest | none | 4 | 0% |
| vitest | head | 1 | 0% |
| eslint | tail | 242 | 66% |
| eslint | >file | 62 | 17% |
| eslint | none | 60 | 16% |
| eslint | head | 2 | 1% |
| tsc | tail | 275 | 82% |
| tsc | >file | 45 | 13% |
| tsc | none | 16 | 5% |
| prettier | none | 196 | 78% |
| prettier | tail | 42 | 17% |
| prettier | >file | 13 | 5% |
| prettier | other | 1 | 0% |
| install | tail | 2 | 100% |

### Top 30 normalised heavy command shapes

| # | shape | steps | summed ms of the calls holding it |
|---|---|---|---|
| 1 | `tsc[project] via pnpm script | tail` | 192 | 14097795 |
| 2 | `prettier[1 file] via npx` | 98 | 5572363 |
| 3 | `vitest[full] via npx | tail` | 83 | 10236882 |
| 4 | `tsc[project] via npx | tail` | 80 | 4201587 |
| 5 | `eslint[all] via pnpm script | tail` | 78 | 10643970 |
| 6 | `prettier[1 file] via pnpm exec` | 63 | 4601772 |
| 7 | `vitest[full] via pnpm script | tail` | 60 | 4231651 |
| 8 | `vitest[1 file] via npx | sed(ansi)` | 59 | 1505916 |
| 9 | `vitest[full] via pnpm script | sed(ansi)` | 53 | 6045212 |
| 10 | `vitest[1 file +t] via npx | sed(ansi)` | 53 | 719333 |
| 11 | `vitest[full] via npx | sed(ansi)` | 52 | 5194047 |
| 12 | `vitest[full] via npx >file` | 47 | 5054974 |
| 13 | `eslint[1 file] via npx | tail` | 45 | 2442053 |
| 14 | `vitest[2 files] via npx | sed(ansi)` | 40 | 961476 |
| 15 | `vitest[1 file] via pnpm exec | sed(ansi)` | 39 | 708348 |
| 16 | `eslint[1 file] via pnpm exec | tail` | 34 | 2219399 |
| 17 | `eslint[all] via pnpm script >file` | 32 | 3716763 |
| 18 | `vitest[5+ files] via npx | sed(ansi)` | 30 | 1380727 |
| 19 | `eslint[1 file] via npx` | 30 | 1480533 |
| 20 | `vitest[full +u] via pnpm script | tail` | 27 | 3482102 |
| 21 | `eslint[2 files] via npx | tail` | 25 | 1513467 |
| 22 | `tsc[project] via pnpm script >file` | 25 | 2308380 |
| 23 | `vitest[full] via pnpm script | grep | other | other | other | other | other | other | head` | 24 | 2816580 |
| 24 | `vitest[full] dot via npx | sed(ansi)` | 20 | 1851602 |
| 25 | `eslint[2 files] via pnpm exec | tail` | 20 | 1152439 |
| 26 | `vitest[1 file] via pnpm <bin> | sed(ansi)` | 20 | 406109 |
| 27 | `vitest[3 files] via npx | sed(ansi)` | 19 | 583196 |
| 28 | `eslint[all] via npx | tail` | 18 | 1567683 |
| 29 | `prettier[1 file] via pnpm <bin>` | 18 | 2167951 |
| 30 | `vitest[1 file] via npx | tail` | 18 | 406883 |

337 distinct shapes in total. Launchers: pnpm script = pnpm test:app/test:typecheck/test:code/test:update; pnpm <bin> = pnpm vitest/tsc.

## Sessions

| session | mutant | file | op | solved | replay-solved | ran on | execs | writes | reads | exec s | think s | wall s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p001 | m001 | packages/excalidraw/components/BraveMeasureTextError.tsx | wrong-constant | False |  | boat isolated | 13 | 1 | 0 | 671.2 | 32.8 | 704.7 |
| p002 | m002 | packages/excalidraw/actions/actionGroup.tsx | eq-flip | True |  | boat isolated | 20 | 1 | 0 | 763.2 | 66.3 | 830.1 |
| p004 | m004 | packages/math/src/vector.ts | off-by-one | True |  | boat isolated | 25 | 1 | 2 | 793.6 | 106.1 | 900.6 |
| p005 | m005 | packages/history/src/storeSnapshot.ts | eq-flip | True |  | boat isolated | 18 | 1 | 1 | 716.0 | 69.2 | 785.9 |
| p006 | m006 | packages/excalidraw/components/TTDDialog/TTDDialog.tsx | eq-flip | True |  | boat isolated | 28 | 1 | 1 | 628.3 | 80.0 | 709.1 |
| p008 | m008 | packages/excalidraw/data/index.ts | eq-flip | True |  | boat isolated | 12 | 1 | 3 | 429.2 | 43.0 | 474.1 |
| p009 | m009 | packages/element/src/positionElementsOnGrid.ts | arith-flip | True |  | boat isolated | 13 | 1 | 0 | 287.6 | 27.5 | 315.9 |
| p012 | m012 | packages/excalidraw/components/Stats/Collapsible.tsx | logic-flip | True |  | boat isolated | 18 | 1 | 0 | 699.8 | 53.4 | 754.6 |
| p014 | m014 | packages/element/src/zindex.ts | arith-flip | True |  | boat isolated | 11 | 1 | 0 | 447.7 | 33.8 | 482.4 |
| p016 | m016 | packages/excalidraw/data/library.ts | math-swap | True |  | boat isolated | 10 | 1 | 0 | 448.7 | 27.9 | 477.6 |
| p018 | m018 | packages/excalidraw/components/App.viewport.ts | rel-boundary | True |  | boat isolated | 10 | 1 | 7 | 444.8 | 41.4 | 487.1 |
| p020 | m020 | packages/excalidraw/components/dropdownMenu/DropdownMenuItemContent.tsx | logic-flip | True |  | boat isolated | 5 | 1 | 2 | 160.6 | 19.5 | 180.9 |
| p501 | m501 | packages/element/src/bucketFill.ts | eq-flip | True |  | boat isolated | 13 | 1 | 0 | 753.4 | 30.2 | 784.3 |
| p502 | m502 | packages/excalidraw/charts/charts.parse.ts | eq-flip | True |  | boat isolated | 13 | 1 | 1 | 775.2 | 33.8 | 809.5 |
| p504 | m504 | packages/math/src/curve.ts | arith-flip | True |  | boat isolated | 18 | 1 | 0 | 792.5 | 45.1 | 838.4 |
| p505 | m505 | packages/math/src/polygon.ts | rel-flip | True |  | boat isolated | 11 | 1 | 1 | 550.5 | 25.5 | 576.9 |
| p508 | m508 | packages/excalidraw/charts/index.ts | eq-flip | True |  | boat isolated | 10 | 1 | 0 | 199.8 | 25.4 | 225.7 |
| p510 | m510 | packages/excalidraw/components/dropdownMenu/DropdownMenuContent.tsx | eq-flip | True |  | boat isolated | 13 | 1 | 0 | 680.5 | 42.0 | 723.1 |
| p512 | m512 | packages/excalidraw/components/Minimap/minimap-controller.chunk.ts | arith-flip | True |  | boat isolated | 12 | 1 | 2 | 532.0 | 39.3 | 572.3 |
| p518 | m518 | packages/math/src/angle.ts | wrong-constant | True |  | boat isolated | 11 | 1 | 1 | 481.2 | 33.0 | 515.1 |
| p524 | m524 | packages/excalidraw/data/reconcile.ts | wrong-return | True |  | boat isolated | 7 | 1 | 0 | 185.0 | 16.5 | 202.6 |
| q012 | m012 | packages/excalidraw/components/Stats/Collapsible.tsx | logic-flip | True |  | boat isolated | 11 | 1 | 0 | 214.7 | 26.2 | 241.4 |
| q014 | m014 | packages/element/src/zindex.ts | arith-flip | True |  | boat isolated | 9 | 1 | 0 | 369.8 | 24.5 | 394.9 |
| q016 | m016 | packages/excalidraw/data/library.ts | math-swap | True |  | boat isolated | 16 | 1 | 2 | 618.7 | 41.4 | 661.0 |
| q018 | m018 | packages/excalidraw/components/App.viewport.ts | rel-boundary | True |  | boat isolated | 15 | 1 | 9 | 355.7 | 58.4 | 415.4 |
| q020 | m020 | packages/excalidraw/components/dropdownMenu/DropdownMenuItemContent.tsx | logic-flip | True |  | boat isolated | 7 | 1 | 2 | 194.9 | 17.8 | 213.4 |
| q022 | m022 | packages/excalidraw/components/FontPicker/FontPickerList.tsx | eq-flip | True |  | boat isolated | 19 | 1 | 6 | 451.8 | 57.8 | 510.4 |
| q024 | m024 | packages/history/src/store.ts | eq-flip | True |  | boat isolated | 14 | 1 | 0 | 272.8 | 30.7 | 304.0 |
| q026 | m026 | packages/element/src/frameChildren.ts | eq-flip | True |  | boat isolated | 12 | 1 | 0 | 279.4 | 27.9 | 308.0 |
| q028 | m028 | packages/excalidraw/components/LibraryMenuItems.tsx | logic-flip | True |  | boat isolated | 11 | 1 | 0 | 291.3 | 27.8 | 319.8 |
| q029 | m029 | packages/excalidraw/components/ColorPicker/keyboardNavHandlers.ts | logic-flip | True |  | boat isolated | 7 | 1 | 0 | 186.4 | 18.4 | 205.9 |
| q030 | m030 | packages/math/src/ellipse.ts | arith-flip | True |  | boat isolated | 8 | 1 | 0 | 360.9 | 17.5 | 379.1 |
| q032 | m032 | packages/math/src/triangle.ts | logic-flip | True |  | boat isolated | 32 | 3 | 0 | 249.4 | 90.1 | 340.5 |
| q034 | m034 | packages/excalidraw/actions/actionZindex.tsx | eq-flip | True |  | boat isolated | 30 | 1 | 0 | 300.6 | 77.3 | 378.7 |
| q036 | m036 | packages/element/src/binding.ts | eq-flip | True |  | boat isolated | 27 | 1 | 0 | 295.4 | 68.5 | 364.4 |
| q037 | m037 | packages/excalidraw/drawShapeTrail.ts | swapped-args | True |  | boat isolated | 13 | 1 | 0 | 381.5 | 26.1 | 408.1 |
| q038 | m038 | packages/excalidraw/charts/charts.radar.ts | swapped-args | True |  | boat isolated | 13 | 1 | 0 | 453.8 | 25.1 | 479.7 |
| q041 | m041 | packages/excalidraw/fonts/resolvers.ts | swapped-args | True |  | boat isolated | 7 | 1 | 3 | 200.0 | 20.8 | 221.7 |
| q045 | m045 | packages/excalidraw/data/encode.ts | off-by-one | True |  | boat isolated | 10 | 2 | 0 | 214.6 | 23.1 | 238.5 |
| q510 | m510 | packages/excalidraw/components/dropdownMenu/DropdownMenuContent.tsx | eq-flip | True |  | boat isolated | 10 | 1 | 0 | 326.4 | 25.8 | 352.8 |
| q512 | m512 | packages/excalidraw/components/Minimap/minimap-controller.chunk.ts | arith-flip | True |  | boat isolated | 16 | 1 | 2 | 293.7 | 49.3 | 343.7 |
| q516 | m516 | packages/excalidraw/gesture.ts | arith-flip | True |  | boat isolated | 13 | 1 | 0 | 238.5 | 35.0 | 274.4 |
| q518 | m518 | packages/math/src/angle.ts | wrong-constant | True |  | boat isolated | 8 | 1 | 3 | 268.7 | 24.2 | 293.6 |
| q524 | m524 | packages/excalidraw/data/reconcile.ts | wrong-return | True |  | boat isolated | 6 | 1 | 1 | 268.7 | 14.7 | 284.4 |
| q526 | m526 | packages/excalidraw/components/FontPicker/useFontCatalog.tsx | eq-flip | True |  | boat isolated | 14 | 1 | 0 | 341.2 | 25.8 | 367.8 |
| q528 | m528 | packages/excalidraw/animatedTrail.ts | wrong-return | True |  | boat isolated | 37 | 1 | 0 | 400.0 | 113.9 | 514.7 |
| q532 | m532 | packages/common/src/utils.ts | rel-boundary | True |  | boat isolated | 10 | 1 | 0 | 301.3 | 18.0 | 320.2 |
| r028 | m028 | packages/excalidraw/components/LibraryMenuItems.tsx | logic-flip | True |  | boat isolated | 15 | 1 | 0 | 351.1 | 24.0 | 375.7 |
| r029 | m029 | packages/excalidraw/components/ColorPicker/keyboardNavHandlers.ts | logic-flip | True |  | boat isolated | 7 | 1 | 0 | 280.0 | 17.1 | 297.6 |
| r030 | m030 | packages/math/src/ellipse.ts | arith-flip | True |  | boat isolated | 8 | 1 | 0 | 349.6 | 18.5 | 368.9 |
| r032 | m032 | packages/math/src/triangle.ts | logic-flip | True |  | boat isolated | 28 | 1 | 1 | 365.2 | 96.9 | 462.6 |
| r034 | m034 | packages/excalidraw/actions/actionZindex.tsx | eq-flip | True (LEAK) |  | boat isolated | 33 | 1 | 0 | 427.2 | 78.0 | 505.7 |
| r036 | m036 | packages/element/src/binding.ts | eq-flip | True |  | boat isolated | 21 | 1 | 0 | 212.4 | 53.4 | 266.5 |
| r037 | m037 | packages/excalidraw/drawShapeTrail.ts | swapped-args | True |  | boat isolated | 20 | 1 | 0 | 293.5 | 40.8 | 335.7 |
| r038 | m038 | packages/excalidraw/charts/charts.radar.ts | swapped-args | True |  | boat isolated | 8 | 1 | 0 | 89.9 | 16.7 | 107.4 |
| r041 | m041 | packages/excalidraw/fonts/resolvers.ts | swapped-args | True |  | boat isolated | 8 | 1 | 2 | 298.9 | 16.8 | 316.3 |
| r045 | m045 | packages/excalidraw/data/encode.ts | off-by-one | True |  | boat isolated | 8 | 1 | 0 | 242.5 | 15.4 | 258.6 |
| r048 | m048 | packages/excalidraw/actions/actionDuplicateSelection.tsx | wrong-constant | True |  | boat isolated | 26 | 1 | 0 | 401.7 | 57.6 | 460.1 |
| r049 | m049 | packages/common/src/appEventBus.ts | off-by-one | True |  | boat isolated | 8 | 1 | 0 | 420.8 | 14.1 | 435.8 |
| r053 | m053 | packages/excalidraw/lasso/utils.ts | math-swap | True |  | boat isolated | 12 | 1 | 0 | 499.6 | 27.8 | 528.4 |
| r054 | m054 | packages/excalidraw/subset/harfbuzz/harfbuzz-wasm.ts | wrong-constant | False (LEAK) |  | boat isolated | 20 | 0 | 0 | 290.4 | 78.3 | 369.6 |
| r057 | m057 | packages/excalidraw/components/App.wrap.ts | eq-flip | True |  | boat isolated | 7 | 1 | 2 | 234.2 | 23.4 | 258.6 |
| r058 | m058 | packages/element/src/elementLink.ts | wrong-return | True |  | boat isolated | 13 | 1 | 0 | 180.0 | 30.6 | 211.1 |
| r061 | m061 | packages/excalidraw/components/ConvertElementTypePopup.tsx | off-by-one | True |  | boat isolated | 5 | 1 | 1 | 160.3 | 14.1 | 174.8 |
| r062 | m062 | packages/math/src/segment.ts | off-by-one | True |  | boat isolated | 11 | 1 | 0 | 272.1 | 23.8 | 296.3 |
| r065 | m065 | packages/excalidraw/components/ErrorDialog.tsx | logic-flip | True |  | boat isolated | 16 | 1 | 0 | 214.9 | 45.9 | 261.2 |
| r066 | m066 | packages/excalidraw/components/FontPicker/useFontResolution.ts | logic-flip | True |  | boat isolated | 13 | 1 | 0 | 545.8 | 25.5 | 571.9 |
| r068 | m068 | packages/excalidraw/subset/woff2/woff2-wasm.ts | wrong-constant | True |  | boat isolated | 16 | 1 | 1 | 237.0 | 63.9 | 301.7 |
| r069 | m069 | packages/excalidraw/lasso/index.ts | swapped-args | True |  | boat isolated | 16 | 1 | 0 | 140.4 | 28.4 | 169.3 |
| r070 | m070 | packages/element/src/dragElements.ts | rel-flip | True |  | boat isolated | 20 | 1 | 0 | 561.0 | 43.8 | 605.4 |
| r072 | m072 | packages/excalidraw/actions/actionToggleArrowBinding.tsx | eq-flip | True |  | boat isolated | 9 | 1 | 0 | 248.6 | 15.6 | 264.8 |
| r073 | m073 | packages/excalidraw/components/App.pan.ts | arith-flip | True |  | boat isolated | 11 | 1 | 1 | 334.3 | 34.4 | 369.7 |
| r074 | m074 | packages/excalidraw/components/Stats/FontSize.tsx | arith-flip | True |  | boat isolated | 7 | 1 | 0 | 202.5 | 15.7 | 219.1 |
| r076 | m076 | packages/excalidraw/actions/actionToggleGridMode.tsx | eq-flip | True |  | boat isolated | 9 | 1 | 2 | 178.6 | 16.3 | 195.6 |
| r077 | m077 | packages/element/src/geometricShapes.ts | arith-flip | True |  | boat isolated | 9 | 0 | 0 | 385.0 | 16.5 | 402.1 |
| r078 | m078 | packages/common/src/points.ts | arith-flip | True |  | boat isolated | 12 | 1 | 0 | 296.7 | 26.0 | 323.4 |
| r080 | m080 | packages/element/src/elbowArrow.ts | arith-flip | True |  | boat isolated | 19 | 1 | 0 | 210.6 | 63.2 | 274.6 |
| r081 | m081 | packages/element/src/shape.ts | rel-boundary | True |  | boat isolated | 8 | 1 | 0 | 352.1 | 17.5 | 370.2 |
| r082 | m082 | packages/excalidraw/components/TTDDialog/utils/mermaidValidation.ts | off-by-one | True |  | boat isolated | 6 | 1 | 0 | 153.3 | 13.9 | 168.2 |
| r084 | m084 | packages/excalidraw/actions/actionBoundText.tsx | arith-flip | True |  | boat isolated | 7 | 1 | 0 | 139.2 | 17.8 | 157.7 |
| r085 | m085 | packages/excalidraw/wysiwyg/textWysiwyg.tsx | arith-flip | True |  | boat isolated | 6 | 1 | 3 | 111.2 | 23.6 | 135.4 |
| r526 | m526 | packages/excalidraw/components/FontPicker/useFontCatalog.tsx | eq-flip | True |  | boat isolated | 15 | 1 | 0 | 541.4 | 31.5 | 573.2 |
| r528 | m528 | packages/excalidraw/animatedTrail.ts | wrong-return | True |  | boat isolated | 28 | 4 | 0 | 510.1 | 83.9 | 594.7 |
| r532 | m532 | packages/common/src/utils.ts | rel-boundary | True |  | boat isolated | 9 | 1 | 2 | 384.7 | 16.5 | 402.9 |
| s001 | m001 | packages/excalidraw/components/BraveMeasureTextError.tsx | wrong-constant | True | True | box pre-fix | 11 | 1 | 1 | 371.6 | 27.8 | 401.2 |
| s002 | m002 | packages/excalidraw/actions/actionGroup.tsx | eq-flip | True | False | box pre-fix | 25 | 2 | 6 | 685.5 | 89.6 | 777.1 |
| s003 | m003 | packages/excalidraw/components/Stats/index.tsx | eq-flip | True | True | box pre-fix | 25 | 1 | 0 | 521.1 | 59.2 | 582.0 |
| s004 | m004 | packages/math/src/vector.ts | off-by-one | True (LEAK) | True | box pre-fix | 42 | 5 | 15 | 847.9 | 131.1 | 981.4 |
| s005 | m005 | packages/history/src/storeSnapshot.ts | eq-flip | True | True | box | 15 | 1 | 4 | 1363.8 | 45.1 | 1500.0 |
| s006 | m006 | packages/excalidraw/components/TTDDialog/TTDDialog.tsx | eq-flip | True | True | boat pre-fix | 28 | 1 | 0 | 391.4 | 75.9 | 467.7 |
| s007 | m007 | packages/excalidraw/actions/actionToggleViewMode.tsx | eq-flip | True | True | box | 32 | 1 | 0 | 949.5 | 89.7 | 1041.2 |
| s008 | m008 | packages/excalidraw/data/index.ts | eq-flip | True | True | boat pre-fix | 11 | 1 | 0 | 299.9 | 31.5 | 331.8 |
| s009 | m009 | packages/element/src/positionElementsOnGrid.ts | arith-flip | False | False | box | 34 | 0 | 0 | 1161.3 | 133.6 | 1296.4 |
| s011 | m011 | packages/excalidraw/components/Trans.tsx | off-by-one | True | True | boat | 5 | 1 | 1 | 224.1 | 12.0 | 236.6 |
| s012 | m012 | packages/excalidraw/components/Stats/Collapsible.tsx | logic-flip | True | True | boat pre-fix | 17 | 1 | 0 | 300.2 | 33.8 | 334.5 |
| s014 | m014 | packages/element/src/zindex.ts | arith-flip | True | True | boat pre-fix | 20 | 1 | 0 | 974.6 | 69.1 | 1046.4 |
| s015 | m015 | packages/excalidraw/fonts/ExcalidrawFontFace.ts | swapped-args | True | True | boat | 6 | 1 | 0 | 188.9 | 15.6 | 204.8 |
| s016 | m016 | packages/excalidraw/data/library.ts | math-swap | True | True | boat pre-fix | 10 | 1 | 0 | 198.3 | 19.7 | 218.4 |
| s017 | m017 | packages/excalidraw/components/Sidebar/Sidebar.tsx | eq-flip | True | True | box | 18 | 1 | 5 | 509.8 | 63.0 | 575.0 |
| s018 | m018 | packages/excalidraw/components/App.viewport.ts | rel-boundary | True | True | boat pre-fix | 30 | 1 | 0 | 946.9 | 77.4 | 1027.6 |
| s019 | m019 | packages/math/src/pca.ts | rel-flip | True | True | boat | 8 | 1 | 0 | 233.2 | 16.9 | 251.1 |
| s020 | m020 | packages/excalidraw/components/dropdownMenu/DropdownMenuItemContent.tsx | logic-flip | True | True | boat | 7 | 1 | 1 | 262.4 | 14.5 | 277.3 |
| s022 | m022 | packages/excalidraw/components/FontPicker/FontPickerList.tsx | eq-flip | True | True | boat pre-fix | 36 | 1 | 0 | 1062.7 | 95.9 | 1162.0 |
| s023 | m023 | packages/excalidraw/components/App.arrowText.ts | wrong-return | True | True | boat | 59 | 1 | 0 | 524.9 | 147.9 | 673.4 |
| s024 | m024 | packages/history/src/store.ts | eq-flip | True | True | boat | 44 | 1 | 0 | 382.0 | 107.3 | 489.6 |
| s026 | m026 | packages/element/src/frameChildren.ts | eq-flip | True | True | boat pre-fix | 15 | 1 | 0 | 1176.2 | 42.7 | 1221.3 |
| s027 | m027 | packages/excalidraw/components/Stats/Dimension.tsx | eq-flip | True | True | boat | 19 | 1 | 0 | 235.0 | 44.1 | 279.7 |
| s028 | m028 | packages/excalidraw/components/LibraryMenuItems.tsx | logic-flip | True | True | boat | 7 | 1 | 2 | 234.7 | 20.1 | 255.3 |
| s030 | m030 | packages/math/src/ellipse.ts | arith-flip | True (LEAK) | True | boat | 17 | 1 | 1 | 656.9 | 47.0 | 704.8 |
| s031 | m031 | packages/element/src/selection.ts | math-swap | True | True | boat | 26 | 1 | 0 | 435.5 | 63.4 | 499.7 |
| s032 | m032 | packages/math/src/triangle.ts | logic-flip | True | True | boat | 18 | 1 | 0 | 296.4 | 39.2 | 336.1 |
| s034 | m034 | packages/excalidraw/actions/actionZindex.tsx | eq-flip | True | True | boat | 35 | 1 | 0 | 741.5 | 92.2 | 834.3 |
| s035 | m035 | packages/excalidraw/components/Stats/DragInput.tsx | wrong-constant | True | True | boat | 10 | 1 | 1 | 250.6 | 18.1 | 269.0 |
| s036 | m036 | packages/element/src/binding.ts | eq-flip | True | True | boat | 27 | 1 | 0 | 287.1 | 62.5 | 350.5 |
| s038 | m038 | packages/excalidraw/charts/charts.radar.ts | swapped-args | True | True | boat | 12 | 1 | 0 | 732.5 | 26.2 | 759.8 |
| s039 | m039 | packages/element/src/collision.ts | math-swap | True | True | boat | 43 | 1 | 0 | 225.4 | 97.8 | 323.7 |
| s040 | m040 | packages/excalidraw/data/restore.ts | swapped-args | True | True | boat | 9 | 1 | 0 | 154.9 | 23.6 | 178.8 |
| s043 | m043 | packages/excalidraw/actions/actionToggleObjectsSnapMode.tsx | eq-flip | True | True | boat | 14 | 1 | 0 | 281.5 | 27.6 | 309.7 |
| s044 | m044 | packages/excalidraw/components/TTDDialog/utils/TTDStreamFetch.ts | eq-flip | True | True | boat | 7 | 1 | 1 | 165.7 | 13.7 | 179.9 |
| s047 | m047 | packages/excalidraw/components/FontPicker/FontPicker.tsx | off-by-one | True | True | boat | 9 | 1 | 0 | 403.2 | 14.2 | 418.1 |
| s048 | m048 | packages/excalidraw/actions/actionDuplicateSelection.tsx | wrong-constant | True | True | boat | 18 | 1 | 0 | 293.0 | 39.2 | 333.2 |
| s051 | m051 | packages/excalidraw/components/TTDDialog/utils/mermaidError.ts | logic-flip | True | True | boat | 5 | 1 | 0 | 279.4 | 13.0 | 292.9 |
| s052 | m052 | packages/element/src/duplicate.ts | swapped-args | True | True | boat | 7 | 1 | 0 | 196.4 | 19.9 | 216.8 |
| s055 | m055 | packages/excalidraw/components/Popover.tsx | arith-flip | True | True | boat | 5 | 1 | 0 | 116.4 | 11.5 | 128.7 |
| s056 | m056 | packages/excalidraw/hooks/useStableCallback.ts | negation-removed | True | True | boat | 10 | 1 | 0 | 209.3 | 21.8 | 231.6 |
| s059 | m059 | packages/math/src/utils.ts | math-swap | True | True | boat | 15 | 1 | 0 | 304.7 | 29.3 | 335.2 |
| s060 | m060 | packages/excalidraw/components/CursorHint.tsx | logic-flip | True | True | boat | 7 | 1 | 0 | 318.4 | 16.1 | 335.4 |
| s063 | m063 | packages/excalidraw/components/ActiveConfirmDialog.tsx | eq-flip | True | True | boat | 12 | 1 | 1 | 343.3 | 24.8 | 368.7 |
| s067 | m067 | packages/excalidraw/hooks/useToolbarFolding.ts | math-swap | True | True | boat | 10 | 1 | 0 | 415.9 | 20.9 | 437.4 |
| s071 | m071 | packages/excalidraw/components/welcome-screen/WelcomeScreen.tsx | logic-flip | True | True | boat | 13 | 1 | 0 | 296.3 | 31.7 | 329.0 |
| s075 | m075 | packages/excalidraw/actions/shortcuts.ts | rel-flip | True | True | boat | 7 | 1 | 0 | 121.1 | 16.3 | 138.0 |
| s501 | m501 | packages/element/src/bucketFill.ts | eq-flip | True | True | box | 13 | 1 | 5 | 752.9 | 47.9 | 803.6 |
| s502 | m502 | packages/excalidraw/charts/charts.parse.ts | eq-flip | True | True | boat pre-fix | 16 | 1 | 0 | 289.1 | 46.0 | 335.4 |
| s504 | m504 | packages/math/src/curve.ts | arith-flip | True | True | boat pre-fix | 25 | 1 | 0 | 300.9 | 55.3 | 356.6 |
| s505 | m505 | packages/math/src/polygon.ts | rel-flip | True | True | box | 12 | 1 | 1 | 611.2 | 30.6 | 644.9 |
| s507 | m507 | packages/excalidraw/components/FontPicker/useVisibleFontRegistration.ts | negation-removed | True | True | boat | 9 | 1 | 0 | 279.0 | 19.1 | 298.4 |
| s508 | m508 | packages/excalidraw/charts/index.ts | eq-flip | True | True | boat pre-fix | 13 | 1 | 0 | 322.1 | 27.0 | 350.0 |
| s510 | m510 | packages/excalidraw/components/dropdownMenu/DropdownMenuContent.tsx | eq-flip | True | True | boat | 8 | 1 | 0 | 192.0 | 19.6 | 212.4 |
| s511 | m511 | packages/excalidraw/actions/actionFrame.ts | eq-flip | True | True | boat | 10 | 1 | 0 | 269.5 | 25.6 | 295.6 |
| s512 | m512 | packages/excalidraw/components/Minimap/minimap-controller.chunk.ts | arith-flip | True | True | boat pre-fix | 12 | 1 | 7 | 178.7 | 38.2 | 218.1 |
| s516 | m516 | packages/excalidraw/gesture.ts | arith-flip | True | True | boat pre-fix | 14 | 1 | 0 | 157.5 | 35.0 | 193.0 |
| s523 | m523 | packages/excalidraw/components/MobileMenu.tsx | logic-flip | True | True | boat | 18 | 1 | 0 | 219.3 | 49.5 | 269.5 |
| s524 | m524 | packages/excalidraw/data/reconcile.ts | wrong-return | True | True | boat | 9 | 1 | 0 | 294.2 | 24.2 | 318.9 |
| s527 | m527 | packages/excalidraw/actions/actionFlip.ts | arith-flip | True | True | boat | 13 | 1 | 0 | 294.4 | 20.7 | 315.6 |
| s528 | m528 | packages/excalidraw/animatedTrail.ts | wrong-return | True | True | boat | 23 | 2 | 1 | 355.7 | 71.2 | 427.4 |
| s531 | m531 | packages/excalidraw/actions/manager.tsx | off-by-one | True | True | boat | 16 | 1 | 1 | 334.8 | 43.9 | 380.0 |
| s532 | m532 | packages/common/src/utils.ts | rel-boundary | True | True | boat | 9 | 1 | 0 | 190.7 | 16.0 | 207.3 |
| s535 | m535 | packages/element/src/arrowEndpointText.ts | arith-flip | True | True | boat | 14 | 1 | 0 | 255.0 | 23.5 | 279.0 |
| t045 | m045 | packages/excalidraw/data/encode.ts | off-by-one | True |  | boat isolated | 17 | 1 | 0 | 610.6 | 39.6 | 650.9 |
| t048 | m048 | packages/excalidraw/actions/actionDuplicateSelection.tsx | wrong-constant | False (LEAK) |  | boat isolated | 39 | 0 | 2 | 743.8 | 155.4 | 900.5 |
| t049 | m049 | packages/common/src/appEventBus.ts | off-by-one | True |  | boat isolated | 15 | 1 | 0 | 868.9 | 30.7 | 900.5 |
| t053 | m053 | packages/excalidraw/lasso/utils.ts | math-swap | True |  | boat isolated | 14 | 1 | 0 | 869.4 | 30.2 | 900.5 |
| t054 | m054 | packages/excalidraw/subset/harfbuzz/harfbuzz-wasm.ts | wrong-constant | True (LEAK) |  | boat isolated | 28 | 1 | 0 | 828.7 | 70.8 | 900.5 |
| t057 | m057 | packages/excalidraw/components/App.wrap.ts | eq-flip | True |  | boat isolated | 10 | 1 | 0 | 195.1 | 23.9 | 221.0 |
| t058 | m058 | packages/element/src/elementLink.ts | wrong-return | True |  | boat isolated | 19 | 1 | 0 | 576.7 | 49.7 | 627.1 |
| t061 | m061 | packages/excalidraw/components/ConvertElementTypePopup.tsx | off-by-one | True |  | boat isolated | 8 | 1 | 1 | 366.1 | 18.7 | 385.6 |
| t062 | m062 | packages/math/src/segment.ts | off-by-one | True |  | boat isolated | 12 | 1 | 0 | 458.7 | 40.0 | 499.1 |
| t065 | m065 | packages/excalidraw/components/ErrorDialog.tsx | logic-flip | True |  | boat isolated | 22 | 2 | 0 | 813.2 | 55.9 | 870.0 |
| t066 | m066 | packages/excalidraw/components/FontPicker/useFontResolution.ts | logic-flip | True |  | boat isolated | 9 | 3 | 5 | 342.0 | 32.9 | 377.7 |
| t068 | m068 | packages/excalidraw/subset/woff2/woff2-wasm.ts | wrong-constant | True |  | boat isolated | 11 | 1 | 0 | 335.3 | 49.5 | 386.4 |
| t069 | m069 | packages/excalidraw/lasso/index.ts | swapped-args | False |  | boat isolated | 7 | 1 | 0 | 241.3 | 17.7 | 259.9 |
| t070 | m070 | packages/element/src/dragElements.ts | rel-flip | False |  | boat isolated | 17 | 1 | 0 | 344.0 | 43.3 | 388.6 |
| u070 | m070 | packages/element/src/dragElements.ts | rel-flip | True |  | boat isolated | 35 | 1 | 0 | 610.8 | 88.6 | 700.1 |
| u072 | m072 | packages/excalidraw/actions/actionToggleArrowBinding.tsx | eq-flip | True |  | boat isolated | 18 | 1 | 1 | 842.1 | 50.0 | 892.7 |
| u073 | m073 | packages/excalidraw/components/App.pan.ts | arith-flip | True |  | boat isolated | 18 | 1 | 0 | 678.4 | 50.3 | 729.3 |
| u074 | m074 | packages/excalidraw/components/Stats/FontSize.tsx | arith-flip | True |  | boat isolated | 12 | 1 | 0 | 664.7 | 26.4 | 691.7 |
| u076 | m076 | packages/excalidraw/actions/actionToggleGridMode.tsx | eq-flip | True |  | boat isolated | 14 | 1 | 0 | 653.5 | 36.5 | 690.6 |
| u077 | m077 | packages/element/src/geometricShapes.ts | arith-flip | True |  | boat isolated | 15 | 0 | 0 | 874.7 | 27.8 | 904.3 |
| u078 | m078 | packages/common/src/points.ts | arith-flip | True |  | boat isolated | 14 | 1 | 0 | 869.5 | 32.8 | 904.3 |
| u080 | m080 | packages/element/src/elbowArrow.ts | arith-flip | True |  | boat isolated | 20 | 0 | 0 | 830.2 | 72.4 | 905.0 |
| u081 | m081 | packages/element/src/shape.ts | rel-boundary | True |  | boat isolated | 15 | 1 | 0 | 844.0 | 54.6 | 900.9 |
| u082 | m082 | packages/excalidraw/components/TTDDialog/utils/mermaidValidation.ts | off-by-one | True |  | boat isolated | 8 | 1 | 1 | 885.3 | 13.9 | 901.0 |
| u084 | m084 | packages/excalidraw/actions/actionBoundText.tsx | arith-flip | True |  | boat isolated | 10 | 1 | 0 | 403.3 | 25.8 | 431.3 |
| u085 | m085 | packages/excalidraw/wysiwyg/textWysiwyg.tsx | arith-flip | True |  | boat isolated | 11 | 1 | 0 | 625.3 | 33.9 | 660.9 |
| u086 | m086 | packages/excalidraw/components/FontPicker/useFontSearch.ts | eq-flip | True |  | boat isolated | 27 | 1 | 0 | 830.4 | 68.1 | 901.1 |
| u089 | m089 | packages/excalidraw/components/dropdownMenu/DropdownMenuGroup.tsx | logic-flip | False |  | boat isolated | 11 | 1 | 7 | 192.5 | 298.3 | 495.3 |
| u090 | m090 | packages/element/src/bounds.ts | swapped-args | True |  | boat isolated | 14 | 2 | 1 | 471.1 | 64.3 | 536.2 |
| v017 | m017 | packages/excalidraw/components/Sidebar/Sidebar.tsx | eq-flip | True |  | boat isolated | 10 | 1 | 0 | 268.7 | 20.3 | 289.1 |
| v039 | m039 | packages/element/src/collision.ts | math-swap | False |  | boat isolated | 13 | 1 | 0 | 403.7 | 33.2 | 437.2 |
| v040 | m040 | packages/excalidraw/data/restore.ts | swapped-args | True |  | boat isolated | 12 | 1 | 0 | 838.9 | 29.8 | 869.1 |
| v043 | m043 | packages/excalidraw/actions/actionToggleObjectsSnapMode.tsx | eq-flip | True |  | boat isolated | 17 | 1 | 1 | 558.6 | 34.7 | 593.8 |
| v044 | m044 | packages/excalidraw/components/TTDDialog/utils/TTDStreamFetch.ts | eq-flip | True |  | boat isolated | 11 | 1 | 0 | 825.2 | 24.4 | 850.1 |
| v047 | m047 | packages/excalidraw/components/FontPicker/FontPicker.tsx | off-by-one | True |  | boat isolated | 11 | 1 | 0 | 541.2 | 20.0 | 561.5 |
| v051 | m051 | packages/excalidraw/components/TTDDialog/utils/mermaidError.ts | logic-flip | True |  | boat isolated | 8 | 1 | 1 | 492.1 | 19.8 | 512.3 |
| v052 | m052 | packages/element/src/duplicate.ts | swapped-args | True |  | boat isolated | 28 | 3 | 0 | 560.6 | 94.9 | 656.0 |
| v055 | m055 | packages/excalidraw/components/Popover.tsx | arith-flip | True |  | boat isolated | 7 | 1 | 0 | 154.7 | 15.4 | 170.5 |
| v056 | m056 | packages/excalidraw/hooks/useStableCallback.ts | negation-removed | True |  | boat isolated | 11 | 1 | 0 | 340.3 | 31.3 | 372.2 |
| v059 | m059 | packages/math/src/utils.ts | math-swap | True |  | boat isolated | 25 | 0 | 0 | 759.7 | 50.1 | 810.0 |
| v060 | m060 | packages/excalidraw/components/CursorHint.tsx | logic-flip | True |  | boat isolated | 11 | 1 | 0 | 652.2 | 23.9 | 676.2 |
| v063 | m063 | packages/excalidraw/components/ActiveConfirmDialog.tsx | eq-flip | True |  | boat isolated | 9 | 1 | 0 | 336.9 | 20.4 | 357.5 |
| v067 | m067 | packages/excalidraw/hooks/useToolbarFolding.ts | math-swap | True |  | boat isolated | 7 | 1 | 0 | 319.1 | 18.0 | 337.2 |
| v071 | m071 | packages/excalidraw/components/welcome-screen/WelcomeScreen.tsx | logic-flip | True |  | boat isolated | 19 | 1 | 0 | 469.2 | 50.0 | 519.7 |
| v075 | m075 | packages/excalidraw/actions/shortcuts.ts | rel-flip | True |  | boat isolated | 26 | 1 | 0 | 474.5 | 54.0 | 528.7 |
| v535 | m535 | packages/element/src/arrowEndpointText.ts | arith-flip | True |  | boat isolated | 11 | 1 | 0 | 350.6 | 26.8 | 377.6 |
| w003 | m003 | packages/excalidraw/components/Stats/index.tsx | eq-flip | True |  | boat isolated | 39 | 1 | 0 | 406.9 | 118.2 | 525.7 |
| w007 | m007 | packages/excalidraw/actions/actionToggleViewMode.tsx | eq-flip | True |  | boat isolated | 11 | 1 | 4 | 221.9 | 26.9 | 249.5 |
| w010 | m010 | packages/element/src/sortElements.ts | eq-flip | False |  | boat isolated | 33 | 2 | 0 | 755.0 | 105.4 | 860.6 |
| w011 | m011 | packages/excalidraw/components/Trans.tsx | off-by-one | True |  | boat isolated | 4 | 1 | 1 | 196.7 | 10.1 | 207.4 |
| w013 | m013 | packages/excalidraw/actions/actionAddToLibrary.ts | eq-flip | True |  | boat isolated | 22 | 1 | 0 | 857.9 | 50.6 | 909.4 |
| w015 | m015 | packages/excalidraw/fonts/ExcalidrawFontFace.ts | swapped-args | True |  | boat isolated | 6 | 1 | 2 | 215.7 | 16.3 | 232.5 |
| w019 | m019 | packages/math/src/pca.ts | rel-flip | True |  | boat isolated | 8 | 1 | 2 | 249.8 | 19.4 | 269.7 |
| w021 | m021 | packages/excalidraw/actions/actionDeselect.ts | arith-flip | True |  | boat isolated | 15 | 1 | 0 | 615.1 | 35.6 | 651.7 |
| w023 | m023 | packages/excalidraw/components/App.arrowText.ts | wrong-return | True |  | boat isolated | 69 | 1 | 0 | 432.5 | 175.3 | 608.6 |
| w025 | m025 | packages/element/src/align.ts | arith-flip | True |  | boat isolated | 12 | 1 | 0 | 697.7 | 27.3 | 726.0 |
| w027 | m027 | packages/excalidraw/components/Stats/Dimension.tsx | eq-flip | True |  | boat isolated | 13 | 1 | 0 | 204.4 | 31.0 | 236.2 |
| w031 | m031 | packages/element/src/selection.ts | math-swap | True |  | boat isolated | 10 | 1 | 0 | 241.2 | 17.7 | 259.5 |
| w033 | m033 | packages/excalidraw/components/main-menu/DefaultItems.tsx | eq-flip | True |  | boat isolated | 12 | 1 | 1 | 550.1 | 37.7 | 589.1 |
| w035 | m035 | packages/excalidraw/components/Stats/DragInput.tsx | wrong-constant | True |  | boat isolated | 10 | 1 | 0 | 187.6 | 21.9 | 210.3 |
| w039 | m039 | packages/element/src/collision.ts | math-swap | True |  | boat isolated | 30 | 1 | 0 | 421.9 | 75.5 | 498.5 |
| w042 | m042 | packages/excalidraw/index.tsx | wrong-return | False |  | boat isolated | 17 | 1 | 0 | 613.5 | 51.7 | 665.4 |
| w043 | m043 | packages/excalidraw/actions/actionToggleObjectsSnapMode.tsx | eq-flip | True |  | boat isolated | 12 | 1 | 0 | 204.6 | 31.0 | 237.0 |
| w046 | m046 | packages/element/src/resizeElements.ts | arith-flip | True |  | boat isolated | 12 | 1 | 0 | 739.2 | 27.9 | 768.2 |
| w047 | m047 | packages/excalidraw/components/FontPicker/FontPicker.tsx | off-by-one | True |  | boat isolated | 12 | 1 | 0 | 292.5 | 23.6 | 316.9 |
| w050 | m050 | packages/excalidraw/components/TTDDialog/TTDDialogInput.tsx | eq-flip | True |  | boat isolated | 43 | 1 | 0 | 875.6 | 119.9 | 996.5 |
| w051 | m051 | packages/excalidraw/components/TTDDialog/utils/mermaidError.ts | logic-flip | True |  | boat isolated | 5 | 1 | 0 | 150.3 | 15.9 | 166.8 |
| w055 | m055 | packages/excalidraw/components/Popover.tsx | arith-flip | True |  | boat isolated | 5 | 1 | 0 | 294.3 | 13.7 | 308.7 |
| w064 | m064 | packages/excalidraw/components/TTDDialog/TTDDialogPanel.tsx | logic-flip | False |  | boat isolated | 18 | 1 | 0 | 916.2 | 45.4 | 961.9 |
| w067 | m067 | packages/excalidraw/hooks/useToolbarFolding.ts | math-swap | True |  | boat isolated | 5 | 1 | 0 | 126.8 | 12.2 | 140.2 |
| w079 | m079 | packages/excalidraw/components/canvases/StaticCanvas.tsx | negation-removed | True |  | boat isolated | 10 | 1 | 1 | 477.0 | 20.4 | 498.0 |
| w083 | m083 | packages/element/src/utils.ts | arith-flip | True |  | boat isolated | 15 | 1 | 0 | 478.2 | 31.1 | 509.7 |
| w087 | m087 | packages/excalidraw/data/validate.ts | eq-flip | True |  | boat isolated | 8 | 1 | 0 | 281.4 | 16.6 | 298.6 |
| w091 | m091 | packages/excalidraw/actions/actionProperties.tsx | logic-flip | True |  | boat isolated | 18 | 1 | 1 | 156.0 | 37.8 | 194.4 |
| w099 | m099 | packages/excalidraw/components/App.cursor.ts | eq-flip | True |  | boat isolated | 9 | 1 | 0 | 339.4 | 19.6 | 359.5 |
| w103 | m103 | packages/excalidraw/components/ToolPopover.tsx | eq-flip | True |  | boat isolated | 11 | 1 | 5 | 270.9 | 25.5 | 297.9 |
| w507 | m507 | packages/excalidraw/components/FontPicker/useVisibleFontRegistration.ts | negation-removed | True |  | boat isolated | 8 | 1 | 2 | 423.3 | 21.1 | 445.4 |
| w509 | m509 | packages/element/src/mutateElement.ts | eq-flip | True |  | boat isolated | 27 | 1 | 0 | 757.4 | 74.3 | 832.5 |
| w511 | m511 | packages/excalidraw/actions/actionFrame.ts | eq-flip | True |  | boat isolated | 12 | 1 | 0 | 297.3 | 18.3 | 316.2 |
| w521 | m521 | packages/element/src/distribute.ts | arith-flip | True |  | boat isolated | 21 | 1 | 0 | 824.5 | 49.5 | 875.1 |
| w523 | m523 | packages/excalidraw/components/MobileMenu.tsx | logic-flip | True |  | boat isolated | 13 | 1 | 0 | 354.7 | 37.1 | 392.9 |
| w527 | m527 | packages/excalidraw/actions/actionFlip.ts | arith-flip | True |  | boat isolated | 11 | 1 | 0 | 286.5 | 19.6 | 306.7 |
| w531 | m531 | packages/excalidraw/actions/manager.tsx | off-by-one | True |  | boat isolated | 9 | 1 | 0 | 294.3 | 13.7 | 308.9 |
| w535 | m535 | packages/element/src/arrowEndpointText.ts | arith-flip | True |  | boat isolated | 13 | 1 | 0 | 471.2 | 26.9 | 499.2 |
| x001 | m001 | packages/excalidraw/components/BraveMeasureTextError.tsx | wrong-constant | False |  | boat isolated | 42 | 1 | 0 | 655.6 | 154.0 | 811.8 |
| x086 | m086 | packages/excalidraw/components/FontPicker/useFontSearch.ts | eq-flip | True |  | boat isolated | 19 | 1 | 1 | 610.2 | 242.0 | 900.1 |
| x089 | m089 | packages/excalidraw/components/dropdownMenu/DropdownMenuGroup.tsx | logic-flip | True |  | boat isolated | 23 | 1 | 1 | 787.6 | 57.6 | 846.0 |
| x090 | m090 | packages/element/src/bounds.ts | swapped-args | True |  | boat isolated | 16 | 2 | 0 | 853.5 | 46.0 | 900.4 |
| x092 | m092 | packages/element/src/boundText.ts | logic-flip | True |  | boat isolated | 24 | 1 | 0 | 836.4 | 63.1 | 900.5 |
| x093 | m093 | packages/element/src/typeChecks.ts | eq-flip | True |  | boat isolated | 23 | 1 | 0 | 768.8 | 53.4 | 822.9 |
| x094 | m094 | packages/math/src/line.ts | arith-flip | True |  | boat isolated | 32 | 1 | 0 | 828.8 | 70.7 | 900.4 |
| x096 | m096 | packages/excalidraw/actions/actionHistory.tsx | logic-flip | True |  | boat isolated | 19 | 1 | 0 | 683.6 | 49.3 | 734.5 |
| x097 | m097 | packages/element/src/groups.ts | off-by-one | True |  | boat isolated | 12 | 1 | 3 | 864.3 | 33.6 | 900.8 |
| x098 | m098 | packages/excalidraw/data/encryption.ts | eq-flip | True |  | boat isolated | 31 | 1 | 0 | 814.6 | 83.4 | 900.7 |
| x100 | m100 | packages/excalidraw/components/welcome-screen/WelcomeScreen.Center.tsx | eq-flip | False |  | boat isolated | 34 | 0 | 0 | 780.4 | 114.5 | 900.2 |
| x101 | m101 | packages/excalidraw/subset/woff2/woff2-bindings.ts | eq-flip | True (LEAK) |  | boat isolated | 29 | 1 | 0 | 820.8 | 77.4 | 900.3 |
| x102 | m102 | packages/common/src/bounds.ts | eq-flip | True |  | boat isolated | 23 | 1 | 0 | 737.3 | 62.6 | 801.3 |
| x104 | m104 | packages/math/src/point.ts | arith-flip | True |  | boat isolated | 12 | 1 | 1 | 874.4 | 24.5 | 900.4 |
| x501 | m501 | packages/element/src/bucketFill.ts | eq-flip | True |  | boat isolated | 11 | 1 | 0 | 741.2 | 26.6 | 770.0 |
