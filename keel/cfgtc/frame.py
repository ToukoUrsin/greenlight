"""pnpm framing + output normaliser shared by verify.py and the /run handler (python side)."""
import re
SCRIPT = {'tc': ('test:typecheck', 'tsc'), 'vt': ('test:app', 'vitest --watch=false')}
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')

def pnpm_frame(tool, out, exit):
    """-> (stdout, stderr) as 'pnpm <script>' prints them: pnpm 11 writes '$ <cmd>' to stderr, the tool output to
    stdout and on failure '[ELIFECYCLE] Command failed with exit code N.' to stdout (checked against cold runs)."""
    so = out
    if exit:
        so += '[ELIFECYCLE] Command failed with exit code %d.\n' % exit
    return so, '$ ' + SCRIPT[tool][1] + '\n'

try:  # the team's normaliser (workload/normalize.py): next to this file (sandbox copy) or in ../workload (repo)
    import os as _os, sys as _sys
    _sys.path.append(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', 'workload'))
    import normalize as _wl
    # same matches as workload/normalize.py's ROOT: its lazy (seg+/)*? with greedy segments = zero segments, else ONE greedy
    # run ending in '/' before a repo dir; written without the nested quantifier that backtracks exponentially (hung verify on m059)
    _la = r"(?=" + _wl.ROOT_DIRS + r"(?:[/\s:'\")\],]|$))"
    _wl.ROOT = re.compile(r"(?:file://)?/(?:" + _la + r"|[^\s:'\"()\[\]<>,]+/" + _la + r")")
except Exception:
    _wl = None

def normalize(tool, s):
    if _wl is not None:
        return _wl.normalize({'tc': 'typecheck', 'vt': 'test'}[tool], s)
    return _own_normalize(tool, s)

VT_FILE = re.compile(r'^ ?(✓|❯|×|↓) +\S+\.(test|spec)\.[tj]sx?\b')

def verdict(tool, norm):
    """The verdict-carrying lines of a normalised output (sorted): what passed/failed, why, and the totals.
    Drops console noise (stderr | ..., act() warnings, Sass deprecations) and timing-dependent slow-test lines."""
    if tool == 'tc':
        return sorted(l for l in norm.split('\n') if l.strip())
    keep = []
    for l in norm.split('\n'):
        s = l.strip()
        if VT_FILE.match(l) or s.startswith(('FAIL ', 'Test Files', 'Tests ', 'Snapshots', 'AssertionError', 'Error: expect', '[ELIFECYCLE]')):
            keep.append(s)
    return sorted(keep)

def _own_normalize(tool, s):
    s = ANSI.sub('', s).replace('\r', '')
    lines = s.split('\n')
    if tool == 'vt':
        keep = []
        for l in lines:
            l = re.sub(r'\d+(\.\d+)?\s?m?s\b', '<T>', l)          # durations
            l = re.sub(r'\d\d:\d\d:\d\d', '<CLOCK>', l)
            if l.strip().startswith(('Start at', 'Duration')):
                continue
            keep.append(l.rstrip())
        lines = keep
    return '\n'.join(l.rstrip() for l in lines).strip() + '\n'
