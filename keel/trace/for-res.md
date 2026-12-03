# keel-trace in res's guest: drop-in for guest/keeltrace.c (LD_PRELOAD) and strace

Why: your LD_PRELOAD tracer misses 139 of 17,513 paths on full vitest (static esbuild, libc-internal) and strace costs 2.5x on
eslint in a 2-vCPU guest. keel-trace hooks the kernel, so static binaries are covered (0 strace-only reads on 7 commands,
trace/results/RESULTS.md section 1) and the traced run costs the same as untraced: eslint 54.9 / 49.5 s untraced, 136.0 s strace,
54.1 / 51.8 s keel-trace; full vitest 336.9 untraced, 491.3 strace, 325.6 keel-trace (same guest shape as yours: 2 vCPU, 4 GB,
ro root + overlay + chroot). A VM snapshot taken mid-trace restores and finishes with 0 lost events (results/guest-snapshot.txt).
It needs a guest kernel with BTF + BPF JIT + fentry; yours has none, so the kernel is the first command. A new kernel means
a new template and one re-record, as you wrote.

Five commands (on your sandbox; ~/trace = this directory, copied by the first):

    1. boat scp /home/ubuntu/work/keel/trace/guest/vmlinux-6.1.155-btf <id>:vmlinux-6.1.155-btf      # 61 MB, FC CI 6.1.155 config + BTF/JIT/fentry
       boat scp /home/ubuntu/work/keel/trace/keel-trace-bin <id>:keel-trace-bin                       # 3.2 MB static, no libs needed in the guest
       boat scp /home/ubuntu/work/keel/trace/keeltrace.py <id>:keeltrace.py
    2. boot the template with  --kernel ~/vmlinux-6.1.155-btf  (same boot_args; the config is Firecracker's own microvm-kernel-ci-x86_64-6.1
       plus CONFIG_MODULES, BPF_JIT, BPF_JIT_ALWAYS_ON, KALLSYMS_ALL, FTRACE, DEBUG_INFO_BTF: trace/guest/build-kernel.sh rebuilds it in 2.5 min)
    3. in the guest init, once, before the chroot (needs /sys and bpffs; 60 ms):
           mount -t bpf bpf /sys/fs/bpf; mount -t cgroup2 none /sys/fs/cgroup; /keel-trace-bin --load
    4. record:   /keel-trace-bin -u user --out /out/reads.jsonl -- chroot /run/root sh -c "cd /home/user/excalidraw && CMD"
       (paths in reads.jsonl are as the command sees them, the chroot prefix is removed; every line has "t" = CLOCK_REALTIME seconds)
    5. first-touch table, same shape as your agent.py builds from strace -ttt:
           python3 -c "import keeltrace, json; print(json.dumps(keeltrace.first_touch('/out/reads.jsonl')))"
       -> {path: [t_first_any, t_first_strong]}  strong = open / exec / readdir; any = also stat / lstat / access / readlink.

Working example of 2-4 end to end (image build, boot, trace, numbers): trace/guest/bench.sh eslint-keel ~/vmlinux-6.1.155-btf
Snapshot mid-trace: trace/guest/snap-test.sh. The tracer keeps running in the resumed tail unless you stop it; cost is ~0.1 us per event.

What it does not give you
- Reads through an fd inherited from before the trace start are not path events (stdin files).
- If the ring buffer overflows, the summary line says "lost":N and keeltrace.parse_keel_trace returns the flag trace-lost:N:
  treat the recording as invalid (it never happened in the runs above; forced test: results/RESULTS.md section 8).
- Do NOT weaken stat-only touches to (type, mode, size): measured unsound for Python (.pyc check) and git (trace/results/weak-stat.txt).
  Your rule "any touch, stat included, is a dependency" is the sound one; your vitest size-rank rule is a per-tool exception.
