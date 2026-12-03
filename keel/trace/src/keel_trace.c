// keel-trace: run a command in its own cgroup and record its read set (and write set) from the kernel with eBPF.
//   sudo keel-trace --out reads.jsonl [-u user] [--all] -- CMD ARGS...
// Output (JSONL, first touch of every distinct (op,kind,path,ok), in kernel order):
//   {"t":1764760000.123456,"pid":4242,"op":"r","kind":"e|l|D","path":"/abs/normalised","ok":true,"sc":"open|exec|lookup|fstat|readdir"}
//   {"t":...,"pid":...,"op":"w","kind":null,"path":"...","ok":true,"sc":"open|unlink|..."}
//   {"t":...,"op":"net","addr":"1.2.3.4:443"}
//   {"op":"summary","exit":0,"wall_ms":..,"events":N,"unique":U,"lost":0,"truncated":0,"pids":[...],...}   (always last)
// kind: e = path followed (stat/open), l = not followed (lstat/readlink), D = directory listing. ok=false = failed probe.
// A missing summary line, lost>0 or truncated>0 means the read set is incomplete: do not cache.
#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <unistd.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <time.h>
#include <pwd.h>
#include <grp.h>
#include <sys/stat.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <linux/sched.h>
#include <sys/wait.h>
#include <sys/resource.h>
#include <arpa/inet.h>
#include <bpf/libbpf.h>
#include <bpf/bpf.h>
#include <bpf/btf.h>
#include "keel_trace.skel.h"

enum { EV_OPEN = 1, EV_LOOKUP, EV_FSTAT, EV_READDIR, EV_WATT, EV_WRES, EV_WPATH, EV_CONNECT, EV_FORK, EV_MAX };
static const char *EVN[] = {"", "open", "lookup", "fstat", "readdir", "watt", "wres", "wpath", "connect", "fork"};
#define F_TRUNC_PATH 0x80000000u
#define F_BASE_ROOT 0x40000000u
#define FMODE_EXEC 0x20
struct hdr { uint64_t ts; uint32_t tid, tgid; int32_t ret; uint32_t flags; uint16_t type, name_len, base_len, res_len; };

static double now_s(clockid_t c) { struct timespec ts; clock_gettime(c, &ts); return ts.tv_sec + ts.tv_nsec / 1e9; }
static FILE *out;
static int opt_all, opt_verbose, opt_skip_root, discard; static long slow_ms; static char stdio[3][4096]; static uint64_t n_stdio; static uint32_t root_tgid;
static double t_off;
static uint64_t n_events_raw; static int fd_sessions = -1, fd_rbs = -1, fd_stats = -1, fd_claims = -1, loaded_now; static char missing[1024];
struct kstats { uint64_t lost, emitted, bytes; };
#define NSLOT 64
#define PIN "/sys/fs/bpf/keel-trace-v6"
#define CGROOT "/sys/fs/cgroup/keel-trace"
static uint64_t n_events, n_unique, n_trunc, n_net, by_type[EV_MAX], n_failed_probe;
static uint8_t *pidbits; static uint32_t npids;
#define PIDMAX (1u << 22)

// ---------- dedupe set ----------
static struct { uint64_t *h; char **k; size_t cap, n; } set;
static char *arena; static size_t arena_left;
static char *arena_dup(const char *s, size_t n)
{
	if (arena_left < n + 1) { arena_left = (n + 1 > (1 << 20)) ? n + 1 : (1 << 20); arena = malloc(arena_left); }
	char *r = arena; memcpy(r, s, n); r[n] = 0; arena += n + 1; arena_left -= n + 1; return r;
}
static uint64_t fnv(const char *s, size_t n) { uint64_t h = 1469598103934665603ull; for (size_t i = 0; i < n; i++) { h ^= (unsigned char)s[i]; h *= 1099511628211ull; } return h ? h : 1; }
static void set_grow(void)
{
	size_t ncap = set.cap ? set.cap * 2 : (1 << 16);
	uint64_t *nh = calloc(ncap, sizeof(*nh)); char **nk = calloc(ncap, sizeof(*nk));
	for (size_t i = 0; i < set.cap; i++) if (set.h[i]) { size_t j = set.h[i] & (ncap - 1); while (nh[j]) j = (j + 1) & (ncap - 1); nh[j] = set.h[i]; nk[j] = set.k[i]; }
	free(set.h); free(set.k); set.h = nh; set.k = nk; set.cap = ncap;
}
static int set_add(const char *key, size_t n)   // 1 if new
{
	if (set.n * 2 >= set.cap) set_grow();
	uint64_t h = fnv(key, n); size_t j = h & (set.cap - 1);
	while (set.h[j]) { if (set.h[j] == h && !strcmp(set.k[j], key)) return 0; j = (j + 1) & (set.cap - 1); }
	set.h[j] = h; set.k[j] = arena_dup(key, n); set.n++; return 1;
}

