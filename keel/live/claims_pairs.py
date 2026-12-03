#!/usr/bin/env python3
"""live/claims_pairs.py : add the s1 sweep and the demo pairs to live/results/claims.json (format of status/story.md).
Reads live/runs/s1/summary.json and live/runs/pair*/card.json; keeps the r1 entries (the loss) written by claims.py."""
import json, os, time
HERE = os.path.dirname(os.path.abspath(__file__)); cf = os.path.join(HERE, 'results', 'claims.json')
out = [c for c in json.load(open(cf)) if not c['id'].startswith(('live.s1.', 'live.pair'))]
for c in out:
    if 'r1' in c['result_file'] and not c['id'].startswith('live.r1.') and c['id'] != 'live.plumbing': c['id'] = c['id'].replace('live.', 'live.r1.', 1)
def at(p): return time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime(os.path.getmtime(p)))
sp = os.path.join(HERE, 'runs', 's1', 'summary.json')
if os.path.exists(sp):
    S = json.load(open(sp)); p, k = S['arms']['plain'], S['arms']['keel']
    note = ' (run s1: 5 bugs x 2 live Claude Code agents per arm, Haiku, 600 s limit; plain = one default sandbox per agent, keel = wave-3 fleet of 14 large machines shared)'
    eq = 'solved by cold recheck: plain %d/%d, keel %d/%d' % (p['solved'], p['agents'], k['solved'], k['agents'])
    def c(i, claim, b, o, unit, kind='time'): return dict(id=i, layer='live', claim=claim + note, baseline=b, ours=o, unit=unit, equal_outputs=eq, repro='python3 live/race.py run --run <new> --mutants <same 5 x2>; python3 live/report.py s1 --keel-machines large:14', result_file='live/runs/s1/summary.json', measured_at=at(sp), ratio_kind=kind)
    out += [c('live.s1.wall', 'LIVE agents, wall time per agent session, sum', p['wall_sum'], k['wall_sum'], 's wall (sum)'),
            c('live.s1.wall_median', 'LIVE agents, wall time per agent session, median', p['wall_median'], k['wall_median'], 's wall (median)'),
            c('live.s1.tool_wait', 'LIVE agents, time waited on Bash calls, sum', p['tool_wait_sum'], k['tool_wait_sum'], 's tool-wait (sum)'),
            c('live.s1.solve_rate', 'LIVE agents, bugs fixed', p['solved'], k['solved'], 'agents solved', 'info'),
            c('live.s1.cost', 'LIVE agents, sandbox cost at Boat list price: per-agent default sandboxes for their sessions vs the whole 14-machine fleet for the span of the run (keel costs MORE here)', p['usd'], k['usd'], '$ per run')]
for run in sorted(os.listdir(os.path.join(HERE, 'runs'))):
    cp = os.path.join(HERE, 'runs', run, 'card.json')
    if not run.startswith('pair') or not os.path.exists(cp): continue
    C = json.load(open(cp)); ab = os.path.exists(os.path.join(HERE, 'runs', run, 'aborted'))
    if ab: continue
    fin = C.get('plain_done') and C.get('keel_done')
    note = ' (demo %s: two real Claude Code terminals, Haiku, ticket %s = 3 small fixes, rule "all three checks after every edit"; plain = one default sandbox, keel = keel-shell on one large machine%s%s)' % (
        run, C['ticket'], '; ' + '; '.join(C['notes']) if C.get('notes') else '', '' if fin else '; PLAIN SIDE NOT FINISHED when written: baseline is a lower bound')
    eq = 'solved by cold recheck on a plain sandbox: plain %s, keel %s' % (C.get('solved_plain'), C.get('solved_keel'))
    def c(i, claim, b, o, unit, kind='time'): return dict(id='live.%s.%s' % (run, i), layer='live', claim=claim + note, baseline=b, ours=o, unit=unit, equal_outputs=eq, repro='LIVE_RUN=<new> bash live/demo.sh --record', result_file='live/runs/%s/card.json' % run, measured_at=at(cp), ratio_kind=kind)
    out += [c('time', 'Demo pair, time from start key to agent done', C['time_plain'], C['time_keel'], 's'),
            c('tool_wait', 'Demo pair, time the agent waited on tool calls', C['tool_wait']['plain'], C['tool_wait']['keel'], 's'),
            c('machine_seconds', 'Demo pair, machine-seconds: plain holds its sandbox for the session, keel uses the shared machine only while a call runs', C['machine_seconds']['plain'], C['machine_seconds']['keel_in_use'], 'machine-s'),
            c('cost_per_use', 'Demo pair, compute $ at Boat list price, keel priced per use (large price x seconds in use)', C['cost_plain'], C['cost_keel_per_use'], '$'),
            c('cost_whole', 'Demo pair, compute $ at Boat list price, keel priced as the whole large machine for the session (one agent on it)', C['cost_plain'], C['cost_keel_whole'], '$')]
json.dump(out, open(cf, 'w'), indent=1); print(len(out), 'claims:', ' '.join(c['id'] for c in out))
