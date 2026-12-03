#!/bin/bash
# publish.sh (on the SOURCE sandbox, after substrate/run-celld.sh): build portable templates, record one working set per
# request type through the userfaultfd handler (window 1 = every touched page is seen), start the page server.
# Portable = guest booted with "no5lvl nopcid": a guest booted on EPYC fam 26 model 2 (la57, pcid) otherwise sets CR4 bits
# that KVM on fam 26 model 68 rejects ("Failed to set KVM vcpu sregs: Invalid argument").
set -e
HERE=$(cd "$(dirname "$0")" && pwd); cd "$HERE"
T=$(cat ~/.keel-token); H="Authorization: Bearer $T"
BA="console=ttyS0 reboot=k panic=1 pci=off quiet random.trust_cpu=on init=/keel/init no5lvl nopcid"
api(){ curl -s -H "$H" -X POST localhost:7070$1 -d "$2"; }
have(){ curl -s -H "$H" localhost:7070/templates | grep -q "\"$1\""; }
sudo chmod 666 /dev/kvm /dev/userfaultfd; sudo ufw allow 7171/tcp >/dev/null 2>&1 || true
sudo modprobe tcp_bbr 2>/dev/null; sudo sysctl -qw net.ipv4.tcp_allowed_congestion_control="reno cubic bbr" || true   # page server asks for BBR per socket
have benchp || api /template '{"name":"benchp","mem_mib":1024,"vcpus":1,"prewarm":["node -e 1","true"],"boot_args":"'"$BA"'"}' | head -c 200
have wtscp || api /template '{"name":"wtscp","mem_mib":4096,"vcpus":2,"ready_timeout":300,"boot_args":"'"$BA"'","init":"cd /home/user/excalidraw && REPO=/home/user/excalidraw exec node --max-old-space-size=3072 /warm/tsc_driver.js --stdio"}' | head -c 200
python3 remote_fork.py publish --tpl benchp --tpl wtscp
python3 "$HERE/tsc_req.py" > /tmp/mesh-tsc-files.json
export MESH_ROOT=~/keel/mesh-rec
rec(){ tpl=$1; name=$2; shift 2; python3 remote_fork.py run --src ::1 --tpl $tpl --window 1 --no-local --no-disk-ws --record $name "$@" | head -1 | python3 -c 'import json,sys; o=json.loads(sys.stdin.readline()); print("recorded", sys.argv[1], sys.argv[2], "exit", o["exit"], "pages", o["uffd"].get("recorded_pages"), "local uffd ms", o["total_ms"])' $tpl $name
  cp ~/keel/mesh-rec/cache/$tpl/ws.$name ~/keel/mesh/pub/$tpl/ws.$name; cp ~/keel/mesh-rec/cache/$tpl/ws.$name.disk ~/keel/mesh/pub/$tpl/ws.$name.disk; }
# --flush before a recording: the disk working set is "what the cache holds after the run" (image blocks read, 256 KiB windows)
rec benchp true --flush --cmd true
rec benchp node --flush --cmd 'node -e "console.log(6*7)"'
# the tsc working set is the union of 12 recorded runs (one run misses 300-900 of ~45,000 pages of the next: GC timing; with a
# union of 4 a clone still faulted on 150-450 pages outside it, with 12 on 60-80: 4.0 s -> 1.6 s first contact at 11 ms)
python3 remote_fork.py flush --tpl wtscp
for i in $(seq 1 12); do rec wtscp tsc$i --message '{"paths":["packages/math/src/point.ts"]}' --files /tmp/mesh-tsc-files.json --timeout 120; done
for i in $(seq 1 12); do cat ~/keel/mesh/pub/wtscp/ws.tsc$i; done > ~/keel/mesh/pub/wtscp/ws.tsc; cp ~/keel/mesh/pub/wtscp/ws.tsc12.disk ~/keel/mesh/pub/wtscp/ws.tsc.disk   # the last run's cache = union of all
for t in benchp wtscp; do ./mesh stat ~/keel/mesh/pub/$t/mem | sed "s/^/census $t mem /"; done
ls -la ~/keel/mesh/pub/*/
