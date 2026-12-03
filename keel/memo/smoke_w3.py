#!/usr/bin/env python3
"""memo/smoke_w3.py: wave-3 checks through the Exec API -> memo/results/smoke-w3-<ts>.json
  KEEL_URL=<front> python3 memo/smoke_w3.py
1 isolation: 'find /' from a session prints exactly what a fresh keel-base sandbox prints (3 lines, measured 12:55 on memo-f10)
2 typecheck after an API-changing edit (new export in packages/math): served by the hedge partner (tsgo) vs cold tsc in the same state
3 lint: npx eslint on one file through rw's shim vs the same command with the shim not used (mode cold = no shim? no: real eslint via --no-eslintrc? -> we time the plain run)
4 per-call cost of small commands (true, ls) with the namespace hiding"""
import json, os, sys, time, uuid, urllib.request
K = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = os.environ.get('KEEL_URL') or open(K + '/memo/url').read().strip()
TOK = open(K + '/.keel-token').read().strip()
def ex(session, cmd, mode='auto'):
    rq = urllib.request.Request(URL + '/exec', data=json.dumps(dict(session=session, cmd=cmd, cwd='.', delta={}, mode=mode)).encode(),
                                headers={'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json'})
    t = time.time(); r = json.loads(urllib.request.urlopen(rq, timeout=900).read()); r['wall_ms'] = (time.time() - t) * 1000; return r
P = 'memo-smoke-%s-' % uuid.uuid4().hex[:6]
FRESH = ['/var/lib/ascii-lazy/real/excalidraw/packages/excalidraw/components/FontPicker/useFontCatalog.tsx',
         '/var/lib/ascii-lazy/retired/home/excalidraw/packages/excalidraw/components/FontPicker/useFontCatalog.tsx',
         '/home/user/excalidraw/packages/excalidraw/components/FontPicker/useFontCatalog.tsx']
out = dict(url=URL, at=time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()))
r = ex(P + 'find', 'find / -name "useFontCatalog*" -not -path "/proc/*" 2>/dev/null')
lines = r['stdout'].split()
out['isolation'] = dict(lines=lines, fresh_sandbox=FRESH, equal=sorted(lines) == sorted(FRESH), ms=r['ms'])
edit = "sed -i '1i export const keelApiProbe: number = 1;' packages/math/src/index.ts"
ex(P + 'api', edit); ex(P + 'apicold', edit)
a = ex(P + 'api', 'pnpm test:typecheck'); c = ex(P + 'apicold', 'pnpm test:typecheck', mode='cold')
out['typecheck_api_edit'] = dict(served_how=a['how'], served_ms=a['ms'], cold_ms=c['ms'], identical=(a['stdout'], a['stderr'], a['exit']) == (c['stdout'], c['stderr'], c['exit']),
                                 detail={k: a.get('detail', {}).get(k) for k in ('handler', 'hedge', 'tsgo_ms', 'safe')})
l = ex(P + 'lint', 'npx eslint --max-warnings=0 packages/math/src/line.ts; echo "exit=$?"')
out['lint_one_file'] = dict(ms=l['ms'], stdout=l['stdout'][-200:], how=l['how'])
small = []
for i in range(5):
    for cmd in ('true', 'ls packages'):
        x = ex(P + 'small', cmd + ' # %d' % i); small.append(dict(cmd=cmd, ms=round(x['ms'], 1), run_ms=x.get('detail', {}).get('run_ms'), queue_ms=x.get('detail', {}).get('queue_ms')))
out['small'] = small
f = K + '/memo/results/smoke-w3-%s.json' % time.strftime('%H%M%S', time.gmtime())
json.dump(out, open(f, 'w'), indent=1); print(f); print(json.dumps({k: v for k, v in out.items() if k != 'small'}, indent=1)[:2500])
print('small ms', sorted(s['ms'] for s in small))
