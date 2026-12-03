// mesh.c: remote fork of a warm Firecracker microVM across Boat sandboxes.
//   mesh serve  --root DIR --token T [--port 7171]            page server on the source sandbox (A): any published object by range
//   mesh uffd   --sock S --host H --token T --object tpl/mem --cache DIR [--ws FILE] [--record FILE] [--window PAGES] [--stats FILE]
//               userfaultfd handler for one Firecracker clone on the target (B): guest pages on demand from A, recorded working
//               set prefetched in one pipelined stream, zero pages elided, everything kept in a shared local cache
//   mesh disk   --mount DIR --host H --token T --object tpl/disk --cache DIR [--window PAGES]    lazy read-only guest disk (FUSE)
//   mesh fetch  --host H --token T --object O --cache DIR [--raw]   fill a cache completely (independence from A; baseline copy)
//   mesh get    --host H --token T --object O --out FILE            small object (vmstate, working set, meta)
//   mesh stat   FILE                                                  zero / duplicate page census of a memory file
// Wire: "KEELMESH1 <token> <object>\n" -> u64 size; then requests {u64 off,u32 len,u32 flags}; reply = runs {u32 n,u32 kind}
//   kind 0 = n zero bytes (no payload), kind 1 = n payload bytes, kind 2 = u32 clen + zstd frame of n bytes (only when the
//   request had flags&2). flags&1 = no elision. --host takes "a,b": the first source that answers is used, the next on failure.
#define _GNU_SOURCE
#define FUSE_USE_VERSION 31
#include <errno.h>
#include <fcntl.h>
#include <linux/userfaultfd.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/uio.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>
#include <zstd.h>
#ifdef HAVE_FUSE
#include <fuse.h>
#endif
#define PG 4096UL
#define MIN(a, b) ((a) < (b) ? (a) : (b))

static double now_ms(void) { struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts); return ts.tv_sec * 1e3 + ts.tv_nsec / 1e6; }
static int readn(int fd, void *b, size_t n) { uint8_t *p = b; while (n) { ssize_t r = read(fd, p, n); if (r < 0 && errno == EINTR) continue; if (r <= 0) return -1; p += r; n -= r; } return 0; }
static int writen(int fd, const void *b, size_t n) { const uint8_t *p = b; while (n) { ssize_t r = send(fd, p, n, MSG_NOSIGNAL); if (r < 0 && errno == EINTR) continue; if (r <= 0) return -1; p += r; n -= r; } return 0; }
static const char *arg(int argc, char **argv, const char *k, const char *d) { for (int i = 2; i + 1 < argc; i++) if (!strcmp(argv[i], k)) return argv[i + 1]; return d; }
static int flag(int argc, char **argv, const char *k) { for (int i = 2; i < argc; i++) if (!strcmp(argv[i], k)) return 1; return 0; }
static const char *tok(int argc, char **argv) { const char *e = getenv("MESH_TOKEN"); return arg(argc, argv, "--token", e ? e : ""); }   // env keeps it out of ps
static void die(const char *m) { fprintf(stderr, "mesh: %s: %s\n", m, strerror(errno)); exit(2); }
static int is_zero(const uint8_t *p, size_t n) { return p[0] == 0 && memcmp(p, p + 1, n - 1) == 0; }

// ------------------------------------------------------------------ server
struct req { uint64_t off; uint32_t len; uint32_t flags; };
struct run { uint32_t n; uint32_t kind; };
static const char *g_root, *g_token; static int g_zlevel = 1;
static uint64_t srv_bytes, srv_reqs, srv_conns;

