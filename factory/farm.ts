#!/usr/bin/env bun
// Greenlight render farm: runs CPU jobs (Remotion, Blender, ffmpeg) on the idle CPU cores of the Verda GPU machines.
// Lane: farm. Owns factory/farm.ts, factory/farm/, status/farm.md. GPUs are never touched; jobs run with nice -n 10.
//   bun factory/farm.ts setup [machine]                              idempotent install under /workspace/farm (all machines in parallel)
//   bun factory/farm.ts exec [--in P]... [--out P]... [--cores N] [--cwd D] -- CMD...
//   bun factory/farm.ts ad SLUG [--draft] [--chunks=N]                the whole editor render with every chunk on the farm (plan + join via editor/cli.ts)
//   bun factory/farm.ts remotion [--project DIR] [--cores N] -- render BUNDLE Ad OUT --props=FILE ...   (same args as node_modules/.bin/remotion)
//   bun factory/farm.ts blender [--in P]... [--out P]... -- ARGS     (same args as local blender -b)
//   bun factory/farm.ts ffmpeg [--in P]... [--cores N] -- ARGS        (same args as local ffmpeg)
//   bun factory/farm.ts status                                       machines, load, our slots
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync, appendFileSync } from 'node:fs';
import { join, resolve, dirname, isAbsolute, basename } from 'node:path';

const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const REPO = resolve(import.meta.dir, '..');
const FARM = join(RUNS, 'farm');
const KEY = process.env.HOME + '/.ssh/verda_render_20260922';
const RHOME = '/workspace/farm';
const RESERVE = 6;                       // cores always left free on every machine
// GPU render machines (Blender Cycles/EEVEE on the GPU, `blender --gpu`): kept out of the CPU pool so CPU jobs never slow their renders
const GPU_MACHS = (process.env.GL_FARM_GPU || 'arctic-cycles').split(',').filter(Boolean);
const SKIP = new Set([...(process.env.GL_FARM_SKIP || 'arctic-3d').split(',').filter(Boolean), ...GPU_MACHS]);
const ONLY = process.env.GL_FARM_ONLY ? new Set(process.env.GL_FARM_ONLY.split(',')) : null;
type Mach = { name: string; ip: string; cores?: number };
const CORES: Record<string, number> = { 'arctic-ft1': 44, 'arctic-ft2': 44, 'arctic-ltx1': 30, 'arctic-ltx2': 30, 'arctic-video': 30, 'arctic-train': 22, 'arctic-3d': 22 };
function machines(): Mach[] {
  const all = JSON.parse(readFileSync(join(RUNS, 'gpu/machines.json'), 'utf8')) as Mach[];
  return all.filter((m) => !SKIP.has(m.name) && (!ONLY || ONLY.has(m.name))).map((m) => ({ ...m, cores: CORES[m.name] ?? 16 }));
}
mkdirSync(join(FARM, 'slots'), { recursive: true }); mkdirSync('/tmp/glfarm-ssh', { recursive: true });
const SSHO = ['-i', KEY, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'ControlMaster=auto', '-o', 'ControlPath=/tmp/glfarm-ssh/%h', '-o', 'ControlPersist=20m'];
const q = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";

