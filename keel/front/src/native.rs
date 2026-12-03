//! Native read-only tools: a whitelisted subset of shell answered without a process.
//! Anything not provably equal to bash+coreutils returns None and is proxied to keeld.
use std::ffi::CString;
use std::os::unix::fs::MetadataExt;
use std::path::{Component, Path, PathBuf};

pub struct View {
    pub root: PathBuf,        // canonical dir that is the workspace as the session sees it (overlay merged dir, or base)
    pub tmp: Option<PathBuf>, // the session's private /tmp (None = session has none yet = empty)
}
pub struct Ctx<'a> {
    pub view: &'a View,
    pub ws: &'a str,
    pub cwd: PathBuf,
    pub collate_ok: bool,
}
pub type Out = (Vec<u8>, Vec<u8>, i32);

extern "C" {
    fn setlocale(category: i32, locale: *const std::os::raw::c_char) -> *mut std::os::raw::c_char;
    fn strcoll(a: *const std::os::raw::c_char, b: *const std::os::raw::c_char) -> i32;
}
pub fn init_locale(name: &str) -> bool {
    let c = CString::new(name).unwrap();
    unsafe { !setlocale(3 /* LC_COLLATE */, c.as_ptr()).is_null() }
}

/// marks an UNQUOTED '*' inside a word (a quoted one is a plain '*')
const STAR: char = '\u{1}';
#[derive(Debug, PartialEq, Clone)]
enum Tok { Word(String, bool), Pipe, Semi, And }

fn tokenize(s: &str) -> Option<Vec<Tok>> {
    if s.contains(STAR) { return None; }
    let cs: Vec<char> = s.chars().collect();
    let (mut out, mut cur, mut has, mut quoted) = (Vec::new(), String::new(), false, false);
    let mut i = 0;
    macro_rules! flush { () => { if has { out.push(Tok::Word(std::mem::take(&mut cur), quoted)); has = false; quoted = false; } } }
    while i < cs.len() {
        let c = cs[i];
        match c {
            ' ' | '\t' => flush!(),
            '\'' => { has = true; quoted = true; i += 1; loop { if i >= cs.len() { return None; } if cs[i] == '\'' { break; } cur.push(cs[i]); i += 1; } }
            '"' => { has = true; quoted = true; i += 1; loop { if i >= cs.len() { return None; } let d = cs[i]; if d == '"' { break; }
                // inside "...": backslash is literal unless it precedes $ ` " \ ; $ is literal only where no expansion can start
                if d == '\\' { match cs.get(i + 1) { Some('$') | Some('`') | Some('"') | Some('\\') => { cur.push(cs[i + 1]); i += 2; continue; } Some('\n') | None => return None, _ => { cur.push('\\'); i += 1; continue; } } }
                if d == '`' { return None; }
                if d == '$' && !matches!(cs.get(i + 1), Some('"') | Some(' ') | Some('\\') | Some('|') | Some(')')) { return None; }
                cur.push(d); i += 1; } }
            '|' => { if cs.get(i + 1) == Some(&'|') { return None; } flush!(); out.push(Tok::Pipe); }
            ';' => { if cs.get(i + 1) == Some(&';') { return None; } flush!(); out.push(Tok::Semi); }
            '&' => {
                if cs.get(i + 1) == Some(&'&') { flush!(); out.push(Tok::And); i += 1; }
                else if has && !quoted && cur == "2>" && cs.get(i + 1) == Some(&'1') { cur.push_str("&1"); i += 1; }
                else { return None; }
            }
            '>' => { if has && !quoted && cur == "2" { cur.push('>'); } else { return None; } }
            '*' => { cur.push(STAR); has = true; } // an unquoted star: expanded (or declined) in expand()
            '=' => { if has && !quoted && cur.starts_with("--") { cur.push('='); } else { return None; } } // --opt=value only, never VAR=value
            '\\' | '$' | '`' | '(' | ')' | '<' | '?' | '[' | ']' | '{' | '}' | '~' | '#' | '!' | '\n' | '\r' => return None,
            _ => { cur.push(c); has = true; }
        }
        i += 1;
    }
    flush!();
    Some(out)
}

#[derive(PartialEq, Clone, Copy)]
enum Redir { None, Null, Merge }
struct Stage { argv: Vec<String>, redir: Redir }

