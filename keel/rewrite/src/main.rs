// keel-lint: a certified incremental driver for this repo's lint command
//   eslint --max-warnings=0 --ext .js,.ts,.tsx .
//
// It answers natively only for files where it is sure, and sends every other file to the real ESLint:
//   * a file whose bytes equal a certified (path, sha256) pair gets the certified messages, provided the only
//     cross-file rule (import/no-cycle) provably cannot change its answer (import-graph proof below);
//   * anything else (new content, tainted import cycles) is linted by the real ESLint, only those files;
//   * anything that could change config, resolution or the file set falls back to the full real command.
// Output (stylish formatter, stderr line, exit code) is rendered natively from certified + fresh messages.
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;

const EXTS: [&str; 4] = [".js", ".jsx", ".ts", ".tsx"];
const MODULE_EXTS: [&str; 6] = ["js", "jsx", "ts", "tsx", "mjs", "cjs"];
// Extensions whose *content* cannot influence lint results (they are never parsed by ESLint, its plugins,
// Prettier's config lookup or the import resolver). Adding or deleting such a file still forces a full run.
const INERT_EXTS: [&str; 30] = [
    "md", "mdx", "scss", "css", "svg", "png", "jpg", "jpeg", "gif", "ico", "woff", "woff2", "ttf", "otf", "snap",
    "html", "txt", "webp", "mp4", "webm", "pdf", "excalidraw", "excalidrawlib", "lock", "sh", "log", "map", "xml",
    "webmanifest", "wasm",
];

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
struct CertResult {
    messages: Vec<serde_json::Value>,
    error_count: u64,
    warning_count: u64,
    fixable_error_count: u64,
    fixable_warning_count: u64,
    #[serde(default)]
    stderr: String, // what ESLint's plugins print on stderr while linting this file (jsx-ast-utils noise)
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct Module {
    path: String,
    sha: String,
    sig: String,
    opaque: bool,
    edges: Vec<(String, bool)>, // (target repo path, type_only)
    target: Option<usize>,      // position in ESLint's own result order, None = not a lint target
    base: Option<CertResult>,   // None = clean at base
}

#[derive(Serialize, Deserialize)]
struct Manifest {
    version: u32,
    argv: Vec<String>,
    modules: Vec<Module>,
    tree: Vec<String>,
    sensitive: BTreeMap<String, String>,
}

fn sha_hex(bytes: &[u8]) -> String {
    let d = Sha256::digest(bytes);
    let mut s = String::with_capacity(64);
    for b in d.iter() {
        s.push_str(&format!("{:02x}", b));
    }
    s
}

fn ext_of(p: &str) -> &str {
    let name = p.rsplit('/').next().unwrap_or(p);
    match name.rfind('.') {
        Some(i) if i > 0 => &name[i + 1..],
        _ => "",
    }
}

fn is_module(p: &str) -> bool {
    MODULE_EXTS.contains(&ext_of(p))
}

fn is_configish(p: &str) -> bool {
    let name = p.rsplit('/').next().unwrap_or(p);
    name.starts_with(".eslint") || name.starts_with(".prettier") || name.starts_with("prettier.config")
        || name.starts_with(".babelrc") || name.starts_with("babel.config") || name == ".editorconfig"
        || name == ".browserslistrc" || name == ".npmrc"
}

fn is_inert(p: &str) -> bool {
    !is_configish(p) && INERT_EXTS.contains(&ext_of(p).to_ascii_lowercase().as_str())
}

fn walk_tree(root: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let it = walkdir::WalkDir::new(root).follow_links(false).into_iter().filter_entry(|e| {
        let n = e.file_name().to_string_lossy();
        !(e.file_type().is_dir() && (n == "node_modules" || n == ".git"))
    });
    for e in it.flatten() {
        if e.file_type().is_dir() {
            continue;
        }
        if let Ok(rel) = e.path().strip_prefix(root) {
            out.push(rel.to_string_lossy().to_string());
        }
    }
    out.sort();
    out
}

// ---------- import extraction ----------
struct Imports {
    sig: String,
    opaque: bool,
    parse_ok: bool,
    sources: Vec<(String, bool)>,
}

struct Rx {
    dyn_any: Regex,
    dyn_lit: Regex,
    req_lit: Regex,
    from_lit: Regex,
    bare_imp: Regex,
}

fn rx() -> Rx {
    let q = "['\"\x60]";
    Rx {
        dyn_any: Regex::new(r"\bimport\s*\(").unwrap(),
        dyn_lit: Regex::new(&format!(r"\bimport\s*\(\s*(?:/\*[^*]*\*/\s*)*{q}([^'\x22\x60\n$]+){q}\s*,?\s*\)")).unwrap(),
        req_lit: Regex::new(&format!(r"\brequire\s*\(\s*{q}([^'\x22\x60\n]+){q}")).unwrap(),
        from_lit: Regex::new(&format!(r"\bfrom\s*{q}([^'\x22\x60\n]+){q}")).unwrap(),
        bare_imp: Regex::new(&format!(r"\bimport\s*{q}([^'\x22\x60\n]+){q}")).unwrap(),
    }
}

fn extract(path: &str, src: &str, rx: &Rx) -> Imports {
    use oxc_ast::ast::{ImportDeclarationSpecifier, Statement};
    let mut sig = String::new();
    let mut sources: Vec<(String, bool)> = Vec::new();
    let mut parse_ok = true;
    {
        let allocator = oxc_allocator::Allocator::default();
        let st = if path.ends_with(".d.ts") {
            oxc_span::SourceType::d_ts()
        } else if path.ends_with(".tsx") {
            oxc_span::SourceType::tsx()
        } else if path.ends_with(".ts") {
            oxc_span::SourceType::ts()
        } else {
            oxc_span::SourceType::jsx()
        };
        let ret = oxc_parser::Parser::new(&allocator, src, st).parse();
        if ret.panicked || !ret.errors.is_empty() {
            parse_ok = false;
        }
        for stmt in ret.program.body.iter() {
            match stmt {
                Statement::ImportDeclaration(d) => {
                    let decl_type = d.import_kind.is_type();
                    let mut flags = String::new();
                    let mut all_type = false;
                    if let Some(specs) = &d.specifiers {
                        all_type = !specs.is_empty();
                        for s in specs.iter() {
                            match s {
                                ImportDeclarationSpecifier::ImportSpecifier(s) => {
                                    if s.import_kind.is_type() {
                                        flags.push('t');
                                    } else {
                                        flags.push('s');
                                        all_type = false;
                                    }
                                }
                                ImportDeclarationSpecifier::ImportDefaultSpecifier(_) => {
                                    flags.push('d');
                                    all_type = false;
                                }
                                ImportDeclarationSpecifier::ImportNamespaceSpecifier(_) => {
                                    flags.push('n');
                                    all_type = false;
                                }
                            }
                        }
                    } else {
                        flags.push('0');
                    }
                    let src_v = d.source.value.as_str().to_string();
                    sig.push_str(&format!("I|{}|{}|{}\n", src_v, decl_type as u8, flags));
                    sources.push((src_v, decl_type || all_type));
                }
                Statement::ExportNamedDeclaration(d) => {
                    if let Some(s) = &d.source {
                        let t = d.export_kind.is_type();
                        let src_v = s.value.as_str().to_string();
                        sig.push_str(&format!("E|{}|{}\n", src_v, t as u8));
                        sources.push((src_v, t));
                    }
                }
                Statement::ExportAllDeclaration(d) => {
                    let t = d.export_kind.is_type();
                    let src_v = d.source.value.as_str().to_string();
                    sig.push_str(&format!("A|{}|{}\n", src_v, t as u8));
                    sources.push((src_v, t));
                }
                _ => {}
            }
        }
    }
    // Dynamic import() and require(): textual superset (may match inside comments or strings, which only
    // adds edges, never removes them).
    let n_dyn_any = rx.dyn_any.find_iter(src).count();
    let mut dyns: Vec<String> = rx.dyn_lit.captures_iter(src).map(|c| c[1].to_string()).collect();
    let opaque = dyns.len() != n_dyn_any;
    let mut reqs: Vec<String> = rx.req_lit.captures_iter(src).map(|c| c[1].to_string()).collect();
    dyns.sort();
    reqs.sort();
    for d in &dyns {
        sig.push_str(&format!("D|{}\n", d));
        sources.push((d.clone(), false));
    }
    for r in &reqs {
        sig.push_str(&format!("R|{}\n", r));
        sources.push((r.clone(), false));
    }
    if opaque {
        sig.push_str(&format!("OPAQUE|{}\n", n_dyn_any));
    }
    if !parse_ok {
        // The real parser may accept what oxc rejects: never trust this signature, and add a textual
        // superset of static import sources so no edge is lost.
        sig = format!("PARSEFAIL\n{}", sig);
        for c in rx.from_lit.captures_iter(src) {
            sources.push((c[1].to_string(), false));
        }
        for c in rx.bare_imp.captures_iter(src) {
            sources.push((c[1].to_string(), false));
        }
    }
    Imports { sig, opaque, parse_ok, sources }
}

// ---------- resolution (node algorithm, superset: every existing candidate) ----------
fn normalize(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn push_rel(root: &Path, p: &Path, out: &mut Vec<String>) {
    let real = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    if let Ok(rel) = real.strip_prefix(root) {
        let s = rel.to_string_lossy().to_string();
        if !s.split('/').any(|c| c == "node_modules") {
            out.push(s);
        }
    }
}

fn load_candidates(root: &Path, base: &Path, out: &mut Vec<String>, depth: u8) {
    if base.is_file() {
        push_rel(root, base, out);
    }
    for e in EXTS {
        let mut s = base.as_os_str().to_os_string();
        s.push(e);
        let p = PathBuf::from(s);
        if p.is_file() {
            push_rel(root, &p, out);
        }
    }
    if base.is_dir() {
        if depth == 0 {
            if let Ok(txt) = fs::read_to_string(base.join("package.json")) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
                    for key in ["main", "module", "types", "typings", "source"] {
                        if let Some(m) = v.get(key).and_then(|m| m.as_str()) {
                            load_candidates(root, &normalize(&base.join(m)), out, 1);
                        }
                    }
                }
            }
        }
        for e in EXTS {
            let p = base.join(format!("index{}", e));
            if p.is_file() {
                push_rel(root, &p, out);
            }
        }
    }
}

