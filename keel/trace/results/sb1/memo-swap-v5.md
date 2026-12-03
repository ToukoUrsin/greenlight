| command (through keeld /exec) | cold ms | strace --seccomp-bpf ms | keel-trace ms | reads strace / keel | memo hit from keel-built entry, other session | hit == cold |
|---|---|---|---|---|---|---|
| git status | 7.7 | 109.4 (14.30x) | 37.2 (4.86x) | 2015 / 2020 | 5.3 ms (memo) | True |
| grep -rn "useCallback" packages/excalidraw/components | 8.0 | 33.5 (4.17x) | 12.7 (1.58x) | 451 / 456 | 0.4 ms (memo) | True |
| ls -R packages/excalidraw | 6.0 | 31.7 (5.25x) | 11.8 (1.96x) | 187 / 193 | 0.3 ms (memo) | True |
| node -e 1 | 24.6 | 30.7 (1.25x) | 24.6 (1.00x) | 35 / 40 | 0.1 ms (memo) | True |
| pnpm test:other | 2878.4 | 5319.7 (1.85x) | 2993.8 (1.04x) | uncacheable:tmp-io / uncacheable:tmp-io | 0.1 ms (miss) | False |
| pnpm vitest run packages/math/tests/point.test.ts | 1589.1 | 2511.5 (1.58x) | 1573.9 (0.99x) | uncacheable:tmp-io / uncacheable:tmp-io | 0.1 ms (miss) | False |
| pnpm test:code | 56187.4 | 127114.9 (2.26x) | 51002.4 (0.91x) | uncacheable:tmp-io / uncacheable:tmp-io | 0.1 ms (miss) | False |