fn parse(toks: Vec<Tok>) -> Option<Vec<(bool, Vec<Stage>)>> {
    // -> list of (run_only_if_previous_ok, pipeline)
    let mut list = Vec::new();
    let mut pipe: Vec<Stage> = Vec::new();
    let mut cur = Stage { argv: vec![], redir: Redir::None };
    let mut conn_and = false;
    let n = toks.len();
    for (idx, t) in toks.into_iter().enumerate() {
        match t {
            Tok::Word(w, q) => {
                if !q && w == "2>/dev/null" { if cur.redir != Redir::None { return None; } cur.redir = Redir::Null; }
                else if !q && w == "2>&1" { if cur.redir != Redir::None { return None; } cur.redir = Redir::Merge; }
                else if !q && (w.contains('>') ) { return None; }
                else { if cur.redir != Redir::None { return None; } cur.argv.push(w); }
            }
            Tok::Pipe => { if cur.argv.is_empty() { return None; } pipe.push(std::mem::replace(&mut cur, Stage { argv: vec![], redir: Redir::None })); }
            Tok::Semi | Tok::And => {
                if cur.argv.is_empty() { return None; }
                pipe.push(std::mem::replace(&mut cur, Stage { argv: vec![], redir: Redir::None }));
                list.push((conn_and, std::mem::take(&mut pipe)));
                conn_and = t == Tok::And;
                if conn_and && idx + 1 == n { return None; }
            }
        }
    }
    if !cur.argv.is_empty() { pipe.push(cur); list.push((conn_and, pipe)); }
    else if !pipe.is_empty() || conn_and { return None; }
    if list.is_empty() { return None; }
    Some(list)
}

/// Cheap pre-filter: is the first word a tool we know? (avoids tokenizing long heredocs)
pub fn maybe(cmd: &str) -> bool {
    let c = cmd.trim_start();
    ["cat ", "head ", "tail ", "sed ", "wc ", "ls", "echo ", "cd ", "true", "grep "].iter().any(|p| c.starts_with(p))
}

pub fn run(cmd: &str, ctx: &mut Ctx) -> Option<Out> {
    if cmd.len() > 4096 { return None; }
    let list = parse(tokenize(cmd)?)?;
    let (mut out, mut err, mut exit) = (Vec::new(), Vec::new(), 0);
    for (only_ok, pipeline) in &list {
        if *only_ok && exit != 0 { continue; }
        if pipeline[0].argv[0] == "cd" {
            if pipeline.len() != 1 || pipeline[0].argv.len() != 2 || pipeline[0].redir != Redir::None { return None; }
            match resolve(ctx, &pipeline[0].argv[1]) { Res::Ok(p, true) if p.is_dir() => { ctx.cwd = p; exit = 0; continue; } _ => return None }
        }
        let mut input: Vec<u8> = Vec::new();
        let mut errs = 0;
        let mut last = 0;
        for (i, st) in pipeline.iter().enumerate() {
            let argv = expand(&st.argv, ctx)?;
            let (mut o, e, x) = run_one(&argv, if i == 0 { None } else { Some(&input) }, ctx)?;
            match st.redir {
                Redir::Null => {}
                Redir::Merge => { if !o.is_empty() && !e.is_empty() { return None; } o.extend_from_slice(&e); }
                Redir::None => { if !e.is_empty() { errs += 1; err.extend_from_slice(&e); } }
            }
            input = o; last = x;
        }
        if errs > 1 { return None; } // two stages writing stderr concurrently: order is a race in the real shell
        out.extend_from_slice(&input);
        exit = last;
        if out.len() > 16 << 20 { return None; }
    }
    if std::str::from_utf8(&out).is_err() || std::str::from_utf8(&err).is_err() { return None; }
    Some((out, err, exit))
}

enum Res { Ok(PathBuf, bool /* in workspace */), NotFound, Bail }

