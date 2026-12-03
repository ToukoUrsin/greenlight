#!/usr/bin/env python3
"""spec/keeld_patch.py IN OUT : memo/keeld.py + the two things speculation needs from keeld (3 exact insertions):
 1. sessions whose id contains "-spec" run at low priority (nice 15) on their own slots (KEEL_MAX_SPEC, default 2) so a
    speculative run never takes a foreground or whole-suite slot from a real call;
 2. POST /cancel {"session": "<id>"} kills that session's running/queued speculative commands (state changed);
 3. POST /promote {"session": "<id>"} gives a running speculative command normal priority (the agent now waits for it).
Fails loudly if keeld.py changed under the anchors."""
import sys
src = open(sys.argv[1]).read()
A1 = "    heavy = is_heavy(cmd)\n"
B1 = ("    if '-spec' in sess.sid:\n"
      "        holder = holder if holder is not None else {}\n"
      "        with SPEC_LOCK: SPEC_RUNNING.setdefault(sess.sid, []).append(holder)\n"
      "        SPEC_SEM.acquire()\n"
      "        try: return _run(['nice', '-n', '15'] + argv, rdir, tr, mode, timeout_s, now_ms(), holder)\n"
      "        finally:\n"
      "            SPEC_SEM.release()\n"
      "            with SPEC_LOCK: SPEC_RUNNING[sess.sid].remove(holder)\n")
A2 = "def is_heavy(cmd):"
B2 = ("SPEC_SEM = threading.BoundedSemaphore(int(os.environ.get('KEEL_MAX_SPEC', 2)))\n"
      "SPEC_RUNNING, SPEC_LOCK = {}, threading.Lock()\n")
A3 = "            if self.path.startswith('/reset'):\n"
B3 = ("            if self.path.startswith('/cancel'):\n"
      "                n = 0\n"
      "                with SPEC_LOCK: hs = list(SPEC_RUNNING.get(req.get('session'), []))\n"
      "                for h in hs:\n"
      "                    h['cancel'] = True; p = h.get('p')\n"
      "                    if p is not None:\n"
      "                        try: os.killpg(p.pid, signal.SIGKILL); n += 1\n"
      "                        except Exception: pass\n"
      "                return self.reply(200, {'ok': True, 'killed': n, 'queued': len(hs) - n})\n"
      "            if self.path.startswith('/promote'):\n"
      "                n = 0\n"
      "                with SPEC_LOCK: hs = list(SPEC_RUNNING.get(req.get('session'), []))\n"
      "                for h in hs:\n"
      "                    p = h.get('p')\n"
      "                    if p is not None:\n"
      "                        try: os.setpriority(os.PRIO_PGRP, p.pid, 0); n += 1\n"
      "                        except Exception: pass\n"
      "                return self.reply(200, {'ok': True, 'promoted': n})\n")
for a in (A1, A2, A3):
    if src.count(a) != 1: sys.exit('anchor not found exactly once: %r' % a)
src = src.replace(A1, B1 + A1).replace(A2, B2 + A2).replace(A3, B3 + A3)
open(sys.argv[2], 'w').write(src)
print('patched ->', sys.argv[2])
