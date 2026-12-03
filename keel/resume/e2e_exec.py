#!/usr/bin/env python3
"""resume/e2e_exec.py [late|early] [BASEFILE] — through keeld's real /exec (handler "res-vitest-1w" registered there).
Session A: mode auto  -> keeld routes the command to resume/serve.py (or runs it itself when the handler declines with 422).
Session B: mode cold  -> keeld runs the same command with the same edit on its own machine.
Prints how/ms of both and whether the outputs are equal under verify.norm_min (in order) and as sorted lines."""
import sys, os, json, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE + '/../memo'); sys.path.insert(0, HERE)
from keelclient import Keel
import re
VT3 = 'pnpm test:app --watch=false --maxWorkers=1 --no-file-parallelism packages/math packages/common packages/element packages/utils packages/excalidraw/actions'
REL = {'late': 'packages/math/tests/vector.test.ts', 'early': 'packages/element/src/__tests__/transform.test.ts'}
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]'); DUR = re.compile(r'(?<![\w.])\d+(?:\.\d+)?\s?(?:ms|s|m)\b'); CLOCK = re.compile(r'\b\d{1,2}:\d{2}:\d{2}\b')


def norm(s):      # verify.norm_min without the keelres import (this script runs on the box)
    s = CLOCK.sub('<T>', DUR.sub('<D>', ANSI.sub('', s)))
    out, infail = [], False
    for line in s.split('\n'):
        if re.match(r'^ {3,}✓ ', line):
            if not infail:
                continue
            line = re.sub(r'\s*<D>\s*$', '', line)
        elif line.startswith(' ❯ '):
            infail = True
        elif re.match(r'^ [✓↓] ', line):
            infail = False
        out.append(line)
    return '\n'.join(out)


case = sys.argv[1]; rel = REL[case]
new = open(sys.argv[2] if len(sys.argv) > 2 else HERE + '/base/' + os.path.basename(rel), 'rb').read() + b'\nit("keel injected failure", () => {\n  expect("resumed").toBe("cold");\n});\n'
c = Keel(timeout=900)
sha = c.put_blob(new)
tag = '%d' % time.time()
res = {}
for name, mode in (('routed', 'auto'), ('keeld_cold', 'cold')):
    t0 = time.time()
    r = c.exec('res-e2e-%s-%s-%s' % (case, name, tag), VT3, delta={rel: sha}, mode=mode, blobs={sha: new}, timeout_s=600)
    res[name] = r
    d = r.get('detail') or {}
    print(json.dumps({'case': case, 'side': name, 'client_s': round(time.time() - t0, 2), 'how': r.get('how'), 'exit': r.get('exit'), 'ms': r.get('ms'),
                      'detail': {k: d.get(k) for k in ('handler', 'router', 'checkpoint', 'of', 'reusable_fraction', 'tail', 'why', 'tail_ms', 'materialize_ms', 'declined') if k in d}}), flush=True)
a, b = (norm(res[k].get('stdout', '') + res[k].get('stderr', '')) for k in ('routed', 'keeld_cold'))
print(json.dumps({'case': case, 'exit_equal': res['routed'].get('exit') == res['keeld_cold'].get('exit'), 'equal_in_order': a == b,
                  'equal_as_sorted_lines': sorted(a.split('\n')) == sorted(b.split('\n'))}))
if a != b:
    import difflib
    print('\n'.join(l[:200] for l in list(difflib.unified_diff(b.splitlines(), a.splitlines(), 'keeld_cold', 'routed', lineterm='', n=0))[:16]))
