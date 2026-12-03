# keel-trace results (trace/results/RESULTS.md). All numbers measured 2026-12-03 on Boat sandboxes made from keel-base
(type large: 8 vCPU, 15 GB, kernel 6.8.0-117), repo /home/user/excalidraw. Raw files: results/sb1 (trace-dev), sb2, sb3, sb4.
"final binary" = v6 (pin /sys/fs/bpf/keel-trace-v6). Wall-clock medians; every run is in the raw files. Nothing here is estimated.

## 1. Correctness: same execution, both tracers (strace runs under keel-trace; memo's own parser reads the strace log)
Repro: `cd ~/trace && python3 bench.py diff git-status,grep,prettier,vitest-one,tsc,eslint,vitest-all`  (results/sb3/diff-*.json, final binary)

| command | reads strace | reads keel-trace | strace-only | keel-only | writes strace / keel | pids missing |
|---|---|---|---|---|---|---|
| git status | 2,009 | 2,011 | 0 | 2 | 2 / 2 | 0 |
| grep -rn "TODO" packages excalidraw-app | 1,756 | 1,758 | 0 | 2 | 0 / 0 | 0 |
| pnpm test:other (prettier) | 1,716 | 1,724 | 0 | 8 | 1 / 1 | 0 |
| pnpm vitest run packages/math/tests/point.test.ts | 9,818 | 9,826 | 0 | 8 | 16 / 16 | 0 |
| pnpm test:typecheck (tsc) | 14,185 | 14,193 | 0 | 8 | 1 / 1 | 0 |
| pnpm test:code (eslint) | 40,778 | 40,786 | 0 | 8 | 4 / 4 | 0 |
| pnpm test:app --watch=false (161 test files, all pass) | 24,628 | 24,636 | 0 | 8 | 1,049 / 1,049 | 0 |

