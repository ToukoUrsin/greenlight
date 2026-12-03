#!/usr/bin/env python3
"""cfgtest/mkpatched.py: build cfgtest/testd.py + cfgtest/vtworker.mjs from warm's files (warm/ is NOT edited). Every change is
one anchored replacement below; all of them are no-ops unless CFG_INSTANCE=1 / VT_LAZY=1 is set, except (T2): a config file in
the delta that is byte-equal to the worker's base no longer declines (it is not a change)."""
import os, sys
H = os.path.dirname(os.path.abspath(__file__)); W = os.path.join(H, '..', 'warm')
def patch(src, reps):
    for name, a, b in reps:
        assert src.count(a) == 1, (name, src.count(a))
        src = src.replace(a, b)
    return src
t = open(os.path.join(W, 'testd.py')).read()
t = patch(t, [
 ('T1 instance flag', "BT, DL = chr(96), '$' + '{'\n",
  "BT, DL = chr(96), '$' + '{'\n"
  "# cfgtest: CFG_INSTANCE=1 = this testd serves ONE config hash: BASE_REPO is an overlay of base + the config files of that hash,\n"
  "# its single vtworker was created from those files (VT_LAZY: no suite run at start). HAVE = test files whose result under this\n"
  "# config (no source delta that reaches them) the worker holds; anything else in the command's scope is run on demand.\n"
  "CFG_INSTANCE = os.environ.get('CFG_INSTANCE') == '1'\nHAVE, HLOCK, TL = set(), threading.Lock(), threading.local()\n"),
 ('T2 decline only a config file that differs from this worker base',
  "        if DECLINE_CFG.match(os.path.basename(p)) or '/node_modules/' in '/' + p: raise Decline('config/dependency file in delta: %s' % p)\n        if c != base_text(p): delta[p] = c; restrict[p] = s if s is not None else 'DEL'\n",
  "        if c != base_text(p):\n            if DECLINE_CFG.match(os.path.basename(p)) or '/node_modules/' in '/' + p: raise Decline('config/dependency file in delta: %s' % p)\n            delta[p] = c; restrict[p] = s if s is not None else 'DEL'\n"),
 ('T3 coverage lines were recorded under base config: inside a config hash select by module-graph importers',
  "        if p not in STMTS: fallback(p, 'no-coverage'); continue\n",
  "        if CFG_INSTANCE: fallback(p, 'config-hash:importers'); continue\n        if p not in STMTS: fallback(p, 'no-coverage'); continue\n"),
 ('T4 files without a result under this hash run on demand',
  "    dkey = sha(json.dumps(sorted(restrict.items())))\n    keys = {}\n",
  "    TL.fill = set()\n    if CFG_INSTANCE:\n        scope = set(only) if only is not None else set(universe)\n        with HLOCK: TL.fill = scope - HAVE - run\n        run = run | TL.fill\n"
  "    dkey = sha(json.dumps(sorted(restrict.items())))\n    keys = {}\n"),
 ('T5 adopt on-demand results as this hash base when the delta cannot reach them',
  "    finally:\n        FREE.put(port)\n        with MLOCK:\n            for k in mine: INFL.pop(k).set()\n",
  "        if CFG_INSTANCE and pat is None and r.get('unhandled_errors', 0) == 0:\n"
  "            cand = {tf: v for tf, v in (r.get('results') or {}).items() if v and tf in TL.fill}\n"
  "            plain = all(c is not None and p.endswith(CODE_EXT) and p.startswith(('packages/', 'excalidraw-app/')) and base_text(p) is not None and not TEST_RE.search(p) for p, c in delta.items())\n"
  "            aff = set()\n"
  "            if delta and plain and cand:\n"
  "                aff = set(wcall(port, '/importers', {'files': sorted(delta)})['tests']).union(*[LOADERS.get(p, set()) for p in delta])\n"
  "            ad = {tf: {'file': v['file'], 'snap': v['snap'], 'logs': v.get('logs') or []} for tf, v in cand.items()\n"
  "                  if not delta or (plain and tf not in aff and not v.get('fail'))}\n"
  "            if ad:\n"
  "                wcall(port, '/adopt', {'inject': ad})\n"
  "                with HLOCK: HAVE.update(ad)\n"
  "            r['adopted'] = len(ad)\n"
  "    finally:\n        FREE.put(port)\n        with MLOCK:\n            for k in mine: INFL.pop(k).set()\n"),
 ('T6 detail', "wdetail=r.get('detail'), split=r.get('split')))",
  "wdetail=r.get('detail'), split=r.get('split'), **(dict(cfg_instance=True, hash_base_files=len(HAVE), adopted=r.get('adopted', 0), on_demand=len(TL.fill)) if CFG_INSTANCE else {})))"),
 ('T7 instance certification = the replay against the cold first call, done by cfgd',
  "def certify():\n",
  "def certify():\n    global TESTS\n    if CFG_INSTANCE:\n        for port in WPORTS:\n            h = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/' % port, timeout=30).read()); WINFO[port] = h\n"
  "            TESTS = sorted(h['tests']); FREE.put(port)\n"
  "        CERT.update(ok=True, mode='config-instance', serving=list(WPORTS), at=time.strftime('%H:%M:%S')); return\n"),
])
open(os.path.join(H, 'testd.py'), 'w').write(t)
v = open(os.path.join(W, 'vtworker.mjs')).read()
v = patch(v, [
 ('V1 lazy start: vitest from the overlay config, no suite run', "await vitest.start();\n",
  "const LAZY = process.env.VT_LAZY === '1';\nif (LAZY) await vitest.init(); else await vitest.start();\n"
  "const specTests = LAZY ? [...new Set((await vitest.globTestSpecifications()).map(s => path.relative(REPO, s.moduleId)))].sort() : null;\n"),
 ('V2 adopt', "let busy = Promise.resolve();\n",
  "function adopt(inj) {\n  for (const [rel, v] of Object.entries(inj || {})) {\n    const abs = path.resolve(REPO, rel); const f = flatted.parse(v.file);\n"
  "    vitest.state.filesMap.set(abs, [f]); baseFiles.set(abs, f);\n"
  "    if (v.snap) { snapByFile.set(abs, v.snap); baseSnap.set(abs, v.snap); } else { snapByFile.delete(abs); baseSnap.delete(abs); }\n"
  "    logsByFile.set(abs, v.logs || []); baseLogs.set(abs, v.logs || []);\n  }\n  return { adopted: Object.keys(inj || {}).length, base: baseFiles.size };\n}\n"
  "let busy = Promise.resolve();\n"),
 ('V3 health lists the test files of THIS config', "rss_mb: Math.round(process.memoryUsage().rss / 1048576), maxWorkers }));",
  "rss_mb: Math.round(process.memoryUsage().rss / 1048576), maxWorkers, lazy: LAZY, tests: specTests || [...baseFiles.keys()].map(f => path.relative(REPO, f)).sort() }));"),
 ('V4 route', "        if (req.url === '/render')", "        if (req.url === '/adopt') { res.end(JSON.stringify(adopt(q.inject))); return; }\n        if (req.url === '/render')"),
])
open(os.path.join(H, 'vtworker.mjs'), 'w').write(v)
print('ok')
