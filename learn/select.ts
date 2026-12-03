// Round step (c): which clips become the next training set.
//
// ONE SWITCH decides what "good" means:
//   --score judge    round 1 today: the stand-in. Claude's blind 0 to 10 scores in scores.jsonl (learn/judge.ts).
//   --score events   the real thing: clips from ads that were watched through or paid for, read from the web lane's
//                    GLEvents (GET <web_url>/api/events, or --events file.jsonl). Test events are ignored unless --include-test.
// Everything after this file (dataset.json -> preprocess -> LoRA -> eval -> publish) is identical for both.
//
//   bun learn/select.ts --round round1 --score judge  [--top 0.45] [--max 28] [--per-photo 3] [--name a]
//   bun learn/select.ts --round round2 --score events [--events RUNS/learn/events.jsonl]
//   bun learn/select.ts --round round1 --score random --like a --name b     (control: same size, picked without looking at scores)
//   bun learn/select.ts --round round3 --score brain    the brain lane's pick list (RUNS/brain/dataset.json picks[]: LTX shots inside
//                                                       critiqued ads that no critic must-fix points at; a stand-in too, and says so)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { LEARN, RUNS, arg, flag, readJsonl, writeJson } from './lib.ts';
import type { GLEvent, Storyboard, Dossier } from '../contracts/types.ts';
import type { Score } from './judge.ts';

export type Pick = { id: string; clip: string; caption: string; weight: number; why: string; photo?: string; segment?: string };
// Floors: a clip that deforms the product or does not move never trains the model, however pretty it is.
export const FLOOR = { fidelity: 6, motion: 5, ad: 4, total: 6 };

export function selectByJudge(scores: Score[], o: { top: number; max: number; perPhoto: number }): { picks: Pick[]; passed: number } {
  const pass = scores.filter((s) => s.fidelity >= FLOOR.fidelity && s.motion >= FLOOR.motion && s.ad >= FLOOR.ad && s.total >= FLOOR.total);
  const ranked = [...pass].sort((a, b) => b.total - a.total || b.fidelity - a.fidelity || a.id.localeCompare(b.id));
  const limit = Math.min(o.max, Math.max(1, Math.round(scores.length * o.top)));
  const per = new Map<string, number>(); const picks: Pick[] = [];
  for (const s of ranked) {
    if (picks.length >= limit) break;
    const k = s.photo ?? s.id; if ((per.get(k) ?? 0) >= o.perPhoto) continue;
    per.set(k, (per.get(k) ?? 0) + 1);
    picks.push({ id: s.id, clip: s.clip, caption: s.prompt ?? '', weight: 1, why: `judge ${s.total} (fidelity ${s.fidelity}, motion ${s.motion}, ad ${s.ad}): ${s.reason}`, photo: s.photo, segment: s.segment });
  }
  return { picks, passed: pass.length };
}

// Deterministic control: same number of clips, chosen by a seeded shuffle, scores never read.
export function selectRandom(scores: Score[], n: number, seed = 20261203): Pick[] {
  let x = seed >>> 0; const rnd = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const a = [...scores].sort((p, q) => p.id.localeCompare(q.id));
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n).map((s) => ({ id: s.id, clip: s.clip, caption: s.prompt ?? '', weight: 1, why: 'random control (score not used)', photo: s.photo, segment: s.segment }));
}

export let loadStatus = 'ok';   // a feed that does not answer must not read as "no events"
export async function loadEvents(src?: string): Promise<GLEvent[]> {
  if (src && existsSync(src)) return readJsonl<GLEvent>(src);
  const urlFile = `${RUNS}/env/web_url`;
  const base = src?.startsWith('http') ? src : existsSync(urlFile) ? readFileSync(urlFile, 'utf8').trim() : '';
  if (!base) return [];
  // the web lane's read routes need the key since 14:10 EET (RUNS/env/web_key)
  const keyFile = `${RUNS}/env/web_key`; const key = existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : '';
  const r = await fetch(`${base.replace(/\/$/, '')}/api/events`, { headers: { 'x-gl-key': key } }).catch(() => null);
  if (!r?.ok) { loadStatus = `failed: ${r ? `HTTP ${r.status}` : 'no answer'} from ${base}/api/events`; console.error(`events: ${loadStatus}`); return []; }
  loadStatus = 'ok';
  const j: any = await r.json();
  return Array.isArray(j) ? j : (j.events ?? []);
}

// One definition of each funnel step, used by select.ts and bandit.ts alike.
export const isOpened = (e: GLEvent) => e.type === 'open' || e.type === 'play';
export const isWatched = (e: GLEvent) => e.type === 'complete' || (e.type === 'progress' && (e.value ?? 0) >= 0.9);
export const isPaid = (e: GLEvent) => e.type === 'paid';   // the CREEM webhook's event. A download only follows a payment and is not counted again.

// What an ad earned from real viewers. paid > checkout_start > watched through > nothing.
export function adOutcomes(events: GLEvent[], includeTest = false) {
  const by = new Map<string, { slug: string; opened: Set<string>; watched: Set<string>; checkout: Set<string>; paid: Set<string> }>();
  for (const e of events) {
    if (e.test && !includeTest) continue;
    const a = by.get(e.slug) ?? { slug: e.slug, opened: new Set(), watched: new Set(), checkout: new Set(), paid: new Set() };
    by.set(e.slug, a);
    if (isOpened(e)) a.opened.add(e.session);
    if (isWatched(e)) a.watched.add(e.session);
    if (e.type === 'checkout_start') a.checkout.add(e.session);
    if (isPaid(e)) a.paid.add(e.session);
  }
  return [...by.values()].map((a) => ({ slug: a.slug, opened: a.opened.size, watched: a.watched.size, checkout: a.checkout.size, paid: a.paid.size }));
}