fn safe_name(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_./@+-,:%".contains(&b)) && !s.starts_with('-')
}
fn lexical(p: &Path) -> PathBuf {
    let mut o = PathBuf::new();
    for c in p.components() {
        match c { Component::ParentDir => { o.pop(); } Component::CurDir => {} c => o.push(c.as_os_str()) }
    }
    o
}
fn resolve(ctx: &Ctx, arg: &str) -> Res {
    if !safe_name(arg) { return Res::Bail; }
    let (full, root, in_ws): (PathBuf, &Path, bool) = if arg.starts_with('/') {
        if arg.split('/').any(|c| c == "..") { return Res::Bail; }
        if arg == ctx.ws { (ctx.view.root.clone(), ctx.view.root.as_path(), true) }
        else if let Some(rel) = arg.strip_prefix(ctx.ws).and_then(|r| r.strip_prefix('/')) { (ctx.view.root.join(rel), ctx.view.root.as_path(), true) }
        else if let Some(rel) = arg.strip_prefix("/tmp/") {
            match &ctx.view.tmp { Some(t) => (t.join(rel), t.as_path(), false), None => return Res::NotFound }
        } else { return Res::Bail; }
    } else { (ctx.cwd.join(arg), ctx.view.root.as_path(), true) };
    match std::fs::canonicalize(&full) {
        Ok(c) => if c.starts_with(root) { Res::Ok(c, in_ws) } else { Res::Bail },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            // only a plain missing leaf under an existing real directory is a provable ENOENT
            let lx = lexical(&full);
            if !lx.starts_with(root) { return Res::Bail; }
            match lx.parent().map(std::fs::canonicalize) {
                Some(Ok(p)) if p.starts_with(root) && p.is_dir() => match std::fs::symlink_metadata(&lx) { Err(_) => Res::NotFound, Ok(_) => Res::Bail },
                Some(Err(e2)) if e2.kind() == std::io::ErrorKind::NotFound => {
                    // missing parent: still ENOENT if no symlink is involved lexically
                    let mut q = lx.clone();
                    while q.starts_with(root) && q != *root { if std::fs::symlink_metadata(&q).map(|m| m.file_type().is_symlink()).unwrap_or(false) { return Res::Bail; } if !q.pop() { break; } }
                    // a regular file used as a directory gives ENOTDIR, not ENOENT
                    let mut q = lx.clone();
                    while q.pop() && q.starts_with(root) { if let Ok(m) = std::fs::symlink_metadata(&q) { if !m.is_dir() { return Res::Bail; } break; } }
                    Res::NotFound
                }
                _ => Res::Bail,
            }
        }
        Err(_) => Res::Bail,
    }
}

fn dir_ok(md: &std::fs::Metadata) -> bool { md.mode() & 0o005 == 0o005 || (md.uid() == 1000 && md.mode() & 0o500 == 0o500) }
fn coll_sort(v: &mut Vec<String>) -> Option<()> {
    let mut c: Vec<CString> = Vec::new();
    for s in v.iter() { c.push(CString::new(s.as_str()).ok()?); }
    c.sort_by(|a, b| { let r = unsafe { strcoll(a.as_ptr(), b.as_ptr()) }; r.cmp(&0).then_with(|| a.as_bytes().cmp(b.as_bytes())) });
    *v = c.into_iter().map(|x| x.into_string().unwrap()).collect();
    Some(())
}
fn wild(pat: &[char], s: &[char]) -> bool {
    match pat.split_first() {
        None => s.is_empty(),
        Some((&STAR, rest)) => (0..=s.len()).any(|k| wild(rest, &s[k..])),
        Some((c, rest)) => s.first() == Some(c) && wild(rest, &s[1..]),
    }
}
/// bash pathname expansion for words with an unquoted '*', only for grep/cat arguments and only relative patterns.
/// Matches are sorted like bash does (strcoll). No match (bash would pass the pattern itself) or anything unusual: None.
fn expand(argv: &[String], ctx: &Ctx) -> Option<Vec<String>> {
    if !argv.iter().any(|a| a.contains(STAR)) { return Some(argv.to_vec()); }
    if !matches!(argv[0].as_str(), "grep" | "cat") || !ctx.collate_ok || argv[0].contains(STAR) { return None; }
    let mut out = Vec::new();
    for a in argv {
        if !a.contains(STAR) { out.push(a.clone()); continue; }
        if a.starts_with('-') {
            // --include=*.ts stays as typed unless a file name in the cwd matches the word: none may start with '-'
            if !a.starts_with("--include=") { return None; }
            for ent in std::fs::read_dir(&ctx.cwd).ok()? { if ent.ok()?.file_name().to_string_lossy().starts_with('-') { return None; } }
            out.push(a.replace(STAR, "*")); continue;
        }
        if !safe_name(&a.replace(STAR, "x")) || a.starts_with('/') || a.ends_with('/') || a.contains("//") || a.split('/').any(|c| c == "..") { return None; }
        let comps: Vec<&str> = a.split('/').collect();
        let mut cands: Vec<String> = vec![String::new()];
        for (ci, comp) in comps.iter().enumerate() {
            let lastc = ci + 1 == comps.len();
            let mut next = Vec::new();
            for c in &cands {
                let join = |n: &str| if c.is_empty() { n.to_string() } else { format!("{}/{}", c, n) };
                if !comp.contains(STAR) {
                    let p = join(comp);
                    if lastc { match resolve(ctx, &p) { Res::Ok(..) => next.push(p), Res::NotFound => {} Res::Bail => return None } } else { next.push(p); }
                    continue;
                }
                let dir = if c.is_empty() { ctx.cwd.clone() } else { match resolve(ctx, c) { Res::Ok(p, _) => p, Res::NotFound => continue, Res::Bail => return None } };
                let md = std::fs::metadata(&dir).ok()?;
                if !md.is_dir() { continue; }
                if !dir_ok(&md) { return None; }
                if comp.starts_with('.') { return None; } // ".*" and "." / "..": depends on bash's globskipdots
                let pc: Vec<char> = comp.chars().collect();
                for ent in std::fs::read_dir(&dir).ok()? {
                    let name = ent.ok()?.file_name().into_string().ok()?;
                    if name.starts_with('.') && !comp.starts_with('.') { continue; }
                    let nc: Vec<char> = name.chars().collect();
                    if !wild(&pc, &nc) { continue; }
                    if !safe_name(&name) { return None; }
                    if !lastc { match std::fs::metadata(dir.join(&name)) { Ok(m) if m.is_dir() => {} _ => continue } }
                    next.push(join(&name));
                }
                if next.len() > 5000 { return None; }
            }
            cands = next;
        }
        if cands.is_empty() { return None; }
        coll_sort(&mut cands)?;
        out.extend(cands);
    }
    Some(out)
}