static void *serve_conn(void *a) {
  int fd = (intptr_t)a, one = 1, i = 0; char line[600], magic[16], tok[128], obj[256], path[1024];
  setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
  // BBR when the kernel allows it (publish.sh loads it): the path between sandboxes loses ~0.7% of segments, which holds one
  // CUBIC stream to a few MB/s at 11 ms RTT; BBR does not treat loss as congestion
  const char *cc = getenv("MESH_CC") ? getenv("MESH_CC") : "bbr"; setsockopt(fd, IPPROTO_TCP, TCP_CONGESTION, cc, strlen(cc));
  while (i < 599) { if (read(fd, line + i, 1) != 1) { close(fd); return 0; } if (line[i] == '\n') break; i++; }
  line[i] = 0; uint64_t size = ~0ULL; uint8_t *m = 0;
  if (sscanf(line, "%15s %127s %255s", magic, tok, obj) != 3 || strcmp(magic, "KEELMESH1") || strcmp(tok, g_token) || strstr(obj, "..") || obj[0] == '/') { writen(fd, &size, 8); close(fd); return 0; }
  snprintf(path, sizeof path, "%s/%s", g_root, obj);
  int f = open(path, O_RDONLY); struct stat st;
  if (f < 0 || fstat(f, &st) < 0) { writen(fd, &size, 8); close(fd); return 0; }
  size = st.st_size;
  if (size) { m = mmap(0, size, PROT_READ, MAP_SHARED, f, 0); if (m == MAP_FAILED) { size = ~0ULL; writen(fd, &size, 8); close(fd); close(f); return 0; } }
  writen(fd, &size, 8); __sync_fetch_and_add(&srv_conns, 1);
  struct req r; struct run *hs = malloc(sizeof(struct run) * 512); struct iovec iov[1024]; uint8_t *ob = 0; ZSTD_CCtx *cctx = 0; const size_t OB = 1u << 20;
  while (!readn(fd, &r, sizeof r)) {
    if (r.off > size || (uint64_t)r.off + r.len > size) break;
    __sync_fetch_and_add(&srv_reqs, 1);
    uint64_t p = r.off, end = r.off + r.len; int ok = 1;
    if (r.flags & 2) {   // compressed reply: zero runs elided, data runs of <=128 KiB as zstd frames, flushed every 256 KiB
      if (!ob) { ob = malloc(OB); cctx = ZSTD_createCCtx(); } size_t pos = 0;
      while (p < end && ok) {
        size_t n = MIN(PG, end - p); int z = is_zero(m + p, n); uint64_t q = p + n;
        while (q < end && q - p < (z ? (1u << 20) : (1u << 17))) { size_t n2 = MIN(PG, end - q); if (is_zero(m + q, n2) != z) break; q += n2; }
        struct run h = {q - p, z ? 0 : 2};
        if (!z) {
          size_t cl = ZSTD_compressCCtx(cctx, ob + pos + 12, OB - pos - 12, m + p, q - p, g_zlevel);
          if (ZSTD_isError(cl) || cl >= q - p) { h.kind = 1; memcpy(ob + pos + 8, m + p, q - p); memcpy(ob + pos, &h, 8); pos += 8 + (q - p); }
          else { uint32_t c32 = cl; memcpy(ob + pos, &h, 8); memcpy(ob + pos + 8, &c32, 4); pos += 12 + cl; }
        } else { memcpy(ob + pos, &h, 8); pos += 8; }
        p = q;
        if (pos > (256u << 10) || p >= end) { if (writen(fd, ob, pos)) ok = 0; __sync_fetch_and_add(&srv_bytes, pos); pos = 0; }
      }
      if (!ok) break; continue;
    }
    while (p < end && ok) {
      int ni = 0, nh = 0; size_t total = 0;
      while (p < end && nh < 500) {
        size_t n = MIN(PG, end - p); int z = (r.flags & 1) ? 0 : is_zero(m + p, n); uint64_t q = p + n;
        while (q < end && q - p < (1u << 20)) { size_t n2 = MIN(PG, end - q); if (((r.flags & 1) ? 0 : is_zero(m + q, n2)) != z) break; q += n2; }
        hs[nh].n = q - p; hs[nh].kind = z ? 0 : 1; iov[ni].iov_base = &hs[nh]; iov[ni].iov_len = 8; ni++; total += 8;
        if (!z) { iov[ni].iov_base = m + p; iov[ni].iov_len = q - p; ni++; total += q - p; }
        nh++; p = q;
      }
      struct iovec *v = iov; __sync_fetch_and_add(&srv_bytes, total);
      while (total) {
        struct msghdr mh = {0}; mh.msg_iov = v; mh.msg_iovlen = ni; ssize_t w = sendmsg(fd, &mh, MSG_NOSIGNAL);
        if (w < 0 && errno == EINTR) continue; if (w <= 0) { ok = 0; break; }
        total -= w;
        while (w && ni) { if ((size_t)w >= v->iov_len) { w -= v->iov_len; v++; ni--; } else { v->iov_base = (char *)v->iov_base + w; v->iov_len -= w; w = 0; } }
      }
    }
    if (!ok) break;
  }
  if (m) munmap(m, size); close(f); close(fd); free(hs); free(ob); if (cctx) ZSTD_freeCCtx(cctx); return 0;
}
static int cmd_serve(int argc, char **argv) {
  g_root = arg(argc, argv, "--root", "."); g_token = tok(argc, argv); if (getenv("MESH_ZLEVEL")) g_zlevel = atoi(getenv("MESH_ZLEVEL")); int port = atoi(arg(argc, argv, "--port", "7171"));
  if (strlen(g_token) < 8) { fprintf(stderr, "mesh serve: a bearer token is required\n"); return 2; }
  int s = socket(AF_INET6, SOCK_STREAM, 0), one = 1; setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  struct sockaddr_in6 a = {0}; a.sin6_family = AF_INET6; a.sin6_port = htons(port); a.sin6_addr = in6addr_any;
  if (bind(s, (struct sockaddr *)&a, sizeof a) < 0 || listen(s, 256) < 0) die("bind");
  signal(SIGPIPE, SIG_IGN); fprintf(stderr, "mesh serve: [::]:%d root %s\n", port, g_root);
  for (;;) { int c = accept(s, 0, 0); if (c < 0) continue; pthread_t t; pthread_attr_t at; pthread_attr_init(&at); pthread_attr_setdetachstate(&at, PTHREAD_CREATE_DETACHED); pthread_create(&t, &at, serve_conn, (void *)(intptr_t)c); }
}

