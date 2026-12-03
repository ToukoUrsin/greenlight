#!/usr/bin/env python3
"""Side-by-side transcript of one live agent pair (plain | keel): every tool call with its wall time and, for Bash,
how the Exec API served it (cold, memo, warm-proc, ...) and the server-side time.

  python3 live/view.py <run> <mutant>                 follow a pair that is running (live/race.py)
  python3 live/view.py <run> <mutant> --replay [--speed 20]   replay a finished pair from its recorded events
Reads live/runs/<run>/<arm>-<mutant>/{events.jsonl,calls.jsonl,result.json}."""
import json, os, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
C = dict(cold='\033[33m', error='\033[31m', dim='\033[2m', ok='\033[32m', b='\033[1m', r='\033[0m', cy='\033[36m')
if not sys.stdout.isatty() and '--color' not in sys.argv: C = {k: '' for k in C}


class Arm:
    def __init__(self, run, arm, mid):
        self.name = arm; self.d = '%s/runs/%s/%s-%s' % (HERE, run, arm, mid)
        self.ev = []; self.pending = {}; self.used = set(); self.done = None; self.tool_s = 0.0; self.calls_n = 0; self.started = False

    def read_events(self):
        p = self.d + '/events.jsonl'
        if not os.path.exists(p): return []
        out = []
        for l in [x for x in open(p).read().split('\n') if x.strip()][len(self.ev):]:
            try: out.append(json.loads(l))
            except ValueError: break
        self.ev += out
        return out

    def call_for(self, cmd):
        p = self.d + '/calls.jsonl'
        if not os.path.exists(p): return None
        for i, l in enumerate(open(p)):
            try: c = json.loads(l)
            except ValueError: continue
            if c.get('kind') == 'call' and i not in self.used and c.get('cmd', '')[:400] == cmd:
                self.used.add(i); return c
        return None

    def line(self, e, w):
        """one finished event -> a line for this column (or None)"""
        t = '%02d:%02d' % (e['t'] // 60, e['t'] % 60)
        if e['ev'] == 'start': self.started = True; return C['b'] + ('%s  %s' % (self.name.upper(), e.get('session', '')))[:w] + C['r']
        if e['ev'] == 'text': return C['dim'] + ('%s » %s' % (t, e['text'].replace('\n', ' ')))[:w] + C['r']
        if e['ev'] == 'use': self.pending[e['id']] = e; return None
        if e['ev'] == 'res' and e.get('id') in self.pending:
            u = self.pending.pop(e['id']); dur = e['t'] - u['t']; arg = u['arg'].replace('\n', ' ')
            if u['name'] == 'Bash':
                c = self.call_for(u['arg']) or {}
                how = c.get('how') or '?'; self.tool_s += dur; self.calls_n += 1
                col = C['cold'] if how == 'cold' else C['error'] if how in ('error', '?') else C['dim'] if how.startswith('local') else C['ok']
                srv = '' if c.get('ms') is None else ' srv %.1fs' % (c['ms'] / 1000)
                head = '%s $ %6.1fs %s%-9s%s%s exit %s ' % (t, dur, col, how, C['r'], srv, c.get('exit', '?'))
                vis = len(head) - len(col) - len(C['r'])
                return head + (c.get('rcmd') or arg).replace('\n', ' ')[:max(0, w - vis)]
            return C['dim'] + ('%s %-5s %4.1fs %s' % (t, u['name'], dur, arg))[:w] + C['r']
        if e['ev'] == 'end':
            self.done = e
            return C['b'] + ('%s DONE  wall %.0fs  Bash calls %d  tool-wait %.0fs  turns %s' % (t, e['t'], self.calls_n, self.tool_s, e.get('turns')))[:w] + C['r']
        return None

    def verdict(self):
        p = self.d + '/result.json'
        if os.path.exists(p):
            r = json.load(open(p))
            if 'solved' in r: return 'cold recheck: %s (tests exit %s, tsc exit %s)' % ('SOLVED' if r['solved'] else 'NOT solved', r['verify']['tests']['exit'], r['verify']['typecheck']['exit'])
            if 'error' in r: return 'error: ' + r['error'][:80]
        return None


def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    speed = 20.0
    if '--speed' in sys.argv:
        sv = sys.argv[sys.argv.index('--speed') + 1]; speed = float(sv); a.remove(sv)
    run, mid = a[0], a[1]
    replay = '--replay' in sys.argv
    cols = shutil.get_terminal_size((200, 50)).columns
    w = (cols - 3) // 2
    arms = [Arm(run, 'plain', mid), Arm(run, 'keel', mid)]
    def out(i, s):
        pad = ' ' * (w + 3) if i == 1 else ''
        sys.stdout.write(('\r\033[K' if sys.stdout.isatty() else '') + pad + s + '\n'); sys.stdout.flush()
    print(C['cy'] + ('plain: one Boat sandbox per agent, every call cold').ljust(w + 3) + 'keel: the same agent, Bash served by the keeld fleet' + C['r'])
    if replay:
        evs = sorted([(e['t'], i, e) for i, x in enumerate(arms) for e in x.read_events()], key=lambda z: z[0])
        t0 = time.time()
        for t, i, e in evs:
            d = t / speed - (time.time() - t0)
            if d > 0: time.sleep(d)
            s = arms[i].line(e, w)
            if s: out(i, s)
    else:
        t0 = time.time()
        while True:
            for i, x in enumerate(arms):
                for e in x.read_events():
                    s = x.line(e, w)
                    if s: out(i, s)
            st = []
            for x in arms:
                run_ = list(x.pending.values())
                st.append(('%s: %s' % (x.name, 'done' if x.done else ('waiting on ' + run_[0]['name'] + ' ' + run_[0]['arg'].replace('\n', ' ')[:40] if run_ else 'model thinking' if x.started else 'starting')))[:w])
            if sys.stdout.isatty():
                sys.stdout.write('\r\033[K' + C['dim'] + ('%4.0fs  %s | %s' % (time.time() - t0, st[0], st[1]))[:cols - 1] + C['r']); sys.stdout.flush()
            if all(x.done or x.verdict() for x in arms) and (all(x.verdict() for x in arms) or time.time() - t0 > 3600): break
            time.sleep(0.4)
    print()
    for i, x in enumerate(arms):
        v = x.verdict()
        if v: out(i, C['b'] + v[:w] + C['r'])


if __name__ == '__main__':
    main()
