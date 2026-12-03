// Round step (a): write the generation jobs for the candidate clips and the held-out evaluation clips.
// For every product photo Claude (vision, Claude gateway) describes what is really in the frame and writes one prompt per
// motion type in the LTX prompt style (one flowing paragraph: subject, setting, light, then the motion in order, then
// the camera; small physical motions; never any on-screen text).
//
//   hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun learn/candidates.ts --round round1 [--holdout 4]
//   ... bun learn/candidates.ts --round round2 --eval-from round1 --per-biz 1 --max-photos 32 --motions 2
//       a later round: the SAME held-out inputs and seeds as round1 (so every round is measured on one benchmark),
//       candidates only from real businesses' own product photos, and no photo of a held-out business ever trains.
//
// Photos: RUNS/learn/<round>/photos/*.jpg|png (+ SOURCES.json with licence and source) and, when the hunter lane has
// delivered them, RUNS/biz/*/assets product photos listed in dossier.images (kind 'product').
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LEARN, RUNS, arg, flag, claude, imageBlock, parseJson, pool, sh, tokens, writeJson } from './lib.ts';

export const MOTIONS = {
  'push-in': 'a slow, steady dolly push-in toward the product, shallow depth of field, the product stays centred and rigid',
  orbit: 'a slow lateral arc of the camera around the product (about 15 degrees), parallax between the product and the background, the product itself does not move or deform',
  'light-sweep': 'a locked-off camera; a soft key light sweeps slowly across the product so highlights and reflections travel over its surface; nothing else moves',
  life: 'a locked-off or barely drifting camera and one small physical motion that belongs in this scene (for example steam rising, a drop of condensation running down, a hand placing something beside it, fabric settling, liquid being poured nearby); the product itself keeps its exact shape',
} as const;
export type Motion = keyof typeof MOTIONS;

const SYSTEM = `You write prompts for an image-to-video model (LTX) that animates one real product photo into a 3 second vertical shot for a paid social ad.
Rules: describe only what is visibly in the photo, then the motion. One flowing paragraph per prompt, 60 to 110 words, present tense, concrete nouns, in chronological order: subject and materials, setting, lighting, then the motion, then the camera. Small, physical, plausible motion. The product keeps its exact shape, proportions, colours and label. Never ask for text, captions, logos appearing, morphing, people's faces, or fast action. No brand names. Photographic, commercial look: soft studio or natural light, shallow depth of field, clean grade.`;

type Photo = { id: string; file: string; source: string; segment?: string };

function photos(round: string, perBiz = 3): Photo[] {
  const dir = `${LEARN}/${round}/photos`;
  const out: Photo[] = [];
  if (existsSync(dir)) {
    const src: any[] = existsSync(`${dir}/SOURCES.json`) ? JSON.parse(readFileSync(`${dir}/SOURCES.json`, 'utf8')) : [];
    for (const f of readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort())
      out.push({ id: f.replace(/\.[^.]+$/, ''), file: `${dir}/${f}`, source: src.find((s) => s.file === f)?.page ?? 'unknown' });
  }
  const biz = `${RUNS}/biz`;
  for (const slug of existsSync(biz) ? readdirSync(biz).sort() : []) {
    const dp = `${biz}/${slug}/dossier.json`;
    if (!existsSync(dp) || slug.startsWith('standin') || slug.startsWith('_')) continue;   // stand-ins and lane test bundles are not real businesses
    try {
      const d = JSON.parse(readFileSync(dp, 'utf8'));
      const imgs = (d.images ?? []).filter((i: any) => i.kind === 'product' && Math.min(i.w ?? 0, i.h ?? 0) >= 500).slice(0, perBiz);
      imgs.forEach((im: any, k: number) => {
        const file = `${biz}/${slug}/${im.file}`;
        if (existsSync(file) && /\.(jpe?g|png)$/i.test(file)) out.push({ id: `${slug}-${k + 1}`, file, source: im.source_url, segment: d.segment });
      });
    } catch {}
  }
  return out;
}

async function small(file: string): Promise<string> {
  const tmp = `/tmp/gl-cand-${Bun.hash(file)}.jpg`;
  if (!existsSync(tmp)) await sh(['ffmpeg', '-v', 'error', '-y', '-i', file, '-vf', "scale='min(1024,iw)':-2", '-q:v', '3', tmp]);
  return tmp;
}

