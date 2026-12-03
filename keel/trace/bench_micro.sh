#!/bin/bash
# Per-syscall cost: untraced with hooks unloaded / untraced with hooks loaded (the tax every other process pays) /
# keel-trace / strace --seccomp-bpf / strace ptrace.   bash bench_micro.sh [N]   (on a sandbox, nothing else running)
cd "$(dirname "$0")"; mkdir -p results build
cc -O2 -o build/microbench src/microbench.c
N=${1:-300000}
SET=execve,execveat,open,openat,openat2,creat,stat,lstat,newfstatat,statx,access,faccessat,faccessat2,readlink,readlinkat,getdents64,chdir,fchdir
{
sudo ./keel-trace-bin --unload
echo "hooks unloaded, untraced:      $(build/microbench $N)"
echo "hooks unloaded, untraced:      $(build/microbench $N)"
sudo ./keel-trace-bin --load >/dev/null
echo "hooks loaded, untraced:        $(build/microbench $N)"
echo "hooks loaded, untraced:        $(build/microbench $N)"
echo "keel-trace:                    $(sudo ./keel-trace-bin -u user --out /tmp/mb.jsonl -- build/microbench $N)  $(tail -1 /tmp/mb.jsonl | cut -c1-150)"
echo "keel-trace:                    $(sudo ./keel-trace-bin -u user --out /tmp/mb.jsonl -- build/microbench $N)"
echo "strace -f --seccomp-bpf:       $(strace -f -qq -y -s 0 -e signal=none -e trace=$SET --seccomp-bpf -o /tmp/mb.strace build/microbench $N)"
echo "strace -f (ptrace all):        $(strace -f -qq -y -s 0 -e signal=none -e trace=$SET -o /tmp/mb.strace build/microbench $N)"
} 2>&1 | tee results/micro.txt
