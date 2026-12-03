// Thompson sampling over segments and over hook types: where should the next hunt spend its budget?
//
//   bun learn/bandit.ts                         events from GET <RUNS/env/web_url>/api/events
//   bun learn/bandit.ts --events file.jsonl     events from a JSONL file of GLEvent
//   bun learn/bandit.ts --include-test          count events flagged test:true (sandbox payments and our own clicks): a dry run of the
//                                               maths, written to arms.test.json so the hunter never splits a budget on our own clicks
//
// What counts as sent. An ad is a trial only when its owner really got it: RUNS/biz/<slug>/reachout.json carries sent_at, or a
// counted event for that ad exists (nobody opens a page they were not sent). An ad that was made, or whose reach-out is only
// drafted, is NOT a trial: counting it would make the segments we filmed most look ignored. Today nothing is sent (the
// reach-out is shown, never sent), so with real events only every arm is at its prior and the split is exactly even.
//
// Model. Each ad sent to a business is one trial for its segment arm and one for its hook arm. The funnel has three
// steps: sent -> opened -> watched through -> paid. Each step of each arm has its own Beta(1,1) prior, updated with
// the counts, so an arm starts learning from opens and watch-throughs long before the first payment arrives.
// One Thompson draw samples the three rates and multiplies them: the arm's paid-per-sent rate. The next budget share
// of an arm is the fraction of 20,000 draws in which it had the highest rate, with a 5% exploration floor per arm.
// Writes RUNS/learn/arms.json; the hunter splits its next hunt by segments[].share, the web Learning view shows it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { LEARN, RUNS, arg, flag, writeJson } from './lib.ts';
import { isOpened, isPaid, isWatched, loadEvents, loadStatus } from './select.ts';
import type { GLEvent } from '../contracts/types.ts';

export type Counts = { sent: number; opened: number; watched: number; paid: number; made?: number; drafted?: number };
export type Arm = Counts & { arm: string; posterior: { open: BetaP; watch: BetaP; pay: BetaP; paid_per_sent: { mean: number; p05: number; p95: number } }; share: number; ads: string[] };
type BetaP = { a: number; b: number; mean: number };

