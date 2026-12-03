// keeltrace: in-process first-touch aggregator (LD_PRELOAD). Replaces "strace -f -e %file" for recording.
//   - every libc entry point that takes a path notes (time, weak|strong, absolute path) BEFORE the real call runs;
//   - per process a path is written at most 3 times (first weak touch, first two strong touches): the log is the
//     aggregate, a few MB instead of a 250 MB syscall log, and there is no tracer process and no context switch;
//   - one shared byte (KEELTRACE_CTL, mmap) switches it off: a resumed tail runs untraced.
// weak = stat/access family, strong = open/readlink/exec/opendir/...   Only paths under KEELTRACE_ROOT are kept.
// NOT seen: statically linked programs (Go: esbuild), raw syscalls without libc, libc-internal calls not listed
// here (glob, nftw). keelres.py "supp" cross-checks a recording against a strace run of the same command.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <stdint.h>
#include <limits.h>
#include <dirent.h>
#include <spawn.h>
#include <time.h>
#include <pthread.h>
#include <sys/stat.h>
#include <sys/mman.h>
#include <sys/syscall.h>

static char logpath[512];
static char root[256] = "/home/user";
static size_t rootlen = 10;
static volatile unsigned char *ctl;
static __thread int busy;
static volatile int lk;
static uint64_t *tab;
static size_t cap, cnt;

static long raw(long n, long a1, long a2, long a3, long a4, long a5, long a6) {
  long ret;
  register long r10 __asm__("r10") = a4;
  register long r8 __asm__("r8") = a5;
  register long r9 __asm__("r9") = a6;
  __asm__ volatile("syscall" : "=a"(ret) : "a"(n), "D"(a1), "S"(a2), "d"(a3), "r"(r10), "r"(r8), "r"(r9) : "rcx", "r11", "memory");
  return ret;
}

static void lock(void) { while (__sync_lock_test_and_set(&lk, 1)) while (lk) __builtin_ia32_pause(); }
static void unlock(void) { __sync_lock_release(&lk); }
static void child(void) { lk = 0; }

