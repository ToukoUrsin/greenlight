#!/usr/bin/env python3
"""live/claims.py <run> [<run> ...] : live/results/claims.json (contract in status/story.md) from report.py's summary of those runs.
Run report.py first: python3 live/report.py r1 [r2]"""
import json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
runs = sys.argv[1:]
name = 'runs/%s/summary.json' % runs[0] if len(runs) == 1 else 'results/summary-%s.json' % '+'.join(runs)
S = json.load(open(os.path.join(HERE, name))); p, k = S['arms']['plain'], S['arms']['keel']
rf = 'live/' + name; repro = 'python3 live/race.py run --run <new> --mutants <same 10>; python3 live/report.py ' + ' '.join(runs)
at = time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime(os.path.getmtime(os.path.join(HERE, name))))
note = ' (%d live Claude Code agents per arm, Haiku, same prompt + mutants, runs %s; plain = one default sandbox per agent, keel = shared keeld fleet)' % (p['agents'], ', '.join(runs))
eq = 'solved by cold recheck: plain %d/%d, keel %d/%d' % (p['solved'], p['agents'], k['solved'], k['agents'])
def c(id_, claim, b, o, unit, kind='time'):
    return dict(id=id_, layer='live', claim=claim + note, baseline=b, ours=o, unit=unit, equal_outputs=eq, repro=repro, result_file=rf, measured_at=at, ratio_kind=kind)
out = [
    c('live.wall', 'LIVE agents, wall time per agent session, sum', p['wall_sum'], k['wall_sum'], 's wall (sum)'),
    c('live.tool_wait', 'LIVE agents, time the agent waits on Bash calls (client side, incl. keel-shell plumbing), sum', p['tool_wait_sum'], k['tool_wait_sum'], 's tool-wait (sum)'),
    c('live.solve_rate', 'LIVE agents, bugs fixed (failing tests of the mutant pass + tsc clean in a cold recheck on a plain sandbox)', p['solved'], k['solved'], 'agents solved', 'info'),
    c('live.cost', 'LIVE agents, sandbox cost at Boat list price: per-agent sandboxes for their sessions vs the whole fleet for the span of the run', p['usd'], k['usd'], '$ per run'),
    c('live.plumbing', 'keel-shell plumbing per Bash call (delta + transport + write-back), mean; baseline = a local shell (0)', 0.0, round(1000 * k['plumbing_sum'] / max(1, k['bash_calls']), 1), 'ms per call (keel arm mean)', 'info'),
]
os.makedirs(os.path.join(HERE, 'results'), exist_ok=True)
json.dump(out, open(os.path.join(HERE, 'results', 'claims.json'), 'w'), indent=1)
print(json.dumps(out, indent=1))