fn resolve(root: &Path, from_rel: &str, spec: &str) -> Vec<String> {
    let mut out = Vec::new();
    let spec = spec.split('?').next().unwrap_or(spec); // vite-style ?query suffixes
    let spec = spec.rsplit('!').next().unwrap_or(spec); // webpack loader prefixes
    if spec.is_empty() {
        return out;
    }
    let from_abs = root.join(from_rel);
    let dir = from_abs.parent().unwrap_or(root).to_path_buf();
    if spec.starts_with('.') || spec.starts_with('/') {
        let base = if spec.starts_with('/') { PathBuf::from(spec) } else { normalize(&dir.join(spec)) };
        load_candidates(root, &base, &mut out, 0);
    } else {
        let mut parts = spec.split('/');
        let first = parts.next().unwrap_or("");
        let pkg = if first.starts_with('@') { format!("{}/{}", first, parts.next().unwrap_or("")) } else { first.to_string() };
        let sub = &spec[pkg.len().min(spec.len())..];
        let sub = sub.trim_start_matches('/');
        let mut cur: Option<&Path> = Some(dir.as_path());
        while let Some(d) = cur {
            let cand = d.join("node_modules").join(&pkg);
            if cand.exists() {
                if let Ok(real) = fs::canonicalize(&cand) {
                    let inside = real.strip_prefix(root).map(|r| !r.components().any(|c| c.as_os_str() == "node_modules")).unwrap_or(false);
                    if inside {
                        let base = if sub.is_empty() { real.clone() } else { normalize(&real.join(sub)) };
                        load_candidates(root, &base, &mut out, 0);
                    }
                }
                break;
            }
            if d == root {
                break;
            }
            cur = d.parent();
        }
    }
    out.sort();
    out.dedup();
    out
}