static uint64_t *newtab(size_t n) {
  long p = raw(SYS_mmap, 0, n * 8, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
  return (p < 0 && p > -4096) ? 0 : (uint64_t *)p;
}

static uint64_t *slot(uint64_t *t, size_t c, uint64_t key) {
  size_t i = (key >> 3) & (c - 1);
  while (t[i] && (t[i] & ~7ULL) != key) i = (i + 1) & (c - 1);
  return &t[i];
}

// returns 'w' / 's' if this touch must be written, 0 if this process already reported it
static int seen(const char *p, size_t n, int strong) {
  uint64_t h = 1469598103934665603ULL;
  for (size_t i = 0; i < n; i++) h = (h ^ (unsigned char)p[i]) * 1099511628211ULL;
  uint64_t key = (h | 8) & ~7ULL;
  int out = 0;
  lock();
  if (!tab) { cap = 1 << 15; tab = newtab(cap); }
  if (tab && cnt * 2 > cap) {
    uint64_t *nt = newtab(cap * 4);
    if (nt) {
      for (size_t i = 0; i < cap; i++) if (tab[i]) *slot(nt, cap * 4, tab[i] & ~7ULL) = tab[i];
      raw(SYS_munmap, (long)tab, cap * 8, 0, 0, 0, 0);
      tab = nt; cap *= 4;
    }
  }
  if (!tab) { unlock(); return strong ? 's' : 'w'; }
  uint64_t *s = slot(tab, cap, key);
  if (!*s) { *s = key; cnt++; }
  unsigned st = *s & 7, sc = (st >> 1) & 3;
  if (strong) { if (sc < 2) { sc++; out = 's'; st = (sc << 1) | 1; } }
  else if (!(st & 1)) { out = 'w'; st |= 1; }
  *s = key | st;
  unlock();
  return out;
}

static void note(int strong, int dirfd, const char *path) {
  if (!ctl || !*ctl || !path || !path[0] || busy) return;
  busy = 1;
  char abs[PATH_MAX * 2 + 64];
  size_t n = 0;
  if (path[0] != '/') {
    long r;
    if (dirfd == AT_FDCWD) {
      r = raw(SYS_getcwd, (long)abs, PATH_MAX, 0, 0, 0, 0);
      r = r > 1 ? r - 1 : (r == 1 ? 0 : -1);
    } else {
      char pf[64];
      snprintf(pf, sizeof pf, "/proc/self/fd/%d", dirfd);
      r = raw(SYS_readlinkat, AT_FDCWD, (long)pf, (long)abs, PATH_MAX, 0, 0);
    }
    if (r < 0) goto out;
    n = r;
    if (n == 0 || abs[n - 1] != '/') abs[n++] = '/';
  }
  size_t pl = strlen(path);
  if (pl >= PATH_MAX) goto out;
  memcpy(abs + n, path, pl + 1);
  n += pl;
  if (!(strncmp(abs, root, rootlen) == 0 && (abs[rootlen] == '/' || abs[rootlen] == 0)) && !strstr(abs, "/..")) goto out;
  int k = seen(abs, n, strong);
  if (k) {
    struct timespec ts;
    raw(SYS_clock_gettime, CLOCK_REALTIME, (long)&ts, 0, 0, 0, 0);
    char line[PATH_MAX * 2 + 128];
    int len = snprintf(line, sizeof line, "%ld.%06ld %c %s\n", (long)ts.tv_sec, ts.tv_nsec / 1000, k, abs);
    long fd = raw(SYS_openat, AT_FDCWD, (long)logpath, O_WRONLY | O_APPEND | O_CLOEXEC, 0, 0, 0);
    if (fd >= 0) { raw(SYS_write, fd, (long)line, len, 0, 0, 0); raw(SYS_close, fd, 0, 0, 0, 0, 0); }
  }
out:
  busy = 0;
}

__attribute__((constructor)) static void init(void) {
  const char *l = getenv("KEELTRACE_LOG"), *c = getenv("KEELTRACE_CTL"), *r = getenv("KEELTRACE_ROOT");
  if (!l || !c || strlen(l) >= sizeof logpath) return;
  strcpy(logpath, l);
  if (r && strlen(r) < sizeof root) { strcpy(root, r); rootlen = strlen(root); }
  long fd = raw(SYS_openat, AT_FDCWD, (long)c, O_RDONLY | O_CLOEXEC, 0, 0, 0);
  if (fd < 0) return;
  long p = raw(SYS_mmap, 0, 4096, PROT_READ, MAP_SHARED, fd, 0);
  raw(SYS_close, fd, 0, 0, 0, 0, 0);
  if (p < 0 && p > -4096) return;
  pthread_atfork(0, 0, child);
  ctl = (volatile unsigned char *)p;
}

#define REAL(ret, name, ...) static ret (*real)(__VA_ARGS__); if (!real) real = dlsym(RTLD_NEXT, #name)
#define REALV(ret, name, ver, ...) static ret (*real)(__VA_ARGS__); if (!real) real = dlsym(RTLD_NEXT, #name); if (!real) real = dlvsym(RTLD_NEXT, #name, ver)

#define OPENF(name) int name(const char *p, int fl, ...) { mode_t m = 0; if (fl & (O_CREAT | __O_TMPFILE)) { va_list ap; va_start(ap, fl); m = va_arg(ap, mode_t); va_end(ap); } note(1, AT_FDCWD, p); REAL(int, name, const char *, int, ...); return real(p, fl, m); }
OPENF(open) OPENF(open64)
#define OPENATF(name) int name(int d, const char *p, int fl, ...) { mode_t m = 0; if (fl & (O_CREAT | __O_TMPFILE)) { va_list ap; va_start(ap, fl); m = va_arg(ap, mode_t); va_end(ap); } note(1, d, p); REAL(int, name, int, const char *, int, ...); return real(d, p, fl, m); }
OPENATF(openat) OPENATF(openat64)
int __open_2(const char *p, int fl) { note(1, AT_FDCWD, p); REAL(int, __open_2, const char *, int); return real(p, fl); }
int __open64_2(const char *p, int fl) { note(1, AT_FDCWD, p); REAL(int, __open64_2, const char *, int); return real(p, fl); }
int __openat_2(int d, const char *p, int fl) { note(1, d, p); REAL(int, __openat_2, int, const char *, int); return real(d, p, fl); }
int __openat64_2(int d, const char *p, int fl) { note(1, d, p); REAL(int, __openat64_2, int, const char *, int); return real(d, p, fl); }
int creat(const char *p, mode_t m) { note(1, AT_FDCWD, p); REAL(int, creat, const char *, mode_t); return real(p, m); }
int creat64(const char *p, mode_t m) { note(1, AT_FDCWD, p); REAL(int, creat64, const char *, mode_t); return real(p, m); }
#define FOPENF(name) FILE *name(const char *p, const char *m) { note(1, AT_FDCWD, p); REAL(FILE *, name, const char *, const char *); return real(p, m); }
FOPENF(fopen) FOPENF(fopen64)
#define FREOPENF(name) FILE *name(const char *p, const char *m, FILE *f) { note(1, AT_FDCWD, p); REAL(FILE *, name, const char *, const char *, FILE *); return real(p, m, f); }
FREOPENF(freopen) FREOPENF(freopen64)

#define STATF(name, T) int name(const char *p, T *st) { note(0, AT_FDCWD, p); REAL(int, name, const char *, T *); return real(p, st); }
STATF(stat, struct stat) STATF(lstat, struct stat) STATF(stat64, struct stat64) STATF(lstat64, struct stat64)
#define STATATF(name, T) int name(int d, const char *p, T *st, int fl) { note(0, d, p); REAL(int, name, int, const char *, T *, int); return real(d, p, st, fl); }
STATATF(fstatat, struct stat) STATATF(fstatat64, struct stat64)
#define XSTATF(name, T) int name(int v, const char *p, T *st) { note(0, AT_FDCWD, p); REALV(int, name, "GLIBC_2.2.5", int, const char *, T *); return real(v, p, st); }
XSTATF(__xstat, struct stat) XSTATF(__lxstat, struct stat) XSTATF(__xstat64, struct stat64) XSTATF(__lxstat64, struct stat64)
#define XSTATATF(name, T) int name(int v, int d, const char *p, T *st, int fl) { note(0, d, p); REALV(int, name, "GLIBC_2.4", int, int, const char *, T *, int); return real(v, d, p, st, fl); }
XSTATATF(__fxstatat, struct stat) XSTATATF(__fxstatat64, struct stat64)
int statx(int d, const char *restrict p, int fl, unsigned mask, struct statx *restrict st) { note(0, d, p); REAL(int, statx, int, const char *, int, unsigned, struct statx *); return real(d, p, fl, mask, st); }
int access(const char *p, int m) { note(0, AT_FDCWD, p); REAL(int, access, const char *, int); return real(p, m); }
int euidaccess(const char *p, int m) { note(0, AT_FDCWD, p); REAL(int, euidaccess, const char *, int); return real(p, m); }
int eaccess(const char *p, int m) { note(0, AT_FDCWD, p); REAL(int, eaccess, const char *, int); return real(p, m); }
int faccessat(int d, const char *p, int m, int fl) { note(0, d, p); REAL(int, faccessat, int, const char *, int, int); return real(d, p, m, fl); }

ssize_t readlink(const char *restrict p, char *restrict b, size_t n) { note(1, AT_FDCWD, p); REAL(ssize_t, readlink, const char *, char *, size_t); return real(p, b, n); }
ssize_t readlinkat(int d, const char *restrict p, char *restrict b, size_t n) { note(1, d, p); REAL(ssize_t, readlinkat, int, const char *, char *, size_t); return real(d, p, b, n); }
ssize_t __readlink_chk(const char *p, char *b, size_t n, size_t bl) { note(1, AT_FDCWD, p); REAL(ssize_t, __readlink_chk, const char *, char *, size_t, size_t); return real(p, b, n, bl); }
ssize_t __readlinkat_chk(int d, const char *p, char *b, size_t n, size_t bl) { note(1, d, p); REAL(ssize_t, __readlinkat_chk, int, const char *, char *, size_t, size_t); return real(d, p, b, n, bl); }
char *realpath(const char *restrict p, char *restrict r) { note(1, AT_FDCWD, p); REAL(char *, realpath, const char *, char *); return real(p, r); }
char *__realpath_chk(const char *p, char *r, size_t l) { note(1, AT_FDCWD, p); REAL(char *, __realpath_chk, const char *, char *, size_t); return real(p, r, l); }
char *canonicalize_file_name(const char *p) { note(1, AT_FDCWD, p); REAL(char *, canonicalize_file_name, const char *); return real(p); }
DIR *opendir(const char *p) { note(1, AT_FDCWD, p); REAL(DIR *, opendir, const char *); return real(p); }
typedef int (*sel_t)(const struct dirent *);
typedef int (*cmp_t)(const struct dirent **, const struct dirent **);
int scandir(const char *restrict p, struct dirent ***restrict nl, sel_t s, cmp_t c) { note(1, AT_FDCWD, p); REAL(int, scandir, const char *, struct dirent ***, sel_t, cmp_t); return real(p, nl, s, c); }
typedef int (*sel64_t)(const struct dirent64 *);
typedef int (*cmp64_t)(const struct dirent64 **, const struct dirent64 **);
int scandir64(const char *restrict p, struct dirent64 ***restrict nl, sel64_t s, cmp64_t c) { note(1, AT_FDCWD, p); REAL(int, scandir64, const char *, struct dirent64 ***, sel64_t, cmp64_t); return real(p, nl, s, c); }

// exec through PATH: libc probes each PATH entry with execve; note every candidate up to the one that exists
static void pathsearch(const char *file) {
  if (!file || !file[0] || !ctl || !*ctl) return;
  if (strchr(file, '/')) { note(1, AT_FDCWD, file); return; }
  const char *path = getenv("PATH");
  if (!path) path = "/bin:/usr/bin";
  char cand[PATH_MAX];
  while (*path) {
    const char *e = strchrnul(path, ':');
    size_t dl = e - path;
    if (dl + strlen(file) + 2 < sizeof cand) {
      if (dl) { memcpy(cand, path, dl); cand[dl] = '/'; strcpy(cand + dl + 1, file); } else strcpy(cand, file);
      note(1, AT_FDCWD, cand);
      if (raw(SYS_faccessat, AT_FDCWD, (long)cand, X_OK, 0, 0, 0) == 0) return;
    }
    path = *e ? e + 1 : e;
  }
}
int execve(const char *p, char *const a[], char *const e[]) { note(1, AT_FDCWD, p); REAL(int, execve, const char *, char *const[], char *const[]); return real(p, a, e); }
int execv(const char *p, char *const a[]) { note(1, AT_FDCWD, p); REAL(int, execv, const char *, char *const[]); return real(p, a); }
int execvp(const char *f, char *const a[]) { pathsearch(f); REAL(int, execvp, const char *, char *const[]); return real(f, a); }
int execvpe(const char *f, char *const a[], char *const e[]) { pathsearch(f); REAL(int, execvpe, const char *, char *const[], char *const[]); return real(f, a, e); }
int posix_spawn(pid_t *restrict pid, const char *restrict p, const posix_spawn_file_actions_t *fa, const posix_spawnattr_t *restrict at, char *const a[restrict], char *const e[restrict]) {
  note(1, AT_FDCWD, p); REAL(int, posix_spawn, pid_t *, const char *, const posix_spawn_file_actions_t *, const posix_spawnattr_t *, char *const[], char *const[]); return real(pid, p, fa, at, a, e); }
int posix_spawnp(pid_t *restrict pid, const char *restrict f, const posix_spawn_file_actions_t *fa, const posix_spawnattr_t *restrict at, char *const a[restrict], char *const e[restrict]) {
  pathsearch(f); REAL(int, posix_spawnp, pid_t *, const char *, const posix_spawn_file_actions_t *, const posix_spawnattr_t *, char *const[], char *const[]); return real(pid, f, fa, at, a, e); }

// libuv (node) calls statx through syscall(2)
long syscall(long nr, ...) {
  va_list ap;
  va_start(ap, nr);
  long a = va_arg(ap, long), b = va_arg(ap, long), c = va_arg(ap, long), d = va_arg(ap, long), e = va_arg(ap, long), f = va_arg(ap, long);
  va_end(ap);
  switch (nr) {
    case SYS_statx: case SYS_newfstatat: case SYS_faccessat: case SYS_faccessat2: note(0, (int)a, (const char *)b); break;
    case SYS_openat: case SYS_readlinkat: case SYS_execveat: note(1, (int)a, (const char *)b); break;
    case SYS_open: case SYS_readlink: case SYS_execve: note(1, AT_FDCWD, (const char *)a); break;
    case SYS_stat: case SYS_lstat: case SYS_access: note(0, AT_FDCWD, (const char *)a); break;
  }
  REAL(long, syscall, long, ...);
  return real(nr, a, b, c, d, e, f);
}
