| command | untraced s (median, runs) | strace --seccomp-bpf | strace ptrace | keel-trace | keel events (unique), events/s, lost |
|---|---|---|---|---|---|
| eslint (pnpm test:code) | 40.8 [37.5 45.0 40.8] | 96.1 (2.35x) [96.1] | - | 41.8 (1.02x) [38.5 43.0 41.8] | 1894879 (40791), 45325/s, lost 0 |
