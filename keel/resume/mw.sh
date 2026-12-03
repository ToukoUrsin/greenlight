#!/bin/bash
# Runs ON the sandbox: what breaks with more than one vitest worker (4-vCPU microVMs, template in ~/res4/w).
# cold vs cold (order), record with checkpoints, verify 6 pairs. Result: w/mw-coldcold.txt, w/rec-mw.json, w/ver-mw.txt in ~/res4.
export KEEL_RES=$HOME/res4 KEEL_VCPU=4
cd ~/res4; K="python3 src/keelres.py"
MW="pnpm test:app --watch=false packages/math packages/common packages/element packages/utils packages/excalidraw/actions"
$K cold --cmd "$MW" --out w/mw-cold1 > w/mw-cold1.json 2> w/mw.err &
$K cold --cmd "$MW" --out w/mw-cold2 > w/mw-cold2.json 2>> w/mw.err
wait
python3 - <<'EOF' > w/mw-coldcold.txt
import sys; sys.path.insert(0, 'src'); import verify as V
a, b = (V.norm_min(open('w/mw-cold%d.stdout' % i, 'rb').read()) for i in (1, 2))
print({'cold_vs_cold_equal_in_order': a == b, 'equal_as_sorted_lines': sorted(a.split('\n')) == sorted(b.split('\n'))})
EOF
$K run mw-vt3 --shm --interval 3 --budget 0 --cmd "$MW" > w/rec-mw.json 2>> w/mw.err
$K setcold mw-vt3 $(python3 -c "import json;print(json.load(open('w/mw-cold1.json'))['wall_s'])")
$K persist mw-vt3 > /dev/null
python3 src/verify.py mw-vt3 --n 6 --par 1 --rule vitest-env --min-fraction 0.2 --filter '\.test\.tsx?$' > w/ver-mw.txt 2> w/ver-mw.err
echo "MW $(date -u +%T)" >> ~/res/w/rec-done
