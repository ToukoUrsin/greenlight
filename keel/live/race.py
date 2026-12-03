#!/usr/bin/env python3
"""Live race: real Claude Code agents (headless, Haiku via the Claude gateway), same prompt, same injected bugs, two arms at once.

  arm plain = Boat's recipe: one default sandbox per agent (live/state/plain-pool.json, forked from keel-base), every Bash
              call runs cold there (live/plaind.py)
  arm keel  = every Bash call goes to the keeld fleet (memo/url)
Both arms use the SAME thin local checkout + the same PreToolUse hook (live/hook.py -> live/keel-run); only KEEL_URL differs.

  python3 live/race.py run --run r1 --mutants m003,m007 [--arms plain,keel] [--timeout 900] [--model haiku]
  python3 live/race.py run --run r2 --mutants m027_0,m027_1,...   best-of-N: N agents per arm on the SAME bug
Per agent: live/runs/<run>/<arm>-<mutant>/{stream.jsonl, events.jsonl, calls.jsonl, result.json, final.diff}
Cold recheck of the agent's final state (failing tests of the mutant + tsc) runs on a plain sandbox for BOTH arms.
Then: python3 live/report.py <run>"""
import argparse, hashlib, json, os, shutil, subprocess, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
KEEL = os.path.dirname(HERE)
SRC = os.environ.get('LIVE_SRC', '/bulk2/runs/arctichack/src/excalidraw')
TMP = os.environ.get('LIVE_TMP', '/bulk2/runs/arctichack/live')
PROMPT = "The test suite is failing. Find the bug and fix it. Run the type check, lint and the relevant tests before you finish."
BASE = json.load(open(HERE + '/state/base.json'))
PRINT = threading.Lock()


def say(*a):
    with PRINT: print(time.strftime('%H:%M:%S', time.gmtime()), *a, flush=True)


def mids_of(label): return label.split('_')[0].split('+')   # 'm013+m014+m041_0' = one ticket with three injected bugs


def make_ws(run, tag, mid):
    ws = '%s/ws/%s/%s/excalidraw' % (TMP, run, tag)
    shutil.rmtree(os.path.dirname(ws), ignore_errors=True); os.makedirs(os.path.dirname(ws))
    subprocess.run(['rsync', '-a', '--exclude', '.git', '--exclude', 'node_modules', SRC + '/', ws + '/'], check=True)
    for m in mids_of(mid):
        for path, h in json.load(open('%s/workload/mutants/%s/delta.json' % (KEEL, m))).items():
            p = os.path.join(ws, path); os.remove(p)
            if h is not None: open(p, 'wb').write(open('%s/workload/blobs/%s' % (KEEL, h), 'rb').read())
    return ws


def final_delta(ws):
    cur = {}
    for dp, dns, fns in os.walk(ws):
        dns[:] = [d for d in dns if d not in ('node_modules', '.git')]
        for f in fns:
            p = os.path.join(dp, f)
            if os.path.isfile(p) and not os.path.islink(p): cur[os.path.relpath(p, ws)] = hashlib.sha256(open(p, 'rb').read()).hexdigest()
    d = {p: h for p, h in cur.items() if (BASE.get(p) or [0, 0, None])[2] != h}
    d.update({p: None for p in BASE if p not in cur})
    return d


def short(name, inp):
    if name == 'Bash': return inp.get('command', '')
    for k in ('file_path', 'pattern', 'path'):
        if inp.get(k): return str(inp[k]).split('/excalidraw/')[-1]
    return json.dumps(inp)[:120]