fn resolve_all(root: &Path, from_rel: &str, sources: &[(String, bool)]) -> Vec<(String, bool)> {
    let mut m: BTreeMap<String, bool> = BTreeMap::new();
    for (s, t) in sources {
        for r in resolve(root, from_rel, s) {
            let e = m.entry(r).or_insert(true);
            *e = *e && *t;
        }
    }
    m.into_iter().collect()
}

// ---------- SCC (iterative Tarjan) ----------
fn scc(n: usize, adj: &[Vec<usize>]) -> Vec<usize> {
    let mut index = vec![usize::MAX; n];
    let mut low = vec![0usize; n];
    let mut on = vec![false; n];
    let mut comp = vec![usize::MAX; n];
    let mut stack: Vec<usize> = Vec::new();
    let mut next = 0usize;
    let mut ncomp = 0usize;
    for s in 0..n {
        if index[s] != usize::MAX {
            continue;
        }
        let mut call: Vec<(usize, usize)> = vec![(s, 0)];
        index[s] = next;
        low[s] = next;
        next += 1;
        stack.push(s);
        on[s] = true;
        while let Some(&mut (v, ref mut i)) = call.last_mut() {
            if *i < adj[v].len() {
                let w = adj[v][*i];
                *i += 1;
                if index[w] == usize::MAX {
                    index[w] = next;
                    low[w] = next;
                    next += 1;
                    stack.push(w);
                    on[w] = true;
                    call.push((w, 0));
                } else if on[w] {
                    low[v] = low[v].min(index[w]);
                }
            } else {
                call.pop();
                if let Some(&(p, _)) = call.last() {
                    low[p] = low[p].min(low[v]);
                }
                if low[v] == index[v] {
                    loop {
                        let w = stack.pop().unwrap();
                        on[w] = false;
                        comp[w] = ncomp;
                        if w == v {
                            break;
                        }
                    }
                    ncomp += 1;
                }
            }
        }
    }
    comp
}

