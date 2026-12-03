"""memo/lintsplit.py: per-file units for 'pnpm test:code' (ESLint 7).
A base run (shim build mode) records every file's result and side output. For a session we re-lint only:
  - every changed lintable file, and
  - if a changed file's import statements changed: every file in its strongly connected component of the old-or-new
    import graph (import/no-cycle is the only cross-file rule enabled; a cycle through F that uses D means F and D share an SCC).
Edges: regex over import/export-from, import(), require(), bare import; type-only imports skipped (no-cycle ignores them);
workspace packages (@excalidraw/<pkg>) do not resolve with the configured node resolver (main = dist/, absent) -> no edge,
unless a dist/ exists (then every file of the package, over-approximated). New/deleted source files or config change -> fallback."""
import os, re
SRC_EXT = ('.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs')
SKIP_DIRS = {'node_modules', '.git', 'build', 'dist', 'dev-dist', 'coverage'}
CONFIG_RE = re.compile(r'(^|/)(\.eslintrc[^/]*|\.eslintignore|package\.json|tsconfig[^/]*\.json|eslintrc\.base\.json|pnpm-lock\.yaml|\.prettierrc[^/]*)$')
STMT_RE = re.compile(r'''\b(?:import|export)\b[^;'"]*?\bfrom\s*['"][^'"\n]+['"]|\bimport\s*\(\s*['"][^'"\n]+['"]\s*\)|\brequire\s*\(\s*['"][^'"\n]+['"]\s*\)|\bimport\s*['"][^'"\n]+['"]''')
SPEC_IN = re.compile(r'''['"]([^'"\n]+)['"]\s*\)?$''')
TYPE_ONLY = re.compile(r'^(?:import|export)\s+type\s+(?!from\b)')
RES_EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.d.ts', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']

def import_sig(text):
    return [' '.join(m.split()) for m in STMT_RE.findall(text)]

class Graph:
    def __init__(self, base_dir):
        self.base = base_dir
        self.nodes = set()
        for dp, dns, fns in os.walk(base_dir):
            dns[:] = [d for d in dns if d not in SKIP_DIRS]
            rd = os.path.relpath(dp, base_dir)
            for f in fns:
                if f.endswith(SRC_EXT): self.nodes.add(f if rd == '.' else os.path.join(rd, f))
        self.pkg_files = {}
        for n in self.nodes:
            if n.startswith('packages/'):
                self.pkg_files.setdefault(n.split('/')[1], []).append(n)
        self.edges = {n: self.deps(n, self.read(os.path.join(base_dir, n))) for n in self.nodes}
        self.rev = {}
        for a, ds in self.edges.items():
            for d in ds: self.rev.setdefault(d, set()).add(a)
    def read(self, p):
        try:
            with open(p, 'r', errors='replace') as f: return f.read()
        except OSError: return ''
    def deps(self, rel, text):
        out = set()
        d = os.path.dirname(rel)
        for stmt in import_sig(text):
            if TYPE_ONLY.match(stmt): continue
            m = SPEC_IN.search(stmt)
            if not m: continue
            spec = m.group(1)
            if spec.startswith('.'):
                b = os.path.normpath(os.path.join(d, spec))
                for e in RES_EXT:
                    if b + e in self.nodes: out.add(b + e)
            elif spec.startswith('@excalidraw/'):
                pkg = spec.split('/')[1]
                if os.path.isdir(os.path.join(self.base, 'packages', pkg, 'dist')): out.update(self.pkg_files.get(pkg, []))
        return out
    def plan(self, changed_texts):
        """changed_texts: rel -> new text of modified source files. returns the set of rels to re-lint"""
        out = set(changed_texts)
        moved = {rel: t for rel, t in changed_texts.items() if import_sig(t) != import_sig(self.read(os.path.join(self.base, rel)))}
        new = {rel: self.deps(rel, t) for rel, t in moved.items()}
        xrev = {}
        for rel, ds in new.items():
            for d in ds: xrev.setdefault(d, set()).add(rel)
        adj = lambda x: self.edges.get(x, set()) | new.get(x, set())
        radj = lambda x: self.rev.get(x, set()) | xrev.get(x, set())
        def reach(s, nb):
            seen, todo = {s}, [s]
            while todo:
                for y in nb(todo.pop()):
                    if y not in seen: seen.add(y); todo.append(y)
            return seen
        for d in moved: out |= reach(d, adj) & reach(d, radj)
        return out

def session_delta(manifest, base_value, graph):
    """returns (changed rels with source ext, reason-if-no-plan)"""
    changed = []
    for rel, v in manifest.items():
        if rel.startswith('node_modules/') or '/node_modules/' in rel: return None, 'node_modules changed: ' + rel
        if re.match(r'^packages/[^/]+/dist(/|$)', rel): return None, 'package dist/ present (changes import resolution): ' + rel
        if CONFIG_RE.search(rel) and v != base_value(rel, 'l'): return None, 'config changed: ' + rel
        if rel.endswith(SRC_EXT):
            parts = rel.split('/')
            if any(p in SKIP_DIRS for p in parts): continue
            if rel not in graph.nodes:
                if v != '-': return None, 'new source file: ' + rel
                continue
            if v == '-': return None, 'deleted source file: ' + rel
            if v != base_value(rel, 'l'): changed.append(rel)
    return changed, None
