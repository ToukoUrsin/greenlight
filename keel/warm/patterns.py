"""keeld router patterns for the warm handlers (a prefilter; the handlers' own shlex parsers are the authority).
Check: python3 patterns.py -> every trace command a pattern matches must be accepted by the handler's parser
(a handler error marks it down in keeld for 30 s, so the pattern must never match what the handler declines)."""
Q = "'" + r"[^']*" + "'"                           # '...'
DQ = r'"[^"$\\' + chr(96) + r']*"'                  # "..." without expansions
ARG = r"(?:" + Q + "|" + DQ + r"|[^\s|&;<>'\"" + chr(96) + r"$()]+)"
SAFE = r"(?:tail|head|grep|egrep|sed|sort|uniq|wc|cut|cat|tr)"
PIPES = r"(?: \| " + SAFE + r"(?! -i)(?:\s+(?!-i\b|--in-place)" + ARG + r")*)*(?: \|\| true)?"
OPT = (r"(?:run|--run|--watch=false|--no-color|--reporter[= ](?:default|verbose|dot)|(?:-t|--testNamePattern) " + ARG + r"|--testNamePattern=" + ARG +
       r"|[\w./@+][\w./@+-]*)")
TEST = (r"^(?:cd \. && )?(?:(?:CI=(?:true|1) )+(?:timeout \d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\./)?node_modules/\.bin/vitest)"
        r"|(?:timeout \d+[smh]? )?(?:pnpm (?:run )?test:app|npx vitest|pnpm vitest|pnpm exec vitest|(?:\./)?node_modules/\.bin/vitest)"
        r"(?=(?: " + OPT + r")*? (?:run|--run|--watch=false)(?: |$)))(?: " + OPT + r")*(?: 2>&1)?" + PIPES + r"\s*$")
TYPECHECK = (r"^(?:timeout \d+[smh]? )?(?:pnpm (?:run )?test:typecheck|npx tsc|pnpm tsc|pnpm exec tsc|(?:\./)?node_modules/\.bin/tsc)"
             r"(?: --noEmit)?(?: (?:-p|--project) (?:tsconfig\.json|\.))?(?: --noEmit)?(?: 2>&1)?" + PIPES + r"\s*$")
if __name__ == '__main__':
    import json, glob, os, sys, re, collections
    here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, here)
    import shellcmd
    os.environ.setdefault('COVMAP', '/tmp/warm-cov0.json'); open('/tmp/warm-cov0.json', 'w').write('{"exec":{},"stmts":{}}')
    os.environ.setdefault('TOKEN_FILE', os.path.join(here, '..', '.keel-token'))
    import testd
    serve_src = open(os.path.join(here, 'serve.py')).read()
    TSC_RUNNERS = eval(re.search(r"TSC_RUNNERS = (\[.*?\])\n", serve_src, re.S).group(1)); TSC_OK = eval(re.search(r"TSC_OK_ARGS = (\[.*?\])\n", serve_src, re.S).group(1))
    c = collections.Counter(); bad = []; miss = []
    for f in sorted(glob.glob(os.path.join(here, '..', 'workload/traces-good-plus/*.jsonl'))):
        for l in open(f):
            j = json.loads(l)
            if j['kind'] != 'exec': continue
            cmd = j['cmd']
            if j.get('tool') == 'test':
                c['test-calls'] += 1
                ok = True
                try: testd.parse_cmd(cmd)
                except testd.Decline: ok = False
                c['test-parse-ok'] += ok
                if re.search(TEST, cmd):
                    c['test-match'] += 1
                    if not ok: bad.append(('test', cmd))
                elif ok: miss.append(cmd)
            if j.get('tool') == 'typecheck': c['tc-calls'] += 1
            if re.search(TYPECHECK, cmd):
                c['tc-match'] += 1
                try:
                    pc = shellcmd.parse(cmd, TSC_RUNNERS)
                    if pc['args'] not in TSC_OK: raise shellcmd.Decline('args %s' % pc['args'])
                except shellcmd.Decline as e: bad.append(('tc', cmd, str(e)))
    print(dict(c)); print('matched but declined:', len(bad)); print('parse-ok but not matched:', len(miss))
    for b in bad[:10]: print(b)
    for m in miss[:6]: print('MISS', m[:160])
