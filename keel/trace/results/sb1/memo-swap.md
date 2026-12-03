| command (through keeld /exec) | cold ms | strace --seccomp-bpf ms | keel-trace ms | reads strace / keel | memo hit from keel-built entry, other session | hit == cold |
|---|---|---|---|---|---|---|
| git status | 7.6 | 82.8 (10.96x) | 21.9 (2.90x) | 2015 / 2020 | 3.2 ms (memo) | True |
| grep -rn "useCallback" packages/excalidraw/components | 6.7 | 29.0 (4.34x) | 10.7 (1.60x) | 451 / 456 | 0.4 ms (memo) | True |
| ls -R packages/excalidraw | 6.0 | 26.1 (4.37x) | 9.7 (1.63x) | 187 / 193 | 0.2 ms (memo) | True |
| node -e 1 | 20.3 | 26.2 (1.29x) | 24.2 (1.19x) | 35 / 40 | 0.1 ms (memo) | True |