// ------------------------------------------------------------------ client + cache
typedef struct { int fd; uint64_t size, rx, zero_bytes, data_bytes, reqs; const char *host, *port, *token, *obj; } conn_t;
static double g_rtt_ms = 1e9;   // smallest connect + hello time seen / 2
static uint32_t g_rf = 2;   // request flags: 2 = zstd replies (MESH_Z=0 turns it off)
static int g_src;   // index of the source that answered last
static int conn_open1(conn_t *c, const char *host, const char *port, const char *token, const char *obj) {
  struct addrinfo h = {0}, *ai; h.ai_socktype = SOCK_STREAM; c->host = host; c->port = port; c->token = token; c->obj = obj; c->fd = -1;
  if (getaddrinfo(host, port, &h, &ai)) return -1;
  int fd = socket(ai->ai_family, SOCK_STREAM, 0), one = 1; double tc = now_ms();
  c->rx = c->zero_bytes = c->data_bytes = c->reqs = 0;
  // a lost SYN costs TCP 1 s and a source that vanished without a RST would hang us: 300 ms per try, 3 tries (each a new flow)
  struct timeval tv = {0, 300000}; int cr = -1;
  for (int k = 0; k < 3 && cr < 0; k++) {
    if (k) { close(fd); fd = socket(ai->ai_family, SOCK_STREAM, 0); }
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof tv); cr = connect(fd, ai->ai_addr, ai->ai_addrlen);
    if (cr < 0 && errno == ECONNREFUSED) break;
  }
  if (cr < 0) { close(fd); freeaddrinfo(ai); return -1; }
  tv.tv_sec = 5; tv.tv_usec = 0; setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv); setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof tv);
  freeaddrinfo(ai); setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
  char line[600]; int n = snprintf(line, sizeof line, "KEELMESH1 %s %s\n", token, obj);
  if (writen(fd, line, n) || readn(fd, &c->size, 8) || c->size == ~0ULL) { close(fd); return -1; }
  c->fd = fd; tc = (now_ms() - tc) / 2; if (tc < g_rtt_ms) g_rtt_ms = tc; return 0;
}
// hosts = "a" or "a,b,c": start with the source that answered last, fall through to the others (any filled target can serve)
static int conn_open(conn_t *c, const char *hosts, const char *port, const char *token, const char *obj) {
  char buf[512], *sv, *hs[8]; int n = 0; strncpy(buf, hosts, 511); buf[511] = 0;
  for (char *t = strtok_r(buf, ",", &sv); t && n < 8; t = strtok_r(0, ",", &sv)) hs[n++] = t;
  for (int k = 0; k < n; k++) { int i = (g_src + k) % n; if (!conn_open1(c, hs[i], port, token, obj)) { g_src = i; c->host = hosts; return 0; } }
  c->host = hosts; c->fd = -1; return -1;
}
static void set_rcvtimeo(int fd, int ms) { struct timeval tv = {ms / 1000, (ms % 1000) * 1000}; setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv); }
static int conn_send(conn_t *c, uint64_t off, uint32_t len, uint32_t flags) { struct req r = {off, len, flags}; c->reqs++; return writen(c->fd, &r, sizeof r); }
// reply for len bytes into dst; map (may be NULL) gets 2 for zero pages, 1 for data pages, set after the bytes are in place
static int conn_recv(conn_t *c, uint8_t *dst, uint32_t len, uint8_t *map, int dst_is_zero) {
  uint32_t got = 0;
  while (got < len) {
    struct run h; if (readn(c->fd, &h, 8) || h.n > len - got) return -1;
    if (h.kind == 0) { if (!dst_is_zero) memset(dst + got, 0, h.n); c->zero_bytes += h.n; c->rx += 8; }
    else if (h.kind == 2) {
      static __thread uint8_t *zb; static __thread ZSTD_DCtx *dctx; uint32_t cl; if (!zb) { zb = malloc(1u << 20); dctx = ZSTD_createDCtx(); }
      if (readn(c->fd, &cl, 4) || cl > (1u << 20) || readn(c->fd, zb, cl)) return -1;
      // decompress into a private buffer, then copy only pages the cache does not hold yet: zstd writes ahead of its output
      // position and reads its own output back, so decompressing straight into the shared cache let another thread (a second
      // stream, a fault fetch, another clone) see or produce wrong bytes in a page that was already handed to a guest
      static __thread uint8_t *zo; if (!zo) zo = malloc(1u << 20); if (h.n > (1u << 20)) return -1;
      size_t d = ZSTD_decompressDCtx(dctx, zo, h.n, zb, cl); if (ZSTD_isError(d) || d != h.n) return -1;
      if (!map || (got % PG) || (h.n % PG)) memcpy(dst + got, zo, h.n);
      else for (uint32_t o = 0; o < h.n; o += PG) if (!map[(got + o) / PG]) memcpy(dst + got + o, zo + o, PG);
      c->data_bytes += h.n; c->rx += 12 + cl;
    }
    else { if (readn(c->fd, dst + got, h.n)) return -1; c->data_bytes += h.n; c->rx += 8 + h.n; }
    if (map) for (uint32_t i = got / PG; i < (got + h.n + PG - 1) / PG; i++) if (!map[i]) map[i] = h.kind ? 1 : 2;
    got += h.n;
  }
  return 0;
}
typedef struct { uint8_t *data, *map; uint64_t size, npages; } cache_t;
static int cache_open(cache_t *c, const char *dir, const char *name, uint64_t size) {
  char p[1024]; mkdir(dir, 0755); c->size = size; c->npages = (size + PG - 1) / PG;
  snprintf(p, sizeof p, "%s/%s.cache", dir, name); int f = open(p, O_RDWR | O_CREAT, 0644); if (f < 0 || ftruncate(f, c->npages * PG) < 0) return -1;
  c->data = mmap(0, c->npages * PG, PROT_READ | PROT_WRITE, MAP_SHARED, f, 0); close(f);
  snprintf(p, sizeof p, "%s/%s.map", dir, name); f = open(p, O_RDWR | O_CREAT, 0644); if (f < 0 || ftruncate(f, c->npages) < 0) return -1;
  c->map = mmap(0, c->npages, PROT_READ | PROT_WRITE, MAP_SHARED, f, 0); close(f);
  return (c->data == MAP_FAILED || c->map == MAP_FAILED) ? -1 : 0;
}
static uint64_t cache_present(cache_t *c) { uint64_t n = 0; for (uint64_t i = 0; i < c->npages; i++) n += c->map[i] != 0; return n; }

static int cmd_get(int argc, char **argv) {
  conn_t c; if (conn_open(&c, arg(argc, argv, "--host", "::1"), arg(argc, argv, "--port", "7171"), tok(argc, argv), arg(argc, argv, "--object", ""))) die("connect/object");
  uint8_t *b = malloc(c.size + 1); if (c.size) { conn_send(&c, 0, c.size, 1); if (conn_recv(&c, b, c.size, 0, 0)) die("recv"); }
  char tmp[1024]; snprintf(tmp, sizeof tmp, "%s.tmp%d", arg(argc, argv, "--out", "out"), getpid());
  int f = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0644); if (f < 0 || write(f, b, c.size) != (ssize_t)c.size) die("write"); close(f);
  rename(tmp, arg(argc, argv, "--out", "out")); return 0;
}
static int cmd_fetch(int argc, char **argv) {
  conn_t c; cache_t ca; const char *obj = arg(argc, argv, "--object", ""); const char *nm = strrchr(obj, '/'); nm = nm ? nm + 1 : obj;
  double t0 = now_ms(); int raw = flag(argc, argv, "--raw");
  if (conn_open(&c, arg(argc, argv, "--host", "::1"), arg(argc, argv, "--port", "7171"), tok(argc, argv), obj)) die("connect/object");
  if (cache_open(&ca, arg(argc, argv, "--cache", "."), nm, c.size)) die("cache");
  uint64_t had = cache_present(&ca), CH = 1 << 20, nch = (ca.npages * PG + CH - 1) / CH, sent = 0, fetched = 0; int depth = 8;
  uint8_t *need = calloc(nch, 1);
  for (uint64_t i = 0; i < nch; i++) { uint64_t a = i * CH / PG, b = MIN(ca.npages, a + CH / PG); for (uint64_t p = a; p < b; p++) if (!ca.map[p]) { need[i] = 1; break; } }
  for (uint64_t i = 0; i < nch; i++) {
    if (!need[i]) continue;
    while (sent < nch && sent < i + depth) { if (need[sent]) conn_send(&c, sent * CH, MIN(CH, c.size - sent * CH), raw ? 1 : g_rf); sent++; }
    uint64_t len = MIN(CH, c.size - i * CH);
    if (conn_recv(&c, ca.data + i * CH, len, ca.map + i * CH / PG, 1)) { fprintf(stderr, "mesh fetch: source lost at %lu MiB\n", i); return 3; }
    fetched += len;
  }
  char p[1024]; snprintf(p, sizeof p, "%s/%s.complete", arg(argc, argv, "--cache", "."), nm); close(open(p, O_CREAT | O_WRONLY, 0644));
  double ms = now_ms() - t0;
  printf("{\"object\":\"%s\",\"size\":%lu,\"pages_had\":%lu,\"fetched_bytes\":%lu,\"rx_bytes\":%lu,\"zero_bytes\":%lu,\"ms\":%.1f,\"mb_per_s_logical\":%.1f,\"raw\":%d}\n", obj, c.size, had, fetched, c.rx, c.zero_bytes, ms, fetched / 1048576.0 / (ms / 1e3), raw);
  return 0;
}

