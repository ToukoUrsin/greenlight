#!/usr/bin/env python3
"""shim/install.py (run ON a keeld machine): build the drop-ins for node_modules/.bin/{vitest,tsc} into /var/keel/shims.
Each drop-in = the header below + the ORIGINAL pnpm launcher of that path (so declined/down/late = the real tool, same $0).
keeld (KEEL_SHIMS=1) binds them over the paths in map.json inside every call's mount namespace."""
import os, sys, json, glob, shutil
BASE = os.environ.get('KEEL_BASE', '/var/keel/base'); OUT = os.environ.get('KEEL_SHIM_DIR', '/var/keel/shims')
TOOLS = {'vitest': 240, 'tsc': 60}      # seconds the drop-in waits for keeld before it runs the real tool
HEAD = r'''#!/bin/sh
# keel tool drop-in for @TOOL@ (keel shim/install.py). In a keeld call (/run/keel-call holds the call's token and URL) keeld's
# warm handlers answer; declined, down or later than @TMO@ s -> the original pnpm launcher below runs the real tool.
if [ -z "${KEEL_SHIM_OFF-}" ] && [ -s /run/keel-call ] && [ ! -t 1 ] && [ ! -t 2 ]; then
  { read -r keel_tok; read -r keel_url; } < /run/keel-call
  keel_m=0; [ /proc/self/fd/1 -ef /proc/self/fd/2 ] && keel_m=1
  keel_e="${FORCE_COLOR+FORCE_COLOR }${NO_COLOR+NO_COLOR }${NODE_OPTIONS+NODE_OPTIONS }${DEBUG+DEBUG }${VITEST_MODE+VITEST_MODE }"
  keel_r=$(printf '%s\0' "$@" | curl -s --connect-timeout 1 -m @TMO@ -X POST --data-binary @- -H 'Expect:' -H "X-Keel-Call: $keel_tok" \
    -H 'X-Keel-Tool: @TOOL@' -H "X-Keel-Argc: $#" -H "X-Keel-Cwd: $PWD" -H "X-Keel-Merged: $keel_m" -H "X-Keel-Ci: ${CI+=}${CI-}" \
    -H "X-Keel-Env: $keel_e" -w '\n%{http_code}' "$keel_url" 2>/dev/null)
  case "$keel_r" in
  *"
200")
    keel_x=${keel_r%% *}; keel_p=${keel_r#* }; keel_p=${keel_p%%"
"*}
    if [ -r "$keel_p.out" ] && [ -r "$keel_p.err" ]; then cat "$keel_p.err" >&2; cat "$keel_p.out"; exit "$keel_x"; fi ;;
  esac
@EXTRA@fi
unset keel_tok keel_url keel_m keel_e keel_r keel_x keel_p keel_w keel_a
'''
# the real vitest with no run flag and no CI waits for file changes until the call's timeout (memo measured 120 s on a plain
# sandbox): same rule as keeld's norm_cmd, the real tool runs once
WATCH = r'''  if [ -z "${CI-}" ]; then
    keel_w=1
    for keel_a in "$@"; do case "$keel_a" in run|--run|--watch*|-w|watch|dev|bench|list|related|init|--ui|--coverage*|--help|-h|--version|-v) keel_w=0;; esac; done
    [ "$keel_w" = 1 ] && set -- --watch=false "$@"
  fi
'''
tmp = OUT + '.new'
shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
m = []
for tool, tmo in TOOLS.items():
    for pat in ('node_modules/.bin/%s', '*/node_modules/.bin/%s', '*/*/node_modules/.bin/%s'):
        for p in sorted(glob.glob(os.path.join(BASE, pat % tool))):
            rel = os.path.relpath(p, BASE)
            if rel.startswith('node_modules/') and not rel.startswith('node_modules/.bin/'): continue    # a dependency's own copy
            if os.path.islink(p) or not os.path.isfile(p): print('skip (not a regular file):', rel); continue
            lines = open(p).read().split('\n')
            if lines[0].strip() != '#!/bin/sh' or 'keel tool drop-in' in lines[1]: print('skip (not a pnpm sh launcher):', rel); continue
            name = '%d-%s' % (len(m), tool)
            with open(os.path.join(tmp, name), 'w') as f:
                f.write(HEAD.replace('@TOOL@', tool).replace('@TMO@', str(tmo)).replace('@EXTRA@', WATCH if tool == 'vitest' else '') + '\n'.join(lines[1:]))
            os.chmod(os.path.join(tmp, name), 0o755)
            m.append([os.path.join(OUT, name), rel])
json.dump(m, open(os.path.join(tmp, 'map.json'), 'w'))
old = OUT + '.old'
shutil.rmtree(old, ignore_errors=True)
if os.path.exists(OUT): os.rename(OUT, old)
os.rename(tmp, OUT); shutil.rmtree(old, ignore_errors=True)
print('shims:', json.dumps(m))
if not m: sys.exit('no launcher found under ' + BASE)
