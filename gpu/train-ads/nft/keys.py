#!/usr/bin/env python3
"""Compare the tensor keys and shapes of two safetensors files from their headers (no torch): python3 keys.py A B"""
import json, struct, sys
def hdr(p):
    with open(p, 'rb') as f:
        n = struct.unpack('<Q', f.read(8))[0]; h = json.loads(f.read(n))
    h.pop('__metadata__', None); return {k: (v['dtype'], v['shape']) for k, v in h.items()}
a, b = hdr(sys.argv[1]), hdr(sys.argv[2])
print(json.dumps({'keys_a': len(a), 'keys_b': len(b), 'same_keys': set(a) == set(b), 'same_shapes_dtypes': a == b,
                  'only_a': sorted(set(a) - set(b))[:5], 'only_b': sorted(set(b) - set(a))[:5], 'example': sorted(a)[0]}))