// ---------- stylish formatter (ESLint 7.32 lib/cli-engine/formatters/stylish.js + text-table, no colour) ----------
fn js_len(s: &str) -> usize {
    s.encode_utf16().count()
}
fn is_js_ws(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{0b}' | '\u{0c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}
fn plural(word: &str, n: u64) -> String {
    if n == 1 { word.to_string() } else { format!("{}s", word) }
}

fn stylish(results: &[(String, &CertResult)]) -> (String, u64, u64) {
    let pos = Regex::new(r"([0-9]+)[\t\n\x0b\x0c\r \u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}]+([0-9]+)").unwrap();
    let mut out = String::from("\n");
    let (mut ec, mut wc, mut fec, mut fwc) = (0u64, 0u64, 0u64, 0u64);
    for (path, r) in results {
        if r.messages.is_empty() {
            continue;
        }
        ec += r.error_count;
        wc += r.warning_count;
        fec += r.fixable_error_count;
        fwc += r.fixable_warning_count;
        out.push_str(path);
        out.push('\n');
        let rows: Vec<[String; 6]> = r
            .messages
            .iter()
            .map(|m| {
                let fatal = m.get("fatal").and_then(|v| v.as_bool()).unwrap_or(false);
                let sev = m.get("severity").and_then(|v| v.as_u64()).unwrap_or(0);
                let ty = if fatal || sev == 2 { "error" } else { "warning" };
                let line = m.get("line").and_then(|v| v.as_u64()).unwrap_or(0);
                let col = m.get("column").and_then(|v| v.as_u64()).unwrap_or(0);
                let mut msg = m.get("message").and_then(|v| v.as_str()).unwrap_or("").to_string();
                // message.replace(/([^ ])\.$/u, "$1")
                if msg.ends_with('.') {
                    let before = msg[..msg.len() - 1].chars().last();
                    if let Some(b) = before {
                        if b != ' ' {
                            msg.pop();
                        }
                    }
                }
                let rule = m.get("ruleId").and_then(|v| v.as_str()).unwrap_or("").to_string();
                [String::new(), line.to_string(), col.to_string(), ty.to_string(), msg, rule]
            })
            .collect();
        let mut sizes = [0usize; 6];
        for row in &rows {
            for (i, c) in row.iter().enumerate() {
                sizes[i] = sizes[i].max(js_len(c));
            }
        }
        let mut table_lines: Vec<String> = Vec::new();
        for row in &rows {
            let mut cells: Vec<String> = Vec::new();
            for (i, c) in row.iter().enumerate() {
                let pad = " ".repeat(sizes[i] - js_len(c));
                if i == 1 { cells.push(format!("{}{}", pad, c)); } else { cells.push(format!("{}{}", c, pad)); }
            }
            let joined = cells.join("  ");
            table_lines.push(joined.trim_end_matches(is_js_ws).to_string());
        }
        let table = table_lines.join("\n");
        let fixed: Vec<String> = table.split('\n').map(|el| pos.replace(el, "$1:$2").to_string()).collect();
        out.push_str(&fixed.join("\n"));
        out.push_str("\n\n");
    }
    let total = ec + wc;
    if total == 0 {
        return (String::new(), 0, 0);
    }
    out.push_str(&format!("\u{2716} {}{} ({}{}, {}{})\n", total, plural(" problem", total), ec, plural(" error", ec), wc, plural(" warning", wc)));
    if fec > 0 || fwc > 0 {
        out.push_str(&format!("  {}{} and {}{} potentially fixable with the \x60--fix\x60 option.\n", fec, plural(" error", fec), fwc, plural(" warning", fwc)));
    }
    (out, ec, wc)
}

// ---------- real ESLint ----------
fn eslint_bin(root: &Path) -> PathBuf {
    root.join("node_modules/.bin/eslint")
}

fn full_fallback(root: &Path, argv: &[String], reason: &str, stats: &mut serde_json::Value, t0: Instant) -> i32 {
    let st = Command::new(eslint_bin(root)).args(argv).current_dir(root).status();
    let code = st.ok().and_then(|s| s.code()).unwrap_or(2);
    stats["mode"] = "full".into();
    stats["reason"] = reason.into();
    stats["ms_total"] = (t0.elapsed().as_millis() as u64).into();
    code
}

fn cert_key(path: &str, sha: &str) -> String {
    sha_hex(format!("{}\0{}", path, sha).as_bytes())
}

fn has_cycle_msg(r: &CertResult) -> bool {
    r.messages.iter().any(|m| m.get("ruleId").and_then(|v| v.as_str()) == Some("import/no-cycle"))
}

fn parse_eslint_json(root: &Path, txt: &str) -> Option<HashMap<String, CertResult>> {
    let v: serde_json::Value = serde_json::from_str(txt).ok()?;
    let arr = v.as_array()?;
    let mut m = HashMap::new();
    for r in arr {
        let fp = r.get("filePath")?.as_str()?;
        let rel = Path::new(fp).strip_prefix(root).ok()?.to_string_lossy().to_string();
        let c = CertResult {
            messages: r.get("messages")?.as_array()?.clone(),
            error_count: r.get("errorCount")?.as_u64()?,
            warning_count: r.get("warningCount")?.as_u64()?,
            fixable_error_count: r.get("fixableErrorCount")?.as_u64()?,
            fixable_warning_count: r.get("fixableWarningCount")?.as_u64()?,
            stderr: String::new(),
        };
        m.insert(rel, c);
    }
    Some(m)
}

fn certify(root: &Path, eslint_json: &Path, noise_json: Option<&Path>, out: &Path, argv: Vec<String>) {
    let noise: HashMap<String, String> = noise_json.and_then(|p| fs::read(p).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let root = fs::canonicalize(root).unwrap();
    let txt = fs::read_to_string(eslint_json).expect("eslint json");
    let v: serde_json::Value = serde_json::from_str(&txt).expect("json");
    let res = parse_eslint_json(&root, &txt).expect("eslint json shape");
    let order: Vec<String> = v.as_array().unwrap().iter()
        .map(|r| Path::new(r["filePath"].as_str().unwrap()).strip_prefix(&root).unwrap().to_string_lossy().to_string()).collect();
    let order_ix: HashMap<&str, usize> = order.iter().enumerate().map(|(i, p)| (p.as_str(), i)).collect();
    let tree = walk_tree(&root);
    let r = rx();
    let mut modules: Vec<Module> = tree.par_iter().filter(|p| is_module(p)).map(|p| {
        let bytes = fs::read(root.join(p)).unwrap_or_default();
        let src = String::from_utf8_lossy(&bytes).to_string();
        let r = rx();
        let imp = extract(p, &src, &r);
        let edges = resolve_all(&root, p, &imp.sources);
        let target = order_ix.get(p.as_str()).copied();
        let mut base = target.and_then(|_| res.get(p)).cloned();
        if let Some(b) = base.as_mut() { b.stderr = noise.get(p).cloned().unwrap_or_default(); }
        let base = base.filter(|c| !c.messages.is_empty() || !c.stderr.is_empty());
        if !imp.parse_ok { eprintln!("certify: oxc could not parse {} (textual import superset used)", p); }
        Module { path: p.clone(), sha: sha_hex(&bytes), sig: imp.sig, opaque: imp.opaque, edges, target, base }
    }).collect();
    let _ = r;
    modules.sort_by(|a, b| a.path.cmp(&b.path));
    let known: HashSet<&str> = modules.iter().map(|m| m.path.as_str()).collect();
    for o in &order {
        if !known.contains(o.as_str()) { panic!("ESLint linted {} but the tree walk did not find it", o); }
    }
    let sensitive: BTreeMap<String, String> = tree.par_iter().filter(|p| !is_module(p) && !is_inert(p))
        .map(|p| (p.clone(), sha_hex(&fs::read(root.join(p)).unwrap_or_default()))).collect();
    let n_targets = modules.iter().filter(|m| m.target.is_some()).count();
    let n_dirty_base = modules.iter().filter(|m| m.base.is_some()).count();
    let n_edges: usize = modules.iter().map(|m| m.edges.len()).sum();
    let n_opaque = modules.iter().filter(|m| m.opaque).count();
    eprintln!("certify: {} tree files, {} modules, {} lint targets ({} with messages at base), {} edges, {} opaque-import modules, {} sensitive files",
        tree.len(), modules.len(), n_targets, n_dirty_base, n_edges, n_opaque, sensitive.len());
    let man = Manifest { version: 1, argv, modules, tree, sensitive };
    fs::write(out, serde_json::to_vec(&man).unwrap()).unwrap();
}

struct Graph {
    comp: Vec<usize>,
    comp_size: Vec<usize>,
    self_loop: Vec<bool>,
}

fn build_graph(n: usize, edges: &[Vec<usize>]) -> Graph {
    let comp = scc(n, edges);
    let ncomp = comp.iter().copied().max().map(|m| m + 1).unwrap_or(0);
    let mut comp_size = vec![0usize; ncomp];
    for c in &comp { comp_size[*c] += 1; }
    let self_loop: Vec<bool> = (0..n).map(|i| edges[i].contains(&i)).collect();
    Graph { comp, comp_size, self_loop }
}

fn run(root: &Path, manifest_path: &Path, certs: Option<&Path>, stats_path: Option<&Path>, argv: &[String]) -> i32 {
    let t0 = Instant::now();
    let root = fs::canonicalize(root).unwrap();
    let mut stats = serde_json::json!({});
    let code = run_inner(&root, manifest_path, certs, argv, &mut stats, t0);
    stats["exit"] = code.into();
    if let Some(p) = stats_path {
        let _ = fs::write(p, serde_json::to_vec(&stats).unwrap());
    }
    if std::env::var("KEEL_LINT_VERBOSE").is_ok() {
        eprintln!("keel-lint: {}", stats);
    }
    code
}

/// Ask the warm ESLint daemon (socket in KEEL_ESLINTD). None on any problem: the caller then spawns real ESLint.
fn daemon_lint(files: &[&str], nocycle_off: bool) -> Option<(String, String, i32)> {
    use std::io::{Read, Write};
    let sock = std::env::var("KEEL_ESLINTD").ok()?;
    let mut s = std::os::unix::net::UnixStream::connect(&sock).ok()?;
    s.set_read_timeout(Some(std::time::Duration::from_secs(180))).ok()?;
    let req = serde_json::json!({"files": files, "nocycle_off": nocycle_off});
    s.write_all(req.to_string().as_bytes()).ok()?;
    s.shutdown(std::net::Shutdown::Write).ok()?;
    let mut buf = String::new();
    s.read_to_string(&mut buf).ok()?;
    let v: serde_json::Value = serde_json::from_str(&buf).ok()?;
    if !v.get("ok")?.as_bool()? { return None; }
    Some((v.get("json")?.as_str()?.to_string(), v.get("stderr")?.as_str()?.to_string(), v.get("code")?.as_i64()? as i32))
}

fn run_inner(root: &Path, manifest_path: &Path, certs: Option<&Path>, argv: &[String], stats: &mut serde_json::Value, t0: Instant) -> i32 {
    let man: Manifest = match fs::read(manifest_path).ok().and_then(|b| serde_json::from_slice(&b).ok()) {
        Some(m) => m,
        None => return full_fallback(root, argv, "no-manifest", stats, t0),
    };
    // Certified invocations: [--max-warnings=0] [--ext .js,.ts,.tsx] <one path>, where the path is ".", a directory
    // (both need --ext, ESLint's default is .js only) or one lint-target file. Everything else: the real command.
    let req = match parse_argv(argv) {
        Some(r) => r,
        None => return full_fallback(root, argv, "argv-not-certified", stats, t0),
    };
    let _ = &man.argv;
    let abs_sel = root.join(&req.path);
    let sel_all = req.path == ".";
    let sel_dir = !sel_all && abs_sel.is_dir();
    if (sel_all || sel_dir) && !req.ext {
        return full_fallback(root, argv, "argv-not-certified:dir-without-ext", stats, t0);
    }
    let dir_prefix = format!("{}/", req.path);
    let selected = |p: &str| sel_all || (sel_dir && p.starts_with(&dir_prefix)) || (!sel_dir && p == req.path);
    let include_type_edges = std::env::var("KEEL_GRAPH").map(|v| v == "super").unwrap_or(false);
    let nocycle_opt = std::env::var("KEEL_NOCYCLE_OPT").map(|v| v != "0").unwrap_or(true);
    // 1. file set must be exactly the certified one
    let tree = walk_tree(root);
    if tree != man.tree {
        return full_fallback(root, argv, "tree-changed", stats, t0);
    }
    // 2. nothing that feeds config or resolution may have changed
    let sens_changed = man.sensitive.par_iter().find_any(|(p, sha)| {
        fs::read(root.join(p)).map(|b| &sha_hex(&b) != *sha).unwrap_or(true)
    });
    if let Some((p, _)) = sens_changed {
        return full_fallback(root, argv, &format!("config-or-data-changed:{}", p), stats, t0);
    }
    // 3. hash modules
    let cur: Vec<(String, Option<Vec<u8>>)> = man.modules.par_iter().map(|m| {
        let b = fs::read(root.join(&m.path)).unwrap_or_default();
        let s = sha_hex(&b);
        if s == m.sha { (s, None) } else { (s, Some(b)) }
    }).collect();
    let n = man.modules.len();
    let ix: HashMap<&str, usize> = man.modules.iter().enumerate().map(|(i, m)| (m.path.as_str(), i)).collect();
    let mut changed: Vec<usize> = Vec::new();
    for (i, (_, b)) in cur.iter().enumerate() {
        if b.is_some() {
            if man.modules[i].target.is_none() {
                return full_fallback(root, argv, &format!("non-target-module-changed:{}", man.modules[i].path), stats, t0);
            }
            changed.push(i);
        }
    }
    // 4. import graph of the workspace: certified edges for unchanged files, fresh ones for changed files
    let r = rx();
    let mut d_imp: HashSet<usize> = HashSet::new();
    let mut new_edges: HashMap<usize, Vec<(String, bool)>> = HashMap::new();
    for &i in &changed {
        let m = &man.modules[i];
        let src = String::from_utf8_lossy(cur[i].1.as_ref().unwrap()).to_string();
        let imp = extract(&m.path, &src, &r);
        if imp.opaque && imp.sig != m.sig {
            return full_fallback(root, argv, &format!("opaque-dynamic-import-changed:{}", m.path), stats, t0);
        }
        if !imp.parse_ok {
            // A file that does not parse makes eslint-plugin-import print "Error while parsing" on stderr
            // from every file that imports it (found by the oracle, mutant kind dropBrace): not ours to answer.
            return full_fallback(root, argv, &format!("changed-file-parse-error:{}", m.path), stats, t0);
        }
        if imp.sig != m.sig {
            d_imp.insert(i);
        }
        let mut e = resolve_all(root, &m.path, &imp.sources);
        if !imp.parse_ok {
            // keep certified edges too: we do not know which of the two edge sets the real parser sees
            for (p, t) in &m.edges { e.push((p.clone(), *t)); }
        }
        new_edges.insert(i, e);
    }
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    for (i, m) in man.modules.iter().enumerate() {
        let es = new_edges.get(&i).unwrap_or(&m.edges);
        for (p, t) in es {
            if *t && !include_type_edges { continue; }
            if let Some(&j) = ix.get(p.as_str()) { adj[i].push(j); }
        }
    }
    let g = build_graph(n, &adj);
    let in_cycle = |i: usize| g.comp_size[g.comp[i]] > 1 || g.self_loop[i];
    let tainted: HashSet<usize> = d_imp.iter().filter(|&&i| in_cycle(i)).map(|&i| g.comp[i]).collect();
    // 5. decide per lint target
    let mut targets: Vec<usize> = (0..n).filter(|&i| man.modules[i].target.is_some() && selected(&man.modules[i].path)).collect();
    targets.sort_by_key(|&i| man.modules[i].target.unwrap());
    if targets.is_empty() {
        return full_fallback(root, argv, "argv-not-certified:no-certified-target-selected", stats, t0);
    }
    let changed_set: HashSet<usize> = changed.iter().copied().collect();
    let mut decided: HashMap<usize, CertResult> = HashMap::new();
    let mut dirty: Vec<usize> = Vec::new();
    let (mut fast_base, mut cert_hits, mut dirty_taint) = (0u64, 0u64, 0u64);
    let empty = CertResult::default();
    for &i in &targets {
        let m = &man.modules[i];
        if !changed_set.contains(&i) {
            if tainted.contains(&g.comp[i]) {
                dirty.push(i);
                dirty_taint += 1;
            } else if let Some(b) = &m.base {
                if has_cycle_msg(b) { dirty.push(i); } else { decided.insert(i, b.clone()); fast_base += 1; }
            } else {
                fast_base += 1;
            }
        } else {
            let mut hit = false;
            if !in_cycle(i) {
                if let Some(cd) = certs {
                    let p = cd.join(format!("{}.json", cert_key(&m.path, &cur[i].0)));
                    if let Some(c) = fs::read(&p).ok().and_then(|b| serde_json::from_slice::<CertResult>(&b).ok()) {
                        if !has_cycle_msg(&c) {
                            decided.insert(i, c);
                            hit = true;
                            cert_hits += 1;
                        }
                    }
                }
            }
            if !hit { dirty.push(i); }
        }
    }
    let ms_native = t0.elapsed().as_millis() as u64;
    stats["targets"] = targets.len().into();
    stats["changed"] = changed.len().into();
    stats["import_changed"] = d_imp.len().into();
    stats["fast_base"] = fast_base.into();
    stats["cert_hits"] = cert_hits.into();
    stats["fallback_files"] = dirty.len().into();
    stats["fallback_tainted_unchanged"] = dirty_taint.into();
    stats["ms_native"] = ms_native.into();
    // 6. real ESLint for the files we are not sure about
    let mut ms_eslint = 0u64;
    if !dirty.is_empty() {
        let te = Instant::now();
        let mut cmd = Command::new(eslint_bin(root));
        cmd.current_dir(root).args(["--ext", ".js,.ts,.tsx", "-f", "json"]);
        // import/no-cycle is the only rule that reads other files. When no dirty file lies on any import
        // cycle of the workspace graph the rule cannot report, so skip its whole-graph parse.
        let any_cycle = dirty.iter().any(|&i| in_cycle(i));
        if nocycle_opt && !any_cycle {
            cmd.args(["--rule", "import/no-cycle: off"]);
            stats["nocycle_skipped"] = true.into();
        }
        for &i in &dirty { cmd.arg(&man.modules[i].path); }
        // a warm ESLint (eslintd.cjs) answers the same question without the ~1.2 s node + config start-up;
        // anything short of a clean answer from it falls through to spawning the real binary.
        let files: Vec<&str> = dirty.iter().map(|&i| man.modules[i].path.as_str()).collect();
        // (only when import/no-cycle is provably silent: the plugin keeps a process-lifetime graph cache for that rule)
        let warm = if nocycle_opt && !any_cycle { daemon_lint(&files, true) } else { None };
        stats["eslint_via"] = (if warm.is_some() { "daemon" } else { "spawn" }).into();
        let res: Option<(String, String, i32)> = match warm {
            Some(x) => Some(x),
            None => cmd.stdin(Stdio::null()).stderr(Stdio::piped()).stdout(Stdio::piped()).output().ok().map(|o| {
                (String::from_utf8_lossy(&o.stdout).to_string(), String::from_utf8_lossy(&o.stderr).to_string(), o.status.code().unwrap_or(2))
            }),
        };
        let mut fresh_noise = String::new();
        let parsed = res.and_then(|(out, err, code)| {
            if code > 1 { return None; }
            fresh_noise = err;
            parse_eslint_json(root, &out)
        });
        let mut parsed = match parsed {
            Some(p) => p,
            None => return full_fallback(root, argv, "eslint-json-failed", stats, t0),
        };
        let fatal = parsed.values().any(|c| c.messages.iter().any(|m| m.get("fatal").and_then(|v| v.as_bool()).unwrap_or(false)));
        if fatal {
            return full_fallback(root, argv, "fatal-parse-error-in-real-eslint", stats, t0);
        }
        if let Some(s) = fresh_noise.strip_suffix("ESLint found too many warnings (maximum: 0).\n") { fresh_noise = s.to_string(); }
        if !fresh_noise.is_empty() {
            // stderr noise from the fresh run can only be placed exactly when it belongs to a single file
            // and no certified file carries noise of its own; otherwise use the full real command.
            let certified_noise = decided.values().any(|c| !c.stderr.is_empty());
            if dirty.len() == 1 && !certified_noise {
                if let Some(c) = parsed.get_mut(&man.modules[dirty[0]].path) { c.stderr = fresh_noise.clone(); }
            } else {
                return full_fallback(root, argv, "stderr-noise-not-attributable", stats, t0);
            }
        }
        for &i in &dirty {
            let m = &man.modules[i];
            match parsed.get(&m.path) {
                Some(c) => {
                    if let Some(cd) = certs {
                        if changed_set.contains(&i) && !has_cycle_msg(c) && std::env::var("KEEL_NO_LEARN").is_err() {
                            let _ = fs::create_dir_all(cd);
                            let p = cd.join(format!("{}.json", cert_key(&m.path, &cur[i].0)));
                            let tmp = cd.join(format!("{}.tmp{}", cert_key(&m.path, &cur[i].0), std::process::id()));
                            if fs::write(&tmp, serde_json::to_vec(c).unwrap()).is_ok() { let _ = fs::rename(&tmp, &p); }
                        }
                    }
                    decided.insert(i, c.clone());
                }
                None => return full_fallback(root, argv, "eslint-json-missing-file", stats, t0),
            }
        }
        ms_eslint = te.elapsed().as_millis() as u64;
    }
    // 7. render exactly like the ESLint CLI
    let rendered: Vec<(String, &CertResult)> = targets.iter().map(|&i| {
        (root.join(&man.modules[i].path).to_string_lossy().to_string(), decided.get(&i).unwrap_or(&empty))
    }).collect();
    let (out, ec, wc) = stylish(&rendered);
    {
        let mut se = std::io::stderr().lock();
        for (_, c) in &rendered { if !c.stderr.is_empty() { let _ = se.write_all(c.stderr.as_bytes()); } }
        let _ = se.flush();
    }
    if !out.is_empty() {
        let mut so = std::io::stdout().lock();
        let _ = so.write_all(out.as_bytes());
        let _ = so.write_all(b"\n");
        let _ = so.flush();
    }
    let too_many = req.max_warnings0 && wc > 0;
    if ec == 0 && too_many {
        eprintln!("ESLint found too many warnings (maximum: 0).");
    }
    stats["mode"] = (if dirty.is_empty() { "native" } else { "mixed" }).into();
    stats["ms_eslint"] = ms_eslint.into();
    stats["ms_total"] = (t0.elapsed().as_millis() as u64).into();
    if ec > 0 || too_many { 1 } else { 0 }
}

struct Req {
    max_warnings0: bool,
    ext: bool,
    path: String,
}

fn parse_argv(argv: &[String]) -> Option<Req> {
    let (mut mw, mut ext) = (false, false);
    let mut paths: Vec<&str> = Vec::new();
    let mut i = 0;
    while i < argv.len() {
        let a = argv[i].as_str();
        if a == "--max-warnings=0" {
            mw = true;
        } else if a == "--max-warnings" && argv.get(i + 1).map(|s| s.as_str()) == Some("0") {
            mw = true;
            i += 1;
        } else if a == "--ext=.js,.ts,.tsx" {
            ext = true;
        } else if a == "--ext" && argv.get(i + 1).map(|s| s.as_str()) == Some(".js,.ts,.tsx") {
            ext = true;
            i += 1;
        } else if a.starts_with('-') {
            return None;
        } else {
            paths.push(a);
        }
        i += 1;
    }
    if paths.len() != 1 {
        return None;
    }
    let mut p = paths[0];
    if p.starts_with('/') || p.chars().any(|c| "*?[]{}!()\\".contains(c)) {
        return None;
    }
    while let Some(r) = p.strip_prefix("./") { p = r; }
    let p = p.trim_end_matches('/');
    let p = if p.is_empty() { "." } else { p };
    if p.split('/').any(|c| c == ".." || (c == "." && p != ".") || c.is_empty()) {
        return None;
    }
    Some(Req { max_warnings0: mw, ext, path: p.to_string() })
}

fn graph_report(manifest_path: &Path) {
    let man: Manifest = serde_json::from_slice(&fs::read(manifest_path).unwrap()).unwrap();
    let n = man.modules.len();
    let ix: HashMap<&str, usize> = man.modules.iter().enumerate().map(|(i, m)| (m.path.as_str(), i)).collect();
    for inc in [false, true] {
        let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
        let mut ne = 0;
        for (i, m) in man.modules.iter().enumerate() {
            for (p, t) in &m.edges {
                if *t && !inc { continue; }
                if let Some(&j) = ix.get(p.as_str()) { adj[i].push(j); ne += 1; }
            }
        }
        let g = build_graph(n, &adj);
        let mut sizes: Vec<usize> = g.comp_size.iter().copied().filter(|&s| s > 1).collect();
        sizes.sort_by(|a, b| b.cmp(a));
        let in_cyc = (0..n).filter(|&i| g.comp_size[g.comp[i]] > 1 || g.self_loop[i]).count();
        println!("graph type_edges={} modules={} edges={} modules_on_cycles={} nontrivial_scc_sizes={:?}", inc, n, ne, in_cyc, &sizes[..sizes.len().min(12)]);
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let get = |name: &str| -> Option<String> {
        args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
    };
    match args.get(1).map(|s| s.as_str()) {
        Some("certify") => {
            let argv: Vec<String> = vec!["--max-warnings=0".into(), "--ext".into(), ".js,.ts,.tsx".into(), ".".into()];
            let noise = get("--noise-json").map(PathBuf::from);
            certify(Path::new(&get("--root").expect("--root")), Path::new(&get("--eslint-json").expect("--eslint-json")), noise.as_deref(), Path::new(&get("--out").expect("--out")), argv);
        }
        Some("graph") => graph_report(Path::new(&get("--manifest").expect("--manifest"))),
        Some("eslint") => {
            // drop-in: keel-lint eslint <eslint args...>   (cwd = repo root)
            let root = std::env::var("KEEL_ROOT").map(PathBuf::from).unwrap_or_else(|_| std::env::current_dir().unwrap());
            let manifest = std::env::var("KEEL_MANIFEST").unwrap_or_else(|_| "/home/user/rw/manifest.json".into());
            let certs = std::env::var("KEEL_CERTS").ok().map(PathBuf::from);
            let stats = std::env::var("KEEL_STATS").ok().map(PathBuf::from);
            let code = run(&root, Path::new(&manifest), certs.as_deref(), stats.as_deref(), &args[2..]);
            std::process::exit(code);
        }
        _ => {
            eprintln!("usage: keel-lint certify --root R --eslint-json base.json --out manifest.json | keel-lint graph --manifest M | keel-lint eslint <args>");
            std::process::exit(2);
        }
    }
}
