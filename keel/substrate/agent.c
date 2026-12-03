// keel guest agent ("cell agent"). Runs as PID 1 inside the microVM (exec'd by /keel/init).
// Listens on AF_VSOCK port 5000. One connection = one job. Frames in both directions:
//   [1 byte type][4 byte LE length][payload]
// host -> guest:
//   'T' u64 LE unix time in ns     set CLOCK_REALTIME (clones resume with the template's clock)
//   'R' bytes                      entropy: RNDADDENTROPY + RNDRESEEDCRNG (clones resume with the template's RNG)
//   'K' path                       cwd for file paths and cmd (default /repo if present, else /)
//   'V' "KEY=VALUE"                env for cmd
//   'W' u32 mode, u16 pathlen, path, data   write file (parents created)
//   'D' path                       delete file or empty dir
//   'O' path                       return this file after the job
//   'C' shell command              run with /bin/sh -c, stream stdout/stderr
//   'M' bytes                      message: written to the warm process stdin (newline appended if missing);
//                                  warm stdout/stderr are streamed until a stdout line "KEEL_DONE [exit]"
//   'S' shell command              (first frame only) spawn the warm process; its output is streamed on this
//                                  connection until the host closes it; afterwards the agent drains it
//   'P'                            ping -> 'p'
//   'G'                            go: end of request
// guest -> host: 'o' stdout, 'e' stderr, 'x' i32 exit code, 'f' u16 pathlen,path,data, 'n' path (missing),
//   'p' pong, 'm' text meta, 'z' end.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <net/if.h>
#include <sys/ioctl.h>
#include <sys/resource.h>
#include <sys/signalfd.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <sys/uio.h>
#include <sys/wait.h>
#include <linux/random.h>
#include <linux/vm_sockets.h>

#define PORT 5000
#define MAXFRAME (256u << 20)

static int warm_in = -1, warm_out = -1, warm_err = -1;
static pid_t warm_pid = -1, attached = -1;

static void logmsg(const char *fmt, ...) __attribute__((format(printf, 1, 2)));
#include <stdarg.h>
static void logmsg(const char *fmt, ...) {
  char b[512]; va_list ap; va_start(ap, fmt); int n = vsnprintf(b, sizeof b, fmt, ap); va_end(ap);
  if (n > (int)sizeof b) n = sizeof b;
  int fd = open("/dev/ttyS0", O_WRONLY | O_NOCTTY | O_CLOEXEC);
  if (fd >= 0) { if (write(fd, b, n) < 0) {} close(fd); }
}
static double now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }

static int read_full(int fd, void *buf, size_t n) {
  char *p = buf; while (n) { ssize_t r = read(fd, p, n); if (r == 0) return -1; if (r < 0) { if (errno == EINTR) continue; return -1; } p += r; n -= r; } return 0;
}
static int write_full(int fd, const void *buf, size_t n) {
  const char *p = buf; while (n) { ssize_t r = write(fd, p, n); if (r < 0) { if (errno == EINTR) continue; if (errno == EAGAIN) { struct pollfd pf = {fd, POLLOUT, 0}; poll(&pf, 1, 1000); continue; } return -1; } p += r; n -= r; } return 0;
}
static int send_frame(int fd, char t, const void *p, uint32_t n) {
  char h[5]; h[0] = t; memcpy(h + 1, &n, 4);
  if (n <= 4096) { char b[5 + 4096]; memcpy(b, h, 5); if (n) memcpy(b + 5, p, n); return write_full(fd, b, 5 + n); }
  if (write_full(fd, h, 5)) return -1; return write_full(fd, p, n);
}
static int recv_frame(int fd, char *t, char **buf, uint32_t *n) {
  char h[5]; if (read_full(fd, h, 5)) return -1; *t = h[0]; memcpy(n, h + 1, 4);
  if (*n > MAXFRAME) return -1; *buf = malloc(*n + 1); if (!*buf) return -1;
  if (*n && read_full(fd, *buf, *n)) { free(*buf); return -1; } (*buf)[*n] = 0; return 0;
}
static void mkparents(char *path) {
  for (char *p = path + 1; *p; p++) if (*p == '/') { *p = 0; mkdir(path, 0755); *p = '/'; }
}
static void set_nonblock(int fd) { fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK); }

static void fix_clock(const char *b, uint32_t n) {
  if (n < 8) return; uint64_t ns; memcpy(&ns, b, 8);
  struct timespec ts = {.tv_sec = ns / 1000000000ull, .tv_nsec = ns % 1000000000ull};
  clock_settime(CLOCK_REALTIME, &ts);
}
static void reseed(const char *b, uint32_t n) {
  if (n > 512) n = 512;
  struct { int entropy_count; int buf_size; unsigned char buf[512]; } e;
  e.entropy_count = n * 8; e.buf_size = n; memcpy(e.buf, b, n);
  int fd = open("/dev/urandom", O_RDWR | O_CLOEXEC); if (fd < 0) return;
  ioctl(fd, RNDADDENTROPY, &e); ioctl(fd, RNDRESEEDCRNG, 0); close(fd);
}

