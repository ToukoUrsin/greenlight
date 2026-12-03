#!/usr/bin/env python3
"""front/mkclaims.py: writes front/results/claims.json (format of status/story.md) from the result files in front/results.
No typed numbers: every baseline/ours is read from the file named in result_file. Run from anywhere: python3 front/mkclaims.py
(front.small, front.dedupe, front.proxy, front.coverage are parsed by claims/build.py itself from the same files.)"""
import os, re, json, glob, time
K = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(K); R = 'front/results/'
mt = lambda p: time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime(os.path.getmtime(p)))
jl = lambda p: [json.loads(l) for l in open(p) if l.startswith('{')]
out = []
def claim(id, claim, baseline, ours, unit, eq, repro, rf, kind='time'):
    out.append(dict(id=id, layer='router front', claim=claim, baseline=baseline, ours=ours, unit=unit, equal_outputs=eq, repro=repro, result_file=rf, measured_at=mt(rf), ratio_kind=kind))
# ---- equality evidence
seeds = {}
for f in sorted(glob.glob(R + 'oracle*seed*')):
    for r in jl(f):
        if 'cases' in r and 'seed' in r: seeds[r['seed']] = r
on, oe, oc = sum(r['native'] for r in seeds.values()), sum(r['equal'] for r in seeds.values()), sum(r['cases'] for r in seeds.values())
EQ = '%d/%d natively answered generated cases byte-equal to keeld cold (seeds %s)' % (oe, on, ','.join(map(str, sorted(seeds))))
B = sorted(glob.glob(R + 'bench-*.jsonl'))[-1]; b = {r['case']: r for r in jl(B) if 'case' in r}
BR = 'cd /home/user/front && PORT=8791 bash run.sh && bash bench.sh   # on bx_ypaxfyx5 (keeld :8780; run.sh starts the dev front :8791)'
f1, k1, c1 = b['A small-tools front N=1'], b['A small-tools keeld-auto N=1'], b['A small-tools keeld-cold N=1']
claim('front.small_1', 'Small read-only calls (cat/head/sed -n/wc/ls/grep/pipes), ONE session, server-side p50: keel-front answers in-process vs keeld alone on its memo-hit path', k1['p50_ms'], f1['p50_ms'], 'ms p50', EQ, BR, B)
claim('front.small_vs_cold', 'Same calls, one session: keel-front vs keeld cold (a real bash -c in the session overlay, what a call costs before any cache; p99 %.1f vs %.1f ms)' % (c1['p99_ms'], f1['p99_ms']), c1['p50_ms'], f1['p50_ms'], 'ms p50', EQ, BR, B)
f, k = b['A small-tools front N=1000'], b['A small-tools keeld-auto N=1000']
claim('front.small_1k', '1,000 concurrent sessions x 20 small calls on one large machine: calls/s through keel-front vs keeld alone, memo warm (p99 %.0f vs %.0f ms)' % (f['p99_ms'], k['p99_ms']), k['calls_per_s'], f['calls_per_s'], 'calls/s', EQ, BR, B, 'throughput')
f, k = b['B memo-hit front N=100'], b['B memo-hit keeld-auto N=100']
RC = R + 'realcheck-w3.log'; rc = jl(RC); m = rc[1]['by_state']; mh, me = sum(v['front_memo'] for v in m.values()), sum(v['equal'] for v in m.values())
claim('front.memo_hit', 'Memo hits (commands keeld learned; front reads keeld\'s own memo.jsonl + blobs and re-validates the read set), 100 sessions x 20 calls, p50: keel-front vs keeld alone', k['p50_ms'], f['p50_ms'], 'ms p50',
      '%d/%d front memo answers byte-equal to keeld cold in %d session states (fresh, 4 deltas)' % (me, mh, len(m)), BR + ' && python3 realcheck.py trace-cmds.json', B)
