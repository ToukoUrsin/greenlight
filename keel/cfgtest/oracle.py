#!/usr/bin/env python3
"""cfgtest/oracle.py <cases.json> <out.json> [--only id,id] [--jobs N]: config oracle, run ON a keeld machine with cfgtest deployed.
Per case (a REAL config edit, a command, one more ordinary source edit):
  test: first call = POST cfgd /run (state = config edit); second call = POST cfgd /run (state = config edit + source edit), after
        the config process finished its certification; lint: the same two states through keeld's recipe for a guarded run (private
        mount namespace, eslint-cfg-shim bound over node_modules/.bin/eslint).
  reference for BOTH calls: the real command run cold in base+delta in its own namespace (coldns.py), a separate run.
  equal = exit code + stdout + stderr after workload/normalize.py. Nothing is hard-coded: every row is measured here."""
import json, os, sys, time, subprocess, threading, uuid, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import frame
TOKEN = open(HERE + '/.keel-token').read().strip(); CFGD = 'http://127.0.0.1:7096'; BASE = '/var/keel/base'
def http(url, body=None, timeout=1200):
    rq = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'content-type': 'application/json'})
    try:
        r = urllib.request.urlopen(rq, timeout=timeout); return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read())
        except Exception: return e.code, {'error': 'http %d' % e.code}
def cold(delta, cmd, shim=None):
    U = '/var/tmp/cfgw/ref-' + uuid.uuid4().hex[:10]
    subprocess.check_call(['sudo', 'mkdir', '-p', U + '/up', U + '/wk']); subprocess.check_call(['sudo', 'chmod', '777', U])
    json.dump(dict(cmd=cmd, cwd='.', env={'CI': 'true'}, delta=delta, shim=shim), open(U + '/case.json', 'w'))
    t = time.time()
    r = subprocess.run(['sudo', 'unshare', '-m', 'python3', HERE + '/coldns.py', U + '/case.json', U + '/out.json', U, BASE], capture_output=True, text=True)
    wall = time.time() - t
    try: o = json.load(open(U + '/out.json'))
    except Exception: o = dict(exit=None, stdout='', stderr='', harness_error=(r.stderr or r.stdout)[-800:])
    subprocess.run(['sudo', 'rm', '-rf', U]); o['s'] = round(o.get('ms', wall * 1000) / 1000, 2); return o
def norm(tool, s):
    w = frame._wl
    try: return w.normalize(tool, s)
    except Exception: return frame.normalize('vt', s)
def sig(tool, r): return (r.get('exit'), norm(tool, r.get('stdout') or ''), norm(tool, r.get('stderr') or ''))
def diff(tool, a, b):
    sa, sb = sig(tool, a), sig(tool, b)
    if sa == sb: return None
    if sa[0] != sb[0]: return 'exit %s vs cold %s' % (sa[0], sb[0])
    import difflib
    for k, nm in ((1, 'stdout'), (2, 'stderr')):
        if sa[k] != sb[k]: return nm + ': ' + '\n'.join(list(difflib.unified_diff(sb[k].split('\n'), sa[k].split('\n'), 'cold', 'keel', lineterm='', n=0))[:14])[:900]
def verdict(r): return (r.get('exit'), frame.verdict('vt', norm('test', (r.get('stdout') or '') + (r.get('stderr') or ''))))
def tail(s, n=300): return (s or '')[-n:]
def test_case(c):
    row = dict(id=c['id'], tool='test', cls=c.get('cls'), cmd=c['cmd'], config_files=sorted(c['delta']), edit2=sorted(c['edit2']))
    if c.get('edit2_gen') == 'range-fail':   # an ordinary source edit that breaks behaviour: rangesOverlap inverted
        b = open(BASE + '/packages/math/src/range.ts').read(); assert b.count('return a1 >= b0;') == 1
        c['edit2'] = {'packages/math/src/range.ts': b.replace('return a1 >= b0;', 'return a1 < b0;')}; row['edit2'] = sorted(c['edit2'])
    st2 = dict(c['delta']); st2.update(c['edit2'])
    def call(state):
        t = time.time(); code, r = http(CFGD + '/run', dict(tool='test', cmd=c['cmd'], cwd='.', delta_text=state)); s = round(time.time() - t, 2)
        return code, r, s
    code, r1, s1 = call(c['delta'])
    ref1 = cold(c['delta'], c['cmd'])
    d1 = (r1.get('detail') or {}) if code == 200 else {}
    h = d1.get('config_hash')
    row['config_hash'] = h; row['config_inert'] = d1.get('config_inert')
    if code != 200:
        row['first'] = dict(s=s1, served='declined -> keeld runs the real command cold', reason=str(r1)[:300], cold_s=ref1['s'])
    else:
        dd = diff('test', r1, ref1)
        row['first'] = dict(s=s1, how=r1.get('how'), config_call=d1.get('config_call'), cold_s=ref1['s'], exit=r1['exit'], cold_exit=ref1['exit'], equal=dd is None, diff=dd, out_tail=tail(r1['stdout'], 160))
        if dd is not None:   # is the real command itself stable? run the reference again and compare cold with cold
            ref1b = cold(c['delta'], c['cmd']); row['first']['cold_vs_cold_equal'] = diff('test', ref1b, ref1) is None
            row['first']['verdict_equal'] = verdict(r1) == verdict(ref1)
    # wait for the config process of this hash: certified (answers warm) or refused (cold from now on)
    t = time.time(); state = None
    if code == 200 and h and h != 'base':
        while time.time() - t < 600:
            _, g = http(CFGD + '/')
            i = (g.get('instances') or {}).get(h)
            if h in (g.get('bad') or {}): state = 'refused: ' + g['bad'][h]; break
            if i and i.get('cert'): state = 'certified' if i['cert'].get('equal') else 'refused'; row['process'] = i; break
            if i and i['state'] == 'ready' and not i.get('cert') and i.get('err'): state = 'error: ' + str(i['err']); break
            time.sleep(0.5)
        row['process_state'] = state or 'timeout'; row['warm_after_first_call_s'] = round(time.time() - t, 1)
    code2, r2, s2 = call(st2)
    ref2 = cold(st2, c['cmd'])
    d2 = (r2.get('detail') or {}) if code2 == 200 else {}
    if code2 != 200:
        row['second'] = dict(s=s2, served='declined -> keeld runs the real command cold', reason=str(r2)[:300], cold_s=ref2['s'])
    else:
        dd = diff('test', r2, ref2)
        row['second'] = dict(s=s2, how=r2.get('how'), config_call=d2.get('config_call'), config_hash=d2.get('config_hash'), cold_s=ref2['s'], exit=r2['exit'], cold_exit=ref2['exit'],
                             equal=dd is None, diff=dd, ran=d2.get('ran'), selected=d2.get('selected'), out_tail=tail(r2['stdout'], 160))
        if dd is not None:
            ref2b = cold(st2, c['cmd']); row['second']['cold_vs_cold_equal'] = diff('test', ref2b, ref2) is None
            row['second']['verdict_equal'] = verdict(r2) == verdict(ref2)
    return row
