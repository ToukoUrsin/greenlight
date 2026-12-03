import sys, json, time
sys.path.insert(0, '../memo')
from keelclient import Keel
out = {}
for label, url in (('keel-inline', sys.argv[1]), ('strace-seccomp (unpatched keeld)', sys.argv[2])):
    k = Keel(url); R = hex(int(time.time()))[2:]
    rows = []
    for c in ['python3 -c "import tempfile; print(tempfile.gettempdir())"', 'python3 -c "import tempfile; f = tempfile.NamedTemporaryFile(); f.write(b\'x\'); print(1)"',
              'git status > /tmp/gs.log; wc -l < /tmp/gs.log', 'cat /tmp/gs.log | head -3']:
        mode = 'keel' if 'keel' in label else 'seccomp'
        a = k.req('POST', '/exec', dict(session=R + '-pa', cmd=c, cwd='.', delta={}, mode=mode))
        b = k.req('POST', '/exec', dict(session=R + '-pb', cmd=c, cwd='.', delta={}, mode='memo-only', check='both'))
        cc = k.req('POST', '/exec', dict(session=R + '-pc', cmd=c, cwd='.', delta={}, mode='cold'))
        rows.append(dict(cmd=c, stored=bool(a['detail'].get('memo_stored')), uncacheable=a['detail'].get('uncacheable'), other_session=b['how'], miss_on=(b['detail'].get('miss_on') or [None])[0],
                         equal_cold=(b['stdout'], b['exit']) == (cc['stdout'], cc['exit']) if b['how'] == 'memo' else None, out=cc['stdout'][:60]))
        print(label, json.dumps(rows[-1]))
    out[label] = rows
json.dump(out, open('results/w3-tmp-python-git.json', 'w'), indent=1)
