// Leak-free backtest of Greenlight's targeting on Keenable Time Machine.
// T0 = 12 months ago. Universe and features come ONLY from /v1/time-machine/search with as_of=T0 (corpus and ranking rewound,
// every copy acquired_at <= T0). Labels come from today's web: live search with published_after=T0 (dated results) and the
// Meta Ad Library read through Keenable fetch + JSON schema. Then: logistic score fitted out-of-fold, precision@k vs random and naive.
import { adIsBy, parseAdPage, MARKET, DIRECTORY, OUT, L, tmSearch, search, fetchSchema, claude, parseJson, pool, norm, host, readJ, writeJ, cacheHits } from './lib.ts';
import { adUrl } from '../hunter/lib/ads.ts';

export const T0 = '2025-12-03T00:00:00Z';
const T0ms = Date.parse(T0);
export const GENERIC = new Set('the and of ja oy ab ltd ky tmi ravintola restaurant pizzeria pizza pizzas cafe kahvila coffee kahvi bakery leipomo konditoria sauna saunas helsinki rovaniemi lapland finland husky huskies reindeer farm farms safari safaris tours tour poro porotila kitchen bar bistro shop house co company & roastery paahtimo lappi'.split(' '));
export function tokens(name: string) { const t = norm(name).split(' ').filter(w => w.length > 1 && !GENERIC.has(w)); return t.length ? t : norm(name).split(' ').filter(Boolean); }
export function mentions(name: string, r: any) { const hay = ' ' + norm([r.title, r.snippet, r.url].join(' ')) + ' ' + norm(host(r.url)).replace(/ /g, '') + ' '; return tokens(name).every(t => hay.includes(' ' + t + ' ') || hay.includes(t)); }

const log = (s: string) => console.error('[scout backtest] ' + s);

// 1. universe as of T0: who existed on the web in our segments then
export async function universe(asOf = T0, f = OUT + '/bt_universe.json') {
  const AS = Date.parse(asOf);
  const cells = await pool(MARKET, 6, async m => {
    const res = (await pool(m.q, 3, q => tmSearch(q, asOf, { max_results: 50, snippet_max_length: 300 }).catch(e => ({ results: [], error: String(e) })))).flatMap((r: any, qi: number) => (r.results || []).map((x: any, k: number) => ({ ...x, q: m.q[qi], rank: k + 1 })));
    const lines = res.map((r: any, i: number) => i + ' | ' + r.url + ' | ' + (r.title || '').slice(0, 120) + ' | ' + (r.snippet || '').replace(/\s+/g, ' ').slice(0, 220)).join('\n');
    const prompt = 'These are web search results as the web was on ' + asOf.slice(0, 10) + ' for the segment "' + m.segment + '" in ' + m.city + ', Finland.\n' +
      'List every distinct, real, named business of this segment located in or around ' + m.city + ' that a result is about or names in its title or snippet. Tours (husky, reindeer, sauna) count only for operators that run their own tours/farm/sauna, not resellers or booking platforms.\n' +
      'Return ONLY a JSON array of objects: {"name": exact name as written in the results, "kind": "independent" | "chain" (franchise, national or international chain, hotel group outlet, more than 5 locations), "own_url": a result URL that is the business own website or null, "ids": [result numbers that mention it]}.\nNever invent a name that is not in the results. Skip listicles, platforms, tourist boards and media as businesses.\n\nRESULTS (number | url | title | snippet):\n' + lines;
    const ents = parseJson<any[]>(await claude(prompt, 'claude-fable-5-2', 12000)) || [];
    log(m.city + ' ' + m.segment + ': ' + res.length + ' results -> ' + ents.length + ' businesses');
    return { ...m, results: res.length, entities: ents.map(e => ({ ...e, city: m.city, segment: m.segment, universe_hits: (e.ids || []).length, best_rank: Math.min(...(e.ids || []).map((i: number) => res[i]?.rank || 99), 99), own_host: e.own_url ? host(e.own_url) : null })) };
  });
  const byKey = new Map<string, any>();
  for (const c of cells) for (const e of c.entities) { const k = c.city + '|' + tokens(e.name).join(' '); const ex = byKey.get(k); if (ex) { ex.universe_hits += e.universe_hits; ex.segments = [...new Set([...ex.segments, e.segment])]; ex.best_rank = Math.min(ex.best_rank, e.best_rank); ex.own_host ||= e.own_host; } else byKey.set(k, { ...e, key: k, segments: [e.segment] }); }
  const ents = [...byKey.values()];
  const out = { as_of: asOf, cells: cells.map(c => ({ city: c.city, segment: c.segment, queries: c.q, results: c.results, businesses: c.entities.length })), entities: ents };
  writeJ(f, out); return out;
}

