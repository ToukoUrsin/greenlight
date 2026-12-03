#!/usr/bin/env python3
"""spec/mk_replay.py: race/replay/replay.py + --notify-writes (POST /write {session, delta, event} at session start, at every
trace write and after a command's captured fs changes). Writes spec/replay_w.py (runnable from spec/) and
spec/replay-notify-writes.patch (for race: patch -p0 race/replay/replay.py < spec/replay-notify-writes.patch)."""
import difflib, os
HERE = os.path.dirname(os.path.abspath(__file__)); KEEL = os.path.dirname(HERE)
src = open(os.path.join(KEEL, 'race', 'replay', 'replay.py')).read()
R = [
 ('    for sha in delta.values():\n        ensure(sha)\n    t_sess = time.time()\n',
  '    for sha in delta.values():\n        ensure(sha)\n\n    def notify(event):\n        if not a.notify_writes:\n            return\n        try:\n'
  '            http("POST", a.url + "/write", {"session": sname, "delta": dict(delta), "event": event}, timeout=10)\n        except Exception:\n            pass\n\n'
  '    notify("start")\n    t_sess = time.time()\n'),
 ('            delta[e["path"]] = e.get("sha")\n', '            delta[e["path"]] = e.get("sha")\n            notify("write")\n'),
 ('                    delta[pth] = sha\n', '                    delta[pth] = sha\n                notify("fs")\n'),
 ('    ap.add_argument("--max-calls"', '    ap.add_argument("--notify-writes", action="store_true", help="POST /write {session, delta} when the workspace changes (keel-spec)")\n    ap.add_argument("--max-calls"'),
]
new = src
for a, b in R:
    if new.count(a) != 1: raise SystemExit('anchor not found exactly once: %r' % a)
    new = new.replace(a, b)
open(os.path.join(HERE, 'replay-notify-writes.patch'), 'w').write(''.join(difflib.unified_diff(src.splitlines(True), new.splitlines(True), 'race/replay/replay.py', 'race/replay/replay.py')))
new = new.replace('KEEL = os.path.dirname(os.path.dirname(HERE))', 'KEEL = os.path.dirname(HERE)')
open(os.path.join(HERE, 'replay_w.py'), 'w').write(new)
print('wrote replay_w.py and replay-notify-writes.patch')
