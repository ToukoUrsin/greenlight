#!/usr/bin/env python3
"""live/report.py <run> [<run2> ...] [--keel-machines large:6] : per-agent numbers, per-mutant pairs, distributions and cost of a
live race (live/race.py). Reads live/runs/<run>/<arm>-<mutant>/{result.json,calls.jsonl}; writes runs/<run>/table.md, summary.json."""
import glob, json, os, re, statistics as st, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'race'))
from cost import dollars, parse_machines, PRICE_PER_H  # noqa: E402


def load(run):
    out = []
    for rp in sorted(glob.glob('%s/runs/%s/*/result.json' % (HERE, run))):
        r = json.load(open(rp)); d = os.path.dirname(rp)
        if 'wall_s' not in r: continue
        calls = [json.loads(l) for l in open(d + '/calls.jsonl') if l.strip()] if os.path.exists(d + '/calls.jsonl') else []
        calls = [c for c in calls if c.get('kind') == 'call']
        by = {}
        for c in calls:
            b = by.setdefault(c.get('how') or '?', dict(n=0, client_s=0.0, server_s=0.0))
            b['n'] += 1; b['client_s'] += (c.get('client_ms') or 0) / 1000; b['server_s'] += (c.get('ms') or 0) / 1000
        client = sum((c.get('client_ms') or 0) for c in calls) / 1000
        server = sum((c.get('ms') or 0) for c in calls) / 1000
        ev = [json.loads(l) for l in open(d + '/events.jsonl') if l.strip()] if os.path.exists(d + '/events.jsonl') else []
        tools, open_, spans, n_use = {}, {}, [], 0
        for e in ev:
            if e.get('ev') == 'use':
                tools[e['name']] = tools.get(e['name'], 0) + 1
                if e['name'] == 'Bash': open_[e['id']] = e['t']; n_use += 1
            elif e.get('ev') == 'res' and e.get('id') in open_: spans.append((open_.pop(e['id']), e['t']))
        spans += [(t, r['wall_s']) for t in open_.values()]
        # what the AGENT waited on Bash: union of [tool_use, tool_result] intervals (parallel calls counted once; a call the
        # harness killed at its timeout has no calls.jsonl record but is here)
        wait, end = 0.0, 0.0
        for a_, b_ in sorted(spans):
            if b_ > end: wait += b_ - max(a_, end); end = b_
        r.update(n_bash=n_use, n_bash_done=len(calls), killed_calls=max(0, n_use - len(calls)), tool_wait_s=round(wait, 1), tool_server_s=round(server, 1), plumbing_s=round(client - server, 1),
                 model_s=round(r['wall_s'] - wait, 1), by_how={k: {kk: round(vv, 1) for kk, vv in v.items()} for k, v in by.items()}, tools=tools,
                 errors=sum(1 for c in calls if c.get('how') == 'error'), sync_errors=sum(1 for c in calls if c.get('sync_error')),
                 pulled=sum(len(c.get('pulled') or []) + len(c.get('removed') or []) for c in calls), conflicts=sum(len(c.get('conflicts') or []) for c in calls),
                 nogit=sum(1 for c in calls if c.get('how') == 'local-nogit' or c.get('nogit')),
                 leak=sum(1 for c in calls if re.search(r'live/base|live-base|/var/keel|ascii-lazy', c.get('rcmd') or c.get('cmd') or '')), timed_out=r.get('exit') == 124, run=run)
        out.append(r)
    return out