// 2. features known on T0 (time machine only)
const NEWRX = /\b(new|opened|opening|now open|grand opening|avattu|avasi|avaa|avautuu|uusi|uuden|launch|lanseera)\b/i;
const SEASRX = /\b(christmas|xmas|joulu\w*|winter|talvi\w*|season\w*|kausi|summer menu|kesä\w*|easter|pääsiäi\w*|seasonal)\b/i;
const PRESSRX = /(yle\.fi|hs\.fi|iltalehti|is\.fi|lapinkansa|kaleva|city\.fi|helsinkitimes|timeout|nyt\.fi|ravintolauutiset|maaseuduntulevaisuus)/;
export async function featuresT0(e: any, asOf = T0) {
  const T0ms = Date.parse(asOf);
  const r = await tmSearch(e.name + ' ' + e.city, asOf, { max_results: 50, snippet_max_length: 300 }).catch(() => ({ results: [] }));
  const hits = (r.results || []).filter((x: any) => mentions(e.name, x));
  const dates = hits.map((x: any) => Date.parse(x.published_at || x.acquired_at)).filter((t: number) => t && t <= T0ms);
  const pub = hits.map((x: any) => Date.parse(x.published_at)).filter((t: number) => t && t <= T0ms);
  const doms = new Set(hits.map((x: any) => host(x.url).split('.').slice(-2).join('.')));
  const text = hits.map((x: any) => (x.title || '') + ' ' + (x.snippet || '')).join(' \n ');
  return {
    t0_results: (r.results || []).length,
    mentions_t0: hits.length,
    domains_t0: doms.size,
    has_tripadvisor: hits.some((x: any) => /tripadvisor/.test(x.url)) ? 1 : 0,
    has_delivery: hits.some((x: any) => /wolt|foodora/.test(x.url)) ? 1 : 0,
    has_own_site: e.own_host || hits.some((x: any) => !DIRECTORY.test(host(x.url)) && tokens(e.name).some(t => norm(host(x.url)).replace(/ /g, '').includes(t))) ? 1 : 0,
    days_since_newest: dates.length ? Math.round((T0ms - Math.max(...dates)) / 86400000) : 9999,
    recent180: pub.filter((t: number) => T0ms - t < 180 * 86400000).length,
    age_years: pub.length ? Math.round((T0ms - Math.min(...pub)) / 3.15e10 * 10) / 10 : 0,
    new_signal: NEWRX.test(text) ? 1 : 0,
    seasonal_signal: SEASRX.test(text) ? 1 : 0,
    press_t0: hits.filter((x: any) => PRESSRX.test(x.url)).length,
    video_t0: hits.some((x: any) => /youtube|tiktok|vimeo|instagram\.com\/(reel|p)\//.test(x.url)) ? 1 : 0,
    evidence_t0: hits.slice(0, 4).map((x: any) => ({ url: x.url, title: x.title, published_at: x.published_at, acquired_at: x.acquired_at })),
  };
}

// 3. labels from today: dated live results since T0 + Meta Ad Library
const EXPRX = /(second (location|restaurant|cafe|shop|bakery)|new location|another location|opens? (a )?new|toinen (ravintola|kahvila|myymälä|toimipiste)|uusi toimipiste|avaa uuden|avasi uuden|laajen\w*|expan\w*)/i;
const CLOSERX = /(permanently closed|closed for good|has closed|suljettu pysyvästi|lopettaa|lopetti|konkurssi|bankrupt|sulkee ovensa|closing down)/i;
export async function labelsToday(e: any) {
  const r = await search(e.name + ' ' + e.city, { max_results: 20, snippet_max_length: 300, published_after: T0.slice(0, 10) }).catch(() => ({ results: [] }));
  const hits = (r.results || []).filter((x: any) => mentions(e.name, x) && x.published_at && Date.parse(x.published_at) > T0ms);
  const text = hits.map((x: any) => (x.title || '') + ' ' + (x.snippet || '')).join(' \n ');
  const exp = hits.find((x: any) => EXPRX.test((x.title || '') + ' ' + (x.snippet || '')));
  const clo = hits.find((x: any) => CLOSERX.test((x.title || '') + ' ' + (x.snippet || '')));
  return { new_pages_since: hits.length, expanded: exp ? 1 : 0, expanded_evidence: exp ? { url: exp.url, title: exp.title, published_at: exp.published_at } : null, closed: clo ? 1 : 0, closed_evidence: clo ? { url: clo.url, title: clo.title, published_at: clo.published_at } : null, since_sample: hits.slice(0, 3).map((x: any) => ({ url: x.url, title: x.title, published_at: x.published_at, acquired_at: x.acquired_at })) };
}
const AD_SCHEMA = { type: 'object', properties: {
  results_count: { type: 'integer', description: 'the number of results the Ad Library says it found, 0 if none' },
  ads: { type: 'array', items: { type: 'object', properties: {
    advertiser: { type: 'string', description: 'the Facebook/Instagram page name shown as the advertiser of this ad' },
    started_running: { type: 'string', description: 'the "Started running on" date as YYYY-MM-DD' },
    is_video: { type: 'boolean', description: 'true when the ad creative is a video' },
    library_id: { type: 'string' } } } } } };
export async function adsToday(ents: any[]) {
  const chunks: any[][] = []; for (let i = 0; i < ents.length; i += 20) chunks.push(ents.slice(i, i + 20));
  await pool(chunks, 4, async ch => {
    const urls = ch.map(e => adUrl(e.name));
    const r = await fetchSchema(urls, AD_SCHEMA, { retrieval: { max_age_hours: 24 } }).catch(err => ({ results: [], error: String(err) }));
    ch.forEach((e, i) => {
      const p = (r.results || []).find((x: any) => x.url === urls[i]) || (r.results || [])[i];
      const c = parseAdPage(p);
      if (!c.ok) { e.ads = { read: false, error: p?.error?.code || (r as any).error || 'no result' }; return; }
      const own = c.ads.filter(a => adIsBy(a, e.name, tokens(e.name), e.own_host, GENERIC));
      const after = own.filter(a => Date.parse(a.started) > T0ms), before = own.filter(a => Date.parse(a.started) <= T0ms);
      e.ads = { read: true, url: urls[i], results_count: c.total, truncated: c.truncated, own_active: own.length, advertiser: own[0]?.advertiser || null, started_after_t0: after.length, started_before_t0: before.length, video_after_t0: after.filter(a => a.video).length, first_after: after.map(a => a.started).sort()[0] || null, library_ids: own.slice(0, 5).map(a => a.id) };
    });
  });
}

// 3b. were they already advertising at T0? The active-only read cannot tell (an advertiser that rotates creatives looks like a new starter).
// Read the Ad Library again with active_status=all and start_date[max]=T0: any ad of theirs that started on or before T0 and is still listed
// (Meta lists EU ads for one year after their last delivery) means "advertiser at T0", not "started after T0".
export async function priorAds(ents: any[]) {
  const T0d = T0.slice(0, 10);
  const chunks: any[][] = []; for (let i = 0; i < ents.length; i += 20) chunks.push(ents.slice(i, i + 20));
  await pool(chunks, 2, async ch => {
    const urls = ch.map(e => adUrl(e.name, 'FI', T0d).replace('active_status=active', 'active_status=all'));
    const r = await fetchSchema(urls, AD_SCHEMA, { retrieval: { max_age_hours: 24 } }).catch(err => ({ results: [], error: String(err) }));
    ch.forEach((e, i) => {
      const p = (r.results || []).find((x: any) => x.url === urls[i]) || (r.results || [])[i];
      const c = parseAdPage(p);
      if (!c.ok) { e.ads.prior = { read: false, url: urls[i], error: p?.error?.code || (r as any).error || 'no result' }; return; }
      const own = c.ads.filter(a => adIsBy(a, e.name, tokens(e.name), e.own_host, GENERIC)); const before = own.filter(a => Date.parse(a.started) <= T0ms);
      e.ads.prior = { read: true, conclusive: own.length > 0 || (c.total != null && c.total > 0 && c.ads.length >= c.total && !c.truncated), url: urls[i], results_count: c.total, parsed: c.ads.length, truncated: c.truncated, own_listed: own.length, own_started_on_or_before_t0: before.length, earliest_started: before.map(a => a.started).sort()[0] || null, library_ids: before.slice(0, 5).map(a => a.id) };
    });
  });
}

// 4. fit + evaluate
export const FEATS = ['mentions_t0', 'domains_t0', 'has_tripadvisor', 'has_delivery', 'has_own_site', 'fresh180', 'recent180', 'age_years', 'new_signal', 'seasonal_signal', 'press_t0', 'video_t0', 'universe_hits', 'top10'];
export function featVec(e: any) {
  const f = e.f;
  const v: Record<string, number> = { mentions_t0: Math.log1p(f.mentions_t0), domains_t0: Math.log1p(f.domains_t0), has_tripadvisor: f.has_tripadvisor, has_delivery: f.has_delivery, has_own_site: f.has_own_site,
    fresh180: f.days_since_newest <= 180 ? 1 : 0, recent180: Math.log1p(f.recent180), age_years: Math.min(f.age_years, 15) / 5, new_signal: f.new_signal, seasonal_signal: f.seasonal_signal, press_t0: Math.log1p(f.press_t0), video_t0: f.video_t0,
    universe_hits: Math.log1p(e.universe_hits || 0), top10: (e.best_rank || 99) <= 10 ? 1 : 0 };
  return FEATS.map(k => v[k] ?? 0);
}
function fitLogit(X: number[][], y: number[], l2 = 1.0, balance = true, iters = 600, lr = 0.3) {
  const d = X[0].length; const w = new Array(d).fill(0); let b = 0; const n = X.length;
  const pos = y.reduce((a, c) => a + c, 0); const wPos = balance && pos ? (n - pos) / pos : 1; // class balance
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) { const z = b + X[i].reduce((a, x, j) => a + x * w[j], 0); const p = 1 / (1 + Math.exp(-z)); const s = (y[i] ? wPos : 1) * (p - y[i]); for (let j = 0; j < d; j++) gw[j] += s * X[i][j]; gb += s; }
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / n + l2 * w[j] / n); b -= lr * gb / n;
  }
  return { w, b };
}
function standardize(X: number[][]) { const d = X[0].length; const mu = Array.from({ length: d }, (_, j) => X.reduce((a, r) => a + r[j], 0) / X.length); const sd = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((a, r) => a + (r[j] - mu[j]) ** 2, 0) / X.length) || 1); return { Z: X.map(r => r.map((x, j) => (x - mu[j]) / sd[j])), mu, sd }; }
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }
function shuffled(n: number, R: () => number) { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }   // Fisher-Yates (sort(() => R() - 0.5) is biased)
function precAt(scores: number[], y: number[], k: number) { const idx = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, k); return idx.reduce((a, [, i]) => a + y[i], 0) / k; }
function auc(scores: number[], y: number[]) { let num = 0, den = 0; for (let i = 0; i < y.length; i++) if (y[i]) for (let j = 0; j < y.length; j++) if (!y[j]) { den++; num += scores[i] > scores[j] ? 1 : scores[i] === scores[j] ? 0.5 : 0; } return den ? num / den : null; }
export const COMPACT = ['mentions_t0', 'universe_hits', 'new_signal', 'fresh180', 'video_t0'];
export function evaluate(rows: any[], label: string, feats: string[] = FEATS, l2 = 1.0, balance = true) {
  const idx = feats.map(f => FEATS.indexOf(f));
  const X = rows.map(r => { const v = featVec(r); return idx.map(j => v[j]); }), y = rows.map(r => r.y[label]); const n = y.length, pos = y.reduce((a, c) => a + c, 0);
  const R = rng(7); const reps = 20, K = 5; const oof = new Array(n).fill(0);
  for (let rep = 0; rep < reps; rep++) {
    const order = shuffled(n, R);
    for (let k = 0; k < K; k++) {
      const test = new Set(order.filter((_, i) => i % K === k)); const tr = [...Array(n).keys()].filter(i => !test.has(i));
      const { Z, mu, sd } = standardize(tr.map(i => X[i])); const m = fitLogit(Z, tr.map(i => y[i]), l2, balance);
      for (const i of test) { const z = X[i].map((x, j) => (x - mu[j]) / sd[j]); oof[i] += (m.b + z.reduce((a, x, j) => a + x * m.w[j], 0)) / reps; }
    }
  }
  const naive = rows.map(r => r.f.mentions_t0 + 0.01 * (r.universe_hits || 0));
  const ks = [10, 20, 30].filter(k => k < n);
  const randP = ks.map(k => { const R2 = rng(11); let s = 0; const sims = 2000; const v: number[] = []; for (let t = 0; t < sims; t++) { const pick = shuffled(n, R2).slice(0, k); const p = pick.reduce((a, i) => a + y[i], 0) / k; s += p; v.push(p); } v.sort((a, b) => a - b); return { k, mean: Math.round(s / sims * 1000) / 1000, p95: v[Math.floor(sims * 0.95)] }; });
  const full = standardize(X); const mfull = fitLogit(full.Z, y, l2, balance);
  return {
    label, model: { features: feats, l2, class_balance: balance }, n, positives: pos, base_rate: Math.round(pos / n * 1000) / 1000,
    precision_at_k: ks.map((k, i) => ({ k, scout_oof: precAt(oof, y, k), naive_mentions: precAt(naive, y, k), random_mean: randP[i].mean, random_p95: randP[i].p95 })),
    auc: { scout_oof: auc(oof, y) && Math.round(auc(oof, y)! * 1000) / 1000, naive_mentions: auc(naive, y) && Math.round(auc(naive, y)! * 1000) / 1000 },
    weights_std: Object.fromEntries(feats.map((k, j) => [k, Math.round(mfull.w[j] * 1000) / 1000])), intercept: Math.round(mfull.b * 1000) / 1000, mu: full.mu, sd: full.sd,
    oof_scores: oof,
  };
}

