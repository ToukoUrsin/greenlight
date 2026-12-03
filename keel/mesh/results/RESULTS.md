# mesh: remote fork of a warm microVM across Boat sandboxes — results (3.12.2026, 11:40-13:10 UTC)

A warm Firecracker template (memory snapshot + disk) lives on sandbox A. `remote_fork.py run` on another sandbox restores it
there with Firecracker's userfaultfd memory backend: guest pages come on demand from A's page server over IPv6, the recorded
working set of the request type is prefetched in fault order in one pipelined stream, zero pages are never sent, the guest disk
is a lazily filled FUSE file, and every page fetched stays in a local cache that later clones use. Nothing is copied first
except the 14-26 KB vmstate and the working-set list (8 bytes per page).

Setup: A = bx_acn3ep75 (large, 8 vCPU / 16 GB, EPYC fam 26 model 2). Templates built by substrate/celld on A: benchp = 1 GB guest,
node prewarmed; wtscp = 4 GB guest, 2 vCPU, warm/tsc_driver.js loaded (47.6 s to get warm). Guest image 2.94 GB.
Targets: keel-base sandboxes with only the binaries (mesh/prep-target.sh), on other hosts, EPYC fam 26 model 68.
Requests: `true`, `node -e "console.log(6*7)"`, warm typecheck after a body-only edit of packages/math/src/point.ts (1 file rechecked).

## Wave 3 (12:30-13:10 UTC): final table, what limited the link, what is still lost

Everything below this section is wave 2 (11:40-12:25 UTC) and is kept as the baseline the wave-3 numbers are compared with.

### Time to first result on a machine that holds nothing (ms p50 (min-max), n = 5 each, target flushed before every run)

Final code, `python3 fcbench.py <A ipv6> 5 true,node,tsc zstd+diskws` on each target, 13:03 UTC, all 45 runs gave the expected
exit and output (results/fcbench-final-{C,B,D}.json).

| target (ping to A) | true | node -e | warm tsc | MB moved (true / node / tsc) |
|---|---|---|---|---|
| C, 1.9 ms | 98 (88-115) | 266 (220-537) | **915** (888-1,013) | 2.3 / 14.4 / 40.9 |
| B, 2.2 ms | **93** (91-106) | **266** (260-295) | **901** (849-1,090) | 2.3 / 14.4 / 40.9 |
| B, wave 2 code | 115 (110-130) | 550 (536-577) | 2,651 (2,402-3,086) | 6.2 / 40.3 / 212 |
| D, 11 ms | 334 (326-337) | **518** (470-546) | **1,275** (1,139-1,583) | 2.4 / 14.4 / 40.8 |
| D, wave 2 code | 376 (372-385) | 1,320 (1,271-1,372) | 7,378 (6,772-9,426) | 6.2 / 40.4 / 214 |
| local clone on A (celld), for scale | 13.6 | 118 | 654 | 0 |
| boat fork of A + restart celld + first clone | 17,000 | 17,556 | not run (cold tsc there: 10,500) | whole disk, lazily |

Against the boat fork route: 182x (true, B), 66x (node), and against a cold tsc on the far machine 11.7x at 2 ms and 8.2x at
11 ms (wave 2: 4.0x and 1.4x). Against wave 2: tsc 2.9x faster at 2 ms and 5.8x at 11 ms, node 2.1x and 2.5x.
Against a local clone on A it still loses: 6.9x (true), 2.3x (node), 1.4x (tsc).

### What limited the link (each step measured with the final code; results/fcbench-ablation-{B,D}.json, n = 3)

| | node, 2.2 ms | node, 11 ms | tsc, 2.2 ms | tsc, 11 ms |
|---|---|---|---|---|
| wave 2 code | 550 | 1,320 | 2,651 | 7,378 |
| wave 3 code, pages uncompressed (--no-zstd --no-disk-ws) | 489 | 928 | 2,698 | 2,931 |
| + zstd on the wire (--no-disk-ws) | 297 | 890 | 1,015 | 1,371 |
| + disk working set prefetched (final) | 266 | 518 | 901 | 1,275 |

- **Round trips, not bytes, were the limit at 11 ms.** The prefetch stream had 32 ranges in flight; the tsc working set is
  ~17,000 ranges = ~530 round trips = 6.0 of the 7.4 s whatever the bytes (first zstd run at 11 ms: 5x fewer bytes, same 7.4 s).
  Now 2,048 ranges in flight, and above 2,048 ranges the list is striped over 8 connections: 7,378 -> 2,931 ms without compression.
