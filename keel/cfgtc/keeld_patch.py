#!/usr/bin/env python3
"""cfgtc/keeld_patch.py <keeld.py> [out]: make keeld's config guard try CONFIG-AWARE handlers before the cold run.
Handlers registered with "config_aware": true (cfgtc's memo-cfg-tsc) are called ONLY for guarded calls (session state touches a
config file); every other handler is never called for them (same as today). Unguarded calls: the router skips config_aware
handlers, so their routing is byte-for-byte today's. Idempotent (marker 'cfgtc-config-aware')."""
import sys
src = open(sys.argv[1]).read()
if 'cfgtc-config-aware' in src:
    print('already patched'); open(sys.argv[-1], 'w').write(src) if len(sys.argv) > 2 else None; sys.exit(0)
A = "def route(req, sess, timeout_s=600):"
B = "    hs = [h for h in handlers() if re.search(h['pattern'], req['cmd'])]"
C = """            with ST_LOCK: STATS['guarded'] += 1
            mode = 'cold'"""
for s in (A, B, C): assert src.count(s) == 1, 'anchor not found once: ' + s
src = src.replace(A, "def route(req, sess, timeout_s=600, only=None):   # cfgtc-config-aware: only = config-aware handlers for a guarded call")
src = src.replace(B, "    hs = only if only is not None else [h for h in handlers() if not h.get('config_aware') and re.search(h['pattern'], req['cmd'])]")
src = src.replace(C, """            with ST_LOCK: STATS['guarded'] += 1
            # cfgtc-config-aware: a handler that serves the session's NEW config (keyed by config hash) may answer; it falls back to
            # the real command itself; if it declines or fails the call runs cold here exactly as before
            cfg_hs = [h for h in handlers() if h.get('config_aware') and re.search(h['pattern'], cmd)] if mode == 'auto' else []
            if cfg_hs:
                res, why = route(req, sess, timeout_s, only=cfg_hs)
                if res is not None:
                    res['ms'] = now_ms() - t0; res['session'], res['cmd'] = sess.sid, cmd
                    res.setdefault('detail', {})['guard'] = g; count('guard', 'config-aware-served')
                    bump(res); return res
                if why: detail['router_fallback'] = why
            mode = 'cold'""")
open(sys.argv[2] if len(sys.argv) > 2 else sys.argv[1], 'w').write(src); print('patched')
