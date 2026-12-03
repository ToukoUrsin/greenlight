#!/usr/bin/env python3
"""gen/keelcore.py: GENERIC test-unit core (no language knowledge). A 'unit' is a test file. Inputs it needs from a language plugin:
  lang.touched(old, new) -> (lines, why)   which recorded lines an edit touches, or why it is structural (pyselect.py for Python)
  lang.handles(path)                       is this a source file the coverage map speaks for
and four base artifacts built once per base (build_base.py): base stats of the full run, per-unit line map (coverage contexts),
lines run outside any unit (global), files each unit opened as DATA (read-set tracer), units that behave differently alone (coupled).
select(changes) -> (set of units | ALL, reasons). Sound fallbacks: add/delete, structural edit, a global line, a coupled unit -> ALL.
merge(): unselected units keep their base result from the certified FULL run; selected units come from one run of all of them."""
import hashlib, json, os, threading
ALL = 'ALL'
class Base:
    def __init__(self, d, lang):
        j = lambda n: json.load(open(os.path.join(d, n)))
        self.lang, self.units = lang, j('units.json')
        self.stats = j('base_stats.json')                     # {exit, stats{cat:[nodeid]}}
        self.cov = j('covmap.json')                           # {file: {line: [unit idx]}}
        self.glob = {f: set(v) for f, v in j('global.json').items()}   # {file: [lines run in context '']}
        self.reads = {f: set(v) for f, v in j('data_reads.json').items()}  # {file: [unit idx that opened it as data]}
        self.coupled = set(j('coupled.json'))
        self.groups = j('groups.json') if os.path.exists(os.path.join(d, 'groups.json')) else {}   # coupled unit -> partner that fixes it
    def select(self, changes):
        sel, why = set(), []
        for p, (old, new) in sorted(changes.items()):
            if old == new: continue
            if old is None or new is None: return ALL, ['added/deleted: ' + p]
            sel |= self.reads.get(p, set())
            if not self.lang.handles(p):
                continue                                       # not source: only units that opened it (above)
            if p not in self.cov and p not in self.glob: continue   # module never executed under base: no unit can see it
            lines, structural = self.lang.touched(old.decode('utf8', 'replace'), new.decode('utf8', 'replace'))
            if structural: return ALL, ['%s: %s' % (p, structural)]
            for ln in lines:
                if ln in self.glob.get(p, ()): return ALL, ['%s:%d runs outside any unit (startup/conftest)' % (p, ln)]
                sel |= set(self.cov.get(p, {}).get(str(ln), []))
        names = {self.units[i] for i in sel}
        for u in sorted(names & self.coupled):
            if u in self.groups: names.add(self.groups[u]); why.append('grouped %s with %s' % (u, self.groups[u]))
            else: return ALL, ['coupled unit selected: ' + u]
        return names, why
    def merge(self, names, run):
        """names: selected units; run: {exit, stats} of ONE run of exactly those units. Returns the full-suite verdict."""
        if run['exit'] == 2 or any('::' not in n for n in run['stats'].get('error', [])):
            return verdict(run)                                # collection error: pytest aborts the whole run -> only these errors
        st = {}
        for cat, ids in self.stats['stats'].items():
            st[cat] = [n for n in ids if n.split('::')[0] not in names]
        for cat, ids in run['stats'].items(): st.setdefault(cat, []).extend(ids)
        return verdict(dict(stats=st))
CATS = ('passed', 'failed', 'skipped', 'xfailed', 'xpassed', 'error')
def verdict(run):
    st = run['stats']; counts = {c: len(st.get(c, [])) for c in CATS if st.get(c)}
    bad = sorted(['FAILED ' + n for n in st.get('failed', [])] + ['ERROR ' + n for n in st.get('error', [])])
    ex = run.get('exit') if run.get('exit') == 2 else (1 if counts.get('failed') or counts.get('error') else 0)
    return dict(exit=ex, counts=counts, bad=bad)
class Memo:
    """result memo + in-flight dedupe: key = units selected + content of every changed path."""
    def __init__(self): self.d, self.inflight, self.lock = {}, {}, threading.Lock()
    def key(self, names, changes):
        return hashlib.sha256(json.dumps([sorted(names) if names != ALL else ALL,
                                          sorted((p, hashlib.sha256(n or b'').hexdigest()) for p, (o, n) in changes.items() if o != n)]).encode()).hexdigest()
    def get_or_run(self, k, fn):
        with self.lock:
            if k in self.d: return self.d[k], 'memo'
            ev = self.inflight.get(k); lead = ev is None
            if lead: ev = self.inflight[k] = threading.Event()
        if not lead:
            ev.wait(); return self.d[k], 'dedupe'
        try:
            r = fn(); self.d[k] = r; return r, 'run'
        finally:
            with self.lock: self.inflight.pop(k, None)
            ev.set()