- **Bytes were the limit at 2 ms**: uncompressed tsc is unchanged (2,651 -> 2,698 ms); zstd level 1 per 128 KiB run takes it to
  1,015 ms. Ratios measured on the working sets: tsc 5.1x (208.6 -> 40.9 MB), node 2.83x (34.0 -> 12.0 MB), true 2.66x
  (6.1 -> 2.3 MB), node's disk blocks 2.5x (6.03 -> 2.39 MB). Fill of a whole template: memory 1 GB in 0.54 s (30 MB on the wire),
  disk 2.9 GB in 8.1 s (715 MB) (wave 2: 1.3-3.4 s and 45-113 s).
- **Disk working set**: node -e read 6 MB of the guest image through 23 lazy FUSE round trips; the blocks a request type reads
  are now recorded (ws.<name>.disk) and fetched in one stream while the VM starts: 23 -> 0 round trips, 890 -> 518 ms at 11 ms
  (297 -> 266 ms at 2 ms). true and tsc read nothing from disk.
- **Wider working set**: union of 12 recorded tsc runs (46,432 pages) instead of 4 (45,782): faults outside the set at 11 ms
  59-79 instead of 148-449 per run, 4.0 s -> 1.6 s (results/fcbench-D-ws4-1245.json vs the final file).
- **The 211-257 ms single-fetch stalls** were two things. (a) My own code: a fault on a page already queued in the prefetch stream
  waited up to 250 ms for it (prefetch_wait_max_ms 250.1, 3 per tsc run). Now it waits only when the page is due within 2 round
  trips, else fetches it out of order. (b) Real TCP timeouts: A's counters showed 0.68% of segments retransmitted and 887
  timeouts; B counted 18 timeouts + 2 SYN retransmits in one bench. Not Nagle (TCP_NODELAY was already set). Handled with: BBR on
  the page server, stall detection on the stream (reconnect and re-request what is outstanding), a second connection when a
  fault gets no first byte in 40 ms (hedge), connect timeout 300 ms x 3.
- Tried and rejected, measured: 8 streams for small working sets at 2 ms (node 224-260 -> 300-530 ms, so one stream below 2,048
  ranges); a shorter wait for queued pages (4 round trips: 7-70 give-ups per node run, 396-530 ms).

### Tails that remain
- A request that strays from the recorded working set pays one round trip per 64 KiB: 1 of 16 tsc runs at 11 ms took 6,231 ms
  (484 faults to the source instead of 55, 237 MB instead of 209: a V8 GC, not a stall; results/fcbench-ablation-D.json).
- A lossy path: during an episode of 24-33 ms RTT and 2.25% ping loss between B and A, tsc first contact took 2.3-17.9 s
  (results/fcbench-B-loss-episode-1250.json; one-stream code of that moment).
- 25 node runs in a row on C: p50 328 ms, 202-930 ms (4 stall retries, 5 hedges won); on D 496 ms, 452-776 ms (results/soak-*.json).
- Four targets at once from one source: tsc 1.5-2.3 s each instead of 0.9-1.3 s alone (results/demo-final-tsc.txt).

### Soundness bug found and fixed
Decompressing a zstd run straight into the shared page cache let a guest that already held one of those pages see transient
wrong bytes (zstd writes past and re-reads its output while it works): 1 of 5 node first contacts on D exited 139 after printing
42 (results/fcbench-D-before-racefix-1257.json). Fix: decompress into a private buffer, copy only pages not yet present. After
the fix: 50 node + 50 true + 16 tsc first contacts on C and D plus the 45 of the final table, 0 wrong.

### Surviving the source (results/a-dies-wave3.txt, results/a-dies2-second-source.txt)
- Why cached clones fail after A dies (it is not "the 4th clone"): every clone touches 6-40 pages outside the recorded working
  set and not the same ones each time (fail_in_ws 0 on every failure; pages 4677 and 28418 are guest kernel memory). With only
  one first contact's pages, 1 of 5 clones of the same request answers; the others fail in 0.45 s, none hangs.
- Second source: `--src A,S`. Any target that ran `fill` can `remote_fork.py serve`. With A killed: 5/5 clones answer in
  147-165 ms from S, a never-fetched request answers in 364 ms, a first contact from nothing in 258 ms.