// Seeded RNG (mulberry32) so the same events give the same arms.json.
export function rng(seed: number) { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
function normal(u: () => number) { let a = 0; while (a === 0) a = u(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * u()); }
function gamma(k: number, u: () => number): number {   // Marsaglia and Tsang
  if (k < 1) return gamma(k + 1, u) * Math.pow(u() || 1e-12, 1 / k);
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) { let x: number, v: number; do { x = normal(u); v = 1 + c * x; } while (v <= 0); v = v * v * v; const w = u(); if (w < 1 - 0.0331 * x ** 4 || Math.log(w) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v; }
}
export const sampleBeta = (a: number, b: number, u: () => number) => { const x = gamma(a, u), y = gamma(b, u); return x / (x + y); };
const beta = (succ: number, trials: number): BetaP => { const a = 1 + succ, b = 1 + Math.max(0, trials - succ); return { a, b, mean: a / (a + b) }; };

export function thompson(counts: Record<string, Counts & { ads?: string[] }>, o: { draws?: number; floor?: number; seed?: number } = {}): Arm[] {
  const draws = o.draws ?? 20000, u = rng(o.seed ?? 20261203), names = Object.keys(counts).sort();
  if (!names.length) return [];
  const floor = Math.min(o.floor ?? 0.05, 1 / names.length);
  const post = names.map((n) => { const c = counts[n]; return { open: beta(c.opened, c.sent), watch: beta(c.watched, c.opened), pay: beta(c.paid, c.watched) }; });
  const wins = names.map(() => 0), samples: number[][] = names.map(() => []);
  for (let d = 0; d < draws; d++) {
    let best = -1, bi = 0;
    post.forEach((p, i) => { const v = sampleBeta(p.open.a, p.open.b, u) * sampleBeta(p.watch.a, p.watch.b, u) * sampleBeta(p.pay.a, p.pay.b, u); if (d < 4000) samples[i].push(v); if (v > best) { best = v; bi = i; } });
    wins[bi]++;
  }
  const raw = wins.map((w) => w / draws), free = 1 - floor * names.length;
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  return names.map((n, i) => {
    const s = samples[i].sort((a, b) => a - b), q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return { arm: n, made: counts[n].made ?? 0, drafted: counts[n].drafted ?? 0, sent: counts[n].sent, opened: counts[n].opened, watched: counts[n].watched, paid: counts[n].paid, ads: counts[n].ads ?? [],
      posterior: { ...post[i], paid_per_sent: { mean: r4(s.reduce((a, b) => a + b, 0) / s.length), p05: r4(q(0.05)), p95: r4(q(0.95)) } }, share: r4(floor + free * raw[i]) };
  }).sort((a, b) => b.share - a.share);
}

type AdInfo = { slug: string; segment: string; hook: string; hook_type?: string; published: boolean; reachout: 'none' | 'drafted' | 'sent' };
export function ads(): AdInfo[] {
  const biz = `${RUNS}/biz`, out: AdInfo[] = [];
  for (const slug of existsSync(biz) ? readdirSync(biz) : []) {
    const read = (f: string) => { try { return JSON.parse(readFileSync(`${biz}/${slug}/${f}`, 'utf8')); } catch { return undefined; } };
    const d = read('dossier.json'); if (!d || slug.startsWith('standin') || slug.startsWith('_')) continue;   // stand-ins and lane test bundles are not businesses
    const sb = read('storyboard.json'), st = read('status.json');
    // Hook type: Storyboard.hook_type when the director sets it (proposed in status/CONTRACT-CHANGES.md). Until then the only thing
    // on disk is the kind of the overlay that opens the ad, which is NOT a hook type; it is reported apart, named as what it is.
    const overlay = sb?.shots?.find((s: any) => s.overlay && s.overlay.kind !== 'none')?.overlay?.kind ?? 'none';
    const ro = read('reachout.json');
    out.push({ slug, segment: d.segment ?? 'unknown', hook: `overlay:${overlay}`, hook_type: sb?.hook_type, published: st?.stage === 'published' || existsSync(`${biz}/${slug}/preview.mp4`),
      reachout: ro?.sent_at ? 'sent' : ro || existsSync(`${biz}/${slug}/reachout.md`) ? 'drafted' : 'none' });
  }
  return out;
}

export function count(events: GLEvent[], list: AdInfo[], key: 'segment' | 'hook' | 'hook_type', includeTest: boolean): Record<string, Counts & { ads: string[] }> {
  const ev = events.filter((e) => includeTest || !e.test);
  const has = (slug: string, f: (e: GLEvent) => boolean) => ev.some((e) => e.slug === slug && f(e));
  const out: Record<string, Counts & { ads: string[] }> = {};
  for (const a of list) {
    const k = a[key]; if (!k) continue;
    const c = (out[k] ??= { made: 0, drafted: 0, sent: 0, opened: 0, watched: 0, paid: 0, ads: [] });
    if (a.published) c.made!++;
    if (a.reachout === 'drafted') c.drafted!++;
    const opened = has(a.slug, isOpened), watched = has(a.slug, isWatched), paid = has(a.slug, isPaid);
    // A trial only when the owner really got the ad: a reach-out record with sent_at, or a counted event for it.
    if (!(a.reachout === 'sent' || opened || watched || paid)) continue;
    // the unit is the business: one ad sent, opened or not, watched through or not, paid or not (monotone funnel)
    c.sent++; c.ads.push(a.slug);
    if (opened || watched || paid) c.opened++;
    if (watched || paid) c.watched++;
    if (paid) c.paid++;
  }
  return out;
}

if (import.meta.main) {
  const includeTest = flag('include-test');
  const events = await loadEvents(arg('events'));
  const list = ads();
  // With no trial anywhere there is nothing to sample: every arm is at its prior and the split is exactly even (no Monte Carlo jitter).
  const even = (arms: Arm[]) => (arms.some((a) => a.sent > 0) ? arms : arms.map((a) => ({ ...a, share: Math.round(10000 / arms.length) / 10000 })).sort((a, b) => a.arm.localeCompare(b.arm)));
  const segments = even(thompson(count(events, list, 'segment', includeTest)));
  const hasHookType = list.some((a) => a.hook_type);
  const hooks = hasHookType ? even(thompson(count(events, list, 'hook_type', includeTest), { seed: 7 })) : [];
  const overlays = even(thompson(count(events, list, 'hook', includeTest), { seed: 7 }));
  const real = events.filter((e) => !e.test).length;
  const trials = segments.reduce((a, s) => a + s.sent, 0);
  const out = {
    updated_at: new Date().toISOString(),
    source: arg('events') ?? (existsSync(`${RUNS}/env/web_url`) ? readFileSync(`${RUNS}/env/web_url`, 'utf8').trim() + '/api/events' : 'none'),
    events: { total: events.length, real, test: events.length - real, test_counted: includeTest, feed: loadStatus },
    note: loadStatus !== 'ok' ? `THE EVENT FEED DID NOT ANSWER (${loadStatus}): this split is the prior, not a reading of events.` : includeTest ? 'DRY RUN on test events (sandbox payments and our own clicks). Not customer behaviour; do not split a budget on it.'
      : trials === 0 ? 'No ad has been sent to an owner and no real event has arrived: every arm is at its prior and the budget is split evenly. Ads made and reach-outs drafted are listed per arm (made, drafted) and are not trials.'
      : `Real events only: ${trials} ads reached an owner.`,
    method: 'Thompson sampling over a three-step Beta funnel (open | sent, watch | open, pay | watch), 20,000 draws, 5% floor per arm. sent = the owner really got the ad (reachout.json sent_at, or a counted event for it); paid = the CREEM paid event.',
    ads: list.length, ads_made: list.filter((a) => a.published).length, reachouts_drafted: list.filter((a) => a.reachout === 'drafted').length, reachouts_sent: list.filter((a) => a.reachout === 'sent').length, trials,
    segments,
    hooks, hooks_source: hasHookType ? `storyboard.hook_type (what the first second really is; set on ${list.filter((a) => a.hook_type).length} of ${list.length} ads by the director lane)` : 'none yet: no storyboard carries hook_type (proposed in status/CONTRACT-CHANGES.md), so there are no hook arms',
    overlay_kinds: { what: 'STAND-IN, not hook types: arms keyed by the kind of the first overlay in the storyboard (title, quote, ...). Kept so the hook bandit has something to run on until hook_type lands.', arms: overlays },
  };
  // the test dry run never lands in the file the hunter reads
  writeJson(arg('out', includeTest ? `${LEARN}/arms.test.json` : `${LEARN}/arms.json`)!, out);
  if (flag('post') && !includeTest && existsSync(`${RUNS}/env/web_url`)) {   // the web lane's sync.ts also mirrors arms.json; --post makes it immediate
    const base = readFileSync(`${RUNS}/env/web_url`, 'utf8').trim().replace(/\/$/, ''), key = existsSync(`${RUNS}/env/web_key`) ? readFileSync(`${RUNS}/env/web_key`, 'utf8').trim() : '';
    const r = await fetch(`${base}/api/learn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gl-key': key }, body: JSON.stringify({ arms: out }) }).catch((e) => ({ status: String(e) }) as any);
    console.log(`POST ${base}/api/learn -> ${r.status}`);
  }
  console.log(JSON.stringify({ events: out.events, ads: list.length, trials, note: out.note, segments: segments.map((s) => `${s.arm} made ${s.made} drafted ${s.drafted} | ${s.sent}/${s.opened}/${s.watched}/${s.paid} -> ${(s.share * 100).toFixed(1)}%`), hooks: hooks.map((s) => `${s.arm} -> ${(s.share * 100).toFixed(1)}%`), overlay_kinds: overlays.map((s) => `${s.arm} -> ${(s.share * 100).toFixed(1)}%`) }));
}
