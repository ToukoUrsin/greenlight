// gl review: a 1 fps contact sheet (every second of the film, so a 1 s empty card or a black tail shows) and ffmpeg blackdetect.
// Box ffmpeg first at nice 10 (a 15 s 1080x1920 film decodes in a few seconds); farm ffmpeg when the box refuses.
import { join } from 'path';
import { RUNS, REPO, mkdirp, nonEmpty, writeJSON, nowIso } from './common.ts';

export interface Review { slug: string; file: string; duration_s: number; sheet?: string; black: { start: number; end: number; dur: number }[]; at: string; note?: string }

async function sh(cmd: string[], timeoutMs = 120_000) {
  const p = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
  const t = setTimeout(() => p.kill(), timeoutMs);
  const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]); clearTimeout(t);
  return { code, out: o, err: e };
}
export async function reviewFilm(slug: string, src: string): Promise<Review> {
  const outDir = mkdirp(join(RUNS, 'review', 'pipeline'));
  const sheet = join(outDir, slug + '.jpg');
  const dur = Number((await sh(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src])).out.trim()) || 15;
  const cols = 8, rows = Math.ceil(dur / cols);
  const vf = `fps=1,scale=216:384,drawtext=text='%{eif\\:t\\:d}s':x=6:y=6:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.5,tile=${cols}x${rows}`;
  const local = await sh(['nice', '-n', '10', 'ffmpeg', '-y', '-v', 'error', '-i', src, '-vf', vf, '-frames:v', '1', sheet]);
  let note: string | undefined;
  if (local.code !== 0 || !nonEmpty(sheet)) {
    const f = await sh(['bun', join(REPO, 'factory/farm.ts'), 'ffmpeg', '--', '-y', '-v', 'error', '-i', src, '-vf', vf, '-frames:v', '1', sheet], 300_000);
    note = f.code === 0 ? 'sheet on the farm' : 'sheet failed: ' + (local.err || f.err).slice(-200);
  }
  // black: any stretch >= 0.2 s after the first 0.2 s, picture mostly black (pix_th 0.10, 98 % of pixels)
  const bd = await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'info', '-i', src, '-vf', 'blackdetect=d=0.2:pix_th=0.10:pic_th=0.98', '-an', '-f', 'null', '-']);
  const black = [...(bd.err + bd.out).matchAll(/black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)/g)]
    .map(m => ({ start: +m[1], end: +m[2], dur: +m[3] })).filter(b => b.end > 0.2);
  const r: Review = { slug, file: src, duration_s: Math.round(dur * 100) / 100, sheet: nonEmpty(sheet) ? sheet : undefined, black, at: nowIso(), note };
  writeJSON(join(outDir, slug + '.review.json'), r);
  return r;
}
