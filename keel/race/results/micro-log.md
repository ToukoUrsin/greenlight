## 11:14 UTC micro-20261203T111037Z

### Calls finished on both sides (34): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 34 (0) | 34 (0) |
| **total tool-wait s** | **437.5** | **642.5** |
| raw client wall s (incl. transport) | 448.5 | 645.0 |
| transport s = client wall - server ms (excluded above, both sides) | 11.0 | 2.5 |
| identical to recorded output / compared | 13 / 34 (mismatch 21) | 13 / 34 (mismatch 21) |
| same exit code | 34 / 34 | 34 / 34 |
| served how | cold 34 | cold 34 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.69 / 0.69 (1) |
| lint p50 / p95 s (n) | 1.04 / 1.04 (1) | 1.48 / 1.48 (1) |
| other p50 / p95 s (n) | 0.01 / 0.09 (24) | 0.01 / 0.42 (24) |
| test p50 / p95 s (n) | 118.50 / 139.00 (5) | 127.75 / 169.09 (5) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (3) | 17.45 / 84.36 (3) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 0.7 | +0.1 **loss** |
| lint | cold | 1 | 1.0 | 1.5 | +0.4 **loss** |
| other | cold | 24 | 0.7 | 2.8 | +2.0 **loss** |
| test | cold | 5 | 400.7 | 525.4 | +124.7 **loss** |
| typecheck | cold | 3 | 34.5 | 112.1 | +77.7 **loss** |

### keel vs baseline on the same calls

normalised output identical: **26 / 34**, same exit code: 34 / 34

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 6 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| unexplained | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la` line 69: baseline `drwxr-xr-x  9 user user  4096 Dec  3 09:48 .` / keel `drwxr-xr-x 9 user user  4096 Dec  3 10:53 .` |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping ls -l metadata: **32 / 34**; unexplained or verdict-changing differences: **1**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#7 | test | cold | 17.8 | 127.8 | 11.8 | 115.9 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#7 | typecheck | cold | 13.2 | 84.4 | 14.9 | 69.5 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s012#3 | test | cold | 139.0 | 169.1 | 58.1 | 111.0 | `timeout 900000 pnpm test:app --watch=false 2>&1 \| grep -v "^` |
| s012#12 | test | cold | 5.4 | 30.5 | 4.8 | 25.7 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s016#3 | test | cold | 120.0 | 127.8 | 58.2 | 69.5 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s012#2 | typecheck | cold | 11.3 | 17.4 | 17.4 | 0.0 | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s502#13 | other | cold | 0.5 | 1.5 | 1.5 | 0.0 | `find -L node_modules/.pnpm -maxdepth 6 -path '*typescript-es` |
| s502#15 | lint | cold | 1.0 | 1.5 | 1.5 | 0.0 | `timeout 600 node_modules/.bin/eslint --max-warnings=0 --ext ` |
| s016#2 | other | cold | 0.0 | 0.4 | 0.4 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s502#8 | typecheck | cold | 10.0 | 10.3 | 10.3 | 0.0 | `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log 2>&1; echo` |

## 11:28 UTC micro-20261203T112119Z

### Calls finished on both sides (38): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 38 (0) | 38 (0) |
| **total tool-wait s** | **651.4** | **1134.7** |
| raw client wall s (incl. transport) | 663.6 | 1138.2 |
| transport s = client wall - server ms (excluded above, both sides) | 12.2 | 3.4 |
| identical to recorded output / compared | 16 / 38 (mismatch 22) | 16 / 38 (mismatch 22) |
| same exit code | 38 / 38 | 38 / 38 |
| served how | cold 38 | cold 15, memo 21, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.01 / 0.01 (1) |
| lint p50 / p95 s (n) | 1.04 / 46.30 (2) | 0.04 / 60.15 (2) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.02 / 139.78 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 93.14 / 240.04 (7) |
| typecheck p50 / p95 s (n) | 11.32 / 14.52 (3) | 0.53 / 8.70 (3) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | memo | 1 | 0.6 | 0.0 | -0.6 |
| lint | cold | 1 | 46.3 | 60.2 | +13.9 **loss** |
| lint | memo | 1 | 1.0 | 0.0 | -1.0 |
| other | cold | 8 | 0.1 | 0.6 | +0.5 **loss** |
| other | memo | 17 | 0.7 | 383.4 | +382.8 **loss** |
| test | cold | 6 | 549.1 | 643.8 | +94.7 **loss** |
| test | warm-proc | 1 | 17.8 | 37.0 | +19.2 **loss** |
| typecheck | memo | 2 | 21.3 | 0.9 | -20.4 |
| typecheck | warm-proc | 1 | 14.5 | 8.7 | -5.8 |

### keel vs baseline on the same calls

normalised output identical: **30 / 38**, same exit code: 38 / 38

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 6 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **37 / 38**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#6 | other | memo | 0.0 | 143.0 | - | - | `sed -n 1,60p packages/excalidraw/tests/charts.test.tsx && se` |
| s016#6 | other | memo | 0.0 | 139.8 | - | - | `sed -n 380,520p packages/excalidraw/data/library.ts; grep -n` |
| s016#3 | test | cold | 120.0 | 240.0 | 71.8 | 168.3 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s012#6 | other | memo | 0.0 | 99.7 | - | - | `sed -n 680,720p packages/excalidraw/tests/helpers/ui.ts; gre` |
| s502#3 | test | cold | 118.5 | 168.7 | 97.8 | 70.9 | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s502#7 | test | warm-proc | 17.8 | 37.0 | - | - | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s012#17 | lint | cold | 46.3 | 60.2 | 60.1 | 0.0 | `timeout 900000 pnpm test:code >/tmp/lint.log 2>&1; echo "tes` |
| s012#13 | test | cold | 6.0 | 11.7 | 11.7 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#12 | test | cold | 5.4 | 9.0 | 9.0 | 0.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#5 | other | memo | 0.0 | 0.4 | - | - | `grep -rn "queryStatsProperty" packages/excalidraw/tests/help` |

## 11:29 UTC micro-20261203T112238Z

### Calls finished on both sides (30): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 30 (0) | 30 (0) |
| **total tool-wait s** | **428.1** | **922.5** |
| raw client wall s (incl. transport) | 436.6 | 925.3 |
| transport s = client wall - server ms (excluded above, both sides) | 8.5 | 2.8 |
| identical to recorded output / compared | 12 / 30 (mismatch 18) | 12 / 30 (mismatch 18) |
| same exit code | 30 / 30 | 30 / 30 |
| served how | cold 30 | cold 12, memo 16, warm-proc 2 |
| other p50 / p95 s (n) | 0.01 / 0.01 (22) | 0.02 / 89.42 (22) |
| test p50 / p95 s (n) | 17.80 / 139.00 (6) | 99.72 / 143.05 (6) |
| typecheck p50 / p95 s (n) | 9.99 / 11.32 (2) | 0.26 / 0.45 (2) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 7 | 0.1 | 264.6 | +264.6 **loss** |
| other | memo | 15 | 0.1 | 147.6 | +147.5 **loss** |
| test | cold | 5 | 388.8 | 509.4 | +120.6 **loss** |
| test | warm-proc | 1 | 17.8 | 0.1 | -17.7 |
| typecheck | memo | 1 | 10.0 | 0.3 | -9.7 |
| typecheck | warm-proc | 1 | 11.3 | 0.4 | -10.9 |