f, k = b['B memo-hit front N=1000'], b['B memo-hit keeld-auto N=1000']
claim('front.memo_1k', 'Memo hits, 1,000 sessions x 20 calls: calls/s keel-front vs keeld alone (p99 %.0f vs %.0f ms)' % (f['p99_ms'], k['p99_ms']), k['calls_per_s'], f['calls_per_s'], 'calls/s', '-', BR, B, 'throughput')
# ---- fleet
FL = sorted(glob.glob(R + 'fleet-*.jsonl'))[-1]; fl = {r['case']: r for r in jl(FL) if 'case' in r}
AF = R + 'afftest-3machines.out'; af = open(AF).read(); am = re.search(r'machines: (\d+)\s+affinity == memo/front.py formula: (\d+)/(\d+)', af)
FR = 'bash front/deploy.sh bx_ypaxfyx5 fleet bx_hmqzsrrk bx_f4rkx6xs && boat exec bx_ypaxfyx5 "cd /home/user/front && bash fleetbench.sh"'
f, k = fl['F fleet keel-front entry+leaves N=1000'], fl['F fleet front.py+keeld auto N=1000']
MACH = fl.get('meta', {}).get('machines', 2)
claim('front.fleet_1k', 'Fleet of %s keeld machines, 1,000 sessions x 20 small calls spread by session affinity: calls/s through keel-front (entry + a leaf front beside every other keeld) vs memo/front.py (p99 %.0f vs %.0f ms; front.py lost %d calls)' % (MACH, f['p99_ms'], k['p99_ms'], k['errors']),
      k['calls_per_s'], f['calls_per_s'], 'calls/s', 'affinity %s/%s equal to front.py formula on %s machines, native on every machine' % (am.group(2), am.group(3), am.group(1)), FR, FL, 'throughput')
f, k = fl['F fleet keel-front entry+leaves N=100'], fl['F fleet front.py+keeld auto N=100']
claim('front.fleet_100', 'Same fleet, 100 sessions x 20 small calls, p50 per call: memo/front.py vs keel-front (p99 %.0f vs %.0f ms)' % (k['p99_ms'], f['p99_ms']), k['p50_ms'], f['p50_ms'], 'ms p50', '-', FR, FL)
F2 = R + 'fleet-121738.jsonl'; f2 = {r['case']: r for r in jl(F2) if 'case' in r}; f, k = f2['F fleet keel-front entry+leaves N=1'], f2['F fleet front.py+keeld auto N=1']
claim('front.fleet_far', 'NO GAIN: one session whose machine is not the entry (2-machine run): the machine-to-machine round trip (~11 ms) dominates, so a native answer on the far machine is no faster for the caller than keeld\'s memo hit there', k['p50_ms'], f['p50_ms'], 'ms p50', '-', FR, F2)
# ---- recorded agent calls, single stream
RB = sorted(glob.glob(R + 'realbench-run*.out'))[-1]; rb = jl(RB); p = {r['path']: r for r in rb if 'path' in r}; s = rb[-1]; sv = s['served_by_front']
RR = 'cd /home/user/front && PORT=8791 bash run.sh && FRONT=http://127.0.0.1:8791 python3 realbench.py trace-cmds.json   # bx_ypaxfyx5; per call: results/realbench-calls.jsonl'
EQR = '%d/%d native answers byte-equal to the cold pass at the same point of the same session' % (s['native_equal_to_cold_pass'], s['front_native'])
n = rb[0]['replayed']
claim('front.real_stream', '%d recorded small agent calls replayed one at a time per recorded session (no concurrency): total keeld alone vs through keel-front. %d of them neither can serve (run cold either way)' % (n, s['proxied_by_front']['calls']),
      round(p['keeld_auto']['total_ms'] / 1000, 2), round(p['front']['total_ms'] / 1000, 2), 's total (difference = noise of the cold calls)', EQR, RR, RB, 'info')
claim('front.real_served', 'The %d of those calls the front answers itself (native %d + memo %d): keeld alone vs keel-front' % (sv['calls'], p['front']['how'].get('native', 0), p['front']['how'].get('memo', 0)),
      round(sv['keeld_auto_ms'] / 1000, 3), round(sv['front_ms'] / 1000, 3), 's total', EQR, RR, RB)
