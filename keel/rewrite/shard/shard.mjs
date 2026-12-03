#!/usr/bin/env node
// rewrite/shard/shard.mjs: sub-file test units. One test file runs as K shards (runner.mjs), each shard in its own process
// (own Vitest worker, any machine), and the K results merge into ONE per-file result in the unit format of warm/vtworker.mjs
// ({file: flatted File, snap, logs, fail}) that vtworker /run takes as "inject" and burst's head injects: no second renderer.
//   node shard.mjs one    --file F [--shard i/k] [--weights w.json] --out o.json     one shard (or the whole file) in this process
//   node shard.mjs run    --file F --k K [--weights w.json] [--fallback-list l.json] [--no-verify-fail] [--no-verify-stderr] --out o.json
//                                                                K shards at once here + merge; whole-file fallback when needed
//   node shard.mjs merge  --out o.json s0.json s1.json ...                            merge shard results made anywhere
//   node shard.mjs oracle --file F --ks 2,4 [--warm] --out rec.json                   whole vs merged: verdicts, errors, snapshots, logs
// keel-vitest (../vt/preload.mjs) is loaded into every child unless KEEL_VT=0, so shards share the transform cache.
import { createHash } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = process.env.REPO || '/home/user/excalidraw';
const PRELOAD = process.env.KEEL_VT_PRELOAD || [HERE + '/../vt/preload.mjs', HERE + '/preload.mjs'].find((p) => fs.existsSync(p));
const flattedPath = () => { const d = REPO + '/node_modules/.pnpm'; return d + '/' + fs.readdirSync(d).find((x) => x.startsWith('flatted@')) + '/node_modules/flatted/esm/index.js'; };
const failedDeep = (t) => t.result?.state === 'fail' || (t.tasks || []).some(failedDeep);
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };

async function one(file, shard, out) {
  process.chdir(REPO);
  if (shard && !process.env.KEEL_SHARD_VIA_PROVIDE_ONLY) process.env.KEEL_SHARD = JSON.stringify(shard); else delete process.env.KEEL_SHARD;
  const { createVitest } = await import(REPO + '/node_modules/vitest/dist/node.js');
  const flatted = await import(flattedPath());
  const { Writable } = await import('node:stream');
  const sink = () => { const w = new Writable({ write(c, e, cb) { cb(); } }); w.isTTY = false; return w; };
  const logs = []; let snap = null;
  const quiet = { onUserConsoleLog(log) { logs.push(log); } };
  const t0 = performance.now();
  const vitest = await createVitest('test', { watch: false, reporters: [quiet], root: REPO, runner: HERE + '/runner.mjs', maxWorkers: 1, minWorkers: 1 },
    { server: { fs: { allow: [REPO, HERE] } } },   // jsdom = "web" transform mode: Vite serves the runner file only if its directory is allowed
    { stdout: sink(), stderr: sink() });
  const origAdd = vitest.snapshot.add.bind(vitest.snapshot);
  vitest.snapshot.add = (r) => { snap = r; origAdd(r); };
  let provided = false;
  if (shard) { try { vitest.provide('keelShard', shard); provided = true; } catch {} }
  const abs = path.resolve(REPO, file);
  const t1 = performance.now();
  let startError = null;
  try { await vitest.start([abs]); } catch (e) { startError = String(e && e.stack || e).slice(0, 2000); }
  const t2 = performance.now();
  const f = vitest.state.filesMap.get(abs)?.[0];
  const errors = vitest.state.getUnhandledErrors();
  const res = { rel: file, shard: shard ? { i: shard.i, k: shard.k } : null, file: f ? flatted.stringify(f) : null, snap, logs, fail: f ? failedDeep(f) : true,
    unhandled_errors: errors.length, unhandled: errors.map((e) => { try { return String(e?.message ?? JSON.stringify(e)).slice(0, 300); } catch { return 'unprintable error object'; } }), start_error: startError, provided,
    ms: { init: Math.round(t1 - t0), run: Math.round(t2 - t1) } };
  fs.writeFileSync(out, JSON.stringify(res));
  try { await vitest.close(); } catch {}
  process.exit(0);
}

