#!/bin/bash
# guest/snap-test.sh [seconds-before-checkpoint]: does a trace survive a whole-VM checkpoint? Boots the guest, starts eslint under
# keel-trace, after N s (default 25) pauses the VM, writes a full Firecracker snapshot (memory + state), KILLS that Firecracker,
# restores the snapshot in a new Firecracker process and lets the run finish. The trace must be complete: same number of events
# and unique paths as an uninterrupted run, 0 lost. Output: results/guest-snapshot.txt
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd)
N=25; [ $# -ge 1 ] && N=$1
K=$HOME/k/vmlinux-6.1.155-btf; [ -s $K.stripped ] && K=$K.stripped
W=$HOME/k/gb; mkdir -p $W $HERE/results
bash $HERE/guest/bench.sh none $K > /dev/null 2>&1 || true      # builds/refreshes the image
cd $W
cat > vm-snap.json <<EOF
{"boot-source":{"kernel_image_path":"$K","boot_args":"console=ttyS0 reboot=k panic=1 pci=off quiet ro init=/kt-init ktjob=eslint-keel"},
 "drives":[{"drive_id":"rootfs","path_on_host":"$W/root.ext4","is_root_device":true,"is_read_only":true}],
 "machine-config":{"vcpu_count":2,"mem_size_mib":4096}}
EOF
S=/tmp/fc-kt-snap.sock; S2=/tmp/fc-kt-snap2.sock
for f in $S $S2 snap.state snap.mem; do [ -e $f ] && unlink $f; done
api() { curl -s --unix-socket $1 -X $2 "http://localhost$3" -H 'Content-Type: application/json' -d "$4"; }
$HOME/fc/fc --api-sock $S --config-file vm-snap.json > boot-snap1.log 2>&1 &
P1=$!
for i in $(seq 100); do grep -q KT-START boot-snap1.log 2>/dev/null && break; sleep 0.1; done
sleep $N
t0=$(date +%s.%N)
api $S PATCH /vm '{"state":"Paused"}'
api $S PUT /snapshot/create "{\"snapshot_type\":\"Full\",\"snapshot_path\":\"$W/snap.state\",\"mem_file_path\":\"$W/snap.mem\"}"
t1=$(date +%s.%N)
kill -9 $P1; wait $P1 2>/dev/null || true
$HOME/fc/fc --api-sock $S2 > boot-snap2.log 2>&1 &
P2=$!
for i in $(seq 50); do [ -S $S2 ] && break; sleep 0.1; done
api $S2 PUT /snapshot/load "{\"snapshot_path\":\"$W/snap.state\",\"mem_backend\":{\"backend_type\":\"File\",\"backend_path\":\"$W/snap.mem\"},\"resume_vm\":true}"
t2=$(date +%s.%N)
for i in $(seq 1500); do grep -q -E "KT-END|Kernel panic" boot-snap2.log 2>/dev/null && break; kill -0 $P2 2>/dev/null || break; sleep 0.2; done
sleep 1.5; kill -9 $P2 2>/dev/null || true
{
echo "checkpoint after $N s of eslint under keel-trace: pause+snapshot $(echo "$t1 - $t0" | bc) s, first Firecracker killed, restore+resume in a new one $(echo "$t2 - $t1" | bc) s; mem file $(du -h --apparent-size snap.mem | cut -f1)"
echo "--- console before the checkpoint (Firecracker 1)"; tr -d "\r" < boot-snap1.log | sed -n "/KT-START/,\$p" | grep -v "^20" | cut -c1-300
echo "--- console after the restore (Firecracker 2)"; tr -d "\r" < boot-snap2.log | grep -E "RESULT|READSETS|ONLY-|KT-END|panic|rror" | sed 's/\x1b\[[0-9;]*m//g' | cut -c1-420
} | tee $HERE/results/guest-snapshot.txt
unlink snap.mem