int cmpu64(const void *a, const void *b);
// fetch a recorded list of pages (u64 offsets) of an object into its cache in one pipelined stream: the disk working set
static int cmd_prefetch(int argc, char **argv) {
  conn_t c; cache_t ca; const char *obj = arg(argc, argv, "--object", ""); const char *nm = strrchr(obj, '/'); nm = nm ? nm + 1 : obj; double t0 = now_ms();
  FILE *f = fopen(arg(argc, argv, "--list", ""), "r"); if (!f) die("list"); fseek(f, 0, SEEK_END); long n = ftell(f) / 8; fseek(f, 0, SEEK_SET);
  uint64_t *o = malloc(8 * (n + 1)); n = fread(o, 8, n, f); fclose(f); qsort(o, n, 8, cmpu64);
  if (conn_open(&c, arg(argc, argv, "--host", "::1"), arg(argc, argv, "--port", "7171"), tok(argc, argv), obj)) die("connect/object");
  if (cache_open(&ca, arg(argc, argv, "--cache", "."), nm, c.size)) die("cache");
  struct { uint64_t off; uint32_t len; } *r = malloc(16 * (n + 1)); long nr = 0, sent = 0; uint64_t bytes = 0;
  for (long i = 0; i < n; i++) {
    uint64_t off = o[i] & ~(PG - 1); if (off >= ca.npages * PG || ca.map[off / PG]) continue;
    if (nr && off < r[nr - 1].off + r[nr - 1].len) continue;
    if (nr && off == r[nr - 1].off + r[nr - 1].len && r[nr - 1].len < (1u << 20)) r[nr - 1].len += PG; else { r[nr].off = off; r[nr].len = MIN(PG, c.size - off); nr++; }
  }
  for (long i = 0; i < nr; i++) {
    for (; sent < nr && sent < i + 1024; sent++) conn_send(&c, r[sent].off, r[sent].len, g_rf);
    if (conn_recv(&c, ca.data + r[i].off, r[i].len, ca.map + r[i].off / PG, 1)) { fprintf(stderr, "mesh prefetch: source lost\n"); return 3; }
    bytes += r[i].len;
  }
  printf("{\"object\":\"%s\",\"listed_pages\":%ld,\"ranges\":%ld,\"bytes\":%lu,\"rx_bytes\":%lu,\"ms\":%.1f}\n", obj, n, nr, bytes, c.rx, now_ms() - t0);
  return 0;
}

// ------------------------------------------------------------------ uffd handler
struct region { uint64_t base, size, offset; };
static struct region regs[16]; static int nregs;
static int uffd = -1; static cache_t mem; static conn_t fconn, pconn, pcs[16]; static int npf = 8, pf_alive;
static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t cv = PTHREAD_COND_INITIALIZER;
static uint8_t *pending; static struct { uint64_t off, len; int fetch, done; } *rng; static int nrng, ndone, pf_finished, pf_failed;
static double t_start, pf_ms, t_uffd, t_first_fault, t_last_fault;
static uint64_t n_faults, n_hits, n_remote, n_waits, n_inst_zero, n_inst_data, pf_pages, pf_cached_pages, n_eexist;
static double *lat; static int nlat; static FILE *rec; static volatile int stop; static const char *stats_path; static const char *err_msg = "";
static uint64_t window_pg = 16; static int src_down; static long wait_ms = 25;
static uint32_t *rngidx; static uint64_t n_ooo, pf_restarts, n_stall_retries; static double pf_t0;
static int hedge_ms = 40; static uint64_t n_hedges, n_hedge_wins, n_wait_timeouts, fail_page; static int fail_in_ws = -1; static uint8_t *inws; static double wait_max;

