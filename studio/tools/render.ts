#!/usr/bin/env bun
// Studio film render on the farm: bundle once, split into chunks, render every chunk on the farm, join with the mix.
//   bun studio/tools/render.ts FILM_DIR OUT.mp4 [--audio FILE] [--chunks 12] [--comp Film] [--frames N] [--draft] [--box] [-- extra remotion render flags]
// FILM_DIR = WORK/film (the scaffold project). --audio = the mix to mux (default FILM_DIR/public/mix.wav when it exists; --audio none for silent).
// Chunk fails four times on the farm -> that chunk renders on the box behind a global two-slot lock (cores 56-71, nice 15, concurrency 2). --box = everything on the box (only for a farm outage).
// Last stdout line: RENDER {"out","frames","seconds","bundle_seconds","chunks_seconds","join_seconds","machines","box_chunks"}
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';

const REPO = resolve(import.meta.dir, '../..');
const SCAFFOLD = join(REPO, 'studio/scaffold');
const argv = process.argv.slice(2); const dd = argv.indexOf('--');
const head = dd < 0 ? argv : argv.slice(0, dd); const extra = dd < 0 ? [] : argv.slice(dd + 1);
const pos: string[] = []; const opt: Record<string, string> = {};
for (let i = 0; i < head.length; i++) { const a = head[i]; if (a.startsWith('--')) { const [k, v] = a.slice(2).split('='); if (v !== undefined) opt[k] = v; else if (['draft', 'box'].includes(k)) opt[k] = '1'; else opt[k] = head[++i]; } else pos.push(a); }
if (pos.length < 2) { console.error('usage: bun studio/tools/render.ts FILM_DIR OUT.mp4 [--audio FILE|none] [--chunks 12] [--comp Film] [--frames N] [--draft] [--box] [-- remotion flags]'); process.exit(2); }
const FILM = resolve(pos[0]); const OUT = resolve(pos[1]);
const worker = process.env.GL_WORKER === '1';   // a film worker machine of the night line (pipeline/night-remote.sh): bundle and chunks render on that machine, never on the farm or the box
const comp = opt.comp || 'Film'; const draft = !!opt.draft; const box = !!opt.box || worker;
const plan = existsSync(join(FILM, 'src/plan.ts')) ? readFileSync(join(FILM, 'src/plan.ts'), 'utf8') : '';
const fps = +(plan.match(/export const FPS\s*=\s*(\d+)/)?.[1] ?? 30);
const frames = +(opt.frames || plan.match(/export const DURATION_FRAMES\s*=\s*(\d+)/)?.[1] || 0);
if (!frames) { console.error('render: cannot read DURATION_FRAMES from src/plan.ts; pass --frames N'); process.exit(2); }
const audio = opt.audio === 'none' ? '' : resolve(opt.audio || join(FILM, 'public/mix.wav'));
const nChunks = Math.max(1, Math.min(+(opt.chunks || 12), Math.ceil(frames / 20)));
const t0 = Date.now();
const sh = async (cmd: string[], env: Record<string, string> = {}, cwd = REPO) => { const p = Bun.spawn(cmd, { cwd, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' }); const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]); return { code, out: o + e }; };
const log = (s: string) => console.error('render: ' + s);

// 1. bundle once per source state (src, public, config); reused while nothing changed
const walk = (d: string, acc: string[] = []) => { if (!existsSync(d)) return acc; for (const f of readdirSync(d)) { const p = join(d, f); const s = statSync(p); if (s.isDirectory()) walk(p, acc); else acc.push(p + ':' + s.size + ':' + s.mtimeMs); } return acc; };
const hash = Bun.hash([...walk(join(FILM, 'src')), ...walk(join(FILM, 'public')), ...['package.json', 'remotion.config.ts'].map((f) => existsSync(join(FILM, f)) ? readFileSync(join(FILM, f), 'utf8') : '')].join('\n')).toString(36);
const BROOT = join(dirname(FILM), '.bundles'); const BUNDLE = join(BROOT, 'bundle-' + hash);
if (!existsSync(join(BUNDLE, 'index.html'))) {
  mkdirSync(BROOT, { recursive: true }); const tmp = BUNDLE + '.tmp' + process.pid; rmSync(tmp, { recursive: true, force: true });
  // bundling is a 30-60 s webpack job: on the farm unless --box; the box only as fallback, niced
  let ok = false;
  if (!box) {
    const r = await sh(['bun', join(REPO, 'factory/farm.ts'), 'exec', '--in', FILM + '/', '--out', tmp + '/', '--cores', '4', '--cwd', FILM, '--', 'node', join(SCAFFOLD, 'node_modules/@remotion/cli/remotion-cli.js'), 'bundle', 'src/index.ts', '--out-dir=' + tmp, '--log=error']);
    ok = r.code === 0 && existsSync(join(tmp, 'index.html')); if (!ok) log('farm bundle failed, bundling on the box: ' + r.out.slice(-300));
  }
  if (!ok) { const r = await sh(['nice', '-n', '10', 'node', join(SCAFFOLD, 'node_modules/@remotion/cli/remotion-cli.js'), 'bundle', 'src/index.ts', '--out-dir=' + tmp, '--log=error'], {}, FILM); if (r.code || !existsSync(join(tmp, 'index.html'))) { console.error(r.out.slice(-1500)); process.exit(1); } }
  rmSync(BUNDLE, { recursive: true, force: true }); renameSync(tmp, BUNDLE);
  // keep the 3 newest bundles
  for (const d of readdirSync(BROOT).filter((d) => d.startsWith('bundle-') && !d.includes('.tmp')).map((d) => join(BROOT, d)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs).slice(3)) rmSync(d, { recursive: true, force: true });
}
const tb = Date.now(); log('bundle ' + BUNDLE + ' (' + ((tb - t0) / 1000).toFixed(1) + ' s)');

// 2. chunks on the farm (two farm attempts, then the box)
const PARTS = join(dirname(OUT), '.parts-' + basename(OUT, '.mp4')); rmSync(PARTS, { recursive: true, force: true }); mkdirSync(PARTS, { recursive: true });
const flags = ['--concurrency=4', '--muted', '--codec=h264', '--pixel-format=yuv420p', '--image-format=jpeg', ...(draft ? ['--scale=0.5', '--crf=26', '--jpeg-quality=80', '--x264-preset=veryfast'] : ['--crf=15', '--jpeg-quality=96', '--x264-preset=medium']), '--log=error', '--overwrite', ...extra];
const per = Math.ceil(frames / nChunks); const chunks = Array.from({ length: nChunks }, (_, i) => ({ i, a: i * per, b: Math.min(frames - 1, (i + 1) * per - 1) })).filter((c) => c.a <= c.b);
const machines: Record<string, number> = {}; let boxChunks = 0;
const res = await Promise.all(chunks.map(async (c) => {
  const out = join(PARTS, 'p' + String(c.i).padStart(3, '0') + '.mp4'); const args = ['render', BUNDLE, comp, out, '--frames=' + c.a + '-' + c.b, ...flags];
  if (!box) for (let k = 0; k < 4; k++) {
    if (k) await new Promise((r) => setTimeout(r, 8000 * k));
    const r = await sh(['bun', join(REPO, 'factory/farm.ts'), 'remotion', '--project', SCAFFOLD, '--', ...args]);
    const line = r.out.split('\n').find((l) => l.startsWith('FARM ')); const f = line ? JSON.parse(line.slice(5)) : null;
    if (r.code === 0 && existsSync(out)) { machines[f?.machine ?? '?'] = (machines[f?.machine ?? '?'] || 0) + 1; return out; }
    log('chunk ' + c.i + ' farm attempt ' + (k + 1) + ' failed: ' + r.out.slice(-400));
  }
  boxChunks++; log('chunk ' + c.i + ' on the box');
  // box fallback must never flood the box (Touko 15:43 EET): two box chunks at a time for ALL films (global locks), 2 tabs, cores 56-71, nice 15
  const r = worker
    ? await sh(['flock', '/tmp/greenlight-boxrender-' + (c.i % Math.max(1, +(process.env.GL_RENDER_LOCAL_SLOTS || 2))) + '.lock', 'nice', '-n', '10', 'node', join(SCAFFOLD, 'node_modules/@remotion/cli/remotion-cli.js'), ...args], {}, SCAFFOLD)   // worker: GL_RENDER_LOCAL_SLOTS chunks at once for all films there, 4 tabs each
    : await sh(['flock', '/tmp/greenlight-boxrender-' + (c.i % 2) + '.lock', 'taskset', '-c', '56-71', 'nice', '-n', '15', 'node', join(SCAFFOLD, 'node_modules/@remotion/cli/remotion-cli.js'), ...args.map((a) => a === '--concurrency=4' ? '--concurrency=2' : a)], {}, SCAFFOLD);
  if (r.code || !existsSync(out)) throw new Error('chunk ' + c.i + ' failed on the box too: ' + r.out.slice(-800));
  return out;
})).catch((e) => { console.error(String(e.message ?? e)); process.exit(1); });
const tc = Date.now();

// 3. join: stream copy of the chunks + the mix (light; runs on the box)
writeFileSync(join(PARTS, 'list.txt'), res.map((p) => "file '" + p + "'").join('\n') + '\n');
const tmpOut = OUT.replace(/\.mp4$/, '') + '.joining.mp4';
const j = await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(PARTS, 'list.txt'), ...(audio && existsSync(audio) ? ['-i', audio, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2'] : ['-map', '0:v']), '-c:v', 'copy', '-t', (frames / fps).toFixed(4), '-movflags', '+faststart', tmpOut]);
if (j.code) { console.error('join failed: ' + j.out.slice(-800)); process.exit(1); }
renameSync(tmpOut, OUT); rmSync(PARTS, { recursive: true, force: true });
const r = { out: OUT, frames, fps, chunks: chunks.length, seconds: +((Date.now() - t0) / 1000).toFixed(1), bundle_seconds: +((tb - t0) / 1000).toFixed(1), chunks_seconds: +((tc - tb) / 1000).toFixed(1), join_seconds: +((Date.now() - tc) / 1000).toFixed(1), machines, box_chunks: boxChunks, audio: audio && existsSync(audio) ? audio : null };
console.log('RENDER ' + JSON.stringify(r));
