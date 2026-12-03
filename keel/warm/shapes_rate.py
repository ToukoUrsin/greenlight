#!/usr/bin/env python3
"""Match rate of trace test calls vs warm/testd.parse_cmd. Usage: python3 warm/shapes_rate.py [traces_dir] [out.json]
how: spec-seg = spec/specmodel.segments() finds the vitest segment, it is servable and testd accepts its text;
own-seg = spec finds no segment (heredoc commands), a regex finds it and testd accepts; spec:<why> = spec marks it unservable."""
import json, sys, collections, re, os, shlex
sys.path.insert(0,'/home/ubuntu/work/keel/spec'); sys.path.insert(0,'/home/ubuntu/work/keel/warm')
os.environ.setdefault('COVMAP', '/tmp/warm-cov0.json'); os.environ.setdefault('TOKEN_FILE', '/home/ubuntu/work/keel/.keel-token')
import specmodel as sm, testd
import glob
TR = sys.argv[1] if len(sys.argv) > 1 else '/home/ubuntu/work/keel/workload/traces-good-plus'
cmds = []
for f in sorted(glob.glob(TR + '/*.jsonl')):
    for l in open(f):
        j = json.loads(l)
        if j.get('kind') == 'exec' and j.get('tool') == 'test': cmds.append((j['cmd'], j.get('cwd')))
whole = 0
for cmd, cwd in cmds:
    try: testd.parse_cmd(cmd); whole += 1
    except testd.Decline: pass
RUN=r'(?:pnpm (?:run )?test:\w+|npx vitest|pnpm vitest|pnpm exec vitest|yarn [\w:]+|(?:\./)?node_modules/\.bin/vitest)'
SEG=re.compile(r'(?:^|[;&|(\n]\s*)((?:CI=\S+ )?(?:timeout \d+[smh]? )?' + RUN + r'''(?:[^|;&><\n'"]|'[^']*'|"[^"]*")*)''')
c=collections.Counter(); why=collections.Counter(); ex={}
out=[]
for cmd,cwd in cmds:
    segs,ok=sm.segments(cmd, cwd); vs=[s for s in segs if s['tool']=='test']
    how=None
    if vs and vs[-1]['servable']:
        try: testd.parse_cmd(cmd[vs[-1]['start']:vs[-1]['end']]); how='spec-seg'
        except testd.Decline as e: how='decl:'+str(e)[:40]
    elif vs: how='spec:'+str(vs[-1]['why'])
    else:
        ms=[m.group(1).strip() for m in SEG.finditer(cmd)]
        if not ms: how='nomatch'
        else:
            try: testd.parse_cmd(ms[-1]); how='own-seg'
            except testd.Decline as e: how='own-decl:'+str(e)[:40]
            ex.setdefault(how, ms[-1][:150])
    c[how]+=1
n=len(cmds)
res = dict(n=n, traces=len(glob.glob(TR + '/*.jsonl')), whole_command_accepted=whole, by_how=dict(c.most_common()),
           segment_accepted=c['spec-seg'] + c['own-seg'], segment_accepted_plus_write_before=c['spec-seg'] + c['own-seg'] + c['spec:write-before'])
print(json.dumps(res, indent=1))
if len(sys.argv) > 2: json.dump(res, open(sys.argv[2], 'w'), indent=1)
