#!/bin/bash
# gen/build_all.sh OUTDIR: build every base artifact (build_base.py + couple.py) and record wall + whole-machine CPU in OUTDIR/build_cost.json
set -e; cd "$(dirname "$0")"; OUT=$1
cpu(){ awk '/^cpu /{print ($2+$3+$4+$7+$8+$9)/100}' /proc/stat; }
c0=$(cpu); t0=$(date +%s.%N)
~/pydantic/.venv/bin/python build_base.py $OUT && ~/pydantic/.venv/bin/python couple.py $OUT
c1=$(cpu); t1=$(date +%s.%N)
python3 -c "import json,sys; d=json.load(open('$OUT/build.json')); d.update(build_wall_s=$t1-$t0, build_cpu_s=$c1-$c0); json.dump(d, open('$OUT/build.json','w')); print(d)"
