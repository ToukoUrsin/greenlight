#!/bin/bash
# run-all.sh: rebuild the zygote image + template and run every zygote measurement, one after the other (ON the celld sandbox).
# usage: bash ~/keel/substrate/zygote/run-all.sh   -> ~/keel/zyg/*.json, log on stdout
cd ~/keel/substrate || exit 1
Z=zygote/zbench.py
echo "== image $(date -u +%T)"; OUT=$HOME/fc/keel-guest-zyg.ext4 EXTRA_DIRS=$HOME/keel/substrate/zygote:/zygote bash mk-guest-image.sh 2>&1 | tail -2
echo "== template $(date -u +%T)"; python3 $Z build 3072 2
python3 - <<'EOF'
import os
f = os.path.expanduser("~/keel/zyg/stock-full.json")
if os.path.exists(f): os.rename(f, f + ".loaded-run")
EOF
echo "== stock full suite $(date -u +%T)"; python3 $Z stock
echo "== suite thp c16 $(date -u +%T)"; python3 $Z suite 16 thp
echo "== suite hugetlb c16 $(date -u +%T)"; python3 $Z suite 16 hugetlb
echo "== sample 12 $(date -u +%T)"; python3 $Z sample 12
echo "== mutants $(date -u +%T)"; python3 $Z mutants thp
echo "== done $(date -u +%T)"