### keel vs baseline on the same calls

normalised output identical: **23 / 30**, same exit code: 30 / 30

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 5 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **29 / 30**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s016#1 | other | cold | 0.0 | 161.1 | 0.0 | 161.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s012#13 | test | cold | 6.0 | 116.5 | 5.5 | 111.0 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s502#1 | other | cold | 0.0 | 89.4 | 0.0 | 89.4 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s016#6 | other | memo | 0.0 | 86.7 | - | - | `sed -n 380,520p packages/excalidraw/data/library.ts; grep -n` |
| s502#6 | other | memo | 0.0 | 36.9 | - | - | `sed -n 1,60p packages/excalidraw/tests/charts.test.tsx && se` |
| s502#3 | test | cold | 118.5 | 143.0 | 71.5 | 71.6 | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s016#3 | test | cold | 120.0 | 139.8 | 68.7 | 71.1 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s012#1 | other | cold | 0.0 | 13.9 | 0.0 | 13.9 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s012#10 | other | memo | 0.0 | 11.7 | - | - | `sed -n 60,115p packages/excalidraw/components/Stats/index.ts` |
| s012#9 | other | memo | 0.0 | 9.0 | - | - | `sed -n 180,320p packages/excalidraw/components/Stats/index.t` |

## 11:39 UTC micro-20261203T113228Z

### Calls finished on both sides (22): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 22 (0) | 22 (0) |
| **total tool-wait s** | **294.9** | **938.2** |
| raw client wall s (incl. transport) | 301.1 | 940.2 |
| transport s = client wall - server ms (excluded above, both sides) | 6.1 | 2.1 |
| identical to recorded output / compared | 10 / 22 (mismatch 12) | 9 / 22 (mismatch 13) |
| same exit code | 22 / 22 | 22 / 22 |
| served how | cold 22 | cold 9, memo 12, warm-proc 1 |
| other p50 / p95 s (n) | 0.01 / 0.01 (16) | 0.00 / 126.03 (16) |
| test p50 / p95 s (n) | 119.96 / 139.00 (4) | 162.71 / 327.22 (4) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (2) | 0.43 / 25.86 (2) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 4 | 0.0 | 304.9 | +304.8 **loss** |
| other | memo | 12 | 0.1 | 16.3 | +16.3 **loss** |
| test | cold | 4 | 270.3 | 590.6 | +320.3 **loss** |
| typecheck | cold | 1 | 13.2 | 25.9 | +12.7 **loss** |
| typecheck | warm-proc | 1 | 11.3 | 0.4 | -10.9 |

### keel vs baseline on the same calls

normalised output identical: **16 / 22**, same exit code: 22 / 22

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 3 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **20 / 22**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s016#3 | test | cold | 120.0 | 327.2 | 74.0 | 253.2 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s502#1 | other | cold | 0.0 | 178.3 | 0.0 | 178.3 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s012#12 | test | cold | 5.4 | 162.7 | 5.4 | 157.3 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s012#1 | other | cold | 0.0 | 126.0 | 0.0 | 126.0 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s016#7 | typecheck | cold | 13.2 | 25.9 | 25.9 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s012#8 | other | memo | 0.0 | 9.3 | - | - | `grep -rn "elementStats\\|exc-stats__row\\|exc-stats\b" package` |
| s012#7 | other | memo | 0.0 | 7.0 | - | - | `sed -n 200,260p packages/excalidraw/components/Stats/DragInp` |
| s012#13 | test | cold | 6.0 | 8.1 | 5.4 | 2.7 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s016#2 | other | cold | 0.0 | 0.5 | 0.5 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s016#1 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |

## 11:47 UTC micro-20261203T114124Z handlers: [{"name": "warm-test", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail|h

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **752.1** |
| raw client wall s (incl. transport) | 950.9 | 756.7 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 4.6 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 16 / 43 (mismatch 27) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 17, memo 20, warm-proc 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.79 / 0.79 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 47.61 / 213.44 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.00 / 0.14 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 21.19 / 114.30 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 2.39 / 15.35 (4) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 0.8 | +0.2 **loss** |
| lint | cold | 5 | 316.9 | 391.5 | +74.6 **loss** |
| lint | memo | 1 | 1.0 | 0.0 | -1.0 |
| other | cold | 7 | 0.1 | 0.2 | +0.2 **loss** |
| other | memo | 18 | 0.7 | 0.3 | -0.4 |
| test | cold | 3 | 150.4 | 96.1 | -54.3 |
| test | warm-proc | 4 | 416.6 | 244.2 | -172.3 |
| typecheck | cold | 1 | 13.2 | 15.3 | +2.2 **loss** |
| typecheck | memo | 1 | 10.0 | 0.4 | -9.6 |
| typecheck | warm-proc | 2 | 25.8 | 3.2 | -22.7 |

### keel vs baseline on the same calls

normalised output identical: **33 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 7 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| TEST VERDICT differs | 1 | s502 #7 `timeout 600 node_modules/.bin/vitest --run package` FAIL only on baseline -; only on keel -; summary ['Tests  280 passed \| 1 skipped (281)'] / - |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **41 / 43**; unexplained or verdict-changing differences: **1**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#16 | lint | cold | 121.0 | 213.4 | 77.3 | 136.2 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s016#10 | lint | cold | 40.4 | 47.6 | 47.6 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s012#17 | lint | cold | 46.3 | 52.3 | 52.0 | 0.2 | `timeout 900000 pnpm test:code >/tmp/lint.log 2>&1; echo "tes` |
| s502#7 | test | warm-proc | 17.8 | 21.2 | - | - | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#7 | typecheck | cold | 13.2 | 15.3 | 15.3 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s016#9 | lint | cold | 1.6 | 1.8 | 1.8 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s502#14 | install | cold | 0.6 | 0.8 | 0.8 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |
| s016#2 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s012#1 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s502#2 | other | memo | 0.0 | 0.0 | - | - | `sed -n 80,200p package.json && cat AGENTS.md && ls node_modu` |

## 11:50 UTC micro-20261203T114338Z handlers: [{"name": "warm-test", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail|h

### Calls finished on both sides (33): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 33 (0) | 33 (0) |
| **total tool-wait s** | **784.1** | **989.9** |
| raw client wall s (incl. transport) | 794.8 | 993.2 |
| transport s = client wall - server ms (excluded above, both sides) | 10.7 | 3.3 |
| identical to recorded output / compared | 15 / 33 (mismatch 18) | 15 / 33 (mismatch 18) |
| same exit code | 33 / 33 | 33 / 33 |
| served how | cold 33 | cold 12, memo 16, warm-proc 5 |
| lint p50 / p95 s (n) | 46.30 / 107.55 (4) | 64.91 / 111.44 (4) |
| other p50 / p95 s (n) | 0.01 / 0.01 (20) | 0.00 / 78.74 (20) |
| test p50 / p95 s (n) | 118.50 / 160.29 (6) | 4.96 / 150.05 (6) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (3) | 2.39 / 27.33 (3) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| lint | cold | 4 | 195.9 | 225.9 | +30.1 **loss** |
| other | cold | 4 | 0.0 | 300.8 | +300.8 **loss** |
| other | memo | 16 | 0.1 | 0.0 | -0.1 |
| test | cold | 3 | 150.4 | 133.0 | -17.4 |
| test | warm-proc | 3 | 398.8 | 298.3 | -100.4 |
| typecheck | cold | 1 | 13.2 | 27.3 | +14.2 **loss** |
| typecheck | warm-proc | 2 | 25.8 | 4.5 | -21.4 |

