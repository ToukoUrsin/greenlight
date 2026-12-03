# Submission description (about 150 words)

keel: the tool call is the unit, not the VM.

For anyone running coding agents on a repo with a slow test suite. In 247 recorded Claude Code sessions on excalidraw, tool calls were 91% of session time, mostly tests, typecheck and lint. On Boat each agent runs every check cold. keel sits under unmodified agents and makes each call do a fraction of the work: only the tests an edit can affect run (33.85 s -> 6.18 s median), the type checker stays loaded (11.14 s -> 195 ms), lint answers what is proven unchanged (58.21 s -> 100 ms, equal to ESLint on 307/307 mutants). Less work means fewer machine-seconds: on the final 100-agent run keel waited 1.43x less on tools and used 2.97x less CPU, but its 20 machines cost $0.55 against $0.476 for a hundred sandboxes. Every number reruns with claims/run.sh.
