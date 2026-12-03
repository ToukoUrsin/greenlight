#!/bin/bash
# rebuild-templates.sh: restart celld and rebuild the registered templates (bench, bench-coldcache, nodez) with the current
# defaults (boot args "no5lvl nopcid"). Runs ON the celld sandbox. zyg: python3 zygote/zbench.py build.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); C=http://127.0.0.1:${CELLD_PORT:-7070}
api(){ curl -sS -m 900 -H "Authorization: Bearer $(cat ~/.keel-token)" -X "$1" "$C$2" ${3:+-d "$3"}; }
bash "$HERE/run-celld.sh" || exit 1
api POST /template '{"name":"bench","mem_mib":1024,"vcpus":1,"prewarm":["true","node -e 1","node_modules/.bin/tsc --version","true","node -e 1","node_modules/.bin/tsc --version"]}' | head -c 300; echo
api POST /template '{"name":"bench-coldcache","mem_mib":1024,"vcpus":1}' | head -c 200; echo
api DELETE /template/nodez >/dev/null; python3 "$HERE/demo_clones.py" 8 4 hugetlb nodez | tail -1 | head -c 300; echo
python3 "$HERE/demo_clones.py" 8 4 hugetlb bench | tail -1 | head -c 300; echo
api GET /templates | python3 -c 'import json,sys; [print(k, v.get("boot_args"), v.get("mem_mib")) for k, v in json.load(sys.stdin).items()]'
echo "TEMPLATES READY $(date -u +%T)"