// ---------- paths ----------
static void comps_to_path(const char *blob, unsigned len, char *o)   // leaf-first NUL-separated components -> /a/b/c
{
	const char *c[128]; int n = 0; unsigned i = 0;
	while (i < len && n < 128) { c[n++] = blob + i; i += strnlen(blob + i, len - i) + 1; }
	char *p = o;
	for (int k = n - 1; k >= 0; k--) { *p++ = '/'; size_t l = strlen(c[k]); memcpy(p, c[k], l); p += l; }
	if (p == o) *p++ = '/';
	*p = 0;
}
static void normpath(const char *in, char *o)   // lexical, like os.path.normpath (what memo's strace parser does)
{
	const char *c[1024]; int l[1024]; int n = 0; const char *p = in;
	while (*p) {
		while (*p == '/') p++;
		const char *s = p; while (*p && *p != '/') p++;
		int len = p - s; if (!len) break;
		if (len == 1 && s[0] == '.') continue;
		if (len == 2 && s[0] == '.' && s[1] == '.') { if (n) n--; continue; }
		if (n < 1024) { c[n] = s; l[n] = len; n++; }
	}
	char *q = o;
	for (int i = 0; i < n; i++) { *q++ = '/'; memcpy(q, c[i], l[i]); q += l[i]; }
	if (q == o) *q++ = '/';
	*q = 0;
}
static char P1[3 * 4096 + 1024], P2[3 * 4096 + 1024], RP[4096 + 512], TMP[3 * 4096 + 1024];
static int named_path(const struct hdr *h, const char *d, char *o)   // 0 if the base could not be resolved
{
	const char *name = d; unsigned nl = h->name_len ? h->name_len - 1 : 0;
	if (nl && name[0] == '/') { normpath(name, o); return 1; }
	if (!h->base_len && !(h->flags & F_BASE_ROOT)) return 0;
	comps_to_path(d + h->name_len, h->base_len, TMP);
	size_t bl = strlen(TMP);
	if (nl) { TMP[bl] = '/'; memcpy(TMP + bl + 1, name, nl); TMP[bl + 1 + nl] = 0; }
	normpath(TMP, o);
	return 1;
}
static void jstr(const char *s)
{
	fputc('"', out);
	for (; *s; s++) {
		unsigned char ch = *s;
		if (ch == '"' || ch == '\\') { fputc('\\', out); fputc(ch, out); }
		else if (ch < 0x20) fprintf(out, "\\u%04x", ch);
		else fputc(ch, out);
	}
	fputc('"', out);
}
static char KEY[3 * 4096 + 1100];
static void rec(const struct hdr *h, char op, char kind, const char *path, int ok, const char *sc)
{
	if (!opt_all) {
		size_t n = strlen(path);
		KEY[0] = op; KEY[1] = kind ? kind : '-'; KEY[2] = ok ? '1' : '0'; memcpy(KEY + 3, path, n + 1);
		if (!set_add(KEY, n + 3)) return;
	}
	n_unique++;
	if (!ok && op == 'r') n_failed_probe++;
	fprintf(out, "{\"t\":%.6f,\"pid\":%u,\"op\":\"%c\",\"kind\":", h->ts / 1e9 + t_off, h->tid, op);
	if (kind) fprintf(out, "\"%c\"", kind); else fputs("null", out);
	fputs(",\"path\":", out); jstr(path);
	fprintf(out, ",\"ok\":%s,\"sc\":\"%s\"}\n", ok ? "true" : "false", sc);
}
static void addpid(uint32_t p) { if (p < PIDMAX && !(pidbits[p >> 3] & (1 << (p & 7)))) { pidbits[p >> 3] |= 1 << (p & 7); npids++; } }

