#!/bin/bash
# nvn.sh: the nested-vs-native bench chain. The SAME script runs on a Boat sandbox (a VM: clone page faults are nested) and on a
# bare-metal KVM host; same Firecracker binary, guest kernel, guest images (~/fc/keel-guest-zyg.ext4, keel-guest-warm.ext4).
# usage: bash nvn.sh [tag=boat]  ->  ~/keel/nvn/<tag>-{small,zyg-thp,zyg-hugetlb,wtsc-thp,wtsc-hugetlb}.json
#   small: nvn.py (true / node -e 1 / tsc --version / first touch per 4 KiB page, thp vs hugetlb)
#   zyg:   zygote/zbench.py sample 12 (vitest zygote, one test file per clone; verdicts against ~/keel/zyg/stock-full.json)
#   wtsc:  warm's typecheck driver, body-only edits, one clone per call (~/warm/bench_clones.py, 12 calls, one at a time)
# NVN_STEPS="small zyg wtsc" (run in that fixed order), NVN_BACKINGS="thp hugetlb" (for wtsc).
# NVN_LOWMEM=1 (hosts under 24 GB): one big template at a time, and never its thp copy and its hugetlb copy together.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); TAG=${1:-boat}; O=$HOME/keel/nvn; mkdir -p "$O"; LOW=${NVN_LOWMEM:-0}; ROOT=${CELLD_ROOT:-$HOME/keel/celld}
C=http://127.0.0.1:${CELLD_PORT:-7070}
api(){ curl -sS -m 900 -H "Authorization: Bearer $(cat ~/.keel-token)" -X "$1" "$C$2" ${3:+-d "$3"}; }
up(){ CELLD_HUGE=$1 bash "$HERE/run-celld.sh"; }
thp_off(){ [ "$LOW" = 1 ] || return 0; pkill -f 'python3 .*celld.py'; sleep 0.5; sudo umount "$ROOT/hugemem" 2>/dev/null; up 0; }
thp_on(){ [ "$LOW" = 1 ] || return 0; pkill -f 'python3 .*celld.py'; sleep 0.5; [ -z "$(ls "${CELLD_HTLB_DIR:-/mnt/keel-htlb}" 2>/dev/null)" ] && sudo sysctl -w vm.nr_hugepages=0 >/dev/null; up 1; }   # an unused 2 MiB pool is given back first
STEPS=${NVN_STEPS:-small zyg wtsc}; BACKINGS=${NVN_BACKINGS:-thp hugetlb}; has(){ case " $STEPS " in *" $1 "*) return 0;; esac; return 1; }
wait_backing(){   # template, backing -> the backing a probe clone really got
  local got="" i; for i in $(seq 1 90); do got=$(api POST /run '{"template":"'$1'","cmd":"true","backing":"'$2'"}' | grep -o '"backing": "[a-z0-9]*"' | cut -d'"' -f4); [ "$got" = "$2" ] && break; sleep 1; done; echo "$got"; }
if [ "$LOW" = 1 ]; then thp_on; else curl -fsS -m 2 $C/health >/dev/null 2>&1 || up 1; fi
if has small; then echo "== small $(date -u +%T)"; python3 "$HERE/nvn.py" "$O/$TAG-small.json" || exit 1; fi
if has zyg; then
echo "== zygote, 12 test files, one clone each $(date -u +%T)"
python3 "$HERE/zygote/zbench.py" build
echo "zyg thp: probe clone got $(wait_backing zyg thp)"
ZNOSTOCK=1 ZBACKINGS=thp ZOUT="$O/$TAG-zyg-thp.json" python3 "$HERE/zygote/zbench.py" sample 12 | grep SUMMARY
thp_off
api POST /backing '{"template":"zyg","backing":"hugetlb"}' >/dev/null; echo "zyg hugetlb: probe clone got $(wait_backing zyg hugetlb)"
ZNOSTOCK=1 ZBACKINGS=hugetlb ZOUT="$O/$TAG-zyg-hugetlb.json" python3 "$HERE/zygote/zbench.py" sample 12 | grep SUMMARY
api POST /backing '{"template":"zyg","backing":"thp"}' >/dev/null
[ "$LOW" = 1 ] && api DELETE /template/zyg >/dev/null
thp_on
fi
if has wtsc; then
[ "$LOW" = 1 ] && thp_on
echo "== warm tsc, body-only edits, one clone per call $(date -u +%T)"
if [ -d ~/warm/mutants-body ] && [ -f ~/fc/keel-guest-warm.ext4 ]; then
  api POST /template '{"name":"wtsc","image":"'$HOME'/fc/keel-guest-warm.ext4","mem_mib":4096,"vcpus":2,"ready_timeout":300,"init":"cd /home/user/excalidraw && REPO=/home/user/excalidraw exec node --max-old-space-size=3072 /warm/tsc_driver.js --stdio"}' | head -c 400; echo
  for b in $BACKINGS; do
    [ $b = hugetlb ] && thp_off
    api POST /backing '{"template":"wtsc","backing":"'$b'"}' >/dev/null
    got=$(wait_backing wtsc $b); echo "wtsc $b: probe clone got $got"
    (cd ~/warm && TPL=wtsc python3 bench_clones.py mutants-body 1 12 | tail -2 && GOT=$got python3 -c 'import json,os,sys; d=json.load(open("bench_clones.json")); json.dump({"backing_asked": sys.argv[1], "backing_got_by_probe": os.environ["GOT"], "bench_clones": d}, open(sys.argv[2], "w"), indent=1)' $b "$O/$TAG-wtsc-$b.json")
  done
  api DELETE /template/wtsc >/dev/null
else echo "skipped: needs ~/warm/mutants-body and ~/fc/keel-guest-warm.ext4"; fi
fi
grep -E 'HugePages_(Total|Free)|MemAvailable' /proc/meminfo; echo "== done $(date -u +%T)"; ls -la "$O"