// stream fds (out -> 'o', err -> 'e') to the connection.
// mode 0: until child pid exits and pipes drain; mode 1: until sentinel line on out; mode 2: until host closes.
static int pump(int c, int out, int err, pid_t pid, int mode, int sfd) {
  int exitcode = -1, out_open = 1, err_open = 1, exited = 0;
  static char buf[65536]; static char line[1 << 20]; size_t ll = 0;
  for (;;) {
    struct pollfd pf[4] = {{out_open ? out : -1, POLLIN, 0}, {err_open ? err : -1, POLLIN, 0}, {c, POLLIN | POLLRDHUP, 0}, {sfd, POLLIN, 0}};
    if (mode == 0 && exited) { // child gone: drain what is left without blocking
      set_nonblock(out); set_nonblock(err);
      ssize_t r; while (out_open && (r = read(out, buf, sizeof buf)) > 0) send_frame(c, 'o', buf, r);
      while (err_open && (r = read(err, buf, sizeof buf)) > 0) send_frame(c, 'e', buf, r);
      return exitcode;
    }
    if (mode == 0 && !out_open && !err_open && sfd < 0) return exitcode;
    if (poll(pf, 4, -1) < 0) { if (errno == EINTR) continue; return -1; }
    if (pf[2].revents) { // host closed or sent something unexpected: stop
      char tmp[64]; ssize_t r = recv(c, tmp, sizeof tmp, MSG_DONTWAIT);
      if (r == 0 || (r < 0 && errno != EAGAIN) || (pf[2].revents & (POLLHUP | POLLERR | POLLRDHUP))) { if (pid > 0) kill(-pid, SIGKILL); return -2; }
    }
    if (pf[1].revents) {
      ssize_t r = read(err, buf, sizeof buf);
      if (r > 0) { if (send_frame(c, 'e', buf, r)) return -2; } else if (r == 0 || errno != EAGAIN) err_open = 0;
    }
    if (pf[0].revents) {
      ssize_t r = read(out, buf, sizeof buf);
      if (r > 0) {
        if (mode != 1) { if (send_frame(c, 'o', buf, r)) return -2; }
        else for (ssize_t i = 0; i < r; i++) {
          if (ll < sizeof line) line[ll++] = buf[i];
          if (buf[i] == '\n' || ll == sizeof line) {
            if (ll >= 9 && !memcmp(line, "KEEL_DONE", 9)) { line[ll - 1] = 0; return atoi(line + 9); }
            if (send_frame(c, 'o', line, ll)) return -2; ll = 0;
          }
        }
      } else if (r == 0 || errno != EAGAIN) { out_open = 0; if (mode == 1) { if (ll) send_frame(c, 'o', line, ll); return 255; } }
    }
    if (sfd >= 0 && pf[3].revents) {
      struct signalfd_siginfo si; if (read(sfd, &si, sizeof si) < 0) {}
      int st; if (pid > 0 && waitpid(pid, &st, WNOHANG) == pid) { exited = 1; exitcode = WIFEXITED(st) ? WEXITSTATUS(st) : 128 + WTERMSIG(st); }
    }
    if (mode == 2 && !out_open && !err_open) return 0;
  }
}

struct strlist { char **v; int n, cap; };
static void push(struct strlist *l, char *s) { if (l->n == l->cap) { l->cap = l->cap ? l->cap * 2 : 16; l->v = realloc(l->v, l->cap * sizeof(char *)); } l->v[l->n++] = s; }

