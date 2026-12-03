## 12:52 UTC micro-20261203T124657Z handlers: [{"name": "memo-tsc-1", "pattern": "^\\s*pnpm (run )?test:typecheck\\s*$", "tool": "typecheck", "url": "http://127.0.0.1:7081", "how": "warm-proc", "argv": [], "timeout_s": 300, "hedge_ms": 1000}, {"name": "memo-tsc-2", "pattern": "^\\s*pnpm (run )?test:typecheck\\s*$", "tool": "typecheck", "url": "

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **844.5** |
| raw client wall s (incl. transport) | 950.9 | 848.1 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.6 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 43 (mismatch 27) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 41, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.26 / 1.26 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 2.59 / 185.45 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.03 / 0.51 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 66.42 / 137.27 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 16.06 / 24.29 (4) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 1.3 | +0.7 **loss** |
| lint | cold | 6 | 317.9 | 358.4 | +40.5 **loss** |
| other | cold | 25 | 0.8 | 3.5 | +2.8 **loss** |
| test | cold | 7 | 566.9 | 438.5 | -128.4 |
| typecheck | cold | 2 | 24.5 | 40.4 | +15.9 **loss** |
| typecheck | warm-proc | 2 | 24.5 | 2.4 | -22.2 |

### keel vs baseline on the same calls

normalised output identical: **33 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 8 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **41 / 43**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#16 | lint | cold | 121.0 | 185.5 | 66.4 | 119.1 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s016#3 | test | cold | 120.0 | 137.3 | 70.9 | 66.4 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#10 | lint | cold | 40.4 | 51.8 | 51.8 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#7 | typecheck | cold | 13.2 | 24.3 | 24.3 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s016#8 | lint | cold | 107.5 | 118.1 | 76.0 | 42.1 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s012#2 | typecheck | cold | 11.3 | 16.1 | - | - | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s502#7 | test | cold | 17.8 | 21.1 | 21.1 | 0.0 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s502#13 | other | cold | 0.5 | 2.2 | 2.2 | 0.0 | `find -L node_modules/.pnpm -maxdepth 6 -path '*typescript-es` |
| s016#9 | lint | cold | 1.6 | 2.6 | 2.6 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s012#12 | test | cold | 5.4 | 6.2 | 6.2 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |

## 12:57 UTC micro-20261203T125241Z handlers: [{"name": "memo-tsc-1", "pattern": "^\\s*pnpm (run )?test:typecheck\\s*$", "tool": "typecheck", "url": "http://127.0.0.1:7081", "how": "warm-proc", "argv": [], "timeout_s": 300, "hedge_ms": 1000}, {"name": "memo-tsc-2", "pattern": "^\\s*pnpm (run )?test:typecheck\\s*$", "tool": "typecheck", "url": "

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **704.2** |
| raw client wall s (incl. transport) | 950.9 | 707.7 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.5 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 15 / 43 (mismatch 28) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 25, native 15, warm-proc 3 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.93 / 0.93 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.86 / 167.53 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.00 / 0.11 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 59.26 / 144.32 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 1.08 / 22.23 (4) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 0.9 | +0.4 **loss** |
| lint | cold | 6 | 317.9 | 302.1 | -15.8 |
| other | cold | 10 | 0.7 | 0.9 | +0.2 **loss** |
| other | native | 15 | 0.1 | 0.1 | -0.0 |
| test | cold | 7 | 566.9 | 375.9 | -191.0 |
| typecheck | cold | 1 | 13.2 | 22.2 | +9.1 **loss** |
| typecheck | warm-proc | 3 | 35.8 | 2.0 | -33.8 |

### keel vs baseline on the same calls

normalised output identical: **32 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 8 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| TEST VERDICT differs | 1 | s502 #7 `timeout 600 node_modules/.bin/vitest --run package` FAIL only on baseline -; only on keel -; summary ['Tests  280 passed \| 1 skipped (281)'] / - |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **40 / 43**; unexplained or verdict-changing differences: **1**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#16 | lint | cold | 121.0 | 167.5 | 61.5 | 106.0 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s016#3 | test | cold | 120.0 | 144.3 | 77.4 | 66.9 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#7 | typecheck | cold | 13.2 | 22.2 | 22.2 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s502#7 | test | cold | 17.8 | 24.1 | 24.1 | 0.0 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s502#14 | install | cold | 0.6 | 0.9 | 0.9 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |
| s016#9 | lint | cold | 1.6 | 1.9 | 1.9 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s502#9 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `ls -la node_modules/@excalidraw/ && ls -ld /home/user/excali` |
| s502#11 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `ls -la ./node_modules/.pnpm/@excalidraw+eslint-config@1.0.3_` |
| s502#10 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `cd ./node_modules/.pnpm/@excalidraw+eslint-config@1.0.3_*/no` |
| s502#1 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |

## 13:04 UTC micro-20261203T125915Z handlers: [{"name": "memo-tsc-1", "pattern": "^\\s*pnpm (run )?test:typecheck\\s*$", "tool": "typecheck", "url": "http://127.0.0.1:7081", "how": "warm-proc", "argv": [], "timeout_s": 300, "hedge_ms": 1000}, {"name": "memo-tsc-2", "pattern": "^\\s*pnpm (run )?test:typecheck\\s*$", "tool": "typecheck", "url": "

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **864.7** |
| raw client wall s (incl. transport) | 950.9 | 867.9 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.3 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 43 (mismatch 27) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 25, native 15, warm-proc 3 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.26 / 1.26 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.74 / 195.77 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.01 / 0.14 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 64.72 / 146.59 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 1.84 / 27.84 (4) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 1.3 | +0.7 **loss** |
| lint | cold | 6 | 317.9 | 351.6 | +33.7 **loss** |
| other | cold | 10 | 0.7 | 1.0 | +0.4 **loss** |
| other | native | 15 | 0.1 | 0.0 | -0.0 |
| test | cold | 7 | 566.9 | 480.2 | -86.7 |
| typecheck | cold | 1 | 13.2 | 27.8 | +14.7 **loss** |
| typecheck | warm-proc | 3 | 35.8 | 2.7 | -33.1 |

### keel vs baseline on the same calls

normalised output identical: **33 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 8 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **41 / 43**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#16 | lint | cold | 121.0 | 195.8 | 74.5 | 121.3 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s016#3 | test | cold | 120.0 | 146.6 | 81.9 | 64.7 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#7 | typecheck | cold | 13.2 | 27.8 | 27.8 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s012#12 | test | cold | 5.4 | 11.0 | 11.0 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#13 | test | cold | 6.0 | 11.3 | 11.3 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s016#8 | lint | cold | 107.5 | 111.8 | 65.1 | 46.7 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s502#7 | test | cold | 17.8 | 21.7 | 21.7 | 0.0 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#10 | lint | cold | 40.4 | 41.4 | 41.4 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s502#14 | install | cold | 0.6 | 1.3 | 1.3 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |
| s016#9 | lint | cold | 1.6 | 1.7 | 1.7 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |

