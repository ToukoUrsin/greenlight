"""Adapter between keel-trace's JSONL and memo's tracer interface.
parse_keel_trace(path) returns exactly what memo/keeld.py parse_trace(path, cwd0) returns for an strace log:
  (ev, flags, pids)   ev = [('r'|'w', abs_path, kind)]  kind 'e' followed | 'l' not followed | 'D' listing | None for writes
                      flags = set of reasons not to cache ('network:...', 'trace-lost:N', 'trace-incomplete', ...)
                      pids = set of thread ids that ran
Any doubt about completeness becomes a flag, and memo's build_entry refuses to cache when flags are present."""
import json

def parse_keel_trace(path, cwd0=None):
    ev, flags, pids, done = [], set(), set(), False
    try: f = open(path, 'r', errors='replace')
    except OSError: return [], {'trace-missing'}, set()
    with f:
        for line in f:
            try: r = json.loads(line)
            except ValueError: flags.add('trace-incomplete'); continue
            op = r.get('op')
            if op == 'r' or op == 'w': ev.append((op, r['path'], r.get('kind')))
            elif op == 'net': flags.add('network:' + r['addr'])
            elif op == 'summary':
                done = True; pids.update(r.get('pids', ()))
                if r.get('lost'): flags.add('trace-lost:%d' % r['lost'])            # ring buffer overflow: read set incomplete
                if r.get('truncated'): flags.add('trace-truncated:%d' % r['truncated'])  # a path deeper than the walk limit
                if r.get('left_procs'): flags.add('trace-left-processes')            # something outlived the command
                for h in r.get('missing_hooks', ()): flags.add('trace-missing-hook:' + h)
    if not done: flags.add('trace-incomplete')
    return ev, flags, pids

def read_summary(path):
    try:
        with open(path, 'rb') as f:
            f.seek(0, 2); n = f.tell(); f.seek(max(0, n - (1 << 22))); tail = f.read().decode('utf8', 'replace').strip().split('\n')[-1]
        r = json.loads(tail)
        return r if r.get('op') == 'summary' else None
    except Exception:
        return None

def first_touch(path):
    """path -> (t_first_any, t_first_strong) like resume/guest/agent.py builds from strace -ttt; strong = open/exec/readdir."""
    ft = {}
    for line in open(path, 'r', errors='replace'):
        try: r = json.loads(line)
        except ValueError: continue
        if r.get('op') != 'r': continue
        a = ft.setdefault(r['path'], [r['t'], None])
        if a[1] is None and r.get('sc') in ('open', 'exec', 'readdir'): a[1] = r['t']
    return ft