claim('front.real_p99', 'Same replay, p99 per call: keeld alone vs keel-front (p50 %.2f vs %.2f ms)' % (p['keeld_auto']['p50_ms'], p['front']['p50_ms']), p['keeld_auto']['p99_ms'], p['front']['p99_ms'], 'ms p99', EQR, RR, RB)
# per class, from the per-call file of the same run (second replay against the same front process = steady state)
PC = R + 'realbench-calls.jsonl'; pc = jl(PC)
def cls(r):
    if r['front_how'] == 'native': return 'rgrep' if re.search(r'grep -\w*r', r['cmd']) else 'native'
    return r['front_how']
def tot(rows, c): rs = [r for r in rows if cls(r) == c]; return len(rs), round(sum(r['keeld_ms'] for r in rs)), round(sum(r['front_ms'] for r in rs)), round(sum(r['cold_ms'] for r in rs))
n_, kk, ff, cc = tot(pc, 'native')
claim('front.real_native', '%d recorded calls answered natively, not recursive grep (cat/sed/head/ls/wc/grep on files): keeld alone (memo hits) vs keel-front (keeld cold: %d ms)' % (n_, cc), kk, ff, 'ms total', EQR, RR, PC)
n_, kk, ff, cc = tot(pc, 'rgrep')
claim('front.real_rgrep', 'LOSS: %d recorded recursive greps answered natively: the front really walks and greps the tree every time, keeld alone answers from its memo (keeld cold: %d ms). Fix not done: ask the memo first for recursive grep' % (n_, cc), kk, ff, 'ms total', EQR, RR, PC)
n_, kk, ff, cc = tot(pc, 'memo')
_src = open('front/src/main.rs').read(); _body = _src[_src.index('fn clock_cmd'):_src.index('fn valid_sid')]; CLOCK = re.compile(''.join(re.findall(r'r"([^"]*)"', _body)))
n_clock = sum(1 for r in pc if cls(r) == 'memo' and CLOCK.search(r['cmd']))
claim('front.real_memo', '%d recorded calls served from keeld\'s memo by the front (find, grep -r ., git status...), entries seen before: keeld alone vs keel-front, which re-checks only what the session overlay changed (keeld cold: %d ms). Measured with the build before the clock/write rule: %d of these calls now go to keeld instead' % (n_, cc, n_clock), kk, ff, 'ms total', '-', RR, PC)
P4 = R + 'realbench-calls-run4.jsonl'
if os.path.exists(P4):
    n_, kk, ff, cc = tot(jl(P4), 'memo')
    claim('front.real_memo_first', 'LOSS: the same memo calls the FIRST time the front sees each entry (it validates the whole read set against the base once; this run shared the machine with a micro race)', kk, ff, 'ms total', '-', RR, P4)
claim('front.real_vs_recorded', 'INFO, not like for like: the same %d served calls cost %.0f s in the recorded agent sessions (boat exec, transport included); keel-front server time measured on the machine, transport excluded' % (sv['calls'], sv['baseline_recorded_ms'] / 1000),
      round(sv['baseline_recorded_ms'] / 1000, 1), round(sv['front_ms'] / 1000, 2), 's total', EQR, RR, RB, 'info')
# ---- micro race on my own fleet, with and without keel-front
def micro(lbl):
    fn = R + 'micro-%s.out' % lbl
    if not os.path.exists(fn): return None
    t = open(fn).read(); rows = re.findall(r'^\| (\w+) \| ([\w-]+) \| (\d+) \| ([\d.]+) \| ([\d.]+) \|', t, re.M)
    idn = re.search(r'normalised output identical: \*\*(\d+) / (\d+)\*\*', t); bad = re.search(r'verdict-changing differences: \*\*(\d+)\*\*', t)
    if not (rows and idn and bad): return None
    return dict(file=fn, base=round(sum(float(r[3]) for r in rows), 1), keel=round(sum(float(r[4]) for r in rows), 1), ident=int(idn.group(1)), n=int(idn.group(2)), bad=int(bad.group(1)), native=sum(int(r[2]) for r in rows if r[1] == 'native'))