enum Rd { Data(Vec<u8>), NotFound, Dir, Bail }
fn read_file(ctx: &Ctx, arg: &str) -> Rd {
    match resolve(ctx, arg) {
        Res::Bail => Rd::Bail,
        Res::NotFound => Rd::NotFound,
        Res::Ok(p, _) => {
            let md = match std::fs::metadata(&p) { Ok(m) => m, Err(_) => return Rd::Bail };
            if md.is_dir() { return Rd::Dir; }
            if !md.is_file() || md.len() > 8 << 20 { return Rd::Bail; }
            // commands run as uid 1000; we run as root: only serve what uid 1000 could read
            let readable = md.mode() & 0o004 != 0 || (md.uid() == 1000 && md.mode() & 0o400 != 0);
            if !readable { return Rd::Bail; }
            match std::fs::read(&p) { Ok(d) => Rd::Data(d), Err(_) => Rd::Bail }
        }
    }
}

fn num(s: &str) -> Option<usize> { if !s.is_empty() && s.len() <= 9 && s.bytes().all(|b| b.is_ascii_digit()) { s.parse().ok() } else { None } }

fn first_lines(d: &[u8], n: usize) -> &[u8] {
    if n == 0 { return &d[..0]; }
    let mut seen = 0;
    for (i, b) in d.iter().enumerate() { if *b == b'\n' { seen += 1; if seen == n { return &d[..=i]; } } }
    d
}
fn last_lines(d: &[u8], n: usize) -> &[u8] {
    if n == 0 || d.is_empty() { return &d[..0]; }
    let mut seen = 0;
    let end = if d[d.len() - 1] == b'\n' { d.len() - 1 } else { d.len() };
    let mut i = end;
    while i > 0 { if d[i - 1] == b'\n' { seen += 1; if seen == n { return &d[i..]; } } i -= 1; }
    d
}
fn from_line(d: &[u8], n: usize) -> &[u8] {
    if n <= 1 { return d; }
    let mut seen = 1;
    for (i, b) in d.iter().enumerate() { if *b == b'\n' { seen += 1; if seen == n { return &d[i + 1..]; } } }
    &d[..0]
}