### Fan-out on a target (results/fanout-file-backend-C.txt, results/demo-final-node.txt)
After `fill --only mem` (1 GB in 0.8-2.2 s, 30 MB on the wire) clones restore with Firecracker's file backend over the cache and
share its pages: true 119.9 clones/s at 8 at a time (wave 2, one userfaultfd handler per clone: 80/s; celld on its own machine:
145-170/s). node -e: 18.0/s with the file backend vs 19.1/s with handlers reading the local cache: no gain, the limit is not
page copies (not found). Demo: 16 clones on each of 4 machines at once, 15-19/s each = 69 clones/s.

### celld takes a remote template (mesh/celld-remote-template.patch, for sub to apply; mesh does not edit substrate/)
`POST /template/remote {"name","src","ws"}` then the normal `/run`. Tested on B against an unmodified copy of substrate/
(mesh/celld-remote-test.sh, results/celld-remote-test.txt): register 93 ms, first run 305 ms, then 165 and 155 ms, stdout 42
each time. The patch applies to substrate/celld.py as of 13:05 UTC (patch --dry-run).

## WAVE 2 BASELINE. Time to first result on another machine (ms)

Headline, final code and a healthy source (results/final-first-contact.txt; each run starts from a flushed target):

| first contact, working set prefetch | true | node -e | warm tsc | MB moved |
|---|---|---|---|---|
| B, 2.2 ms from A (n = 8 / 8 / 4) | **115** (110-130) | **550** (536-577) | **2,651** (2,402-3,086) | 6.2 / 40.3 / 212 |
| D, 11.3 ms from A (n = 5 / 5 / 3) | 376 (372-385) | 1,320 (1,271-1,372) | 7,378 (6,772-9,426) | 6.2 / 40.4 / 214 |
| local clone on A (celld), for scale | 13.6 | 118 | 654 | 0 |
| boat fork of A + restart celld + first clone | 17,000 | 17,000 + 556 | not run | whole disk, lazily |

So against Boat's own way to get the template onto another machine (fork, 17.0 s to the first `true`), remote fork is 148x
faster for `true` (115 ms), 32x for node (550 ms vs 17.5 s). For warm tsc the fair baseline is a cold typecheck on the far
machine (10.5 s): 4.0x at 2 ms, 1.4x at 11 ms. Against a local clone on A it is 8.5x / 4.7x / 4.1x slower: the first contact pays
for the bytes.

The table below is the full matrix, measured earlier on C while A was short of memory (see item 9): its first-contact numbers
are slower than the headline for that reason.

| path | true | node -e | warm tsc | source |
|---|---|---|---|---|
| **c** local clone on A through celld (best case, same machine) | 13.6 | 118 | 654 | results/local-baseline.json |
| **remote fork, first contact, working set prefetch** (C, ping 2.3 ms) | **158** (155-179) | **988** (942-1001) | **4,883** (4,520-4,883) | results/bench-C-final-121844.json |
| remote fork, first contact, no working set (C) | 837 | 3,740 | 27,116 | same |
| remote fork, 2nd+ clone on the same target (pages local, uffd) | 32.7 | 142 | 753 | same |
| after a full background fill (file restore, A not needed) | 29.5 | 167 | 831 | same |
| **a** boat fork of A, restart celld, first clone | 17,000 = 6,672 + 4,575 + 5,731 | about the same (+556) | not run | results/baseline-boat-fork.txt |
| **b** copy all of mem + disk first (raw), then restore | 38,500 on B / 91,900 on C | same | larger (4.3 GB mem) | bench "raw full copy" lines |
| cold tool on a fresh machine (no keel) | - | - | 10,500 (warm/, sub status) | status/sub.md |

Bytes moved for a first contact: true 6.1 MB, node 34.4 MB + 6.0 MB disk, tsc 211 MB; the template is 1,074 MB (4,293 MB) of
memory + 2,940 MB of disk. Zero elision alone turns the 1 GB memory file into 100 MB on the wire (90.7% zero pages; wtscp 35.8%).

Other targets, same code (results/demo-node-3-targets.txt, demo-tsc-3-targets.txt, three targets started at the same moment):
node first contact 214 ms on the boat fork of A (fam 26 model 2, 0.6 ms ping), 596 ms at 2.2 ms ping (B), 2,900 ms at 11.3 ms ping (D);
tsc 5.6 s / 9.3 s / 17.8 s when all three pull 211 MB each through A's uplink at once; the next call is 142-150 ms (node) and
555-663 ms (tsc) on every target. Over loopback on A itself (no network) the same first contact takes 154 ms (node) and 0.9-1.7 s
(tsc) (results/loopback-first-contact-on-A.txt): the remote numbers are the link (85-107 MB/s measured, 38-52 MB/s at other times).

Full table of the final run on C (`python3 bench.py <A> 3`):

