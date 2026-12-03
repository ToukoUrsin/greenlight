#!/usr/bin/env python3
"""bench_tmp_adv.py URL: adversarial checks of '/tmp is session state' on a patched keeld (mode keel). Each case: record in a fresh
session A, then in session B first change /tmp, then ask memo-only: it must MISS, or (second run of this script on the same memo: an
entry recorded with that same prior /tmp exists) hit with output and /tmp state equal to cold. SOUND = never a wrong answer."""
import sys, os, json, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', 'memo'))
from keelclient import Keel
k = Keel(sys.argv[1]); R = hex(int(time.time()))[2:]; n = [0]
def ex(s, c, mode): return k.req('POST', '/exec', dict(session='%s-%s' % (R, s), cmd=c, cwd='.', delta={}, mode=mode, check='both'))
rows = []
CASES = [('append to a tmp file', 'echo x >> /tmp/app.txt; echo done', 'echo pre > /tmp/app.txt', 'cat /tmp/app.txt'),
         ('existence probe', 'test -e /tmp/flag && echo yes || echo no', 'touch /tmp/flag', None),
         ('listing', 'ls /tmp', 'touch /tmp/extra', None),
         ('read a tmp file', 'cat /tmp/in.txt 2>&1; echo rc=$?', 'echo data > /tmp/in.txt', None),
         ('O_EXCL create', 'set -C; echo 1 > /tmp/lock && echo got || echo busy', 'touch /tmp/lock', None)]
for name, c, prep, after in CASES:
    n[0] += 1; i = n[0]
    a = ex('a%d' % i, c, 'keel')
    same = ex('s%d' % i, c, 'memo-only'); cold_same = ex('t%d' % i, c, 'cold')
    ex('b%d' % i, prep, 'keel'); b = ex('b%d' % i, c, 'memo-only'); ex('c%d' % i, prep, 'cold'); cold_b = ex('c%d' % i, c, 'cold')
    row = dict(case=name, cmd=c, stored=bool(a['detail'].get('memo_stored')), uncacheable=a['detail'].get('uncacheable'),
               fresh_session=same['how'], fresh_equal_cold=same['stdout'] == cold_same['stdout'] if same['how'] == 'memo' else None,
               after_prep=prep, changed_session=b['how'], miss_on=(b['detail'].get('miss_on') or [None])[0], cold_output_differs=cold_b['stdout'] != a['stdout'],
               SOUND=(b['how'] == 'miss') or (b['stdout'] == cold_b['stdout']))
    if after:
        if b['how'] != 'memo': ex('b%d' % i, c, 'keel')      # a hit (entry recorded earlier with the same prior /tmp) already replayed the state
        x = ex('b%d' % i, after, 'cold')['stdout']; y = ex('c%d' % i, after, 'cold')['stdout']
        row['state_after_equal_cold'] = x == y; row['SOUND'] = row['SOUND'] and x == y
        z = ex('s%d' % i, after, 'cold')['stdout']; w = ex('t%d' % i, after, 'cold')['stdout']; row['replayed_state_equal_cold'] = z == w; row['SOUND'] = row['SOUND'] and z == w
    rows.append(row); print(json.dumps(row), flush=True)
json.dump(dict(when=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), url=sys.argv[1], rows=rows, sound=sum(r['SOUND'] for r in rows), cases=len(rows)),
          open(os.path.join(HERE, 'results', 'w3-tmp-adversarial.json'), 'w'), indent=1)
print('sound %d/%d' % (sum(r['SOUND'] for r in rows), len(rows)))
