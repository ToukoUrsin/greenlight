#!/bin/bash
# guest/bench.sh JOB [kernel]: keel-trace INSIDE a Firecracker microVM set up the way resume/ does it (2 vCPU, 4 GB, read-only
# root image shared by all VMs, overlay with tmpfs upper, tools run in a chroot), against strace and untraced.
# JOB = eslint | vitest | vitest-keel | eslint-keel | small | none (only builds the image and boots once). Needs ~/k/vmlinux-6.1.155-btf (guest/build-kernel.sh) and ~/trace/keel-trace-bin.
# Output: results/guest-JOB.txt. Several JOBs can run at the same time (one VM each).
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd)
JOB=$1; K=$HOME/k/vmlinux-6.1.155-btf; [ $# -ge 2 ] && K=$2
W=$HOME/k/gb; mkdir -p $W $HERE/results; cd $W
NODE=$HOME/.nvm/versions/node/v24.22.1
(
flock 9
if [ ! -s root.ext4 ] || [ $HERE/keel-trace-bin -nt root.ext4 ] || [ $HERE/guest/bench.sh -nt root.ext4 ]; then
  [ -d $HOME/.cache/node/corepack ] || (cd $HOME/excalidraw && pnpm --version >/dev/null)
  [ -d sq ] || sudo unsquashfs -q -d sq $HOME/fc/root.sqfs
  sudo mkdir -p sq/home/user/.nvm/versions/node sq/home/user/.cache/node sq/proc sq/sys sq/run sq/tmp sq/dev
  [ -d sq$NODE ] || sudo cp -a $NODE sq/home/user/.nvm/versions/node/
  [ -d sq/home/user/excalidraw ] || sudo cp -a $HOME/excalidraw sq/home/user/excalidraw
  [ -d sq/home/user/.cache/node/corepack ] || sudo cp -a $HOME/.cache/node/corepack sq/home/user/.cache/node/
  sudo cp $HERE/keel-trace-bin sq/keel-trace-bin
  sudo tee sq/kt-init >/dev/null <<'EOF'
#!/bin/sh
mount -t proc proc /proc; mount -t sysfs sys /sys
mount -t tmpfs -o size=90% tmpfs /run
mkdir -p /run/up /run/work /run/root
mount -t overlay overlay -o lowerdir=/,upperdir=/run/up,workdir=/run/work /run/root || echo KT_OVERLAY_FAIL
R=/run/root
mount -t proc proc $R/proc; mount -t sysfs sys $R/sys; mount -t devtmpfs dev $R/dev
mkdir -p $R/dev/pts $R/dev/shm; mount -t devpts devpts $R/dev/pts; mount -t tmpfs tmpfs $R/dev/shm
mount -t tmpfs tmpfs $R/tmp; mount -t tmpfs tmpfs $R/run
mount -t cgroup2 none $R/sys/fs/cgroup; mount -t bpf bpf $R/sys/fs/bpf
ip link set lo up 2>/dev/null; hostname keel
chroot $R /bin/bash /kt-bench.sh
sleep 1   # let the serial console drain before the reset
echo b > /proc/sysrq-trigger
EOF
  sudo tee sq/kt-bench.sh >/dev/null <<'EOF'
export HOME=/home/user PATH=/home/user/.nvm/versions/node/v24.22.1/bin:/usr/sbin:/usr/bin:/sbin:/bin CI=1 COREPACK_ENABLE_NETWORK=0 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
SET=execve,execveat,open,openat,openat2,creat,stat,lstat,newfstatat,statx,access,faccessat,faccessat2,readlink,readlinkat,getdents64,chdir,fchdir,rename,renameat,renameat2,unlink,unlinkat,mkdir,mkdirat,rmdir,symlink,symlinkat,link,linkat,truncate,socket,connect,utimensat,chmod,fchmodat
cd /home/user/excalidraw
JOB=$(tr ' ' '\n' < /proc/cmdline | sed -n 's/^ktjob=//p')
echo KT-START job=$JOB kernel=$(uname -r) cpus=$(nproc) mem_mb=$(free -m | awk 'NR==2{print $2}') root=$(stat -f -c %T /)
/keel-trace-bin --load
run() { # name mode cmd
  local name=$1 mode=$2 cmd=$3 t0 t1 rc=0 extra=
  t0=$(date +%s%N)
  case $mode in
    plain) bash -c "$cmd" > /tmp/out 2>&1 || rc=$?;;
    keel) /keel-trace-bin --out /tmp/kt.jsonl -- bash -c "$cmd" > /tmp/out 2>&1 || rc=$?;;
    strace) strace -f -qq -y -s 0 -X abbrev -e signal=none -e trace=$SET --seccomp-bpf -o /tmp/st.txt bash -c "$cmd" > /tmp/out 2>&1 || rc=$?;;
  esac
  t1=$(date +%s%N)
  if [ $mode = keel ]; then
    extra=" $(tail -1 /tmp/kt.jsonl | python3 -c 'import sys,json; s=json.loads(sys.stdin.read()); print(json.dumps({k: s.get(k) for k in ("events","unique","failed_probes","lost","truncated","events_per_s","left_procs")}))')"
    extra="$extra paths_under_/run/root=$(grep -c '"path":"/run/root' /tmp/kt.jsonl || true) paths_under_repo=$(grep -c '"path":"/home/user/excalidraw' /tmp/kt.jsonl || true)"
  fi
  [ $mode = strace ] && extra=" strace_lines=$(wc -l < /tmp/st.txt)" && : > /tmp/st.txt
  echo "RESULT $name $mode wall_s=$(( (t1-t0)/1000000 )).ms exit=$rc$extra out_tail=$(tail -c 300 /tmp/out | tr '\n' ' ' | sed 's/\x1b\[[0-9;]*m//g' | tail -c 110)"
}
case $JOB in
  small) for m in plain keel strace plain keel strace; do run git-status $m "git status"; run prettier $m "pnpm test:other"; run vitest-one $m "pnpm vitest run packages/math/tests/point.test.ts"; done;;
  eslint) run warmup plain "pnpm test:other"; for m in plain keel strace keel plain; do run eslint $m "pnpm test:code"; done;;
  vitest) run warmup plain "pnpm vitest run packages/math/tests/point.test.ts"; for m in plain keel strace; do run vitest-all $m "pnpm test:app --watch=false"; done;;
  eslint-keel) run eslint keel "pnpm test:code"; cp /tmp/kt.jsonl /tmp/a.jsonl; run eslint-again keel "pnpm test:code"   # snap-test.sh checkpoints during the first
    python3 -c '
