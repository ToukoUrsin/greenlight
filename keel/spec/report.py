#!/usr/bin/env python3
"""spec/report.py ROUND [ROUND ...] : A/B table from spec/run_ab.sh rounds (spec/results/<ROUND>/)."""
import collections, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import specmodel as M
VCPU_S = 0.0000135 * 2      # $ per vCPU-second placeholder: overwritten by --price; see README (only ratios are claimed)
tot = collections.defaultdict(lambda: collections.Counter())
per_round = []
for rnd in sys.argv[1:]:
    d = os.path.join(HERE, 'results', rnd)
    meta = json.load(open(os.path.join(d, 'meta.json')))
    rows = {}
    for side in ('spec', 'nospec'):
        T = tot[side]
        for l in open(os.path.join(d, 'calls-%s.jsonl' % side)):
            r = json.loads(l)
            if r.get('kind') == 'session_end':
                T['session_wall_s'] += r.get('wall_s') or 0; T['sessions'] += 1; T['think_s'] += (r.get('think_rec_ms') or 0) / 1000
                T['session_errors'] += int(bool(r.get('error')))
            if r.get('kind') != 'call': continue
            segs, heavy = M.segments(r['cmd'])
            key = (r['trace'], r['idx']); rows.setdefault(key, {})[side] = r
            T['calls'] += 1; T['wait_ms'] += r.get('ms') or 0; T['wall_ms'] += r.get('wall_ms') or 0
            T['errors'] += int(r.get('how') == 'error')
            if heavy:
                T['heavy_calls'] += 1; T['heavy_wait_ms'] += r.get('ms') or 0
                T['heavy_match_recorded'] += int(r.get('match') is True); T['heavy_exit_match'] += int(bool(r.get('exit_match')))
            if (r.get('how') or '').startswith('spec'):
                T['spec_calls'] += 1; T['spec_match_recorded'] += int(r.get('match') is True)
                sp = (r.get('detail') or {}).get('spec') or {}
                T['spec_segments_served'] += len(sp.get('served', [])); T['saved_ms_est'] += sp.get('saved_ms_est') or 0
        T['cpu_s'] += meta['cpu_s_' + side]
    same = diff = spec_same = spec_diff = 0
    def verdict(side_row):
        # exit code + vitest's summary lines + FAIL file lines: what the agent decides on (timing-dependent lines left out)
        try: t = open(os.path.join(d, 'outs', side_row['out_sha'])).read()
        except Exception: return None
        return (side_row.get('exit'), tuple(sorted(set(l.strip() for l in t.splitlines() if 'Test Files' in l or l.strip().startswith('Tests ') or l.strip().startswith('FAIL ') or 'error TS' in l or 'exit' in l.lower()))))
    for key, v in rows.items():
        if 'spec' in v and 'nospec' in v and v['spec'].get('out_sha') and v['nospec'].get('out_sha'):
            eq = v['spec']['out_sha'] == v['nospec']['out_sha'] and v['spec'].get('exit') == v['nospec'].get('exit')
            same += eq; diff += not eq
            veq = eq or verdict(v['spec']) == verdict(v['nospec'])
            tot['x']['verdict_same'] += veq; tot['x']['verdict_diff'] += not veq
            if (v['spec'].get('how') or '').startswith('spec'):
                spec_same += eq; spec_diff += not eq
                tot['x']['spec_verdict_same'] += veq; tot['x']['spec_verdict_diff'] += not veq
                if not eq: print('DIFF' if veq else 'VERDICT DIFF', rnd, key, v['spec']['cmd'][:120])
            elif not veq: print('VERDICT DIFF (not served from speculation)', rnd, key, v['spec']['cmd'][:120])
    tot['x']['same'] += same; tot['x']['diff'] += diff; tot['x']['spec_same'] += spec_same; tot['x']['spec_diff'] += spec_diff
    st = json.load(open(os.path.join(d, 'spec-stats.json'))); st0 = json.load(open(os.path.join(d, 'spec-stats-before.json')))
    for k, v in st.items():
        if isinstance(v, (int, float)) and k in st0 and k not in ('theta', 'lanes', 'max_run', 'sessions', 'tainted_now', 'ev_r', 'gate', 'no_ansi', 'idle_cores', 'real_tests_now', 'running_now'): tot['proxy'][k] += v - st0[k]
    tot['proxy']['theta'] = st.get('theta')
    per_round.append(meta)
