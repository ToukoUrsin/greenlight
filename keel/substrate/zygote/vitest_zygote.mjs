#!/usr/bin/env node
// vitest_zygote.mjs: a stock vitest run of ONE test file, paused just before that test file is imported, to be cloned.
// One Vitest instance (vite server + one forked worker, the repo's own config: jsdom, setupTests.ts, globals) runs a generated
// "trampoline" test file. The trampoline statically imports the Excalidraw module graph (so the worker holds vitest's runtime,
// jsdom, the executed setup file with its pending afterEach/afterAll hooks, and the evaluated graph), then blocks reading a
// FIFO. The zygote prints KEEL_READY at that point: celld snapshots the VM there.
// Each clone gets ONE stdin line {"file": "rel/x.test.tsx", "delta"?: {rel: content|null}, "paths"?: [rel already written]}
// -> main process: writes the delta, invalidates vite's transforms of the edited files, works out the modules downstream of an
// edited file or of a module the test file mocks (vi.mock), and hands {file, evict} to the worker through the FIFO
// -> worker: deletes those modules from its module cache and does "await import(test file)": the file's describe/it land in
// the trampoline's collection and run exactly as in a stock single-file run (same jsdom, same setup, same hooks).
// Output: one JSON line (per-test verdicts, console, timings) and "KEEL_DONE <exit>". The clone is thrown away afterwards, so
// nothing is restored and no module or DOM state can reach another test file: every test file starts from the same snapshot.
// Snapshot files are resolved to the real test file (resolveSnapshotPath), CI mode (snapshots are never written).
// Runs without a VM too (one process per job):  echo '{"file":"packages/math/tests/point.test.ts"}' | node vitest_zygote.mjs
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os'; import { Writable } from 'node:stream'; import { execFileSync } from 'node:child_process';
const REPO = process.env.REPO || '/home/user/excalidraw';
process.on('uncaughtException', e => { process.stdout.write('KEEL_ZYGOTE_ERROR ' + String(e && e.stack || e).slice(0, 2000) + '\n'); process.exit(3); });
process.env.CI = 'true';
process.chdir(REPO);
const { createVitest } = await import(REPO + '/node_modules/vitest/dist/node.js');
const now = () => Number(process.hrtime.bigint()) / 1e6;
const T0 = now();
let cap = ''; const sink = new Writable({ write(c, e, cb) { cap += c.toString(); cb(); } }); sink.isTTY = false;
let logs = [];
const collector = { onUserConsoleLog(log) { logs.push(log.type + ': ' + log.content); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'keel-zyg-')); const FIFO = TMP + '/job', MARK = TMP + '/ready', TIMES = TMP + '/times';
execFileSync('mkfifo', [FIFO]);
const WARM_REL = 'packages/excalidraw/tests/keelwarm-' + process.pid + '.test.tsx';
const DEFAULT_IMPORTS = ['packages/excalidraw/index.tsx', 'packages/excalidraw/tests/test-utils.ts', 'packages/excalidraw/tests/helpers/api.ts',
  'packages/excalidraw/tests/helpers/ui.ts', 'packages/element/src/index.ts', 'packages/common/src/index.ts', 'packages/math/src/index.ts',
  'packages/utils/src/index.ts', 'excalidraw-app/App.tsx'];
