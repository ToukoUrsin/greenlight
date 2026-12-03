#!/usr/bin/env bun
// 4K versions of the finished ads, upscaled on a Verda NVIDIA GPU (Real-ESRGAN x2 through gpu/ltx/upscale.py, NVENC encode).
//   bun factory/upscale4k.ts                         every RUNS/biz/<slug>/final.mp4 -> RUNS/upscale4k/<slug>.mp4
//   bun factory/upscale4k.ts --slugs a,b,c           only these
//   bun factory/upscale4k.ts --machine arctic-ltx2   which GPU (default arctic-ltx1, a name from RUNS/gpu/machines.json)
//   bun factory/upscale4k.ts --upscaler realesr-fast faster, a little more plastic (default realesrgan; lanczos = plain scale)
//   bun factory/upscale4k.ts --machine x.x.x.x       a machine by IP (one not in machines.json, e.g. arctic-4k on account 2)
//   bun factory/upscale4k.ts --gpus 4                split the files over that many GPUs on the machine (default 1)
// Also the wide cut: RUNS/biz/<slug>/final-16x9.mp4 -> RUNS/upscale4k/<slug>-16x9.mp4 (3840x2160) when it exists.
// _editor-* slugs are never upscaled; a final written in the last 30 s is left for the next run.
// Each cut comes from the newer of RUNS/biz/<slug>/<cut> and RUNS/biz/<slug>/studio/out/<cut>: V2 revisions write
// studio/out/ and copy only the tall final up, so the fresh wide cut can be in studio/out/ alone.
// 1080x1920 -> 2160x3840, 1920x1080 -> 3840x2160, audio kept. Re-runs only redo ads whose final.mp4 changed.
// Source is the clean final.mp4 (1080x1920), never the 540x960 Times Square copies: x2 from 1080p, not x4 from 540p.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';

const RUNS = '/bulk3/runs/arctichack';
const REPO = join(dirname(import.meta.path), '..');
const KEY = process.env.HOME + '/.ssh/verda_render_20260922';
const arg = (n: string) => { const i = process.argv.indexOf('--' + n); return i < 0 ? '' : process.argv[i + 1] || ''; };
const MACHINE = arg('machine') || 'arctic-ltx1';
const UPSCALER = arg('upscaler') || 'realesrgan';
const OUT = join(RUNS, 'upscale4k');
const STAGE = join(RUNS, 'upscale4k', '.in');
const R = '/workspace/up4k';

const GPUS = Math.max(1, parseInt(arg('gpus') || '1', 10) || 1);
const ms = JSON.parse(readFileSync(join(RUNS, 'gpu/machines.json'), 'utf8')) as { name: string; ip: string }[];
const m = /^\d+\.\d+\.\d+\.\d+$/.test(MACHINE) ? { name: MACHINE, ip: MACHINE } : ms.find((x) => x.name === MACHINE);
if (!m?.ip) { console.error(`no machine ${MACHINE} with an ip in RUNS/gpu/machines.json (have: ${ms.map((x) => x.name).join(', ')})`); process.exit(1); }

const SSHO = ['-i', KEY, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15'];
const RSH = 'ssh ' + SSHO.join(' ');
const run = (cmd: string[]) => { const p = Bun.spawnSync(cmd, { stdout: 'inherit', stderr: 'inherit' }); if (p.exitCode !== 0) { console.error('failed:', cmd.slice(0, 3).join(' ')); process.exit(1); } };

// sources: symlinks <slug>.mp4 -> RUNS/biz/<slug>/final.mp4, so rsync ships them under the slug name
const want = arg('slugs') ? arg('slugs').split(',').map((s) => s.trim()).filter(Boolean) : readdirSync(join(RUNS, 'biz'));
rmSync(STAGE, { recursive: true, force: true }); mkdirSync(STAGE, { recursive: true }); mkdirSync(OUT, { recursive: true });
const slugs: string[] = []; // output names: <slug> (tall) and <slug>-16x9 (wide)
for (let g = 0; g < GPUS; g++) mkdirSync(join(STAGE, 'g' + g), { recursive: true });
for (const s of want) {
  if (s.startsWith('_editor-')) continue;
  const f = join(RUNS, 'biz', s, 'final.mp4');
  if (!existsSync(f)) { if (arg('slugs')) console.error(`skip ${s}: no final.mp4`); continue; }
  const newest = (cut: string) => [join(RUNS, 'biz', s, cut), join(RUNS, 'biz', s, 'studio', 'out', cut)].filter((p) => existsSync(p)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] || '';
  for (const [name, src] of [[s, newest('final.mp4')], [s + '-16x9', newest('final-16x9.mp4')]]) {
    if (!src || !existsSync(src)) continue;
    if (Date.now() - statSync(src).mtimeMs < 30_000) { console.error(`skip ${name}: written in the last 30 s`); continue; }
    const o = join(OUT, name + '.mp4');
    if (existsSync(o) && statSync(o).mtimeMs > statSync(src).mtimeMs) continue;
    symlinkSync(src, join(STAGE, 'g' + (slugs.length % GPUS), name + '.mp4')); slugs.push(name);
  }
}
if (!slugs.length) { console.log('nothing to do: every final.mp4 already has a newer 4K file in', OUT); process.exit(0); }
console.log(`${slugs.length} ads -> ${MACHINE} (${m.ip}), upscaler ${UPSCALER}`);

const t0 = Date.now();
run(['ssh', ...SSHO, 'root@' + m.ip, `mkdir -p ${R}/in ${R}/out /workspace/gl-ltx && rm -rf ${R}/in/*`]);
run(['rsync', '-a', '-e', RSH, join(REPO, 'gpu/ltx/upscale.py'), join(REPO, 'gpu/ltx/upscale_batch.py'), `root@${m.ip}:/workspace/gl-ltx/`]);
run(['rsync', '-aL', '--info=progress2', '-e', RSH, STAGE + '/', `root@${m.ip}:${R}/in/`]);
const jobs = Array.from({ length: GPUS }, (_, g) => `CUDA_VISIBLE_DEVICES=${g} /workspace/src/LTX-2/.venv/bin/python upscale_batch.py ${R}/in/g${g} ${R}/out ${UPSCALER} & `).join('');
run(['ssh', ...SSHO, 'root@' + m.ip, `cd /workspace/gl-ltx && fail=0; ${jobs}for p in $(jobs -p); do wait $p || fail=1; done; exit $fail`]);
run(['rsync', '-a', '--info=progress2', '-e', RSH, ...slugs.map((s) => `root@${m.ip}:${R}/out/${s}.mp4`), OUT + '/']);
rmSync(STAGE, { recursive: true, force: true });
console.log(`done: ${slugs.length} 4K ads in ${OUT} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