static struct region *reg_by_off(uint64_t off) { for (int i = 0; i < nregs; i++) if (off >= regs[i].offset && off < regs[i].offset + regs[i].size) return &regs[i]; return 0; }
static void install_page(uint64_t p, uint8_t k, uint64_t dst) {
  int r;
  if (k == 2) { struct uffdio_zeropage z = {.range = {dst, PG}}; r = ioctl(uffd, UFFDIO_ZEROPAGE, &z); if (!r) n_inst_zero++; }
  else { struct uffdio_copy c = {.dst = dst, .src = (uint64_t)(mem.data + p), .len = PG}; r = ioctl(uffd, UFFDIO_COPY, &c); if (!r) n_inst_data++; }
  if (r < 0 && errno == EEXIST) { struct uffdio_range w = {dst, PG}; ioctl(uffd, UFFDIO_WAKE, &w); n_eexist++; }
}
static void install(uint64_t off, uint64_t len) {   // put every cached page of [off, off+len) into the guest
  uint64_t p = off, end = off + len;
  while (p < end) {
    struct region *r = reg_by_off(p); uint8_t k = p / PG < mem.npages ? mem.map[p / PG] : 0;
    if (!r || !k) { p += PG; continue; }
    uint64_t q = p + PG, rend = r->offset + r->size; while (q < end && q < rend && mem.map[q / PG] == k) q += PG;
    uint64_t dst = r->base + (p - r->offset); int rc;
    if (k == 2) { struct uffdio_zeropage z = {.range = {dst, q - p}}; rc = ioctl(uffd, UFFDIO_ZEROPAGE, &z); if (!rc) n_inst_zero += (q - p) / PG; }
    else { struct uffdio_copy c = {.dst = dst, .src = (uint64_t)(mem.data + p), .len = q - p}; rc = ioctl(uffd, UFFDIO_COPY, &c); if (!rc) n_inst_data += (q - p) / PG; }
    if (rc < 0) for (uint64_t x = p; x < q; x += PG) install_page(x, k, dst + (x - p));
    p = q;
  }
}
int cmpu64(const void *a, const void *b) { uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b; return x < y ? -1 : x > y; }
static int cmpd(const void *a, const void *b) { double x = *(const double *)a, y = *(const double *)b; return x < y ? -1 : x > y; }
// The working set arrives on npf parallel streams (range i on stream i % npf), each pipelined. One TCP stream on a lossy path
// (seen: 2% loss at 30 ms between two sandboxes for minutes) crawls at a few MB/s; n streams carry n times that, and a stream that
// delivers nothing for 'stall' ms is dropped and its outstanding ranges asked again on a new connection (new flow).
static void *prefetch_main(void *a) {
  int k = (intptr_t)a, depth = 2048 / npf, stall = 150, restarts = 0, sent = k, need = 0; conn_t *c = &pcs[k];
  for (int i = k; i < nrng; i += npf) if (rng[i].fetch) { need = 1; break; }
  c->fd = -1; c->host = pconn.host; c->port = pconn.port; c->token = pconn.token; c->obj = pconn.obj;
  if (need && !conn_open(c, pconn.host, pconn.port, pconn.token, pconn.obj)) set_rcvtimeo(c->fd, stall);
  for (int i = k; i < nrng; i += npf) {
    for (; sent < nrng && sent < i + depth * npf; sent += npf) if (rng[sent].fetch && c->fd >= 0) conn_send(c, rng[sent].off, rng[sent].len, g_rf);
    while (rng[i].fetch && !pf_failed && !stop && (c->fd < 0 || conn_recv(c, mem.data + rng[i].off, rng[i].len, mem.map + rng[i].off / PG, 1))) {
      __sync_fetch_and_add(&pf_restarts, 1); if (++restarts > 40) { pf_failed = 1; break; }
      if (c->fd >= 0) close(c->fd); c->fd = -1; conn_t c2 = *c;
      if (conn_open(&c2, c->host, c->port, c->token, c->obj)) { usleep(50000); continue; }
      c->fd = c2.fd; stall = MIN(stall * 3 / 2, 2000); set_rcvtimeo(c->fd, stall);
      for (int j = i; j < sent; j += npf) if (rng[j].fetch) conn_send(c, rng[j].off, rng[j].len, g_rf);
    }
    pthread_mutex_lock(&mu);
    for (uint64_t p = rng[i].off / PG; p < (rng[i].off + rng[i].len) / PG; p++) pending[p] = 0;
    rng[i].done = 1; ndone++; if (uffd >= 0 && !pf_failed) install(rng[i].off, rng[i].len);
    pthread_cond_broadcast(&cv); pthread_mutex_unlock(&mu);
  }
  pthread_mutex_lock(&mu); if (--pf_alive == 0) { pf_finished = 1; pf_ms = now_ms() - pf_t0; } pthread_cond_broadcast(&cv); pthread_mutex_unlock(&mu);
  return 0;
}
static void write_stats(void) {
  if (!stats_path) return;
  pconn.rx = pconn.data_bytes = pconn.zero_bytes = 0; for (int k = 0; k < 16; k++) { pconn.rx += pcs[k].rx; pconn.data_bytes += pcs[k].data_bytes; pconn.zero_bytes += pcs[k].zero_bytes; }
  double p50 = 0, p99 = 0, mx = 0; if (nlat) { qsort(lat, nlat, sizeof(double), cmpd); p50 = lat[nlat / 2]; p99 = lat[(int)(nlat * 0.99)]; mx = lat[nlat - 1]; }
  FILE *f = fopen(stats_path, "w"); if (!f) return;
  fprintf(f, "{\"faults\":%lu,\"fault_cache_hits\":%lu,\"fault_remote_fetches\":%lu,\"fault_waited_on_prefetch\":%lu,\"installed_zero_pages\":%lu,\"installed_data_pages\":%lu,"
    "\"eexist\":%lu,\"prefetch_ranges\":%d,\"prefetch_pages\":%lu,\"prefetch_pages_already_cached\":%lu,\"prefetch_ms\":%.2f,\"prefetch_done\":%d,"
    "\"rx_bytes_fault\":%lu,\"rx_bytes_prefetch\":%lu,\"zero_bytes_elided\":%lu,\"remote_fetch_ms_p50\":%.3f,\"remote_fetch_ms_p99\":%.3f,\"remote_fetch_ms_max\":%.3f,"
    "\"uffd_at_ms\":%.2f,\"first_fault_at_ms\":%.2f,\"last_fault_at_ms\":%.2f,\"window_pages\":%lu,\"source_down_at_start\":%d,"
    "\"data_bytes_fault\":%lu,\"data_bytes_prefetch\":%lu,\"zstd\":%d,\"hedges\":%lu,\"hedge_wins\":%lu,\"prefetch_wait_timeouts\":%lu,\"prefetch_wait_max_ms\":%.1f,"
    "\"rtt_ms\":%.2f,\"prefetch_streams\":%d,\"prefetch_restarts\":%lu,\"fault_stall_retries\":%lu,\"fault_out_of_order\":%lu,\"source_index\":%d,\"fail_page\":%lu,\"fail_in_ws\":%d,\"error\":\"%s\"}\n",
    n_faults, n_hits, n_remote, n_waits, n_inst_zero, n_inst_data, n_eexist, nrng, pf_pages, pf_cached_pages, pf_ms, pf_finished,
    fconn.rx, pconn.rx, fconn.zero_bytes + pconn.zero_bytes, p50, p99, mx, t_uffd, t_first_fault, t_last_fault, window_pg, src_down,
    fconn.data_bytes, pconn.data_bytes, (int)(g_rf >> 1), n_hedges, n_hedge_wins, n_wait_timeouts, wait_max, g_rtt_ms > 1e8 ? 0 : g_rtt_ms, npf, pf_restarts, n_stall_retries, n_ooo, g_src, fail_page, fail_in_ws, err_msg);
  fclose(f);
}
static void on_term(int s) { stop = 1; }
static int cmd_uffd(int argc, char **argv) {
  t_start = now_ms();
  const char *host = arg(argc, argv, "--host", "::1"), *port = arg(argc, argv, "--port", "7171"), *token = tok(argc, argv), *obj = arg(argc, argv, "--object", "");
  const char *sockp = arg(argc, argv, "--sock", "uffd.sock"), *ws = arg(argc, argv, "--ws", 0), *recp = arg(argc, argv, "--record", 0);
  stats_path = arg(argc, argv, "--stats", 0); window_pg = atol(arg(argc, argv, "--window", "16")); int gap = atoi(arg(argc, argv, "--gap", "2")); wait_ms = atol(arg(argc, argv, "--wait-ms", "25")); hedge_ms = atoi(arg(argc, argv, "--hedge-ms", "40"));
  struct sigaction sa = {0}; sa.sa_handler = on_term; sigaction(SIGTERM, &sa, 0); sigaction(SIGINT, &sa, 0); signal(SIGPIPE, SIG_IGN);
  int ls = socket(AF_UNIX, SOCK_STREAM, 0); struct sockaddr_un un = {0}; un.sun_family = AF_UNIX; strncpy(un.sun_path, sockp, sizeof un.sun_path - 1); unlink(sockp);
  if (bind(ls, (struct sockaddr *)&un, sizeof un) < 0 || listen(ls, 1) < 0) die("uffd socket");
  if (conn_open(&fconn, host, port, token, obj)) {   // source unreachable: go on with what the local cache holds
    char cp[1024]; struct stat cst; snprintf(cp, sizeof cp, "%s/mem.cache", arg(argc, argv, "--cache", "."));
    if (stat(cp, &cst) || !cst.st_size) die("connect to page server (and no local cache)");
    fconn.size = cst.st_size; fconn.fd = -1; fconn.host = host; fconn.port = port; fconn.token = token; fconn.obj = obj; src_down = 1;
  }
  if (cache_open(&mem, arg(argc, argv, "--cache", "."), "mem", fconn.size)) die("cache");
  pending = calloc(mem.npages, 1); lat = malloc(sizeof(double) * (1 << 20));
  if (recp) rec = fopen(recp, "w");
  pthread_t pt[16]; int have_pf = 0;
  if (ws) {   // recorded working set: u64 file offsets -> sorted ranges, fetched in one pipelined stream, installed as they land
    FILE *f = fopen(ws, "r"); if (f) {
      fseek(f, 0, SEEK_END); long n = ftell(f) / 8; fseek(f, 0, SEEK_SET); uint64_t *o = malloc(8 * (n + 1)); n = fread(o, 8, n, f); fclose(f);
      // keep the recorded fault order between segments of SEG faults (what the guest needs first arrives first), sort and
      // coalesce inside a segment (fewer, longer ranges)
      long SEG = atol(arg(argc, argv, "--seg", "8192")); uint8_t *seen = calloc(mem.npages + 1, 1); rng = malloc(sizeof(*rng) * (n + 1));
      for (long s0 = 0; s0 < n; s0 += SEG) {
        long m = MIN(SEG, n - s0); int first = nrng; qsort(o + s0, m, 8, cmpu64);
        for (long i = s0; i < s0 + m; i++) {
          uint64_t off = o[i] & ~(PG - 1); if (off >= mem.npages * PG || seen[off / PG]) continue;
          seen[off / PG] = 1;
          if (nrng > first && off < rng[nrng - 1].off + rng[nrng - 1].len) continue;
          if (nrng > first && off <= rng[nrng - 1].off + rng[nrng - 1].len + gap * PG && rng[nrng - 1].len < (1u << 20)) {
            for (uint64_t p = (rng[nrng - 1].off + rng[nrng - 1].len) / PG; p <= off / PG; p++) seen[p] = 1;
            rng[nrng - 1].len = off + PG - rng[nrng - 1].off;
          } else { rng[nrng].off = off; rng[nrng].len = PG; rng[nrng].fetch = 0; rng[nrng].done = 0; nrng++; }
        }
      }
      inws = seen; rngidx = calloc(mem.npages + 1, 4);
      for (int i = 0; i < nrng; i++) for (uint64_t p = rng[i].off / PG; p < (rng[i].off + rng[i].len) / PG; p++) rngidx[p] = i;
      for (int i = 0; i < nrng; i++) for (uint64_t p = rng[i].off / PG; p < (rng[i].off + rng[i].len) / PG; p++) { pf_pages++; if (!mem.map[p]) { rng[i].fetch = 1; } else pf_cached_pages++; }
      for (int i = 0; i < nrng; i++) if (rng[i].fetch) for (uint64_t p = rng[i].off / PG; p < (rng[i].off + rng[i].len) / PG; p++) pending[p] = 1;
      pconn.host = host; pconn.port = port; pconn.token = token; pconn.obj = obj; pconn.fd = -1;
      if (nrng && src_down) { for (int i = 0; i < nrng; i++) rng[i].fetch = 0; memset(pending, 0, mem.npages); }   // no source: install what is cached, fetch nothing
      if (nrng) {
        npf = atoi(arg(argc, argv, "--streams", "8")); int per = getenv("MESH_STREAM_MIN") ? atoi(getenv("MESH_STREAM_MIN")) : 2048; if (npf > 16) npf = 16; if (npf > nrng / per) npf = nrng / per; if (npf < 1) npf = 1;   // one stream below 2048 ranges (true, node), up to 8 above (tsc: 17,000 ranges). Measured: at 2 ms 8 streams made node slower and more variable (224-260 -> 300-530 ms); at 11 ms they gained 20-30 ms on node and halved tsc
        pf_alive = npf; pf_t0 = now_ms(); have_pf = 1;
        for (int k = 0; k < npf; k++) pthread_create(&pt[k], 0, prefetch_main, (void *)(intptr_t)k);
      }
    }
  }
  if (!have_pf) pf_finished = 1;
  // Firecracker connects on /snapshot/load and sends the guest memory layout as JSON with the userfaultfd as SCM_RIGHTS
  int cs = -1; while (!stop && cs < 0) { struct pollfd pf = {ls, POLLIN, 0}; if (poll(&pf, 1, 50) > 0) cs = accept(ls, 0, 0); }
  if (cs < 0) { write_stats(); return 0; }
  char buf[8192] = {0}, cbuf[CMSG_SPACE(sizeof(int))]; struct iovec iov = {buf, sizeof buf - 1}; struct msghdr mh = {0};
  mh.msg_iov = &iov; mh.msg_iovlen = 1; mh.msg_control = cbuf; mh.msg_controllen = sizeof cbuf;
  if (recvmsg(cs, &mh, 0) <= 0) die("recvmsg from firecracker");
  int ufd = -1; for (struct cmsghdr *cm = CMSG_FIRSTHDR(&mh); cm; cm = CMSG_NXTHDR(&mh, cm)) if (cm->cmsg_level == SOL_SOCKET && cm->cmsg_type == SCM_RIGHTS) memcpy(&ufd, CMSG_DATA(cm), sizeof(int));
  if (ufd < 0) { fprintf(stderr, "mesh uffd: no fd from firecracker: %s\n", buf); return 2; }
  for (char *p = buf; (p = strstr(p, "base_host_virt_addr")) && nregs < 16; nregs++) {
    char *q; regs[nregs].base = strtoull(strchr(p, ':') + 1, 0, 10);
    q = strstr(p, "\"size\""); regs[nregs].size = strtoull(strchr(q, ':') + 1, 0, 10);
    q = strstr(p, "\"offset\""); regs[nregs].offset = strtoull(strchr(q, ':') + 1, 0, 10); p = q;
  }
  pthread_mutex_lock(&mu); uffd = ufd; t_uffd = now_ms() - t_start;
  for (int i = 0; i < nrng; i++) if (rng[i].done) install(rng[i].off, rng[i].len);   // working-set pages that landed (or were cached) before the VM existed
  pthread_mutex_unlock(&mu);
  int rc = 0;
  while (!stop) {
    struct pollfd pf = {uffd, POLLIN, 0}; int pr = poll(&pf, 1, 20); if (pr <= 0) continue;
    if (pf.revents & (POLLERR | POLLHUP)) break;
    struct uffd_msg msg; ssize_t n = read(uffd, &msg, sizeof msg); if (n < 0 && (errno == EAGAIN || errno == EINTR)) continue; if (n != sizeof msg) break;
    if (msg.event != UFFD_EVENT_PAGEFAULT) continue;
    uint64_t addr = msg.arg.pagefault.address & ~(PG - 1); struct region *r = 0;
    for (int i = 0; i < nregs; i++) if (addr >= regs[i].base && addr < regs[i].base + regs[i].size) r = &regs[i];
    if (!r) continue;
    uint64_t off = r->offset + (addr - r->base), pg = off / PG; n_faults++; double tf = now_ms(); if (!t_first_fault) t_first_fault = tf - t_start; t_last_fault = tf - t_start;
    if (rec) { fwrite(&off, 8, 1, rec); }
    // a page the stream will bring: wait for it only when it is due sooner than a fetch of our own would take (2 round trips of
    // margin); position in the stream x measured time per range = when it is due
    int far = 0;
    if (pending[pg] && rngidx) { long d = (long)rngidx[pg] - ndone; double per = ndone > 16 ? (now_ms() - pf_t0) / ndone : 0; far = ndone > 16 ? d * per > 2 * (g_rtt_ms + 1) : d > 512; }
    if (far) n_ooo++;
    else if (pending[pg]) {   // already asked for in the prefetch stream: wait for it, but not long (then fetch it out of order)
      long wm = wait_ms;   // it is due within 2 round trips: wait for it up to --wait-ms (a shorter cap, 4 round trips, was measured: 7-70 give-ups per node run and 396-530 ms instead of 214-260)
      n_waits++; struct timespec dl; clock_gettime(CLOCK_REALTIME, &dl); dl.tv_nsec += wm * 1000000L; dl.tv_sec += dl.tv_nsec / 1000000000L; dl.tv_nsec %= 1000000000L;
      pthread_mutex_lock(&mu); while (pending[pg] && !pf_failed && !pf_finished) if (pthread_cond_timedwait(&cv, &mu, &dl)) break; pthread_mutex_unlock(&mu);
      double w = now_ms() - tf; if (w > wait_max) wait_max = w; if (!mem.map[pg]) n_wait_timeouts++;
    }
    double tq = now_ms();
    if (mem.map[pg]) { n_hits++; pthread_mutex_lock(&mu); install_page(off, mem.map[pg], addr); pthread_mutex_unlock(&mu); continue; }
    uint64_t w = window_pg * PG, s = off - (off % w), e = MIN(s + w, mem.npages * PG); int ok = 0;
    static const int patience[] = {150, 400, 1000, 5000};   // ms without a byte before this fetch moves to a new connection
    for (int attempt = 0; attempt < 4 && !ok && !stop; attempt++) {
      if (attempt && fconn.fd >= 0) n_stall_retries++;
      if (fconn.fd >= 0) set_rcvtimeo(fconn.fd, patience[attempt]);
      if (fconn.fd >= 0 && !conn_send(&fconn, s, e - s, g_rf)) {
        struct pollfd hp = {fconn.fd, POLLIN, 0};
        if (hedge_ms > 0 && poll(&hp, 1, hedge_ms) == 0) {   // nothing back yet: a lone lost segment costs TCP 200+ ms (tail loss probe); ask again on a fresh connection, first answer wins
          conn_t h2; n_hedges++;
          if (!conn_open(&h2, host, port, token, obj)) {
            struct pollfd two[2] = {{fconn.fd, POLLIN, 0}, {h2.fd, POLLIN, 0}};
            if (!conn_send(&h2, s, e - s, g_rf) && poll(two, 2, 5000) > 0 && !(two[0].revents & POLLIN) && (two[1].revents & POLLIN)) { close(fconn.fd); fconn.fd = h2.fd; n_hedge_wins++; }
            else close(h2.fd);
          }
        }
        if (!conn_recv(&fconn, mem.data + s, e - s, mem.map + s / PG, 1)) { ok = 1; break; }
      }
      if (fconn.fd >= 0) close(fconn.fd); fconn.fd = -1;
      conn_t c2 = fconn; if (!conn_open(&c2, host, port, token, obj)) fconn.fd = c2.fd; else usleep(100000);
    }
    if (!ok) { err_msg = "page server lost: a page this clone needs is not in the local cache"; fail_page = pg; fail_in_ws = inws ? inws[pg] : -1; rc = 3; break; }
    n_remote++; if (nlat < (1 << 20)) lat[nlat++] = now_ms() - tq;
    pthread_mutex_lock(&mu); install(s, e - s); pthread_mutex_unlock(&mu);
  }
  if (rec) fclose(rec);
  write_stats(); return rc;
}