// pending write attempts per thread (unlink/rename/... : path at entry, result at exit)
#define NPEND 1024
static struct { uint32_t tid; int n; char *p[2]; } pend[NPEND];
static int pend_slot(uint32_t tid, int create)
{
	int free_i = -1;
	for (int i = 0; i < NPEND; i++) { if (pend[i].tid == tid) return i; if (!pend[i].tid && free_i < 0) free_i = i; }
	if (create && free_i >= 0) { pend[free_i].tid = tid; pend[free_i].n = 0; }
	return create ? free_i : -1;
}

static int on_event(void *ctx, void *data, size_t sz)
{
	const struct hdr *h = data; const char *d = (const char *)(h + 1);
	if (discard) return 0;
	if (slow_ms) { usleep(slow_ms * 1000); }
	n_events_raw++;
	if (sz < sizeof(*h) || h->type >= EV_MAX) return 0;
	if (opt_skip_root && h->tgid == root_tgid) { if (h->type == EV_FORK) addpid((uint32_t)h->ret); return 0; }
	n_events++; by_type[h->type]++;
	addpid(h->tid);
	if (h->flags & F_TRUNC_PATH) n_trunc++;
	switch (h->type) {
	case EV_OPEN: {
		uint32_t fl = h->flags & 0x0fffffff; int ok = h->ret == 0, acc = fl & O_ACCMODE;
		int writing = acc == O_WRONLY || acc == O_RDWR || (fl & (O_CREAT | O_TRUNC));
		const char *sc = (fl & FMODE_EXEC) ? "exec" : "open";
		int have = named_path(h, d, P1); const char *rp = NULL;
		if (ok && h->res_len) { comps_to_path(d + h->name_len + h->base_len, h->res_len, RP); rp = RP; }
		else if (ok) { rp = "/"; }
		if (!have) { if (!rp) { n_trunc++; break; } strcpy(P1, rp); }
		if (acc == O_RDWR || !writing) rec(h, 'r', 'e', P1, ok, sc);
		if (writing && ok) rec(h, 'w', 0, rp ? rp : P1, 1, sc);
		if (ok && rp && !writing && strcmp(rp, P1)) rec(h, 'r', 'e', rp, 1, sc);
		break; }
	case EV_LOOKUP:
		if (!named_path(h, d, P1)) { n_trunc++; break; }
		rec(h, 'r', (h->flags & 1) ? 'e' : 'l', P1, h->ret == 0, "lookup");
		break;
	case EV_FSTAT: case EV_READDIR:
		comps_to_path(d, h->res_len, RP);
		// fstat of the stdin/stdout/stderr files the caller handed to the command (bash and grep do it) says nothing about
		// the workspace, and the caller's per-run output file would make every memo entry unrepeatable
		if (h->type == EV_FSTAT && ((stdio[0][0] && !strcmp(RP, stdio[0])) || (stdio[1][0] && !strcmp(RP, stdio[1])) || (stdio[2][0] && !strcmp(RP, stdio[2])))) { n_stdio++; break; }
		rec(h, 'r', h->type == EV_READDIR ? 'D' : 'e', RP, 1, EVN[h->type]);
		break;
	case EV_WATT: {
		if (!named_path(h, d, P2)) { n_trunc++; break; }
		int i = pend_slot(h->tid, 1);
		if (i >= 0 && pend[i].n < 2) pend[i].p[pend[i].n++] = strdup(P2);
		break; }
	case EV_WRES: {
		int i = pend_slot(h->tid, 0);
		if (i < 0) break;
		for (int k = 0; k < pend[i].n; k++) { if (h->ret == 0) rec(h, 'w', 0, pend[i].p[k], 1, "namei"); free(pend[i].p[k]); }
		pend[i].tid = 0; pend[i].n = 0;
		break; }
	case EV_WPATH:
		comps_to_path(d, h->res_len, RP);
		rec(h, 'w', 0, RP, 1, "attr");
		break;
	case EV_CONNECT: {
		char a[64] = "", b[96]; int port = 0, local = 0;
		if (h->flags == 2) { const struct sockaddr_in *s4 = (const void *)d; inet_ntop(AF_INET, &s4->sin_addr, a, sizeof a); port = ntohs(s4->sin_port); local = !strcmp(a, "127.0.0.1"); }
		else { const struct sockaddr_in6 *s6 = (const void *)d; inet_ntop(AF_INET6, &s6->sin6_addr, a, sizeof a); port = ntohs(s6->sin6_port); local = !strcmp(a, "::1"); }
		// same rule as memo: getaddrinfo's address sorting connects UDP sockets to loopback port 0 and sends nothing
		if (local && port == 0) break;
		snprintf(b, sizeof b, h->flags == 2 ? "%s:%d" : "[%s]:%d", a, port);
		if (!opt_all && !set_add(b, strlen(b))) break;
		n_net++;
		fprintf(out, "{\"t\":%.6f,\"pid\":%u,\"op\":\"net\",\"addr\":\"%s\"}\n", h->ts / 1e9 + t_off, h->tid, b);
		break; }
	case EV_FORK: addpid((uint32_t)h->ret); break;
	}
	return 0;
}

