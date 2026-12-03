#!/usr/bin/env node
// keel/warm test worker: one warm Vitest instance (own worktree, vite server + module graph in memory) that ran the full
// suite at base (= certified base results). POST /run {delta:{rel:content|null}, files:[rel test files], inject:{rel:{file,snap}}}:
// writes the delta, reruns exactly `files`, swaps in memo'd results (inject), renders a full-run report over
// base+fresh+memo results with Vitest's own DefaultReporter (stdout/stderr split like the CLI), then restores base.
// Returns per-file serialized results (flatted) so testd can memo them fleet-wide.
import path from 'node:path'; import fs from 'node:fs'; import http from 'node:http'; import { Writable } from 'node:stream';
const REPO = process.env.REPO || '/home/user/excalidraw';
process.chdir(REPO);
const { createVitest } = await import(REPO + '/node_modules/vitest/dist/node.js');
const { DefaultReporter, VerboseReporter, DotReporter } = await import(REPO + '/node_modules/vitest/dist/reporters.js');
const REPORTERS = { default: DefaultReporter, verbose: VerboseReporter, dot: DotReporter };
const testsOf = (t) => t.type === 'test' ? [t] : (t.tasks || []).flatMap(testsOf);
const pnpmDir = REPO + '/node_modules/.pnpm';
const flattedDir = fs.readdirSync(pnpmDir).find(d => d.startsWith('flatted@'));
const flatted = await import(pnpmDir + '/' + flattedDir + '/node_modules/flatted/esm/index.js');
const now = () => Number(process.hrtime.bigint()) / 1e6;
let out = '', err = '', all = '';   // all = both streams in write order (what '2>&1' shows)
const so = new Writable({ write(c, e, cb) { out += c.toString(); all += c.toString(); cb(); } }); so.isTTY = false;
const se = new Writable({ write(c, e, cb) { err += c.toString(); all += c.toString(); cb(); } }); se.isTTY = false;
// console output per test file (base run + reruns), replayed by render() like the CLI prints it
const logsByFile = new Map();
const fileOfLog = (log) => { const t = log.taskId && vitest.state.idMap.get(log.taskId); return t ? (t.file ? t.file.filepath : t.filepath) : (log.file || '?'); };
const quiet = { onUserConsoleLog(log) { const f = fileOfLog(log); if (!logsByFile.has(f)) logsByFile.set(f, []); logsByFile.get(f).push(log); } };
const maxWorkers = +(process.env.VT_WORKERS || 4);
const vitest = await createVitest('test', { watch: true, reporters: [quiet], root: REPO, maxWorkers, minWorkers: 1 }, {}, { stdout: so, stderr: se });
vitest.watcher.unregisterWatcher();
const snapByFile = new Map();
const origAdd = vitest.snapshot.add.bind(vitest.snapshot);
vitest.snapshot.add = (r) => { snapByFile.set(r.filepath, r); origAdd(r); };
const t0 = now();
const LAZY = process.env.VT_LAZY === '1';
if (LAZY) await vitest.init(); else await vitest.start();
const specTests = LAZY ? [...new Set((await vitest.globTestSpecifications()).map(s => path.relative(REPO, s.moduleId)))].sort() : null;
const warmup_ms = Math.round(now() - t0);
const baseFiles = new Map(vitest.state.getFiles().map(f => [f.filepath, f]));
const baseSnap = new Map(snapByFile);
const baseLogs = new Map(logsByFile);
const baseErrors = vitest.state.getUnhandledErrors().length;
const failedDeep = (t) => t.result?.state === 'fail' || (t.tasks || []).some(failedDeep);
function render(errors, only, reporter) {
  out = ''; err = ''; all = '';
  const w = vitest.config.watch; vitest.config.watch = false;   // banner says RUN like the CLI's --watch=false run
  try { vitest.logger.printBanner(); } finally { vitest.config.watch = w; }
  const r = new (REPORTERS[reporter || 'default'])({ isTTY: false });
  r.ctx = vitest; r.start = performance.now();
  const keep = only ? new Set(only.map(f => path.resolve(REPO, f))) : null;
  const files = vitest.state.getFiles().filter(f => !keep || keep.has(f.filepath)).sort((a, b) => a.filepath < b.filepath ? -1 : 1);
  vitest.snapshot.clear();
  for (const f of files) { const s = snapByFile.get(f.filepath); if (s) origAdd(s); }
  for (const f of files) { for (const log of logsByFile.get(f.filepath) || []) r.onUserConsoleLog(log); if (reporter === 'verbose') { for (const t of testsOf(f)) r.printTask(t); } else r.printTask(f); }
  r.onFinished(files, errors);
  const exit = files.some(failedDeep) || errors.length ? 1 : 0;
  return { exit, stdout: out, stderr: err, merged: all };
}
const writeRel = (rel, c) => { const abs = path.resolve(REPO, rel); if (c === null) { try { fs.unlinkSync(abs); } catch {} } else { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, c); } return abs; };
function notify(abs, existedBefore) {
  if (!fs.existsSync(abs)) vitest.watcher.onUnlink(abs);
  else if (existedBefore) vitest.watcher.onChange(abs); else vitest.watcher.onAdd(abs);
}
async function run(q) {
  const T = { t0: now() };
  const delta = q.delta || {}; const saved = {};
  for (const [rel, c] of Object.entries(delta)) {
    const abs = path.resolve(REPO, rel);
    const existed = fs.existsSync(abs);
    saved[rel] = existed ? fs.readFileSync(abs, 'utf8') : null;
    writeRel(rel, c); notify(abs, existed);
  }
  vitest.watcher.changedTests.clear();
  T.apply = now();
  const runAbs = (q.files || []).map(f => path.resolve(REPO, f)).filter(f => fs.existsSync(f));
  for (const f of runAbs) { snapByFile.delete(f); logsByFile.delete(f); }
  let errors = [];
  if (q.pattern != null) vitest.setGlobalTestNamePattern(q.pattern);   // CLI -t: string -> RegExp, like resolveConfig
  if (runAbs.length) { try { await vitest.rerunFiles(runAbs, 'keel', false); } catch (e) { if (q.pattern != null) vitest.resetGlobalTestNamePattern(); throw e; } errors = vitest.state.getUnhandledErrors().slice(); }
  vitest.watcher.invalidates.clear();
  T.rerun = now();
  // removed test files (delta deletes a test file): drop from state for the render
  const dropped = [];
  for (const [rel, c] of Object.entries(delta)) { const abs = path.resolve(REPO, rel); if (c === null && vitest.state.filesMap.has(abs)) { dropped.push(abs); vitest.state.filesMap.delete(abs); } }
  const injected = [];
  for (const [rel, v] of Object.entries(q.inject || {})) {
    const abs = path.resolve(REPO, rel); const f = flatted.parse(v.file);
    vitest.state.filesMap.set(abs, [f]); if (v.snap) snapByFile.set(abs, v.snap); else snapByFile.delete(abs); logsByFile.set(abs, v.logs || []); injected.push(abs);
  }
  const results = {};
  for (const abs of runAbs) {
    const f = vitest.state.filesMap.get(abs)?.[0];
    results[path.relative(REPO, abs)] = f ? { file: flatted.stringify(f), snap: snapByFile.get(abs) || null, logs: logsByFile.get(abs) || [], fail: failedDeep(f) } : null;
  }
  let rendered;
  try { rendered = render(errors, q.only, q.reporter); } finally { if (q.pattern != null) vitest.resetGlobalTestNamePattern(); }
  T.render = now();
  // restore base: files, module graph, state, snapshot results
  for (const [rel, c] of Object.entries(saved)) { const abs = path.resolve(REPO, rel); const existed = fs.existsSync(abs); writeRel(rel, c); notify(abs, existed); }
  vitest.watcher.changedTests.clear(); vitest.watcher.invalidates.clear();
  for (const abs of new Set([...runAbs, ...injected, ...dropped])) {
    if (baseFiles.has(abs)) vitest.state.filesMap.set(abs, [baseFiles.get(abs)]); else vitest.state.filesMap.delete(abs);
    if (baseSnap.has(abs)) snapByFile.set(abs, baseSnap.get(abs)); else snapByFile.delete(abs);
    if (baseLogs.has(abs)) logsByFile.set(abs, baseLogs.get(abs)); else logsByFile.delete(abs);
  }
  vitest.state.clearErrors();
  T.restore = now();
  return { ...rendered, results, unhandled_errors: errors.length,
    detail: { apply_ms: +(T.apply - T.t0).toFixed(1), rerun_ms: +(T.rerun - T.apply).toFixed(1), render_ms: +(T.render - T.rerun).toFixed(1), restore_ms: +(T.restore - T.render).toFixed(1),
      ran: runAbs.length, injected: injected.length, rss_mb: Math.round(process.memoryUsage().rss / 1048576) } };
}
// module-graph importers (fallback selection): test files that (transitively) import any of the given files, at base
function importers(rels) {
  const tests = new Set(); const seen = new Set(); const unknown = [];
  const stack = [];
  for (const rel of rels) {
    const abs = path.resolve(REPO, rel);
    if (vitest.state.filesMap.has(abs)) tests.add(abs);
    const mods = vitest.vite.moduleGraph.getModulesByFile(abs);
    if (!mods || !mods.size) unknown.push(rel);
    for (const m of mods || []) stack.push(m);
  }
  while (stack.length) {
    const m = stack.pop(); if (seen.has(m)) continue; seen.add(m);
    if (m.file && vitest.state.filesMap.has(m.file)) tests.add(m.file);
    for (const i of m.importers) stack.push(i);
  }
  return { tests: [...tests].map(f => path.relative(REPO, f)).sort(), unknown };
}
function adopt(inj) {
  for (const [rel, v] of Object.entries(inj || {})) {
    const abs = path.resolve(REPO, rel); const f = flatted.parse(v.file);
    vitest.state.filesMap.set(abs, [f]); baseFiles.set(abs, f);
    if (v.snap) { snapByFile.set(abs, v.snap); baseSnap.set(abs, v.snap); } else { snapByFile.delete(abs); baseSnap.delete(abs); }
    logsByFile.set(abs, v.logs || []); baseLogs.set(abs, v.logs || []);
  }
  return { adopted: Object.keys(inj || {}).length, base: baseFiles.size };
}
let busy = Promise.resolve();
const PORT = +(process.env.PORT || 7710);
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    busy = busy.then(async () => {
      try {
        res.setHeader('content-type', 'application/json');
        if (req.method === 'GET') { res.end(JSON.stringify({ ready: true, repo: REPO, warmup_ms, files: baseFiles.size, base_errors: baseErrors, rss_mb: Math.round(process.memoryUsage().rss / 1048576), maxWorkers, lazy: LAZY, tests: specTests || [...baseFiles.keys()].map(f => path.relative(REPO, f)).sort() })); return; }
        const q = body ? JSON.parse(body) : {};
        if (req.url === '/importers') { res.end(JSON.stringify(importers(q.files || []))); return; }
        if (req.url === '/adopt') { res.end(JSON.stringify(adopt(q.inject))); return; }
        if (req.url === '/render') { res.end(JSON.stringify(render([], q.only, q.reporter))); return; }
        res.end(JSON.stringify(await run(q)));
      } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e && e.stack || e) })); }
    });
  });
}).listen(PORT, '127.0.0.1', () => process.stderr.write('vtworker ready ' + JSON.stringify({ PORT, warmup_ms, files: baseFiles.size }) + '\n'));