/** The take the ad really used, and whether the LTX model made it. A shot planned for LTX can end up as a moving still or a Wan take when the judge kept that one. */
export function keptTake(dir: string, sh: any): { clip: string; ltx: boolean } | null {
  const clip = sh.file && existsSync(sh.file) ? sh.file : `${dir}/shots/${sh.id}.mp4`;
  if (!existsSync(clip)) return null;
  const cand = (sh.candidates ?? []).find((c: any) => c.file === sh.file);
  const engine = String(cand?.engine ?? (/\.still\.|ffmpeg/.test(clip) ? 'still' : /wan/.test(clip) ? 'wan' : sh.engine ?? ''));
  return { clip, ltx: engine.startsWith('ltx') && !/\.still\.|-wan\./.test(clip) };
}
export let skippedNotLtx = 0;
export function selectByEvents(events: GLEvent[], includeTest = false): Pick[] {
  const picks: Pick[] = [];
  for (const a of adOutcomes(events, includeTest)) {
    if (a.paid === 0 && a.watched === 0) continue;
    const dir = `${RUNS}/biz/${a.slug}`;
    if (!existsSync(`${dir}/storyboard.json`)) continue;
    const sb: Storyboard = JSON.parse(readFileSync(`${dir}/storyboard.json`, 'utf8'));
    const dossier: Dossier | undefined = existsSync(`${dir}/dossier.json`) ? JSON.parse(readFileSync(`${dir}/dossier.json`, 'utf8')) : undefined;
    const weight = a.paid > 0 ? 3 : 1;   // a paid ad's clips are repeated 3x in the dataset
    for (const sh of sb.shots) {
      if (!(sh.type === 'blockout' || sh.type === 'i2v') || !sh.prompt) continue;
      const take = keptTake(dir, sh); if (!take) continue;
      if (!take.ltx) { skippedNotLtx++; continue; }   // only footage the LTX model made trains the LTX LoRA: a kept moving still or Wan take is skipped
      const clip = take.clip;
      picks.push({ id: `${a.slug}_${sh.id}`, clip, caption: sh.prompt, weight, why: a.paid > 0 ? `paid (${a.paid}), watched through by ${a.watched}` : `watched through by ${a.watched} of ${a.opened}`, photo: a.slug, segment: dossier?.segment });
    }
  }
  return picks;
}

if (import.meta.main) {
  const round = arg('round', 'round1')!, mode = arg('score', 'judge')!, name = arg('name', 'a')!;
  const dir = `${LEARN}/${round}`;
  const scores = readJsonl<Score>(arg('scores', `${dir}/scores.jsonl`)!);
  let picks: Pick[] = [], note = '', passed: number | undefined;
  if (mode === 'judge') {
    const r = selectByJudge(scores, { top: Number(arg('top', '0.45')), max: Number(arg('max', '28')), perPhoto: Number(arg('per-photo', '3')) });
    picks = r.picks; passed = r.passed;
    note = `STAND-IN SCORE: Claude vision judge, not sales. ${scores.length} candidates, ${r.passed} passed the floor, ${picks.length} selected.`;
  } else if (mode === 'random') {
    const like = JSON.parse(readFileSync(`${dir}/selection_${arg('like', 'a')}.json`, 'utf8'));
    picks = selectRandom(scores, like.picks.length);
    note = `CONTROL: ${picks.length} clips picked by a seeded shuffle from all ${scores.length} candidates; scores not used.`;
  } else if (mode === 'events') {
    const events = await loadEvents(arg('events'));
    picks = selectByEvents(events, flag('include-test'));
    note = flag('include-test') ? `DRY RUN ON TEST EVENTS (our own clicks and sandbox payments, not customers): ${events.length} events read, ${picks.length} LTX-made clips from ads that were watched through or paid for (${skippedNotLtx} kept takes skipped: moving stills or Wan).`
      : `REAL EVENTS: ${events.filter((e) => !e.test).length} real events read (${events.length} with test events, which are ignored), ${picks.length} clips from ads that were watched through or paid for.`;
  } else if (mode === 'brain') {
    const b = JSON.parse(readFileSync(arg('brain', `${RUNS}/brain/dataset.json`)!, 'utf8'));
    picks = (b.picks ?? []).filter((p: Pick) => p.clip && existsSync(p.clip) && p.caption);
    note = `STAND-IN SCORE: critic-gated clips from RUNS/brain/dataset.json (${b.signal ?? 'critic score in context'}), not sales. ${picks.length} clips.`;
  } else throw new Error('--score judge | events | random | brain');
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
  const sel = new Set(picks.map((p) => p.id));
  const out = {
    round, name, score: mode, include_test: mode === 'events' && flag('include-test') ? true : undefined, note, floor: mode === 'judge' ? FLOOR : undefined, candidates: scores.length, passed_floor: passed, selected: picks.length,
    judge_mean_selected: mean(scores.filter((s) => sel.has(s.id)).map((s) => s.total)), judge_mean_all: mean(scores.map((s) => s.total)),
    photos: new Set(picks.map((p) => p.photo)).size, picks,
  };
  writeJson(`${dir}/selection_${name}.json`, out);
  // dataset.json in the trainer's format (video + caption); weight w repeats a clip w times. Paths are the GPU machine's.
  const remote = (clip: string) => `/workspace/data/${round}/clips/${clip.split('/').pop()}`;
  writeJson(`${dir}/dataset_${name}.json`, picks.flatMap((p) => Array.from({ length: p.weight }, () => ({ video: remote(p.clip), caption: p.caption }))));
  console.log(JSON.stringify({ name, mode, candidates: scores.length, passed_floor: passed, selected: picks.length, mean_selected: out.judge_mean_selected, mean_all: out.judge_mean_all, photos: out.photos }));
}
