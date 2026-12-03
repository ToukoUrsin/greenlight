| command (through keeld /exec) | cold ms | strace --seccomp-bpf ms | keel-trace ms | reads strace / keel | memo hit from keel-built entry, other session | hit == cold |
|---|---|---|---|---|---|---|
| git status | 8.0 | 82.3 (10.30x) | 24.2 (3.04x) | 2015 / 2020 | 2.5 ms (memo) | True |
| grep -rn "useCallback" packages/excalidraw/components | 6.7 | 31.1 (4.64x) | 13.2 (1.97x) | 451 / 456 | 0.6 ms (memo) | True |
| ls -R packages/excalidraw | 6.4 | 20.6 (3.22x) | 8.4 (1.31x) | 187 / 193 | 0.2 ms (memo) | True |
| node -e 1 | 17.7 | 23.1 (1.30x) | 20.2 (1.14x) | 35 / 40 | 0.1 ms (memo) | True |
| pnpm test:other | 2286.0 | 2741.1 (1.20x) | 2438.1 (1.07x) | uncacheable:tmp-io / uncacheable:tmp-io | 0.0 ms (miss) | False |
| pnpm vitest run packages/math/tests/point.test.ts | 906.1 | 1907.0 (2.10x) | 983.6 (1.09x) | uncacheable:tmp-io / uncacheable:tmp-io | 0.0 ms (miss) | False |
| pnpm test:code | 40507.1 | 115520.6 (2.85x) | 48286.5 (1.19x) | uncacheable:tmp-io / uncacheable:tmp-io | 0.1 ms (miss) | False |