### keel vs baseline on the same calls

normalised output identical: **27 / 33**, same exit code: 33 / 33

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 4 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **32 / 33**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#1 | other | cold | 0.0 | 210.8 | 0.0 | 210.8 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s012#1 | other | cold | 0.0 | 78.7 | 0.0 | 78.7 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s502#3 | test | warm-proc | 118.5 | 150.0 | - | - | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s016#10 | lint | cold | 40.4 | 64.9 | 64.9 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#7 | typecheck | cold | 13.2 | 27.3 | 27.3 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s016#1 | other | cold | 0.0 | 11.0 | 0.0 | 11.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s016#8 | lint | cold | 107.5 | 111.4 | 73.2 | 38.2 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s012#17 | lint | cold | 46.3 | 47.4 | 47.4 | 0.0 | `timeout 900000 pnpm test:code >/tmp/lint.log 2>&1; echo "tes` |
| s016#9 | lint | cold | 1.6 | 2.2 | 2.2 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#2 | other | cold | 0.0 | 0.2 | 0.2 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |

## 11:57 UTC micro-20261203T115134Z handlers: [{"name": "warm-test", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail|h

### Calls finished on both sides (39): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 39 (0) | 39 (0) |
| **total tool-wait s** | **772.5** | **503.6** |
| raw client wall s (incl. transport) | 785.7 | 535.4 |
| transport s = client wall - server ms (excluded above, both sides) | 13.2 | 31.8 |
| identical to recorded output / compared | 16 / 39 (mismatch 23) | 16 / 39 (mismatch 23) |
| same exit code | 39 / 39 | 39 / 39 |
| served how | cold 39 | cold 22, memo 11, warm-proc 6 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 0.01 / 0.01 (1) |
| lint p50 / p95 s (n) | 46.30 / 121.02 (3) | 45.17 / 119.29 (3) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.01 / 0.16 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 4.25 / 246.28 (7) |
| typecheck p50 / p95 s (n) | 11.32 / 14.52 (3) | 0.44 / 2.43 (3) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | memo | 1 | 0.6 | 0.0 | -0.6 |
| lint | cold | 2 | 167.3 | 164.5 | -2.9 |
| lint | memo | 1 | 1.0 | 0.0 | -1.0 |
| other | cold | 17 | 0.2 | 0.4 | +0.2 **loss** |
| other | memo | 8 | 0.5 | 0.3 | -0.2 |
| test | cold | 3 | 150.4 | 65.9 | -84.5 |
| test | warm-proc | 4 | 416.6 | 269.4 | -147.2 |
| typecheck | memo | 1 | 10.0 | 0.4 | -9.6 |
| typecheck | warm-proc | 2 | 25.8 | 2.7 | -23.2 |

### keel vs baseline on the same calls

normalised output identical: **31 / 39**, same exit code: 39 / 39

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 6 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **38 / 39**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s012#15 | test | warm-proc | 160.3 | 246.3 | - | - | `timeout 900000 pnpm test:app --watch=false 2>&1 \| sed 's/\x1` |
| s016#2 | other | cold | 0.0 | 0.2 | 0.2 | 0.0 | `sed -n 60,200p package.json; cat AGENTS.md; ls -la excalidra` |
| s502#2 | other | memo | 0.0 | 0.0 | - | - | `sed -n 80,200p package.json && cat AGENTS.md && ls node_modu` |
| s502#9 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la node_modules/@excalidraw/ && ls -ld /home/user/excali` |
| s502#1 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s016#1 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s502#10 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `cd ./node_modules/.pnpm/@excalidraw+eslint-config@1.0.3_*/no` |
| s012#5 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `grep -rn "queryStatsProperty" packages/excalidraw/tests/help` |
| s012#6 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `sed -n 680,720p packages/excalidraw/tests/helpers/ui.ts; gre` |
| s012#11 | other | cold | 0.0 | 0.0 | 0.0 | 0.0 | `sed -n 80,130p packages/excalidraw/components/Stats/stats.te` |

## 12:01 UTC micro-20261203T115408Z handlers: [{"name": "warm-test", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail|h

### Calls finished on both sides (30): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 30 (0) | 30 (0) |
| **total tool-wait s** | **579.4** | **1067.6** |
| raw client wall s (incl. transport) | 588.9 | 1070.2 |
| transport s = client wall - server ms (excluded above, both sides) | 9.5 | 2.6 |
| identical to recorded output / compared | 12 / 30 (mismatch 18) | 10 / 30 (mismatch 20) |
| same exit code | 30 / 30 | 30 / 30 |
| served how | cold 30 | cold 12, memo 16, warm-proc 2 |
| lint p50 / p95 s (n) | 40.42 / 107.55 (3) | 67.23 / 121.22 (3) |
| other p50 / p95 s (n) | 0.01 / 0.01 (20) | 0.00 / 130.75 (20) |
| test p50 / p95 s (n) | 119.96 / 139.00 (4) | 173.80 / 237.34 (4) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (3) | 2.68 / 26.72 (3) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| lint | cold | 3 | 149.6 | 190.9 | +41.3 **loss** |
| other | cold | 5 | 0.1 | 176.1 | +176.0 **loss** |
| other | memo | 15 | 0.1 | 131.1 | +131.0 **loss** |
| test | cold | 3 | 275.3 | 366.4 | +91.1 **loss** |
| test | warm-proc | 1 | 120.0 | 173.8 | +53.8 **loss** |
| typecheck | cold | 1 | 13.2 | 26.7 | +13.6 **loss** |
| typecheck | memo | 1 | 10.0 | 0.0 | -9.9 |
| typecheck | warm-proc | 1 | 11.3 | 2.7 | -8.6 |

### keel vs baseline on the same calls

normalised output identical: **21 / 30**, same exit code: 30 / 30

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 5 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s016 #7 `npx vitest --watch=false packages/excalidraw/tests`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 1 | s016 #2 `sed -n 60,200p package.json; cat AGENTS.md; ls -la`  |
| TEST VERDICT differs | 1 | s502 #7 `timeout 600 node_modules/.bin/vitest --run package` FAIL only on baseline -; only on keel -; summary ['Tests  280 passed \| 1 skipped (281)'] / ['Test Files  7 passed (7)'] |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **27 / 30**; unexplained or verdict-changing differences: **1**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s012#1 | other | cold | 0.0 | 173.9 | 0.0 | 173.9 | `ls -la && cat package.json \| head -80 && ls packages excalid` |
| s012#5 | other | memo | 0.0 | 130.7 | - | - | `grep -rn "queryStatsProperty" packages/excalidraw/tests/help` |
| s502#3 | test | cold | 118.5 | 237.3 | 69.7 | 167.7 | `timeout 900 node_modules/.bin/vitest --run 2>&1 \| tail -150` |
| s016#3 | test | warm-proc | 120.0 | 173.8 | - | - | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#10 | lint | cold | 40.4 | 67.2 | 67.1 | 0.1 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#8 | lint | cold | 107.5 | 121.2 | 79.9 | 41.4 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s016#7 | typecheck | cold | 13.2 | 26.7 | 26.7 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s502#7 | test | cold | 17.8 | 23.7 | 23.5 | 0.1 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s502#1 | other | cold | 0.0 | 2.0 | 0.0 | 1.9 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s016#9 | lint | cold | 1.6 | 2.4 | 2.4 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |

## 12:54 UTC micro-20261203T124719Z handlers: []

### Calls finished on both sides (90): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 90 (0) | 90 (0) |
| **total tool-wait s** | **1372.7** | **1742.0** |
| raw client wall s (incl. transport) | 1407.3 | 1749.7 |
| transport s = client wall - server ms (excluded above, both sides) | 34.6 | 7.7 |
| identical to recorded output / compared | 40 / 90 (mismatch 50) | 42 / 90 (mismatch 48) |
| same exit code | 88 / 90 | 88 / 90 |
| served how | cold 90 | cold 7, traced 83 |
| lint p50 / p95 s (n) | 2.94 / 2.94 (1) | 2.99 / 2.99 (1) |
| other p50 / p95 s (n) | 0.01 / 0.04 (63) | 0.02 / 0.05 (63) |
| test p50 / p95 s (n) | 12.74 / 191.90 (23) | 11.78 / 344.69 (23) |
| typecheck p50 / p95 s (n) | 11.32 / 27.64 (3) | 12.32 / 23.86 (3) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| lint | traced | 1 | 2.9 | 3.0 | +0.0 |
| other | traced | 63 | 1.0 | 1.6 | +0.6 **loss** |
| test | cold | 6 | 958.2 | 1274.8 | +316.6 **loss** |
| test | traced | 17 | 371.6 | 426.4 | +54.8 **loss** |
| typecheck | cold | 1 | 11.3 | 12.3 | +1.0 **loss** |
| typecheck | traced | 2 | 27.7 | 23.9 | -3.8 |

### keel vs baseline on the same calls

normalised output identical: **73 / 90**, same exit code: 90 / 90

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 11 | s001 #1 `ls -la && cat package.json \| head -80 && (git stat`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 3 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| TEST VERDICT differs | 1 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|` FAIL only on baseline -; only on keel ['export > exports SVG at the export scale <D>']; summary ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **86 / 90**; unexplained or verdict-changing differences: **1**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s006#3 | test | cold | 132.4 | 405.1 | 60.7 | 344.3 | `timeout 900 node_modules/.bin/vitest run 2>&1 \| tail -150` |
| s003#3 | test | cold | 112.9 | 344.7 | 73.4 | 271.3 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s004#1 | test | traced | 191.9 | 271.6 | 62.2 | 209.4 | `ls && cat package.json \| head -60 && (pnpm test:update --run` |
| s008#3 | test | cold | 189.4 | 209.2 | 51.5 | 157.7 | `timeout 580000 npx vitest run --watch=false 2>&1 \| tail -150` |
| s002#2 | test | cold | 151.4 | 157.8 | 53.0 | 104.8 | `grep -E '"(test[^"]*\|lint[^"]*\|fix)"' package.json; timeout ` |
| s004#17 | test | traced | 8.0 | 11.1 | 11.0 | 0.1 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s012#2 | typecheck | cold | 11.3 | 12.3 | 12.3 | 0.0 | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s004#16 | test | traced | 6.9 | 7.6 | 7.4 | 0.2 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s504#4 | test | traced | 1.7 | 2.0 | 2.0 | 0.1 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s004#30 | test | traced | 2.4 | 2.4 | 2.4 | 0.1 | `timeout 300 pnpm vitest run packages/element/src/__tests__/t` |

## 12:54 UTC micro-20261203T124722Z handlers: []

### Calls finished on both sides (76): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 76 (0) | 76 (0) |
| **total tool-wait s** | **951.2** | **1251.0** |
| raw client wall s (incl. transport) | 979.7 | 1258.0 |
| transport s = client wall - server ms (excluded above, both sides) | 28.6 | 7.1 |
| identical to recorded output / compared | 36 / 76 (mismatch 40) | 36 / 76 (mismatch 40) |
| same exit code | 74 / 76 | 74 / 76 |
| served how | cold 76 | cold 76 |
| other p50 / p95 s (n) | 0.01 / 0.03 (55) | 0.03 / 0.08 (55) |
| test p50 / p95 s (n) | 10.29 / 191.90 (18) | 12.78 / 289.91 (18) |
| typecheck p50 / p95 s (n) | 11.32 / 13.16 (3) | 14.51 / 25.34 (3) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 55 | 0.8 | 2.0 | +1.2 **loss** |
| test | cold | 18 | 925.9 | 1209.1 | +283.2 **loss** |
| typecheck | cold | 3 | 24.5 | 39.9 | +15.4 **loss** |

### keel vs baseline on the same calls

normalised output identical: **62 / 76**, same exit code: 76 / 76

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 10 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 2 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **74 / 76**; unexplained or verdict-changing differences: **0**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s003#3 | test | cold | 112.9 | 362.3 | 72.4 | 289.9 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s016#3 | test | cold | 120.0 | 289.9 | 70.8 | 219.1 | `timeout 600000 npx vitest --watch=false 2>&1 \| tail -120` |
| s016#7 | typecheck | cold | 13.2 | 25.3 | 25.3 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s004#23 | test | cold | 7.1 | 12.8 | 12.8 | 0.0 | `cp packages/element/src/dragElements.ts /tmp/dragElements.ba` |
| s004#17 | test | cold | 8.0 | 12.6 | 12.5 | 0.0 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s504#3 | test | cold | 10.3 | 14.8 | 14.8 | 0.0 | `timeout 600000 npx vitest run --reporter=dot --no-color pack` |
| s004#29 | test | cold | 12.7 | 16.9 | 16.9 | 0.0 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s012#2 | typecheck | cold | 11.3 | 14.5 | 14.5 | 0.0 | `grep -n '"test\\|"fix\\|"lint' package.json; timeout 900000 pn` |
| s001#2 | test | cold | 216.6 | 219.1 | 85.3 | 133.9 | `grep -n '"test' package.json; timeout 580 pnpm test:app --ru` |
| s504#4 | test | cold | 1.7 | 4.1 | 4.1 | 0.0 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |

## 13:02 UTC micro-20261203T125636Z handlers: [{"name": "memo-test-1", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail

### Calls finished on both sides (210): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **1900.9** |
| raw client wall s (incl. transport) | 4652.2 | 1917.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 17.0 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 99 / 210 (mismatch 111) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 185, warm-proc 25 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 56.68 / 56.68 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.76 / 1.11 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 1.52 / 67.08 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.04 / 0.13 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 7.08 / 99.36 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 0.94 / 14.50 (12) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 1 | 166.8 | 56.7 | -110.2 |
| install | cold | 2 | 1.7 | 1.9 | +0.2 **loss** |
| lint | cold | 16 | 481.7 | 219.1 | -262.6 |
| other | cold | 124 | 58.5 | 53.6 | -4.9 |
| test | cold | 39 | 2209.1 | 1194.5 | -1014.6 |
| test | warm-proc | 16 | 1467.3 | 323.1 | -1144.2 |
| typecheck | cold | 3 | 40.8 | 27.7 | -13.1 |
| typecheck | warm-proc | 9 | 135.7 | 24.3 | -111.3 |

