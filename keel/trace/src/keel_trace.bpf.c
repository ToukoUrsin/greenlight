// SPDX-License-Identifier: GPL-2.0
// keel-trace: kernel-side read-set tracer. One cgroup, VFS-level hooks, paths resolved in the kernel.
//
// Why these hooks (Linux 6.8):
//   do_filp_open      every open/openat/openat2/creat/io_uring open AND exec (do_open_execat), incl. the kernel-internal
//                     opens of #! interpreters and the ELF loader that strace never shows. fexit: we get the struct file
//                     (resolved path, symlinks followed) or the errno (failed probe = negative dependency).
//   filename_lookup   every path-taking syscall that is not an open: stat/lstat/statx/newfstatat/access/faccessat2/
//                     readlink(at)/chdir/statfs/getxattr/... one hook instead of a syscall list. fexit: errno + LOOKUP_FOLLOW.
//   vfs_fstat         fstat(fd) and glibc's fstatat(fd,"",AT_EMPTY_PATH) fast path.
//   sys_getdents(64)  directory listings (hooked at the syscall, not iterate_dir: overlayfs calls iterate_dir on its
//                     lower/upper dirs from the same task and would leak backing-store paths into the read set).
//   do_unlinkat, do_rmdir, do_renameat2, do_mkdirat, do_symlinkat, do_linkat, do_mknodat, vfs_truncate, chmod_common,
//   chown_common, vfs_utimes: writes (memo needs them to replay outputs and to refuse writes outside the workspace).
//   security_socket_connect: network use => not cacheable.   sched_process_fork: pid set.
// Events are variable-size records in one BPF ring buffer; a failed reservation bumps 'lost' and user space turns
// lost>0 into "do not cache".
#include "vmlinux.h"
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_tracing.h>
#include <bpf/bpf_core_read.h>

char LICENSE[] SEC("license") = "GPL";

#define SEG 4096
#define COMP 256
#define MAXDEPTH 96
#define F_TRUNC_PATH 0x80000000u

enum { EV_OPEN = 1, EV_LOOKUP, EV_FSTAT, EV_READDIR, EV_WATT, EV_WRES, EV_WPATH, EV_CONNECT, EV_FORK };

struct hdr {
	__u64 ts;
	__u32 tid, tgid;
	__s32 ret;
	__u32 flags;
	__u16 type, name_len, base_len, res_len;
};
struct scratch {
	struct dentry *w_dentry; struct mount *w_mnt; struct dentry *w_rootd; struct mount *w_rootm;
	__u32 w_off, w_limit, w_done, w_slot;   // walk state (not emitted)
	struct hdr h;
	char data[SEG * 3 + COMP * 2];
};

struct { __uint(type, BPF_MAP_TYPE_PERCPU_ARRAY); __uint(max_entries, 1); __type(key, __u32); __type(value, struct scratch); } scratch_map SEC(".maps");
// The programs are loaded and attached ONCE per machine and pinned in bpffs (loading + attaching 27 trampolines costs
// ~3.8 s, measured; a per-run load made 'git status' 3.9 s instead of 8 ms). A run = one cgroup + one slot:
//   sessions: cgroup id -> slot      rbs[slot]: that run's own ring buffer      stats[slot]: lost/emitted/bytes
// so concurrent traced commands do not share a buffer, and an untraced process pays one hash miss per hooked call.
#define NSLOT 64
struct inner_rb { __uint(type, BPF_MAP_TYPE_RINGBUF); __uint(max_entries, 16 << 20); };
struct { __uint(type, BPF_MAP_TYPE_ARRAY_OF_MAPS); __uint(max_entries, NSLOT); __type(key, __u32); __array(values, struct inner_rb); } rbs SEC(".maps");
struct { __uint(type, BPF_MAP_TYPE_HASH); __uint(max_entries, 1024); __type(key, __u64); __type(value, __u32); } sessions SEC(".maps");
struct { __uint(type, BPF_MAP_TYPE_HASH); __uint(max_entries, NSLOT); __type(key, __u32); __type(value, __u32); } claims SEC(".maps");
struct kstats { __u64 lost, emitted, bytes; };
struct { __uint(type, BPF_MAP_TYPE_ARRAY); __uint(max_entries, NSLOT); __type(key, __u32); __type(value, struct kstats); } stats SEC(".maps");

static __always_inline int in_scope(void)
{
	__u64 cgid = bpf_get_current_cgroup_id();
	return bpf_map_lookup_elem(&sessions, &cgid) != 0;
}

