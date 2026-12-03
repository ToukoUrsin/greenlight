# celld bench (16 vCPU, 32093 MB, AMD EPYC fam 26 model 68, quick=False)

Template: 1024 MB guest, cold boot 805 ms, snapshot 1715 ms, build wall 5571 ms.

| command | how | e2e p50 ms | e2e p99 ms | restore p50 | vsock connect p50 | job p50 | 4K pages touched + 2M maps | pages dirtied (by job) | parked RAM pages |
|---|---|---|---|---|---|---|---|---|---|
| true | BASELINE plain fork+exec on sandbox | 0.35 | 0.67 | | | | | | |
| true | clone, nothing pooled | 12.35 | 15.18 | 1.92 | 3.54 | 6.11 | 2629.0 + 9.0 | 356.0 (356.0) | 0.0 |
| true | clone, template memory in 4 KiB page cache | 18.47 | 23.51 | 1.97 | 5.63 | 9.91 | 4657.0 + 0.0 | 356.0 (356.0) | 0.0 |
| true | clone, template memory on hugetlbfs (write = 2 MiB copy) | 9.8 | 15.25 | 2.59 | 3.76 | 2.76 | 10752.0 + 9.0 | 10752.0 (10752.0) | 0.0 |
| true | clone, template not prewarmed | 15.14 | 21.17 | 2.2 | 3.85 | 7.96 | 2587.0 + 9.0 | 427.0 (427.0) | 0.0 |
| true | clone from pool (restored, paused) | 11.69 | 15.48 | 0.34 | 4.25 | 6.31 | 2613.0 + 9.0 | 355.0 (351.0) | 4.0 |
| true | pool, prefaulted with 'true' | 2.66 | 19.82 | 0.3 | 0.28 | 1.24 | 2682.0 + 9.0 | 372.0 (16.0) | 355.0 |
| true | clone, pre-spawned Firecracker | 16.35 | 23.71 | 2.51 | 4.75 | 7.45 | 2630.0 + 9.0 | 357.0 (357.0) | 0.0 |
| node -e 1 | BASELINE plain fork+exec on sandbox | 15.35 | 19.88 | | | | | | |
| node -e 1 | clone, nothing pooled | 97.88 | 108.47 | 2.45 | 3.82 | 90.1 | 14107.0 + 9.0 | 2979.5 (2979.5) | 0.0 |
| node -e 1 | clone, template memory in 4 KiB page cache | 108.2 | 114.34 | 2.5 | 5.87 | 98.29 | 17119 + 0 | 2980 (2980) | 0 |
| node -e 1 | clone, template memory on hugetlbfs (write = 2 MiB copy) | 42.52 | 54.32 | 3.01 | 3.92 | 33.69 | 30208 + 9 | 30208 (30208) | 0 |
| node -e 1 | clone, template not prewarmed | 139.44 | 153.29 | 2.33 | 3.8 | 131.47 | 15236.5 + 9.0 | 12940.5 (12940.5) | 0.0 |
| node -e 1 | clone from pool (restored, paused) | 94.5 | 104.9 | 0.39 | 4.46 | 88.28 | 14125 + 9 | 2982 (2978) | 4 |
| node -e 1 | pool, prefaulted with 'true' | 106.74 | 143.04 | 0.54 | 0.73 | 102.47 | 14148 + 9 | 2988 (2634) | 356 |
| node -e 1 | pool, prefaulted with same cmd | 42.53 | 50.48 | 0.71 | 0.6 | 38.45 | 14996 + 9 | 3000 (21) | 2980 |
| tsc --version | BASELINE plain fork+exec on sandbox | 55.1 | 108.64 | | | | | | |
| tsc --version | clone, nothing pooled | 283.66 | 346.39 | 3.15 | 4.67 | 272.41 | 22964.0 + 10.0 | 8809.0 (8809.0) | 0.0 |
| tsc --version | clone, template memory in 4 KiB page cache | 298.11 | 335.44 | 3.15 | 7.06 | 284.81 | 25912 + 0 | 8808 (8808) | 0 |
| tsc --version | clone, template memory on hugetlbfs (write = 2 MiB copy) | 92.17 | 122.35 | 4.38 | 5.42 | 81.33 | 31232 + 10 | 31232 (31232) | 0 |
| tsc --version | clone, template not prewarmed | 522.36 | 648.34 | 5.1 | 5.46 | 509.93 | 26123.5 + 9.0 | 23708.0 (23708.0) | 0.0 |
| tsc --version | clone from pool (restored, paused) | 343.18 | 510.0 | 0.65 | 8.14 | 331.73 | 22966 + 10 | 8822 (8818) | 4 |
| tsc --version | pool, prefaulted with 'true' | 321.78 | 650.47 | 2.0 | 1.19 | 316.58 | 22984 + 10 | 8817 (8462) | 356 |
| tsc --version | pool, prefaulted with same cmd | 86.88 | 103.42 | 0.69 | 0.95 | 82.32 | 23716 + 10 | 8857 (34) | 8832 |

