
import re, sys
p = "/workspace/audio/venv/lib/python3.11/site-packages/allin1/models/dinat.py"
s = open(p).read()
old = "from natten.functional import natten1dav, natten1dqkrpb, natten2dav, natten2dqkrpb"
new = '''# Patched for NATTEN 0.17 (Greenlight audio lane): the legacy names were renamed; same maths, new call signature.
from natten.functional import na1d_av, na1d_qk, na2d_av, na2d_qk
def natten1dqkrpb(q, k, rpb, kernel_size, dilation): return na1d_qk(q, k, kernel_size=kernel_size, dilation=dilation, rpb=rpb)
def natten1dav(a, v, kernel_size, dilation): return na1d_av(a, v, kernel_size=kernel_size, dilation=dilation)
def natten2dqkrpb(q, k, rpb, kernel_size, dilation): return na2d_qk(q, k, kernel_size=kernel_size, dilation=dilation, rpb=rpb)
def natten2dav(a, v, kernel_size, dilation): return na2d_av(a, v, kernel_size=kernel_size, dilation=dilation)'''
if old in s:
    open(p, "w").write(s.replace(old, new)); print("patched")
else:
    print("already patched or different")