fn run_one(argv: &[String], stdin: Option<&Vec<u8>>, ctx: &Ctx) -> Option<Out> {
    let empty = Vec::new();
    let args = &argv[1..];
    match argv[0].as_str() {
        "true" => if args.is_empty() { Some((vec![], vec![], 0)) } else { None },
        "echo" => {
            // bash's builtin echo treats only -n/-e/-E clusters as options
            if let Some(a) = args.first() { if a.len() > 1 && a.starts_with('-') && a[1..].chars().all(|c| "neE".contains(c)) { return None; } }
            let mut o = args.join(" ").into_bytes(); o.push(b'\n');
            Some((o, vec![], 0))
        }
        "cat" => {
            let mut number = false; let mut files = vec![];
            for a in args { if a == "-n" { number = true } else if a.starts_with('-') { return None } else { files.push(a) } }
            let (mut o, mut e, mut x) = (Vec::new(), Vec::new(), 0);
            if files.is_empty() { o.extend_from_slice(stdin.unwrap_or(&empty)); }
            if number && files.len() > 1 { return None; }
            for f in &files {
                match read_file(ctx, f) {
                    Rd::Data(d) => o.extend_from_slice(&d),
                    Rd::NotFound => { e.extend_from_slice(format!("cat: {}: No such file or directory\n", f).as_bytes()); x = 1; }
                    Rd::Dir => { e.extend_from_slice(format!("cat: {}: Is a directory\n", f).as_bytes()); x = 1; }
                    Rd::Bail => return None,
                }
            }
            if number {
                let mut n = 0usize; let mut r = Vec::with_capacity(o.len() + o.len() / 8);
                for line in o.split_inclusive(|b| *b == b'\n') { n += 1; r.extend_from_slice(format!("{:6}\t", n).as_bytes()); r.extend_from_slice(line); }
                o = r;
            }
            Some((o, e, x))
        }
        "head" | "tail" => {
            let tool = argv[0].as_str();
            let (mut n, mut plus, mut files) = (10usize, false, vec![]);
            let mut i = 0;
            while i < args.len() {
                let a = &args[i];
                let mut val: Option<&str> = None;
                if a == "-n" { i += 1; val = Some(args.get(i)?); }
                else if let Some(r) = a.strip_prefix("-n") { val = Some(r); }
                else if let Some(r) = a.strip_prefix('-') { val = Some(r); if num(r).is_none() { return None; } }
                else { files.push(a); }
                if let Some(v) = val {
                    if let Some(r) = v.strip_prefix('+') { if tool != "tail" { return None; } plus = true; n = num(r)?; } else { plus = false; n = num(v)?; }
                }
                i += 1;
            }
            if files.len() > 1 { return None; }
            if tool == "tail" && !plus && n == 0 { return Some((vec![], vec![], 0)); } // GNU tail -n 0 exits before opening anything
            let data: Vec<u8>;
            let d: &[u8] = if let Some(f) = files.first() {
                match read_file(ctx, f) {
                    Rd::Data(d) => { data = d; &data }
                    Rd::NotFound => return Some((vec![], format!("{}: cannot open '{}' for reading: No such file or directory\n", tool, f).into_bytes(), 1)),
                    _ => return None,
                }
            } else { stdin.unwrap_or(&empty) };
            let o = if tool == "head" { first_lines(d, n) } else if plus { from_line(d, n) } else { last_lines(d, n) };
            Some((o.to_vec(), vec![], 0))
        }
        "sed" => {
            if args.len() < 2 || args.len() > 3 || args[0] != "-n" { return None; }
            let sc = args[1].strip_suffix('p')?;
            let (a, b) = match sc.split_once(',') { Some((a, b)) => (num(a)?, if b == "$" { usize::MAX } else { num(b)? }), None => { let a = num(sc)?; (a, a) } };
            if a == 0 { return None; }
            let b = b.max(a);
            let data: Vec<u8>;
            let d: &[u8] = if let Some(f) = args.get(2) {
                match read_file(ctx, f) {
                    Rd::Data(d) => { data = d; &data }
                    Rd::NotFound => return Some((vec![], format!("sed: can't read {}: No such file or directory\n", f).into_bytes(), 2)),
                    _ => return None,
                }
            } else { stdin.unwrap_or(&empty) };
            let s = from_line(d, a);
            let o = if b == usize::MAX { s } else { first_lines(s, b - a + 1) };
            Some((o.to_vec(), vec![], 0))
        }
        "wc" => {
            if args.is_empty() || args.len() > 2 { return None; }
            let lines = match args[0].as_str() { "-l" => true, "-c" => false, _ => return None };
            let data: Vec<u8>;
            let (d, name): (&[u8], Option<&String>) = if let Some(f) = args.get(1) {
                match read_file(ctx, f) {
                    Rd::Data(d) => { data = d; (&data, Some(f)) }
                    Rd::NotFound => return Some((vec![], format!("wc: {}: No such file or directory\n", f).into_bytes(), 1)),
                    _ => return None,
                }
            } else { (stdin.unwrap_or(&empty), None) };
            let c = if lines { d.iter().filter(|b| **b == b'\n').count() } else { d.len() };
            Some((match name { Some(f) => format!("{} {}\n", c, f), None => format!("{}\n", c) }.into_bytes(), vec![], 0))
        }
        "ls" => {
            if !ctx.collate_ok { return None; }
            let (mut all, mut almost, mut paths) = (false, false, vec![]);
            for a in args {
                if let Some(fl) = a.strip_prefix('-') {
                    if fl.is_empty() { return None; }
                    for ch in fl.chars() { match ch { 'a' => { all = true; } 'A' => { almost = true; } '1' => {} _ => return None } }
                } else { paths.push(a.as_str()); }
            }
            if paths.len() > 1 { return None; }
            let arg = paths.first().copied().unwrap_or(".");
            let p = match resolve(ctx, arg) {
                Res::Ok(p, _) => p,
                Res::NotFound => return Some((vec![], format!("ls: cannot access '{}': No such file or directory\n", arg).into_bytes(), 2)),
                Res::Bail => return None,
            };
            let md = std::fs::metadata(&p).ok()?;
            if !md.is_dir() { let mut o = arg.as_bytes().to_vec(); o.push(b'\n'); return Some((o, vec![], 0)); }
            let mut names: Vec<CString> = Vec::new();
            for ent in std::fs::read_dir(&p).ok()? {
                let ent = ent.ok()?;
                let name = ent.file_name().into_string().ok()?;
                // overlay whiteouts never show in the merged dir; names with control bytes: leave to the real ls
                if name.bytes().any(|b| b < 0x20 || b == 0x7f) { return None; }
                if name.starts_with('.') && !(all || almost) { continue; }
                names.push(CString::new(name).ok()?);
            }
            if all { names.push(CString::new(".").unwrap()); names.push(CString::new("..").unwrap()); }
            names.sort_by(|a, b| { let r = unsafe { strcoll(a.as_ptr(), b.as_ptr()) }; r.cmp(&0).then_with(|| a.as_bytes().cmp(b.as_bytes())) });
            let mut o = Vec::new();
            for nme in names { o.extend_from_slice(nme.as_bytes()); o.push(b'\n'); }
            Some((o, vec![], 0))
        }
        "grep" => grep(args, stdin, ctx),
        _ => None,
    }
}

