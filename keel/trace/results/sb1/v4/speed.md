| command | untraced s (median, runs) | strace --seccomp-bpf | strace ptrace | keel-trace | keel events (unique), events/s, lost |
|---|---|---|---|---|---|
| git-status (git status) | 0.00 [0.00 0.00 0.00] | 0.05 (14.11x) [0.05 0.06 0.05] | 0.05 (14.86x) [0.06 0.05 0.05] | 0.05 (14.00x) [0.05 0.04 0.05] | 2484 (2015), 204581/s, lost 0 |
| grep (grep -rn "TODO" packages excalidraw-app) | 0.01 [0.01 0.02 0.01] | 0.08 (5.28x) [0.08 0.06 0.08] | 0.15 (9.69x) [0.17 0.15 0.13] | 0.06 (4.27x) [0.06 0.06 0.06] | 3418 (1760), 114688/s, lost 0 |
| prettier (pnpm test:other) | 2.27 [2.27 2.31 2.20] | 2.67 (1.17x) [2.67 2.76 2.26] | 2.89 (1.27x) [2.95 2.89 2.81] | 2.27 (1.00x) [2.40 2.27 2.06] | 5959 (1727), 2669/s, lost 0 |
| vitest-one (pnpm vitest run packages/math/tests/point.test.ts) | 0.81 [0.84 0.81 0.81] | 1.37 (1.69x) [1.47 1.37 1.37] | 1.53 (1.88x) [1.61 1.52 1.53] | 0.89 (1.09x) [0.94 0.89 0.89] | 22856 (9843), 26627/s, lost 0 |
