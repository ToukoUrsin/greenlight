set -e
cd ~/fc
B=http://spec.ccfc.min.s3.amazonaws.com/firecracker-ci/v1.15/x86_64
[ -f vmlinux ] || curl -fsS -o vmlinux $B/vmlinux-6.1.155
[ -f root.sqfs ] || curl -fsS -o root.sqfs $B/ubuntu-24.04.squashfs
if [ ! -f root.ext4 ]; then sudo apt-get install -y -qq squashfs-tools >/dev/null 2>&1; sudo rm -rf sq; sudo unsquashfs -q -d sq root.sqfs; truncate -s 1G root.ext4; sudo mkfs.ext4 -q -d sq -F root.ext4; fi
sudo chmod 666 /dev/kvm
cat > vm.json <<EOF
{"boot-source":{"kernel_image_path":"vmlinux","boot_args":"console=ttyS0 reboot=k panic=1 pci=off quiet"},
 "drives":[{"drive_id":"rootfs","path_on_host":"root.ext4","is_root_device":true,"is_read_only":true}],
 "machine-config":{"vcpu_count":1,"mem_size_mib":256}}
EOF
pkill -x fc || true; rm -f /tmp/fc*.sock snap.vmstate snap.mem
t0=$(date +%s%N)
(./fc --api-sock /tmp/fc0.sock --config-file vm.json > boot.log 2>&1 &)
for i in $(seq 1 200); do grep -q -E 'login:|Welcome to' boot.log 2>/dev/null && break; sleep 0.05; done
t1=$(date +%s%N); echo "cold boot to login ms: $(( (t1-t0)/1000000 ))"; tail -c 200 boot.log | tr -d '\r' | tail -2
api(){ curl -s --unix-socket $1 -X $2 "http://localhost$3" -H 'Content-Type: application/json' -d "$4"; }
api /tmp/fc0.sock PATCH /vm '{"state":"Paused"}'
t2=$(date +%s%N)
api /tmp/fc0.sock PUT /snapshot/create '{"snapshot_type":"Full","snapshot_path":"snap.vmstate","mem_file_path":"snap.mem"}'
t3=$(date +%s%N); echo "snapshot ms: $(( (t3-t2)/1000000 ))"; ls -la snap.vmstate snap.mem | awk '{print $5, $9}'
pkill -x fc || true; sleep 0.3
restore(){ s=/tmp/fcr$1.sock; rm -f $s; (./fc --api-sock $s > r$1.log 2>&1 &); while [ ! -S $s ]; do sleep 0.002; done
  api $s PUT /snapshot/load '{"snapshot_path":"snap.vmstate","mem_backend":{"backend_path":"snap.mem","backend_type":"File"},"resume_vm":true}'; }
for k in 1 2 3; do a=$(date +%s%N); restore $k; b=$(date +%s%N); echo "restore $k ms: $(( (b-a)/1000000 ))"; done
api /tmp/fcr1.sock GET /vm ''; echo
N=${1:-100}
free -m | sed -n 2p
a=$(date +%s%N); for k in $(seq 10 $((9+N))); do restore $k & done; wait; b=$(date +%s%N)
echo "$N clones restored in ms: $(( (b-a)/1000000 ))"; sleep 2
echo "fc procs: $(pgrep -x fc | wc -l)"; free -m | sed -n 2p
pkill -x fc || true
