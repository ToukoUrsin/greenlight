// brain: read everything the other lanes have left on disk (and the web event feed). Read-only.
import { statSync } from 'node:fs';
import { RUNS, BRAIN, REPO, readJson, readText, readJsonl, writeJson, ls, mtime, existsSync, mean, sum, r3 } from './lib.ts';

export type Fix = { slug: string; source: string; round: number; severity: 'blocker' | 'major' | 'minor'; lane?: string; shot_id?: string; issue: string; fix?: string; at?: string };
export type Critique = { slug: string; source: 'pipeline-critic' | 'studio-critic'; critic?: string; round: number; score: number; pass?: boolean; scores?: Record<string, number>; at?: string; file: string; fixes: Fix[] };
export type Ad = {
  slug: string; name: string; url?: string; segment: string; segment_raw?: string; city?: string; kind: string; sponsor: boolean;
  dossier: { score?: number; trigger: boolean; ad_safe_quotes: number; reviews: number; photos: number; usable_photos?: number; own_ads_running?: number; show_ok?: boolean; makes_own?: boolean; keenable_calls?: number; keenable_usd?: number; deep: boolean };
  board?: { hook_type: string; first_shot: string; duration_s: number; shots: number; route_s: Record<string, number>; lora?: string };
  mode: 'studio' | 'fast' | 'normal' | 'none'; template_mode?: 'fast' | 'normal'; has_final: boolean; has_preview: boolean; studio_prompt_at?: string; lessons_in_prompt: string[];
  critiques: Critique[]; first?: Critique[]; last?: Critique[];
};
export type Ev = { slug: string; type: string; value?: number | null; session: string; at: string; test?: boolean; segment?: string; id?: number };

const SPONSORS = new Set(['creem', 'keenable', 'boat', 'verda']);
const sev = (s: any): Fix['severity'] => (/block/i.test(String(s)) ? 'blocker' : /major|must/i.test(String(s)) ? 'major' : 'minor');

function pipelineCritique(slug: string, file: string, round: number): Critique | undefined {
  const c = readJson<any>(file); if (!c || typeof c.score !== 'number') return undefined;
  const at = c.at ?? mtime(file);
  return { slug, source: 'pipeline-critic', round, score: c.score, pass: c.pass, scores: c.scores, at, file,
    fixes: (c.fixes ?? []).map((f: any) => ({ slug, source: 'pipeline-critic', round, severity: sev(f.severity), lane: f.lane, shot_id: f.shot_id, issue: String(f.issue ?? ''), fix: f.fix ? String(f.fix) : undefined, at })) };
}