S, N, P, X = tot['spec'], tot['nospec'], tot['proxy'], tot['x']
out = dict(rounds=per_round, theta=P.get('theta'),
           sessions=S['sessions'],
           tool_wait_s=dict(nospec=round(N['wait_ms'] / 1000, 1), spec=round(S['wait_ms'] / 1000, 1), saved=round((N['wait_ms'] - S['wait_ms']) / 1000, 1),
                            saved_pct=round(100 * (N['wait_ms'] - S['wait_ms']) / N['wait_ms'], 1) if N['wait_ms'] else None),
           heavy_tool_wait_s=dict(nospec=round(N['heavy_wait_ms'] / 1000, 1), spec=round(S['heavy_wait_ms'] / 1000, 1), calls=S['heavy_calls']),
           session_wall_s=dict(nospec=round(N['session_wall_s'], 1), spec=round(S['session_wall_s'], 1), think_s=round(S['think_s'], 1)),
           machine_cpu_s=dict(nospec=round(N['cpu_s'], 1), spec=round(S['cpu_s'], 1), extra=round(S['cpu_s'] - N['cpu_s'], 1),
                              extra_pct=round(100 * (S['cpu_s'] - N['cpu_s']) / N['cpu_s'], 1) if N['cpu_s'] else None),
           speculation=dict(issued=P['issued'], finished=P['spec_done'], cancelled=P['spec_cancelled'], errors=P['spec_error'],
                            segments_seen=P['segments'], segments_servable=P['segments_servable'], segments_served=P['served'],
                            served_finished_before_call=P['served_done'], served_by_join=P['served_join'],
                            hit_rate_of_issued=round(P['served'] / P['issued'], 3) if P['issued'] else None,
                            hit_rate_of_segments=round(P['served'] / P['segments'], 3) if P['segments'] else None,
                            finished_unused=P['spec_unused_done'], cpu_s_finished_used=round(P['spec_cpu_s_used'], 1), cpu_s_finished_unused=round(P['spec_cpu_s_unused'], 1),
                            taints=P['taints'], fp_checks=P['fp_checks'], fp_equal=P['fp_equal'], tainted_skips=P['tainted_skips'], too_big=P['too_big']),
           identity=dict(calls_compared=X['same'] + X['diff'], equal_between_arms=X['same'], verdict_equal=X['verdict_same'],
                         spec_served_calls=X['spec_same'] + X['spec_diff'], spec_served_equal=X['spec_same'], spec_served_verdict_equal=X['spec_verdict_same'],
                         heavy_match_recorded=dict(nospec='%d/%d' % (N['heavy_match_recorded'], N['heavy_calls']), spec='%d/%d' % (S['heavy_match_recorded'], S['heavy_calls']))),
           errors=dict(nospec=N['errors'], spec=S['errors']))
dw = (N['wait_ms'] - S['wait_ms']) / 1000; dc = S['cpu_s'] - N['cpu_s']
out['trade'] = dict(cpu_s_per_wait_s_saved=round(dc / dw, 2) if dw > 0 else None,
                    note='speculation pays when (value of 1 s of agent wait) > cpu_s_per_wait_s_saved x (price of 1 CPU-s)')
print(json.dumps(out, indent=1))
json.dump(out, open(os.path.join(HERE, 'results', 'ab-%s.json' % '+'.join(sys.argv[1:])), 'w'), indent=1)