static __always_inline struct scratch *get_scratch(__u16 type)
{
	__u64 cgid = bpf_get_current_cgroup_id();
	__u32 *slot = bpf_map_lookup_elem(&sessions, &cgid);
	if (!slot) return 0;
	__u32 z = 0;
	struct scratch *s = bpf_map_lookup_elem(&scratch_map, &z);
	if (!s) return 0;
	s->w_slot = *slot;
	s->h.type = type; s->h.name_len = 0; s->h.base_len = 0; s->h.res_len = 0; s->h.flags = 0; s->h.ret = 0;
	return s;
}

static __always_inline void emit(struct scratch *s, __u32 len)
{
	__u64 pt = bpf_get_current_pid_tgid();
	s->h.ts = bpf_ktime_get_ns();
	s->h.tid = (__u32)pt; s->h.tgid = pt >> 32;
	if (len > sizeof(s->data)) len = sizeof(s->data);
	__u32 slot = s->w_slot;
	void *rb = bpf_map_lookup_elem(&rbs, &slot);
	struct kstats *st = bpf_map_lookup_elem(&stats, &slot);
	if (!rb || !st) return;
	// No wakeup per event: the consumer drains every 2 ms on a timer. A wakeup per event costs a reschedule (a VM exit per event
	// inside a guest: measured +2.9 us/event in a 2-vCPU Firecracker guest vs +0.7 us on the host). Above 1 MB queued, wake it anyway.
	__u64 fl = bpf_ringbuf_query(rb, BPF_RB_AVAIL_DATA) > (1 << 20) ? BPF_RB_FORCE_WAKEUP : BPF_RB_NO_WAKEUP;
	if (bpf_ringbuf_output(rb, &s->h, sizeof(struct hdr) + len, fl)) __sync_fetch_and_add(&st->lost, 1);
	else { __sync_fetch_and_add(&st->emitted, 1); __sync_fetch_and_add(&st->bytes, sizeof(struct hdr) + len); }
}

// Appends the components of (dentry, vfsmnt) leaf-first, each NUL-terminated, crossing mount points upwards.
// User space reverses them. Returns the new offset; sets F_TRUNC_PATH if the walk did not reach the root.
// Verifier notes (measured): as an inlined bounded loop, and as bpf_loop with the cursor on the stack, the 6.8 verifier
// ran out of its 1M-instruction budget (it re-simulates the callback for every widening of the cursor's range).
// With the walk state in the per-CPU map value every iteration starts from unknown scalars and converges at once.
static long walk_cb(__u32 idx, void *vctx)
{
	__u32 z = 0;
	struct scratch *s = bpf_map_lookup_elem(&scratch_map, &z);
	if (!s) return 1;
	struct dentry *dentry = s->w_dentry;
	struct mount *mnt = s->w_mnt;
	if (dentry == s->w_rootd && mnt == s->w_rootm) { s->w_done = 1; return 1; }   // the process's root (chroot): paths as the process sees them
	struct dentry *root = BPF_CORE_READ(mnt, mnt.mnt_root);
	struct dentry *parent = BPF_CORE_READ(dentry, d_parent);
	if (dentry == root || dentry == parent) {
		struct mount *mp = BPF_CORE_READ(mnt, mnt_parent);
		if (mp == mnt || dentry != root) { s->w_done = 1; return 1; }
		s->w_dentry = BPF_CORE_READ(mnt, mnt_mountpoint);
		s->w_mnt = mp;
		return 0;
	}
	__u32 off = s->w_off;
	if (off > SEG * 3 || off > s->w_limit) return 1;
	const unsigned char *nm = BPF_CORE_READ(dentry, d_name.name);
	long n = bpf_probe_read_kernel_str(&s->data[off], COMP, nm);
	if (n <= 0 || n > COMP) return 1;
	s->w_off = off + n;
	s->w_dentry = parent;
	return 0;
}
static __always_inline __u32 walk(struct scratch *s, __u32 off, __u32 limit, struct dentry *dentry, struct vfsmount *vfsmnt)
{
	s->w_dentry = dentry;
	s->w_mnt = (void *)vfsmnt - bpf_core_field_offset(struct mount, mnt);
	s->w_off = off; s->w_limit = limit; s->w_done = 0;
	struct task_struct *cur = (void *)bpf_get_current_task();
	struct vfsmount *rm = BPF_CORE_READ(cur, fs, root.mnt);
	s->w_rootd = BPF_CORE_READ(cur, fs, root.dentry);
	s->w_rootm = (void *)rm - bpf_core_field_offset(struct mount, mnt);
	bpf_loop(MAXDEPTH, walk_cb, 0, 0);
	if (!s->w_done) s->h.flags |= F_TRUNC_PATH;
	__u32 o = s->w_off;
	if (o > SEG * 3 + COMP) o = SEG * 3 + COMP;
	return o;
}