export async function runBacktest(o: { maxPerCell?: number } = {}) {
  const t0 = Date.now();
  const U = readJ(OUT + '/bt_universe.json') || await universe();
  let ents = U.entities.filter((e: any) => e.kind === 'independent');
  log('universe: ' + U.entities.length + ' businesses, ' + ents.length + ' independent');
  await pool(ents, 12, async (e: any) => { e.f = await featuresT0(e); e.l = await labelsToday(e); });
  await adsToday(ents);
  await priorAds(ents.filter((e: any) => e.ads?.read && e.ads.own_active > 0 && !(e.ads.started_before_t0 > 0)));
  const rows = ents.filter((e: any) => e.f.mentions_t0 > 0);   // must be visible on the web as of T0
  for (const e of rows) {
    const a = e.ads || {};
    e.y = { started_ads: a.read && a.started_after_t0 > 0 && !a.started_before_t0 ? 1 : 0, video_ads: a.read && a.video_after_t0 > 0 && !a.started_before_t0 ? 1 : 0, expanded: e.l.expanded, closed: e.l.closed, grew_web: e.l.new_pages_since >= 5 ? 1 : 0 };
    e.y.invests = (e.y.started_ads || e.y.expanded) && !e.y.closed ? 1 : 0;
    // strict label: runs ads now AND the all-status read found no ad of theirs from on or before T0. prior_at_t0 = found one (advertiser at T0, not a new starter).
    e.y.prior_at_t0 = a.prior?.read && a.prior.own_started_on_or_before_t0 > 0 ? 1 : 0;
    e.y.prior_unknown = e.y.started_ads && !a.prior?.read ? 1 : 0;
    e.y.prior_inconclusive = e.y.started_ads && a.prior?.read && !a.prior.conclusive ? 1 : 0;   // page showed zero results or ads the parser could not attribute
    e.y.new_advertiser = e.y.started_ads && a.prior?.read && !e.y.prior_at_t0 ? 1 : 0;   // UPPER bound: includes the inconclusive reads
  }
  // univariate screen: every raw T0 feature used alone as a ranking (no fitting, so no overfit); ties broken at random, averaged over 200 shuffles
  const univariate: any = {};
  for (const lab of ['started_ads', 'invests']) {
    const yv = rows.filter((e: any) => e.ads?.read && !(e.ads?.started_before_t0 > 0)).map((e: any) => e.y[lab]);
    const er = rows.filter((e: any) => e.ads?.read && !(e.ads?.started_before_t0 > 0));
    univariate[lab] = Object.fromEntries(FEATS.map((k, j) => { const s = er.map((e: any) => featVec(e)[j]); const R3 = rng(5); let p10 = 0, p20 = 0; for (let t = 0; t < 200; t++) { const sj = s.map(v => v + R3() * 1e-6); p10 += precAt(sj, yv, 10); p20 += precAt(sj, yv, 20); } return [k, { auc: Math.round((auc(s, yv) || 0) * 1000) / 1000, p_at_10: Math.round(p10 / 200 * 1000) / 1000, p_at_20: Math.round(p20 / 200 * 1000) / 1000 }]; }));
  }
  // the visibility gate: positive rate by quartile of T0 web mentions (no fitting), and top half vs bottom half with a one-sided Fisher exact test
  const gateOf = (lab: string, keep: (e: any) => boolean = () => true) => {
    const er = rows.filter((e: any) => e.ads?.read && !(e.ads?.started_before_t0 > 0) && keep(e)); const ms = er.map((e: any) => e.f.mentions_t0).sort((a: number, b: number) => a - b);
    const q = [0.25, 0.5, 0.75].map(p => ms[Math.floor(p * ms.length)]); const edges = [-1, ...q, 1e9];
    const bins = edges.slice(0, -1).map((lo, i) => { const rs = er.filter((e: any) => e.f.mentions_t0 > lo && e.f.mentions_t0 <= edges[i + 1]); return { mentions_gt: lo, mentions_le: edges[i + 1] >= 1e9 ? null : edges[i + 1], n: rs.length, started_ads: rs.filter((e: any) => e.y[lab]).length, invests: rs.filter((e: any) => e.y.invests).length, rate_started_ads: Math.round(rs.filter((e: any) => e.y[lab]).length / Math.max(1, rs.length) * 1000) / 1000 }; });
    const top = er.filter((e: any) => e.f.mentions_t0 > q[1]), bot = er.filter((e: any) => e.f.mentions_t0 <= q[1]);
    const a = top.filter((e: any) => e.y[lab]).length, b = top.length - a, c = bot.filter((e: any) => e.y[lab]).length, d = bot.length - c;
    const lf = (n: number) => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };
    const hyp = (x: number) => Math.exp(lf(a + b) + lf(c + d) + lf(a + c) + lf(b + d) - lf(a + b + c + d) - lf(x) - lf(a + b - x) - lf(a + c - x) - lf(d - a + x));
    let p = 0; for (let x = a; x <= Math.min(a + b, a + c); x++) p += hyp(x);
    return { label: lab, n: er.length, quartile_edges_mentions_t0: q, bins, top_half: { n: top.length, started_ads: a, rate: Math.round(a / top.length * 1000) / 1000 }, bottom_half: { n: bot.length, started_ads: c, rate: Math.round(c / bot.length * 1000) / 1000 }, fisher_one_sided_p: Math.round(p * 10000) / 10000, fisher_bonferroni_14_features: Math.min(1, Math.round(p * 14 * 10000) / 10000) };
  };
  const gate = gateOf('started_ads');
  // the same split on the strict label, with the businesses that were advertisers at T0 (or could not be checked) taken out of the sample
  const gate_new_advertiser = gateOf('new_advertiser', (e: any) => !e.y.prior_at_t0 && !e.y.prior_unknown);
  // per city, and without ad pages cut at 20,000 characters (their negatives are unreliable)
  const gate_checks = { Helsinki: gateOf('started_ads', (e: any) => e.city === 'Helsinki'), Rovaniemi: gateOf('started_ads', (e: any) => e.city === 'Rovaniemi'), ad_page_not_truncated: gateOf('started_ads', (e: any) => !e.ads?.truncated) };
  const already = rows.filter((e: any) => e.ads?.started_before_t0 > 0).length;
  const evalRows = rows.filter((e: any) => e.ads?.read && !(e.ads?.started_before_t0 > 0));
  // three models per label, all scored out-of-fold (5-fold x 20 repeats); the one used downstream is chosen by out-of-fold P@20 on started_ads
  const variants: [string, string[], number, boolean][] = [['full_weak', FEATS, 1, true], ['full_l2', FEATS, 30, false], ['compact_l2', COMPACT, 30, false], ['visibility', ['mentions_t0'], 30, false], ['visibility_plus', ['mentions_t0', 'new_signal', 'video_t0', 'fresh180'], 30, false]];
  const res: any = {};
  for (const lab of ['started_ads', 'invests', 'video_ads']) for (const [nm, fs, l2, bal] of variants) res[lab + ':' + nm] = evaluate(evalRows, lab, fs, l2, bal);
  const best = variants.map(v => v[0]).sort((a, b) => (res['started_ads:' + b].precision_at_k[1].scout_oof - res['started_ads:' + a].precision_at_k[1].scout_oof) || (res['started_ads:' + b].auc.scout_oof - res['started_ads:' + a].auc.scout_oof))[0];
  const main = 'started_ads:' + best;
  const out = {
    what: 'Leak-free backtest of who to make an ad for. Universe + features from Keenable Time Machine search as_of ' + T0 + ' only; labels from today (live search published_after T0, Meta Ad Library via Keenable fetch+schema).',
    as_of: T0, labelled_at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000),
    market: U.cells,
    gate, gate_new_advertiser, gate_checks,
    caveats: ['started_ads is read from ACTIVE ads only: it means "runs a Meta ad today and none of the active ones is older than T0". It cannot tell a new advertiser from one that rotates creatives; new_advertiser adds the all-status read and is the stricter label.', 'mentions_t0 = how many of the top 50 Time Machine results for "name city" contain the name (substring match, capped at 50); it was the best of 14 features screened, so the p-value is also given x14.', 'Ad Library pages are cut at 20,000 characters: a negative on a truncated page is not reliable.', 'video = the word "video" or a player timestamp in the ad block, or Keenable schema is_video: a text heuristic.'],
    univariate,
    per_city: Object.fromEntries(['Helsinki', 'Rovaniemi'].map(c => { const rs = evalRows.filter((e: any) => e.city === c); return [c, { n: rs.length, started_ads: rs.filter((e: any) => e.y.started_ads).length, invests: rs.filter((e: any) => e.y.invests).length }]; })),
    top_by_visibility_t0: [...evalRows].sort((a: any, b: any) => b.f.mentions_t0 - a.f.mentions_t0).slice(0, 20).map((e: any) => ({ name: e.name, city: e.city, mentions_t0: e.f.mentions_t0, started_ads: e.y.started_ads, video_ads: e.y.video_ads, expanded: e.y.expanded, advertiser: e.ads?.advertiser, first_ad_after_t0: e.ads?.first_after })),
    positives: evalRows.filter((e: any) => e.y.started_ads).map((e: any) => ({ name: e.name, city: e.city, mentions_t0: e.f.mentions_t0, advertiser: e.ads?.advertiser, first_ad_after_t0: e.ads?.first_after, video: e.y.video_ads, new_advertiser: e.y.new_advertiser, prior_at_t0: e.y.prior_at_t0, prior: e.ads?.prior || null, ad_page_truncated: !!e.ads?.truncated, library_ids: e.ads?.library_ids, ad_search: e.ads?.url })),
    counts: { businesses_found_t0: U.entities.length, independent: ents.length, visible_t0: rows.length, already_advertising_at_t0: already, ad_library_read: rows.filter((e: any) => e.ads?.read).length, evaluated: evalRows.length, ad_page_truncated: evalRows.filter((e: any) => e.ads?.truncated).length, prior_ads_checked: evalRows.filter((e: any) => e.ads?.prior?.read).length, advertiser_at_t0_found_by_all_status_read: evalRows.filter((e: any) => e.y.prior_at_t0).length, prior_unknown: evalRows.filter((e: any) => e.y.prior_unknown).length, prior_read_inconclusive: evalRows.filter((e: any) => e.y.prior_inconclusive).length,
      labels: Object.fromEntries(['started_ads', 'new_advertiser', 'video_ads', 'expanded', 'closed', 'grew_web', 'invests'].map(k => [k, evalRows.filter((e: any) => e.y[k]).length])) },
    main_label: main, model_choice_note: 'chosen among 5 variants by out-of-fold P@20 on started_ads: mild selection optimism, disclosed',
    label_definitions: { started_ads: 'runs a Meta ad today (any format) and none of its ACTIVE ads started on or before T0; not proof that it first advertised after T0', new_advertiser: 'UPPER BOUND (inconclusive reads count as new): started_ads, and the Ad Library read with active_status=all and start_date[max]=T0 lists no ad of theirs (Meta keeps EU ads one year after last delivery, so ads that stopped before T0 are invisible)', video_ads: 'same, video creative', expanded: 'a dated page published after T0 about a new/second location or expansion', closed: 'a dated page after T0 saying it closed', invests: 'started_ads or expanded, and not closed' },
    results: Object.fromEntries(Object.entries(res).map(([k, v]: any) => [k, { ...v, oof_scores: undefined, mu: undefined, sd: undefined }])),
    model: { label: main, features: res[main].model.features, weights_std: res[main].weights_std, intercept: res[main].intercept, mu: res[main].mu, sd: res[main].sd },
    rows: evalRows.map((e: any, i: number) => ({ name: e.name, city: e.city, segments: e.segments, own_host: e.own_host, f: { ...e.f, evidence_t0: undefined }, evidence_t0: e.f.evidence_t0, y: e.y, ads: e.ads, since: e.l.since_sample, expanded_evidence: e.l.expanded_evidence, closed_evidence: e.l.closed_evidence, oof_score: Math.round(res[main].oof_scores[i] * 1000) / 1000 })).sort((a: any, b: any) => b.oof_score - a.oof_score),
    keenable: { calls_this_run: L.calls, cost_usd_this_run: L.cost, cache_hits: cacheHits },
  };
  writeJ(OUT + '/backtest.json', out);
  return out;
}
