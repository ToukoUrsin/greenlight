#!/usr/bin/env python3
"""shim/diffcase.py <warm.jsonl> <cold.jsonl> <state> <shape>: unified diff of the normalised stdout/stderr of one case"""
import json, sys, os, difflib
KD = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, KD + '/workload'); sys.path.insert(0, KD + '/shim')
import normalize
from prove import tool_of
def load(f, st, sh):
    r = None
    for l in open(f):
        o = json.loads(l)
        if o['state'] == st and o['shape'] == (('P1' if sh == 'P2' else sh) if 'cold' in os.path.basename(f) else sh) and 'exit' in o: r = o
    return r
w, c = load(sys.argv[1], sys.argv[3], sys.argv[4]), load(sys.argv[2], sys.argv[3], sys.argv[4])
tool = tool_of(w['cmd'])
for k in ('stdout', 'stderr'):
    a, b = normalize.normalize(tool, c[k]).split('\n'), normalize.normalize(tool, w[k]).split('\n')
    d = list(difflib.unified_diff(a, b, 'cold ' + k, 'warm ' + k, lineterm='', n=1))
    print('%s: %d cold lines, %d warm lines, %d diff lines' % (k, len(a), len(b), len(d)))
    print('\n'.join(x[:230] for x in d[:int(os.environ.get('N', '40'))]))
