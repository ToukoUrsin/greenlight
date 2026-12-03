#!/bin/bash
# guest/build-kernel.sh: the Firecracker CI guest kernel (6.1.155, what keel-base ships as ~/fc/vmlinux) has no BTF, so
# fentry/CO-RE programs cannot load in a microVM. This rebuilds the same version with the same FC config plus
# BTF + ftrace + BPF JIT. Output: ~/k/vmlinux-6.1.155-btf. ~4 min on a large sandbox.
# MODULES is needed only because BPF_JIT depends on it in 6.1 (module_alloc); without the JIT, fentry/fexit programs fail to
# load with ENOMEM ("processed 0 insns"). No module is built or loaded.
set -euo pipefail
mkdir -p ~/k && cd ~/k
dpkg -s dwarves >/dev/null 2>&1 || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q build-essential flex bison libelf-dev libssl-dev bc dwarves zstd cpio >/dev/null
[ -d linux-6.1.155 ] || { curl -sL -o linux.tar.xz https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-6.1.155.tar.xz; tar xf linux.tar.xz; }
[ -s fc.config ] || curl -sL -o fc.config https://raw.githubusercontent.com/firecracker-microvm/firecracker/main/resources/guest_configs/microvm-kernel-ci-x86_64-6.1.config
cd linux-6.1.155
cp ../fc.config .config
scripts/config -e MODULES -e BPF -e BPF_SYSCALL -e BPF_JIT -e BPF_JIT_ALWAYS_ON -e KALLSYMS_ALL -e BPF_EVENTS -e CGROUPS -e CGROUP_BPF -e FTRACE -e FUNCTION_TRACER -e DYNAMIC_FTRACE \
  -e KPROBES -e KPROBE_EVENTS -e TRACING -d DEBUG_INFO_NONE -e DEBUG_INFO -e DEBUG_INFO_DWARF_TOOLCHAIN_DEFAULT -d DEBUG_INFO_REDUCED \
  -d DEBUG_INFO_SPLIT -e DEBUG_INFO_BTF -e PERF_EVENTS -d DEBUG_INFO_COMPRESSED
make olddefconfig >/dev/null
grep -E "^CONFIG_(DEBUG_INFO_BTF|DYNAMIC_FTRACE_WITH_DIRECT_CALLS|BPF_SYSCALL|FUNCTION_TRACER|BPF_JIT|CGROUP_BPF)=" .config
time make -j$(nproc) vmlinux 2>&1 | tail -3
cp vmlinux ../vmlinux-6.1.155-btf
readelf -S ../vmlinux-6.1.155-btf | grep -i btf; ls -la ../vmlinux-6.1.155-btf
