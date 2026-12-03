#!/usr/bin/env python3
"""memo/cost_views.py <race-results-dir> [--keel-machines large:20]: keel's cost two ways, from the replayer rows.
  fleet   = every keel machine billed from run start until the last keel session ends (what the fleet costs for this run)
  per use = core-seconds each call actually held (max(cpu_s, run s without queue) = at least one core while it runs) x the large
            machine's price per core-second (what a shared, always-on fleet charges this run's calls)
  baseline (cost.py's real-think view) = one default sandbox per agent for its whole session
  break-even = agents at which M machines cost the same per hour as one default sandbox per agent
Prices: race/cost.py (Boat list prices, per-second billing). large = 8 vCPU, default = 4 vCPU."""
import json, os, sys, subprocess
HERE = os.path.dirname(os.path.abspath(__file__)); K = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(K, 'race')); import cost
d = sys.argv[1]
mach = sys.argv[sys.argv.index('--keel-machines') + 1] if '--keel-machines' in sys.argv else open(os.path.join(d, 'keel-machines.txt')).read().strip()
ms = cost.parse_machines(mach)
VCPU = {'small': 2, 'default': 4, 'large': 8, 'xlarge': 16}
rows = [json.loads(l) for l in open(os.path.join(d, 'calls-keel.jsonl')) if l.strip()]
t0 = min(r['t'] for r in rows if r.get('kind') in ('run_start', 'session_start'))
ends = [r['t'] for r in rows if r.get('kind') == 'session_end'] + [r.get('t_end', 0) for r in rows if r.get('kind') == 'call']
span = max(ends) - t0
fleet = sum(n * cost.dollars(t, span) for t, n in ms)
per_core_s = sum(n * cost.PRICE_PER_H[t] / 3600.0 for t, n in ms) / sum(n * VCPU[t] for t, n in ms)
calls = [r for r in rows if r.get('kind') == 'call' and not r.get('error')]
def held_s(r):
    dt = r.get('detail') or {}
    s = dt.get('run_ms') if dt.get('run_ms') is not None else dt.get('handler_ms')
    if s is None: s = max(0.0, (r.get('ms') or 0) - (dt.get('queue_ms') or 0))
    return s / 1000.0
core_s = sum(max(r.get('cpu_s') or 0, held_s(r)) for r in calls)
out = dict(run=os.path.basename(d.rstrip('/')), keel_machines=mach, fleet_span_s=round(span, 1), keel_fleet_usd=round(fleet, 4),
           keel_core_s=round(core_s, 1), keel_per_use_usd=round(core_s * per_core_s, 4),
           break_even_agents=round(sum(n * cost.PRICE_PER_H[t] for t, n in ms) / cost.PRICE_PER_H['default'], 1))
try:
    b = subprocess.run([sys.executable, os.path.join(K, 'race', 'cost.py'), d, '--keel-machines', mach], capture_output=True, text=True, timeout=120).stdout
    out['cost_py'] = [l for l in b.splitlines() if l.strip()][-8:]
except Exception as e: out['cost_py'] = repr(e)
print(json.dumps(out, indent=1))
