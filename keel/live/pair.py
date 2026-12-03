#!/usr/bin/env python3
"""live/pair.py : the side-by-side demo pair (two REAL interactive Claude Code terminals in tmux; see live/demo.sh).
  prep  --run R --ticket m013+m014+m041 --prompt-file F --slot 9 --vslot 0 --keel-url U   workspaces, config dirs, first sync
  bar   --run R --arm plain|keel      live status bar under a terminal
  card  --run R [--auto]              start key, live comparison, cold recheck, final card (+ live/demo/card.json)
State: live/runs/R/<arm>-<ticket>/{meta.json, pane.sh, t0, done, calls.jsonl, result.json}."""
import argparse, glob, json, os, re, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
KRUN = os.environ.get('LIVE_KEEL_RUN') or HERE + '/keel-run'   # the keel-shell client the panes use
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', 'race'))
import race  # noqa: E402
from cost import PRICE_PER_H  # noqa: E402

CHECK = re.compile(r'vitest|test:app|test:update|test:all|pnpm test\b|typecheck|\btsc\b|eslint|test:code|prettier|test:other')
TITLE = dict(plain='PLAIN   one Boat default sandbox (4 vCPU) per agent, every call cold',
             keel='KEEL    one large machine shared by many agents, through keel-shell')
MTYPE = dict(plain='default', keel='large')


def rd(run): return '%s/runs/%s' % (HERE, run)
def metas(run): return {os.path.basename(os.path.dirname(p)).split('-')[0]: json.load(open(p)) for p in glob.glob(rd(run) + '/*/meta.json')}
def fread(p, default=None):
    try: return open(p).read().strip()
    except OSError: return default


def prep(a):
    pool = json.load(open(HERE + '/state/plain-pool.json'))
    os.makedirs(rd(a.run), exist_ok=True)
    prompt = open(a.prompt_file).read().strip()
    for arm in ('plain', 'keel'):
        tag = '%s-%s' % (arm, a.ticket); d = '%s/%s' % (rd(a.run), tag); shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
        ws = race.make_ws(a.run, tag, a.ticket)
        cc = '%s/cc/%s/%s' % (race.TMP, a.run, tag); shutil.rmtree(cc, ignore_errors=True); os.makedirs(cc)
        hook = {'type': 'command', 'command': 'python3 %s/hook.py' % HERE, 'timeout': 120}
        stop = {'type': 'command', 'command': '[ -f %s/done ] || date +%%s.%%N > %s/done' % (d, d)}
        json.dump({'hooks': {'PreToolUse': [{'matcher': 'Bash', 'hooks': [hook]}, {'matcher': 'Read', 'hooks': [hook]}], 'Stop': [{'hooks': [stop]}]}}, open(cc + '/settings.json', 'w'))
        json.dump({'hasCompletedOnboarding': True, 'bypassPermissionsModeAccepted': True, 'theme': 'dark', 'numStartups': 5,
                   'projects': {ws: {'hasTrustDialogAccepted': True, 'hasCompletedProjectOnboarding': True}}}, open(cc + '/.claude.json', 'w'))
        sess = re.sub(r'[^A-Za-z0-9_-]', '-', 'live-%s-%s-%s' % (a.run, arm, a.ticket))
        url = pool[a.slot]['url'] if arm == 'plain' else a.keel_url
        vurl = pool[a.slot]['url'] if arm == 'plain' else pool[a.vslot]['url']
        env = dict(os.environ, KEEL_URL=url, LIVE_SESSION=sess, LIVE_WS=ws, LIVE_STATE=d)
        i = subprocess.run([KRUN, sess, '--init'], env=env, capture_output=True, text=True, timeout=300)
        if i.returncode != 0: sys.exit('init %s failed: %s %s' % (arm, i.stdout[-300:], i.stderr[-300:]))
        json.dump(dict(run=a.run, arm=arm, ticket=a.ticket, fresh=os.environ.get('LIVE_FRESH') == '1', client=KRUN, session=sess, url=url, vurl=vurl, ws=ws, cc=cc, dir=d, prompt=prompt, model=a.model,
                       init=json.loads(i.stdout.strip().split('\n')[-1])), open(d + '/meta.json', 'w'), indent=1)
        open(d + '/prompt.txt', 'w').write(prompt)
        # the terminal: real interactive Claude Code, started when live/runs/R/go appears (one key starts both)
        open(d + '/pane.sh', 'w').write('''#!/bin/bash
cd %(ws)s
for v in $(env | cut -d= -f1 | grep -E '^(CLAUDE|ANTHROPIC)'); do unset $v; done
export KEEL_URL=%(url)s LIVE_SESSION=%(sess)s LIVE_WS=%(ws)s LIVE_STATE=%(d)s CLAUDE_CONFIG_DIR=%(cc)s CI=true LIVE_KEEL_RUN=%(kr)s DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
printf '\\n  %(title)s\\n\\n  ready: same model (%(model)s), same ticket. Waiting for the start key...\\n'
while [ ! -f %(rd)s/go ]; do sleep 0.05; done
date +%%s.%%N > %(d)s/t0
exec hsec exec --only CLAUDE_GATEWAY_KEY -- sh -c 'export ANTHROPIC_AUTH_TOKEN="$CLAUDE_GATEWAY_KEY" ANTHROPIC_BASE_URL=http://127.0.0.1:8317; unset CLAUDE_GATEWAY_KEY ANTHROPIC_API_KEY; exec claude "$@"' sh --model %(model)s --dangerously-skip-permissions --disallowedTools Task,Agent,WebFetch,WebSearch -- "$(cat %(d)s/prompt.txt)"
''' % dict(ws=ws, url=url, sess=sess, d=d, cc=cc, title=TITLE[arm], model=a.model, rd=rd(a.run), kr=KRUN))
        os.chmod(d + '/pane.sh', 0o755)
        print(arm, 'ready', url)