// ------------------------------------------------------------------ lazy disk (FUSE)
#ifdef HAVE_FUSE
static cache_t dsk; static conn_t dconn; static uint64_t dwin = 64; static uint64_t *dstat; static pthread_mutex_t dmu = PTHREAD_MUTEX_INITIALIZER;
static const char *dhost, *dport, *dtoken, *dobj;
static int d_getattr(const char *path, struct stat *st, struct fuse_file_info *fi) {
  memset(st, 0, sizeof *st);
  if (!strcmp(path, "/")) { st->st_mode = S_IFDIR | 0755; st->st_nlink = 2; return 0; }
  if (!strcmp(path, "/rootfs.ext4")) { st->st_mode = S_IFREG | 0444; st->st_nlink = 1; st->st_size = dsk.size; st->st_uid = getuid(); st->st_gid = getgid(); return 0; }
  return -ENOENT;
}
static int d_open(const char *path, struct fuse_file_info *fi) { if (strcmp(path, "/rootfs.ext4")) return -ENOENT; if ((fi->flags & O_ACCMODE) != O_RDONLY) return -EROFS; fi->keep_cache = 1; return 0; }
static int d_read(const char *path, char *buf, size_t n, off_t off, struct fuse_file_info *fi) {
  if ((uint64_t)off >= dsk.size) return 0; if (off + n > dsk.size) n = dsk.size - off;
  uint64_t w = dwin * PG;
  pthread_mutex_lock(&dmu); dstat[0]++; dstat[1] += n;
  for (uint64_t p = off / PG; p <= (off + n - 1) / PG; p++) {
    if (dsk.map[p]) continue;
    uint64_t s = (p * PG) - ((p * PG) % w), e = MIN(s + w, dsk.npages * PG), len = MIN(e, dsk.size) - s; int ok = 0; uint64_t rx0 = dconn.rx;
    for (int attempt = 0; attempt < 3 && !ok; attempt++) {
      if (dconn.fd >= 0 && !conn_send(&dconn, s, len, g_rf) && !conn_recv(&dconn, dsk.data + s, len, dsk.map + s / PG, 1)) { ok = 1; break; }
      if (dconn.fd >= 0) close(dconn.fd); dconn.fd = -1; usleep(100000);
      conn_t c2 = dconn; if (!conn_open(&c2, dhost, dport, dtoken, dobj)) dconn.fd = c2.fd;
    }
    if (!ok) { pthread_mutex_unlock(&dmu); return -EIO; }
    dstat[2]++; dstat[3] += dconn.rx - rx0; dstat[4] += len;
  }
  pthread_mutex_unlock(&dmu);
  memcpy(buf, dsk.data + off, n); return n;
}
static const struct fuse_operations d_ops = {.getattr = d_getattr, .open = d_open, .read = d_read};
static int cmd_disk(int argc, char **argv) {
  dhost = arg(argc, argv, "--host", "::1"); dport = arg(argc, argv, "--port", "7171"); dtoken = tok(argc, argv); dobj = arg(argc, argv, "--object", "");
  dwin = atol(arg(argc, argv, "--window", "64")); const char *cdir = arg(argc, argv, "--cache", "."); signal(SIGPIPE, SIG_IGN);
  if (conn_open(&dconn, dhost, dport, dtoken, dobj)) die("connect to page server");
  if (cache_open(&dsk, cdir, "disk", dconn.size)) die("cache");
  char p[1024]; snprintf(p, sizeof p, "%s/disk.stats", cdir); int f = open(p, O_RDWR | O_CREAT, 0644); if (ftruncate(f, 64) < 0) die("stats");
  dstat = mmap(0, 64, PROT_READ | PROT_WRITE, MAP_SHARED, f, 0);   // u64: reads, read_bytes, remote_fetches, rx_bytes, fetched_logical_bytes
  char *fargv[] = {"mesh-disk", "-f", "-s", "-o", "ro,fsname=keelmesh", (char *)arg(argc, argv, "--mount", "mnt"), 0};
  return fuse_main(6, fargv, &d_ops, 0);
}
#endif

