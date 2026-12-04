#!/usr/bin/env bun
// Off-box half of pipeline/night-publish.ts: cuts the owner-facing previews and posters of one film. Runs on the Verda CPU farm
// (bun factory/farm.ts exec), never on the box. The recipe is web/tools/sync.ts studioPreviews() and thumbs() word for word, so that
// sync.ts finds its files already made and only uploads them:
//   preview.mp4 / preview-16x9.mp4   the clean film scaled to 720x1280 / 1280x720 under the web lane's "TOMORROWS STUDIO PREVIEW" watermark
//   poster.jpg / poster-16x9.jpg     a frame of that watermarked preview at the film's most picture-like moment (web/tools/look.ts)
//   look.json                        picture share and poster moments
//   thumbs                           small copies of the logo and first photos (RUNS/web/thumbs/<slug>/)
//   bun pipeline/night-publish-cut.ts JOB.json
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { look } from '../web/tools/look.ts';
type Job = { slug: string; previews: { src: string; wm: string; w: number; h: number; dst: string; poster: string; key: 'v' | 'w' }[]; look: string; thumbs: { src: string; dst: string; logo: boolean }[] };
const job: Job = JSON.parse(readFileSync(process.argv[2], 'utf8'));
async function run(cmd: string[]) { const p = Bun.spawn(cmd, { stdout: 'ignore', stderr: 'pipe' }); const code = await p.exited; if (code !== 0) throw new Error(cmd[0] + ' ' + (await new Response(p.stderr).text()).slice(-300)); }
let lk: any = {}; try { lk = JSON.parse(readFileSync(job.look, 'utf8')); } catch {}
for (const pv of job.previews) {
  mkdirSync(dirname(pv.dst), { recursive: true });
  const tmp = pv.dst.replace(/\.mp4$/, '.tmp.mp4');
  await run(['ffmpeg', '-v', 'error', '-y', '-threads', '4', '-i', pv.src, '-i', pv.wm, '-filter_complex', '[0:v]scale=' + pv.w + ':' + pv.h + ':flags=lanczos,setsar=1[v];[v][1:v]overlay=0:0,format=yuv420p[o]', '-map', '[o]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-threads', '4', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', tmp]);
  renameSync(tmp, pv.dst);
  const l = await look(pv.src); lk[pv.key] = { picture_share: l.picture_share, poster_t: l.poster_t, duration: l.duration };
  await run(['ffmpeg', '-v', 'error', '-y', '-ss', String(l.poster_t), '-i', pv.dst, '-frames:v', '1', '-q:v', '3', pv.poster]);
}
if (job.previews.length) { lk.picture_share = lk.v?.picture_share ?? lk.w?.picture_share; lk.poster_t = lk.v?.poster_t; lk.at = new Date().toISOString(); writeFileSync(job.look, JSON.stringify(lk)); }
let thumbs = 0;
for (const t of job.thumbs) {
  if (!existsSync(t.src)) continue; mkdirSync(dirname(t.dst), { recursive: true });
  try { await run(['ffmpeg', '-v', 'error', '-y', '-i', t.src, '-vf', 'scale=' + (t.logo ? 320 : 640) + ':-2', ...(t.logo ? [] : ['-q:v', '4']), '-frames:v', '1', t.dst]); thumbs++; } catch {}
}
console.log(JSON.stringify({ slug: job.slug, previews: job.previews.map(p => p.key), look: lk, thumbs }));