static __always_inline struct file *fd2file(int fd)
{
	struct task_struct *t = (void *)bpf_get_current_task();
	struct fdtable *fdt = BPF_CORE_READ(t, files, fdt);
	unsigned int max = BPF_CORE_READ(fdt, max_fds);
	if ((unsigned int)fd >= max) return 0;
	struct file **fds = BPF_CORE_READ(fdt, fd);
	struct file *f = 0;
	bpf_probe_read_kernel(&f, sizeof(f), fds + fd);
	return f;
}

// name (as the program passed it) + the directory it is relative to (cwd or dirfd), if it is relative.
static __always_inline __u32 fill_name(struct scratch *s, int dfd, struct filename *fn)
{
	const char *name = BPF_CORE_READ(fn, name);
	long n = bpf_probe_read_kernel_str(s->data, SEG, name);
	if (n <= 0 || n > SEG) { s->data[0] = 0; n = 1; }
	s->h.name_len = n;
	__u32 off = n;
	if (s->data[0] == '/') return off;
	struct dentry *d; struct vfsmount *m;
	if (dfd == -100) {
		struct task_struct *t = (void *)bpf_get_current_task();
		d = BPF_CORE_READ(t, fs, pwd.dentry); m = BPF_CORE_READ(t, fs, pwd.mnt);
	} else {
		struct file *f = fd2file(dfd);
		if (!f) return off;
		d = BPF_CORE_READ(f, f_path.dentry); m = BPF_CORE_READ(f, f_path.mnt);
	}
	if (!d || !m) return off;
	__u32 o2 = walk(s, off, SEG * 2, d, m);
	s->h.base_len = o2 - off;
	if (o2 == off) s->h.flags |= 0x40000000u;   // base is "/"
	return o2;
}
#define IS_ERRP(p) ((unsigned long)(p) >= (unsigned long)-4095)

SEC("fexit/do_filp_open")
int BPF_PROG(kt_open, int dfd, struct filename *pathname, const struct open_flags *op, struct file *ret)
{
	if (!in_scope() || IS_ERRP(pathname)) return 0;
	struct scratch *s = get_scratch(EV_OPEN);
	if (!s) return 0;
	__u32 off = fill_name(s, dfd, pathname);
	__u32 fl = BPF_CORE_READ(op, open_flag);
	s->h.flags |= fl & 0x0fffffff;
	if (IS_ERRP(ret) || !ret) s->h.ret = ret ? (long)ret : -1;
	else {
		struct dentry *d = BPF_CORE_READ(ret, f_path.dentry);
		struct vfsmount *m = BPF_CORE_READ(ret, f_path.mnt);
		__u32 o2 = walk(s, off, SEG * 3, d, m);
		s->h.res_len = o2 - off; off = o2;
	}
	emit(s, off);
	return 0;
}

SEC("fexit/filename_lookup")
int BPF_PROG(kt_lookup, int dfd, struct filename *name, unsigned int flags, struct path *path, struct path *root, int ret)
{
	if (!in_scope() || IS_ERRP(name)) return 0;
	struct scratch *s = get_scratch(EV_LOOKUP);
	if (!s) return 0;
	__u32 off = fill_name(s, dfd, name);
	s->h.flags |= flags & 0xffff;
	s->h.ret = ret;
	emit(s, off);
	return 0;
}

static __always_inline int ev_file(__u16 type, struct file *f)
{
	if (!f) return 0;
	__u16 mode = BPF_CORE_READ(f, f_inode, i_mode);
	__u16 t = mode & 0170000;
	if (t != 0100000 && t != 0040000 && t != 0020000 && t != 0060000) return 0;   // reg, dir, chr, blk only
	struct scratch *s = get_scratch(type);
	if (!s) return 0;
	struct dentry *d = BPF_CORE_READ(f, f_path.dentry);
	struct vfsmount *m = BPF_CORE_READ(f, f_path.mnt);
	__u32 off = walk(s, 0, SEG * 3, d, m);
	s->h.res_len = off;
	emit(s, off);
	return 0;
}

SEC("fentry/vfs_fstat")
int BPF_PROG(kt_fstat, int fd)
{
	if (!in_scope()) return 0;
	return ev_file(EV_FSTAT, fd2file(fd));
}
SEC("fentry/__x64_sys_getdents64")
int BPF_PROG(kt_getdents64, struct pt_regs *regs)
{
	if (!in_scope()) return 0;
	return ev_file(EV_READDIR, fd2file((int)PT_REGS_PARM1_CORE_SYSCALL(regs)));
}
SEC("fentry/__x64_sys_getdents")
int BPF_PROG(kt_getdents, struct pt_regs *regs)
{
	if (!in_scope()) return 0;
	return ev_file(EV_READDIR, fd2file((int)PT_REGS_PARM1_CORE_SYSCALL(regs)));
}

