// Round step (b): the stand-in score. Claude (vision, Claude gateway) looks at 6 frames sampled evenly from each clip next to the
// real product photo the clip started from, and scores three things 0 to 10 with a one-line reason each:
//   fidelity  the product keeps its exact shape, proportions, colours and label through the clip
//   motion    there is motion, and it is physically plausible (no morphing, melting, flicker, floating)
//   ad        it looks like a shot from a paid ad for a small consumer brand (light, composition, polish)
// The judge never sees which model or LoRA made a clip (v0 and v1 evaluation clips are judged by the same blind call).
// THIS IS NOT SALES DATA. It stands in for it in round 1; learn/select.ts --score events is the real thing.
//
//   hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun learn/judge.ts --dir RUNS/learn/round1/cand --jobs RUNS/learn/round1/jobs.jsonl --out RUNS/learn/round1/scores.jsonl
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { appendJsonl, arg, claude, imageBlock, parseJson, pool, readJsonl, sh, tokens } from './lib.ts';

export const JUDGE_MODEL = 'claude-opus-5-5';
export const JUDGE_VERSION = 'judge-v1 (fixed before any training; not changed after seeing v1)';
const SYSTEM = `You are a strict commercial director reviewing 3 second vertical shots for paid social ads for small consumer brands (coffee, bakery, brewery, ceramics, skincare, food, accessories).
You get the reference still (the real product photo the shot started from) and 6 frames sampled evenly from the shot, in order.
Score each 0 to 10, integers. Be harsh: 5 is mediocre, 8 is something you would put in a paid ad, 10 is rare.
- fidelity: the product keeps its exact shape, proportions, colours and label versus the reference in every frame. Any warping, changed label, invented text or extra product parts is 4 or lower.
- motion: there is visible, purposeful motion across the frames and it is physically plausible. A frozen clip is 3 or lower. Morphing, melting, flicker or floating objects is 4 or lower.
- ad: it looks like a shot from a paid ad: light, composition, depth, polish. A plain snapshot that happens to move is 5 or lower.
Every reason is one short line, at most 16 words.
Return JSON only, no code fence: {"fidelity": n, "fidelity_reason": "...", "motion": n, "motion_reason": "...", "ad": n, "ad_reason": "...", "reason": "<one line overall>"}`;

export async function frames(clip: string, dir: string, n = 6, h = 640): Promise<string[]> {
  mkdirSync(dir, { recursive: true });
  const id = clip.split('/').pop()!.replace(/\.mp4$/, '');
  const out = Array.from({ length: n }, (_, i) => `${dir}/${id}_${i + 1}.jpg`);
  if (out.every((f) => existsSync(f))) return out;
  const total = Number((await sh(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', clip])).trim()) || 73;
  const idx = Array.from({ length: n }, (_, i) => Math.round((i * (total - 1)) / (n - 1)));
  await sh(['ffmpeg', '-v', 'error', '-y', '-i', clip, '-vf', `select='${idx.map((k) => `eq(n\\,${k})`).join('+')}',scale=-2:${h}`, '-vsync', '0', '-q:v', '3', `${dir}/${id}_%d.jpg`]);
  return out;
}

export type Score = { id: string; clip: string; fidelity: number; motion: number; ad: number; total: number; reason: string; fidelity_reason?: string; motion_reason?: string; ad_reason?: string; judge: string; scored_by: 'judge-standin'; photo?: string; motion_type?: string; segment?: string; prompt?: string };

export async function judgeClip(clip: string, ref: string | undefined, fdir: string): Promise<Omit<Score, 'id' | 'clip'>> {
  const fr = await frames(clip, fdir);
  const content: any[] = [];
  if (ref && existsSync(ref)) {
    const small = `${fdir}/${clip.split('/').pop()!.replace(/\.mp4$/, '')}_ref.jpg`;
    if (!existsSync(small)) await sh(['ffmpeg', '-v', 'error', '-y', '-i', ref, '-vf', 'scale=-2:640', '-q:v', '3', small]);
    content.push({ type: 'text', text: 'Reference still:' }, imageBlock(small));
  }
  content.push({ type: 'text', text: 'Frames 1 to 6 of the shot:' }, ...fr.map(imageBlock), { type: 'text', text: 'Score it. JSON only.' });
  const j = parseJson(await claude(content, { system: SYSTEM, model: JUDGE_MODEL, max_tokens: 1000 }));
  const c = (x: any) => Math.max(0, Math.min(10, Math.round(Number(x))));
  const s = { fidelity: c(j.fidelity), motion: c(j.motion), ad: c(j.ad) };
  return { ...s, total: Math.round(((s.fidelity + s.motion + s.ad) / 3) * 100) / 100, reason: String(j.reason ?? ''), fidelity_reason: j.fidelity_reason, motion_reason: j.motion_reason, ad_reason: j.ad_reason, judge: JUDGE_MODEL, scored_by: 'judge-standin' };
}

if (import.meta.main) {
  const dir = arg('dir')!, out = arg('out')!;
  const jobs = new Map(readJsonl(arg('jobs', '')!).map((j: any) => [j.id, j]));
  const have = new Set(readJsonl<Score>(out).map((s) => s.id));
  const clips = readdirSync(dir).filter((f) => f.endsWith('.mp4') && !f.includes('.tmp.')).sort().filter((f) => !have.has(f.replace(/\.mp4$/, '')));
  let done = 0;
  await pool(clips, Number(arg('concurrency', '8')), async (f) => {
    const id = f.replace(/\.mp4$/, ''), job: any = jobs.get(id) ?? {};
    try {
      const s = await judgeClip(`${dir}/${f}`, `${dir}/_first/${id}.jpg`, `${dir}/_frames`);
      appendJsonl(out, { id, clip: `${dir}/${f}`, ...s, photo: job.photo, motion_type: job.motion, segment: job.segment, prompt: job.prompt });
      done++;
    } catch (e) { console.error('judge failed', id, String(e).slice(0, 200)); }
  });
  const all = readJsonl<Score>(out);
  const mean = (k: 'fidelity' | 'motion' | 'ad' | 'total') => Math.round((all.reduce((a, s) => a + s[k], 0) / Math.max(1, all.length)) * 100) / 100;
  console.log(JSON.stringify({ judged_now: done, total: all.length, mean: { fidelity: mean('fidelity'), motion: mean('motion'), ad: mean('ad'), total: mean('total') }, tokens }));
}
