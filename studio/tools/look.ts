#!/usr/bin/env bun
// Greenlight studio: look at your own film. Extracts frames and a contact sheet you then open with the Read tool.
//   bun studio/tools/look.ts VIDEO OUTDIR [--n 12]            evenly spaced frames + sheet.jpg (4 columns)
//   bun studio/tools/look.ts VIDEO OUTDIR --at 1.5,3.02,7     exact times (full-size 1080x1920 jpgs), e.g. the frame before and after each cut
//   bun studio/tools/look.ts VIDEO OUTDIR --cuts cuts.json    frames at every cut -1 and +1 frame (cuts.json: {cuts_frames:[...]} or [frames])
//   bun studio/tools/look.ts VIDEO OUTDIR --motion cuts.json  motion check: cuts.jpg (one row per cut: the 6 frames before it and the 6 after, consecutive) and
//                                                             holds.jpg (one row per scene: 6 frames spread over its hold; six identical frames = a frozen shot)
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const a = process.argv.slice(2); const [video, out] = a; const flag = (n: string) => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : undefined; };
if (!video || !out) { console.error('usage: look.ts VIDEO OUTDIR [--n 12 | --at t1,t2 | --cuts cuts.json | --motion cuts.json]'); process.exit(2); }
mkdirSync(out, { recursive: true });
// offbox (3.12.2026 14:10 UTC; Touko: "box should never be slowed down"): the whole look runs on the Verda CPU farm (one job: the video goes there once,
// the frames and sheets come back to OUTDIR, same paths). Stays on the box: --at with up to 4 times (a seek and one frame each), and any look the farm
// fails or does not answer within 150 s (then it runs here as before, through ffgate.sh). GL_OFFBOX=0 forces the box.
if (process.env.GL_LOOK_REMOTE !== '1' && process.env.GL_OFFBOX !== '0') {
  const { existsSync, appendFileSync } = await import('node:fs'); const { resolve } = await import('node:path');
  const FARM = resolve(import.meta.dir, '../../factory/farm.ts'); const few = !!flag('at') && flag('at')!.split(',').length <= 4;
  const { statSync, writeFileSync } = await import('node:fs'); const BRK = '/tmp/greenlight-farm-breaker';   // a farm call without an answer touches it: 120 s of looks on the box
  let open = true; try { open = Date.now() - statSync(BRK).mtimeMs > 120000; } catch {}
  if (!few && open && existsSync(FARM) && existsSync(video)) {
    const t0 = Date.now(); const V = resolve(video), O = resolve(out); const ins = [V, import.meta.path, import.meta.dir + '/ffgate.sh']; const rest = a.slice(2);
    for (const k of ['cuts', 'motion']) { const i = rest.indexOf('--' + k); if (i >= 0 && rest[i + 1] && existsSync(rest[i + 1])) { rest[i + 1] = resolve(rest[i + 1]); ins.push(rest[i + 1]); } }
    const note = (s: string) => { try { appendFileSync('/bulk3/runs/arctichack/offbox/gate.log', new Date().toISOString().slice(11, 19) + ' look ' + s + ' s=' + ((Date.now() - t0) / 1000).toFixed(1) + ' ' + V + '\n'); } catch {} };
    try {
      const p = Bun.spawn(['timeout', '150', 'bun', FARM, 'exec', ...ins.flatMap((i) => ['--in', i]), '--out', O + '/', '--cores', '4', '--', 'env', 'GL_LOOK_REMOTE=1', 'GL_FF_SLOTS=24', 'bun', import.meta.path, V, O, ...rest], { env: { ...process.env, GL_FARM_QUIET: '1' }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
      const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
      if (code === 0 && o.trim().startsWith('{') && o.includes('"files"')) { note('route=farm ' + (e.match(/"machine":"[^"]*"/)?.[0] ?? '')); process.stdout.write(o); process.exit(0); }
      note('route=farm-failed code=' + code + ' ' + e.slice(-200).replace(/\n/g, ' ')); if (code === 124 || code === 254) try { writeFileSync(BRK, ''); } catch {}
    } catch (err: any) { note('route=farm-failed ' + String(err?.message ?? err).slice(0, 200)); }
  }
}
const sh = async (args: string[]) => { const p = Bun.spawn(args[0] === 'ffmpeg' ? [import.meta.dir + '/ffgate.sh', 'ffmpeg', '-threads', '2', '-filter_threads', '2', ...args.slice(1)] : args, { stdout: 'pipe', stderr: 'pipe' }); const o = await new Response(p.stdout).text(); const e = await new Response(p.stderr).text(); if ((await p.exited) !== 0) throw new Error(e.slice(-600)); return o; };
const meta = JSON.parse(await sh(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', video]));
const v = meta.streams.find((s: any) => s.codec_type === 'video'); const au = meta.streams.find((s: any) => s.codec_type === 'audio'); const dur = Number(meta.format.duration);
const info = { video, w: v.width, h: v.height, fps: v.r_frame_rate, duration_s: +dur.toFixed(3), audio: au ? au.codec_name + ' ' + au.sample_rate + ' Hz ' + au.channels + ' ch' : 'NONE' };
let times: number[] = [];
if (flag('at')) times = flag('at')!.split(',').map(Number);
else if (flag('cuts')) { const j = JSON.parse(readFileSync(flag('cuts')!, 'utf8')); const f: number[] = Array.isArray(j) ? j : j.cuts_frames || j.cuts || []; for (const c of f) { times.push((c - 1) / 30, (c + 1) / 30); } }
const files: string[] = [];
if (flag('motion')) {
  const j = JSON.parse(readFileSync(flag('motion')!, 'utf8')); const fps = 30; const total = Math.round(dur * fps);
  const cuts: number[] = (Array.isArray(j) ? j : j.cuts_frames || j.cuts || []).filter((c: number) => c > 0 && c < total - 1);
  const scenes: { id: string; from: number; to: number }[] = Array.isArray(j.scenes) && j.scenes.length ? j.scenes : [0, ...cuts].map((c, i, arr) => ({ id: 's' + (i + 1), from: c, to: arr[i + 1] ?? total }));
  const label = (t: string) => "drawtext=text='" + t.replace(/[':\\]/g, ' ') + "':fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6:x=6:y=6";
  const stack = async (rows: string[], dst: string) => { if (!rows.length) return; if (rows.length === 1) { await sh(['cp', rows[0], dst]); } else await sh(['ffmpeg', '-v', 'error', '-y', ...rows.flatMap((r) => ['-i', r]), '-filter_complex', rows.map((_, i) => '[' + i + ':v]').join('') + 'vstack=inputs=' + rows.length, '-q:v', '3', dst]); files.push(dst); };
  const cutRows: string[] = [];
  for (const c of cuts) { const f = join(out, 'cut_' + String(c).padStart(4, '0') + '.jpg'); const s = Math.max(0, c - 6);
    await sh(['ffmpeg', '-v', 'error', '-y', '-ss', (s / fps).toFixed(4), '-i', video, '-frames:v', '1', '-vf', 'select=lt(n\\,12),scale=180:-2,tile=12x1:padding=4:margin=4:color=0x202020,' + label('cut at frame ' + c + ' (' + (c / fps).toFixed(2) + ' s)  left 6 = before, right 6 = after'), '-q:v', '3', f]); cutRows.push(f); }
  await stack(cutRows, join(out, 'cuts.jpg'));
  const holdRows: string[] = [];
  for (const s of scenes) { const n = Math.max(1, s.to - s.from); const f = join(out, 'hold_' + s.id + '.jpg'); const step = Math.max(1, Math.floor((n - 1) / 5));
    await sh(['ffmpeg', '-v', 'error', '-y', '-ss', (s.from / fps).toFixed(4), '-i', video, '-frames:v', '1', '-vf', 'select=not(mod(n\\,' + step + '))*lt(n\\,' + n + '),scale=240:-2,tile=6x1:padding=4:margin=4:color=0x202020,' + label(s.id + '  frames ' + s.from + ' to ' + s.to + ' (' + (n / fps).toFixed(1) + ' s)'), '-q:v', '3', f]); holdRows.push(f); }
  await stack(holdRows, join(out, 'holds.jpg'));
} else if (times.length) {
  for (const t of times) { const f = join(out, 'f_' + t.toFixed(3).replace('.', '_') + '.jpg'); await sh(['ffmpeg', '-v', 'error', '-y', '-ss', String(Math.max(0, t)), '-i', video, '-frames:v', '1', '-q:v', '3', f]); files.push(f); }
} else {
  const n = Number(flag('n') || 12); const cols = 4; const rows = Math.ceil(n / cols);
  const sheet = join(out, 'sheet.jpg');
  await sh(['ffmpeg', '-v', 'error', '-y', '-i', video, '-vf', 'fps=' + (n / dur).toFixed(5) + ',scale=360:-2,tile=' + cols + 'x' + rows + ':padding=8:margin=8:color=0x202020', '-frames:v', '1', '-q:v', '3', sheet]);
  files.push(sheet);
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) * dur) / n; const f = join(out, 'n_' + String(i + 1).padStart(2, '0') + '_' + t.toFixed(2).replace('.', '_') + 's.jpg'); await sh(['ffmpeg', '-v', 'error', '-y', '-ss', String(t), '-i', video, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', f]); files.push(f); }
}
console.log(JSON.stringify({ ...info, files }, null, 1));