// ---- writes. The do_* functions free the filename before they return, so the path is sent at entry (EV_WATT)
// and the result at exit (EV_WRES); user space keeps the attempt per thread and records it only if ret == 0.
static __always_inline int watt(int dfd, struct filename *fn)
{
	if (!in_scope() || IS_ERRP(fn)) return 0;
	struct scratch *s = get_scratch(EV_WATT);
	if (!s) return 0;
	emit(s, fill_name(s, dfd, fn));
	return 0;
}
static __always_inline int wres(long ret)
{
	if (!in_scope()) return 0;
	struct scratch *s = get_scratch(EV_WRES);
	if (!s) return 0;
	s->h.ret = ret;
	emit(s, 0);
	return 0;
}
SEC("fentry/do_unlinkat") int BPF_PROG(kt_unlink, int dfd, struct filename *name) { return watt(dfd, name); }
SEC("fexit/do_unlinkat") int BPF_PROG(kt_unlink_x, int dfd, struct filename *name, long ret) { return wres(ret); }
SEC("fentry/do_rmdir") int BPF_PROG(kt_rmdir, int dfd, struct filename *name) { return watt(dfd, name); }
SEC("fexit/do_rmdir") int BPF_PROG(kt_rmdir_x, int dfd, struct filename *name, long ret) { return wres(ret); }
SEC("fentry/do_mkdirat") int BPF_PROG(kt_mkdir, int dfd, struct filename *name) { return watt(dfd, name); }
SEC("fexit/do_mkdirat") int BPF_PROG(kt_mkdir_x, int dfd, struct filename *name, umode_t mode, long ret) { return wres(ret); }
SEC("fentry/do_mknodat") int BPF_PROG(kt_mknod, int dfd, struct filename *name) { return watt(dfd, name); }
SEC("fexit/do_mknodat") int BPF_PROG(kt_mknod_x, int dfd, struct filename *name, umode_t mode, unsigned int dev, long ret) { return wres(ret); }
SEC("fentry/do_symlinkat") int BPF_PROG(kt_symlink, struct filename *from, int newdfd, struct filename *to) { return watt(newdfd, to); }
SEC("fexit/do_symlinkat") int BPF_PROG(kt_symlink_x, struct filename *from, int newdfd, struct filename *to, long ret) { return wres(ret); }
SEC("fentry/do_linkat") int BPF_PROG(kt_link, int olddfd, struct filename *old, int newdfd, struct filename *new) { return watt(newdfd, new); }
SEC("fexit/do_linkat") int BPF_PROG(kt_link_x, int olddfd, struct filename *old, int newdfd, struct filename *new, int flags, long ret) { return wres(ret); }
SEC("fentry/do_renameat2")
int BPF_PROG(kt_rename, int olddfd, struct filename *from, int newdfd, struct filename *to)
{
	watt(olddfd, from);
	return watt(newdfd, to);
}
SEC("fexit/do_renameat2") int BPF_PROG(kt_rename_x, int olddfd, struct filename *from, int newdfd, struct filename *to, unsigned int flags, long ret) { return wres(ret); }

static __always_inline int wpath(const struct path *p, long ret)
{
	if (!in_scope() || ret) return 0;
	struct scratch *s = get_scratch(EV_WPATH);
	if (!s) return 0;
	struct dentry *d = BPF_CORE_READ(p, dentry);
	struct vfsmount *m = BPF_CORE_READ(p, mnt);
	__u32 off = walk(s, 0, SEG * 3, d, m);
	s->h.res_len = off;
	emit(s, off);
	return 0;
}
SEC("fexit/vfs_truncate") int BPF_PROG(kt_truncate, const struct path *path, loff_t length, long ret) { return wpath(path, ret); }
SEC("fexit/chmod_common") int BPF_PROG(kt_chmod, const struct path *path, umode_t mode, int ret) { return wpath(path, ret); }
SEC("fexit/vfs_utimes") int BPF_PROG(kt_utimes, const struct path *path, struct timespec64 *times, int ret) { return wpath(path, ret); }

SEC("fentry/security_socket_connect")
int BPF_PROG(kt_connect, struct socket *sock, struct sockaddr *address, int addrlen)
{
	if (!in_scope()) return 0;
	__u16 fam = 0;
	bpf_probe_read_kernel(&fam, sizeof(fam), address);
	if (fam != 2 && fam != 10) return 0;
	struct scratch *s = get_scratch(EV_CONNECT);
	if (!s) return 0;
	bpf_probe_read_kernel(s->data, fam == 2 ? 16 : 28, address);
	s->h.flags = fam;
	emit(s, 28);
	return 0;
}

SEC("tp_btf/sched_process_fork")
int BPF_PROG(kt_fork, struct task_struct *parent, struct task_struct *child)
{
	if (!in_scope()) return 0;
	struct scratch *s = get_scratch(EV_FORK);
	if (!s) return 0;
	s->h.ret = child->pid;
	emit(s, 0);
	return 0;
}