if (import.meta.main) {
  const round = arg('round', 'round1')!;
  const holdout = Number(arg('holdout', '6'));
  const dir = `${LEARN}/${round}`;
  if (existsSync(`${dir}/inputs.json`) && JSON.parse(readFileSync(`${dir}/inputs.json`, 'utf8')).eval_frozen && !flag('force')) { console.log('evaluation set of this round is frozen (inputs.json eval_frozen); use a new --round, or --force'); process.exit(0); }
  const evalFrom = arg('eval-from'), maxPhotos = Number(arg('max-photos', '0')), nMotions = Number(arg('motions', '4'));
  const prev = evalFrom ? JSON.parse(readFileSync(`${LEARN}/${evalFrom}/inputs.json`, 'utf8')) : undefined;
  const heldBiz = new Set<string>((prev?.heldout_photos ?? []).map((id: string) => id.replace(/-\d+$/, '')));
  const excluded = new Set<string>((arg('exclude', '') || '').split(',').filter(Boolean));   // --exclude slug,slug: businesses that must not train the model (third-party IP, people)
  // with --eval-from the pool is real businesses only, and a business whose photo is in the held-out set never trains
  // --eval-only: a round whose training clips are ad shots (--score events | brain) needs the benchmark and no candidates
  const all = prev && flag('eval-only') ? [] : prev ? photos(round, Number(arg('per-biz', '1'))).filter((p) => p.segment !== undefined && !heldBiz.has(p.id.replace(/-\d+$/, '')) && !excluded.has(p.id.replace(/-\d+$/, ''))) : photos(round, Number(arg('per-biz', '3')));
  mkdirSync(dir, { recursive: true });
  const cachePath = `${dir}/prompts.json`;
  const cache: Record<string, any> = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
  if (prev && existsSync(`${LEARN}/${evalFrom}/prompts.json`)) {   // prompts already written for the same photo file are reused
    const old = JSON.parse(readFileSync(`${LEARN}/${evalFrom}/prompts.json`, 'utf8'));
    for (const p of all) if (!cache[p.id] && old[p.id]?.file === p.file) cache[p.id] = old[p.id];
  }
  await pool(all.filter((p) => !cache[p.id]), 6, async (p) => {
    const text = await claude(
      [imageBlock(await small(p.file)), { type: 'text', text: `Write one prompt for each motion type.\n${Object.entries(MOTIONS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n\nReturn JSON only: {"subject": "<what the product is, 3 to 8 words>", "usable": <true if this is a clear photo of a physical product that could carry an ad>, "prompts": {"push-in": "...", "orbit": "...", "light-sweep": "...", "life": "..."}}` }],
      { system: SYSTEM, max_tokens: 1500 },
    );
    try { cache[p.id] = { ...parseJson(text), file: p.file, source: p.source, segment: p.segment }; } catch (e) { console.error('skip', p.id, String(e).slice(0, 120)); }
    writeFileSync(cachePath, JSON.stringify(cache, null, 2));
  });
  const usable = all.filter((p) => cache[p.id]?.usable !== false && cache[p.id]?.prompts);
  // Held-out photos never enter training: every 5th usable photo, up to --holdout.
  // --freeze (after training has started): the split is kept, and every photo that arrived since is evaluation only.
  if (prev) {
    // round-robin over segments so one segment with many dossiers does not fill the set
    const bySeg = new Map<string, Photo[]>(); for (const p of usable) bySeg.set(p.segment ?? 'unknown', [...(bySeg.get(p.segment ?? 'unknown') ?? []), p]);
    const train: Photo[] = []; for (let k = 0; train.length < (maxPhotos || usable.length) && [...bySeg.values()].some((l) => l[k]); k++) for (const l of bySeg.values()) if (l[k] && train.length < (maxPhotos || usable.length)) train.push(l[k]);
    mkdirSync(`${dir}/stage`, { recursive: true });
    for (const p of train) if (!existsSync(`${dir}/stage/${p.id}.jpg`)) await sh(['ffmpeg', '-v', 'error', '-y', '-i', p.file, '-vf', "scale='min(2048,iw)':'min(2048,ih)':force_original_aspect_ratio=decrease", '-q:v', '2', `${dir}/stage/${p.id}.jpg`]);
    const kinds = Object.keys(MOTIONS) as Motion[];
    const pairs: Motion[][] = nMotions >= 4 ? [kinds] : nMotions === 2 ? [['push-in', 'life'], ['orbit', 'light-sweep']] : kinds.map((_, i) => Array.from({ length: nMotions }, (_, k) => kinds[(i + k) % 4]));
    const base = 1000 * (Number(round.replace(/\D/g, '')) || 9);
    const jobs = train.flatMap((p, i) => pairs[i % pairs.length].map((m, k) => ({ id: `${p.id}_${m}`, photo: p.id, image: `/workspace/data/${round}/stage/${p.id}.jpg`, local_image: p.file, motion: m, subject: cache[p.id].subject, segment: p.segment, prompt: cache[p.id].prompts[m], seed: base + i * 10 + k })));
    // the benchmark: the earlier round's evaluation jobs, same photos, prompts and seeds
    const evalLines = readFileSync(`${LEARN}/${evalFrom}/eval_jobs.jsonl`, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    for (const j of evalLines) { await sh(['cp', '-n', `${LEARN}/${evalFrom}/stage/${j.photo}.jpg`, `${dir}/stage/${j.photo}.jpg`]); j.image = `/workspace/data/${round}/stage/${j.photo}.jpg`; }
    if (!flag('eval-only')) writeFileSync(`${dir}/jobs.jsonl`, jobs.map((j) => JSON.stringify(j)).join('\n') + '\n');
    writeFileSync(`${dir}/eval_jobs.jsonl`, evalLines.map((j) => JSON.stringify(j)).join('\n') + '\n');
    const segs: Record<string, number> = {}; for (const p of train) segs[p.segment ?? 'unknown'] = (segs[p.segment ?? 'unknown'] ?? 0) + 1;
    writeJson(`${dir}/inputs.json`, { round, eval_from: evalFrom, source: flag('eval-only') ? undefined : 'real businesses only: product photos from the hunter dossiers (RUNS/biz/*/assets), one per business', photos: all.length, usable: usable.length, train_photos: train.map((p) => p.id), train_segments: segs, heldout_photos: prev.heldout_photos, core_heldout: prev.core_heldout, excluded_businesses: [...heldBiz].sort(), candidate_jobs: jobs.length, eval_jobs: evalLines.length, tokens, eval_frozen: true });
    console.log(JSON.stringify({ photos: all.length, usable: usable.length, train_photos: train.length, segments: segs, jobs: jobs.length, eval: evalLines.length, eval_from: evalFrom, tokens }));
    process.exit(0);
  }
  const before = flag('freeze') && existsSync(`${dir}/inputs.json`) ? JSON.parse(readFileSync(`${dir}/inputs.json`, 'utf8')) : undefined;
  const core: string[] = before ? (before.core_heldout ?? before.heldout_photos) : [];
  // photos that arrived after the split: the best photo of each business, at most --eval-extra businesses
  const extra = before ? usable.filter((p) => !before.train_photos.includes(p.id) && !core.includes(p.id) && p.id.endsWith('-1')).slice(0, Number(arg('eval-extra', '16'))) : [];
  const held = before ? usable.filter((p) => core.includes(p.id) || extra.includes(p)) : usable.filter((_, i) => i % 5 === 4).slice(0, holdout);
  const train = before ? usable.filter((p) => before.train_photos.includes(p.id)) : usable.filter((p) => !held.includes(p));
  // Staged copies (jpg, long side at most 2048) are what the GPU machines get: RUNS/learn/<round>/stage/<id>.jpg
  mkdirSync(`${dir}/stage`, { recursive: true });
  for (const p of usable) if (!existsSync(`${dir}/stage/${p.id}.jpg`)) await sh(['ffmpeg', '-v', 'error', '-y', '-i', p.file, '-vf', "scale='min(2048,iw)':'min(2048,ih)':force_original_aspect_ratio=decrease", '-q:v', '2', `${dir}/stage/${p.id}.jpg`]);
  const job = (p: Photo, m: Motion, seed: number) => ({ id: `${p.id}_${m}`, photo: p.id, image: `/workspace/data/${round}/stage/${p.id}.jpg`, local_image: p.file, motion: m, subject: cache[p.id].subject, segment: p.segment, prompt: cache[p.id].prompts[m], seed });
  const jobs = train.flatMap((p, i) => (Object.keys(MOTIONS) as Motion[]).map((m, k) => job(p, m, 1000 + i * 10 + k)));
  const evalJobs = [
    ...held.filter((p) => !extra.includes(p)).flatMap((p, i) => (['push-in', 'life'] as Motion[]).map((m, k) => job(p, m, 7000 + i * 10 + k))),
    ...extra.map((p, i) => job(p, (['push-in', 'life', 'orbit', 'light-sweep'] as Motion[])[i % 4], 8000 + i)),   // one clip each, motion types in rotation
  ];
  if (!before) writeFileSync(`${dir}/jobs.jsonl`, jobs.map((j) => JSON.stringify(j)).join('\n') + '\n');
  writeFileSync(`${dir}/eval_jobs.jsonl`, evalJobs.map((j) => JSON.stringify(j)).join('\n') + '\n');
  writeJson(`${dir}/inputs.json`, { round, photos: all.length, usable: usable.length, train_photos: train.map((p) => p.id), heldout_photos: held.map((p) => p.id), core_heldout: before ? core : held.map((p) => p.id), candidate_jobs: jobs.length, eval_jobs: evalJobs.length, tokens });
  console.log(JSON.stringify({ photos: all.length, usable: usable.length, jobs: jobs.length, eval: evalJobs.length, tokens }));
}