def dist(xs):
    xs = sorted(xs)
    if not xs: return '-'
    return 'min %.0f / median %.0f / mean %.0f / max %.0f' % (xs[0], st.median(xs), st.mean(xs), xs[-1])


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    km = parse_machines(sys.argv[sys.argv.index('--keel-machines') + 1]) if '--keel-machines' in sys.argv else [('large', 6)]
    if '--keel-machines' in sys.argv: args.remove(sys.argv[sys.argv.index('--keel-machines') + 1])
    rows = [r for run in args for r in load(run)]
    L = []
    P = lambda s='': L.append(s)
    P('# live race: %s' % ', '.join(args)); P()
    P('Real Claude Code agents (headless, model %s), prompt "%s"' % ((rows[0].get('model') or {}).get('model') if rows else '?', 'The test suite is failing. Find the bug and fix it. ...'))
    P('plain = one Boat default sandbox per agent, every Bash call cold (live/plaind.py). keel = keeld fleet (%s). Same local checkout + hook in both arms.' % ', '.join('%d x %s' % (n, t) for t, n in km)); P()
    P('tool-wait = time the agent spent waiting on Bash (from the transcript); server s = sum of the Exec API ms of finished calls; plumbing = keel-run time around them.'); P()
    P('| run | mutant | arm | solved | wall s | tool-wait s | server s | plumbing s | model s | Bash calls | turns | calls by how (n: server s) |'); P('|---|---|---|---|---|---|---|---|---|---|---|---|')
    for r in sorted(rows, key=lambda r: (r['run'], r['mutant'], r['arm'] != 'plain')):
        how = ', '.join('%s %d: %.0f' % (k, v['n'], v['server_s']) for k, v in sorted(r['by_how'].items(), key=lambda kv: -kv[1]['server_s']))
        P('| %s | %s | %s | %s%s | %.0f | %.0f | %.0f | %.0f | %.0f | %d | %s | %s |' % (r['run'], r['mutant'], r['arm'], {True: 'yes', False: 'NO', None: '?'}[r.get('solved')], (' (timeout)' if r['timed_out'] else '') + (' (LEAK: read the pristine copy)' if r['leak'] else ''),
          r['wall_s'], r['tool_wait_s'], r['tool_server_s'], r['plumbing_s'], r['model_s'], r['n_bash'], (r.get('model') or {}).get('num_turns'), how))
    P()
    summ = {}
    for arm in ('plain', 'keel'):
        a = [r for r in rows if r['arm'] == arm]
        if not a: continue
        by = {}
        for r in a:
            for k, v in r['by_how'].items():
                b = by.setdefault(k, dict(n=0, server_s=0.0, client_s=0.0)); b['n'] += v['n']; b['server_s'] += v['server_s']; b['client_s'] += v['client_s']
        s = dict(agents=len(a), solved=sum(1 for r in a if r.get('solved')), timed_out=sum(1 for r in a if r['timed_out']), wall_sum=round(sum(r['wall_s'] for r in a), 1),
                 wall_median=st.median(r['wall_s'] for r in a), wall_solved_median=st.median([r['wall_s'] for r in a if r.get('solved')] or [0]),
                 tool_wait_sum=round(sum(r['tool_wait_s'] for r in a), 1), tool_server_sum=round(sum(r['tool_server_s'] for r in a), 1),
                 plumbing_sum=round(sum(r['plumbing_s'] for r in a), 1), model_sum=round(sum(r['model_s'] for r in a), 1), bash_calls=sum(r['n_bash'] for r in a), killed_calls=sum(r['killed_calls'] for r in a),
                 by_how={k: {kk: round(vv, 1) for kk, vv in v.items()} for k, v in by.items()}, errors=sum(r['errors'] for r in a), sync_errors=sum(r['sync_errors'] for r in a),
                 files_pulled_back=sum(r['pulled'] for r in a), leaked=sum(1 for r in a if r['leak']), solved_clean=sum(1 for r in a if r.get('solved') and not r['leak']), conflicts=sum(r['conflicts'] for r in a), git_refused=sum(r['nogit'] for r in a),
                 wall_dist=dist([r['wall_s'] for r in a]), tool_wait_dist=dist([r['tool_wait_s'] for r in a]), model_dist=dist([r['model_s'] for r in a]), calls_dist=dist([r['n_bash'] for r in a]))
        if arm == 'plain':
            s['sandbox_s'] = s['wall_sum']; s['usd'] = round(dollars('default', s['sandbox_s']), 5); s['machines'] = '%d x default (one per agent, alive for its session)' % len(a)
        else:
            sp = 0.0
            for run in sorted({r['run'] for r in a}):
                x = [r for r in a if r['run'] == run]; sp += max(r['t0'] + r['wall_s'] for r in x) - min(r['t0'] for r in x)
            s['span_s'] = round(sp, 1); s['sandbox_s'] = round(sum(n for t, n in km) * sp, 1); s['usd'] = round(sum(dollars(t, n * sp) for t, n in km), 5)
            s['machines'] = ', '.join('%d x %s' % (n, t) for t, n in km) + ' for the span of the run (whole fleet charged to these agents)'
        summ[arm] = s
    P('## Arms'); P(); P('| | plain | keel |'); P('|---|---|---|')
    if len(summ) == 2:
        p, k = summ['plain'], summ['keel']
        for label, key in [('agents', 'agents'), ('solved (cold recheck: failing tests of the mutant + tsc)', 'solved'), ('sessions that found and read a pristine copy of the repo on the machine (answer key)', 'leaked'), ('solved, without those', 'solved_clean'), ('hit the session timeout', 'timed_out'), ('wall s: distribution', 'wall_dist'),
                           ('wall s, sum', 'wall_sum'), ('wall s, median of solved', 'wall_solved_median'), ('tool-wait s (client, incl. plumbing): distribution', 'tool_wait_dist'), ('tool-wait s, sum', 'tool_wait_sum'),
                           ('server-side command s, sum', 'tool_server_sum'), ('plumbing s (delta, transport, write-back), sum', 'plumbing_sum'), ('model + local tools s, sum', 'model_sum'),
                           ('model s: distribution', 'model_dist'), ('Bash calls', 'bash_calls'), ('Bash calls per agent', 'calls_dist'), ('Bash calls cut by the harness timeout (command kept running remotely)', 'killed_calls'), ('exec errors', 'errors'), ('write-back errors', 'sync_errors'),
                           ('files written back to the agent checkout', 'files_pulled_back'), ('write-back conflicts', 'conflicts'), ('git commands refused (both arms)', 'git_refused'),
                           ('machines', 'machines'), ('sandbox-seconds', 'sandbox_s'), ('$ at list price', 'usd')]:
            P('| %s | %s | %s |' % (label, p.get(key), k.get(key)))
        P(); P('keel calls by how: ' + '; '.join('%s x%d: %.0f s server' % (h, v['n'], v['server_s']) for h, v in sorted(k['by_how'].items(), key=lambda kv: -kv[1]['server_s'])))
        P('plain calls by how: ' + '; '.join('%s x%d: %.0f s server' % (h, v['n'], v['server_s']) for h, v in sorted(p['by_how'].items(), key=lambda kv: -kv[1]['server_s'])))
        P(); P('## Pairs (same mutant, same run)'); P(); P('| run | mutant | plain wall | keel wall | keel/plain | plain tool-wait | keel tool-wait | plain calls | keel calls | solved p/k |'); P('|---|---|---|---|---|---|---|---|---|---|')
        pairs = []
        for run in args:
            for m in sorted({r['mutant'] for r in rows if r['run'] == run}):
                a = {r['arm']: r for r in rows if r['run'] == run and r['mutant'] == m}
                if len(a) == 2:
                    pp, kk = a['plain'], a['keel']; pairs.append(dict(run=run, mutant=m, plain_wall=pp['wall_s'], keel_wall=kk['wall_s'], plain_tool=pp['tool_wait_s'], keel_tool=kk['tool_wait_s'],
                                                                     plain_calls=pp['n_bash'], keel_calls=kk['n_bash'], plain_solved=pp.get('solved'), keel_solved=kk.get('solved')))
                    P('| %s | %s | %.0f | %.0f | %.2f | %.0f | %.0f | %d | %d | %s/%s |' % (run, m, pp['wall_s'], kk['wall_s'], kk['wall_s'] / max(pp['wall_s'], 1), pp['tool_wait_s'], kk['tool_wait_s'], pp['n_bash'], kk['n_bash'], pp.get('solved'), kk.get('solved')))
        both = [x for x in pairs if x['plain_solved'] and x['keel_solved']]
        summ['keel_faster_all_pairs'] = sum(1 for x in pairs if x['keel_solved'] and (not x['plain_solved'] or x['keel_wall'] < x['plain_wall']))
        summ['pairs'] = pairs
        summ['pairs_both_solved'] = len(both); summ['keel_faster_pairs'] = sum(1 for x in both if x['keel_wall'] < x['plain_wall'])
        if both:
            summ['both_solved_wall'] = dict(plain=round(sum(x['plain_wall'] for x in both), 1), keel=round(sum(x['keel_wall'] for x in both), 1))
            summ['both_solved_tool'] = dict(plain=round(sum(x['plain_tool'] for x in both), 1), keel=round(sum(x['keel_tool'] for x in both), 1))
            P(); P('Pairs solved by both: %d; keel faster in %d. Sum wall %.0f s plain vs %.0f s keel; sum tool-wait %.0f vs %.0f s.' % (len(both), summ['keel_faster_pairs'], summ['both_solved_wall']['plain'], summ['both_solved_wall']['keel'], summ['both_solved_tool']['plain'], summ['both_solved_tool']['keel']))
    P(); P('Prices $/h: %s. Agents are stochastic: one pair is an anecdote, read the distributions.' % json.dumps(PRICE_PER_H))
    name = '+'.join(args)
    od = '%s/runs/%s' % (HERE, args[0]) if len(args) == 1 else '%s/results' % HERE
    open('%s/table%s.md' % (od, '' if len(args) == 1 else '-' + name), 'w').write('\n'.join(L) + '\n')
    json.dump(dict(runs=args, arms=summ, agents=[{k: v for k, v in r.items() if k not in ('final_delta',)} for r in rows]), open('%s/summary%s.json' % (od, '' if len(args) == 1 else '-' + name), 'w'), indent=1)
    print('\n'.join(L))


if __name__ == '__main__':
    main()