import json
def s(f): return {(r["path"], r["kind"], r["ok"]) for r in map(json.loads, open(f)) if r.get("op") == "r"}
a, b = s("/tmp/a.jsonl"), s("/tmp/kt.jsonl")
print("READSETS first (checkpointed) run:", len(a), "second (uninterrupted) run:", len(b), "only-first:", len(a - b), "only-second:", len(b - a))
for x in sorted(a - b)[:40]: print("ONLY-FIRST", x)
for x in sorted(b - a)[:10]: print("ONLY-SECOND", x)';;
  vitest-keel) run warmup plain "pnpm vitest run packages/math/tests/point.test.ts"; run vitest-all keel "pnpm test:app --watch=false";;
esac
echo KT-END
EOF
  sudo chmod +x sq/kt-init
  truncate -s 0 root.new.ext4; truncate -s 4G root.new.ext4
  sudo mkfs.ext4 -q -F -d sq root.new.ext4; sudo chown $(id -un) root.new.ext4; mv root.new.ext4 root.ext4
fi
) 9> $W/.lock
sudo chmod 666 /dev/kvm
cat > vm-$JOB.json <<EOF
{"boot-source":{"kernel_image_path":"$K","boot_args":"console=ttyS0 reboot=k panic=1 pci=off quiet ro init=/kt-init ktjob=$JOB"},
 "drives":[{"drive_id":"rootfs","path_on_host":"$W/root.ext4","is_root_device":true,"is_read_only":true}],
 "machine-config":{"vcpu_count":2,"mem_size_mib":4096}}
EOF
S=/tmp/fc-kt-$JOB.sock; [ -e $S ] && unlink $S
timeout 2400 $HOME/fc/fc --api-sock $S --config-file vm-$JOB.json > boot-$JOB.log 2>&1 || true
tr -d "\r" < boot-$JOB.log | sed -n "/KT-START/,/KT-END/p" | sed 's/\x1b\[[0-9;]*m//g' > $HERE/results/guest-$JOB.txt
grep -q KT-END boot-$JOB.log || { echo "GUEST BENCH DID NOT FINISH"; tail -5 boot-$JOB.log; }
cat $HERE/results/guest-$JOB.txt
