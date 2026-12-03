"""gen/keelrun.py: run a unit set for a session state through keeld (mode cold = plain run in the session overlay) and return pytest stats."""
import json, os, sys, time, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sessions as S, keelcore
PYT = '.venv/bin/python -m pytest -q -p no:cacheprovider -p no:pretty -p pytest_keel -rfE '
def run_units(session, names, state):
    f = '/tmp/keel-gen/st-%s.json' % uuid.uuid4().hex[:10]
    args = 'tests' if names == keelcore.ALL else ' '.join(sorted(names))
    cmd = S.ENV + 'PYTHONPATH=/home/user/gen KEEL_STATS=%s %s%s > /dev/null 2>&1; echo KEELSTATS; cat %s' % (f, PYT, args, f)
    t = time.time()
    r = S.http('POST', '/exec', json.dumps(dict(session=session, cmd=cmd, cwd='.', delta=dict(state), timeout_s=900, mode='cold')).encode())
    out = r['stdout'].split('KEELSTATS\n', 1)
    st = json.loads(out[1]) if len(out) > 1 and out[1].strip() else dict(exit=-1, stats={}, err=r['stdout'][-500:] + r['stderr'][-500:])
    st['ms'] = (time.time() - t) * 1000; st['cpu_s'] = (r.get('detail') or {}).get('cpu_s', 0)
    return st
class Py:
    import pyselect
    handles = staticmethod(lambda p: p.endswith('.py'))
    touched = staticmethod(pyselect.touched)
def changes_of(state):
    return {p: (open(os.path.join('/var/keel/base', p), 'rb').read() if os.path.exists(os.path.join('/var/keel/base', p)) else None,
                S.blob(h) if h else None) for p, h in state.items()}
