#!/usr/bin/env python3
"""memo/bench_lint.py: per-file lint units for 'pnpm test:code' vs the real command, same deltas.
For each delta: keeld auto (how=memo-file) vs cold full eslint in a fresh session; identical stdout/stderr/exit?"""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from keelclient import Keel
k = Keel()
SRC = os.environ.get('KEEL_SRC', '/bulk2/runs/arctichack/src/excalidraw')
while k.stats().get('lintsplit', {}).get('state') != 'ready':
    print('waiting for lint base:', k.stats().get('lintsplit')); time.sleep(10)
R = hex(int(time.time()))[2:]
def edit(rel, fn):
    txt = open(os.path.join(SRC, rel)).read(); new = fn(txt).encode()
    return {rel: k.put_blob(new)}
CASES = [
  ('leaf file, lint-clean edit', edit('packages/excalidraw/components/Card.tsx', lambda t: t + '\n// keel edit\n')),
  ('leaf file, adds an unused variable (warning -> exit 1)', edit('packages/excalidraw/components/Card.tsx', lambda t: t + '\nconst keelUnused = 1;\n')),
  ('utils index, adds == (eqeqeq)', edit('packages/utils/src/index.ts', lambda t: t + '\nexport const keelEq = (a: any) => a == null;\n')),
  ('App.tsx body-only edit (imports unchanged)', edit('packages/excalidraw/components/App.tsx', lambda t: t + '\n// keel edit\n')),
  ('App.tsx edit that changes its imports', edit('packages/excalidraw/components/App.tsx', lambda t: t.replace('import ', 'import "./Card";\nimport ', 1))),
  ('element/binding.ts import change (file in the 15-file cycle)', edit('packages/element/src/binding.ts', lambda t: t.replace('import ', 'import "./bounds";\nimport ', 1))),
  ('new file (falls back to full run)', {'packages/excalidraw/components/KeelNew.tsx': k.put_blob(b'export const keelNew = 1;\n')}),
]
rows = []
for i, (label, delta) in enumerate(CASES):
    a = k.exec('%s-L%d' % (R, i), 'pnpm test:code', delta=delta)
    c = k.exec('%s-Lc%d' % (R, i), 'pnpm test:code', delta=delta, mode='cold')
    row = dict(case=label, how=a['how'], ms=round(a['ms']), cold_ms=round(c['ms']), exit=a['exit'], cold_exit=c['exit'],
               identical=(a['exit'], a['stdout'], a['stderr']) == (c['exit'], c['stdout'], c['stderr']),
               relinted=a['detail'].get('relinted'), files=a['detail'].get('files'), fallback=a['detail'].get('lintsplit_fallback'))
    if not row['identical']: row['diff'] = dict(a_out=a['stdout'][-400:], c_out=c['stdout'][-400:], a_err=a['stderr'][-300:], c_err=c['stderr'][-300:])
    rows.append(row); print(json.dumps(row), flush=True)
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'bench-lint-%s.json' % time.strftime('%H%M%S'))
json.dump(rows, open(p, 'w'), indent=1); print('wrote', p)