// run "shard.mjs one" as a child; resolves {res, wall_ms, cpu_ms} (cpu = user+sys of the child and everything it waited for)
function child(file, shard, weights, out) {
  return new Promise((resolve) => {
    const spec = shard ? { i: shard.i, k: shard.k, ...(weights ? { weights } : {}) } : null;
    const specFile = out + '.spec.json'; if (spec) fs.writeFileSync(specFile, JSON.stringify(spec));
    const node = [process.execPath, ...(PRELOAD && process.env.KEEL_VT !== '0' ? ['--import', PRELOAD] : []), fileURLToPath(import.meta.url), 'one', '--file', file, '--out', out, ...(spec ? ['--specfile', specFile] : [])];
    const cmd = "TIMEFORMAT='KEELTIME %R %U %S'; time " + node.map((a) => "'" + a.replaceAll("'", "'\\''") + "'").join(' ');
    const t0 = performance.now();
    const p = spawn('bash', ['-c', cmd], { env: { ...process.env, KEEL_VT_RUNMODE: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (c) => { err += c; });
    p.on('close', (code) => {
      const wall = performance.now() - t0; const m = /KEELTIME ([\d.]+) ([\d.]+) ([\d.]+)/.exec(err);
      let res = null; try { res = JSON.parse(fs.readFileSync(out, 'utf8')); } catch {}
      resolve({ res, code, wall_ms: Math.round(wall), cpu_ms: m ? Math.round((+m[2] + +m[3]) * 1000) : null, stderr: res ? '' : err.slice(-600) });
    });
  });
}

// ---- merge K shard results (each = what "one" wrote) into one per-file unit; {fallback: reason} when shards cannot be trusted
function merge(flatted, parts) {
  const k = parts.length;
  for (const p of parts) { if (!p || !p.file) return { fallback: 'shard-produced-no-file-result' }; if (p.unhandled_errors) return { fallback: 'unhandled-error-in-shard' }; }
  const trees = parts.map((p) => flatted.parse(p.file));
  const idx = trees.map((t) => { const m = new Map(); const w = (x) => { m.set(x.id, x); (x.tasks || []).forEach(w); }; w(t); return m; });
  const owner = new Map();
  for (let s = 0; s < k; s++) {
    const ks = trees[s].meta?.keelShard;
    if (!ks || ks.k !== k) return { fallback: 'no-shard-meta (collection failed or runner not active)' };
    if (idx[s].size !== idx[0].size) return { fallback: 'shards-collected-different-trees' };
    for (const id of ks.owned) { if (owner.has(id)) return { fallback: 'test-owned-by-two-shards' }; owner.set(id, s); }
  }
  if (owner.size !== trees[0].meta.keelShard.runnable) return { fallback: 'partition-does-not-cover-runnable-tests' };
  const snapWrites = parts.some((p) => p.snap && (p.snap.added || p.snap.updated || p.snap.fileDeleted));
  if (snapWrites) return { fallback: 'snapshot-file-written (added/updated/removed): shards would race on the .snap file' };
  let bad = null;
  const clean = (t) => { if (t.meta) { delete t.meta.keelSkip; delete t.meta.keelShard; } };
  const walk = (node) => {
    if (bad) return;
    const all = idx.map((m) => m.get(node.id));
    if (all.some((x) => !x || x.name !== node.name || x.type !== node.type)) { bad = 'shards-collected-different-trees'; return; }
    if (node.type !== 'suite') {
      const o = owner.get(node.id);
      if (o !== undefined) { const src = all[o]; node.mode = src.mode; node.result = src.result; node.meta = src.meta; if (src.logs) node.logs = src.logs; else delete node.logs; }
      clean(node); return;
    }
    (node.tasks || []).forEach(walk);
    const ran = all.filter((x) => !(x.meta && x.meta.keelSkip));
    if (ran.some((x) => x.result?.errors?.length)) { bad = 'suite-or-file-level-error (hook or collection): ' + String(ran.find((x) => x.result?.errors?.length).result.errors[0]?.message || '').slice(0, 120); return; }
    if (ran.length) {
      const rs = ran.map((x) => x.result).filter(Boolean);
      const state = rs.some((r) => r.state === 'fail') ? 'fail' : rs.some((r) => r.state === 'pass') ? 'pass' : rs[0]?.state;
      node.mode = ran[0].mode;
      if (rs.length) node.result = { ...rs[0], state, duration: rs.reduce((a, r) => a + (r.duration || 0), 0), startTime: Math.min(...rs.map((r) => r.startTime || Infinity)) };
      node.meta = ran[0].meta;
    }
    clean(node);
  };
  walk(trees[0]);
  if (bad) return { fallback: bad };
  // snapshots: counts add up; a key is unchecked (obsolete) only if no shard checked it
  let snap = null; const snaps = parts.map((p) => p.snap).filter(Boolean);
  if (snaps.length) {
    snap = { ...snaps[0] };
    for (const f of ['added', 'matched', 'unmatched', 'updated']) snap[f] = snaps.reduce((a, s) => a + (s[f] || 0), 0);
    if (snaps.length === k) { const keys = (snaps[0].uncheckedKeys || []).filter((x) => snaps.every((s) => (s.uncheckedKeys || []).includes(x))); snap.uncheckedKeys = keys; snap.unchecked = keys.length; }
    else { snap.uncheckedKeys = []; snap.unchecked = 0; }
  }
  // console logs: a test's logs come from its owner; suite/file/collection-time logs repeat in every shard that got there: keep the first shard's
  const order = new Map(); let n = 0; const ord = (x) => { order.set(x.id, n++); (x.tasks || []).forEach(ord); }; ord(trees[0]);
  const kept = []; const anchorShard = new Map();
  parts.forEach((p, s) => (p.logs || []).forEach((l, j) => {
    const id = l.taskId; const isTest = id && idx[0].get(id) && idx[0].get(id).type !== 'suite';
    if (isTest) { if (owner.get(id) === s || owner.get(id) === undefined && s === 0) kept.push([order.get(id), s, j, l]); return; }
    const key = id || '?'; if (!anchorShard.has(key)) anchorShard.set(key, s);
    if (anchorShard.get(key) === s) kept.push([id && order.has(id) ? order.get(id) : -1, s, j, l]);
  }));
  kept.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return { file: flatted.stringify(trees[0]), tree: trees[0], snap, logs: kept.map((x) => x[3]), fail: failedDeep(trees[0]) };
}

function digest(tree, snap, logs) {
  const tests = [], suites = [], errs = [], durs = {};
  const walk = (s, names) => { for (const t of s.tasks || []) { const n = [...names, t.name]; const full = n.join(' > ');
    if (t.type === 'suite') { suites.push([full, t.mode, t.result?.state || null]); walk(t, n); }
    else { tests.push([full, t.mode, t.result?.state || null]); errs.push([full, (t.result?.errors || []).map((e) => (e.name || '') + ': ' + (e.message || '')).join('\n---\n')]); durs[full] = t.result?.duration || 0; } } };
  walk(tree, []);
  const sn = snap ? { added: snap.added, matched: snap.matched, unmatched: snap.unmatched, unchecked: snap.unchecked, updated: snap.updated, fileDeleted: !!snap.fileDeleted } : null;
  const lg = (logs || []).map((l) => l.type + ':' + l.content);
  return { verdict: JSON.stringify([tests, suites, tree.mode, tree.result?.state || null, (tree.result?.errors || []).length]), errors: JSON.stringify(errs), snap: JSON.stringify(sn), logs: JSON.stringify(lg), logs_set: JSON.stringify([...lg].sort()),
    n_tests: tests.length, n_fail: tests.filter((t) => t[2] === 'fail').length, state: tree.result?.state || null, durs };
}
const cmp = (a, b) => ({ verdict: a.verdict === b.verdict, errors: a.errors === b.errors, snap: a.snap === b.snap, logs: a.logs === b.logs, logs_set: a.logs_set === b.logs_set });

async function runK(flatted, file, k, weights, tmp) {
  const t0 = performance.now();
  const rs = await Promise.all([...Array(k).keys()].map((i) => child(file, { i, k }, weights, tmp + '/s' + k + '-' + i + '.json')));
  const wall = Math.round(performance.now() - t0);
  const m = merge(flatted, rs.map((r) => r.res));
  return { k, wall_ms: wall, shard_wall_ms: rs.map((r) => r.wall_ms), shard_run_ms: rs.map((r) => r.res?.ms?.run ?? null), cpu_ms: rs.reduce((a, r) => a + (r.cpu_ms || 0), 0), merged: m, child_err: rs.map((r) => r.stderr).filter(Boolean).join(' | ').slice(0, 400) };
}

// signature of a unit's console stderr output (console.error / console.warn lines), order-free
const errsig = (logs) => createHash('sha256').update(JSON.stringify((logs || []).filter((l) => l && l.type === 'stderr').map((l) => String(l.content)).sort())).digest('hex').slice(0, 16);
const mode = process.argv[2];
if (mode === 'one') {
  const sf = arg('specfile'); const sh = arg('shard');
  const spec = sf ? JSON.parse(fs.readFileSync(sf, 'utf8')) : sh ? { i: +sh.split('/')[0], k: +sh.split('/')[1], ...(arg('weights') ? { weights: JSON.parse(fs.readFileSync(arg('weights'), 'utf8')) } : {}) } : null;
  await one(arg('file'), spec, arg('out'));
} else if (mode === 'merge') {
  const flatted = await import(flattedPath());
  const i = process.argv.indexOf('--out'); const ins = process.argv.slice(3).filter((a, j) => j + 3 !== i && j + 3 !== i + 1);
  const m = merge(flatted, ins.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))); delete m.tree;
  fs.writeFileSync(arg('out'), JSON.stringify(m)); process.exit(m.fallback ? 3 : 0);
} else if (mode === 'run') {
  const flatted = await import(flattedPath());
  // load rule (status/burst.md): a K-shard unit is K test processes at once, so K is capped to this machine's cores; the caller's
  // scheduler must count it as K forks (shards of one file may also be sent to K different machines: mode "one" + "merge").
  const file = arg('file'), k = Math.min(+arg('k', '4'), +(process.env.KEEL_SHARD_MAXK || os.availableParallelism())), out = arg('out'); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'keel-shard-'));
  const weights = arg('weights') ? JSON.parse(fs.readFileSync(arg('weights'), 'utf8')) : null;
  // whole-file fallbacks: (1) the file is on the list the base oracle produced (tests that depend on the tests before them),
  // (2) the merge refuses (hook/collection error, unhandled error, snapshot writes, trees differ), (3) the merged result has a
  // failing test: the whole file is rerun so the failure the agent reads is the real one (--no-verify-fail turns this off).
  const listFile = arg('fallback-list', HERE + '/unshardable.base.json');
  const listed = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8'))[file] : null;
  const r = listed || k < 2 ? { merged: { fallback: listed ? 'on the base fallback list: ' + listed : 'k=1' }, shard_wall_ms: [], cpu_ms: 0, wall_ms: 0 } : await runK(flatted, file, k, weights, tmp);
  let unit = r.merged, how = { k, shards: r.shard_wall_ms, cpu_ms: r.cpu_ms, wall_ms: r.wall_ms };
  if (!unit.fallback && unit.fail && !process.argv.includes('--no-verify-fail')) unit = { fallback: 'merged result has a failing test: whole file rerun' };
  // console.error / console.warn lines can come from state shared across tests or from async paths (mutants m014 x history.test.tsx,
  // m102 x search.test.tsx: one warn line more in shards, verdicts equal). So a merged result is served only when its stderr
  // output is exactly this file's base stderr output (shard/stderr.base.json, from the base oracle; no entry = no stderr output).
  if (!unit.fallback && !process.argv.includes('--no-verify-stderr')) {
    const sf = arg('stderr-base', HERE + '/stderr.base.json'); const sigs = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {};
    if (errsig(unit.logs) !== (sigs[file] ?? errsig([]))) unit = { fallback: 'console stderr output differs from the base output of this file: whole file rerun' };
  }
  if (unit.fallback) { const w = await child(file, null, null, tmp + '/whole.json'); how = { ...how, fallback: unit.fallback, whole_ms: w.wall_ms }; unit = { file: w.res?.file, snap: w.res?.snap, logs: w.res?.logs, fail: w.res?.fail }; }
  delete unit.tree;
  fs.writeFileSync(out, JSON.stringify({ ...unit, shard: how })); fs.rmSync(tmp, { recursive: true, force: true });
  process.stdout.write(JSON.stringify(how) + '\n');
} else if (mode === 'oracle') {
  const flatted = await import(flattedPath());
  const file = arg('file'), ks = arg('ks', '2,4').split(',').map(Number), out = arg('out'); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'keel-shard-'));
  if (process.argv.includes('--warm')) await child(file, null, null, tmp + '/warm.json');
  const w = await child(file, null, null, tmp + '/whole.json');
  const rec = { file, whole_ms: w.wall_ms, whole_run_ms: w.res?.ms?.run ?? null, whole_cpu_ms: w.cpu_ms, ks: {} };
  if (!w.res || !w.res.file) { rec.error = 'whole run produced no file result: ' + (w.res?.start_error || w.stderr || '').slice(0, 300); }
  else {
    const wt = flatted.parse(w.res.file); const wd = digest(wt, w.res.snap, w.res.logs);
    const nerr = (logs) => (logs || []).filter((l) => l && l.type === 'stderr').length;
    Object.assign(rec, { whole_stderr_sig: errsig(w.res.logs), whole_stderr_logs: nerr(w.res.logs), whole_logs: (w.res.logs || []).length, tests: wd.n_tests, failed: wd.n_fail, state: wd.state, whole_unhandled: w.res.unhandled_errors, whole_tests_ms: Math.round(Object.values(wd.durs).reduce((a, b) => a + b, 0)) });
    let w2 = null;
    for (const k of ks) {
      const rr = process.env.KEEL_ORACLE_ASSIGN === 'rr' || (k === 2 && ks.length > 1);   // rr = the partition "run" uses without --weights
      const r = await runK(flatted, file, k, rr ? null : wd.durs, tmp);
      const e = { wall_ms: r.wall_ms, shard_wall_ms: r.shard_wall_ms, shard_run_ms: r.shard_run_ms, cpu_ms: r.cpu_ms, assign: rr ? 'round-robin' : 'lpt-by-whole-run-durations' };
      if (r.child_err) e.child_err = r.child_err;
      if (r.merged.fallback) e.fallback = r.merged.fallback;
      else {
        const md = digest(r.merged.tree, r.merged.snap, r.merged.logs);
        e.equal = cmp(wd, md); e.merged_failed = md.n_fail; e.merged_stderr_logs = nerr(r.merged.logs); e.merged_stderr_sig = errsig(r.merged.logs); e.merged_logs = (r.merged.logs || []).length;   // merged_failed > 0 => "run" reruns the whole file (verify-fail)
        if (!e.equal.verdict || !e.equal.errors || !e.equal.snap || !e.equal.logs_set) {
          if (!w2) { const x = await child(file, null, null, tmp + '/whole2.json'); w2 = x.res && x.res.file ? cmp(wd, digest(flatted.parse(x.res.file), x.res.snap, x.res.logs)) : { error: 'no result' }; }
          e.whole_vs_second_whole = w2;
          if (!e.equal.verdict) { const a = JSON.parse(wd.verdict)[0], b = JSON.parse(digest(r.merged.tree, r.merged.snap, r.merged.logs).verdict)[0]; e.verdict_diff = a.map((t, j) => [t, b[j]]).filter(([x, y]) => JSON.stringify(x) !== JSON.stringify(y)).slice(0, 6); }
          if (!e.equal.snap) e.snap_diff = [wd.snap, digest(r.merged.tree, r.merged.snap, r.merged.logs).snap];
        }
      }
      rec.ks[k] = e;
    }
  }
  fs.writeFileSync(out, JSON.stringify(rec)); fs.rmSync(tmp, { recursive: true, force: true });
} else { process.stderr.write('usage: shard.mjs one|run|merge|oracle (see header)\n'); process.exit(2); }