// KEEL_WARM_IMPORTS="" -> runtime + jsdom + setup file only (no app graph); unset -> the list above
const imports = (process.env.KEEL_WARM_IMPORTS !== undefined ? process.env.KEEL_WARM_IMPORTS.split(',').filter(Boolean) : DEFAULT_IMPORTS).filter(f => fs.existsSync(path.resolve(REPO, f)));
const warmAbs = path.resolve(REPO, WARM_REL);
const rel = f => { let r = path.relative(path.dirname(warmAbs), path.resolve(REPO, f)).replace(/\.(tsx?|jsx?)$/, ''); return r.startsWith('.') ? r : './' + r; };
fs.writeFileSync(warmAbs, ['import keelFs from "node:fs";'].concat(imports.map(f => 'import ' + JSON.stringify(rel(f)) + ';'), [
  'const g: any = globalThis; g.gc?.(); g.gc?.();',
  'keelFs.writeFileSync(' + JSON.stringify(MARK) + ', String(process.pid));',
  'const keelJob = JSON.parse(keelFs.readFileSync(' + JSON.stringify(FIFO) + ', "utf8"));   // blocks: the VM snapshot is taken here',
  'const keelT0 = Date.now(); let keelGone = 0;',
  'const keelCache = g.__vitest_worker__.moduleCache;',
  'for (const f of keelJob.evict) { if (keelCache.has(f)) keelGone++; keelCache.delete(f); keelCache.delete("mock:" + f); }',
  // a vi.mock factory that already ran in the zygote (the setup file mocks ExcalidrawFontFace through importOriginal) holds the
  // pre-edit module in its cache: drop the cached result of every manual mock whose module was evicted, the factory runs again
  'let keelMocks = 0; const keelRegs = g.__vitest_mocker__?.registries;',
  'if (keelRegs && keelJob.evict.length) for (const reg of keelRegs.values()) for (const m of (reg.registry?.values?.() ?? [])) {',
  '  const u = String((m as any)?.url || "");',
  '  if (m && (m as any).type === "manual" && (m as any).cache && u && keelJob.evict.some((f: string) => f === u || f.endsWith(u) || u.endsWith(f))) { (m as any).cache = undefined; keelMocks++; }',
  '}',
  'try { await import(/* @vite-ignore */ keelJob.abs); }',
  'finally { keelFs.writeFileSync(' + JSON.stringify(TIMES) + ', JSON.stringify({ import_ms: Date.now() - keelT0, evicted_in_worker: keelGone, mock_caches_reset: keelMocks })); }', '']).join('\n'));
let target = null;   // the real test file of this clone
const snapPath = (testPath, ext) => { const t = testPath === warmAbs && target ? target : testPath; return path.join(path.dirname(t), '__snapshots__', path.basename(t) + ext); };
let vitest, runP, runErr = null;
const cleanup = () => { try { fs.unlinkSync(warmAbs); } catch {} };
process.on('exit', cleanup);
vitest = await createVitest('test', { watch: false, root: REPO, reporters: [collector], pool: 'forks', fileParallelism: false, update: false, resolveSnapshotPath: snapPath,
  poolOptions: { forks: { singleFork: true, execArgv: ['--expose-gc'].concat((process.env.KEEL_WORKER_ARGV || '').split(' ').filter(Boolean)) } } }, {}, { stdout: sink, stderr: sink });
