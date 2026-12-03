#!/bin/bash
# guest/test.sh [kernel]: boot a Firecracker microVM (2 vCPU, 1 GB) with the BTF kernel, run keel-trace INSIDE the guest,
# compare with strace there. Needs ~/trace/keel-trace-bin and ~/k/vmlinux-6.1.155-btf. Output: results/guest.txt
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd)
K=${1:-$HOME/k/vmlinux-6.1.155-btf}
W=~/k/vm; mkdir -p $W $HERE/results; cd $W
cc -O2 -static -o microbench $HERE/src/microbench.c
cp --sparse=always ~/fc/root.ext4 test.ext4
mkdir -p mnt; sudo mount -o loop test.ext4 mnt
sudo cp $HERE/keel-trace-bin microbench mnt/; sudo mkdir -p mnt/home/user/excalidraw/packages/math/src; echo x | sudo tee mnt/home/user/excalidraw/packages/math/src/point.ts >/dev/null
sudo tee mnt/kt-test.sh >/dev/null <<'EOF'
#!/bin/sh
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
mount -t proc proc /proc; mount -t sysfs sys /sys; mount -t cgroup2 none /sys/fs/cgroup; mount -t bpf bpf /sys/fs/bpf; mount -t tmpfs tmpfs /tmp; mount -t tmpfs tmpfs /run
echo KT-START; uname -r; ls -la /sys/kernel/btf/vmlinux
/keel-trace-bin --load
/keel-trace-bin -v --out /tmp/t.jsonl -- sh -c "ls -R /usr/lib > /dev/null; cat /etc/hostname; cat /nonexistent"
head -4 /tmp/t.jsonl; tail -1 /tmp/t.jsonl | cut -c1-400
echo "guest untraced:    $(/microbench 200000)"
echo "guest keel-trace:  $(/keel-trace-bin --out /tmp/m.jsonl -- /microbench 200000)"; tail -1 /tmp/m.jsonl | cut -c1-200
command -v strace >/dev/null && echo "guest strace --seccomp-bpf %file: $(strace -f -qq -e trace=%file --seccomp-bpf -o /tmp/s.txt /microbench 200000)"
t0=$(date +%s%N); ls -R /usr > /dev/null; t1=$(date +%s%N); /keel-trace-bin --out /tmp/l.jsonl -- ls -R /usr >/dev/null; t2=$(date +%s%N); strace -f -qq -e trace=%file --seccomp-bpf -o /tmp/s.txt ls -R /usr > /dev/null; t3=$(date +%s%N)
echo "guest ls -R /usr ms: untraced $(( (t1-t0)/1000000 )) keel $(( (t2-t1)/1000000 )) strace $(( (t3-t2)/1000000 ))"; tail -1 /tmp/l.jsonl | cut -c1-160
echo KT-END
sleep 1
echo b > /proc/sysrq-trigger
EOF
sudo chmod +x mnt/kt-test.sh; sudo umount mnt
sudo chmod 666 /dev/kvm
cat > vm.json <<EOF
{"boot-source":{"kernel_image_path":"$K","boot_args":"console=ttyS0 reboot=k panic=1 pci=off quiet init=/kt-test.sh"},
 "drives":[{"drive_id":"rootfs","path_on_host":"test.ext4","is_root_device":true,"is_read_only":false}],
 "machine-config":{"vcpu_count":2,"mem_size_mib":1024}}
EOF
pkill -x fc || true; S=/tmp/fc-kt.sock; [ -e $S ] && unlink $S
(timeout 120 ~/fc/fc --api-sock $S --config-file vm.json > boot.log 2>&1 &)
for i in $(seq 1 600); do grep -q -E "KT-END|Kernel panic|end Kernel" boot.log 2>/dev/null && break; sleep 0.2; done
pkill -x fc || true
tr -d "\r" < boot.log | sed -n "/KT-START/,/KT-END/p" | tee $HERE/results/guest.txt
grep -q KT-END boot.log || { echo "GUEST TEST DID NOT FINISH"; tail -20 boot.log; }
