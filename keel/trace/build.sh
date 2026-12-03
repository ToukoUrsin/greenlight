#!/bin/bash
# Build keel-trace on a Boat sandbox (Ubuntu 24.04, kernel 6.8 with BTF). ~15 s. Output: ./keel-trace-bin (+ ./keel-trace wrapper).
#   bash trace/build.sh            (run in the directory that holds src/)
set -euo pipefail
cd "$(dirname "$0")"
need=""
for p in clang libbpf-dev libelf-dev zlib1g-dev libzstd-dev; do dpkg -s $p >/dev/null 2>&1 || need="$need $p"; done
command -v bpftool >/dev/null || need="$need linux-tools-common linux-tools-$(uname -r)"
[ -n "$need" ] && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q $need >/dev/null
mkdir -p build
[ -s build/vmlinux.h ] || sudo bpftool btf dump file /sys/kernel/btf/vmlinux format c > build/vmlinux.h
clang -O2 -g -target bpf -D__TARGET_ARCH_x86 -Ibuild -c src/keel_trace.bpf.c -o build/keel_trace.bpf.o
bpftool gen skeleton build/keel_trace.bpf.o name keel_trace_bpf > build/keel_trace.skel.h
# static: one file that runs on any keel-base sandbox without dev packages
cc -O2 -Wall -Ibuild src/keel_trace.c -o keel-trace-bin -static -lbpf -lelf -lz -lzstd 2>build/static.err \
  || cc -O2 -Wall -Ibuild src/keel_trace.c -o keel-trace-bin -lbpf -lelf -lz
ls -la keel-trace-bin
