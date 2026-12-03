| command | untraced s (median, runs) | strace --seccomp-bpf | strace ptrace | keel-trace | keel events (unique), events/s, lost |
|---|---|---|---|---|---|
| tsc (pnpm test:typecheck) | 11.2 [9.02 12 11] | 12.6 (1.12x) [12 13 15] | - | 12.1 (1.08x) [10 12 12] | 28070 (14196), 2324/s, lost 0 |
| vitest-all (pnpm test:app --watch=false) | 68.5 [71 68 63] | 112.3 (1.64x) [112] | - | 72.4 (1.06x) [72 86 66] | 3443202 (25686), 47570/s, lost 0 |
