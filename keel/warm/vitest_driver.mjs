#!/usr/bin/env node
// Warm vitest driver for keel/warm. One Vitest instance (watch mode, its vite server + module graph in memory) ran the
// full suite at base. A call writes the delta, asks Vitest's own watcher logic (VitestWatcher.onChange: invalidate +
// walk importers in the module graph) which test files are affected, reruns only those, and renders a full-run
// report from the merged state (base results for unaffected files + fresh results for affected ones).
// HTTP on 127.0.0.1:$PORT (default 7702): POST /check {"delta":{rel:content|null}} ; POST /restore ; GET /health
import path from 'node:path'; import fs from 'node:fs'; import http from 'node:http'; import { Writable } from 'node:stream';
const REPO = process.env.REPO || '/home/user/excalidraw';
process.chdir(REPO);
const { createVitest } = await import(REPO + '/node_modules/vitest/dist/node.js');
const { DefaultReporter } = await import(REPO + '/node_modules/vitest/dist/reporters.js');
const now = () => Number(process.hrtime.bigint()) / 1e6;

let cap = '';
const sink = new Writable({ write(c, e, cb) { cap += c.toString(); cb(); } });
sink.isTTY = false;
// console output of tests, per test file, so a render can replay it like the cold run prints it
const consoleByFile = new Map();
const collector = {
  onUserConsoleLog(log) {
    const t = log.taskId && vitest.state.idMap.get(log.taskId);
    const f = t ? (t.file ? t.file.filepath : t.filepath) : '?';
    if (!consoleByFile.has(f)) consoleByFile.set(f, []);
    consoleByFile.get(f).push(log);
  },
};
const vitest = await createVitest('test', { watch: true, reporters: [collector], root: REPO }, {}, { stdout: sink, stderr: sink });
vitest.watcher.unregisterWatcher(); // we feed changes ourselves (no chokidar debounce)
const t0 = now();
await vitest.start();
const warmup_ms = Math.round(now() - t0);
const allFiles = () => vitest.state.getFiles();
const exitOf = () => {
  const files = allFiles();
  const failed = files.some(f => f.result?.state === 'fail') || files.some(f => (function walk(t) { return t.result?.state === 'fail' || (t.tasks || []).some(walk); })(f));
  return failed || vitest.state.getUnhandledErrors().length ? 1 : 0;
};
function render() {
  const before = cap.length;
  const r = new DefaultReporter({ isTTY: false });
  r.ctx = vitest;
  const files = allFiles().slice().sort((a, b) => a.filepath < b.filepath ? -1 : 1);
  for (const f of files) {
    for (const log of consoleByFile.get(f.filepath) || []) r.onUserConsoleLog && r.onUserConsoleLog(log);
    r.printTask(f);
  }
  r.onFinished(files, vitest.state.getUnhandledErrors());
  return cap.slice(before);
}
const base = { exit: exitOf(), files: allFiles().length };
process.stderr.write('vitest_driver ready ' + JSON.stringify({ warmup_ms, ...base }) + '\n');

