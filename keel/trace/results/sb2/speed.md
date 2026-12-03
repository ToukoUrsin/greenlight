| command | untraced s (median, runs) | strace --seccomp-bpf | strace ptrace | keel-trace | keel events (unique), events/s, lost |
|---|---|---|---|---|---|
| vitest-all (pnpm test:app --watch=false) | 86.5 [61.2 86.6 86.5] | - | - | 67.0 (0.77x) [57.6 95.9 67.0] | 3443295 (25685), 51423/s, lost 0 |
