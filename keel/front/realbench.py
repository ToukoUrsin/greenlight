#!/usr/bin/env python3
"""front/realbench.py <trace-cmds.json>: replay the RECORDED small agent calls (everything that is not test/lint/typecheck/node), per
recorded session and in recorded order, sequentially on one keep-alive connection, through
  (a) keeld cold (real bash -c per call)  (b) keeld alone, auto (its memo)  (c) keel-front in front of the same keeld.
Each pass uses its own sessions, so writes made by the commands themselves replay identically. Also compares every answer the
front gave natively with the cold pass (same position in the same session history). Run on the keeld sandbox."""
import os, sys, re, json, time, http.client, urllib.parse, collections
cmds = json.load(open(sys.argv[1]))
FRONT = os.environ.get('FRONT', 'http://127.0.0.1:8791'); KEELD = os.environ.get('KEELD', 'http://127.0.0.1:8780')
TOKEN = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'token')).read().strip()
class C:
    def __init__(self, url):
        u = urllib.parse.urlparse(url); self.c = http.client.HTTPConnection(u.hostname, u.port, timeout=60)
    def exec(self, session, cmd, mode):
        body = json.dumps(dict(session=session, cmd=cmd, cwd='.', delta={}, timeout_s=20, mode=mode)).encode()
        self.c.request('POST', '/exec', body=body, headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
        r = self.c.getresponse(); d = r.read(); return json.loads(d) if r.status == 200 else {'how': 'http%d' % r.status, 'exit': None, 'stdout': '', 'stderr': ''}
HEAVY = ('vitest', 'test:', 'tsc', 'eslint', 'prettier', 'pnpm', 'npx', 'npm ', 'node ')
small = [c for c in cmds if not any(h in c['cmd'] for h in HEAVY)]
sel = [c for c in small if c.get('cwd', '.') in ('.', '') and not c['cmd'].lstrip().startswith(('until', 'for ', 'while ')) and 'sleep' not in c['cmd']]
run = str(int(time.time()) % 100000)
def replay(url, prefix, mode):
    conn = C(url); lat = []; hows = collections.Counter(); outs = []
    for c in sel:
        sid = prefix + run + '-' + re.sub('[^A-Za-z0-9]', '', c['session'])[-20:]
        t = time.time(); r = conn.exec(sid, c['cmd'], mode); lat.append((time.time() - t) * 1000)
        hows[r['how']] += 1; outs.append((r['how'], r['exit'], r['stdout'], r['stderr']))
    s = sorted(lat)
    return dict(total_ms=round(sum(lat)), p50_ms=round(s[len(s) // 2], 3), p90_ms=round(s[int(len(s) * .9)], 3), p99_ms=round(s[int(len(s) * .99)], 1), how=dict(hows)), outs, lat
print(json.dumps(dict(recorded_calls=len(cmds), small=len(small), replayed=len(sel), sessions=len(set(c['session'] for c in sel)),
                      baseline_recorded_ms=round(sum(c.get('ms', 0) for c in sel)))), flush=True)
replay(KEELD, 'rbw', 'auto'); time.sleep(8)          # keeld learns (cold + async trace)
res = {}
for name, url, mode in (('keeld_cold', KEELD, 'cold'), ('keeld_auto', KEELD, 'auto'), ('front', FRONT, 'auto')):
    res[name], outs, lat = replay(url, 'rb' + name[-1] + name[0], mode); res[name]['_o'] = outs; res[name]['_l'] = lat
    print(json.dumps(dict(path=name, **{k: v for k, v in res[name].items() if k[0] != '_'})), flush=True)
fo, co, fl, cl, kl = res['front']['_o'], res['keeld_cold']['_o'], res['front']['_l'], res['keeld_cold']['_l'], res['keeld_auto']['_l']
nat = [i for i, o in enumerate(fo) if o[0] == 'native']; bad = [i for i in nat if fo[i][1:] != co[i][1:]]
srv = [i for i, o in enumerate(fo) if o[0] in ('native', 'memo', 'dedupe')]; prox = [i for i in range(len(fo)) if i not in set(srv)]
ka = res['keeld_auto']['_o']
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'realbench-calls.jsonl'), 'w') as f:
    for i in range(len(sel)): f.write(json.dumps(dict(i=i, cmd=sel[i]['cmd'][:300], front_how=fo[i][0], front_ms=round(fl[i], 3), keeld_how=ka[i][0], keeld_ms=round(kl[i], 3), cold_ms=round(cl[i], 3), out_bytes=len(fo[i][2]))) + '\n')
S = lambda idx, l: round(sum(l[i] for i in idx))
print(json.dumps(dict(front_native=len(nat), native_equal_to_cold_pass=len(nat) - len(bad), native_differs=len(bad),
    served_by_front=dict(calls=len(srv), front_ms=S(srv, fl), keeld_auto_ms=S(srv, kl), keeld_cold_ms=S(srv, cl), baseline_recorded_ms=round(sum(sel[i].get('ms', 0) for i in srv))),
    proxied_by_front=dict(calls=len(prox), front_ms=S(prox, fl), keeld_auto_ms=S(prox, kl), keeld_cold_ms=S(prox, cl)),
    differs=[dict(cmd=sel[i]['cmd'][:160], front=[fo[i][1], fo[i][2][:120], fo[i][3][:120]], cold=[co[i][1], co[i][2][:120], co[i][3][:120]]) for i in bad[:4]])))