static volatile sig_atomic_t child_dead;
static void on_chld(int s) { child_dead = 1; }
static void die(const char *m) { fprintf(stderr, "keel-trace: %s: %s\n", m, strerror(errno)); exit(125); }

static int libbpf_print(enum libbpf_print_level lvl, const char *fmt, va_list ap) { if (lvl == LIBBPF_DEBUG && opt_verbose < 2) return 0; if (!opt_verbose && lvl != LIBBPF_WARN) return 0; return vfprintf(stderr, fmt, ap); }
static int open_pins(void)
{
	if (access(PIN "/ready", F_OK)) return -1;
	fd_sessions = bpf_obj_get(PIN "/sessions"); fd_rbs = bpf_obj_get(PIN "/rbs"); fd_stats = bpf_obj_get(PIN "/stats"); fd_claims = bpf_obj_get(PIN "/claims");
	if (fd_sessions < 0 || fd_rbs < 0 || fd_stats < 0 || fd_claims < 0) return -1;
	FILE *f = fopen("/run/keel-trace.missing", "r"); if (f) { if (!fgets(missing, sizeof missing, f)) missing[0] = 0; fclose(f); }
	return 0;
}
static void unload(void)
{
	char cmd[256]; snprintf(cmd, sizeof cmd, "for f in %s/*; do [ -e \"$f\" ] && unlink \"$f\"; done; [ -d %s ] && rmdir %s", PIN, PIN, PIN);
	if (system(cmd)) {}
}
// Load + attach once per machine; links and maps stay pinned in bpffs after this process exits.
static int ensure_loaded(void)
{
	if (!open_pins()) return 0;
	int lf = open("/run/keel-trace.lock", O_CREAT | O_RDWR, 0600); if (lf < 0) return -1;
	if (flock(lf, LOCK_EX)) return -1;
	if (!open_pins()) { close(lf); return 0; }
	if (system("for d in /sys/fs/bpf/keel-trace-v*; do [ -d \"$d\" ] || continue; for f in \"$d\"/*; do [ -e \"$f\" ] && unlink \"$f\"; done; rmdir \"$d\"; done")) {}   // older versions too
	mkdir(PIN, 0700);
	struct keel_trace_bpf *sk = keel_trace_bpf__open(); if (!sk) return -1;
	// hooks that this kernel does not have are skipped and reported; the two that carry the read set are mandatory
	struct btf *vb = btf__load_vmlinux_btf(); struct bpf_program *pr; int nmiss = 0; missing[0] = 0;
	bpf_object__for_each_program(pr, sk->obj) {
		const char *sec = bpf_program__section_name(pr), *fn = strchr(sec, '/');
		if (!fn || sec[0] != 'f') continue;
		if (!vb || btf__find_by_name_kind(vb, fn + 1, BTF_KIND_FUNC) < 0) {
			bpf_program__set_autoload(pr, false);
			snprintf(missing + strlen(missing), sizeof missing - strlen(missing), "%s\"%s\"", nmiss++ ? "," : "", fn + 1);
			if (!strcmp(fn + 1, "do_filp_open") || !strcmp(fn + 1, "filename_lookup")) { fprintf(stderr, "keel-trace: kernel has no %s\n", fn + 1); errno = ENOENT; return -1; }
		}
	}
	if (keel_trace_bpf__load(sk)) return -1;
	if (bpf_map__pin(sk->maps.sessions, PIN "/sessions") || bpf_map__pin(sk->maps.rbs, PIN "/rbs") || bpf_map__pin(sk->maps.stats, PIN "/stats") || bpf_map__pin(sk->maps.claims, PIN "/claims")) return -1;
	bpf_object__for_each_program(pr, sk->obj) {
		if (!bpf_program__autoload(pr)) continue;
		struct bpf_link *l = bpf_program__attach(pr); char lp[256]; snprintf(lp, sizeof lp, PIN "/link_%s", bpf_program__name(pr));
		if (!l || bpf_link__pin(l, lp)) {
			const char *n = bpf_program__name(pr);
			if (!strcmp(n, "kt_open") || !strcmp(n, "kt_lookup")) { fprintf(stderr, "keel-trace: cannot attach %s\n", n); unload(); return -1; }
			snprintf(missing + strlen(missing), sizeof missing - strlen(missing), "%s\"%s\"", nmiss++ ? "," : "", n);
		}
	}
	FILE *f = fopen("/run/keel-trace.missing", "w"); if (f) { fputs(missing, f); fclose(f); }
	if (bpf_obj_pin(bpf_map__fd(sk->maps.stats), PIN "/ready")) return -1;
	loaded_now = 1;
	close(lf);
	return open_pins();
}
static int claim_slot(void)
{
	uint32_t me = getpid();
	for (int pass = 0; pass < 2; pass++)
		for (uint32_t s = 0; s < NSLOT; s++) {
			if (!bpf_map_update_elem(fd_claims, &s, &me, BPF_NOEXIST)) return s;
			uint32_t owner = 0;
			if (pass && !bpf_map_lookup_elem(fd_claims, &s, &owner) && kill(owner, 0) && errno == ESRCH) {
				// owner died without cleaning up (e.g. SIGKILL on timeout): drop its sessions, buffer and cgroup, take the slot
				uint64_t k, nk; uint32_t v; int have = !bpf_map_get_next_key(fd_sessions, NULL, &k);
				while (have) { int more = !bpf_map_get_next_key(fd_sessions, &k, &nk); if (!bpf_map_lookup_elem(fd_sessions, &k, &v) && v == s) bpf_map_delete_elem(fd_sessions, &k); k = nk; have = more; }
				char old[128]; snprintf(old, sizeof old, CGROOT "/%u", owner); rmdir(old);
				if (!bpf_map_update_elem(fd_claims, &s, &me, BPF_ANY)) return s;
			}
		}
	return -1;
}