const baseContent = new Map();
async function apply(delta) {
  const changed = [];
  for (const [rel, content] of Object.entries(delta || {})) {
    const abs = path.resolve(REPO, rel);
    if (!baseContent.has(rel)) baseContent.set(rel, fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null);
    if (content === null) { try { fs.unlinkSync(abs); } catch {} vitest.watcher.onUnlink(abs); }
    else { const existed = fs.existsSync(abs); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, content); existed ? vitest.watcher.onChange(abs) : vitest.watcher.onAdd(abs); }
    changed.push(abs);
  }
  return changed;
}
async function rerunAffected() {
  const files = Array.from(vitest.watcher.changedTests);
  vitest.watcher.changedTests.clear();
  for (const f of files) consoleByFile.delete(f);
  if (files.length) await vitest.rerunFiles(files, 'keel', false);
  vitest.watcher.invalidates.clear();
  return files;
}
async function check(delta) {
  const t0 = now();
  await apply(delta);
  const t1 = now();
  const affected = await rerunAffected();
  const t2 = now();
  const out = render();
  const t3 = now();
  return { exit: exitOf(), stdout: out, stderr: '', ms: Math.round(t3 - t0),
    detail: { apply_ms: +(t1 - t0).toFixed(1), rerun_ms: +(t2 - t1).toFixed(1), render_ms: +(t3 - t2).toFixed(1), affected_test_files: affected.length, total_test_files: allFiles().length,
      affected: affected.map(f => path.relative(REPO, f)) } };
}
async function restore() {
  const d = {};
  for (const [rel, c] of baseContent) d[rel] = c;
  baseContent.clear();
  for (const [rel, c] of Object.entries(d)) {
    const abs = path.resolve(REPO, rel);
    if (c === null) { try { fs.unlinkSync(abs); } catch {} vitest.watcher.onUnlink(abs); } else { fs.writeFileSync(abs, c); vitest.watcher.onChange(abs); }
  }
  const files = await rerunAffected();
  return { restored: Object.keys(d).length, rerun: files.length, exit: exitOf() };
}

// celld mode (see tsc_driver.js): KEEL_READY after the base run, then per clone one stdin line {"paths":[rel...]}
// (files already written by celld) -> JSON result line + "KEEL_DONE <exit>". No restore: the clone is discarded.
if (process.argv[2] === '--stdio') {
  process.stdout.write('KEEL_READY\n');
  let buf = '';
  process.stdin.on('data', c => {
    buf += c; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      busy = busy.then(async () => {
        let r;
        try {
          const q = JSON.parse(line); const t0 = now();
          if (q.paths) {
            for (const rel of q.paths) {
              const abs = path.resolve(REPO, rel);
              if (!fs.existsSync(abs)) vitest.watcher.onUnlink(abs);
              else if (vitest.state.filesMap.has(abs) || vitest.vite.moduleGraph.getModulesByFile(abs)) vitest.watcher.onChange(abs);
              else vitest.watcher.onAdd(abs);
            }
          } else await apply(q.delta || {});
          const t1 = now(); const affected = await rerunAffected(); const t2 = now(); const out = render();
          r = { exit: exitOf(), stdout: out, stderr: '', ms: Math.round(now() - t0), detail: { apply_ms: +(t1 - t0).toFixed(1), rerun_ms: +(t2 - t1).toFixed(1), affected_test_files: affected.length, total_test_files: allFiles().length } };
        } catch (e) { r = { exit: 3, stdout: '', stderr: String(e && e.stack || e), ms: 0, detail: {} }; }
        process.stdout.write(JSON.stringify(r) + '\nKEEL_DONE ' + r.exit + '\n');
      });
    }
  });
}
let busy = Promise.resolve();
const PORT = +(process.env.PORT || 7702);
if (process.argv[2] !== '--stdio') {
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    busy = busy.then(async () => {
      try {
        if (req.method === 'GET') { res.end(JSON.stringify({ ready: true, warmup_ms, ...base, rss_mb: Math.round(process.memoryUsage().rss / 1048576) })); return; }
        const q = body ? JSON.parse(body) : {};
        if (req.url === '/restore') { const t = now(); const r = await restore(); r.ms = Math.round(now() - t); res.end(JSON.stringify(r)); return; }
        if (req.url === '/render') { res.end(JSON.stringify({ exit: exitOf(), stdout: render() })); return; }
        const r = await check(q.delta || {});
        if (q.restore) { const t = now(); await restore(); r.detail.restore_ms = Math.round(now() - t); }
        r.detail.rss_mb = Math.round(process.memoryUsage().rss / 1048576);
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(r));
      } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e && e.stack || e) })); }
    });
  });
}).listen(PORT, '127.0.0.1', () => process.stderr.write('vitest_driver listening ' + PORT + '\n'));
}