A = micro('A'); runs = [(l, micro(l)) for l in ('B', 'B2', 'B3')]; runs = [(l, r) for l, r in runs if r]
if A and runs:
    l, Bm = runs[-1]
    claim('front.micro', 'race/micro.sh (3 recorded sessions, %d like-for-like calls, cold memo) on my 3-machine fleet: tool time with memo/front.py in front (run A) vs keel-front in front (run %s; all keel-front runs: %s s). The spread is run-to-run noise of tests and lint; the front itself answers %d small calls (see front.micro_small)' % (A['n'], l, ', '.join(str(r['keel']) for _, r in runs), Bm['native']),
          A['keel'], Bm['keel'], 's tool time', '-', 'bash front/microrace.sh bx_ypaxfyx5 bx_hmqzsrrk bx_f4rkx6xs   # then: bash front/microone.sh B2 3', Bm['file'])
    allb = '; '.join('run %s: %d/%d identical, %d verdict-changing' % (l, r['ident'], r['n'], r['bad']) for l, r in [('A', A)] + runs)
    worst = max(r['bad'] for _, r in runs)
    claim('front.micro_equal', ('NOT CLEAN in every run: ' if worst else '') + 'Differing calls vs the recorded baseline in the micro race, front.py (A) vs keel-front (B..): ' + allb + '. The one verdict-changing call (run B, s502#7) is a vitest call keeld ran cold beside another vitest on the same machine (2 summary lines missing); the front only proxied it, and the same call differed with front.py in race\'s own 12:01 micro (race/results/micro-log.md). The 15 calls the front answered natively have the same output hash as keeld cold in run A: 15/15',
          A['bad'], worst, 'verdict-changing calls', '-', 'bash front/microrace.sh bx_ypaxfyx5 bx_hmqzsrrk bx_f4rkx6xs', runs[0][1]['file'], 'info')
# the small calls of the micro race: same calls, keeld cold behind front.py (A) vs native in keel-front
def small(lbl_dir):
    return {(r['session'], r['idx']): r for r in map(json.loads, open(lbl_dir + '/calls-keel.jsonl')) if r.get('kind') == 'call'}
md = sorted(glob.glob(R + 'micro-2026*Z'))
if len(md) >= 2:
    a, b2 = small(md[0]), small(md[-1]); nat = [k for k, r in b2.items() if r['how'] == 'native' and k in a]
    same = sum(1 for k in nat if a[k]['out_sha'] == b2[k]['out_sha'] and a[k]['exit'] == b2[k]['exit'])
    claim('front.micro_small', 'The %d small calls of the micro race that keel-front answers natively: keeld server time behind front.py (run A, cold: memo empty) vs keel-front (leaf front on the session\'s machine)' % len(nat),
          round(sum(a[k]['ms'] for k in nat), 1), round(sum(b2[k]['ms'] for k in nat), 1), 'ms total', '%d/%d same output hash and exit as keeld cold in run A' % (same, len(nat)), 'bash front/microrace.sh bx_ypaxfyx5 bx_hmqzsrrk bx_f4rkx6xs', md[-1] + '/calls-keel.jsonl')
# ---- info
claim('front.oracle', 'Differential oracle: %d generated commands (3 session states: fresh, delta, delta + files written by commands); every natively answered one compared with a real bash -c by keeld cold: exit, stdout, stderr' % oc, on, oe, 'cases equal',
      '%d/%d' % (oe, on), 'cd /home/user/front && PORT=8791 bash run.sh && FRONT=http://127.0.0.1:8791 python3 oracle.py 1500 <seed>', sorted(glob.glob(R + 'oracle*seed*.out'))[-1], 'info')
claim('front.real_equal', 'Every distinct recorded small agent command the front answers natively (base state) vs keeld cold', rc[0]['native'], rc[0]['equal'], 'commands equal', '%d/%d' % (rc[0]['equal'], rc[0]['native']), 'cd /home/user/front && PORT=8791 bash run.sh && python3 realcheck.py trace-cmds.json', RC, 'info')
json.dump(out, open(R + 'claims.json', 'w'), indent=1)
for c in out: print('%-22s %-10s %10s -> %-10s %s' % (c['id'], c['ratio_kind'], c['baseline'], c['ours'], c['unit']))
