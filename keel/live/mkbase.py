#!/usr/bin/env python3
"""Base manifest of the pinned local checkout: path -> [size, mtime_ns, sha256]. python3 live/mkbase.py [src] > live/state/base.json"""
import hashlib, json, os, stat, sys
src = sys.argv[1] if len(sys.argv) > 1 else '/bulk2/runs/arctichack/src/excalidraw'
out = {}
for dp, dns, fns in os.walk(src):
    dns[:] = [d for d in dns if d not in ('node_modules', '.git')]
    for f in fns:
        p = os.path.join(dp, f); s = os.lstat(p)
        if stat.S_ISREG(s.st_mode):
            out[os.path.relpath(p, src)] = [s.st_size, s.st_mtime_ns, hashlib.sha256(open(p, 'rb').read()).hexdigest()]
json.dump(out, sys.stdout)
