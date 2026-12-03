#!/usr/bin/env python3
"""resume/e2e_keeld.py  [cmd-id]  — the keeld -> handler contract, end to end, without touching keeld's handler list.
Builds exactly the body memo/keeld.py route() sends (tool, argv, cmd, cwd, delta = whole session state as sha, blob_url,
session), with the edited file stored in keeld's own content store (PUT /blob/<sha> on KEEL_URL), and POSTs it to the
resume handler's public URL. Prints status, how, ms and the tail of stdout. Needs .keel-token."""
import sys, json, hashlib, urllib.request, urllib.error, time, os
HERE = os.path.dirname(os.path.abspath(__file__))
TOKEN = open(HERE + '/../.keel-token').read().strip()
KEEL = open(HERE + '/../memo/url').read().strip()
RES = os.environ.get('RES_URL', 'https://box-node-39bb04e437647bba-7811.on.boat.dev')
VT3 = 'pnpm test:app --watch=false --maxWorkers=1 --no-file-parallelism packages/math packages/common packages/element packages/utils packages/excalidraw/actions'
CASES = {
    'vt3-late': (VT3, 'packages/math/tests/vector.test.ts'),
    'vt3-early': (VT3, 'packages/element/src/__tests__/transform.test.ts'),
    'full-late': ('pnpm test:app --watch=false', 'packages/math/tests/vector.test.ts'),
    'full-early': ('pnpm test:app --watch=false', 'packages/element/src/__tests__/transform.test.ts'),
}


def http(method, url, data=None, timeout=600):
    rq = urllib.request.Request(url, data=data, method=method, headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
    try:
        r = urllib.request.urlopen(rq, timeout=timeout)
        return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def main():
    case = sys.argv[1] if len(sys.argv) > 1 else 'vt3-late'
    cmd, rel = CASES[case]
    base = open(sys.argv[2], 'rb').read() if len(sys.argv) > 2 else None
    if base is None:
        raise SystemExit('usage: e2e_keeld.py CASE BASEFILE   (BASEFILE = the base content of %s)' % rel)
    new = base + b'\nit("keel injected failure", () => {\n  expect("resumed").toBe("cold");\n});\n'
    sha = hashlib.sha256(new).hexdigest()
    st, body = http('PUT', KEEL + '/blob/' + sha, new)
    print('PUT blob to keeld content store:', st, body[:80].decode('utf8', 'replace'))
    req = dict(tool='test', argv=cmd.split()[2:], cmd=cmd, cwd='.', delta={rel: sha}, blob_url=KEEL + '/blob/', session='res-e2e-%d' % os.getpid())
    t0 = time.time()
    st, body = http('POST', RES + '/run', json.dumps(req).encode())
    ms = (time.time() - t0) * 1000
    try:
        j = json.loads(body)
    except Exception:
        j = {'raw': body[:300].decode('utf8', 'replace')}
    out = {'case': case, 'http': st, 'client_ms': round(ms, 1)}
    for k in ('exit', 'how', 'ms', 'declined', 'error', 'raw'):
        if k in j:
            out[k] = j[k]
    if 'detail' in j:
        out['detail'] = {k: j['detail'].get(k) for k in ('checkpoint', 'of', 'reusable_fraction', 'mode', 'tail', 'why', 'tail_ms', 'materialize_ms')}
    print(json.dumps(out))
    if 'stdout' in j:
        print('\n'.join(j['stdout'].strip().split('\n')[-7:]))


if __name__ == '__main__':
    main()
