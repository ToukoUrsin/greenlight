#!/usr/bin/env node
// burst agent: one per machine. Bearer-checked HTTP on [::]:PORT in front of the local warm vtworkers (warm/vtworker.mjs,
// unchanged). POST /units {delta:{rel:text|null}, files:[rel test files], req?:id} -> runs exactly those files on a free local
// vtworker (delta applied in that worker's private worktree, restored after) and returns the per-file serialized results
// (the unit format warm/testd.py memoizes and vtworker /run accepts as "inject") + per-file cost (ms) for the scheduler.
// LOAD RULE (CAP=cores, default): a batch starts only if the vitest forks of running batches + its own forks <= cores
// (each vtworker runs up to THREADS forks); otherwise it queues. CAP=0 = old behaviour (every free worker starts at once).
// POST /cancel {req}: drops that request's batches that are still queued (a running vitest rerun cannot be interrupted).
// GET / also reports forks_now / forks_max (live 'node (vitest N)' processes, sampled every 250 ms; POST /reset_max).
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import { execFileSync } from 'node:child_process';
const PORT = +(process.env.PORT || 7800);
const TOKEN = fs.readFileSync(process.env.TOKEN_FILE || '/home/user/burst/token', 'utf8').trim();
const WPORTS = (process.env.WORKERS || '7711').split(',').map(Number);
const REPO = process.env.REPO || '/home/user/vt1';
const THREADS = +(process.env.THREADS || 8);
const CORES = os.cpus().length;
let CAP = process.env.CAP === '0' ? 0 : CORES;
const pnpmDir = REPO + '/node_modules/.pnpm';
const flatted = await import(pnpmDir + '/' + fs.readdirSync(pnpmDir).find(d => d.startsWith('flatted@')) + '/node_modules/flatted/esm/index.js');
const REPOS = {}; WPORTS.forEach((p, i) => REPOS[p] = process.env['REPO_' + p] || REPO.replace(/vt\d+$/, 'vt' + (i + 1)));
const free = [...WPORTS]; let busyThreads = 0; const waiters = [];   // waiters: {req, resolve, reject}
const canStart = () => free.length && (!CAP || busyThreads === 0 || busyThreads + THREADS <= CAP);
function pump() { while (waiters.length && canStart()) { const w = waiters.shift(); const p = free.shift(); busyThreads += THREADS; w.resolve(p); } }
const take = (req) => new Promise((resolve, reject) => { waiters.push({ req, resolve, reject }); pump(); });
const give = (p) => { free.push(p); busyThreads -= THREADS; pump(); };
const now = () => Number(process.hrtime.bigint()) / 1e6;
let served = 0, busyMs = 0, cancelled = 0, forksMax = 0, forksNow = 0; const started = Date.now();
setInterval(() => { try { forksNow = +execFileSync('pgrep', ['-c', '-f', '^node \\(vitest'], { encoding: 'utf8' }).trim(); } catch { forksNow = 0; } if (forksNow > forksMax) forksMax = forksNow; }, 250).unref();
async function wcall(port, path, body) {
  const r = await fetch('http://127.0.0.1:' + port + path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  return await r.json();
}
function cost(fileJson) {
  try { const f = flatted.parse(fileJson);
    return Math.round((f.prepareDuration || 0) + (f.environmentLoad || 0) + (f.setupDuration || 0) + (f.collectDuration || 0) + (f.result?.duration || 0));
  } catch { return null; }
}
async function units(q) {
  const t0 = now(); const port = await take(q.req); const t1 = now();
  try {
    const r = await wcall(port, '/run', { delta: q.delta || {}, files: q.files || [], inject: {}, only: q.files || [] });
    if (r.error) throw new Error(r.error);
    const t2 = now(); served++; busyMs += t2 - t1;
    const costs = {}; for (const [f, v] of Object.entries(r.results || {})) costs[f] = v ? cost(v.file) : null;
    return { results: r.results, costs, unhandled_errors: r.unhandled_errors, worker: port, repo: REPOS[port], forks_at_end: forksNow,
      queue_ms: +(t1 - t0).toFixed(1), run_ms: +(t2 - t1).toFixed(1), wdetail: r.detail };
  } finally { give(port); }
}
http.createServer((req, res) => {
  let body = []; req.on('data', c => body.push(c));
  req.on('end', async () => {
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization !== 'Bearer ' + TOKEN) { res.statusCode = 401; res.end('{"error":"bearer required"}'); return; }
    try {
      if (req.method === 'GET') {
        const ws = {}; for (const p of WPORTS) { try { ws[p] = await wcall(p, '/'); } catch (e) { ws[p] = { ready: false }; } }
        const cpu = os.cpus().reduce((a, c) => a + c.times.user + c.times.nice + c.times.sys + c.times.irq, 0);
        res.end(JSON.stringify({ ok: true, cpu_busy_ms: cpu, ncpu: CORES, cap: CAP, threads: THREADS, forks_now: forksNow, forks_max: forksMax, queued: waiters.length,
          busy_threads: busyThreads, workers: ws, free: free.length, served, cancelled, busy_ms: Math.round(busyMs), up_s: Math.round((Date.now() - started) / 1000) })); return;
      }
      const q = JSON.parse(Buffer.concat(body).toString() || '{}');
      if (req.url === '/units') { res.end(JSON.stringify(await units(q))); return; }
      if (req.url === '/cancel') {
        let n = 0; for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].req && waiters[i].req === q.req) { waiters.splice(i, 1)[0].reject(new Error('cancelled')); n++; }
        cancelled += n; res.end(JSON.stringify({ cancelled: n })); return;
      }
      if (req.url === '/reset_max') { forksMax = forksNow; res.end('{}'); return; }
      if (req.url === '/cap') { CAP = q.cap === 0 ? 0 : CORES; pump(); res.end(JSON.stringify({ cap: CAP })); return; }
      res.statusCode = 404; res.end('{"error":"no such path"}');
    } catch (e) { res.statusCode = String(e).includes('cancelled') ? 409 : 500; res.end(JSON.stringify({ error: String(e && e.stack || e) })); }
  });
}).listen(PORT, '::', () => process.stderr.write('burst agent on ' + PORT + ' workers ' + WPORTS + ' cap ' + CAP + '\n'));