/// the regex crate's meta characters (same set as regex::escape); note that \\< and \\> are word boundaries there, never literals
const META: &str = "\\.+*?()|[]{}^$#&-~";
/// GNU BRE/ERE -> regex crate syntax, only where the set of matching lines is provably the same. None = leave to real grep.
fn translate(p: &str, ere: bool, wordy: &mut bool) -> Option<String> {
    let cs: Vec<char> = p.chars().collect();
    let mut o = String::new();
    let (mut i, mut at_start) = (0, true);
    if p.contains("(?") || p.contains("{,") || p.contains('\n') { return None; }
    while i < cs.len() {
        let c = cs[i];
        let mut next_start = false;
        match c {
            '\\' => {
                i += 1;
                let d = *cs.get(i)?;
                match d {
                    '|' if !ere => { o.push('|'); next_start = true; }
                    '(' if !ere => { o.push('('); next_start = true; }
                    ')' if !ere => o.push(')'),
                    '{' if !ere => {
                        if at_start { return None; }
                        let mut j = i + 1; let mut body = String::new();
                        loop { let e = *cs.get(j)?; if e == '\\' && cs.get(j + 1) == Some(&'}') { break; } if !(e.is_ascii_digit() || e == ',') { return None; } body.push(e); j += 1; }
                        if body.is_empty() || body.starts_with(',') { return None; }
                        o.push('{'); o.push_str(&body); o.push('}'); i = j + 1;
                    }
                    '+' | '?' if !ere => { if at_start { return None; } o.push(d); }
                    'b' | 'B' | 'w' | 'W' | 's' | 'S' | '<' | '>' => { o.push('\\'); o.push(d); *wordy = true; }
                    '.' | '*' | '[' | ']' | '^' | '$' | '\\' => { o.push('\\'); o.push(d); }
                    '(' | ')' | '{' | '}' | '|' | '+' | '?' if ere => { o.push('\\'); o.push(d); }
                    _ => return None, // back-references, stray backslashes (grep 3.11 warns on stderr), \n ...
                }
            }
            '[' => {
                let mut j = i + 1; let mut b = String::from("[");
                if cs.get(j) == Some(&'^') { b.push('^'); j += 1; }
                if cs.get(j) == Some(&']') { b.push_str("\\]"); j += 1; }
                loop { let e = *cs.get(j)?; if e == ']' { break; } if matches!(e, '\\' | '[' | '&' | '~') { return None; } b.push(e); j += 1; }
                if b.contains("--") || b == "[" || b == "[^" { return None; }
                b.push(']'); o.push_str(&b); i = j;
            }
            '*' => { if at_start { if ere { return None; } o.push_str("\\*"); } else { o.push('*'); } }
            '.' => o.push('.'),
            '^' => { if ere || at_start { o.push('^'); next_start = true; } else { o.push_str("\\^"); } }
            '$' => {
                let end = i + 1 == cs.len() || (!ere && cs[i + 1] == '\\' && matches!(cs.get(i + 2), Some('|') | Some(')')));
                if ere || end { o.push('$'); } else { o.push_str("\\$"); }
            }
            '(' | '|' if ere => { o.push(c); next_start = true; }
            ')' if ere => o.push(c),
            '+' | '?' if ere => { if at_start { return None; } o.push(c); }
            '{' if ere => {
                if at_start { return None; }
                let mut j = i + 1; let mut body = String::new();
                loop { let e = *cs.get(j)?; if e == '}' { break; } if !(e.is_ascii_digit() || e == ',') { return None; } body.push(e); j += 1; }
                if body.is_empty() || body.starts_with(',') { return None; }
                o.push('{'); o.push_str(&body); o.push('}'); i = j;
            }
            '}' if ere => return None,
            _ => { if META.contains(c) { o.push('\\'); } o.push(c); }
        }
        at_start = next_start;
        i += 1;
    }
    Some(o)
}