def stats(m, now=None):
    """numbers of one arm so far, from keel-run's log (calls.jsonl + inflight) and the t0/done marks"""
    d = m['dir']; now = now or time.time()
    t0 = float(fread(d + '/t0') or 0) or None; done = float(fread(d + '/done') or 0) or None
    calls = []
    try: calls = [c for c in (json.loads(l) for l in open(d + '/calls.jsonl') if l.strip()) if c.get('kind') == 'call' and (not t0 or c['t'] >= t0 - 1)]
    except OSError: pass
    infl = []
    for p in glob.glob(d + '/inflight/*.json'):
        try: infl.append(json.load(open(p)))
        except (OSError, ValueError): pass
    end = done or now
    el = (end - t0) if t0 else 0.0
    wait = sum((c.get('client_ms') or 0) for c in calls) / 1000 + (0 if done else sum(max(0, now - i['t']) for i in infl))
    busy = sum((c.get('ms') or 0) for c in calls) / 1000 + (0 if done else sum(max(0, now - i['t']) for i in infl))
    checks = [c for c in calls if CHECK.search(c.get('rcmd') or c.get('cmd') or '')]
    by = {}
    for c in calls: by[c.get('how') or '?'] = by.get(c.get('how') or '?', 0) + 1
    price = PRICE_PER_H[MTYPE[m['arm']]] / 3600.0
    return dict(arm=m['arm'], started=bool(t0), done=bool(done), elapsed_s=round(el, 1), calls=len(calls), checks=len(checks), check_wait_s=round(sum((c.get('client_ms') or 0) for c in checks) / 1000, 1),
                tool_wait_s=round(wait, 1), machine_s_session=round(el, 1), machine_s_in_use=round(busy, 1), cost_session=el * price, cost_in_use=busy * price,
                by_how=by, last=calls[-1] if calls else None, inflight=infl[0] if (infl and not done) else None, t0=t0)


