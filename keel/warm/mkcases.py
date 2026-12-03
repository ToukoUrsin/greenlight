#!/usr/bin/env python3
"""Build verification cases (full file contents) from workload: every mutant (base+mutant delta) and, per recorded trace,
every distinct workspace state at which the agent ran a test command (mutant delta + the trace's writes so far).
Usage: python3 mkcases.py <keel_dir> <out_dir>.  Writes <out>/<id>.json = {"delta": {rel: content|null}, "meta": {...}}"""
import json, os, sys, glob, hashlib
K, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
blob = lambda s: None if s is None else open(os.path.join(K, 'workload', 'blobs', s), encoding='utf8', errors='surrogateescape').read()
n = 0
for d in sorted(glob.glob(os.path.join(K, 'workload/mutants/*/delta.json'))):
    mid = os.path.basename(os.path.dirname(d)); dl = json.load(open(d))
    json.dump(dict(delta={p: blob(s) for p, s in dl.items()}, meta=dict(kind='mutant', id=mid)), open(os.path.join(OUT, mid + '.json'), 'w')); n += 1
seen = set(); t = 0
for d in sorted(glob.glob(os.path.join(K, 'workload/mutants/*/delta.json'))):   # a trace state equal to a mutant = already a case
    seen.add(hashlib.sha256(json.dumps(sorted(json.load(open(d)).items())).encode()).hexdigest())
for f in sorted(glob.glob(os.path.join(K, 'workload/traces/*.jsonl'))):
    ev = [json.loads(l) for l in open(f)]
    meta = ev[0]; mid = meta.get('mutant')
    mp = os.path.join(K, 'workload/mutants', mid or '-', 'delta.json')
    delta = dict(json.load(open(mp))) if os.path.exists(mp) else {}
    k = 0
    for e in ev:
        if e['kind'] == 'write' and e.get('path') and not e['path'].startswith('/'):
            delta[e['path']] = e.get('sha')
        if e['kind'] == 'exec' and e.get('tool') == 'test':
            key = hashlib.sha256(json.dumps(sorted(delta.items())).encode()).hexdigest()
            if key in seen: continue
            seen.add(key)
            try: dd = {p: blob(s) for p, s in delta.items()}
            except FileNotFoundError: continue
            k += 1; cid = '%s-%02d' % (meta['session'], k)
            json.dump(dict(delta=dd, meta=dict(kind='trace', id=cid, session=meta['session'], mutant=mid, cmd=e['cmd'])), open(os.path.join(OUT, cid + '.json'), 'w')); t += 1
print('mutant cases', n, 'trace states', t)