static void job(int c, char t, char *b, uint32_t n) {
  double t0 = now_ms(), t_files = 0, t_cmd0 = 0;
  char *cmd = NULL, *msg = NULL; uint32_t msglen = 0; struct strlist outs = {0}, envs = {0};
  int nw = 0, nd = 0;
  if (access("/repo", F_OK) == 0) { if (chdir("/repo") < 0) {} } else if (chdir("/") < 0) {}
  for (;;) {
    switch (t) {
    case 'T': fix_clock(b, n); break;
    case 'R': reseed(b, n); break;
    case 'K': if (chdir(b) < 0) { mkparents(b); mkdir(b, 0755); if (chdir(b) < 0) {} } break;
    case 'V': push(&envs, b); b = NULL; break;
    case 'W': {
      if (n < 6) break; uint32_t mode; uint16_t pl; memcpy(&mode, b, 4); memcpy(&pl, b + 4, 2);
      if (6u + pl > n) break; char *path = strndup(b + 6, pl);
      int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, mode ? mode : 0644);
      if (fd < 0) { mkparents(path); fd = open(path, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, mode ? mode : 0644); }
      if (fd < 0 && errno != ENOENT) { unlink(path); fd = open(path, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, mode ? mode : 0644); }
      if (fd >= 0) { write_full(fd, b + 6 + pl, n - 6 - pl); close(fd); nw++; }
      else { char e[4500]; int k = snprintf(e, sizeof e, "keel-agent: cannot write %s: %s\n", path, strerror(errno)); send_frame(c, 'e', e, k); }
      free(path); break; }
    case 'D': if (unlink(b) < 0 && errno == EISDIR) rmdir(b); nd++; break;
    case 'O': push(&outs, b); b = NULL; break;
    case 'C': cmd = b; b = NULL; break;
    case 'M': msg = b; msglen = n; b = NULL; break;
    case 'P': send_frame(c, 'p', "keel-agent 1", 12); break;
    case 'G': goto go;
    default: break;
    }
    free(b); b = NULL;
    if (recv_frame(c, &t, &b, &n)) _exit(1);
  }
go:
  t_files = now_ms();
  int code = 0;
  sigset_t ss; sigemptyset(&ss); sigaddset(&ss, SIGCHLD); sigprocmask(SIG_BLOCK, &ss, NULL);
  int sfd = signalfd(-1, &ss, SFD_CLOEXEC | SFD_NONBLOCK);
  t_cmd0 = now_ms();
  if (cmd) {
    int po[2], pe[2]; if (pipe2(po, O_CLOEXEC) || pipe2(pe, O_CLOEXEC)) _exit(1);
    pid_t pid = fork();
    if (pid == 0) {
      setsid(); sigprocmask(SIG_UNBLOCK, &ss, NULL);
      int nul = open("/dev/null", O_RDONLY); dup2(nul, 0); dup2(po[1], 1); dup2(pe[1], 2);
      for (int i = 0; i < envs.n; i++) putenv(envs.v[i]);
      execl("/bin/sh", "sh", "-c", cmd, (char *)NULL); _exit(127);
    }
    close(po[1]); close(pe[1]);
    code = pump(c, po[0], pe[0], pid, 0, sfd);
    if (code == -2) _exit(1);
  } else if (msg) {
    if (warm_in < 0) { send_frame(c, 'e', "keel-agent: no warm process\n", 28); code = 254; }
    else {
      write_full(warm_in, msg, msglen); if (!msglen || msg[msglen - 1] != '\n') write_full(warm_in, "\n", 1);
      code = pump(c, warm_out, warm_err, -1, 1, -1);
      if (code == -2) _exit(1);
    }
  }
  double t_cmd1 = now_ms();
  int32_t ec = code; send_frame(c, 'x', &ec, 4);
  for (int i = 0; i < outs.n; i++) {
    char *p = outs.v[i]; int fd = open(p, O_RDONLY | O_CLOEXEC); struct stat st;
    if (fd < 0 || fstat(fd, &st) || !S_ISREG(st.st_mode) || (uint64_t)st.st_size > MAXFRAME - 70000) { send_frame(c, 'n', p, strlen(p)); if (fd >= 0) close(fd); continue; }
    uint16_t pl = strlen(p); uint32_t tot = 2 + pl + st.st_size; char *fb = malloc(tot);
    memcpy(fb, &pl, 2); memcpy(fb + 2, p, pl);
    if (read_full(fd, fb + 2 + pl, st.st_size)) send_frame(c, 'n', p, pl); else send_frame(c, 'f', fb, tot);
    free(fb); close(fd);
  }
  char meta[256]; int k = snprintf(meta, sizeof meta, "{\"guest_files_ms\":%.3f,\"guest_cmd_ms\":%.3f,\"guest_total_ms\":%.3f,\"written\":%d,\"deleted\":%d}",
                                   t_files - t0, t_cmd1 - t_cmd0, now_ms() - t0, nw, nd);
  send_frame(c, 'm', meta, k); send_frame(c, 'z', "", 0);
  shutdown(c, SHUT_WR);
  { char tmp[16]; struct pollfd pf = {c, POLLIN, 0}; if (poll(&pf, 1, 2000) > 0) { if (read(c, tmp, sizeof tmp) < 0) {} } }
  _exit(0);
}

