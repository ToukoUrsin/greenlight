#!/usr/bin/env python3
"""Certify a vtworker's base render against the cold base run: python3 cmp_base.py <port> <cold.out> <cold.err>"""
import json, urllib.request, sys, difflib, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import frame
port, co, ce = sys.argv[1], open(sys.argv[2]).read(), open(sys.argv[3]).read()
r = json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:%s/render' % port, data=b'{}'), timeout=120).read())
so, se = frame.pnpm_frame('vt', r['stdout'], r['exit'])
a, b = frame.normalize('vt', so), frame.normalize('vt', co)
c, d = frame.normalize('vt', se + r['stderr']), frame.normalize('vt', ce)
print('stdout eq', a == b, 'stderr eq', c == d, 'exit', r['exit'])
print('\n'.join(list(difflib.unified_diff(b.splitlines(), a.splitlines(), 'cold', 'warm', lineterm='', n=1))[:30]))
print('\n'.join(list(difflib.unified_diff(d.splitlines(), c.splitlines(), 'cold', 'warm', lineterm='', n=1))[:30]))