### keel vs baseline on the same calls

normalised output identical: **177 / 210**, same exit code: 210 / 210

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 21 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 8 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| TEST VERDICT differs | 1 | s006 #3 `timeout 900 node_modules/.bin/vitest run 2>&1 \| ta` FAIL only on baseline ['Test <MermaidToExcalidraw/> > should open mermaid popup when active tool is mermaid <D>', 'Test <MermaidToExcalidraw/> > should show a load error when a diagram chunk fails to load <D>']; only on keel ["mermaid labels measured with the host's render environment > when inserting from the mermaid dialog <D>"]; summary ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **200 / 210**; unexplained or verdict-changing differences: **1**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s003#7 | test | cold | 7.2 | 63.6 | 6.3 | 57.2 | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s006#13 | test | cold | 5.7 | 56.1 | 5.4 | 50.7 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s016#10 | lint | cold | 40.4 | 44.2 | 44.2 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s002#20 | test | cold | 3.8 | 6.1 | 6.1 | 0.0 | `sed -i 's/API.getElements()/window.h.elements/; s/API.getApp` |
| s002#18 | test | cold | 3.8 | 5.5 | 5.5 | 0.0 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s016#7 | typecheck | cold | 13.2 | 14.5 | 14.5 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s003#21 | test | cold | 5.8 | 7.0 | 7.0 | 0.0 | `timeout 600 npx vitest run packages/excalidraw/tests/drawSha` |
| s001#11 | other | cold | 33.9 | 35.0 | 35.0 | 0.0 | `for i in 1 2 3; do timeout 300 pnpm exec vitest --run packag` |
| s003#23 | lint | cold | 1.4 | 2.3 | 2.3 | 0.0 | `ls -la node_modules/@typescript-eslint 2>/dev/null; ls -la n` |
| s002#12 | test | cold | 10.7 | 11.5 | 11.5 | 0.0 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |

## 13:07 UTC micro-20261203T130034Z handlers: []

### Calls finished on both sides (170): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 170 (0) | 170 (0) |
| **total tool-wait s** | **2867.1** | **2095.8** |
| raw client wall s (incl. transport) | 2936.0 | 2107.1 |
| transport s = client wall - server ms (excluded above, both sides) | 68.9 | 11.2 |
| identical to recorded output / compared | 80 / 170 (mismatch 90) | 80 / 170 (mismatch 90) |
| same exit code | 168 / 170 | 168 / 170 |
| served how | cold 170 | cold 7, dedupe 1, memo 64, memo-state 12, traced 86 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.14 / 1.31 (2) |
| lint p50 / p95 s (n) | 3.37 / 107.55 (10) | 6.61 / 283.31 (10) |
| other p50 / p95 s (n) | 0.01 / 0.04 (107) | 0.01 / 0.22 (107) |
| test p50 / p95 s (n) | 10.66 / 191.90 (43) | 0.28 / 136.14 (43) |
| typecheck p50 / p95 s (n) | 13.16 / 39.52 (8) | 44.22 / 97.23 (8) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | traced | 2 | 1.7 | 2.5 | +0.7 **loss** |
| lint | cold | 2 | 163.6 | 342.7 | +179.1 **loss** |
| lint | traced | 8 | 95.3 | 152.5 | +57.2 **loss** |
| other | memo | 52 | 0.8 | 0.1 | -0.8 |
| other | traced | 55 | 1.2 | 5.7 | +4.5 **loss** |
| test | cold | 1 | 112.9 | 274.3 | +161.4 **loss** |
| test | dedupe | 1 | 162.3 | 136.1 | -26.2 |
| test | memo | 11 | 109.3 | 1.0 | -108.3 |
| test | memo-state | 11 | 1778.3 | 0.5 | -1777.8 |
| test | traced | 19 | 325.9 | 887.4 | +561.4 **loss** |
| typecheck | cold | 4 | 63.5 | 197.4 | +133.9 **loss** |
| typecheck | memo | 1 | 0.0 | 0.0 | -0.0 |
| typecheck | memo-state | 1 | 11.3 | 0.0 | -11.3 |
| typecheck | traced | 2 | 40.8 | 95.5 | +54.7 **loss** |

### keel vs baseline on the same calls

