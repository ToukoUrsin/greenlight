//! keel-front: a Rust front for keeld (memo/keeld.py). Speaks the README Exec API on the same port contract as memo/front.py.
//! 1. memo hits served from keeld's own store (/var/keel/memo.jsonl + /var/keel/blobs), read set checked against the session
//! 2. content store PUT/GET /blob (same on-disk layout as keeld)
//! 3. in-flight dedupe of identical (base state, cmd) calls
//! 4. read-only small tools answered natively (native.rs)
//! 5. everything else proxied to keeld unchanged, session affinity = sha256(session) mod N (same as memo/front.py)
mod native;
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::{body::Incoming, Method, Request, Response};
use hyper_util::client::legacy::{connect::HttpConnector, Client};
use hyper_util::rt::{TokioExecutor, TokioIo};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

type Cl = Client<HttpConnector, Full<Bytes>>;
type Resp = Response<Full<Bytes>>;

struct Entry { id: String, reads: Vec<(u8, String, String)>, out: String, err: String, exit: i64, ms: f64, cpu_s: f64, session: String, normalized: bool, fast: std::sync::OnceLock<Fast> }
/// Per entry, computed once: does its read set hold on the immutable base tree? Then a session (= base + its overlay upper dir)
/// only needs the reads re-checked that the upper dir can affect, instead of every read (thousands for grep -r / find).
struct Fast { base_ok: bool, tmp: bool, ws: Vec<(String, usize)>, other: Vec<usize> }
extern "C" { fn lgetxattr(path: *const std::os::raw::c_char, name: *const std::os::raw::c_char, value: *mut std::os::raw::c_void, size: usize) -> isize; }
/// A hash may be cached under (inode, size, mtime, ctime) only when the last change is clearly in the past: kernel timestamps
/// are coarse (a tick of some ms), so a second change inside the same tick would leave the key unchanged ("racy git" problem).
fn settled(md: &std::fs::Metadata) -> bool {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as i64).unwrap_or(0);
    let last = (md.mtime() * 1_000_000_000 + md.mtime_nsec()).max(md.ctime() * 1_000_000_000 + md.ctime_nsec());
    now - last > 2_000_000_000
}
fn has_xattr(p: &Path, name: &str) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let (c, n) = match (std::ffi::CString::new(p.as_os_str().as_bytes()), std::ffi::CString::new(name)) { (Ok(c), Ok(n)) => (c, n), _ => return true };
    unsafe { lgetxattr(c.as_ptr(), n.as_ptr(), std::ptr::null_mut(), 0) >= 0 }
}
/// every path in a session's overlay upper dir: (path relative to the workspace, whole subtree affected?). None = too many / unreadable.
fn upper_changes(upper: &Path) -> Option<Vec<(String, bool)>> {
    fn special(p: &Path) -> bool { ["trusted.overlay.opaque", "trusted.overlay.redirect", "user.overlay.opaque", "user.overlay.redirect"].iter().any(|x| has_xattr(p, x)) }
    fn rec(dir: &Path, rel: &str, out: &mut Vec<(String, bool)>) -> Option<()> {
        for ent in std::fs::read_dir(dir).ok()? {
            let ent = ent.ok()?;
            let name = ent.file_name().into_string().ok()?;
            let r = if rel.is_empty() { name } else { format!("{}/{}", rel, name) };
            if out.len() >= 2000 { return None; }
            if ent.file_type().ok()?.is_dir() {
                let sp = special(&ent.path());
                out.push((r.clone(), sp));
                rec(&ent.path(), &r, out)?;
            } else { out.push((r, true)); } // file, symlink or whiteout: it and anything that was below it
        }
        Some(())
    }
    if special(upper) { return None; }
    let mut out = vec![(String::new(), false)]; // the workspace root listing itself
    rec(upper, "", &mut out)?;
    Some(out)
}
#[derive(Default)]
struct SessState { applied: Option<String> }
struct Sess { lock: tokio::sync::RwLock<SessState> }
#[derive(Default)]
struct Stats { calls: AtomicU64, native: AtomicU64, memo: AtomicU64, dedupe: AtomicU64, proxied: AtomicU64, dedupe_unshareable: AtomicU64,
               saved_ms: AtomicU64, synced: AtomicU64, saved_cpu_ms: AtomicU64, blobs_put: AtomicU64, bytes_in: AtomicU64, memo_checks: AtomicU64, memo_miss: AtomicU64, memo_fast: AtomicU64 }
type Shared = Option<Option<Bytes>>;
struct App {
    token_bearer: String, token_q: String, backends: Vec<String>, local: Option<usize>, root: PathBuf, base: PathBuf, ws: String,
    f_native: bool, f_memo: bool, f_dedupe: bool, f_sync: bool, f_fast: bool, collate_ok: bool,
    client: Cl,
    sessions: Mutex<HashMap<String, Arc<Sess>>>,
    memo: RwLock<HashMap<(String, String), Vec<Arc<Entry>>>>,
    memo_n: AtomicU64,
    shacache: RwLock<HashMap<(u64, u64, i64, i64, i64), Arc<str>>>,
    blobcache: RwLock<HashMap<String, Arc<String>>>,
    inflight: Mutex<HashMap<(String, String), tokio::sync::watch::Receiver<Shared>>>,
    st: Stats,
    lat_us: Mutex<Vec<u32>>,
    started: Instant,
}