def agent(a, arm, label, url, vurl, vlock, results):
    mid = label   # 'm027_3' = attempt 3 on mutant m027 (best-of-N: several agents on the same bug)
    tag = '%s-%s' % (arm, label); d = '%s/runs/%s/%s' % (HERE, a.run, tag); sess = 'live-%s-%s-%s' % (a.run, arm, label.replace('+', '-'))
    shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    res = dict(run=a.run, arm=arm, mutant=label, session=sess, url=url)
    try:
        ws = make_ws(a.run, tag, mid)
        cc = '%s/cc/%s/%s' % (TMP, a.run, tag); shutil.rmtree(cc, ignore_errors=True); os.makedirs(cc)
        hook = {'type': 'command', 'command': 'python3 %s/hook.py' % HERE, 'timeout': 120}
        json.dump({'hooks': {'PreToolUse': [{'matcher': 'Bash', 'hooks': [hook]}, {'matcher': 'Read', 'hooks': [hook]}]}}, open(cc + '/settings.json', 'w'))
        env = dict(os.environ, KEEL_URL=url, LIVE_SESSION=sess, LIVE_WS=ws, LIVE_STATE=d, CLAUDE_CONFIG_DIR=cc, CI='true', DISABLE_AUTOUPDATER='1',
                   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1')
        env.pop('KEEL_TOOL_TIMEOUT_MS', None)
        with vlock if arm == 'plain' else threading.Lock():   # the plain agent owns its sandbox until its recheck is done
            i = subprocess.run([HERE + '/keel-run', sess, '--init'], env=env, capture_output=True, text=True, timeout=300)
            if i.returncode != 0: raise RuntimeError('init rc=%s %s %s' % (i.returncode, i.stdout[-300:], i.stderr[-300:]))
            res['init'] = json.loads(i.stdout.strip().split('\n')[-1])
            cmd = ['timeout', str(a.timeout), 'hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', 'claude', '-p', a.prompt, '--model', a.model,
                   '--output-format', 'stream-json', '--verbose', '--dangerously-skip-permissions', '--disallowedTools', 'Task,Agent,WebFetch,WebSearch']
            t0 = time.time(); res['t0'] = t0
            say(tag, 'agent start')
            p = subprocess.Popen(cmd, cwd=ws, env=env, stdout=subprocess.PIPE, stderr=open(d + '/stderr.txt', 'w'), text=True)
            last = {}
            with open(d + '/stream.jsonl', 'w') as so, open(d + '/events.jsonl', 'w') as ev:
                def emit(**k):
                    ev.write(json.dumps(dict(t=round(time.time() - t0, 3), **k)) + '\n'); ev.flush()
                emit(ev='start', arm=arm, mutant=mid, session=sess)
                for line in p.stdout:
                    so.write(line); so.flush()
                    try: j = json.loads(line)
                    except ValueError: continue
                    content = (j.get('message') or {}).get('content')
                    if j.get('type') == 'assistant' and isinstance(content, list):
                        for b in content:
                            if b.get('type') == 'tool_use': emit(ev='use', id=b['id'], name=b['name'], arg=short(b['name'], b.get('input') or {})[:400])
                            elif b.get('type') == 'text' and b.get('text', '').strip(): emit(ev='text', text=b['text'].strip()[:300])
                    elif j.get('type') == 'user' and isinstance(content, list):
                        for b in content:
                            if b.get('type') == 'tool_result': emit(ev='res', id=b.get('tool_use_id'), err=bool(b.get('is_error')))
                    elif j.get('type') == 'result':
                        last = j; emit(ev='end', turns=j.get('num_turns'), is_error=j.get('is_error'))
            rc = p.wait(); wall = time.time() - t0
            say(tag, 'agent end rc=%s wall=%.0fs' % (rc, wall))
            res.update(wall_s=round(wall, 1), exit=rc, model=dict(duration_ms=last.get('duration_ms'), duration_api_ms=last.get('duration_api_ms'), num_turns=last.get('num_turns'),
                       total_cost_usd=last.get('total_cost_usd'), usage=last.get('usage'), is_error=last.get('is_error'), model=a.model))
            fd = final_delta(ws); res['final_delta'] = fd
            diff = subprocess.run(['diff', '-ru', '-x', 'node_modules', '-x', '.git', SRC, ws], capture_output=True, text=True).stdout
            open(d + '/final.diff', 'w').write(diff)
            json.dump(res, open(d + '/result.json', 'w'), indent=1)   # provisional (recheck pending)
            if arm == 'plain': verify(a, res, mid, ws, d, vurl, env)
        if arm != 'plain':
            with vlock: verify(a, res, mid, ws, d, vurl, env)
    except Exception as e:
        res['error'] = repr(e)[:600]; say(tag, 'ERROR', res['error'])
    json.dump(res, open(d + '/result.json', 'w'), indent=1)
    results.append(res)
    say(tag, 'solved=%s wall=%s' % (res.get('solved'), res.get('wall_s')))


def verify(a, res, mid, ws, d, vurl, env):
    """cold recheck on a plain sandbox: base + the agent's final files (base snapshots), the mutant's failing test files + tsc"""
    metas = [json.load(open('%s/workload/mutants/%s/meta.json' % (KEEL, m))) for m in mids_of(mid)]
    tfiles = sorted({t.split(' > ')[0] for meta in metas for t in meta['failing_tests']})
    rev = []
    for p in list(res['final_delta']):
        if p.endswith('.snap'):
            rev.append(p); src = os.path.join(SRC, p)
            if os.path.exists(src): shutil.copyfile(src, os.path.join(ws, p))
            elif os.path.exists(os.path.join(ws, p)): os.remove(os.path.join(ws, p))
    v = dict(snapshots_reverted=rev, on=vurl)
    venv = dict(env, KEEL_URL=vurl, LIVE_STATE=d + '/verify', KEEL_TOOL_TIMEOUT_MS='900000')
    vs = 'live-%s-verify-%s-%s' % (a.run, res['arm'], res['mutant'].replace('+', '-'))
    for name, c in [('tests', 'pnpm vitest run ' + ' '.join(tfiles)), ('typecheck', 'pnpm test:typecheck')]:
        s = time.time()
        q = subprocess.run([HERE + '/keel-run', vs, '--', c], env=venv, capture_output=True, text=True, timeout=1000)
        v[name] = dict(exit=q.returncode, s=round(time.time() - s, 1), tail=(q.stdout + q.stderr)[-600:])
    same = lambda f: os.path.exists(os.path.join(ws, f)) and open(os.path.join(ws, f), 'rb').read() == open(os.path.join(SRC, f), 'rb').read()
    res.update(verify=v, solved=v['tests']['exit'] == 0 and v['typecheck']['exit'] == 0, restored_original=all(same(meta['file']) for meta in metas))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('action', choices=['run'])
    ap.add_argument('--run', required=True)
    ap.add_argument('--mutants', required=True)
    ap.add_argument('--arms', default='plain,keel')
    ap.add_argument('--model', default='haiku')
    ap.add_argument('--timeout', type=int, default=900)
    ap.add_argument('--keel-url', default=open(KEEL + '/memo/url').read().strip())
    ap.add_argument('--offset', type=int, default=0, help='first plain sandbox to use')
    ap.add_argument('--prompt-file', help='ticket text (default: the one-line prompt of the recorded workload)')
    a = ap.parse_args()
    a.prompt = open(a.prompt_file).read().strip() if a.prompt_file else PROMPT
    pool = json.load(open(HERE + '/state/plain-pool.json'))
    mids = [m for m in a.mutants.split(',') if m]
    assert len(mids) + a.offset <= len(pool), 'one plain sandbox per agent: %d sandboxes' % len(pool)
    os.makedirs('%s/runs/%s' % (HERE, a.run), exist_ok=True)
    json.dump(dict(run=a.run, mutants=mids, arms=a.arms.split(','), model=a.model, timeout=a.timeout, keel_url=a.keel_url, started=time.time(),
                   plain={m: pool[a.offset + i] for i, m in enumerate(mids)}, prompt=a.prompt), open('%s/runs/%s/run.json' % (HERE, a.run), 'w'), indent=1)
    results, ths = [], []
    for i, mid in enumerate(mids):
        sb = pool[a.offset + i]; vlock = threading.Lock()
        for arm in a.arms.split(','):
            url = sb['url'] if arm == 'plain' else a.keel_url
            ths.append(threading.Thread(target=agent, args=(a, arm, mid, url, sb['url'], vlock, results)))
    [t.start() for t in ths]; [t.join() for t in ths]
    say('done', json.dumps({r['arm'] + '-' + r['mutant']: r.get('solved') for r in results}))


if __name__ == '__main__':
    main()