def mmss(s): return '%02d:%02d' % (int(s) // 60, int(s) % 60)
def short(c, n): return re.sub(r'\s+', ' ', c)[:n]


def bar(a):
    m = metas(a.run)[a.arm]; col = '\033[38;5;214m' if a.arm == 'plain' else '\033[38;5;45m'
    sys.stdout.write('\033[?25l')
    while True:
        s = stats(m); w = shutil.get_terminal_size((100, 4)).columns
        l1 = '%s\033[1m %s\033[0m' % (col, TITLE[a.arm])
        st = 'DONE' if s['done'] else ('running' if s['started'] else 'ready')
        ms = ('%.0f held' % s['machine_s_session']) if a.arm == 'plain' else ('%.0f used (%.0f held)' % (s['machine_s_in_use'], s['machine_s_session']))
        cost = s['cost_session'] if a.arm == 'plain' else s['cost_in_use']
        l2 = ' %s %s | checks %d | tool-wait %.0f s | machine-s %s | $%.4f' % (st, mmss(s['elapsed_s']), s['checks'], s['tool_wait_s'], ms, cost)
        if s['inflight']: l3 = ' now: %s  (%.0f s)' % (short(s['inflight']['cmd'], w - 22), time.time() - s['inflight']['t'])
        elif s['last']: l3 = ' last: %s  %.1f s  %s' % (short(s['last'].get('rcmd') or s['last']['cmd'], w - 40), (s['last'].get('client_ms') or 0) / 1000, s['last'].get('how'))
        else: l3 = ''
        sys.stdout.write('\033[H' + '\n'.join((x + '\033[K') for x in (l1[:w + 16], l2[:w - 1], l3[:w - 1])) + '\033[J'); sys.stdout.flush()
        time.sleep(0.5)


def recheck(m):
    """cold recheck of the final state on a plain sandbox (race.verify): the tickets' failing tests + tsc"""
    d = m['dir']; ws = m['ws']; s = stats(m)
    res = dict(run=m['run'], arm=m['arm'], mutant=m['ticket'], session=m['session'], url=m['url'], t0=s['t0'], wall_s=s['elapsed_s'], exit=0, model=dict(model=m['model']), final_delta=race.final_delta(ws))
    A = argparse.Namespace(run=m['run'])
    env = dict(os.environ, LIVE_SESSION=m['session'], LIVE_WS=ws)
    try: race.verify(A, res, m['ticket'], ws, d, m['vurl'], env)
    except Exception as e: res['error'] = repr(e)[:300]
    json.dump(res, open(d + '/result.json', 'w'), indent=1)
    return res


def card(a):
    ms = metas(a.run); R = rd(a.run); go = R + '/go'
    if not os.path.exists(go):
        if a.auto: time.sleep(1.0)
        else:
            sys.stdout.write('\n  Both terminals are ready: same model, same ticket (3 small fixes; after every edit: type check, lint, full suite).\n  Press ENTER to start both at the same instant. '); sys.stdout.flush(); sys.stdin.readline()
        open(go, 'w').write(str(time.time()))
    res = {}; sys.stdout.write('\033[2J\033[?25l')
    import threading
    def rc(arm): res[arm] = recheck(ms[arm])
    started = set()
    while True:
        s = {arm: stats(ms[arm]) for arm in ('plain', 'keel')}
        for arm in ('plain', 'keel'):
            if s[arm]['done'] and arm not in started: started.add(arm); threading.Thread(target=rc, args=(arm,), daemon=True).start()
        p, k = s['plain'], s['keel']
        def tm(x): return mmss(x['elapsed_s']) + ('' if x['done'] else ' (still running)')
        def sol(arm): return ('yes' if res[arm].get('solved') else 'NO') if arm in res else ('checking...' if arm in started else '-')
        ratio = (p['elapsed_s'] / k['elapsed_s']) if k['done'] and k['elapsed_s'] else None
        rt = ('%.1fx faster%s' % (ratio, '' if p['done'] else ' so far')) if ratio and ratio >= 1 else (('%.1fx SLOWER' % (1 / ratio)) if ratio else '')
        cw = (k['cost_session'], k['cost_in_use'])
        L = ['\033[1m %-28s %-34s %-44s %s\033[0m' % ('', 'PLAIN (own default sandbox)', 'KEEL (shared large machine)', 'ticket %s: %s' % (ms['keel']['ticket'], 'FIRST TIME on this keel machine' if ms['keel'].get('fresh') else 'served before (suites from memo)')),
             ' %-28s %-34s %-44s %s' % ('time to done', tm(p), tm(k), rt),
             ' %-28s %-34s %-44s' % ('solved (cold recheck)', sol('plain'), sol('keel')),
             ' %-28s %-34s %-44s' % ('checks run / waited on tools', '%d / %.0f s' % (p['checks'], p['tool_wait_s']), '%d / %.0f s' % (k['checks'], k['tool_wait_s'])),
             ' %-28s %-34s %-44s' % ('machine-seconds', '%.0f (whole sandbox, session)' % p['machine_s_session'], '%.0f in use | %.0f whole machine, session' % (k['machine_s_in_use'], k['machine_s_session'])),
             ' %-28s %-34s %-44s' % ('compute $ at Boat list price', '$%.4f' % p['cost_session'], '$%.4f per use | $%.4f whole machine' % (cw[1], cw[0])),
             ' %-28s %-34s %-44s' % ('x 1,000 agent tasks', '$%.2f' % (1000 * p['cost_session']), '$%.2f per use | $%.2f whole machine' % (1000 * cw[1], 1000 * cw[0])),
             ' 100 agents forked from one commit: the opening suite + type check run once, not 100 times.']
        sys.stdout.write('\033[H' + '\n'.join(x + '\033[K' for x in L) + '\033[J'); sys.stdout.flush()
        out = dict(run=a.run, ticket=ms['plain']['ticket'], fresh=bool(ms['keel'].get('fresh')), model=ms['plain']['model'], plain_done=p['done'], keel_done=k['done'], time_plain=p['elapsed_s'], time_keel=k['elapsed_s'],
                   solved_plain=res.get('plain', {}).get('solved'), solved_keel=res.get('keel', {}).get('solved'),
                   calls=dict(plain=p['calls'], keel=k['calls']), checks=dict(plain=p['checks'], keel=k['checks']), tool_wait=dict(plain=p['tool_wait_s'], keel=k['tool_wait_s']),
                   machine_seconds=dict(plain=p['machine_s_session'], keel_whole=k['machine_s_session'], keel_in_use=k['machine_s_in_use']),
                   cost_plain=round(p['cost_session'], 6), cost_keel_whole=round(cw[0], 6), cost_keel_per_use=round(cw[1], 6),
                   per_1000=dict(plain=round(1000 * p['cost_session'], 2), keel_whole=round(1000 * cw[0], 2), keel_per_use=round(1000 * cw[1], 2)),
                   keel_by_how=k['by_how'], plain_by_how=p['by_how'], price_per_h=PRICE_PER_H, machines=dict(plain='default', keel='large'), written=time.time())
        json.dump(out, open(R + '/card.json.tmp', 'w'), indent=1); os.replace(R + '/card.json.tmp', R + '/card.json')
        if p['done'] and k['done'] and 'plain' in res and 'keel' in res:
            if not os.path.exists(R + '/finished'): open(R + '/finished', 'w').write(str(time.time()))
            if a.auto: time.sleep(3); return
        time.sleep(0.5)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('action', choices=['prep', 'bar', 'card'])
    ap.add_argument('--run', required=True); ap.add_argument('--arm'); ap.add_argument('--ticket', default='m013+m014+m041')
    ap.add_argument('--prompt-file', default=HERE + '/demo/ticket.txt'); ap.add_argument('--slot', type=int, default=9); ap.add_argument('--vslot', type=int, default=0)
    ap.add_argument('--keel-url', default=fread(HERE + '/state/demo-keel-url') or fread(HERE + '/../memo/url')); ap.add_argument('--model', default='haiku'); ap.add_argument('--auto', action='store_true')
    a = ap.parse_args()
    try: dict(prep=prep, bar=bar, card=card)[a.action](a)
    except KeyboardInterrupt: pass


if __name__ == '__main__':
    main()