| request / state | first result ms p50 (min-max) | job ms | uffd faults | remote fetches | prefetched pages | mem MB over wire | disk MB | fetch ms p50/p99/max | ok |
|---|---|---|---|---|---|---|---|---|---|
| true/first-contact, no working set | 836.9 (815.9-969.0) | 422.7 | 292 | 292 | 0 | 17.09 | 0.0 | 2.34/3.57/211.1 | 3/3 |
| true/first-contact, working set prefetch | 158.3 (154.6-178.5) | 17.1 | 6 | 2 | 1513 | 6.11 | 0.0 | 5.53/6.26/6.3 | 3/3 |
| true/2nd+ clone, local page cache (uffd) | 32.7 (27.7-37.6) | 12.3 | 3 | 0 | 1513 | 0.0 | 0.0 | 0.00/6.72/6.7 | 10/10 |
| node/first-contact, no working set | 3739.8 (3312.1-3862.2) | 3304.8 | 1124 | 1124 | 0 | 66.53 | 6.03 | 2.56/3.50/17.4 | 3/3 |
| node/first-contact, working set prefetch | 987.8 (941.7-1001.4) | 815.1 | 28 | 16 | 9359 | 34.43 | 6.03 | 2.61/254.15/254.2 | 3/3 |
| node/2nd+ clone, local page cache (uffd) | 142.0 (132.7-160.2) | 124.6 | 9 | 0 | 9359 | 0.0 | 0.0 | 0.00/6.23/6.2 | 10/10 |
| tsc/first-contact, no working set | 27115.7 (27115.7-27115.7) | 26590.0 | 9048 | 9048 | 0 | 588.7 | 0.0 | 2.43/4.17/213.6 | 1/1 |
| tsc/first-contact, working set prefetch | 4882.8 (4519.6-4882.8) | 4731.5 | 119 | 95 | 50384 | 211.48 | 0.0 | 4.07/257.50/257.5 | 2/2 |
| tsc/2nd+ clone, local page cache (uffd) | 752.7 (617.1-1047.0) | 713.1 | 102 | 17 | 50384 | 1.09 | 0.0 | 2.97/17.93/17.9 | 10/10 |
| true/after full fill (file restore, SRC not needed) | 29.5 (23.9-32.9) | 15.5 | 0 | 0 | 0 | 0.0 | 0.0 | 0.00/0.00/0.0 | 10/10 |
| node/after full fill (file restore, SRC not needed) | 167.2 (150.7-192.2) | 153.9 | 0 | 0 | 0 | 0.0 | 0.0 | 0.00/0.00/0.0 | 10/10 |
| tsc/after full fill (file restore, SRC not needed) | 831.2 (765.1-866.8) | 811.7 | 0 | 0 | 0 | 0.0 | 0.0 | 0.00/0.00/0.0 | 10/10 |

ping: rtt min/avg/max/mdev = 2.161/2.362/2.706/0.193 ms

```
fill | benchp/raw full copy (baseline b) | benchp/mem | 26.8 s | 1074 MB logical | 1074 MB on wire | 38 MB/s
fill | benchp/raw full copy (baseline b) | benchp/disk | 65.1 s | 2940 MB logical | 2940 MB on wire | 43 MB/s
fill | benchp/fill with zero elision | benchp/mem | 3.4 s | 1074 MB logical | 100 MB on wire | 300 MB/s
fill | benchp/fill with zero elision | benchp/disk | 68.0 s | 2940 MB logical | 2350 MB on wire | 41 MB/s
fill | wtscp/fill with zero elision | wtscp/mem | 79.5 s | 4293 MB logical | 2754 MB on wire | 52 MB/s
fill | wtscp/fill with zero elision | wtscp/disk | 61.2 s | 2940 MB logical | 2350 MB on wire | 46 MB/s
```

Earlier run on B with the first version of the prefetch (ranges sorted by offset, results/bench-B-oldcode-120546.json): true 131 ms,
node 1,436 ms p50 (585-6,170), raw full copy 12.0 s + 26.5 s. tsc on D at 11.3 ms ping (results/bench-D-tsc-121028.json): 108.6 s
without working set, 10.4 s with it, 894 ms 2nd+ clone.

## Where it loses, and what we found