A read = (path, kind) with kind e (followed), l (not followed), D (directory listing); failed probes included.
Every keel-only read, explained (strace cannot see these because the kernel does them, or memo's syscall set leaves them out):
- /bin/sh -> /usr/bin/dash, /usr/bin/env: the #! interpreter, opened by the kernel inside execve.
- /lib64/ld-linux-x86-64.so.2 -> /usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2: the ELF loader, opened by the kernel inside execve.
- /selinux, /sys/fs/selinux: statfs() probes by libselinux (statfs is not in memo's strace set).
- node_modules/.bin: chdir target, recorded as a followed lookup.
- /var/run/nscd/socket: AF_UNIX connect path lookup.
Network: both tracers flag pnpm test:app and pnpm test:typecheck as touching the network (DNS + registry address probes), so neither caches them.

## 2. Speed on the host (final binary; python3 bench.py speed NAMES RUNS plain,keel,strace)
| command | runs | untraced s | strace -f --seccomp-bpf s | keel-trace s | events (unique paths), lost |
|---|---|---|---|---|---|
| git status | 5 | 0.007 | 0.068 (9.6x) | 0.018 (2.6x) | 2,484 (2,013), 0 |
| grep -rn | 5 | 0.022 | 0.110 (5.0x) | 0.035 (1.55x) | 3,418 (1,758), 0 |
| prettier | 5 | 2.43 | 2.83 (1.16x) | 2.46 (1.01x) | 5,959 (1,725), 0 |
| one vitest file | 5 | 0.95 | 1.60 (1.69x) | 0.99 (1.04x) | 22,858 (9,842), 0 |
| tsc | 3 | 9.56 [10.68 9.01 9.56] | 10.62 (1.11x) | 10.53 (1.10x) [10.53 8.85 11.49] | 28,070 (14,194), 0 |
| eslint | 3 | 40.8 [37.5 45.0 40.8] | 96.1 (2.35x, 1 run) | 41.8 (1.02x) [38.5 43.0 41.8] | 1,894,879 (40,791), 0 |
| full vitest | 3 | 66.6 [60.6 66.6 68.5] | 117.4 (1.76x, 1 run) | 64.5 (0.97x, within noise) [64.8 64.5 61.4] | 3,443,088 (25,685), 0 |

All rows but eslint: results/sb3/speed.md (trace-b3, quiet). eslint: results/sb1/speed.md (trace-dev).
full vitest with the final binary on the noisy box trace-b2 (results/sb2/speed.md): untraced [61.2 86.6 86.5], keel-trace [57.6 95.9 67.0].
The same suite with the previous binary (v4, woke the consumer on every event), 3 runs each, results/sb2/v4/speed.md: eslint untraced 40.3
[75.2 39.1 40.3] | strace 98.8 [98.8 95.1 116.3] | keel 53.1 [63.7 38.9 53.1]; full vitest 74.4 [66.0 84.4 74.4] | strace 186.7 [192.2 186.7 127.0] |
keel 71.0 [71.0 74.5 66.3]. That box was noisy (load 10 from neighbours at times); the spread between runs is larger than the tracer's cost.
Where it loses: short commands. keel-trace adds ~10 ms per run through sudo (git status 18 ms vs 7 ms). As root, without sudo, the
whole traced git status takes 5.7 ms (keel-trace -v: "total since start").
strace's eslint penalty here is 2.35-2.85x, not the 4.5-4.9x memo saw: that was on a loaded xlarge box. I did not reproduce 4.5x.

## 3. Per-syscall cost (bash bench_micro.sh; results/sb3/micro.txt, 300,000 iterations each)
| | stat (hit) ns | stat (ENOENT) ns | open+close ns |
|---|---|---|---|
| hooks unloaded, untraced | 452-458 | 322-334 | 738-804 |
| hooks loaded, process NOT traced | 444-464 | 322-326 | 738-812 |
| keel-trace, final binary | 542-558 | 391-393 | 991-1,000 |
| keel-trace, v4 (wakeup per event; results/sb3/micro-v4.txt) | 1,145-1,156 | 845-946 | 1,687-1,871 |
| strace -f --seccomp-bpf | 23,737 | 23,481 | 24,626 |
| strace -f (ptrace every syscall) | 24,174 | 23,062 | 38,245 |
One traced stat costs +0.09 us (strace: +23 us, 250x more). Peak rate seen: 900,007 events in 0.59 s (1.5M/s), 0 lost.
The gain from v4 to the final binary is one flag: BPF_RB_NO_WAKEUP + a 2 ms drain timer (wakeup forced above 1 MB queued).

## 4. After the run: turning the trace into a read set (python3 bench_parse.py; results/sb3/parse.txt)
| command | strace log | memo parse_trace | keel-trace output | parse_keel_trace |
|---|---|---|---|---|
| one vitest file | 5.8 MB, 27,688 lines | 0.31 s | 1.9 MB, 9,843 records | 0.014 s |
| tsc | 6.1 MB | 0.33 s | 2.8 MB | 0.022 s |
| eslint | 451 MB, 1,895,361 lines | 24.97 s | 8.5 MB, 40,791 records | 0.058 s |
| full vitest | 1,032 MB, 6,277,286 lines | 57.04 s | 5.1 MB, 25,693 records | 0.040 s |
keel-trace resolves and deduplicates in the tracer, so the consumer reads one record per distinct (path, kind, result).

## 5. Hashing (bash bench_hash.sh; results/sb3/hash.txt; eslint read set, 40,787 paths, 313 MB of file content)
| | seconds |
|---|---|
| memo's way (sequential sha256 of every file), cold page cache | 1.47 |
| memo's way, warm page cache | 0.33-0.34 |
| keel-hash, empty cache, cold page cache, 8 threads | 1.28 |
| keel-hash, warm cache, cold page cache (stat only) | 0.71 |
| keel-hash, warm cache, warm page cache | 0.45-0.48 |
| keel-hash after editing 1 file (1 file re-hashed) | 0.45 |
NEGATIVE RESULT. The 68 s that memo measured is not hashing: here hashing is 0.3-1.5 s, and section 4 shows the 25 s (57 s for vitest)
parse of the strace log, on a loaded box more. My cache keyed (inode, size, mtime_ns, ctime_ns) -> sha256 is correct (verified equal to memo's
values for all 40,787 paths except /proc/self/maps, /proc/meminfo, /proc/stat, which change on every read) but is slower than re-hashing
from a warm page cache: 12,449 stat calls + lookups in Python cost more than sha256 of 313 MB with SHA-NI. It wins only when the page
cache is cold (0.71 vs 1.47 s). It is not wired into memo. The 68 s goes away by switching the tracer, not by caching hashes.

## 6. Through memo's keeld (/exec), patched by memo_patch.py (bash memo_deploy.sh; python3 bench_memo.py; results/sb1/memo-swap*.md)
| command | cold ms | mode seccomp ms | mode keel ms | hit from the keel-built entry, other session | == cold |
|---|---|---|---|---|---|
| git status | 7.6 | 82.8 (11.0x) | 21.9 (2.9x) | 3.2 ms (memo) | yes |
| grep -rn "useCallback" packages/excalidraw/components | 6.7 | 29.0 | 10.7 | 0.4 ms (memo) | yes |
| ls -R packages/excalidraw | 6.0 | 26.1 | 9.7 | 0.2 ms (memo) | yes |
| node -e 1 | 20.3 | 26.2 | 24.2 | 0.1 ms (memo) | yes |
| pnpm test:other | 2,286 | 2,741 (1.20x) | 2,438 (1.07x) | uncacheable: tmp-io under both tracers | - |
| one vitest file | 906 | 1,907 (2.10x) | 984 (1.09x) | uncacheable: tmp-io under both tracers | - |
| pnpm test:code | 40,507 | 115,521 (2.85x) | 48,287 (1.19x), 1 run each | uncacheable: tmp-io under both tracers | - |
First four rows: final binary. Last three: v4 binary (results/sb1/memo-swap-v4.md); a later single run with v5 gave eslint 56.2 | 127.1 | 51.0 s
(results/sb1/memo-swap-v5.md): the box-to-box noise is larger than the tracer's cost. Times include building the memo entry.

## 7. Inside a Firecracker microVM (what resume/ needs). 2 vCPU, 4 GB, read-only root + tmpfs overlay + chroot, as resume/ sets it up
Stock guest kernel (Firecracker CI 6.1.155): no BTF, no ftrace => keel-trace cannot load. With BTF but without BPF_JIT (JIT depends on
MODULES in 6.1): load fails with ENOMEM. guest/build-kernel.sh rebuilds 6.1.155 with the FC CI config + MODULES, BPF_JIT, FTRACE,
DEBUG_INFO_BTF in 3 min; stripped kernel (61 MB) is trace/guest/vmlinux-6.1.155-btf. Repro: `bash ~/trace/guest/bench.sh eslint`.

| in the guest | untraced s | strace -f --seccomp-bpf s | keel-trace s | events (unique), lost |
|---|---|---|---|---|
| eslint, final binary (results/sb4/guest-eslint.txt) | 54.9, 49.5 | 136.0 (2.6x) | 54.1, 51.8 (1.0x) | 1,895,088 (40,871), 0 |
| eslint, v5 = wakeup per event (results/sb4/v5/guest-eslint.txt) | 61.0, 50.3 | 135.8 | 73.7, 68.9 (1.2-1.3x) | 1,895,202 (40,871), 0 |
| full vitest, v5 (results/sb4/guest-vitest.txt) | 336.9 | 491.3 (1.46x) | 366.8 (1.09x) | 3,411,467 (25,699), 0 |
| full vitest, final binary (results/sb4/guest-vitest-keel.txt) | (336.9 above) | | 325.6 (0.97x of the untraced run, within noise) | 3,411,464 (25,699), 0 |
| prettier, final binary, round 1 (cold VM), round 2 (results/sb4/guest-small.txt) | 5.46, 3.04 | 3.24, 3.28 | 3.13, 2.76 | 6,194 (1,809), 0 |
| one vitest file, final binary | 1.35, 1.05 | 2.17, 1.94 | 1.12, 1.09 | 17,580 (9,857), 0 |
| per stat syscall, v4 (results/sb4/guest-test-first.txt) | 489 ns | 69,961 ns | 3,394 ns | |
Paths come out as the chrooted tool sees them (0 paths under /run/root, 40,431 under /home/user/excalidraw for eslint).
In a guest a wakeup per event is a VM exit; that is why v5 cost 20-30% there and the final binary costs nothing measurable.
Whole-VM checkpoint in the middle of a trace (bash ~/trace/guest/snap-test.sh; results/sb4/guest-snapshot.txt): eslint under keel-trace,
after 25 s the VM is paused, a full Firecracker snapshot is written (4 GB memory file, 6.0 s), that Firecracker is killed, the snapshot is
restored in a new Firecracker (0.3 s) and the run finishes: exit 0, 1,895,154 events, 0 lost. A second, uninterrupted run in the same VM:
1,895,088 events. Read sets differ by 32 / 23 entries, all of them pid-named /proc and cgroup files or first-run cache writes
(/tmp/node-compile-cache, pnpm's validation probe); listed in the file. So the BPF programs, the ring and the consumer survive a checkpoint.
Not done: resume/ itself still uses its LD_PRELOAD tracer (not my directory). The guest has no git, so git status was not measured there.

## 8. Lost events
The kernel side counts every event it could not put in the ring; user space also compares emitted vs consumed. Any loss => summary
"lost":N => parse_keel_trace returns flag trace-lost:N => memo does not cache. Forced with a 1 MB ring and a slowed consumer
(`keel-trace-bin --all --rb-mb 1 --test-slow-consumer-ms 1 ...`): lost 888,515, flag {'trace-lost:888515'}. In every real run above: 0 lost.
A cut-off output file gives trace-incomplete, a missing one trace-missing, a path longer than the buffers trace-truncated:N.

## 9. What was not needed / not built
fanotify and FUSE/overlay passthrough (routes b and c): not built, because route (a) eBPF loads on Boat sandboxes as is (BTF present,
sudo gives CAP_BPF, lockdown none). Verifier trouble on the way (inlined dentry walk and bpf_loop with stack state both hit the
1M-instruction limit; fixed by keeping the walk state in a per-CPU map value) is described in src/keel_trace.bpf.c.


## 10. Wave 3 (12:25-13:20 UTC): keel-trace inline under keeld, /tmp as session state, O(changed) hit check

Setup: two large sandboxes, both deployed with memo/deploy.sh. "async" = memo/keeld.py unmodified (miss runs untraced, a background
strace --seccomp-bpf re-run builds the entry). "keel-inline" = the same keeld.py after trace/memo_patch.py, KEEL_TRACER=keel
(bash trace/deploy_keel.sh <id>). Measured on keeld.py of 12:10; the patch applies to the 12:49 version too and the /tmp checks
pass on it (13:16). Raw files: results/w3-*.json, w3-micro*.log.

### 10.1 Miss cost, same keeld, same machine (memo/bench.py --quick + a keel column; server ms, median of 3; w3-bench-quick-keel.json)
| command | untraced | strace -f | strace --seccomp-bpf | keel-trace | memo hit | reads |
|---|---|---|---|---|---|---|
| git status | 9 | 83 | 82 | 22 | 2.1 | 2,015 |
| git diff HEAD --stat | 7 | 64 | 59 | 19 | 0.2 | 1,640 |
| grep -rn useCallback | 9 | 66 | 36 | 15 | 0.1 | 451 |
| cat package.json | 4 | 12 | 10 | 7 | 0.2 | 29 |
| ls -R packages/excalidraw | 7 | 32 | 25 | 10 | 0.1 | 187 |
| node -e 1 | 17 | 31 | 24 | 18 | 0.1 | 35 |
All 6 identical across the modes; cross-session cases 3/3 identical to cold. prettier 2,704 untraced vs 2,524 traced; one-file vitest
1,066 vs 1,142; eslint 37,291 vs 39,384 (+5.6 %, single runs; w3-tmp-keel.json).

### 10.2 Time until a first-run result is a memo entry (w3-entry-*.json; poll every 50 ms from another session)
| command | async: first response / entry usable | keel-inline: first response / entry usable |
|---|---|---|
| git status | 22 ms / 463 ms | 295 ms (first build after restart hashes 2,020 base files) / 383 ms = in the response |
| node -e 1 | 29 / 340 | 28 / 108 (= one poll round trip) |
| grep, ls -R, cat | 10-14 / 121-151 | 11-18 / 93-99 |
| pnpm test:other (prettier) | 2,842 / never (tmp-io, polled 240 s) | 2,858 / 2,946 |
| pnpm vitest run point.test.ts | 1,221 / never (tmp-io) | 1,188 / 1,285 |
Background CPU for these 7 commands: 8.1 CPU-s in 7 shadow re-runs (foreground 6.4) vs 0.

### 10.3 memo/bench_fleet.py 30 (30 sessions x 5 commands at once, one large; w3-fleet30-*.json)
| | async | keel-inline |
|---|---|---|
| wall | 38.6 s | 1.4 s |
| pnpm test:other x30 | cold, p50 24.7 s, p95 36.2 s | memo, p50 2.2 ms, p95 5.5 ms |
| grep x30 | memo p50 43.5 ms | memo p50 5.0 ms |
The whole difference is that prettier becomes a memo entry (10.4); the bench does not compare outputs (10.4 does).

### 10.4 'uncacheable: tmp-io' (w3-tmp-keel.json, w3-tmp-python-git.json, w3-tmp-adversarial.json)
Rule: Node's compile caches in /tmp are ignored like ~/.cache; tmp files a run creates and deletes are internal; a tmp path a run
reads or writes depends on its pre-run value in the session's private /tmp; tmp files left behind are stored and replayed on a hit.
| command | traced miss | hit from a fresh session with an unrelated edit | cold in a third session, same edit | equal | edit of a read file |
|---|---|---|---|---|---|
| pnpm test:other (prettier) | 2,524 ms | 6.1 ms | 2,704 ms | bytes | miss |
| pnpm vitest run packages/math/tests/point.test.ts | 1,142 | 24.0 | 1,066 | after normalize.py (duration lines) | miss |
| pnpm test:code (eslint) | 39,384 | 65.2 (old + new check both run) | 37,291 | bytes | miss |
Also stored and hit, equal to cold: python3 tempfile probe, NamedTemporaryFile, 'git status > /tmp/gs.log; wc -l', then 'cat /tmp/gs.log'
in the next call (the hit replays the log file). Unpatched keeld: all 4 'tmp-io'. Adversarial (append to an existing tmp file,
existence probe, ls /tmp, read of a tmp file, O_EXCL create; /tmp changed first in the asking session): sound 5/5.

### 10.5 Weak stat dependency and git (gen): NOT built, measured unsound (weak-stat.txt, gen_check.sh)
- python3 'import m' with a valid .pyc: the only event on m.py is one stat; after a same-size edit Python prints 2 instead of 1.
- git status / git describe --dirty: the only event on a clean tracked file is one lstat; after a same-size edit: ' M f.txt', '-dirty'.
  The stat result (mtime) decides whether the tool reads the content, so (type, mode, size) is not a key. vitest's size sort is a
  per-tool fact. gen's pydantic case therefore stays at 84/84 units per mutant while the units run git describe --dirty (its output
  really flips when any tracked file changes), 63.6 with gen's GIT_DIR=/nonexistent. Not re-measured on gen's data (their sandbox).
- .git/index rewrite after a touch: git status 2 writes, 0 with GIT_OPTIONAL_LOCKS=0; git describe --dirty and git diff --stat still 2.

### 10.6 Hit path (w3-check-keel.json; check_ms as keeld reports it = read-set check + replay of the entry's writes; median of 12)
| entry | reads | old loop | indexed |
|---|---|---|---|
| git status (no writes) | 2,020 | 1.26 ms | 0.075 ms |
| prettier | 1,602 | 3.39 | 1.84 |
| vitest one file | 9,657 | 9.85 | 2.60 |
| tsc (pnpm test:typecheck) | 14,074 | 11.82 | 1.76 |
| eslint | 40,664 | 34.10 | 1.58 |
Old loop = 0.85 us per read on a quiet keeld, so gen's 115 ms per hit at 4,300 reads is not this loop (about 4 ms of it); the
rest is outside check_entry and was not profiled. check=both (old and new side by side) never disagreed in any run above.

### 10.7 10-session micro race (race/micro.sh, deadline 420 s, both keelds at the same time; w3-micro.json)
| | async | keel-inline |
|---|---|---|
| pass 1, empty memo: calls done / read-set hits | 76 / 0 | 90 / 0 |
| pass 1: entries stored / 'tmp-io' / shadow re-runs, CPU-s | 23 / 13 / 44, 136.4 | 87 / 0 / 0, 0 |
| pass 2, memo from pass 1, sessions reset: calls done | 147 | 170 |
| pass 2: read-set memo hits | 43 (29.3 %) | 64 (37.6 %) |
| pass 2: memo-state + dedupe | 11 | 13 |
| pass 2: identical after fs metadata / bad | 136/147 / 4 | 159/170 / 3 |
| both passes: shadow CPU-s / CPU-s saved / wall saved | 395.1 / 395.5 / 61 s | 0 / 856.7 / 209 s |
One run per config. The bad calls are the same two classes on both keelds (s502#8 tsc pipeline text, s008#3 one extra failing test
in a full suite that queued behind other suites), so not the tracer. Lint and typecheck were slower than the 10-sandbox baseline on
both (10 sessions on 8 vCPU): keel-inline lint 259 -> 495 s, typecheck 116 -> 293 s; async lint 53 -> 97 s, typecheck 116 -> 186 s.

### 10.8 Losses and limits of wave 3
- Inline tracing puts the entry build in the response: +13 ms on a warm git status (9 -> 22), 295 ms on the first one after a restart.
- An empty memo gives 0 hits either way (pass 1).
- Appending to a WORKSPACE file ('echo x >> file') is recorded as a write only by both tracers, so a hit can replay the wrong file
  when the prior content differs. Fixed for /tmp (write depends on the pre-run value); for the workspace it needs open flags from the
  tracer (a read for write-opens without O_TRUNC). Not built.
- Outside-workspace reads are re-validated once after every untraced run (EXT_GEN), so a keeld that mostly runs cold gains less.
- /tmp entries carry a sentinel read that the Rust front does not satisfy: those hits are served by keeld, not by front.
- Not cacheable: ls /tmp after writing there in the same run, overwriting a tmp file over 4 MB, tmp files over 32 MB, sockets/fifos.
- keel-trace has 64 slots: more than 60 traced commands at once queue.