SHIM = HERE + '/eslint-cfg-shim'; LOG = '/home/user/rwlint/cfg/log.jsonl'; LLOCK = threading.Lock()
def lint_case(c):
    row = dict(id=c['id'], tool='lint', cls=c.get('cls'), cmd=c['cmd'], config_files=sorted(c['delta']), edit2=sorted(c['edit2']))
    st2 = dict(c['delta']); st2.update(c['edit2'])
    def shim_call(state):
        with LLOCK:
            n0 = len(open(LOG).readlines()) if os.path.exists(LOG) else 0
            r = cold(state, c['cmd'], shim=SHIM)
            notes = [json.loads(l) for l in open(LOG).readlines()[n0:]] if os.path.exists(LOG) else []
        return r, notes
    r1, n1 = shim_call(c['delta']); r2, n2 = shim_call(st2); r3, n3 = shim_call(st2)
    with ThreadPoolExecutor(2) as ex: ref1, ref2 = ex.map(lambda s: cold(s, c['cmd']), [c['delta'], st2])
    def part(r, n, ref):
        dd = diff('lint', r, ref) if r.get('exit') is not None else 'harness: ' + str(r.get('harness_error'))
        return dict(s=r['s'], cold_s=ref['s'], exit=r.get('exit'), cold_exit=ref.get('exit'), equal=dd is None, diff=dd, config_call=[x['config_call'] for x in n], config_hash=(n[0]['config_hash'] if n else None), out_tail=tail(r.get('stdout'), 160))
    row['first'] = part(r1, n1, ref1); row['second'] = part(r2, n2, ref2); row['repeat'] = part(r3, n3, ref2); row['config_hash'] = row['first']['config_hash']
    row['note'] = 'reference colds of the two states ran 2 at a time'
    return row
def main():
    cases = json.load(open(sys.argv[1])); out = sys.argv[2]; a = sys.argv[3:]
    only = a[a.index('--only') + 1].split(',') if '--only' in a else None
    if only: cases = [c for c in cases if any(c['id'].startswith(x) for x in only)]
    rows = []
    def save(): json.dump(dict(at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), host=os.uname().nodename, cores=os.cpu_count(), rows=rows), open(out, 'w'), indent=1)
    def run(c):
        try: row = (lint_case if c['tool'] == 'lint' else test_case)(c)
        except Exception as e:
            import traceback; row = dict(id=c['id'], tool=c['tool'], harness_error=traceback.format_exc()[-1200:])
        rows.append(row); save()
        f, s = row.get('first') or {}, row.get('second') or {}
        print(row['id'], '| first', f.get('s'), f.get('config_call') or f.get('served'), 'eq', f.get('equal'), '| second', s.get('s'), s.get('config_call') or s.get('served'), 'eq', s.get('equal'), '| cold', f.get('cold_s'), s.get('cold_s'), row.get('harness_error', '')[-300:], flush=True)
    for c in cases:
        if c['tool'] == 'test': run(c)
    lint = [c for c in cases if c['tool'] == 'lint']
    if lint:
        with ThreadPoolExecutor(int(a[a.index('--jobs') + 1]) if '--jobs' in a else 1) as ex: list(ex.map(run, lint))
    save()
if __name__ == '__main__': main()