1. **A big working set is link-bound.** Warm tsc touches 45,079 pages (176 MB; union of 4 runs 46,319) for a one-file recheck, so
   first contact is 2.4-3.1 s at 2 ms and 6.8-9.4 s at 11 ms (212 MB at the link's ~100 MB/s; 4.5-4.9 s and 10.4 s while A was
   short of memory): at 11 ms that is close to a cold typecheck (10.5 s) on the far machine. After an
   exported-API edit the request touches 399,356 pages = 1.6 GB (full recheck, V8 GC walks the heap): the remote fork has to move
   1.6 GB and loses outright (and the job itself takes 16-18 s in a clone, local or remote). Not built: page compression.
2. **Without a recorded working set it is slow**: one round trip per 64 KiB window, 292 / 1,124 / 9,048 of them: 0.8 s, 3.7 s, 27 s
   (108.6 s at 11 ms ping). The working set must be recorded per request type (publish.sh does it through the same handler).
3. **CPU model mismatch is real.** A template snapshotted on EPYC fam 26 model 2 (flags la57, pcid) does not restore on model 68:
   `Failed to set KVM vcpu sregs: Invalid argument`. Booting the template guest with `no5lvl nopcid` fixes it: benchp and wtscp
   restore on both models (every remote run in this file is model 2 -> model 68; the boat fork target is model 2). Not tested: fam 25.
4. **When A dies** (results/a-dies.txt, rerun with the final code in a-dies-final.txt): the request whose pages are cached still
   answers on 4 of 5 clones (118-154 ms); 1 of 5 touched a page that was never fetched and failed after 440-480 ms (the 4th
   clone in both runs: not a random page, cause not found). A request never run there fails in 344 ms with
   "page source lost" (no hang). After `remote_fork.py fill` (benchp: mem 1.3-3.4 s, disk 45-113 s) the target runs everything
   without A (git --version 39-55 ms). There is no second source and no re-routing.
5. **Tail.** Single fetches stall for 211-257 ms a few times per run (fetch max column; looks like a TCP retransmit timeout, not
   investigated). One node first contact on B took 6.2 s (not explained at the time; item 9 is the likely cause).
   12 first contacts on C while another bench used A's uplink: 952-2,615 ms, p50 1,367 (results/tail-node-first-contact.txt).
6. **uffd clones do not share memory on the target.** Each clone gets private copies of its working set (35 MB for node), so
   parallel clones scale worse than celld's file-backed clones: node 4.6/s serial, 12.3/s at 8 parallel on 8 vCPU; true 24/s and
   80/s (results/parallel-clones-on-target.txt; celld on its own machine: 145-170/s). After a fill clones use the file backend.
7. **Dedupe would save 6%** of non-zero pages (`mesh stat`: 1,473 of 24,493 in benchp, 40,675 of 672,962 in wtscp): not built.
8. The disk has no working-set prefetch: node's 23 disk windows are fetched one by one inside the job.
9. **The source must hold the template in RAM.** A was memory-tight (16 GB: 5 GB of template files + 6 GB of celld thp copies +
   image; 250-400 MB free). Right after publish.sh's census had read 5 GB, the page server's files were out of A's page cache
   and the same node first contact took 9.9-13.7 s on all 4 targets (results/demo-node-4-targets-cold-source.txt); 2 minutes
   later 299 ms / 884 ms / 1,307 ms / 4,232 ms (demo-node-4-targets.txt, 4 targets at once). Fills also slowed from 85-106 to
   38-52 MB/s late in the session. Fix (built 12:22): publish now points the page server at celld's tmpfs copy of the snapshot when it
   exists, and the two unused templates were deleted on A (9.7 GB free). With A's file cache dropped on purpose
   (`echo 1 > /proc/sys/vm/drop_caches`) the 4 targets then answered in 484 / 1,244 / 2,486 / 2,756 ms
   (results/demo-node-4-targets-cold-source-tmpfs.txt); the disk image is still served from the file.

## Rerun
- source (after substrate/run-celld.sh and mk-guest-image.sh with /warm/tsc_driver.js in the image, see mesh/setup-a.sh):
  `bash ~/keel-src/mesh/build.sh && bash ~/keel-src/mesh/publish.sh`
- targets, from the box: `bash mesh/prep-target.sh <id>...`
- table: on a target `python3 ~/keel-src/mesh/bench.py <A ipv6> 3` (7 min); local baseline on A: `python3 local_baseline.py 20`
- demo (15 s): `bash mesh/demo.sh bx_acn3ep75 2001:41d0:303:2496:100::24 bx_h9c6ka2k bx_m4egd8dd bx_tr9pkyn6` (`REQ=tsc` for the typecheck)
- A dies: `bash mesh/a-dies.sh bx_acn3ep75 2001:41d0:303:2496:100::24 bx_4m3nbwv3`
