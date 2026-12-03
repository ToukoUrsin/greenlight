#!/bin/bash
# smoke.sh: functional check of celld on this sandbox (run after run-celld.sh). Exits non-zero on the first failure.
#   template with a warm process -> message job, cmd job with files/delete/outputs, timeout, stream, derived template,
#   clock and RNG after restore.
set -euo pipefail
TOK=$(cat ~/.keel-token); U=http://127.0.0.1:${CELLD_PORT:-7070}
R(){ curl -sS -m 300 -H "Authorization: Bearer $TOK" -X POST $U/$1 -d "$2"; }
J(){ python3 -c "import json,sys; d=json.load(sys.stdin); assert $1, d; print('ok  $2', d.get('timings', ''))"; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $U/run -d '{}')" = 401 ] && echo "ok  no token -> 401"
R template '{"name":"smoke","mem_mib":512,"init":"echo boot; echo KEEL_READY; n=0; while read l; do n=$((n+1)); echo \"warm[$n] got: $l\"; echo KEEL_DONE 0; done","prewarm":["node -e 1"]}' | J 'd["name"]=="smoke" and "KEEL_READY" in d["init_output_tail"]' "template with warm process"
R run '{"template":"smoke","message":"hello"}' | J 'd["exit"]==0 and d["stdout"]=="warm[1] got: hello\n"' "message to warm process (every clone sees the same warm state: n=1)"
R run '{"template":"smoke","cmd":"cat /proc/cmdline; grep -m1 ^flags /proc/cpuinfo | tr \" \" \"\\n\" | grep -c -x -e la57 -e pcid"}' | J '"no5lvl nopcid" in d["stdout"] and d["stdout"].strip().endswith("\n0")' "guest booted with no5lvl nopcid: no la57, no pcid in the guest (template restores on other EPYC models)"
R run '{"template":"smoke","message":"again"}' | J 'd["stdout"]=="warm[1] got: again\n"' "second clone is independent"
R run '{"template":"smoke","cmd":"cat a/b.txt; test ! -e package.json; echo out > o.txt; exit 3","files":{"a/b.txt":"hi\n","package.json":null},"outputs":["o.txt","missing"]}' \
  | J 'd["exit"]==3 and d["stdout"]=="hi\n" and d["outputs"]["o.txt"]["b64"]=="b3V0Cg==" and d["outputs"]["missing"] is None and d["pages_dirtied"]>0' "cmd + files + delete + outputs + exit code"
R run '{"template":"smoke","cmd":"test -e package.json && echo still-there"}' | J 'd["stdout"]=="still-there\n"' "writes of one clone are gone in the next"
R run '{"template":"smoke","cmd":"sleep 30","timeout":1}' | J 'd["timed_out"] and d["exit"]==124 and d["timings"]["total_ms"]<2000' "timeout kills the clone"
R run '{"template":"smoke","cmd":"echo a; sleep 0.2; echo b >&2","stream":true}' | python3 -c "
import json,sys; ls=[json.loads(l) for l in sys.stdin if l.strip()]; assert ls[0]=={'stdout':'a\n'} and ls[1]=={'stderr':'b\n'} and ls[2]['result']['exit']==0, ls; print('ok  stream')"
R run "{\"template\":\"smoke\",\"cmd\":\"date +%s\"}" | python3 -c "
import json,sys,time; d=json.load(sys.stdin); skew=abs(int(d['stdout'])-time.time()); assert skew<2, skew; print('ok  clock fixed after restore, skew s:', round(skew,2))"
a=$(R run '{"template":"smoke","cmd":"head -c 16 /dev/urandom | od -An -tx1"}'); b=$(R run '{"template":"smoke","cmd":"head -c 16 /dev/urandom | od -An -tx1"}')
python3 -c "
import json,sys; a,b=json.loads(sys.argv[1])['stdout'],json.loads(sys.argv[2])['stdout']; assert a!=b and len(a)>40,(a,b); print('ok  /dev/urandom differs between clones')" "$a" "$b"
R template '{"name":"smoke2","from":"smoke","cmd":"echo derived > /repo/marker"}' | J 'd["name"]=="smoke2"' "derived template (clone + job + snapshot)"
R run '{"template":"smoke2","cmd":"cat marker"}' | J 'd["stdout"]=="derived\n"' "derived template keeps the state the job left"
R pool '{"template":"smoke","size":2,"prefault":true,"wait":true}' >/dev/null
R run '{"template":"smoke","cmd":"true"}' | J 'd["timings"]["source"]=="pool" and d["exit"]==0' "prefaulted pool hit"
R pool '{"template":"smoke","size":0,"reset":true}' >/dev/null
curl -sS -X DELETE -H "Authorization: Bearer $TOK" $U/template/smoke >/dev/null; curl -sS -X DELETE -H "Authorization: Bearer $TOK" $U/template/smoke2 >/dev/null
echo "SMOKE OK"