fn sha_hex(b: &[u8]) -> String { let d = Sha256::digest(b); let mut s = String::with_capacity(64); for x in d { s.push_str(&format!("{:02x}", x)); } s }
fn env(k: &str, d: &str) -> String { std::env::var(k).unwrap_or_else(|_| d.to_string()) }
fn reply(code: u16, body: Bytes, ctype: &str) -> Resp {
    Response::builder().status(code).header("content-type", ctype).header("access-control-allow-origin", "*").body(Full::new(body)).unwrap()
}
fn rjson(code: u16, v: Value) -> Resp { reply(code, Bytes::from(serde_json::to_vec(&v).unwrap()), "application/json") }

impl App {
    fn pick(&self, sid: &str) -> usize {
        let d = Sha256::digest(sid.as_bytes()); let n = self.backends.len() as u64;
        let mut r = 0u64; for b in d { r = (r * 256 + b as u64) % n; } r as usize
    }
    fn blob_path(&self, h: &str) -> PathBuf { self.root.join("blobs").join(&h[..2]).join(h) }
    fn sess(&self, sid: &str) -> Arc<Sess> {
        let mut m = self.sessions.lock().unwrap();
        m.entry(sid.to_string()).or_insert_with(|| Arc::new(Sess { lock: tokio::sync::RwLock::new(SessState::default()) })).clone()
    }
    async fn call(&self, b: usize, method: Method, path: &str, body: Bytes, is_json: bool) -> (u16, Bytes, String) {
        let uri = format!("{}{}", self.backends[b], path);
        let mut rb = Request::builder().method(method).uri(uri).header("authorization", &self.token_bearer);
        if is_json { rb = rb.header("content-type", "application/json"); }
        let req = match rb.body(Full::new(body)) { Ok(r) => r, Err(e) => return (502, Bytes::from(json!({"error": e.to_string()}).to_string()), "application/json".into()) };
        match self.client.request(req).await {
            Ok(resp) => {
                let st = resp.status().as_u16();
                let ct = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("application/json").to_string();
                match resp.into_body().collect().await { Ok(c) => (st, c.to_bytes(), ct), Err(e) => (502, Bytes::from(json!({"error": e.to_string()}).to_string()), "application/json".into()) }
            }
            Err(e) => (502, Bytes::from(json!({"error": format!("backend {}: {}", b, e)}).to_string()), "application/json".into()),
        }
    }
    async fn fanout(self: &Arc<Self>, method: Method, path: &str, body: Bytes, is_json: bool, skip: Option<usize>) -> Vec<(usize, u16, Bytes, String)> {
        let mut hs = Vec::new();
        for b in 0..self.backends.len() {
            if Some(b) == skip { continue; }
            let (a, m, p, bd) = (self.clone(), method.clone(), path.to_string(), body.clone());
            hs.push((b, tokio::spawn(async move { a.call(b, m, &p, bd, is_json).await })));
        }
        let mut out = Vec::new();
        for (b, h) in hs { let (st, raw, ct) = h.await.unwrap_or((502, Bytes::new(), String::new())); out.push((b, st, raw, ct)); }
        out
    }
    // ---- observation of a path, same values as keeld.observe() ----
    fn file_sha(&self, p: &Path, md: &std::fs::Metadata) -> Option<Arc<str>> {
        let k = (md.ino(), md.size(), md.mtime() * 1_000_000_000 + md.mtime_nsec(), md.ctime() * 1_000_000_000 + md.ctime_nsec(), 0);
        if let Some(v) = self.shacache.read().unwrap().get(&k) { return Some(v.clone()); }
        let v: Arc<str> = Arc::from(sha_hex(&std::fs::read(p).ok()?));
        if settled(md) { self.shacache.write().unwrap().insert(k, v.clone()); }
        Some(v)
    }
    fn observe(&self, real: &Path, kind: u8) -> String {
        let errv = |e: std::io::Error| -> String {
            match e.raw_os_error() { Some(2) | Some(20) => "-".into(), Some(13) => "!perm".into(), Some(n) => format!("!{}", n), None => "!?".into() }
        };
        if kind == b'D' {
            let md = match std::fs::metadata(real) { Ok(m) => m, Err(e) => return errv(e) };
            let k = (md.ino(), 0, md.mtime() * 1_000_000_000 + md.mtime_nsec(), md.ctime() * 1_000_000_000 + md.ctime_nsec(), 1);
            if let Some(v) = self.shacache.read().unwrap().get(&k) { return format!("D{}", v); }
            let rd = match std::fs::read_dir(real) { Ok(r) => r, Err(e) => return errv(e) };
            let mut names: Vec<Vec<u8>> = Vec::new();
            for e in rd { match e { Ok(e) => names.push(std::os::unix::ffi::OsStringExt::into_vec(e.file_name())), Err(e) => return errv(e) } }
            if names.iter().any(|n| std::str::from_utf8(n).is_err()) { return "!nonutf8".into(); } // python sorts str; never equal -> miss -> proxied
            names.sort();
            let v: Arc<str> = Arc::from(sha_hex(&names.join(&0u8)));
            if settled(&md) { self.shacache.write().unwrap().insert(k, v.clone()); }
            return format!("D{}", v);
        }
        let md = match if kind == b'l' { std::fs::symlink_metadata(real) } else { std::fs::metadata(real) } { Ok(m) => m, Err(e) => return errv(e) };
        let ft = md.file_type();
        if ft.is_symlink() { return match std::fs::read_link(real) { Ok(t) => format!("L{}", t.to_string_lossy()), Err(e) => errv(e) }; }
        if ft.is_dir() { return "d".into(); }
        if ft.is_file() { return match self.file_sha(real, &md) { Some(h) => format!("f{}", h), None => "!read".into() }; }
        format!("o{:o}", md.mode() & 0o170000)
    }
    fn value(&self, view: &native::View, path: &str, kind: u8) -> String {
        if path == self.ws { return self.observe(&view.root, kind); }
        if let Some(rel) = path.strip_prefix(&self.ws).and_then(|r| r.strip_prefix('/')) { return self.observe(&view.root.join(rel), kind); }
        self.observe(Path::new(path), kind)
    }
    fn blob_text(&self, h: &str) -> Option<Arc<String>> {
        if let Some(v) = self.blobcache.read().unwrap().get(h) { return Some(v.clone()); }
        let raw = std::fs::read(self.blob_path(h)).ok()?;
        let s = Arc::new(String::from_utf8(raw).ok()?); // keeld decodes with 'replace'; non-UTF-8 output is left to keeld
        let mut c = self.blobcache.write().unwrap();
        if c.len() > 20000 { c.clear(); }
        if s.len() < 4 << 20 { c.insert(h.to_string(), s.clone()); }
        Some(s)
    }
    fn memo_lookup(&self, cmd: &str, cwd: &str, view: &native::View, t0: Instant) -> Option<Value> {
        let cands: Vec<Arc<Entry>> = { let m = self.memo.read().unwrap(); m.get(&(cmd.to_string(), cwd.to_string()))?.iter().rev().take(16).cloned().collect() };
        self.st.memo_checks.fetch_add(1, Relaxed);
        let mut changes: Option<Option<Vec<(String, bool)>>> = None; // this session's upper dir, walked at most once per lookup
        'next: for e in cands {
            let f = e.fast.get_or_init(|| {
                let (mut ws, mut other, mut tmp, mut base_ok) = (Vec::new(), Vec::new(), false, true);
                let base_view = native::View { root: self.base.clone(), tmp: None };
                for (i, (k, p, v)) in e.reads.iter().enumerate() {
                    if p == "/tmp" || p.starts_with("/tmp/") { tmp = true; }
                    else if p == &self.ws { ws.push((String::new(), i)); if &self.value(&base_view, p, *k) != v { base_ok = false; } }
                    else if let Some(rel) = p.strip_prefix(&self.ws).and_then(|r| r.strip_prefix('/')) { ws.push((rel.to_string(), i)); if base_ok && &self.value(&base_view, p, *k) != v { base_ok = false; } }
                    else { other.push(i); }
                }
                ws.sort();
                Fast { base_ok, tmp, ws, other }
            });
            // sessions have a private /tmp the front does not model: an entry that read /tmp is keeld's to judge
            if f.tmp { continue 'next; }
            let mut done = false;
            if f.base_ok && self.f_fast {
                let chk = |i: usize| { let (k, p, v) = &e.reads[i]; &self.value(view, p, *k) == v };
                if view.root == self.base {
                    for &i in &f.other { if !chk(i) { continue 'next; } }
                    done = true;
                } else if let Some(upper) = view.root.parent().map(|d| d.join("upper")) {
                    let ch = changes.get_or_insert_with(|| upper_changes(&upper));
                    if let Some(ch) = ch {
                        for &i in &f.other { if !chk(i) { continue 'next; } }
                        for (rel, subtree) in ch.iter() {
                            let a = f.ws.partition_point(|x| x.0.as_str() < rel.as_str());
                            for x in &f.ws[a..] { if x.0 != *rel { break; } if !chk(x.1) { continue 'next; } }
                            if *subtree {
                                let pre = format!("{}/", rel);
                                let b = f.ws.partition_point(|x| x.0.as_str() < pre.as_str());
                                for x in &f.ws[b..] { if !x.0.starts_with(&pre) { break; } if !chk(x.1) { continue 'next; } }
                            }
                        }
                        done = true;
                        self.st.memo_fast.fetch_add(1, Relaxed);
                    }
                }
            }
            if !done { for (k, p, v) in &e.reads { if &self.value(view, p, *k) != v { continue 'next; } } }
            let (out, err) = (self.blob_text(&e.out)?, self.blob_text(&e.err)?);
            let ms = t0.elapsed().as_secs_f64() * 1000.0;
            self.st.saved_ms.fetch_add((e.ms - ms).max(0.0) as u64, Relaxed);
            self.st.saved_cpu_ms.fetch_add((e.cpu_s * 1000.0) as u64, Relaxed);
            return Some(json!({"exit": e.exit, "stdout": &**out, "stderr": &**err, "ms": (ms * 1000.0).round() / 1000.0, "how": "memo",
                "detail": {"entry": e.id, "equal_after_normalize": e.normalized, "from_session": e.session, "reads_checked": e.reads.len(),
                           "check_ms": (ms * 1000.0).round() / 1000.0, "orig_ms": (e.ms * 10.0).round() / 10.0, "replayed_writes": 0, "front": true}}));
        }
        self.st.memo_miss.fetch_add(1, Relaxed);
        None
    }
    fn view_for(&self, sid: &str, st: &SessState, delta: &str) -> Option<native::View> {
        let sdir = self.root.join("sessions").join(sid);
        match &st.applied {
            Some(d) if d == delta => { let m = sdir.join("merged"); if m.is_dir() { Some(native::View { root: m, tmp: Some(sdir.join("tmp")) }) } else { None } }
            None if delta == "{}" && !sdir.exists() => Some(native::View { root: self.base.clone(), tmp: None }),
            _ => None,
        }
    }
    fn lat(&self, t0: Instant) { let mut l = self.lat_us.lock().unwrap(); if l.len() >= 200_000 { l.clear(); } l.push(t0.elapsed().as_micros() as u32); }
}

fn delta_canon(v: Option<&Value>) -> Option<String> {
    match v {
        None | Some(Value::Null) => Some("{}".into()),
        Some(Value::Object(m)) => {
            let mut bt: BTreeMap<&str, Option<&str>> = BTreeMap::new();
            for (k, v) in m { match v { Value::Null => { bt.insert(k, None); } Value::String(s) => { bt.insert(k, Some(s)); } _ => return None } }
            serde_json::to_string(&bt).ok()
        }
        _ => None,
    }
}
/// Commands whose output depends on the clock, on file times / link counts / inode data, on the pid or on the machine: a memo
/// entry (a read set of CONTENTS) cannot prove them fresh, and a shared run would hand one caller another caller's time. keeld's
/// memo did serve 'date; find . -mmin -40' 13 minutes stale (13:13 UTC probe). The front never answers these from the memo and
/// never dedupes them: they go to keeld unchanged. Conservative by design (a false match only costs a proxied call). Same for
/// anything that looks like a write (sed -i, rm, cp, > file ...).
fn clock_cmd(cmd: &str) -> bool {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(concat!(
        r"(?:^|[;&|(`{\n]|\b(?:xargs|env|sudo|exec|command|then|do|else)\s)\s*(?:\S+/)?(?:date|uptime|stat|time|ps|top|df|du|free|who|last|mktemp|uuidgen|shuf|hostname|uname)\b",
        r"|\bxargs\b[^|;&]*\s(?:stat|date)\b|-exec(?:dir)?\s+(?:\S+/)?(?:stat|date)\b",
        r"|\$(?:RANDOM|\$|SECONDS|EPOCH\w*|BASHPID|PPID|SRANDOM|\{RANDOM|\{SECONDS|\{EPOCH)|/proc/|/sys/|/dev/u?random",
        r"|\s-[mca](?:min|time)\b|\s-newer\w*\b|\s-(?:used|links|inum|ls|fls)\b|--time-style|%[TtAaCc]",
        r"|\bls\s+(?:[^|;&]*\s)?-[A-Za-z0-9]*[ltcusSi]",
        // commands that write: keeld calls a memo entry write-free when the bytes end up the same (sed -i that changes nothing),
        // but a real run still moves the file's mtime/inode, which a later find -newer or ls -l in the session would show
        r"|\bsed\s[^|;&]*-i|\b(?:tee|rm|mv|cp|mkdir|rmdir|touch|ln|chmod|chown|truncate|dd|patch|install)\s",
        r"|\bgit\s+(?:-C\s+\S+\s+)?(?:checkout|stash|apply|reset|restore|add|commit|clean|rm|mv|merge|rebase|pull|fetch|clone|init)\b|(?:^|[^0-9&>=-])>>?\s*(?:[^&\s>/]|/[^d]|/d[^e])")).unwrap()).is_match(cmd)
}
fn valid_sid(s: &str) -> bool { !s.is_empty() && s.len() <= 64 && s != "." && s != ".." && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b)) }

fn memo_loader(app: Arc<App>) {
    let path = app.root.join("memo.jsonl");
    let mut off: u64 = 0;
    let mut carry: Vec<u8> = Vec::new();
    loop {
        if let Ok(md) = std::fs::metadata(&path) {
            if md.len() < off { off = 0; carry.clear(); app.memo.write().unwrap().clear(); app.memo_n.store(0, Relaxed); }
            if md.len() > off {
                use std::io::{Read, Seek, SeekFrom};
                if let Ok(mut f) = std::fs::File::open(&path) {
                    let mut buf = Vec::new();
                    if f.seek(SeekFrom::Start(off)).is_ok() && f.read_to_end(&mut buf).is_ok() {
                        off += buf.len() as u64; carry.extend_from_slice(&buf);
                        while let Some(pos) = carry.iter().position(|b| *b == b'\n') {
                            let line: Vec<u8> = carry.drain(..=pos).collect();
                            let v: Value = match serde_json::from_slice(&line) { Ok(v) => v, Err(_) => continue };
                            // entries that replay workspace writes need keeld (it must rescan its manifest): left to keeld
                            if v["writes"].as_array().map(|a| !a.is_empty()).unwrap_or(true) { continue; }
                            let mut reads = Vec::new(); let mut ok = true;
                            for r in v["reads"].as_array().cloned().unwrap_or_default() {
                                match (r[0].as_str(), r[1].as_str(), r[2].as_str()) { (Some(k), Some(p), Some(val)) if k.len() == 1 => reads.push((k.as_bytes()[0], p.to_string(), val.to_string())), _ => { ok = false; break; } }
                            }
                            let (Some(cmd), Some(out), Some(err), Some(exit)) = (v["cmd"].as_str(), v["out"].as_str(), v["err"].as_str(), v["exit"].as_i64()) else { continue };
                            if !ok || out.len() != 64 || err.len() != 64 { continue; }
                            let e = Arc::new(Entry { fast: std::sync::OnceLock::new(), id: v["id"].as_str().unwrap_or("").into(), reads, out: out.into(), err: err.into(), exit, ms: v["ms"].as_f64().unwrap_or(0.0),
                                cpu_s: v["cpu_s"].as_f64().unwrap_or(0.0), session: v["session"].as_str().unwrap_or("").into(), normalized: v["normalized"].as_bool().unwrap_or(false) });
                            app.memo.write().unwrap().entry((cmd.to_string(), v["cwd"].as_str().unwrap_or(".").to_string())).or_default().push(e);
                            app.memo_n.fetch_add(1, Relaxed);
                        }
                    }
                }
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
}

async fn exec(app: &Arc<App>, path: &str, body: Bytes, t0: Instant) -> Resp {
    let req: Value = match serde_json::from_slice(&body) { Ok(v) => v, Err(_) => return rjson(400, json!({"error": "bad json"})) };
    let sid = req["session"].as_str().unwrap_or("");
    let b = app.pick(sid);
    app.st.calls.fetch_add(1, Relaxed);
    let mode = req.get("mode").and_then(|m| m.as_str()).unwrap_or("auto");
    let cmd = req["cmd"].as_str().unwrap_or("");
    let cwd = match req.get("cwd").and_then(|c| c.as_str()) { None | Some("") => ".", Some(c) => c };
    let fast = Some(b) == app.local && mode == "auto" && valid_sid(sid) && !cmd.is_empty();
    let delta = if fast { delta_canon(req.get("delta")) } else { None };
    if let (true, Some(delta)) = (fast, delta) {
        let sess = app.sess(sid);
        let mut dedupe_key: Option<(String, String)> = None;
        let clock = clock_cmd(cmd);
        for attempt in 0..2 {
            let st = sess.lock.read().await;
            let view = app.view_for(sid, &st, &delta);
            if view.is_none() && attempt == 0 && app.f_sync && ((app.f_native && native::maybe(cmd)) || (app.f_memo && !clock && app.memo.read().unwrap().contains_key(&(cmd.to_string(), cwd.to_string())))) {
                // state not known here (new delta, or a session this front has not seen): have keeld apply the delta WITHOUT running
                // anything (POST /write), then answer from the session's overlay. Falls through to the plain proxy if /write fails.
                drop(st);
                let mut w = sess.lock.write().await;
                let wb = Bytes::from(json!({"session": sid, "delta": req.get("delta").cloned().unwrap_or(json!({}))}).to_string());
                let (code, _, _) = app.call(b, Method::POST, "/write", wb, true).await;
                app.st.synced.fetch_add(1, Relaxed);
                w.applied = if code == 200 { Some(delta.clone()) } else { None };
                if code != 200 { break; }
                continue;
            }
            if let Some(view) = view {
                if app.f_native && native::maybe(cmd) {
                    let wd = if cwd == "." { Some(view.root.clone()) } else { std::fs::canonicalize(view.root.join(cwd.strip_prefix(&app.ws).map(|r| r.trim_start_matches('/')).unwrap_or(cwd))).ok().filter(|p| p.starts_with(&view.root) && !cwd.contains("..")) };
                    if let Some(wd) = wd {
                        let mut ctx = native::Ctx { view: &view, ws: &app.ws, cwd: wd, collate_ok: app.collate_ok };
                        if let Some((o, e, x)) = native::run(cmd, &mut ctx) {
                            app.st.native.fetch_add(1, Relaxed);
                            let ms = t0.elapsed().as_secs_f64() * 1000.0;
                            let r = json!({"exit": x, "stdout": String::from_utf8(o).unwrap(), "stderr": String::from_utf8(e).unwrap(), "ms": (ms * 1000.0).round() / 1000.0, "how": "native", "detail": {"front": true, "machine": b}});
                            app.lat(t0);
                            return rjson(200, r);
                        }
                    }
                }
                if app.f_memo && !clock {
                    if let Some(mut r) = app.memo_lookup(cmd, cwd, &view, t0) {
                        app.st.memo.fetch_add(1, Relaxed);
                        r["detail"]["machine"] = json!(b);
                        app.lat(t0);
                        return rjson(200, r);
                    }
                }
                // a session that is exactly the base: its state is known without looking -> identical calls in flight can share one run
                if app.f_dedupe && !clock && view.tmp.is_none() { dedupe_key = Some((cmd.to_string(), cwd.to_string())); }
            }
            break;
        }
        let mut leader_tx = None;
        if let Some(k) = &dedupe_key {
            let rx = { let mut inf = app.inflight.lock().unwrap();
                match inf.get(k) { Some(rx) => Some(rx.clone()), None => { let (tx, rx) = tokio::sync::watch::channel::<Shared>(None); inf.insert(k.clone(), rx); leader_tx = Some(tx); None } } };
            if let Some(mut rx) = rx {
                let tw = Instant::now();
                let got: Shared = loop { if let Some(v) = rx.borrow().clone() { break Some(v); } if rx.changed().await.is_err() { break None; } };
                if let Some(Some(raw)) = got {
                    if let Ok(mut r) = serde_json::from_slice::<Value>(&raw) {
                        // waiter is still a pure base session (nothing was run in it): the leader's result is its result
                        let st = sess.lock.read().await;
                        if st.applied.is_none() && !app.root.join("sessions").join(sid).exists() {
                            app.st.dedupe.fetch_add(1, Relaxed);
                            let ms = t0.elapsed().as_secs_f64() * 1000.0;
                            app.st.saved_cpu_ms.fetch_add((r["detail"]["cpu_s"].as_f64().unwrap_or(0.0) * 1000.0) as u64, Relaxed);
                            r["how"] = json!("dedupe"); r["ms"] = json!((ms * 100.0).round() / 100.0);
                            r["detail"] = json!({"front": true, "machine": b, "dedupe_wait_ms": tw.elapsed().as_millis() as u64, "leader_how": r["how"].clone()});
                            return rjson(200, r);
                        }
                    }
                } else { app.st.dedupe_unshareable.fetch_add(1, Relaxed); }
            }
        }
        // proxy under the session's write lock; afterwards keeld's applied delta == this delta
        let mut st = sess.lock.write().await;
        let (code, raw, ct) = app.call(b, Method::POST, path, body, true).await;
        st.applied = if code == 200 { Some(delta) } else { None };
        app.st.proxied.fetch_add(1, Relaxed);
        if let Some(tx) = leader_tx {
            let k = dedupe_key.unwrap();
            // shareable only if the run left no trace in the leader's session: empty overlay upper dir and empty private /tmp
            // (one exception: /tmp/node-compile-cache, node's V8 bytecode cache; content-addressed, changes no output)
            let sdir = app.root.join("sessions").join(sid);
            let empty = |p: PathBuf| std::fs::read_dir(p).map(|d| d.filter_map(|e| e.ok()).all(|e| e.file_name() == "node-compile-cache")).unwrap_or(false);
            let exit_ok = serde_json::from_slice::<Value>(&raw).ok().and_then(|v| v["exit"].as_i64()).map(|x| x < 128).unwrap_or(false);
            let share = code == 200 && exit_ok && empty(sdir.join("upper")) && empty(sdir.join("tmp"));
            app.inflight.lock().unwrap().remove(&k);
            let _ = tx.send(Some(if share { Some(raw.clone()) } else { None }));
        }
        drop(st);
        return finish_proxy(code, raw, ct, b);
    }
    let (code, raw, ct) = app.call(b, Method::POST, path, body, true).await;
    app.st.proxied.fetch_add(1, Relaxed);
    if valid_sid(sid) { if let Some(s) = app.sessions.lock().unwrap().get(sid) { if let Ok(mut g) = s.lock.try_write() { g.applied = None; } } }
    finish_proxy(code, raw, ct, b)
}
fn finish_proxy(code: u16, raw: Bytes, ct: String, b: usize) -> Resp {
    if code == 200 {
        if let Ok(Value::Object(mut r)) = serde_json::from_slice::<Value>(&raw) {
            if !r.get("detail").map(|d| d.is_object()).unwrap_or(false) { r.insert("detail".into(), Value::Object(Map::new())); }
            r["detail"]["machine"] = json!(b);
            return rjson(200, Value::Object(r));
        }
    }
    reply(code, raw, &ct)
}

fn merge(a: &mut Map<String, Value>, b: &Map<String, Value>) {
    for (k, v) in b {
        match v {
            Value::Bool(_) => {}
            Value::Number(n) => { let cur = a.get(k).cloned().unwrap_or(json!(0)); if let Some(c) = cur.as_f64() {
                let s = c + n.as_f64().unwrap_or(0.0);
                a.insert(k.clone(), if cur.is_i64() && n.is_i64() { json!(s as i64) } else { json!(s) }); } }
            Value::Object(o) => { let e = a.entry(k.clone()).or_insert_with(|| Value::Object(Map::new())); if let Value::Object(eo) = e { merge(eo, o); } }
            _ => {}
        }
    }
}
fn pct(v: &[u32], p: f64) -> f64 { if v.is_empty() { 0.0 } else { v[((v.len() as f64 * p) as usize).min(v.len() - 1)] as f64 / 1000.0 } }

async fn stats(app: &Arc<App>, path: &str) -> Resp {
    let res = app.fanout(Method::GET, path, Bytes::new(), false, None).await;
    let mut agg = Map::new(); let mut machines = Map::new(); let mut recent: Vec<Value> = Vec::new();
    for (b, _st, raw, _) in res {
        let name = app.backends[b].clone();
        match serde_json::from_slice::<Value>(&raw) {
            Ok(Value::Object(mut s)) => {
                if let Some(Value::Array(r)) = s.remove("recent") { recent.extend(r); }
                let mut m = Map::new();
                for k in ["calls", "hits", "by_how", "mem_avail_mb", "sessions", "state_entries", "memo_entries", "replication", "handler_busy", "lintsplit"] { m.insert(k.into(), s.get(k).cloned().unwrap_or(Value::Null)); }
                machines.insert(name, Value::Object(m));
                for k in ["lintsplit", "machine", "handler_busy", "mem_avail_mb", "started", "uptime_s"] { s.remove(k); }
                merge(&mut agg, &s);
            }
            _ => { machines.insert(name, json!({"error": String::from_utf8_lossy(&raw[..raw.len().min(200)])})); }
        }
    }
    recent.sort_by(|a, b| a["t"].as_f64().unwrap_or(0.0).partial_cmp(&b["t"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
    let n = recent.len(); agg.insert("recent".into(), Value::Array(recent.split_off(n.saturating_sub(50))));
    agg.insert("machines".into(), Value::Object(machines));
    let s = &app.st;
    let (nat, mem, ded) = (s.native.load(Relaxed), s.memo.load(Relaxed), s.dedupe.load(Relaxed));
    let mut own = Map::new();
    own.insert("calls".into(), json!(nat + mem + ded)); own.insert("hits".into(), json!(mem + ded));
    own.insert("by_how".into(), json!({"native": nat, "memo": mem, "dedupe": ded}));
    own.insert("wall_ms_saved".into(), json!(s.saved_ms.load(Relaxed) as f64)); own.insert("cpu_s_saved".into(), json!(s.saved_cpu_ms.load(Relaxed) as f64 / 1000.0));
    merge(&mut agg, &own);
    let mut l = app.lat_us.lock().unwrap().clone(); l.sort_unstable();
    let rss_kb = std::fs::read_to_string("/proc/self/status").ok().and_then(|t| t.lines().find(|l| l.starts_with("VmRSS")).and_then(|l| l.split_whitespace().nth(1).and_then(|x| x.parse::<u64>().ok()))).unwrap_or(0);
    agg.insert("front".into(), json!({"impl": "keel-front (rust)", "calls": s.calls.load(Relaxed), "native": nat, "memo": mem, "dedupe": ded, "dedupe_unshareable": s.dedupe_unshareable.load(Relaxed),
        "proxied": s.proxied.load(Relaxed), "synced_via_write": s.synced.load(Relaxed), "memo_checks": s.memo_checks.load(Relaxed), "memo_miss": s.memo_miss.load(Relaxed), "memo_fast_checks": s.memo_fast.load(Relaxed), "memo_entries_loaded": app.memo_n.load(Relaxed),
        "served_ms": {"n": l.len(), "p50": pct(&l, 0.5), "p99": pct(&l, 0.99), "max": l.last().map(|x| *x as f64 / 1000.0).unwrap_or(0.0)},
        "sessions": app.sessions.lock().unwrap().len(), "rss_mb": rss_kb as f64 / 1024.0, "uptime_s": app.started.elapsed().as_secs(), "local_backend": app.local,
        "blobs_put": s.blobs_put.load(Relaxed), "bytes_in": s.bytes_in.load(Relaxed), "features": {"native": app.f_native, "memo": app.f_memo, "dedupe": app.f_dedupe, "ls_collation": app.collate_ok}}));
    rjson(200, Value::Object(agg))
}

async fn handle(app: Arc<App>, req: Request<Incoming>) -> Result<Resp, std::convert::Infallible> {
    let t0 = Instant::now();
    let method = req.method().clone();
    let path = req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_else(|| "/".into());
    if method == Method::OPTIONS {
        return Ok(Response::builder().status(204).header("access-control-allow-origin", "*").header("access-control-allow-headers", "Authorization, Content-Type").body(Full::new(Bytes::new())).unwrap());
    }
    if path.starts_with("/health") { return Ok(rjson(200, json!({"ok": true, "front": "keel-front", "backends": app.backends}))); }
    let authed = req.headers().get("authorization").and_then(|v| v.to_str().ok()) == Some(app.token_bearer.as_str()) || path.contains(&app.token_q);
    if !authed { return Ok(rjson(401, json!({"error": "unauthorized"}))); }
    let body = match req.into_body().collect().await { Ok(b) => b.to_bytes(), Err(_) => return Ok(rjson(400, json!({"error": "bad body"}))) };
    Ok(match method {
        Method::POST if path.starts_with("/exec") => exec(&app, &path, body, t0).await,
        Method::POST if path.starts_with("/front/try") => {
            // dry run on the BASE tree (read-only, nothing proxied): would this command be answered natively? used for coverage numbers
            let req: Value = serde_json::from_slice(&body).unwrap_or(json!({}));
            let view = native::View { root: app.base.clone(), tmp: None };
            let cmd = req["cmd"].as_str().unwrap_or("");
            let mut ctx = native::Ctx { view: &view, ws: &app.ws, cwd: app.base.clone(), collate_ok: app.collate_ok };
            match if native::maybe(cmd) { native::run(cmd, &mut ctx) } else { None } {
                Some((o, e, x)) => rjson(200, json!({"how": "native", "exit": x, "stdout": String::from_utf8_lossy(&o), "stderr": String::from_utf8_lossy(&e), "ms": t0.elapsed().as_secs_f64() * 1000.0})),
                None => rjson(200, json!({"how": "declined", "memo_key_known": app.memo.read().unwrap().contains_key(&(cmd.to_string(), ".".to_string()))})),
            }
        }
        Method::POST if path.starts_with("/write") => {
            // keeld's POST /write {session, delta}: apply files without running; pinned like /exec
            let req: Value = match serde_json::from_slice(&body) { Ok(v) => v, Err(_) => return Ok(rjson(400, json!({"error": "bad json"}))) };
            let sid = req["session"].as_str().unwrap_or("").to_string();
            let b = app.pick(&sid);
            if Some(b) == app.local && valid_sid(&sid) {
                let sess = app.sess(&sid);
                let mut st = sess.lock.write().await;
                let (code, raw, ct) = app.call(b, Method::POST, &path, body, true).await;
                st.applied = if code == 200 { delta_canon(req.get("delta")) } else { None };
                reply(code, raw, &ct)
            } else { let (code, raw, ct) = app.call(b, Method::POST, &path, body, true).await; reply(code, raw, &ct) }
        }
        Method::POST => {
            let res = app.fanout(Method::POST, &path, body, true, None).await;
            let mut o = Map::new();
            for (b, st, raw, _) in res { o.insert(app.backends[b].clone(), if st == 200 { serde_json::from_slice(&raw).unwrap_or(json!({})) } else { json!({"status": st}) }); }
            rjson(200, Value::Object(o))
        }
        Method::PUT => {
            let h = path.strip_prefix("/blob/").unwrap_or("");
            if h.len() != 64 || !h.bytes().all(|b| b.is_ascii_hexdigit()) { return Ok(rjson(404, json!({"error": "not found"}))); }
            if sha_hex(&body) != h { return Ok(rjson(400, json!({"error": "sha mismatch"}))); }
            app.st.blobs_put.fetch_add(1, Relaxed); app.st.bytes_in.fetch_add(body.len() as u64, Relaxed);
            if app.local.is_some() {
                let p = app.blob_path(h);
                if !p.exists() {
                    let _ = std::fs::create_dir_all(p.parent().unwrap());
                    let tmp = p.with_extension(format!("f{}", app.st.blobs_put.load(Relaxed)));
                    if std::fs::write(&tmp, &body).and_then(|_| std::fs::rename(&tmp, &p)).is_err() { return Ok(rjson(500, json!({"error": "blob write failed"}))); }
                }
            }
            let res = app.fanout(Method::PUT, &path, body.clone(), false, app.local).await;
            if let Some((_, st, raw, ct)) = res.into_iter().find(|r| r.1 != 200) { reply(st, raw, &ct) } else { rjson(200, json!({"ok": true, "bytes": body.len()})) }
        }
        Method::GET if path.starts_with("/stats") => stats(&app, &path).await,
        Method::GET if path.starts_with("/handlers") => { let (st, raw, ct) = app.call(0, Method::GET, "/handlers", Bytes::new(), false).await; reply(st, raw, &ct) }
        Method::GET if path.starts_with("/blob/") => {
            let h = path[6..].split('?').next().unwrap_or("");
            if h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()) && app.local.is_some() {
                if let Ok(d) = std::fs::read(app.blob_path(h)) { return Ok(reply(200, Bytes::from(d), "application/octet-stream")); }
            }
            let mut out = rjson(404, json!({"error": "no blob"}));
            for b in 0..app.backends.len() { let (st, raw, ct) = app.call(b, Method::GET, &path, Bytes::new(), false).await; if st == 200 { out = reply(200, raw, &ct); break; } }
            out
        }
        _ => rjson(404, json!({"error": "not found"})),
    })
}

fn main() {
    let workers: usize = env("KEEL_FRONT_THREADS", "0").parse().unwrap_or(0);
    let mut rt = tokio::runtime::Builder::new_multi_thread();
    if workers > 0 { rt.worker_threads(workers); }
    rt.enable_all().build().unwrap().block_on(amain());
}
async fn amain() {
    let root = PathBuf::from(env("KEEL_ROOT", "/var/keel"));
    let root = std::fs::canonicalize(&root).unwrap_or(root);
    let base = PathBuf::from(env("KEEL_BASE", "/var/keel/base"));
    let base = std::fs::canonicalize(&base).unwrap_or(base);
    let token = std::fs::read_to_string(env("KEEL_TOKEN_FILE", &format!("{}/token", root.display()))).expect("token file").trim().to_string();
    let backends: Vec<String> = env("KEEL_BACKENDS", "http://127.0.0.1:8780").split(',').filter(|s| !s.is_empty()).map(|s| s.trim_end_matches('/').to_string()).collect();
    // which backend is the keeld on THIS machine (its /var/keel is readable here)? KEEL_LOCAL=<index>|none; default: the one on 127.0.0.1/localhost
    let local = match env("KEEL_LOCAL", "auto").as_str() {
        "none" => None,
        "auto" => backends.iter().position(|b| {
            if b.contains("127.0.0.1") || b.contains("localhost") || b.contains("[::1]") { return true; }
            // an address of this machine? (binding a UDP socket to it only works if it is ours)
            let host = b.split("//").nth(1).unwrap_or("").rsplitn(2, ':').nth(1).unwrap_or("").trim_matches(|c| c == '[' || c == ']').to_string();
            host.parse::<std::net::IpAddr>().map(|ip| std::net::UdpSocket::bind((ip, 0)).is_ok()).unwrap_or(false)
        }),
        s => s.parse().ok(),
    };
    let port: u16 = env("PORT", "8790").parse().unwrap();
    let on = |k: &str| env(k, "1") != "0";
    let collate_ok = native::init_locale(&env("KEEL_LOCALE", "en_US.UTF-8"));
    let mut conn = HttpConnector::new(); conn.set_nodelay(true);
    let client: Cl = Client::builder(TokioExecutor::new()).pool_max_idle_per_host(1024).build(conn);
    let app = Arc::new(App { token_bearer: format!("Bearer {}", token), token_q: format!("token={}", token), backends, local, root, base, ws: env("KEEL_WS", "/home/user/excalidraw"),
        f_native: on("KEEL_FRONT_NATIVE"), f_memo: on("KEEL_FRONT_MEMO"), f_dedupe: on("KEEL_FRONT_DEDUPE"), f_sync: on("KEEL_FRONT_SYNC"), f_fast: on("KEEL_FRONT_FAST"), collate_ok, client,
        sessions: Mutex::new(HashMap::new()), memo: RwLock::new(HashMap::new()), memo_n: AtomicU64::new(0), shacache: RwLock::new(HashMap::new()), blobcache: RwLock::new(HashMap::new()),
        inflight: Mutex::new(HashMap::new()), st: Stats::default(), lat_us: Mutex::new(Vec::new()), started: Instant::now() });
    if app.local.is_some() && app.f_memo { let a = app.clone(); std::thread::spawn(move || memo_loader(a)); }
    let sock = tokio::net::TcpSocket::new_v6().unwrap();
    sock.set_reuseaddr(true).unwrap();
    sock.bind(std::net::SocketAddr::from((std::net::Ipv6Addr::UNSPECIFIED, port))).expect("bind");
    let listener = sock.listen(4096).unwrap();
    eprintln!("keel-front on :{} -> {:?} local={:?} ls_collation={}", port, app.backends, app.local, collate_ok);
    loop {
        let (stream, _) = match listener.accept().await { Ok(x) => x, Err(_) => continue };
        let _ = stream.set_nodelay(true);
        let app = app.clone();
        tokio::spawn(async move {
            let svc = hyper::service::service_fn(move |req| handle(app.clone(), req));
            let _ = hyper::server::conn::http1::Builder::new().serve_connection(TokioIo::new(stream), svc).await;
        });
    }
}