// ------------------------------------------------------------------ census
static int cmd_stat(int argc, char **argv) {
  int f = open(argv[2], O_RDONLY); struct stat st; if (f < 0 || fstat(f, &st)) die("open"); uint64_t np = st.st_size / PG;
  uint8_t *m = mmap(0, st.st_size, PROT_READ, MAP_SHARED, f, 0); uint64_t cap = 1; while (cap < np * 2) cap <<= 1; uint64_t *tab = calloc(cap, 8), zero = 0, dup = 0, uniq = 0;
  for (uint64_t i = 0; i < np; i++) {
    const uint64_t *w = (const uint64_t *)(m + i * PG); if (is_zero((const uint8_t *)w, PG)) { zero++; continue; }
    uint64_t h = 0x9E3779B97F4A7C15ULL; for (int k = 0; k < 512; k++) { h ^= w[k]; h *= 0xff51afd7ed558ccdULL; h ^= h >> 32; } if (!h) h = 1;
    uint64_t s = h & (cap - 1); while (tab[s] && tab[s] != h) s = (s + 1) & (cap - 1);
    if (tab[s]) dup++; else { tab[s] = h; uniq++; }
  }
  printf("{\"pages\":%lu,\"zero\":%lu,\"unique_nonzero\":%lu,\"duplicate_nonzero\":%lu,\"zero_pct\":%.1f,\"dup_pct_of_nonzero\":%.2f}\n", np, zero, uniq, dup, 100.0 * zero / np, 100.0 * dup / (uniq + dup + 1e-9));
  return 0;
}

int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: mesh serve|uffd|disk|fetch|prefetch|get|stat ...\n"); return 2; }
  if (getenv("MESH_Z") && !strcmp(getenv("MESH_Z"), "0")) g_rf = 0;
  if (!strcmp(argv[1], "prefetch")) return cmd_prefetch(argc, argv);
  if (!strcmp(argv[1], "serve")) return cmd_serve(argc, argv);
  if (!strcmp(argv[1], "uffd")) return cmd_uffd(argc, argv);
  if (!strcmp(argv[1], "fetch")) return cmd_fetch(argc, argv);
  if (!strcmp(argv[1], "get")) return cmd_get(argc, argv);
  if (!strcmp(argv[1], "stat") && argc > 2) return cmd_stat(argc, argv);
#ifdef HAVE_FUSE
  if (!strcmp(argv[1], "disk")) return cmd_disk(argc, argv);
#endif
  fprintf(stderr, "mesh: unknown command %s\n", argv[1]); return 2;
}
