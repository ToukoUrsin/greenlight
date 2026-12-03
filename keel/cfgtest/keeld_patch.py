#!/usr/bin/env python3
"""cfgtest/keeld_patch.py <keeld.py> : anchored edits to memo's keeld (idempotent, keeps <keeld.py>.bak-cfgtest).
 K1 a call stopped by the config guard is first offered to handlers registered with "config_ok": true (keyed by config hash);
    they decline what they cannot serve -> the real command cold, exactly as before. Other handlers never see a guarded call.
 K2 route(): config_ok handlers answer ONLY guarded calls, so unguarded (base) routing is unchanged.
 K3 guarded runs bind cfgtest's eslint-cfg-shim (certificates per lint config hash) where unguarded runs bind rw's shim.
 K4 BUG FIX in Session.apply_delta: path.lstrip('./') strips the leading dot of root dotfiles, so a delta for '.eslintrc.json',
    '.prettierrc', '.env.test', '.npmrc' was written to 'eslintrc.json' .. and the command ran with the BASE file (wrong answer,
    measured 14:12 through keeld: an .eslintrc rule change had no effect). Only leading './' is removed now."""
import sys, shutil, os
f = sys.argv[1]; s = open(f).read(); s0 = s
def rep(name, a, b):
    global s
    assert s.count(a) == 1, (name, s.count(a)); s = s.replace(a, b)
if 'config_ok' not in s:
    rep('K1', "            with ST_LOCK: STATS['guarded'] += 1\n            mode = 'cold'\n",
        "            with ST_LOCK: STATS['guarded'] += 1\n"
        "            mode = 'cfg' if mode == 'auto' and any(h_.get('config_ok') and re.search(h_['pattern'], cmd) for h_ in handlers()) else 'cold'\n"
        "        if mode == 'cfg':\n"
        "            res, why = route(req, sess, timeout_s, cfg=True)\n"
        "            if res is not None:\n"
        "                res['ms'] = now_ms() - t0; res['session'], res['cmd'] = sess.sid, cmd\n"
        "                res.setdefault('detail', {})['guard'] = g\n"
        "                bump(res); return res\n"
        "            if why: detail['router_fallback'] = why\n"
        "            mode = 'cold'\n")
    rep('K2a', "def route(req, sess, timeout_s=600):\n", "def route(req, sess, timeout_s=600, cfg=False):\n")
    rep('K2b', "    hs = [h for h in handlers() if re.search(h['pattern'], req['cmd'])]\n", "    hs = [h for h in handlers() if re.search(h['pattern'], req['cmd']) and bool(h.get('config_ok')) == cfg]\n")
    rep('K3', "        binds.append((RWSHIM, WS + '/node_modules/.bin/eslint'))",
        "        binds.append((RWSHIM, WS + '/node_modules/.bin/eslint'))\n"
        "    elif getattr(QW, 'guard', None) and os.path.exists('/home/user/cfgtest/eslint-cfg-shim') and os.path.exists(RWSHIM) and not any(b_ == WS + '/node_modules/.bin/eslint' for _, b_ in binds):\n"
        "        binds.append(('/home/user/cfgtest/eslint-cfg-shim', WS + '/node_modules/.bin/eslint'))")
K4 = "rel = path.lstrip('./') if not path.startswith('/') else ws_rel(path)"
if K4 in s: rep('K4', K4, "rel = re.sub(r'^(?:\\./)+', '', path) if not path.startswith('/') else ws_rel(path)")
if s == s0: print('already patched'); sys.exit(0)
if not os.path.exists(f + '.bak-cfgtest'): shutil.copy(f, f + '.bak-cfgtest')
open(f, 'w').write(s); print('patched', f)