runP = vitest.start([WARM_REL]).then(() => 'done', e => { runErr = e; return 'error'; });
// wait until the worker sits in the FIFO read (or the run ended early = the warm-up failed)
let early = null; runP.then(v => { early = v; });
while (!fs.existsSync(MARK) && early === null) await new Promise(r => setTimeout(r, 25));
const warm = { warm_ms: Math.round(now() - T0), ok: fs.existsSync(MARK), imports: imports.length, modules: vitest.vite.moduleGraph.fileToModulesMap.size };
globalThis.gc?.();
if (!warm.ok) {
  const wf = vitest.state.getFiles().find(f => f.filepath === warmAbs);
  process.stdout.write('KEEL_WARM_FAILED ' + JSON.stringify({ ...warm, err: String(runErr && runErr.stack || ''), errors: (wf?.result?.errors || []).map(e => String(e.message).slice(0, 500)), out: cap.slice(-1500) }) + '\n'); cleanup(); process.exit(4);
}
process.stderr.write('vitest_zygote ready ' + JSON.stringify(warm) + '\n');
const fetched = [];   // what the clone still has to load: modules the worker asks the vite server for after the snapshot
try { const vn = vitest.getRootProject().vitenode; const orig = vn.fetchResult.bind(vn); vn.fetchResult = (id, mode) => { fetched.push(id); return orig(id, mode); }; } catch {}
function downstream(abs, out) {   // abs and every module that (transitively) imports it, as the worker's cache names them
  const seen = new Set(); const stack = [...(vitest.vite.moduleGraph.getModulesByFile(abs) || [])];
  out.add(abs);
  while (stack.length) { const m = stack.pop(); if (seen.has(m)) continue; seen.add(m); if (m.file) out.add(m.file); if (m.id) out.add(m.id); for (const i of m.importers) stack.push(i); }
}
async function mockedBy(file) {   // modules the test file replaces with vi.mock / vi.doMock
  let src = ''; try { src = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const m of src.matchAll(/\bvi\.(?:mock|doMock)\(\s*(['"\x60])([^'"\x60]+)\1/g)) {
    try { const r = await vitest.vite.pluginContainer.resolveId(m[2], file, { ssr: false }); if (r && r.id) out.push(r.id.split('?')[0]); } catch {}
  }
  return out;
}
const STATUS = { pass: 'passed', fail: 'failed', skip: 'skipped', todo: 'todo' };
async function runOne(q) {
  const t0 = now(); logs = []; fetched.length = 0;
  const file = path.resolve(REPO, q.file); const changed = []; target = file;
  for (const [r, content] of Object.entries(q.delta || {})) {
    const abs = path.resolve(REPO, r);
    if (content === null) { try { fs.unlinkSync(abs); } catch {} } else { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, content); }
    changed.push(abs);
  }
  for (const r of q.paths || []) changed.push(path.resolve(REPO, r));
  const evict = new Set();
  for (const abs of changed) { downstream(abs, evict); vitest.invalidateFile(abs); }
  // the setup file has already run in the zygote: an edit that reaches it cannot be honoured by this clone
  const setupAffected = (vitest.config.setupFiles || []).some(s => evict.has(s));
  const mocked = await mockedBy(file);
  for (const m of mocked) downstream(m, evict);
  evict.delete(warmAbs);
  const t1 = now();
  fs.writeFileSync(FIFO, JSON.stringify({ abs: file, evict: [...evict] }));
  await runP;
  const t2 = now();
  let times = {}; try { times = JSON.parse(fs.readFileSync(TIMES, 'utf8')); } catch {}
  const f = vitest.state.getFiles().find(x => x.filepath === warmAbs); const tests = [];
  (function walk(t, names) {
    for (const c of t.tasks || []) {
      if (c.type === 'suite') walk(c, names.concat(c.name));
      else tests.push([names.concat(c.name).join(' '), STATUS[c.result?.state] || STATUS[c.mode] || 'pending', Math.round(c.result?.duration || 0),
        c.result?.errors?.length ? String(c.result.errors[0].message).slice(0, 2000) : undefined]);
    }
  })(f || {}, []);
  const unhandled = vitest.state.getUnhandledErrors().map(e => String(e && (e.stack || e.message)).slice(0, 2000));
  const failed = !f || f.result?.state === 'fail' || tests.some(t => t[1] === 'failed') || unhandled.length > 0 || !!runErr;
  return { file: q.file, exit: failed ? 1 : 0, file_state: f ? (f.result?.state || f.mode) : 'missing', file_errors: (f?.result?.errors || []).map(e => String(e.message).slice(0, 2000)).concat(runErr ? [String(runErr.message)] : []),
    tests, unhandled, console: logs.join('').slice(0, 60000), mocked: mocked.map(m => path.relative(REPO, m)), evicted: evict.size, evicted_in_worker: times.evicted_in_worker, mock_caches_reset: times.mock_caches_reset, setup_affected: setupAffected,
    loaded_in_clone: fetched.length, loaded_sample: fetched.slice(0, 12).map(x => path.relative(REPO, x.split('?')[0])),
    timings: { apply_ms: +(t1 - t0).toFixed(1), run_ms: +(t2 - t1).toFixed(1), total_ms: +(now() - t0).toFixed(1),
      import_ms: times.import_ms, tests_ms: Math.round(f?.result?.duration || 0) } };
}
process.stdout.write('KEEL_READY\n');
let buf = '', got = false;
process.stdin.on('data', async c => {
  buf += c; const i = buf.indexOf('\n');
  if (i < 0 || got) return; got = true;
  let r;
  try { r = await runOne(JSON.parse(buf.slice(0, i))); } catch (e) { r = { exit: 3, error: String(e && e.stack || e), stderr: cap.slice(-4000) }; }
  process.stdout.write(JSON.stringify(r) + '\nKEEL_DONE ' + r.exit + '\n', () => { cleanup(); vitest.close().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
});
process.stdin.on('end', () => { if (!got) { try { fs.writeFileSync(FIFO, JSON.stringify({ abs: warmAbs + '.none', evict: [] })); } catch {} setTimeout(() => process.exit(0), 2000); } });
