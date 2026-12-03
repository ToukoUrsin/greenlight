#!/usr/bin/env python3
"""live/finalize_pair.py <run> [--main] [note ...] : copy the pair's card to live/demo/card-<run>.json with notes; --main also makes it
live/demo/pair.cast + live/demo/card.json (what demo.sh --replay and the deck use)."""
import json, os, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__)); run = sys.argv[1]; main = '--main' in sys.argv; notes = [a for a in sys.argv[2:] if a != '--main']
C = json.load(open('%s/runs/%s/card.json' % (HERE, run)))
C['notes'] = notes
C['calls_keel'] = []; C['calls_plain'] = []
import glob
for arm in ('keel', 'plain'):
    for f in glob.glob('%s/runs/%s/%s-*/calls.jsonl' % (HERE, run, arm)):
        for l in open(f):
            c = json.loads(l)
            if c.get('kind') == 'call' and ((c.get('client_ms') or 0) >= 3000 or c.get('parts')):
                C['calls_' + arm].append(dict(cmd=(c.get('cmd') or '')[:160], how=c.get('how'), wait_s=round((c.get('client_ms') or 0) / 1000, 1)))
json.dump(C, open('%s/runs/%s/card.json' % (HERE, run), 'w'), indent=1)
json.dump(C, open('%s/demo/card-%s.json' % (HERE, run), 'w'), indent=1)
if main:
    json.dump(C, open(HERE + '/demo/card.json', 'w'), indent=1)
    src = '%s/demo/%s.cast' % (HERE, run)
    if os.path.exists(src): shutil.copyfile(src, HERE + '/demo/pair.cast')
print(json.dumps({k: C[k] for k in ('run', 'time_plain', 'time_keel', 'solved_plain', 'solved_keel', 'checks', 'tool_wait', 'machine_seconds', 'cost_plain', 'cost_keel_whole', 'cost_keel_per_use', 'per_1000')}))