fn walk(dir: &Path, disp: &str, incl: &[String], named: bool, ins: &mut Vec<(String, Option<Vec<u8>>, bool)>, budget: &mut (usize, usize), depth: usize) -> Option<()> {
    if depth > 40 { return None; }
    if !dir_ok(&std::fs::metadata(dir).ok()?) { return None; }
    let mut n = 0;
    for ent in std::fs::read_dir(dir).ok()? {
        let ent = ent.ok()?;
        n += 1;
        if n > 10000 { return None; } // fts sorts huge directories by inode
        let name = ent.file_name().into_string().ok()?;
        if name.bytes().any(|b| b < 0x20 || b == 0x7f) { return None; }
        let ft = ent.file_type().ok()?;
        if ft.is_symlink() { continue; }
        let d = if disp.is_empty() { name.clone() } else if disp.ends_with('/') { format!("{}{}", disp, name) } else { format!("{}/{}", disp, name) };
        if ft.is_dir() {
            if incl.iter().any(|e| name.ends_with(e.as_str())) { return None; }
            walk(&ent.path(), &d, incl, named, ins, budget, depth + 1)?;
            continue;
        }
        if !ft.is_file() { return None; }
        if !incl.is_empty() && !incl.iter().any(|e| name.ends_with(e.as_str())) { continue; }
        let md = ent.metadata().ok()?;
        if md.len() > 8 << 20 { return None; }
        if !(md.mode() & 0o004 != 0 || (md.uid() == 1000 && md.mode() & 0o400 != 0)) { return None; }
        budget.0 += 1; budget.1 += md.len() as usize;
        if budget.0 > 20000 || budget.1 > 128 << 20 { return None; }
        ins.push((d, Some(std::fs::read(ent.path()).ok()?), named));
    }
    Some(())
}

