#!/bin/bash
# run-verify.sh: verdict equality in a regime that is NOT fault-bound (ON the celld sandbox, after run-all.sh's stock run):
# rebuilds image + template, then the 161 files as clones 4 at a time (thp), then the 20 mutants one clone at a time (hugetlb).
cd ~/keel/substrate || exit 1
Z=zygote/zbench.py
echo "== image $(date -u +%T)"; OUT=$HOME/fc/keel-guest-zyg.ext4 EXTRA_DIRS=$HOME/keel/substrate/zygote:/zygote bash mk-guest-image.sh 2>&1 | tail -1
echo "== template $(date -u +%T)"; python3 $Z build 3072 2 | cut -c1-120
echo "== suite thp c4 $(date -u +%T)"; python3 $Z suite 4 thp
echo "== mutants hugetlb, one clone at a time $(date -u +%T)"; ZCONC=1 python3 $Z mutants hugetlb
echo "== done $(date -u +%T)"