e2e = wall time at an HTTP client on the sandbox for POST /run. Pages are 4 KiB. 'parked RAM pages' = private pages a pooled clone already holds while it waits.

| mode (cmd true) | concurrent callers | calls | clones per second | per-call p50 ms | p99 ms | cores busy user/sys/guest/idle |
|---|---|---|---|---|---|---|
| cold | 1 | 200 | 61.0 | 14.92 | 22.67 | 0.7/0.6/0.5/14.3 |
| cold | 4 | 200 | 144.5 | 25.78 | 38.17 | 2.6/2.1/2.1/10.6 |
| cold | 8 | 200 | 169.9 | 45.31 | 60.47 | 5.0/3.6/4.4/7.0 |
| cold | 16 | 400 | 161.7 | 93.88 | 123.68 | 8.6/5.4/8.1/1.6 |
| cold | 32 | 800 | 155.6 | 185.54 | 367.55 | 9.3/5.7/8.9/0.7 |
| cold | 64 | 1600 | 139.2 | 392.59 | 930.38 | 9.1/6.1/8.7/0.6 |
| cold_no_hugepages | 1 | 200 | 37.7 | 24.87 | 36.51 | 1.4/1.6/0.7/12.2 |
| cold_no_hugepages | 16 | 400 | 98.0 | 156.61 | 227.26 | 9.3/5.6/8.9/0.8 |
| cold_hugetlb | 1 | 200 | 92.6 | 10.03 | 15.23 | 0.5/1.1/0.2/13.4 |
| cold_hugetlb | 4 | 200 | 174.2 | 21.85 | 34.51 | 1.4/3.6/0.7/9.9 |
| cold_hugetlb | 16 | 400 | 149.7 | 100.83 | 179.72 | 2.0/6.0/1.1/6.8 |
| pool_prefault | 16 | 400 | 467.7 | 30.17 | 55.36 | 4.1/3.6/3.3/7.1 |
| pool_prefault | 64 | 1600 | 425.0 | 131.29 | 242.41 | 4.9/3.0/4.1/6.9 |

| live clones asked | live | fill s | MemAvailable MB | page tables MB |
|---|---|---|---|---|
| 250 | 250 | 0.84 | 10443 | 109 |
| 500 | 500 | 0.88 | 10822 | 94 |
| 1000 | 1000 | 1.62 | 11098 | 77 |
| 2000 | 2000 | 3.6 | 9102 | 140 |
| 3000 | 3000 | 4.53 | 7619 | 203 |
| 4000 | 4000 | 5.02 | 5638 | 267 |

RAM per parked clone: 0.37 MB (MemAvailable delta when 4000 clones were destroyed).
Jobs served from that pool afterwards: e2e p50 18.34 ms.

Identity of two clones of one template (date, urandom, boot_id, node Math.random/crypto/pid, hostname, uptime, machine-id):
- ['1796294063.026920572', ' 00 9f 3f b5 bd fc da 39', '81f452ec-bf7b-4320-9d36-3c025bb63090', '0.04474733366600059 79b74dc5 329', 'keel', '3.70 2.69', '6acd482830ec4ce6b52a0d7c7eefbfff', '']
- ['1796294063.232341547', ' 01 2a ba e5 3d 4d 0e f7', 'c4e5ec95-db05-4b0a-a0e0-a3e279349be4', '0.26270939637080015 6441a383 329', 'keel', '3.69 2.69', '6acd482830ec4ce6b52a0d7c7eefbfff', '']
- host time: 1796294063.400250

| BASELINE boat fork --wait ms | first boat exec true ms | later exec true ms | fan-out: fork CPU | template restored on fork | first clone call ms | later p50 ms |
|---|---|---|---|---|---|---|
| 6502 | 92 | [83, 90] | AMD EPYC (fam 26 model 2) | True | 8439.3 | 265.5 |
| 10702 | 103 | [111, 118] | AMD EPYC (fam 26 model 2) | True | 6429.5 | 151.1 |

Template was snapshotted on: AMD EPYC fam 26 model 68