// /etc/passwd and /etc/group read by hand: the binary is static and glibc's NSS (getpwnam/initgroups) is not
static int drop_to(const char *user)
{
	char line[4096]; long uid = -1, gid = -1; gid_t gs[64]; int ng = 0; size_t ul = strlen(user);
	char *end; long v = strtol(user, &end, 10);
	FILE *f = fopen("/etc/passwd", "r"); if (!f) return -1;
	while (fgets(line, sizeof line, f)) {
		char *n = strtok(line, ":"), *x = strtok(NULL, ":"), *u = strtok(NULL, ":"), *g = strtok(NULL, ":");
		if (!n || !x || !u || !g) continue;
		if (!strcmp(n, user) || (!*end && atol(u) == v)) { uid = atol(u); gid = atol(g); if (*end == 0) { user = strdup(n); ul = strlen(user); } break; }
	}
	fclose(f);
	if (uid < 0) { errno = ENOENT; return -1; }
	gs[ng++] = gid;
	if ((f = fopen("/etc/group", "r"))) {
		while (fgets(line, sizeof line, f) && ng < 64) {
			line[strcspn(line, "\n")] = 0;
			char *n = strtok(line, ":"), *x = strtok(NULL, ":"), *g = strtok(NULL, ":"), *m = strtok(NULL, "");
			if (!n || !x || !g || !m) continue;
			for (char *t = strtok(m, ","); t; t = strtok(NULL, ",")) if (strlen(t) == ul && !strcmp(t, user)) { gs[ng++] = atol(g); break; }
		}
		fclose(f);
	}
	if (setgroups(ng, gs) || setgid(gid) || setuid(uid)) return -1;
	return 0;
}