async function run(argv: string[], opts: { input?: string; quiet?: boolean; inherit?: boolean } = {}): Promise<{ code: number; out: string }> {
  const p = Bun.spawn(argv, { stdin: opts.input != null ? new TextEncoder().encode(opts.input) : 'ignore', stdout: opts.inherit ? 'inherit' : 'pipe', stderr: opts.inherit ? 'inherit' : 'pipe' });
  if (opts.inherit) return { code: await p.exited, out: '' };
  const [o, e, code] = await Promise.all([new Response(p.stdout as any).text(), new Response(p.stderr as any).text(), p.exited]);
  return { code, out: o + e };
}
async function runEnv(argv: string[], env: Record<string, string>) { const p = Bun.spawn(argv, { env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' }); const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]); return { code, out: o + e }; }
const ssh = (m: Mach, cmd: string, opts: { inherit?: boolean; input?: string } = {}) => run(['ssh', ...SSHO, 'root@' + m.ip, cmd], opts);
const RSH = 'ssh ' + SSHO.join(' ');
async function push(m: Mach, paths: string[]) {
  if (!paths.length) return;
  const r = await run(['rsync', '-a', '--relative', '--partial', '-e', RSH, ...paths, 'root@' + m.ip + ':/']);
  if (r.code) throw new TransportError('rsync push to ' + m.name + ' failed: ' + r.out.slice(-400));
}
async function pull(m: Mach, paths: string[]) {
  for (const p of paths) {
    mkdirSync(dirname(p.replace(/\/$/, '')), { recursive: true });
    const r = await run(['rsync', '-a', '-e', RSH, 'root@' + m.ip + ':' + p, p.endsWith('/') ? p : dirname(p) + '/']);
    if (r.code) throw new TransportError('rsync pull ' + p + ' from ' + m.name + ' failed: ' + r.out.slice(-300));
  }
}
class TransportError extends Error {}
const farmLine = (s: string) => {
  try { appendFileSync(join(FARM, 'jobs.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...JSON.parse(s.slice(5)) }) + '\n'); } catch {}
  process.env.GL_FARM_QUIET === '1' ? console.error(s) : console.log(s);
};

// ---------- slots and picking ----------
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
function slots(): { file: string; machine: string; cores: number; pid: number }[] {
  const out: any[] = [];
  for (const f of readdirSync(join(FARM, 'slots'))) { const p = join(FARM, 'slots', f); try { const j = JSON.parse(readFileSync(p, 'utf8')); if (!alive(j.pid)) { rmSync(p, { force: true }); continue; } out.push({ ...j, file: p }); } catch {} }
  return out;
}
async function loads(ms: Mach[]): Promise<Record<string, number>> {
  const cache = join(FARM, 'load.json'); let c: any = {}; try { c = JSON.parse(readFileSync(cache, 'utf8')); } catch {}
  if (c.at && Date.now() - c.at < 4000) return c.load;
  const load: Record<string, number> = {};
  await Promise.all(ms.map(async (m) => { const r = await Promise.race([ssh(m, 'cat /proc/loadavg'), Bun.sleep(8000).then(() => ({ code: 1, out: '' }))]); load[m.name] = r.code ? 1e9 : +r.out.split(' ')[0]; }));
  writeFileSync(cache, JSON.stringify({ at: Date.now(), load })); return load;
}
async function lock<T>(fn: () => Promise<T>): Promise<T> {
  const l = join(FARM, 'pick.lock');
  for (let i = 0; ; i++) { try { mkdirSync(l); break; } catch { try { if (Date.now() - statSync(l).mtimeMs > 30000) rmSync(l, { recursive: true, force: true }); } catch {} await Bun.sleep(100 + Math.random() * 150); } }
  try { return await fn(); } finally { rmSync(l, { recursive: true, force: true }); }
}
async function acquire(cores: number, avoid: Set<string>, prefer?: (m: Mach) => number): Promise<{ m: Mach; release: () => void }> {
  let waited = 0;
  for (;;) {
    const got = await lock(async () => {
      const ms = machines().filter((m) => !avoid.has(m.name)); if (!ms.length) throw new Error('farm: no machine left');
      const ld = await loads(ms); const sl = slots();
      const cand = ms.map((m) => { const ours = sl.filter((s) => s.machine === m.name).reduce((a, s) => a + s.cores, 0); const used = Math.max(ld[m.name], ours) + (ld[m.name] < 1e8 ? 0 : 1e9); return { m, free: m.cores! - RESERVE - used, ours }; })
        .filter((c) => c.free >= cores || (c.ours === 0 && cores > c.m.cores! - RESERVE && c.free >= c.m.cores! - RESERVE - 2))
        .sort((a, b) => (prefer ? prefer(b.m) - prefer(a.m) : 0) || b.free / b.m.cores! - a.free / a.m.cores!);
      if (!cand.length) return null;
      const m = cand[0].m; const f = join(FARM, 'slots', m.name + '-' + process.pid + '-' + Math.random().toString(36).slice(2, 8) + '.json');
      writeFileSync(f, JSON.stringify({ machine: m.name, cores, pid: process.pid, at: new Date().toISOString(), cmd: process.argv.slice(2).join(' ').slice(0, 300) }));
      return { m, release: () => rmSync(f, { force: true }) };
    });
    if (got) { if (waited) console.error('farm: queued ' + waited.toFixed(0) + ' s'); return got; }
    await Bun.sleep(1500 + Math.random() * 1000); waited += 2;
  }
}

// ---------- GPU machines (blender --gpu) ----------
const GPU_SLOTS = +(process.env.GL_FARM_GPU_SLOTS || 6);   // concurrent renders per GPU machine (96 GB card); more queue
function gpuMachines(): Mach[] {
  const all = JSON.parse(readFileSync(join(RUNS, 'gpu/machines.json'), 'utf8')) as Mach[];
  return all.filter((m) => GPU_MACHS.includes(m.name)).map((m) => ({ ...m, cores: CORES[m.name] ?? 30 }));
}
async function gpuUp(ms: Mach[]): Promise<Record<string, boolean>> {
  const cache = join(FARM, 'gpu-up.json'); let c: any = {}; try { c = JSON.parse(readFileSync(cache, 'utf8')); } catch {}
  if (c.at && Date.now() - c.at < 15000 && ms.every((m) => m.name in c.up)) return c.up;
  const up: Record<string, boolean> = {};
  await Promise.all(ms.map(async (m) => { const r = await Promise.race([ssh(m, 'nvidia-smi -L >/dev/null && test -x ' + RHOME + '/blender/blender && echo UP'), Bun.sleep(10000).then(() => ({ code: 1, out: '' }))]); up[m.name] = r.code === 0 && r.out.includes('UP'); }));
  writeFileSync(cache, JSON.stringify({ at: Date.now(), up })); return up;
}
// a slot on a live GPU machine (queues while all GPU_SLOTS are taken); null when no GPU machine is up -> caller falls back to the CPU farm
async function acquireGpu(avoid: Set<string>): Promise<{ m: Mach; release: () => void } | null> {
  let waited = 0;
  for (;;) {
    const ms = gpuMachines().filter((m) => !avoid.has(m.name)); if (!ms.length) return null;
    const up = await gpuUp(ms); const live = ms.filter((m) => up[m.name]); if (!live.length) return null;
    const got = await lock(async () => {
      const sl = slots(); const cand = live.map((m) => ({ m, n: sl.filter((s) => s.machine === m.name).length })).filter((c) => c.n < GPU_SLOTS).sort((a, b) => a.n - b.n);
      if (!cand.length) return null;
      const m = cand[0].m; const f = join(FARM, 'slots', m.name + '-' + process.pid + '-' + Math.random().toString(36).slice(2, 8) + '.json');
      writeFileSync(f, JSON.stringify({ machine: m.name, cores: 0, gpu: true, pid: process.pid, at: new Date().toISOString(), cmd: process.argv.slice(2).join(' ').slice(0, 300) }));
      return { m, release: () => rmSync(f, { force: true }) };
    });
    if (got) { if (waited) console.error('farm: queued ' + waited.toFixed(0) + ' s for a GPU slot'); return got; }
    await Bun.sleep(1500 + Math.random() * 1000); waited += 2;
  }
}

// ---------- remote env ----------
const ENV = 'export PATH=' + RHOME + '/bin:$PATH HOME=' + RHOME + '/home; mkdir -p ' + RHOME + '/home; ';

type Job = { ins: string[]; outs: string[]; cmd: string[]; cores: number; cwd: string; kind: string; prep?: (m: Mach) => Promise<void>; remote?: (m: Mach) => string; prefer?: (m: Mach) => number; gpu?: boolean };
async function runJob(job: Job): Promise<number> {
  const avoid = new Set<string>(); let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now(); const got = job.gpu ? await acquireGpu(avoid) : await acquire(job.cores, avoid, job.prefer);
    if (!got) { lastErr = 'no GPU machine up'; break; }
    const { m, release } = got; const tq = Date.now();
    let xfer = 0;
    try {
      let t = Date.now();
      if (job.prep) await job.prep(m);
      await push(m, job.ins.filter((p) => existsSync(p.replace(/\/$/, ''))));
      xfer += (Date.now() - t) / 1000;
      const cmd = job.remote ? job.remote(m) : job.cmd.map(q).join(' ');
      t = Date.now();
      const mk = [job.cwd, ...job.outs.map((o) => (o.endsWith('/') ? o : dirname(o)))].map(q).join(' ');
      const remoteCmd = ENV + 'mkdir -p ' + mk + ' && cd ' + q(job.cwd) + ' && nice -n 10 ' + cmd;
      let r = await ssh(m, remoteCmd, { inherit: true });
      // 255 = ssh itself failed (mux session refused, connection dropped): once more on the same machine without the shared connection
      if (r.code === 255) r = await run(['ssh', ...SSHO.map((o) => (o.startsWith('ControlPath=') ? 'ControlPath=none' : o)), 'root@' + m.ip, remoteCmd], { inherit: true });
      const run_s = (Date.now() - t) / 1000;
      if (r.code === 255) throw new TransportError('ssh to ' + m.name + ' failed');
      t = Date.now(); if (r.code === 0 || job.outs.length) { try { await pull(m, job.outs); } catch (e) { if (r.code === 0) throw e; } } xfer += (Date.now() - t) / 1000;
      farmLine('FARM ' + JSON.stringify({ kind: job.kind, machine: m.name, gpu: !!job.gpu, code: r.code, seconds: +((Date.now() - t0) / 1000).toFixed(2), queue_seconds: +((tq - t0) / 1000).toFixed(2), run_seconds: +run_s.toFixed(2), transfer_seconds: +xfer.toFixed(2), cores: job.cores, attempt }));
      return r.code;
    } catch (e: any) {
      lastErr = String(e?.message ?? e); console.error('farm: ' + m.name + ': ' + lastErr.slice(0, 300) + (attempt ? '' : ' (retrying on another machine)'));
      avoid.add(m.name); if (!(e instanceof TransportError)) break;
    } finally { release(); }
  }
  farmLine('FARM ' + JSON.stringify({ kind: job.kind, machine: null, code: 254, error: lastErr.slice(0, 300) })); return 254;
}

// ---------- args ----------
function parse(argv: string[]) {
  const i = argv.indexOf('--'); const head = i < 0 ? argv : argv.slice(0, i); const cmd = i < 0 ? [] : argv.slice(i + 1);
  const ins: string[] = [], outs: string[] = []; let cores = 0, cwd = process.cwd(), project = '', gpu = false;
  for (let k = 0; k < head.length; k++) {
    const a = head[k], v = () => head[++k];
    if (a === '--in') ins.push(abs(v())); else if (a === '--out') outs.push(abs(v())); else if (a === '--cores') cores = +v(); else if (a === '--cwd') cwd = abs(v()); else if (a === '--project') project = v(); else if (a === '--gpu') gpu = true;
    else if (a.startsWith('--in=')) ins.push(abs(a.slice(5))); else if (a.startsWith('--out=')) outs.push(abs(a.slice(6))); else if (a.startsWith('--cores=')) cores = +a.slice(8);
  }
  return { ins, outs, cores, cwd, cmd, project, gpu };
}
const abs = (p: string) => { const r = isAbsolute(p) ? p : resolve(p); return p.endsWith('/') && !r.endsWith('/') ? r + '/' : r; };
const isFile = (p: string) => { try { return existsSync(p); } catch { return false; } };

// ---------- remotion ----------
const EDITOR = join(REPO, 'editor');
async function prepRemotion(m: Mach, bundle: string, proj = EDITOR) {
  const EDITOR_ = proj;
  // node_modules once per package.json/bun.lock hash, bundle once per bundle hash (its dir name), then cached on the machine
  const lockf = ['bun.lock', 'package-lock.json', 'bun.lockb'].map((f) => join(EDITOR_, f)).find((f) => existsSync(f));
  const nmHash = Bun.hash(EDITOR_ + readFileSync(join(EDITOR_, 'package.json'), 'utf8') + (lockf ? readFileSync(lockf, 'utf8') : '')).toString(36);
  // offbox, 3.12.2026 14:40 UTC: a bundle counts as there only after a whole push has ended (.farm-complete). index.html arrives seconds before public/,
  // so a second chunk on the same machine saw "bundle ok", rendered against half a bundle (404 on public/fonts), failed twice within 4 s and render.ts sent it to the box.
  const mark = join(bundle, '.farm-complete');
  const r = await ssh(m, 'cat ' + RHOME + '/cache/nm-' + nmHash + ' 2>/dev/null; test -f ' + q(mark) + ' && echo BUNDLE_OK');
  const todo: string[] = [];
  if (!r.out.includes('ok')) todo.push(join(EDITOR_, 'node_modules'), join(EDITOR_, 'package.json'));
  if (!r.out.includes('BUNDLE_OK') && existsSync(bundle)) {
    // one push at a time per machine and bundle (flock on the box); the ones that waited find everything there and rsync only compares
    const lock = '/tmp/glfarm-ssh/push-' + Bun.hash(m.name + ':' + bundle).toString(36) + '.lock';
    const pr = await run(['flock', lock, 'rsync', '-a', '--relative', '--partial', '-e', RSH, bundle, 'root@' + m.ip + ':/']);
    if (pr.code) throw new TransportError('rsync push of the bundle to ' + m.name + ' failed: ' + pr.out.slice(-400));
    await ssh(m, 'touch ' + q(mark));
    // offbox, 3.12.2026 15:13 UTC: with a new bundle pushed, drop this film's older bundle copies on this machine that the box no longer has (render.ts keeps the 3 newest there)
    // and that are older than 10 minutes. Copies only. Without it the farm disks fill within hours (13:56 UTC: 0 GB free on two machines) and chunks fall back to the box.
    try {
      const bdir = dirname(bundle);
      if (basename(bdir) === '.bundles') {
        const ls = await ssh(m, 'find ' + q(bdir) + " -mindepth 1 -maxdepth 1 -type d -name 'bundle-*' -mmin +10 2>/dev/null");
        const stale = ls.out.split('\n').filter((d) => d.startsWith(bdir + '/bundle-') && !d.slice(bdir.length + 1).includes('/') && d !== bundle && !existsSync(d));
        if (stale.length) await ssh(m, 'nice -n 10 rm -rf -- ' + stale.map(q).join(' '));
      }
    } catch {}
  }
  if (todo.length) { await push(m, todo.filter((p) => existsSync(p))); if (!r.out.includes('ok')) await ssh(m, 'mkdir -p ' + RHOME + '/cache && echo ok > ' + RHOME + '/cache/nm-' + nmHash); }
}
function remotionJob(args: string[], cores: number, proj = EDITOR): Job {
  // args: render BUNDLE COMP OUT [flags]   (the editor's own argv after node_modules/.bin/remotion)
  const pos = args.filter((a) => !a.startsWith('--'));
  const bundle = abs(pos[1]); const out = abs(pos[3] ?? '');
  const propsArg = args.find((a) => a.startsWith('--props=')); const propsFile = propsArg && !propsArg.slice(8).trim().startsWith('{') ? abs(propsArg.slice(8)) : '';
  const inline = propsArg && propsArg.slice(8).trim().startsWith('{');
  const props = inline ? JSON.parse(propsArg!.slice(8)) : propsFile ? JSON.parse(readFileSync(propsFile, 'utf8')) : {};
    // the editor serves RUNS/biz/<slug>/ over http; on the farm the same dir is served by factory/farm/rrender.ts
  const fromPath = /\/film\/parts\/[^/]+$/.test(propsFile) ? dirname(dirname(dirname(propsFile))) : '';
  const serve = process.env.GL_FARM_SERVE || fromPath || (props.slug ? join(RUNS, 'biz', props.slug) : dirname(propsFile));
  const ins = new Set<string>(propsFile ? [propsFile] : []);
  const walk = (v: any) => { if (typeof v === 'string') { const s = v.startsWith('/__abs/') ? v.slice(6) : v; if (s.length < 400 && !/^https?:|^data:|^#/.test(s)) { const p = isAbsolute(s) ? s : join(serve, s); if (/\.[a-z0-9]{2,5}$/i.test(s) && isFile(p) && statSync(p).isFile()) ins.add(p); } } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(props);
  const conc = args.find((a) => a.startsWith('--concurrency=')); const n = conc ? +conc.split('=')[1] : 4;
  const remote = () => 'bun ' + RHOME + '/rrender.ts ' + q(serve) + ' ' + q(RUNS) + ' ' + args.map(q).join(' ');
  return { kind: 'remotion', ins: [...ins], outs: out ? [out] : [], cmd: [], cores: cores || n + 2, cwd: proj, prep: (m) => prepRemotion(m, bundle, proj), remote };
}

// ---------- blender / ffmpeg ----------
function blenderJob(p: ReturnType<typeof parse>, gpu = false): Job {
  const a = [...p.cmd]; const ins = new Set(p.ins), outs = new Set(p.outs);
  let t = 0; const ti = a.findIndex((x) => x === '-t' || x === '--threads'); if (ti >= 0) t = +a[ti + 1]; else { t = p.cores || (gpu ? 4 : 8); a.unshift('-t', String(t)); }
  const dd = a.indexOf('--');
  a.forEach((x, i) => {
    const before = dd < 0 || i < dd;
    if (!before && /^--(out|output|outdir|out-dir)$/.test(a[i - 1] ?? '')) { const o = abs(x); outs.add(o.endsWith('/') ? o : (/\.[a-z0-9]{2,5}$/i.test(o) ? o : o + '/')); if (isFile(o) && statSync(o).isDirectory()) ins.add(o + '/'); return; }
    if ((a[i - 1] === '-o' || a[i - 1] === '--render-output') && before) { const o = abs(x.replace(/^\/\//, '')); outs.add(o.includes('#') || o.endsWith('/') ? dirname(o) + '/' : dirname(o) + '/'); return; }
    if (x.startsWith('-')) return; const pth = abs(x); if (isFile(pth) && x.includes('/') || /\.(blend|py|json)$/.test(x) && isFile(pth)) { ins.add(statSync(pth).isDirectory() ? pth + '/' : pth); if (/\.py$/.test(x)) ins.add(dirname(pth) + '/'); }
  });
  if (gpu) {
    // GPU: factory/farm/gpu.py goes in as the first -P (right after -b, or first when there is no -b): it picks OptiX (else CUDA) and forces
    // scene.cycles.device = GPU in persistent render handlers, so the scene script stays as it is; EEVEE scenes are untouched
    const gp = join(REPO, 'factory/farm/gpu.py'); ins.add(gp);
    const bi = a.findIndex((x, i) => (x === '-b' || x === '--background') && (dd < 0 || i < dd));
    a.splice(bi >= 0 ? bi + 1 : 0, 0, '-P', gp);
  }
  return { kind: gpu ? 'blender-gpu' : 'blender', ins: [...ins], outs: [...outs], cmd: [RHOME + '/blender/blender', ...a], cores: p.cores || t, cwd: p.cwd, gpu };
}
function ffmpegJob(p: ReturnType<typeof parse>): Job {
  const a = p.cmd; const ins = new Set(p.ins), outs = new Set(p.outs);
  a.forEach((x, i) => { if (a[i - 1] !== '-i') return; const p = abs(x); if (isFile(p)) ins.add(statSync(p).isDirectory() ? p + '/' : p); else if (/%\d*d|\*/.test(basename(p)) && isFile(dirname(p))) ins.add(dirname(p) + '/'); });
  const last = a[a.length - 1]; if (last && !last.startsWith('-') && !/^(pipe:|\/dev\/null$)/.test(last) && a[a.length - 2] !== '-i' && !outs.size) outs.add(abs(last));
  return { kind: 'ffmpeg', ins: [...ins], outs: [...outs], cmd: ['ffmpeg', ...a], cores: p.cores || 8, cwd: p.cwd };
}

// ---------- setup ----------
const APT = 'libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2t64 libpango-1.0-0 libcairo2 libdbus-1-3 libexpat1 libxshmfence1 libx11-xcb1 libxi6 libxxf86vm1 libxrender1 libgl1 libegl1 libsm6 libice6 libxext6 libxtst6 libglu1-mesa fonts-dejavu-core fonts-liberation fonts-noto-core fonts-noto-color-emoji fontconfig rsync ffmpeg';
async function setup(m: Mach) {
  const t0 = Date.now(); const log: string[] = [];
  const step = async (name: string, f: () => Promise<any>) => { const t = Date.now(); try { await f(); log.push(name + ' ' + ((Date.now() - t) / 1000).toFixed(1) + 's'); } catch (e: any) { log.push(name + ' FAILED ' + String(e?.message ?? e).slice(0, 300)); } };
  await step('dirs', async () => { const r = await ssh(m, 'mkdir -p ' + RHOME + '/bin ' + RHOME + '/cache ' + RHOME + '/home'); if (r.code) throw new Error(r.out); });
  await step('apt', async () => {
    const r = await ssh(m, 'dpkg -s ' + APT.split(' ').join(' ') + ' >/dev/null 2>&1 && echo HAVE || (export DEBIAN_FRONTEND=noninteractive; nice -n 10 apt-get -o DPkg::Lock::Timeout=300 install -y -q --no-install-recommends ' + APT + ' >' + RHOME + '/apt.log 2>&1 || (apt-get -o DPkg::Lock::Timeout=300 update -q >>' + RHOME + '/apt.log 2>&1 && nice -n 10 apt-get -o DPkg::Lock::Timeout=300 install -y -q --no-install-recommends ' + APT + ' >>' + RHOME + '/apt.log 2>&1) && echo INSTALLED || (tail -5 ' + RHOME + '/apt.log; exit 1))');
    if (r.code) throw new Error(r.out.slice(-300));
  });
  await step('node+bun', async () => { const r = await run(['rsync', '-a', '-e', RSH, '/usr/bin/node', '/usr/local/bin/bun', 'root@' + m.ip + ':' + RHOME + '/bin/']); if (r.code) throw new Error(r.out); });
  await step('blender', async () => { const r = await run(['rsync', '-a', '--delete', '-e', RSH, process.env.HOME + '/.local/opt/blender-5.2.3-linux-x64/', 'root@' + m.ip + ':' + RHOME + '/blender/']); if (r.code) throw new Error(r.out.slice(-300)); });
  await step('farm scripts', async () => { const r = await run(['rsync', '-a', '-e', RSH, join(import.meta.dir, 'farm/rrender.ts'), 'root@' + m.ip + ':' + RHOME + '/']); if (r.code) throw new Error(r.out); });
  await step('remotion node_modules + bundle', async () => { const b = readdirSync(join(RUNS, 'prod/editor')).filter((d) => d.startsWith('bundle-') && existsSync(join(RUNS, 'prod/editor', d, 'index.html'))).map((d) => join(RUNS, 'prod/editor', d)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]; await prepRemotion(m, b ?? '/nonexistent'); });
  const v = await ssh(m, ENV + 'node --version; bun --version; ffmpeg -version | head -1; ' + RHOME + '/blender/blender --version 2>/dev/null | head -1; ldd ' + q(join(EDITOR, 'node_modules/.remotion/chrome-headless-shell/linux64/chrome-headless-shell-linux64/chrome-headless-shell')) + ' | grep -c "not found"; df -h / | tail -1; du -sh ' + RHOME + ' ' + EDITOR + ' 2>/dev/null');
  return { machine: m.name, seconds: +((Date.now() - t0) / 1000).toFixed(1), steps: log, check: v.out.trim().split('\n') };
}

// GPU render machine: only what Blender needs (no editor, node or Chrome)
const APT_GPU = 'libxi6 libxxf86vm1 libxrender1 libgl1 libegl1 libsm6 libice6 libxext6 libxkbcommon0 libxfixes3 libx11-6 libglu1-mesa libxrandr2 libxinerama1 libxcursor1 libwayland-client0 libdbus-1-3 fonts-dejavu-core fonts-liberation fonts-noto-core fontconfig rsync';
async function setupGpu(m: Mach) {
  const t0 = Date.now();
  const a = await ssh(m, 'mkdir -p ' + RHOME + '/bin ' + RHOME + '/home && (dpkg -s ' + APT_GPU + ' >/dev/null 2>&1 || (export DEBIAN_FRONTEND=noninteractive; apt-get -o DPkg::Lock::Timeout=300 install -y -q --no-install-recommends ' + APT_GPU + ' >' + RHOME + '/apt.log 2>&1 || (apt-get update -q >>' + RHOME + '/apt.log 2>&1 && apt-get -o DPkg::Lock::Timeout=300 install -y -q --no-install-recommends ' + APT_GPU + ' >>' + RHOME + '/apt.log 2>&1)))');
  const b = await run(['rsync', '-a', '--delete', '-e', RSH, process.env.HOME + '/.local/opt/blender-5.2.3-linux-x64/', 'root@' + m.ip + ':' + RHOME + '/blender/']);
  const v = await ssh(m, RHOME + '/blender/blender --version 2>/dev/null | head -1; nvidia-smi --query-gpu=name,memory.total --format=csv,noheader');
  return { machine: m.name, gpu: true, seconds: +((Date.now() - t0) / 1000).toFixed(1), apt: a.code, blender_rsync: b.code, check: v.out.trim().split('\n') };
}

// ---------- main ----------
const [sub, ...rest] = process.argv.slice(2);
if (sub === 'setup') {
  const ms = machines().filter((m) => !rest[0] || m.name === rest[0]); const gs = gpuMachines().filter((m) => !rest[0] || m.name === rest[0]);
  const res = await Promise.all([...ms.map(setup), ...gs.map(setupGpu)]); console.log(JSON.stringify(res, null, 1));
} else if (sub === 'status') {
  const ms = machines(); const ld = await loads(ms); const sl = slots();
  const gs = gpuMachines(); const up = await gpuUp(gs);
  console.log(JSON.stringify([...ms.map((m) => ({ machine: m.name, cores: m.cores, load1: ld[m.name], farm_jobs: sl.filter((s) => s.machine === m.name).length, farm_cores: sl.filter((s) => s.machine === m.name).reduce((a, s) => a + s.cores, 0) })),
    ...gs.map((m) => ({ machine: m.name, gpu: true, up: up[m.name], gpu_jobs: sl.filter((s) => s.machine === m.name).length, gpu_slots: GPU_SLOTS }))], null, 1));
} else if (sub === 'ad') {
  // bun factory/farm.ts ad SLUG [--draft] [--chunks=N] [--concurrency=N]: the editor's render with every Remotion chunk on the farm.
  // Same plan, same bundle, same props, same remotion argv as editor/lib/core.ts renderChunk; plan and join (light ffmpeg) stay on the box.
  const slug = rest.find((a) => !a.startsWith('--')); if (!slug) { console.error('usage: farm ad SLUG [--draft] [--chunks=N]'); process.exit(2); }
  const draft = rest.includes('--draft'); const kv = (k: string) => rest.find((a) => a.startsWith('--' + k + '='))?.split('=')[1];
  const chunks = kv('chunks') || process.env.GL_FARM_CHUNKS || '12'; const conc = +(kv('concurrency') || process.env.GL_CONCURRENCY || 4);
  const t0 = Date.now(); const ed = (a: string[]) => runEnv(['bun', 'editor/cli.ts', ...a], { GL_FARM: '1' }).then((r) => { if (r.code) throw new Error('editor ' + a[0] + ': ' + r.out.slice(-600)); return r.out; });
  const planOut = await ed(['plan', slug, ...(draft ? ['--draft'] : []), '--chunks=' + chunks]).catch((e) => { console.error(String(e.message)); process.exit(1); });
  const plan = JSON.parse(planOut!.slice(planOut!.indexOf('{'), planOut!.lastIndexOf('}') + 1));
  const bundle = readdirSync(join(RUNS, 'prod/editor')).filter((d) => d.startsWith('bundle-') && existsSync(join(RUNS, 'prod/editor', d, 'index.html'))).map((d) => join(RUNS, 'prod/editor', d)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const bundleNow = (await ed(['bundle'])).match(/"bundle":\s*"([^"]+)"/)?.[1] ?? bundle;
  const film = join(RUNS, 'biz', slug, 'film'); const tp = Date.now();
  rmSync(join(film, 'parts'), { recursive: true, force: true }); mkdirSync(join(film, 'parts'), { recursive: true });
  const codes = await Promise.all(plan.chunks.map(async (c: any) => {
    const props = { ...JSON.parse(readFileSync(join(film, 'props.json'), 'utf8')), base: 'http://farm' };
    const pf = join(film, 'parts', 'props-' + c.id + '.json'); writeFileSync(pf, JSON.stringify(props));
    const a = ['render', bundleNow, 'Ad', c.out, '--props=' + pf, '--frames=' + c.from + '-' + c.to, '--concurrency=' + conc, '--muted', '--codec=h264', '--pixel-format=yuv420p', '--image-format=jpeg', ...(draft ? ['--scale=0.5', '--crf=27', '--jpeg-quality=72'] : ['--crf=17', '--jpeg-quality=93']), '--x264-preset=veryfast', '--log=error', '--overwrite'];
    const p = Bun.spawn(['bun', import.meta.path, 'remotion', '--', ...a], { stdout: 'pipe', stderr: 'inherit' }); const o = await new Response(p.stdout).text(); const code = await p.exited;
    const line = o.split('\n').find((l) => l.startsWith('FARM ')); return { id: c.id, code, farm: line ? JSON.parse(line.slice(5)) : null };
  }));
  const tc = Date.now();
  if (codes.some((c) => c.code)) { console.log('FARM ' + JSON.stringify({ kind: 'ad', slug, code: 1, chunks: codes })); process.exit(1); }
  const j = await ed(['join', slug, ...(draft ? ['--draft'] : [])]).catch((e) => { console.error(String(e.message)); process.exit(1); });
  const per: Record<string, number> = {}; for (const c of codes) per[c.farm.machine] = (per[c.farm.machine] || 0) + 1;
  const res = { kind: 'ad', slug, code: 0, seconds: +((Date.now() - t0) / 1000).toFixed(2), plan_seconds: +((tp - t0) / 1000).toFixed(2), chunks_seconds: +((tc - tp) / 1000).toFixed(2), join_seconds: +((Date.now() - tc) / 1000).toFixed(2), chunks: codes.length, machines: per, transfer_seconds_max: Math.max(...codes.map((c) => c.farm.transfer_seconds)), final: join(RUNS, 'biz', slug, 'final.mp4') };
  writeFileSync(join(film, 'farm.json'), JSON.stringify({ ...res, parts: codes }, null, 1));
  console.log('FARM ' + JSON.stringify(res));
} else if (sub === 'exec' || sub === 'blender' || sub === 'ffmpeg' || sub === 'remotion') {
  const p = parse(rest); if (!p.cmd.length) { console.error('usage: farm ' + sub + ' [--in P]... [--out P]... [--cores N] -- CMD...'); process.exit(2); }
  if (sub === 'blender' && (p.gpu || process.env.GL_FARM_BLENDER_GPU === '1')) {
    // GPU machine first (OptiX/CUDA); when no GPU machine is up (or ssh fails there twice) the same job runs on the CPU farm
    const code = await runJob(blenderJob(p, true));
    if (code !== 254) process.exit(code);
    console.error('farm: GPU route unavailable, rendering on the CPU farm');
    process.exit(await runJob(blenderJob(p, false)));
  }
  const job = sub === 'exec' ? { kind: 'exec', ins: p.ins, outs: p.outs, cmd: p.cmd, cores: p.cores || 4, cwd: p.cwd } : sub === 'blender' ? blenderJob(p) : sub === 'ffmpeg' ? ffmpegJob(p) : remotionJob(p.cmd, p.cores, p.project ? abs(p.project) : EDITOR);
  if (sub === 'remotion') { job.ins.push(...p.ins); job.outs.push(...p.outs); }
  process.exit(await runJob(job));
} else { console.error('usage: bun factory/farm.ts setup|status|exec|remotion|blender|ffmpeg ...'); process.exit(2); }