fn grep(args: &[String], stdin: Option<&Vec<u8>>, ctx: &Ctx) -> Option<Out> {
    let (mut num_on, mut icase, mut invert, mut count, mut ere, mut fixed, mut no_name, mut force_name, mut list) = (false, false, false, false, false, false, false, false, false);
    let (mut after, mut before): (Option<usize>, Option<usize>) = (None, None);
    let mut rest: Vec<&String> = Vec::new();
    let (mut recursive, mut includes): (bool, Vec<String>) = (false, Vec::new());
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if let Some(g) = a.strip_prefix("--include=") {
            // only *.ext : then "base name matches GLOB" is "name ends with .ext"
            let ext = g.strip_prefix("*.")?;
            if ext.is_empty() || !ext.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') { return None; }
            includes.push(format!(".{}", ext)); i += 1; continue;
        }
        if a.starts_with("--") { return None; }
        if let Some(fl) = a.strip_prefix('-') {
            if fl.is_empty() { return None; }
            let fc: Vec<char> = fl.chars().collect();
            let mut k = 0;
            while k < fc.len() {
                match fc[k] {
                    'n' => num_on = true, 'i' => icase = true, 'v' => invert = true, 'c' => count = true, 'E' => ere = true, 'F' => fixed = true,
                    'h' => no_name = true, 'H' => force_name = true, 'l' => list = true, 'r' => recursive = true,
                    'A' | 'B' | 'C' => {
                        let v: String = fc[k + 1..].iter().collect();
                        let v = if v.is_empty() { i += 1; args.get(i)?.clone() } else { v };
                        let nn = num(&v)?;
                        match fc[k] { 'A' => after = Some(nn), 'B' => before = Some(nn), _ => { after = Some(nn); before = Some(nn); } }
                        k = fc.len();
                    }
                    _ => return None,
                }
                k += 1;
            }
        } else { rest.push(a); }
        i += 1;
    }
    if rest.is_empty() || (ere && fixed) || (count && list) { return None; }
    let pat = rest[0];
    let files = &rest[1..];
    if pat.is_empty() || pat.contains('\n') { return None; }
    let mut wordy = false;
    let rx = if fixed { let mut s = String::new(); for c in pat.chars() { if META.contains(c) { s.push('\\'); } s.push(c); } s } else { translate(pat, ere, &mut wordy)? };
    if icase && !pat.is_ascii() { return None; }
    let re = regex::RegexBuilder::new(&rx).case_insensitive(icase).size_limit(1 << 20).build().ok()?;
    let with_name = (files.len() > 1 || force_name) && !no_name;
    if !recursive && (!includes.is_empty() || (files.is_empty() && (with_name || list))) { return None; }
    let ctx_on = after.is_some() || before.is_some();
    let (a_n, b_n) = (after.unwrap_or(0), before.unwrap_or(0));
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let (mut any, mut failed, mut used) = (false, false, false);
    let empty = Vec::new();
    // inputs in the order grep reads them: (name, data (None = stdin), print the name)
    let mut ins: Vec<(String, Option<Vec<u8>>, bool)> = Vec::new();
    if !recursive {
        if files.is_empty() { ins.push((String::new(), None, false)); }
        for f in files {
            match read_file(ctx, f) {
                Rd::Data(x) => ins.push((f.to_string(), Some(x), with_name)),
                Rd::NotFound => { err.extend_from_slice(format!("grep: {}: No such file or directory\n", f).as_bytes()); failed = true; }
                _ => return None,
            }
        }
    } else {
        // grep -r: a file operand is read as usual; a directory is walked in readdir order (fts without a comparison function),
        // symlinks below it are skipped. With at most one operand only files found below a directory get their name printed.
        let dot = ".".to_string();
        let implicit = files.is_empty();
        let ops: Vec<&String> = if implicit { vec![&dot] } else { files.to_vec() };
        let mut budget = (0usize, 0usize);
        for f in ops {
            if f.ends_with("//") { return None; }
            match resolve(ctx, f) {
                Res::Bail => return None,
                Res::NotFound => { err.extend_from_slice(format!("grep: {}: No such file or directory\n", f).as_bytes()); failed = true; }
                Res::Ok(p, _) => {
                    let md = std::fs::metadata(&p).ok()?;
                    if md.is_dir() {
                        if p == ctx.view.root { return None; } // the whole workspace (node_modules): too large to beat a memo hit
                        walk(&p, if implicit { "" } else { f.as_str() }, &includes, !no_name, &mut ins, &mut budget, 0)?;
                    } else {
                        if !includes.is_empty() { return None; }
                        match read_file(ctx, f) { Rd::Data(x) => ins.push((f.to_string(), Some(x), with_name)), _ => return None }
                    }
                }
            }
        }
    }
    for (name, data, named) in &ins {
        let with_name = *named;
        let f: Option<&String> = if data.is_some() { Some(name) } else { None };
        let d: &[u8] = match data { None => stdin.unwrap_or(&empty), Some(x) => x };
        // grep switches to "Binary file matches" on NUL or invalid text; case/word classes outside ASCII follow glibc tables
        let text = std::str::from_utf8(d).ok()?;
        if d.contains(&0) || ((icase || wordy) && !d.is_ascii()) { return None; }
        let name = f.map(|s| s.as_str()).unwrap_or("");
        let lines: Vec<&str> = { let mut v: Vec<&str> = text.split('\n').collect(); if v.last() == Some(&"") { v.pop(); } v };
        let mut cnt = 0usize;
        let mut last_printed: Option<usize> = None;
        let mut after_left = 0usize;
        let emit = |j: usize, sep: u8, out: &mut Vec<u8>| {
            if with_name { out.extend_from_slice(name.as_bytes()); out.push(sep); }
            if num_on { out.extend_from_slice((j + 1).to_string().as_bytes()); out.push(sep); }
            out.extend_from_slice(lines[j].as_bytes()); out.push(b'\n');
        };
        for (idx, line) in lines.iter().enumerate() {
            let sel = re.is_match(line) != invert;
            if sel { cnt += 1; any = true; }
            if count || list { continue; }
            if sel {
                let start = match last_printed { Some(lp) => (lp + 1).max(idx.saturating_sub(b_n)), None => idx.saturating_sub(b_n) };
                let adjacent = match last_printed { Some(lp) => start == lp + 1, None => false };
                if ctx_on && used && !adjacent { out.extend_from_slice(b"--\n"); }
                for j in start..idx { emit(j, b'-', &mut out); }
                emit(idx, b':', &mut out);
                last_printed = Some(idx); after_left = a_n; used = true;
            } else if after_left > 0 {
                emit(idx, b'-', &mut out); last_printed = Some(idx); after_left -= 1;
            }
            if out.len() > 16 << 20 { return None; }
        }
        if count { if with_name { out.extend_from_slice(format!("{}:", name).as_bytes()); } out.extend_from_slice(format!("{}\n", cnt).as_bytes()); }
        if list && cnt > 0 { out.extend_from_slice(format!("{}\n", name).as_bytes()); }
    }
    Some((out, err, if failed { 2 } else if any { 0 } else { 1 }))
}