int main(int argc, char **argv)
{
	const char *outp = NULL, *user = NULL; int i = 1; long rb_mb = 16; long linger_ms = 2000;
	double t_start = now_s(CLOCK_MONOTONIC);
	if (argc == 2 && !strcmp(argv[1], "--unload")) { unload(); return 0; }
	if (argc == 2 && !strcmp(argv[1], "--load")) { libbpf_set_print(libbpf_print); struct rlimit r0 = {RLIM_INFINITY, RLIM_INFINITY}; setrlimit(RLIMIT_MEMLOCK, &r0); if (ensure_loaded()) die("bpf load"); printf("{\"loaded_now\":%d,\"ms\":%.0f,\"missing_hooks\":[%s]}\n", loaded_now, (now_s(CLOCK_MONOTONIC) - t_start) * 1000, missing); return 0; }
	for (; i < argc; i++) {
		if (!strcmp(argv[i], "--")) { i++; break; }
		else if ((!strcmp(argv[i], "--out") || !strcmp(argv[i], "-o")) && i + 1 < argc) outp = argv[++i];
		else if (!strcmp(argv[i], "-u") && i + 1 < argc) user = argv[++i];
		else if (!strcmp(argv[i], "--all")) opt_all = 1;
		else if (!strcmp(argv[i], "--test-slow-consumer-ms") && i + 1 < argc) slow_ms = atol(argv[++i]);   // test only: sleep per event so the ring overflows
		else if (!strcmp(argv[i], "--skip-root")) opt_skip_root = 1;   // ignore the direct child's own file activity (used to run strace under keel-trace for same-run diffs)
		else if (!strcmp(argv[i], "--rb-mb") && i + 1 < argc) rb_mb = atol(argv[++i]);
		else if (!strcmp(argv[i], "--linger-ms") && i + 1 < argc) linger_ms = atol(argv[++i]);
		else if (!strcmp(argv[i], "-v")) opt_verbose++;
		else if (argv[i][0] != '-') break;
		else { fprintf(stderr, "usage: keel-trace --out FILE [-u USER] [--all] [--rb-mb N] [--linger-ms N] [-v] -- CMD...\n"); return 125; }
	}
	if (i >= argc || !outp) { fprintf(stderr, "usage: keel-trace --out FILE [-u USER] [--all] [--rb-mb N] -- CMD...\n"); return 125; }
	out = fopen(outp, "w"); if (!out) die(outp);
	for (int k = 0; k < 3; k++) { char l[32]; snprintf(l, sizeof l, "/proc/self/fd/%d", k); ssize_t n = readlink(l, stdio[k], sizeof stdio[k] - 1); stdio[k][n > 0 && stdio[k][0] == '/' ? n : 0] = 0; }
	setvbuf(out, malloc(1 << 20), _IOFBF, 1 << 20);
	pidbits = calloc(PIDMAX / 8, 1);
	struct rlimit rl = {RLIM_INFINITY, RLIM_INFINITY}; setrlimit(RLIMIT_MEMLOCK, &rl);
	libbpf_set_print(libbpf_print);

	double tp0 = now_s(CLOCK_MONOTONIC);
	if (ensure_loaded()) die("bpf load (need root/CAP_BPF+CAP_PERFMON and BTF)");
	double tp1 = now_s(CLOCK_MONOTONIC);
	if (rb_mb & (rb_mb - 1)) { fprintf(stderr, "keel-trace: --rb-mb must be a power of two\n"); return 125; }
	// claim a slot, give it a fresh ring buffer, bind a new cgroup to it
	int slot = claim_slot(); if (slot < 0) { fprintf(stderr, "keel-trace: all %d trace slots busy\n", NSLOT); return 125; }
	// The slot's ring buffer is created on first use and then reused (pinned as rb_<slot>): creating 32 MB cost ~5 ms and
	// every update/delete of the outer map-in-map waits for an RCU grace period (~10 ms each, measured) -> 25 ms per run.
	uint32_t slot_k = slot; struct kstats zs = {0};
	char rbpin[128]; snprintf(rbpin, sizeof rbpin, PIN "/rb_%d", slot);
	int rbfd = bpf_obj_get(rbpin);
	if (rbfd < 0) {
		rbfd = bpf_map_create(BPF_MAP_TYPE_RINGBUF, "kt_rb", 0, 0, rb_mb << 20, NULL); if (rbfd < 0) die("ringbuf create");
		if (bpf_map_update_elem(fd_rbs, &slot_k, &rbfd, BPF_ANY)) die("ringbuf slot");
		bpf_obj_pin(rbfd, rbpin);
	}
	double tp2 = now_s(CLOCK_MONOTONIC);
	mkdir(CGROOT, 0755);
	char cgdir[128]; snprintf(cgdir, sizeof cgdir, CGROOT "/%d", getpid());
	if (mkdir(cgdir, 0755) && errno != EEXIST) die(cgdir);
	struct stat cst; if (stat(cgdir, &cst)) die(cgdir);
	uint64_t cgid = cst.st_ino;   // cgroup v2: the cgroup id is the inode number of its directory
	int cgfd = open(cgdir, O_RDONLY | O_DIRECTORY | O_CLOEXEC); if (cgfd < 0) die(cgdir);
	double tp3 = now_s(CLOCK_MONOTONIC);
	struct ring_buffer *rb = ring_buffer__new(rbfd, on_event, NULL, NULL); if (!rb) die("ringbuf");
	discard = 1; while (ring_buffer__consume(rb) > 0) ; discard = 0;   // leftovers of a run that was killed in this slot
	bpf_map_update_elem(fd_stats, &slot_k, &zs, BPF_ANY);
	if (opt_verbose) fprintf(stderr, "keel-trace: setup ms: args %.2f pins %.2f claim+rbcreate %.2f slot+cgroup %.2f rbmap %.2f\n", (tp0 - t_start) * 1e3, (tp1 - tp0) * 1e3, (tp2 - tp1) * 1e3, (tp3 - tp2) * 1e3, (now_s(CLOCK_MONOTONIC) - tp3) * 1e3);
	double setup_ms = (now_s(CLOCK_MONOTONIC) - t_start) * 1000;

	t_off = now_s(CLOCK_REALTIME) - now_s(CLOCK_MONOTONIC);
	struct sigaction sa = {.sa_handler = on_chld}; sigaction(SIGCHLD, &sa, NULL);
	double t0 = now_s(CLOCK_MONOTONIC);
	// The child is born inside the traced cgroup (clone3 + CLONE_INTO_CGROUP): moving a live process into a cgroup takes
	// cgroup_threadgroup_rwsem for write, measured 10-20 ms per run here. Tracing is switched on (session map entry) only
	// after the child has dropped privileges, so the first traced event is the exec of the command.
	int sp[2]; if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, sp)) die("socketpair");
	struct clone_args ca = {0}; ca.flags = CLONE_INTO_CGROUP; ca.exit_signal = SIGCHLD; ca.cgroup = cgfd;
	fflush(out);
	pid_t child = syscall(SYS_clone3, &ca, sizeof ca); if (child < 0) die("clone3");
	if (!child) {
		char gb; close(sp[0]);
		if (user && drop_to(user)) { fprintf(stderr, "keel-trace: cannot become %s: %s\n", user, strerror(errno)); _exit(125); }
		if (write(sp[1], "r", 1) != 1 || read(sp[1], &gb, 1) != 1) _exit(125);
		execvp(argv[i], argv + i);
		fprintf(stderr, "keel-trace: exec %s: %s\n", argv[i], strerror(errno)); _exit(127);
	}
	char gb; close(sp[1]);
	addpid(child); root_tgid = child;
	if (read(sp[0], &gb, 1) == 1) {
		if (bpf_map_update_elem(fd_sessions, &cgid, &slot_k, BPF_ANY)) die("session map");
		if (write(sp[0], "g", 1) != 1) {}
	}
	close(sp[0]);
	int status = 0, reaped = 0; double dead_at = 0; int left = 0;
	char ev[160]; snprintf(ev, sizeof ev, "%s/cgroup.events", cgdir);
	for (;;) {
		int n = ring_buffer__poll(rb, reaped ? 1 : 2);   // events do not wake us (BPF_RB_NO_WAKEUP): drain on a 2 ms timer
		if (n < 0 && n != -EINTR) break;
		ring_buffer__consume(rb);
		if (!reaped && waitpid(child, &status, WNOHANG) == child) { reaped = 1; dead_at = now_s(CLOCK_MONOTONIC); }
		if (reaped) {
			// like strace -f: wait for the whole process tree (cgroup empty), but not forever
			char buf[128] = ""; int fd = open(ev, O_RDONLY); if (fd >= 0) { if (read(fd, buf, sizeof buf - 1) < 0) buf[0] = 0; close(fd); }
			int populated = strstr(buf, "populated 1") != NULL;
			if (!populated) break;
			if ((now_s(CLOCK_MONOTONIC) - dead_at) * 1000 > linger_ms) { left = 1; break; }
		}
	}
	double wall = now_s(CLOCK_MONOTONIC) - t0;
	while (ring_buffer__consume(rb) > 0) ;
	bpf_map_delete_elem(fd_sessions, &cgid);
	while (ring_buffer__consume(rb) > 0) ;
	struct kstats ks = {0}; bpf_map_lookup_elem(fd_stats, &slot_k, &ks);
	uint64_t lost = ks.lost, kbytes = ks.bytes;
	if (ks.emitted != n_events_raw) lost += ks.emitted > n_events_raw ? ks.emitted - n_events_raw : 0;   // emitted but never consumed
	int code = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
	fprintf(out, "{\"op\":\"summary\",\"exit\":%d,\"wall_ms\":%.1f,\"events\":%llu,\"unique\":%llu,\"failed_probes\":%llu,\"lost\":%llu,\"truncated\":%llu,\"net\":%llu,\"left_procs\":%d,\"stdio_fstat_ignored\":%llu,\"setup_ms\":%.1f,\"loaded_now\":%d,\"slot\":%d,\"ring_bytes\":%llu,\"events_per_s\":%.0f,\"by_hook\":{",
		code, wall * 1000, (unsigned long long)n_events, (unsigned long long)n_unique, (unsigned long long)n_failed_probe, (unsigned long long)lost, (unsigned long long)n_trunc,
		(unsigned long long)n_net, left, (unsigned long long)n_stdio, setup_ms, loaded_now, slot, (unsigned long long)kbytes, n_events / (wall > 0 ? wall : 1));
	for (int t = 1, f = 0; t < EV_MAX; t++) if (by_type[t]) fprintf(out, "%s\"%s\":%llu", f++ ? "," : "", EVN[t], (unsigned long long)by_type[t]);
	fprintf(out, "},\"missing_hooks\":[%s],\"pids\":[", missing);
	for (uint32_t w = 0, f = 0; w < PIDMAX / 64; w++) { uint64_t x; memcpy(&x, pidbits + w * 8, 8); if (!x) continue; for (uint32_t p = w * 64; p < w * 64 + 64; p++) if (pidbits[p >> 3] & (1 << (p & 7))) fprintf(out, "%s%u", f++ ? "," : "", p); }
	fputs("]}\n", out);
	fclose(out);
	if (opt_verbose) fprintf(stderr, "keel-trace: %llu events, %llu unique, %llu lost, %.0f ms\n", (unsigned long long)n_events, (unsigned long long)n_unique, (unsigned long long)lost, wall * 1000);
	double tq0 = now_s(CLOCK_MONOTONIC);
	ring_buffer__free(rb);
	bpf_map_delete_elem(fd_claims, &slot_k);
	double tq1 = now_s(CLOCK_MONOTONIC);
	for (int k = 0; k < 2000 && rmdir(cgdir) && errno == EBUSY; k++) usleep(500);
	if (opt_verbose) fprintf(stderr, "keel-trace: teardown ms: rbfree %.2f rmdir %.2f; total since start %.2f\n", (tq1 - tq0) * 1e3, (now_s(CLOCK_MONOTONIC) - tq1) * 1e3, (now_s(CLOCK_MONOTONIC) - t_start) * 1e3);
	return code;
}
