"""Parse an agent's shell command into (runner kind, args, 2>&1, safe text-filter pipeline) for the warm handlers.
Shape: [timeout N] <runner> [args] [2>&1] [| tail|head|grep|egrep|sed|sort|uniq|wc|cut|cat|tr ...]... [|| true]
Anything else (redirects to files, command lists, substitutions, sed -i) -> Decline, so the call runs cold in keeld."""
import shlex, re
BT = chr(96)
SAFE = {'tail', 'head', 'grep', 'egrep', 'sed', 'sort', 'uniq', 'wc', 'cut', 'cat', 'tr'}
OPS = {'|', '||', '&&', ';', '&', '>', '>>', '<', '>&', '<&', '&>', ';;'}
class Decline(Exception): pass
def parse(cmd, runners):
    """runners: list of (prefix tokens, kind). -> dict(kind, args, merged, pipe, or_true)"""
    try:
        lx = shlex.shlex(cmd, posix=True, punctuation_chars='|&;<>'); lx.whitespace_split = True
        toks = list(lx)
    except ValueError as e: raise Decline('cmd parse: %s' % e)
    i = 0; head = []
    while i < len(toks) and toks[i] not in OPS: head.append(toks[i]); i += 1
    rest = toks[i:]; merged = False
    if head and head[-1] == '2' and rest[:2] == ['>&', '1']: head = head[:-1]; rest = rest[2:]; merged = True
    if head[:1] == ['timeout']:
        if len(head) < 2 or not re.fullmatch(r'\d+[smh]?', head[1]): raise Decline('timeout form')
        head = head[2:]
    runner = None
    for pre, kind in sorted(runners, key=lambda x: -len(x[0])):
        if head[:len(pre)] == pre: runner = (pre, kind); break
    if not runner: raise Decline('runner not supported: %s' % ' '.join(head[:3]))
    segs, cur = [], []
    for t in rest:
        if t == '|': segs.append(cur); cur = []
        elif t == '||': segs.append(cur); cur = ['||']
        elif t in OPS: raise Decline('pipeline op %s' % t)
        else: cur.append(t)
    segs.append(cur)
    if segs[0]: raise Decline('tokens after runner args: %s' % segs[0][:3])
    pipes, or_true = [], False
    for s in segs[1:]:
        if s[:1] == ['||']:
            if s[1:] != ['true']: raise Decline('|| other than true')
            or_true = True; continue
        if or_true: raise Decline('pipe after ||')
        if not s or s[0] not in SAFE: raise Decline('pipe cmd not allowed: %s' % (s[:1],))
        if s[0] == 'sed' and any(x.startswith('-i') or x.startswith('--in-place') for x in s): raise Decline('sed -i')
        if any('$(' in x or BT in x for x in s): raise Decline('substitution')
        pipes.append(s)
    return dict(kind=runner[1], args=head[len(runner[0]):], merged=merged, pipe=' | '.join(shlex.join(s) for s in pipes), or_true=or_true)

def finish(so, se, merged_text, exit_, pc):
    """apply 2>&1, the filter pipeline and '|| true' to a tool's (stdout, stderr) -> (stdout, stderr, exit)"""
    import subprocess
    if pc['merged']: so, se = merged_text, ''
    if pc['pipe']:
        p = subprocess.run(['bash', '-c', pc['pipe']], input=so.encode('utf8', 'surrogateescape'), capture_output=True, cwd='/tmp')
        so = p.stdout.decode('utf8', 'surrogateescape'); se = se + p.stderr.decode('utf8', 'surrogateescape'); exit_ = p.returncode
    if pc['or_true']: exit_ = 0
    return so, se, exit_