normalised output identical: **138 / 170**, same exit code: 170 / 170

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 19 | s001 #1 `ls -la && cat package.json \| head -80 && (git stat`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 7 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| unexplained | 2 | s502 #8 `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log ` line 1: baseline `tsc exit 0` / keel `$ tsc` |
| TEST VERDICT differs | 1 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|` FAIL only on baseline -; only on keel ['export > exports SVG at the export scale <D>']; summary ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **159 / 170**; unexplained or verdict-changing differences: **3**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s504#17 | test | traced | 156.0 | 331.8 | 61.0 | 270.8 | `cd .; timeout 600000 npx vitest run --reporter=dot --no-colo` |
| s016#8 | lint | cold | 107.5 | 283.3 | 56.6 | 226.7 | `npx eslint --max-warnings=0 --ext .js,.ts,.tsx packages/exca` |
| s003#3 | test | cold | 112.9 | 274.3 | 66.0 | 208.3 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s001#7 | typecheck | cold | 39.5 | 97.2 | 20.7 | 76.5 | `(pnpm test:typecheck > /tmp/tc.log 2>&1; echo "typecheck exi` |
| s006#16 | test | traced | 9.8 | 63.8 | 15.5 | 48.2 | `timeout 900 node_modules/.bin/vitest run packages/excalidraw` |
| s012#12 | test | traced | 5.4 | 57.2 | 10.8 | 46.5 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s002#10 | test | traced | 6.7 | 55.2 | 12.7 | 42.5 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s504#4 | test | traced | 1.7 | 44.3 | 3.1 | 41.2 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s004#17 | test | traced | 8.0 | 49.6 | 12.3 | 37.3 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s016#7 | typecheck | traced | 13.2 | 49.2 | 34.7 | 14.5 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |

## 13:07 UTC micro-20261203T130037Z handlers: []

### Calls finished on both sides (147): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 147 (0) | 147 (0) |
| **total tool-wait s** | **2295.0** | **1677.4** |
| raw client wall s (incl. transport) | 2352.2 | 1689.4 |
| transport s = client wall - server ms (excluded above, both sides) | 57.2 | 12.0 |
| identical to recorded output / compared | 65 / 147 (mismatch 82) | 63 / 147 (mismatch 84) |
| same exit code | 145 / 147 | 145 / 147 |
| served how | cold 147 | cold 93, dedupe 1, memo 43, memo-state 10 |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 1.10 / 1.68 (2) |
| lint p50 / p95 s (n) | 3.32 / 37.73 (6) | 6.14 / 68.74 (6) |
| other p50 / p95 s (n) | 0.01 / 0.04 (98) | 0.02 / 0.08 (98) |
| test p50 / p95 s (n) | 12.74 / 191.90 (34) | 13.97 / 95.39 (34) |
| typecheck p50 / p95 s (n) | 13.16 / 39.52 (7) | 27.53 / 54.81 (7) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 2 | 1.7 | 2.8 | +1.1 **loss** |
| lint | cold | 6 | 53.3 | 97.5 | +44.2 **loss** |
| other | cold | 57 | 1.4 | 2.9 | +1.5 **loss** |
| other | memo | 41 | 0.6 | 0.1 | -0.5 |
| test | cold | 23 | 490.9 | 1292.7 | +801.9 **loss** |
| test | dedupe | 1 | 216.8 | 95.4 | -121.4 |
| test | memo | 1 | 0.0 | 0.0 | -0.0 |
| test | memo-state | 9 | 1414.6 | 0.3 | -1414.3 |
| typecheck | cold | 5 | 104.3 | 185.7 | +81.4 **loss** |
| typecheck | memo | 1 | 0.0 | 0.0 | -0.0 |
| typecheck | memo-state | 1 | 11.3 | 0.0 | -11.3 |

### keel vs baseline on the same calls

normalised output identical: **116 / 147**, same exit code: 147 / 147

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 18 | s016 #1 `ls -la && cat package.json \| head -60 && ls node_m`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 6 | s001 #2 `grep -n '"test' package.json; timeout 580 pnpm tes`  |
| TEST VERDICT differs | 2 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|` FAIL only on baseline -; only on keel ['export > exports SVG at the export scale <D>']; summary ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  1 failed \| 2969 passed \| 47 skipped \| 1 todo (3018)'] |
| unexplained | 2 | s502 #8 `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log ` line 1: baseline `tsc exit 0` / keel `$ tsc` |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **136 / 147**; unexplained or verdict-changing differences: **4**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s002#3 | test | cold | 146.8 | 402.5 | 66.9 | 335.6 | `timeout 900 pnpm exec vitest --run --reporter=dot 2>&1 \| sed` |
| s003#3 | test | cold | 112.9 | 335.7 | 69.9 | 265.9 | `timeout 900 npx vitest run 2>&1 \| tail -150` |
| s012#12 | test | cold | 5.4 | 57.6 | 11.2 | 46.4 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s004#5 | test | cold | 22.5 | 67.5 | 29.2 | 38.3 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s502#7 | test | cold | 17.8 | 60.6 | 28.8 | 31.8 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s016#7 | typecheck | cold | 13.2 | 54.8 | 37.0 | 17.8 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s504#4 | test | cold | 1.7 | 43.1 | 2.9 | 40.2 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s006#13 | test | cold | 5.7 | 37.1 | 10.0 | 27.1 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s006#26 | lint | cold | 37.7 | 68.7 | 68.7 | 0.0 | `timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext ` |
| s006#6 | test | cold | 8.9 | 32.0 | 15.5 | 16.4 | `timeout 600 node_modules/.bin/vitest run packages/excalidraw` |

## 13:11 UTC micro-20261203T130418Z handlers: [{"name": "memo-test-1", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail

### Calls finished on both sides (177): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 177 (0) | 177 (0) |
| **total tool-wait s** | **3476.5** | **1885.1** |
| raw client wall s (incl. transport) | 3550.1 | 1901.2 |
| transport s = client wall - server ms (excluded above, both sides) | 73.5 | 16.2 |
| identical to recorded output / compared | 79 / 177 (mismatch 98) | 79 / 177 (mismatch 98) |
| same exit code | 175 / 177 | 175 / 177 |
| served how | cold 177 | cold 8, traced 147, warm-proc 22 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 59.02 / 59.02 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.93 / 1.68 (2) |
| lint p50 / p95 s (n) | 3.32 / 107.55 (14) | 0.79 / 74.07 (14) |
| other p50 / p95 s (n) | 0.01 / 0.04 (108) | 0.10 / 0.21 (108) |
| test p50 / p95 s (n) | 14.22 / 191.90 (43) | 10.25 / 123.33 (43) |
| typecheck p50 / p95 s (n) | 13.16 / 27.64 (9) | 0.93 / 30.47 (9) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | cold | 1 | 166.8 | 59.0 | -107.8 |
| install | traced | 2 | 1.7 | 2.6 | +0.9 **loss** |
| lint | cold | 2 | 228.6 | 177.8 | -50.8 |
| lint | traced | 12 | 146.0 | 95.8 | -50.2 |
| other | traced | 108 | 2.0 | 12.6 | +10.7 **loss** |
| test | cold | 5 | 879.4 | 740.2 | -139.2 |
| test | traced | 22 | 655.9 | 565.3 | -90.6 |
| test | warm-proc | 16 | 1277.8 | 181.7 | -1096.1 |
| typecheck | traced | 3 | 40.8 | 44.6 | +3.8 **loss** |
| typecheck | warm-proc | 6 | 77.6 | 5.4 | -72.2 |

### keel vs baseline on the same calls

normalised output identical: **143 / 177**, same exit code: 177 / 177

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 21 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 8 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|`  |
| TEST VERDICT differs | 2 | s006 #3 `timeout 900 node_modules/.bin/vitest run 2>&1 \| ta` FAIL only on baseline ['Test <MermaidToExcalidraw/> > should open mermaid popup when active tool is mermaid <D>', 'Test <MermaidToExcalidraw/> > should show a load error when a diagram chunk fails to load <D>']; only on keel ["mermaid labels measured with the host's render environment > when inserting from the mermaid dialog <D>"]; summary ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  3 failed \| 2967 passed \| 47 skipped \| 1 todo (3018)'] |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **166 / 177**; unexplained or verdict-changing differences: **2**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s006#13 | test | traced | 5.7 | 115.6 | 8.8 | 106.8 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s002#2 | test | cold | 151.4 | 246.5 | 125.0 | 121.5 | `grep -E '"(test[^"]*\|lint[^"]*\|fix)"' package.json; timeout ` |
| s001#3 | test | cold | 216.8 | 261.0 | 127.3 | 133.7 | `timeout 580 pnpm test:app --run 2>&1 \| sed 's/\x1b\[[0-9;]*m` |
| s016#10 | lint | traced | 40.4 | 72.4 | 71.4 | 0.9 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#7 | typecheck | traced | 13.2 | 30.5 | 29.4 | 1.1 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s003#7 | test | traced | 7.2 | 21.3 | 20.4 | 0.9 | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s003#21 | test | traced | 5.8 | 17.7 | 17.5 | 0.3 | `timeout 600 npx vitest run packages/excalidraw/tests/drawSha` |
| s004#4 | test | traced | 14.2 | 22.5 | 22.1 | 0.4 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s004#5 | test | traced | 22.5 | 28.9 | 28.6 | 0.3 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |
| s004#17 | test | traced | 8.0 | 14.2 | 13.9 | 0.2 | `timeout 300 pnpm vitest run packages/excalidraw/tests/arrowE` |

## 13:37 UTC micro-20261203T133419Z handlers: [{"name": "memo-test-1", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail

### Calls finished on both sides (43): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 43 (0) | 43 (0) |
| **total tool-wait s** | **935.2** | **537.6** |
| raw client wall s (incl. transport) | 950.9 | 541.4 |
| transport s = client wall - server ms (excluded above, both sides) | 15.8 | 3.8 |
| identical to recorded output / compared | 17 / 43 (mismatch 26) | 17 / 43 (mismatch 26) |
| same exit code | 43 / 43 | 43 / 43 |
| served how | cold 43 | cold 31, memo 9, memo-state 1, warm-proc 2 |
| install p50 / p95 s (n) | 0.58 / 0.58 (1) | 1.04 / 1.04 (1) |
| lint p50 / p95 s (n) | 40.42 / 121.02 (6) | 1.81 / 82.06 (6) |
| other p50 / p95 s (n) | 0.01 / 0.09 (25) | 0.04 / 0.16 (25) |
| test p50 / p95 s (n) | 118.50 / 160.29 (7) | 14.44 / 153.78 (7) |
| typecheck p50 / p95 s (n) | 13.16 / 14.52 (4) | 13.63 / 15.96 (4) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| install | cold | 1 | 0.6 | 1.0 | +0.5 **loss** |
| lint | cold | 6 | 317.9 | 190.3 | -127.6 |
| other | cold | 16 | 0.7 | 1.4 | +0.7 **loss** |
| other | memo | 9 | 0.0 | 0.0 | -0.0 |
| test | cold | 6 | 427.9 | 313.8 | -114.2 |
| test | memo-state | 1 | 139.0 | 0.0 | -139.0 |
| typecheck | cold | 2 | 23.2 | 29.6 | +6.4 **loss** |
| typecheck | warm-proc | 2 | 25.8 | 1.4 | -24.5 |

### keel vs baseline on the same calls

normalised output identical: **34 / 43**, same exit code: 43 / 43

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 8 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| TEST VERDICT differs | 1 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| ` FAIL only on baseline -; only on keel ['ColorInput error handling > shows error for invalid hex length (too short) <D>', 'packages/excalidraw/tests/colorInput.test.tsx > ColorInput error handling > shows error for invalid hex length (too short)']; summary ['Tests  22 failed \| 2948 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  23 failed \| 2947 passed \| 47 skipped \| 1 todo (3018)'] |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **42 / 43**; unexplained or verdict-changing differences: **1**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s502#8 | typecheck | cold | 10.0 | 13.6 | 13.6 | 0.0 | `(timeout 900 node_modules/.bin/tsc > /tmp/tsc.log 2>&1; echo` |
| s016#10 | lint | cold | 40.4 | 43.8 | 43.8 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#7 | typecheck | cold | 13.2 | 16.0 | 16.0 | 0.0 | `npx vitest --watch=false packages/excalidraw/tests/library.t` |
| s502#15 | lint | cold | 1.0 | 1.7 | 1.7 | 0.0 | `timeout 600 node_modules/.bin/eslint --max-warnings=0 --ext ` |
| s502#14 | install | cold | 0.6 | 1.0 | 1.0 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |
| s016#9 | lint | cold | 1.6 | 1.8 | 1.8 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s016#1 | other | cold | 0.0 | 0.2 | 0.1 | 0.0 | `ls -la && cat package.json \| head -60 && ls node_modules 2>/` |
| s502#1 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json \|` |
| s502#13 | other | cold | 0.5 | 0.6 | 0.6 | 0.0 | `find -L node_modules/.pnpm -maxdepth 6 -path '*typescript-es` |
| s502#10 | other | cold | 0.0 | 0.1 | 0.0 | 0.0 | `cd ./node_modules/.pnpm/@excalidraw+eslint-config@1.0.3_*/no` |

## 13:51 UTC micro-20261203T134823Z handlers: [{"name": "memo-test-1", "pattern": "^(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\\./)?node_modules/\\.bin/vitest)(?=(?: [\\w./@+-]+)*? (?:run|--run|--watch=false)(?: |$))(?: (?:run|--run|--watch=false|[\\w./@+][\\w./@+-]*))*(?: 2>&1)?(?: \\| (?:tail

### Calls finished on both sides (121): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 121 (0) | 121 (0) |
| **total tool-wait s** | **2362.9** | **1287.9** |
| raw client wall s (incl. transport) | 2406.3 | 1302.9 |
| transport s = client wall - server ms (excluded above, both sides) | 43.4 | 15.0 |
| identical to recorded output / compared | 63 / 121 (mismatch 58) | 62 / 121 (mismatch 59) |
| same exit code | 121 / 121 | 121 / 121 |
| served how | cold 121 | cold 118, warm-proc 3 |
| other p50 / p95 s (n) | 0.01 / 0.03 (87) | 0.05 / 0.12 (87) |
| test p50 / p95 s (n) | 27.99 / 191.90 (32) | 24.12 / 90.43 (32) |
| typecheck p50 / p95 s (n) | 0.01 / 11.32 (2) | 0.08 / 0.35 (2) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| other | cold | 87 | 1.1 | 5.0 | +3.9 **loss** |
| test | cold | 30 | 2056.0 | 1185.4 | -870.6 |
| test | warm-proc | 2 | 294.5 | 97.1 | -197.4 |
| typecheck | cold | 1 | 0.0 | 0.1 | +0.1 **loss** |
| typecheck | warm-proc | 1 | 11.3 | 0.3 | -11.0 |

### keel vs baseline on the same calls

normalised output identical: **102 / 121**, same exit code: 121 / 121

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 10 | s012 #1 `ls -la && cat package.json \| head -80 && ls packag`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 5 | s012 #3 `timeout 900000 pnpm test:app --watch=false 2>&1 \| `  |
| TEST VERDICT differs | 3 | s504 #2 `sed -n 80,200p package.json && cat AGENTS.md && ti` FAIL only on baseline ['packages/excalidraw/tests/element/frame.test.tsx > adding elements to frames > dragging elements into the frame > should not drag an element into a frame behind a non-frame element', "packages/excalidraw/tests/element/frame.test.tsx > arrows in frames > should take an arrow out of its frame when what it's bound to in it leaves it"]; only on keel ['packages/excalidraw/wysiwyg/textWysiwyg.test.tsx > textWysiwyg > autoResize handle > snaps the dragged side of a text being edited to other elements', 'packages/math/tests/curve.test.ts > Math curve > line segment intersection > can be detected where the determinant is overly precise']; summary ['Tests  48 failed \| 2922 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  48 failed \| 2922 passed \| 47 skipped \| 1 todo (3018)'] |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **112 / 121**; unexplained or verdict-changing differences: **3**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s006#3 | test | cold | 132.4 | 168.8 | 168.8 | 0.0 | `timeout 900 node_modules/.bin/vitest run 2>&1 \| tail -150` |
| s012#12 | test | cold | 5.4 | 38.3 | 4.7 | 33.6 | `timeout 600000 pnpm exec vitest run packages/excalidraw/comp` |
| s006#6 | test | cold | 8.9 | 19.8 | 19.8 | 0.0 | `timeout 600 node_modules/.bin/vitest run packages/excalidraw` |
| s006#13 | test | cold | 5.7 | 12.1 | 12.1 | 0.0 | `cp packages/excalidraw/components/TTDDialog/common.ts /tmp/c` |
| s003#11 | test | cold | 10.8 | 15.0 | 15.0 | 0.0 | `timeout 600 npx vitest run packages/excalidraw/components/St` |
| s003#7 | test | cold | 7.2 | 9.4 | 9.4 | 0.0 | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s504#18 | test | cold | 1.0 | 1.3 | 1.2 | 0.0 | `cd .; timeout 600000 npx vitest run --reporter=verbose --no-` |
| s504#4 | test | cold | 1.7 | 1.8 | 1.8 | 0.0 | `timeout 600000 npx vitest run --reporter=verbose --no-color ` |
| s006#1 | other | cold | 0.0 | 0.2 | 0.2 | 0.0 | `ls -la && (git status 2>&1 \| head -20) && cat package.json 2` |
| s006#5 | other | cold | 0.0 | 0.1 | 0.1 | 0.0 | `cat packages/excalidraw/tests/helpers/mocks.ts 2>/dev/null \|` |

## 13:59 UTC micro-20261203T135355Z handlers: [{"name": "memo-test-1", "pattern": "^(?:cd \\S+ && )?(?:CI=\\S+ )*(?:timeout \\d+[smh]? )?(?:pnpm (?:run )?test(?::app)?|npx vitest|pnpm (?:exec )?vitest)(?: |$)", "tool": "test", "url": "http://127.0.0.1:7091", "how": "warm-proc", "timeout_s": 900}, {"name": "warm-test", "pattern": "^(?:cd \\S+ &&

### Calls finished on both sides (210): the like-for-like comparison

| metric | baseline | keel |
|---|---|---|
| tool calls (errors) | 210 (0) | 210 (0) |
| **total tool-wait s** | **4561.5** | **1254.4** |
| raw client wall s (incl. transport) | 4652.2 | 1273.9 |
| transport s = client wall - server ms (excluded above, both sides) | 90.6 | 19.5 |
| identical to recorded output / compared | 98 / 210 (mismatch 112) | 98 / 210 (mismatch 112) |
| same exit code | 208 / 210 | 208 / 210 |
| served how | cold 210 | cold 159, warm-proc 51 |
| format p50 / p95 s (n) | 166.85 / 166.85 (1) | 0.79 / 0.79 (1) |
| install p50 / p95 s (n) | 0.58 / 1.12 (2) | 0.92 / 1.51 (2) |
| lint p50 / p95 s (n) | 4.91 / 107.55 (16) | 0.92 / 36.83 (16) |
| other p50 / p95 s (n) | 0.01 / 0.08 (124) | 0.04 / 0.19 (124) |
| test p50 / p95 s (n) | 14.22 / 191.90 (55) | 3.06 / 69.61 (55) |
| typecheck p50 / p95 s (n) | 14.01 / 27.64 (12) | 2.18 / 13.59 (12) |

### By tool and how keel served it (like-for-like calls)

| tool | how | calls | baseline s | keel s | keel - baseline s |
|---|---|---|---|---|---|
| format | warm-proc | 1 | 166.8 | 0.8 | -166.1 |
| install | cold | 2 | 1.7 | 2.4 | +0.7 **loss** |
| lint | cold | 15 | 374.1 | 241.9 | -132.2 |
| lint | warm-proc | 1 | 107.5 | 0.8 | -106.7 |
| other | cold | 124 | 58.5 | 181.5 | +123.0 **loss** |
| test | cold | 14 | 664.4 | 531.5 | -132.9 |
| test | warm-proc | 41 | 3011.9 | 235.8 | -2776.1 |
| typecheck | cold | 4 | 53.0 | 42.5 | -10.4 |
| typecheck | warm-proc | 8 | 123.5 | 17.1 | -106.4 |

### keel vs baseline on the same calls

normalised output identical: **172 / 210**, same exit code: 210 / 210

| class of difference | calls | example |
|---|---|---|
| fs-metadata (ls -l link count/size/mtime: overlay vs checkout) | 21 | s502 #1 `ls -la && (git status 2>&1 \| head -20) && cat pack`  |
| same failing tests + summary; only which lines an unordered vitest stream put inside the agent's tail/head window | 10 | s008 #3 `timeout 580000 npx vitest run --watch=false 2>&1 \|`  |
| TEST VERDICT differs | 4 | s003 #3 `timeout 900 npx vitest run 2>&1 \| tail -150` FAIL only on baseline ['packages/excalidraw/components/Stats/stats.test.tsx > stats for a non-generic element > image element']; only on keel ['packages/excalidraw/tests/stickyNotes.test.tsx > sticky notes > Stats > keeps the base height on a width edit and scales the ceiling on a group edit']; summary ['Tests  10 failed \| 2960 passed \| 47 skipped \| 1 todo (3018)'] / ['Tests  10 failed \| 2960 passed \| 47 skipped \| 1 todo (3018)'] |
| fs-metadata (mtime-dependent: find -newer / ls -t lists files by mtime; overlay vs checkout mtimes) | 2 | s004 #31 `find . -path ./node_modules -prune -o \( -name "*.`  |
| grep -n line numbers inside a log the agent wrote (log line order of an unordered stream); text equal | 1 | s001 #5 `grep -n -A40 "Failed Tests 1" /tmp/testrun1.log \| `  |

Identical after also dropping fs metadata (ls -l, mtime-ordered lists): **195 / 210**; unexplained or verdict-changing differences: **4**

### Why slow: the 10 like-for-like calls with the largest keel - baseline (queue = keeld time not spent running the command)

| call | tool | how | baseline s | keel s | keel run s | keel queue s | cmd |
|---|---|---|---|---|---|---|---|
| s002#23 | other | cold | 22.4 | 161.4 | 37.1 | 124.3 | `for i in 1 2 3; do timeout 600 pnpm exec vitest --run packag` |
| s002#20 | test | cold | 3.8 | 76.3 | 11.4 | 64.9 | `sed -i 's/API.getElements()/window.h.elements/; s/API.getApp` |
| s502#16 | lint | cold | 121.0 | 188.3 | 124.5 | 63.8 | `(timeout 900 node_modules/.bin/eslint --max-warnings=0 --ext` |
| s002#21 | test | cold | 17.8 | 55.6 | 31.2 | 24.4 | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s502#7 | test | cold | 17.8 | 34.5 | 24.6 | 10.0 | `timeout 600 node_modules/.bin/vitest --run packages/excalidr` |
| s003#7 | test | warm-proc | 7.2 | 9.4 | - | - | `timeout 600 npx vitest run packages/excalidraw/tests/element` |
| s002#11 | test | warm-proc | 7.0 | 8.9 | - | - | `timeout 600 pnpm exec vitest --run packages/excalidraw/tests` |
| s016#9 | lint | cold | 1.6 | 2.7 | 2.7 | 0.0 | `npx eslint --max-warnings=0 --resolve-plugins-relative-to no` |
| s004#41 | typecheck | warm-proc | 0.0 | 1.0 | - | - | `cd /bulk2/runs/arctichack/wl && diff -rq base/packages ws/s0` |
| s502#14 | install | cold | 0.6 | 1.5 | 1.5 | 0.0 | `which pnpm && pnpm --version && timeout 600 pnpm install --f` |

