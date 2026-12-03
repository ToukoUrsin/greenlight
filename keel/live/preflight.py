#!/usr/bin/env python3
"""live/preflight.py <keel-url> [strings-file] [--ticket m013+m014+m041] [--fix] : send the exact command strings a Haiku agent types
through keel-shell (live/keel-run, one session on base + the ticket's bugs) and print how each was served. --fix applies the
ticket's fixes locally between two rounds (edit -> verify loop). Exit 1 if a check was not served warm in < 15 s."""
import json, os, shutil, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import race
KR = os.environ.get('LIVE_KEEL_RUN') or HERE + '/keel-run'
args = [a for a in sys.argv[1:] if not a.startswith('--')]
url = args[0]; sf = args[1] if len(args) > 1 else HERE + '/demo/preflight.txt'
ticket = sys.argv[sys.argv.index('--ticket') + 1] if '--ticket' in sys.argv else 'm013+m014+m041'
if '--ticket' in sys.argv: args = [a for a in args if a != ticket]; sf = args[1] if len(args) > 1 else HERE + '/demo/preflight.txt'
run = 'pf-' + time.strftime('%H%M%S', time.gmtime()); tag = 'keel-' + ticket
ws = race.make_ws(run, tag, ticket); d = '%s/runs/%s/%s' % (HERE, run, tag); os.makedirs(d)
sess = 'live-%s' % run
env = dict(os.environ, KEEL_URL=url, LIVE_SESSION=sess, LIVE_WS=ws, LIVE_STATE=d, KEEL_TOOL_TIMEOUT_MS='300000')
print(subprocess.run([KR, sess, '--init'], env=env, capture_output=True, text=True).stdout.strip()[:200], flush=True)
bad = 0
def rnd(label):
    global bad
    for cmd in [l.rstrip('\n') for l in open(sf) if l.strip() and not l.startswith('#')]:
        cmd = cmd.replace('/home/user/excalidraw', ws)   # what the agent types: its local checkout path
        t = time.time(); q = subprocess.run([KR, sess, '--', cmd], env=env, capture_output=True, text=True)
        c = [json.loads(l) for l in open(d + '/calls.jsonl')][-1]; dt = c.get('detail') or {}
        ok = time.time() - t < 15   # the bar is the wait, whoever served it (lint is how=cold with rw's shim bound inside: ~1 s)
        bad += 0 if ok else 1
        tail = (q.stdout + q.stderr).strip().split('\n')[-1][:70]
        print('%s %-4s %-10s %6.1f s (srv %6.1f, q %s) exit %-3s %s%s | %s' % (label, 'ok' if ok else 'SLOW', c.get('how'), time.time() - t, (c.get('ms') or 0) / 1000, dt.get('queue_ms'), c.get('exit'),
              cmd.replace(ws, '<ws>')[:86], ' fb=' + str(dt.get('router_fallback'))[:60] if dt.get('router_fallback') else '', tail), flush=True)
rnd('bug  ')
if '--fix' in sys.argv:
    for m in race.mids_of(ticket):
        f = json.load(open('%s/workload/mutants/%s/meta.json' % (race.KEEL, m)))['file']; shutil.copyfile(os.path.join(race.SRC, f), os.path.join(ws, f)); print('fixed', f)
        rnd('fix %s' % m)
print('not warm or slower than 15 s:', bad); sys.exit(1 if bad else 0)
