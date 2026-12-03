#!/usr/bin/env python3
"""spec/sum3.py ROUND...: one-screen summary of report.py's ab-<rounds>.json (run report.py first) + $ at Boat list prices
(1 wait-s of a default agent sandbox = $1.0e-5; 1 vCPU-s of a large keel machine = $2.5e-6) + gate/cancel counters."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
o = json.load(open(os.path.join(HERE, 'results', 'ab-%s.json' % '+'.join(sys.argv[1:]))))
tw, cpu, sp, idn = o['tool_wait_s'], o['machine_cpu_s'], o['speculation'], o['identity']
usd = lambda w, c: w * 1.0e-5 + c * 2.5e-6
g = c = 0
for r in sys.argv[1:]:
    b = json.load(open(os.path.join(HERE, 'results', r, 'spec-stats-before.json'))); a = json.load(open(os.path.join(HERE, 'results', r, 'spec-stats.json')))
    g += a.get('gate_skips', 0) - b.get('gate_skips', 0); c += a.get('cancelled_on_miss', 0) - b.get('cancelled_on_miss', 0)
out = dict(rounds=sys.argv[1:], sessions=o['sessions'], tool_wait_s=tw, machine_cpu_s=cpu, usd=dict(nospec=round(usd(tw['nospec'], cpu['nospec']), 5), spec=round(usd(tw['spec'], cpu['spec']), 5)),
           speculation=sp, gate_skips=g, cancelled_on_real_test=c, identity=idn, errors=o['errors'])
print('sessions', o['sessions'], '| tool-wait', tw['nospec'], '->', tw['spec'], 's (', -tw['saved_pct'], 'pct) | cpu', cpu['nospec'], '->', cpu['spec'], '(', cpu['extra_pct'], 'pct) | usd', out['usd']['nospec'], '->', out['usd']['spec'])
print('issued', sp['issued'], 'finished', sp['finished'], 'cancelled', sp['cancelled'], 'errors', sp['errors'], '| served launches', sp['segments_served'], 'of', sp['segments_seen'],
      '(ready', sp['served_finished_before_call'], 'join', sp['served_by_join'], ') finished unused', sp['finished_unused'], '| gate_skips', g, 'cancelled_on_real_test', c)
print('identity: compared', idn['calls_compared'], 'byte-equal', idn['equal_between_arms'], 'verdict-equal', idn['verdict_equal'], '| served', idn['spec_served_calls'], 'byte', idn['spec_served_equal'],
      'verdict', idn['spec_served_verdict_equal'], '| errors', o['errors'])
for m in o['rounds']: print('  ', m['round'], m.get('order'), 'cpu', round(m['cpu_s_nospec']), '->', round(m['cpu_s_spec']), 'wall', m['wall_nospec_s'], '->', m['wall_spec_s'])
json.dump(out, open(os.path.join(HERE, 'results', 'w3-%s.json' % (os.environ.get('TAG') or 'sum')), 'w'), indent=1)