static void spawn_warm(const char *cmd) {
  int pi[2], po[2], pe[2]; if (pipe2(pi, O_CLOEXEC) || pipe2(po, O_CLOEXEC) || pipe2(pe, O_CLOEXEC)) return;
  pid_t pid = fork();
  if (pid == 0) {
    setsid(); sigset_t ss; sigemptyset(&ss); sigprocmask(SIG_SETMASK, &ss, NULL);
    dup2(pi[0], 0); dup2(po[1], 1); dup2(pe[1], 2);
    if (access("/repo", F_OK) == 0) { if (chdir("/repo") < 0) {} }
    execl("/bin/sh", "sh", "-c", cmd, (char *)NULL); _exit(127);
  }
  close(pi[0]); close(po[1]); close(pe[1]);
  warm_in = pi[1]; warm_out = po[0]; warm_err = pe[0]; warm_pid = pid;
  fcntl(warm_out, F_SETPIPE_SZ, 1 << 20); fcntl(warm_err, F_SETPIPE_SZ, 1 << 20);
}

static void lo_up(void) {
  int s = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC, 0); if (s < 0) return;
  struct ifreq ifr; memset(&ifr, 0, sizeof ifr); strcpy(ifr.ifr_name, "lo");
  if (ioctl(s, SIOCGIFFLAGS, &ifr) == 0) { ifr.ifr_flags |= IFF_UP | IFF_RUNNING; ioctl(s, SIOCSIFFLAGS, &ifr); }
  close(s);
}

int main(void) {
  signal(SIGPIPE, SIG_IGN);
  struct rlimit rl = {1 << 16, 1 << 16}; setrlimit(RLIMIT_NOFILE, &rl);
  lo_up();
  if (!getenv("PATH")) setenv("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", 1);
  setenv("HOME", "/root", 0);
  sigset_t ss; sigemptyset(&ss); sigaddset(&ss, SIGCHLD); sigprocmask(SIG_BLOCK, &ss, NULL);
  int sfd = signalfd(-1, &ss, SFD_CLOEXEC | SFD_NONBLOCK);
  int l = socket(AF_VSOCK, SOCK_STREAM | SOCK_CLOEXEC, 0);
  struct sockaddr_vm a; memset(&a, 0, sizeof a); a.svm_family = AF_VSOCK; a.svm_cid = VMADDR_CID_ANY; a.svm_port = PORT;
  if (l < 0 || bind(l, (struct sockaddr *)&a, sizeof a) || listen(l, 64)) { logmsg("keel-agent: vsock listen failed: %s\n", strerror(errno)); sleep(2); return 1; }
  logmsg("keel-agent: listening on vsock port %d\n", PORT);
  static char drain[65536]; int out_eof = 0, err_eof = 0;
  for (;;) {
    int w = (attached < 0 && warm_pid > 0);
    struct pollfd pf[4] = {{l, POLLIN, 0}, {sfd, POLLIN, 0}, {w && !out_eof ? warm_out : -1, POLLIN, 0}, {w && !err_eof ? warm_err : -1, POLLIN, 0}};
    if (poll(pf, 4, -1) < 0) continue;
    if (pf[1].revents) {
      struct signalfd_siginfo si; while (read(sfd, &si, sizeof si) > 0) {}
      int st; pid_t p;
      while ((p = waitpid(-1, &st, WNOHANG)) > 0) {
        if (p == attached) attached = -1;
        if (p == warm_pid) { logmsg("keel-agent: warm process exited (%d)\n", st); warm_pid = -1; }
      }
    }
    if (w && pf[2].revents) { if (read(warm_out, drain, sizeof drain) <= 0) out_eof = 1; }   /* warm closed its stdout: stop polling it */
    if (w && pf[3].revents) { if (read(warm_err, drain, sizeof drain) <= 0) err_eof = 1; }
    if (pf[0].revents) {
      int c = accept4(l, NULL, NULL, SOCK_CLOEXEC); if (c < 0) continue;
      struct timeval tv = {10, 0}; setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
      char t; char *b; uint32_t n;
      if (recv_frame(c, &t, &b, &n)) { close(c); continue; }
      int is_spawn = (t == 'S');
      if (is_spawn) { if (warm_pid > 0) { kill(-warm_pid, SIGKILL); close(warm_in); close(warm_out); close(warm_err); } spawn_warm(b); out_eof = err_eof = 0; }
      pid_t pid = fork();
      if (pid == 0) {
        struct timeval z = {0, 0}; setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, &z, sizeof z);
        close(l);
        if (is_spawn) { send_frame(c, 'p', "spawned", 7); pump(c, warm_out, warm_err, -1, 2, -1); _exit(0); }
        sigprocmask(SIG_UNBLOCK, &ss, NULL);
        job(c, t, b, n); _exit(0);
      }
      if (pid > 0) attached = pid; // while a job runs it owns the warm pipes
      free(b); close(c);
    }
  }
}