// Studio critics write markdown (RUNS/biz/<slug>/studio/review/critic-*.md). The parser is tolerant on purpose:
// score = "Score: 7.5", "7.5/10" or "**7.5**" near the word score/verdict; must-fixes = list items under a heading that says must-fix / blocker.
export function parseCriticMd(slug: string, file: string): Critique | undefined {
  const t = readText(file); if (!t.trim()) return undefined;
  const base = file.split('/').pop()!;
  const rm = base.match(/(?:^|[-_.])r(?:ound)?[-_]?(\d+)/i) ?? t.match(/\bround\s*[:#]?\s*(\d+)/i);
  const ab = base.match(/^critic-(\d+)-([A-Za-z])\.md$/);      // the studio briefs: critic-ROUND-A.md (truth and brand), critic-ROUND-B.md (the viewer's eye)
  const round = ab ? Number(ab[1]) : rm ? Number(rm[1]) : 1;
  const critic = ab ? (ab[2].toUpperCase() === 'A' ? 'truth-and-brand' : ab[2].toUpperCase() === 'B' ? 'viewers-eye' : ab[2]) : base.replace(/\.md$/, '').replace(/^critic-/, '').replace(/[-_.]?r(?:ound)?[-_]?\d+/i, '') || 'critic';
  // the score: "Score: 7.3 / 10" first, then any "x / 10", then a number after the word score; never a number over 10 (frame counts, seconds)
  const cand = [t.match(/^\W*score\W{0,6}(\d{1,2}(?:\.\d+)?)\s*(?:\/|out of)\s*10/im), t.match(/\bscore[^\n\d]{0,40}?(\d{1,2}(?:\.\d+)?)\s*(?:\/|out of)\s*10/i), t.match(/(\d{1,2}(?:\.\d+)?)\s*(?:\/|out of)\s*10\b/), t.match(/(?:overall|total|score|verdict)[^\n\d]{0,40}?(\d{1,2}(?:\.\d+)?)(?![\d.])/i)];
  const sm = cand.find((m) => m && Number(m[1]) > 0 && Number(m[1]) <= 10);
  const score = sm ? Number(sm[1]) : NaN;
  const fixes: Fix[] = []; let mode: Fix['severity'] | '' = '';
  for (const line of t.split('\n')) {
    const h = line.match(/^\s{0,3}(#{1,6}\s+.*|\*\*[^*]+\*\*:?\s*)$/);
    if (h) { mode = /must[- ]?fix|blocker|must fix|required|ship[- ]?block/i.test(line) ? 'major' : /nice|should|minor|optional|polish|could/i.test(line) ? 'minor' : ''; if (/blocker/i.test(line)) mode = 'blocker'; continue; }
    const li = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.{12,})$/);
    if (li && mode) { const txt = li[1].replace(/\*\*/g, '').trim(); const shot = txt.match(/\b(s\d{1,2}|shot\s*\d{1,2})\b/i)?.[1]; fixes.push({ slug, source: 'studio-critic:' + critic, round, severity: mode, shot_id: shot, issue: txt.slice(0, 600), at: mtime(file) }); }
  }
  const pass = /\b(verdict|decision)\b[^\n]{0,30}\b(pass|ship|approve)/i.test(t) ? true : /\b(verdict|decision)\b[^\n]{0,30}\b(fail|revise|reject|send back)/i.test(t) ? false : undefined;
  if (Number.isNaN(score) && !fixes.length) return undefined;
  return { slug, source: 'studio-critic', critic, round, score, pass, at: mtime(file), file, fixes };
}

// Hunter's segment is sometimes the whole search phrase of the hunt (the ad-runner hunts). Brain folds those into short names; the raw value stays in segment_raw.
export function normSeg(s: any): string {
  const t = String(s ?? '').toLowerCase().replace(/-+$/, ''); if (!t) return 'unknown';
  if (t.length <= 24) return t;
  if (/skincare|facial/.test(t)) return 'skincare'; if (/deodorant|soap|body-care/.test(t)) return 'body-care'; if (/jewel/.test(t)) return 'jewellery';
  if (/online-brand/.test(t)) return 'online-brand'; return t.split('--')[0].split('-').slice(0, 3).join('-');
}
// Which brain lessons (BL-nn) a film agent actually read: the ids in its first session log. Cached by file size, the logs are megabytes.
const BL_CACHE = BRAIN + '/cache/bl_seen.json'; let blc: Record<string, { size: number; ids: string[] }> | undefined;
function blIds(f: string): string[] {
  blc ??= readJson<any>(BL_CACHE) ?? {}; let size = 0; try { size = statSync(f).size; } catch { return []; }
  const c = blc![f]; if (c && c.size === size) return c.ids;
  const ids = [...new Set(readText(f).match(/\bBL-\d{2}\b/g) ?? [])].sort(); blc![f] = { size, ids }; return ids;
}
// A numbered note ("1. ... 2. ... 3. ...") into its items; only a number that continues the sequence starts a new item.
function numbered(body: string): string[] {
  const t = ' ' + body.replace(/\s+/g, ' ').trim(), at = (k: number, from: number) => { const m = t.slice(from).search(new RegExp('\\s' + k + '\\.\\s+[A-Z]')); return m < 0 ? -1 : from + m; };
  const out: string[] = []; let i = at(1, 0); if (i < 0) return body.trim().length >= 25 ? [body.trim()] : [];
  for (let k = 1; i >= 0 && k < 12; k++) { const j = at(k + 1, i + 3); out.push(t.slice(i, j < 0 ? undefined : j).replace(/^\s*\d{1,2}\.\s+/, '').trim()); i = j; }
  return out.filter((x) => x.length >= 25);
}

export function collectAds(): Ad[] {
  const out: Ad[] = [], DONE = readJsonl<any>(RUNS + '/films/done.jsonl');
  for (const slug of ls(RUNS + '/biz')) {
    if (slug.startsWith('_') || slug.startsWith('standin')) continue;
    const dir = RUNS + '/biz/' + slug, d = readJson<any>(dir + '/dossier.json'); if (!d) continue;
    const sb = readJson<any>(dir + '/storyboard.json'), st = readJson<any>(dir + '/status.json');
    const reviews: any[] = d.reviews ?? [], images: any[] = d.images ?? [];
    let board: Ad['board'];
    if (sb?.shots?.length) {
      const route_s: Record<string, number> = {};
      for (const s of sb.shots) { const k = s.type === 'blockout' ? 'blockout-ltx' : s.type === 'i2v' ? 'i2v-' + (s.engine ?? 'ltx') : s.type === '3d' ? '3d' : s.type === 'still' ? 'still' : 'type-mg'; route_s[k] = (route_s[k] ?? 0) + (s.dur ?? 0); }
      const firstOverlay = sb.shots.find((s: any) => s.overlay && s.overlay.kind !== 'none')?.overlay?.kind;
      board = { hook_type: sb.hook_type ?? 'unnamed', first_shot: sb.shots[0].type, duration_s: sb.duration_s ?? 0, shots: sb.shots.length, route_s, lora: sb.model?.lora };
    }
    const critiques: Critique[] = [];
    const r1 = pipelineCritique(slug, dir + '/round1/critique.json', 1), cur = pipelineCritique(slug, dir + '/critique.json', r1 ? 2 : 1);
    if (r1) critiques.push(r1); if (cur) critiques.push(cur);
    for (const f of ls(dir + '/studio/review')) if (/^critic.*\.md$/i.test(f)) { const c = parseCriticMd(slug, dir + '/studio/review/' + f); if (c) critiques.push(c); }
    const studio = existsSync(dir + '/studio.bundle.json') || existsSync(dir + '/studio/out/final.mp4');
    const prompt = readText(dir + '/studio/prompt.md'), isRevise = /^# REVISION ROUND/.test(prompt);
    const agentLogs = ls(dir + '/studio').filter((f) => /^agent\..*\.jsonl$/.test(f)).sort();
    // The producers' line per finished round (RUNS/films/done.jsonl): the critics' scores, used when the critic files are not on disk.
    for (const x of DONE.filter((y) => y.slug === slug)) {
      const sc = (Array.isArray(x.critic_scores) ? x.critic_scores : Object.values(x.critic_scores ?? {})).map(Number).filter((v: number) => !Number.isNaN(v) && v > 0 && v <= 10), rd = Number(x.round) || 1;
      if (sc.length && !critiques.some((c) => c.source === 'studio-critic' && c.round === rd && !Number.isNaN(c.score))) critiques.push({ slug, source: 'studio-critic', critic: 'done.jsonl', round: rd, score: mean(sc), at: x.at, file: RUNS + '/films/done.jsonl', fixes: [] });
    }
    // The revision note a film agent was sent (the producer's merge of the two critics, or the director's own notes): must-fixes, no score.
    if (isRevise && !critiques.some((c) => c.source === 'studio-critic' && c.fixes.length)) {
      const body = (prompt.split('Notes, in order of importance:')[1] ?? '').split(/\n\s*\nIt is \d\d:\d\d/)[0].trim(), items = numbered(body), rd = Math.max(1, agentLogs.length - 1), at = mtime(dir + '/studio/prompt.md');
      if (items.length) critiques.push({ slug, source: 'studio-critic', critic: 'revise-note', round: rd, score: NaN, at, file: dir + '/studio/prompt.md',
        fixes: items.slice(0, 8).map((t) => ({ slug, source: 'studio-revise-note', round: rd, severity: 'major' as const, shot_id: t.match(/\b(s\d{1,2})\b/)?.[1], issue: t.slice(0, 600), at })) });
    }
    const inLog = agentLogs[0] ? blIds(dir + '/studio/' + agentLogs[0]) : [], inPrompt = isRevise ? [] : prompt.match(/\bBL-\d{2}\b/g) ?? [];
    const lessonIds = [...new Set([...inPrompt, ...(inLog.length >= 4 ? inLog : [])])].sort();      // four or more ids = the agent read the rules, not a passing mention
    const rounds = [...new Set(critiques.map((c) => c.source + '|' + c.round))];
    const studioCr = critiques.filter((c) => c.source === 'studio-critic' && !Number.isNaN(c.score)), use = studioCr.length ? studioCr : critiques.filter((c) => !Number.isNaN(c.score));
    const minR = Math.min(...use.map((c) => c.round)), maxR = Math.max(...use.map((c) => c.round));
    out.push({
      slug, name: d.name ?? slug, url: d.url, segment: normSeg(d.segment), segment_raw: d.segment, city: d.city, kind: d.kind ?? 'smb', sponsor: SPONSORS.has(slug) || d.kind === 'tech',
      dossier: { score: d.signals?.score, trigger: !!d.signals?.trigger, ad_safe_quotes: reviews.filter((r) => r.ad_safe === true).length, reviews: reviews.length,
        photos: images.filter((i) => i.kind === 'product' || i.kind === 'place').length, usable_photos: d.signals?.show?.usable_photos, own_ads_running: d.own_ads?.running,
        show_ok: d.signals?.show?.ok, makes_own: d.signals?.show?.makes_own, keenable_calls: d.keenable?.calls, keenable_usd: d.keenable?.cost_usd, deep: existsSync(dir + '/DEEP.md') },
      board, mode: studio ? 'studio' : st?.mode === 'fast' ? 'fast' : existsSync(dir + '/final.mp4') ? 'normal' : 'none', template_mode: r1 || cur ? (st?.mode === 'fast' ? 'fast' : 'normal') : undefined,
      has_final: existsSync(dir + '/final.mp4') || existsSync(dir + '/studio/out/final.mp4'), has_preview: existsSync(dir + '/preview.mp4'),
      studio_prompt_at: prompt ? (readJson<any>(dir + '/studio/run.json')?.started_at ?? mtime(dir + '/studio/prompt.md')) : undefined,
      lessons_in_prompt: lessonIds,
      critiques, first: use.length ? use.filter((c) => c.round === minR) : undefined, last: use.length ? use.filter((c) => c.round === maxR) : undefined,
    });
    void rounds;
  }
  if (blc) writeJson(BL_CACHE, blc);
  return out;
}
// One business can have two films: the template film (pipeline critic) and the studio film (studio critics). A view is one of them.
export type View = { slug: string; ad: Ad; mode: string; source: Critique['source']; first: Critique[]; last: Critique[]; firstScore: number; lastScore: number };
const ms = (cs: Critique[]) => { const s = cs.map((c) => c.score).filter((x) => !Number.isNaN(x)); return s.length ? mean(s) : NaN; };
export function views(a: Ad): View[] {
  const out: View[] = [];
  for (const source of ['pipeline-critic', 'studio-critic'] as const) {
    const cs = a.critiques.filter((c) => c.source === source); if (!cs.length) continue;
    const lo = Math.min(...cs.map((c) => c.round)), hi = Math.max(...cs.map((c) => c.round)), first = cs.filter((c) => c.round === lo), last = cs.filter((c) => c.round === hi);
    out.push({ slug: a.slug, ad: a, mode: source === 'studio-critic' ? 'studio' : 'template ' + (a.template_mode ?? 'normal'), source, first, last, firstScore: ms(first), lastScore: ms(last) });
  }
  return out;
}
export const allViews = (ads: Ad[]) => ads.flatMap(views);
export const bestScore = (a: Ad) => { const s = views(a).map((v) => v.lastScore).filter((x) => !Number.isNaN(x)); return s.length ? Math.max(...s) : NaN; };
export const templateView = (a: Ad) => views(a).find((v) => v.source === 'pipeline-critic');
export const firstScore = (a: Ad) => { const s = (a.first ?? []).map((c) => c.score).filter((x) => !Number.isNaN(x)); return s.length ? mean(s) : NaN; };
export const lastScore = (a: Ad) => { const s = (a.last ?? []).map((c) => c.score).filter((x) => !Number.isNaN(x)); return s.length ? mean(s) : NaN; };

// The web lane's event feed. Cached so a cycle still runs when the site is slow; the cache age is reported.
export async function collectEvents(): Promise<{ events: Ev[]; source: string; fetched_at: string; live: boolean; stats?: any }> {
  const cache = BRAIN + '/cache/events.json', base = readText(RUNS + '/env/web_url').trim().replace(/\/$/, '');
  if (base && process.env.GL_OFFLINE !== '1') {
    try {
      const ctl = AbortSignal.timeout(20000);
      // the web lane's read routes need the key since 14:10 EET (RUNS/env/web_key)
      const headers = { 'x-gl-key': readText(RUNS + '/env/web_key').trim() };
      const [r, s] = await Promise.all([fetch(base + '/api/events', { signal: ctl, headers }), fetch(base + '/api/stats', { signal: ctl, headers }).catch(() => null)]);
      if (r.ok) { const j: any = await r.json(); const events: Ev[] = Array.isArray(j) ? j : (j.events ?? []); const stats = s?.ok ? await s.json().catch(() => undefined) : undefined; const out = { events, source: base + '/api/events', fetched_at: new Date().toISOString(), live: true, stats }; writeJson(cache, out); return out; }
    } catch { /* fall through to the cache */ }
  }
  const c = readJson<any>(cache); return c ? { ...c, live: false } : { events: [], source: 'none', fetched_at: new Date().toISOString(), live: false };
}

export type Funnel = { sent: number; opened: number; watched: number; checkout: number; paid: number; ads: string[] };
// Unit = the business (one ad sent; opened or not; watched through or not; paid or not), as in learn/bandit.ts.
export function funnels(ads: Ad[], events: Ev[], key: (a: Ad) => string | undefined, test: boolean): Record<string, Funnel> {
  const ev = events.filter((e) => !!e.test === test), by = new Map<string, Ev[]>();
  for (const e of ev) (by.get(e.slug) ?? by.set(e.slug, []).get(e.slug)!).push(e);
  const out: Record<string, Funnel> = {};
  for (const a of ads) {
    const k = key(a); if (!k) continue; const f = (out[k] ??= { sent: 0, opened: 0, watched: 0, checkout: 0, paid: 0, ads: [] });
    const es = by.get(a.slug) ?? [], has = (p: (e: Ev) => boolean) => es.some(p);
    const opened = has((e) => e.type === 'open' || e.type === 'play'), watched = has((e) => e.type === 'complete' || (e.type === 'progress' && (e.value ?? 0) >= 90));
    const checkout = has((e) => e.type === 'checkout_start'), paid = has((e) => e.type === 'paid');
    if (!a.has_preview && !opened) continue;
    f.sent++; f.ads.push(a.slug); if (opened || watched || checkout || paid) f.opened++; if (watched || paid) f.watched++; if (checkout || paid) f.checkout++; if (paid) f.paid++;
  }
  return out;
}

export function collectLedger() { return { rows: readJsonl<any>(RUNS + '/ledger.jsonl'), gpu: readJsonl<any>(RUNS + '/gpu/usage.jsonl') }; }

export function collectLearn() {
  const L = RUNS + '/learn', rounds: any[] = [];
  for (const r of ls(L)) {
    const dir = L + '/' + r; if (!existsSync(dir + '/timings.json') && !existsSync(dir + '/selection_a.json') && !existsSync(dir + '/results.json')) continue;
    const sel = readJson<any>(dir + '/selection_a.json'), res = readJson<any>(dir + '/results.json'), tm = readJson<any>(dir + '/timings.json');
    rounds.push({ round: r, selection: sel ? { score: sel.score, candidates: sel.candidates, passed_floor: sel.passed_floor, selected: sel.selected, judge_mean_all: sel.judge_mean_all, judge_mean_selected: sel.judge_mean_selected } : undefined, results: res, timings: tm, results_at: mtime(dir + '/results.json') });
  }
  return { arms: readJson<any>(L + '/arms.json'), summary: readJson<any>(L + '/summary.json'), rounds };
}

// The scout lane: a leak-free backtest on Keenable's Time Machine (who started paying for ads in the year after T0), today's ranking, and its monitors.
export function collectScout() {
  const dir = RUNS + '/scout', files = ls(dir), status = readText(REPO + '/status/scout.md');
  const bt = readJson<any>(dir + '/backtest.json'), nx = readJson<any>(dir + '/next.json'), mon = readJson<any>(dir + '/monitors.json');
  let prior: Record<string, number> | undefined, backtest: any;
  if (Array.isArray(bt?.rows) && bt.rows.length) {
    const seg: Record<string, { n: number; started_ads: number; video_ads: number; invests: number; prior: number }> = {};
    for (const r of bt.rows) { const g = (seg[r.segments?.[0] ?? 'unknown'] ??= { n: 0, started_ads: 0, video_ads: 0, invests: 0, prior: 1 }); g.n++; if (r.y?.started_ads) g.started_ads++; if (r.y?.video_ads) g.video_ads++; if (r.y?.invests) g.invests++; }
    const N = bt.rows.length, P = sum(Object.values(seg).map((g) => g.invests)), base = P / N, M = 20;       // shrink every segment to the pooled rate with the weight of 20 businesses
    prior = {}; if (base > 0) for (const [s, g] of Object.entries(seg)) { g.prior = r3(((g.invests + M * base) / (g.n + M)) / base); prior[s] = g.prior; }
    const main = bt.results?.[bt.main_label] ?? {}, pk = (k: number) => (main.precision_at_k ?? []).find((x: any) => x.k === k) ?? null;
    backtest = { file: dir + '/backtest.json', as_of: bt.as_of, labelled_at: bt.labelled_at, businesses: N, prior_label: 'invests (started paid ads or expanded, and did not close)', base_rate: r3(base), invests: P,
      started_ads: sum(Object.values(seg).map((g) => g.started_ads)), video_ads: sum(Object.values(seg).map((g) => g.video_ads)), segments: seg,
      model: { label: bt.main_label, features: bt.model?.features, weights_std: bt.model?.weights_std, auc: main.auc ?? null, precision_at_10: pk(10), precision_at_20: pk(20), note: bt.model_choice_note } };
  }
  const next = nx ? { generated_at: nx.generated_at, model: nx.model, counts: nx.counts, picks: (nx.picks ?? []).slice(0, 20).map((p: any) => ({ rank: p.rank, name: p.name, city: p.city, segment: p.segment, url: p.url ?? null, score: p.score, propensity: p.propensity, why_now: p.why_now, hunter_dossier: p.hunter_dossier ?? null })) } : undefined;
  const monitors = mon ? Object.entries<any>(mon).map(([name, m]) => ({ name, id: m?.id, created_at: m?.created_at })) : [];
  return { exists: !!status || files.length > 0, status_updated: mtime(REPO + '/status/scout.md'), files, prior, prior_is_ratio: true, prior_file: prior ? dir + '/backtest.json' : undefined, backtest, next, monitors, monitor_results: nx?.counts?.monitor_results ?? null, outcomes: readJsonl<any>(dir + '/outcomes.jsonl'), signal_weights: bt?.model?.weights_std, raw_keys: bt ? Object.keys(bt) : [] };
}

export function collectCandidates() { return readJsonl<any>(RUNS + '/hunter/candidates.jsonl'); }
export function collectFilmsDone() { return readJsonl<any>(RUNS + '/films/done.jsonl'); }
