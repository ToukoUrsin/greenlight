// Who to film next, and why now. Today's universe (Time Machine search at the current hour, same procedure as the backtest),
// gated and weighted by the backtest's visibility-quartile rates (no fitted weights: they did not beat random), then a dated reason to buy now: live search with published_after
// (published_at + acquired_at on every hit), the business's own site read with Keenable fetch + JSON schema, a Keenable topic
// monitor for Lapland/Helsinki small-business news, and the hunter's monitor triggers. -> RUNS/scout/next.json
import { adIsBy, parseAdPage, OUT, L, search, fetchSchema, claude, parseJson, pool, norm, host, readJ, writeJ, cacheHits, MARKET } from './lib.ts';
import { GENERIC, universe, featuresT0, featVec, tokens, mentions, FEATS } from './backtest.ts';
import { adUrl } from '../hunter/lib/ads.ts';
import { kreq, kget } from '../hunter/lib/keenable.ts';
import { existsSync, readFileSync, appendFileSync, readdirSync } from 'fs';

const log = (s: string) => console.error('[scout next] ' + s);
const HOUR = new Date(Math.floor(Date.now() / 3600000) * 3600000 - 3600000).toISOString().replace('.000', '');
const TRIGGER_DAYS = 45;

const SITE_SCHEMA = { type: 'object', properties: {
  business_name: { type: 'string' },
  makes_or_serves_own: { type: 'boolean', description: 'true if they make or serve their own product or run their own experience (kitchen, bakery, roastery, sauna, own dogs/reindeer farm), false for resellers, booking agents, chains' },
  newest_item: { type: 'string', description: 'the newest dated thing on the page: new product, seasonal menu, event, opening, award or press mention, one sentence, in English' },
  newest_item_date: { type: 'string', description: 'its date as YYYY-MM-DD if the page states one, else empty' },
  seasonal_now: { type: 'string', description: 'a Christmas, winter or December product, menu, tour or offer on the page right now, with its price if shown; empty if none' },
  phone: { type: 'string', description: 'public phone number shown on the page' },
  email: { type: 'string', description: 'public email shown on the page' },
  address: { type: 'string' },
  still_operating: { type: 'boolean' } } };
const AD_SCHEMA = { type: 'object', properties: { ads: { type: 'array', items: { type: 'object', properties: { advertiser: { type: 'string' }, started_running: { type: 'string', description: 'YYYY-MM-DD' }, is_video: { type: 'boolean' }, library_id: { type: 'string' } } } } } };

// a Keenable topic monitor for the market the team calls tomorrow (free; results arrive for pages crawled after creation)
async function monitor() {
  const f = OUT + '/monitors.json'; const st = readJ(f, {});
  const topics = [
    { key: 'lapland-local-news', query: 'a restaurant, cafe, bakery, pizzeria, sauna, husky farm or reindeer farm in Rovaniemi or Lapland announces a new menu, seasonal product, tour, opening, award or renovation' },
    { key: 'helsinki-food-news', query: 'a small independent restaurant, cafe, bakery, pizzeria or sauna in Helsinki announces a new menu, seasonal product, opening, award or new location' },
  ];
  const out: any[] = [];
  for (const t of topics) {
    try {
      if (!st[t.key]) {
        const m = await kreq('POST', '/v1/monitors', { name: 'greenlight-scout-' + t.key, search: { query: t.query, max_results: 25 }, schedule: { type: 'interval', value: '30m' }, output_schema: { type: 'object', properties: { business_name: { type: 'string' }, website: { type: 'string' }, city: { type: 'string' }, what_is_new: { type: 'string' } } }, metadata: { app: 'greenlight', lane: 'scout', topic: t.key } }, { 'Idempotency-Key': 'greenlight-scout-' + t.key + '-v1' });
        st[t.key] = { id: m.id, created_at: new Date().toISOString(), query: t.query }; writeJ(f, st);
        appendFileSync(OUT + '/keenable_log.jsonl', JSON.stringify({ at: new Date().toISOString(), endpoint: '/v1/monitors', arg: t.key, ms: 0, cost_usd: 0, ok: true, feature: 'monitor-create', lane: 'scout' }) + '\n');
      }
      const r = await kget('/v1/monitors/' + st[t.key].id + '/results?limit=50').catch(() => ({ results: [] }));
      appendFileSync(OUT + '/keenable_log.jsonl', JSON.stringify({ at: new Date().toISOString(), endpoint: '/v1/monitors/results', arg: t.key, ms: 0, cost_usd: 0, ok: true, feature: 'monitor-results', lane: 'scout' }) + '\n');
      for (const x of r.results || r.data || []) out.push({ monitor: t.key, url: x.url, title: x.title, summary: x.summary, published_at: x.published_at, matched_at: x.matched_at || x.created_at, structured: x.output?.structured || x.structured || null });
    } catch (e) { log('monitor ' + t.key + ': ' + String(e).slice(0, 200)); }
  }
  return { monitors: Object.fromEntries(Object.entries(st).map(([k, v]: any) => [k, v.id])), results: out };
}

const sig = (z: number) => 1 / (1 + Math.exp(-z));
export async function runNext(o: { n?: number; city?: string } = {}) {
  const t0 = Date.now(); const n = o.n || 15;
  const bt = readJ(OUT + '/backtest.json');
  const model = bt?.model; const gate = bt?.gate; const maxRate = gate ? Math.max(...gate.bins.map((b: any) => b.rate_started_ads)) || 1 : 1;
  const uf = OUT + '/next_universe.json';
  const U = (existsSync(uf) && Date.now() - Date.parse(readJ(uf).as_of) < 8 * 3600000) ? readJ(uf) : await universe(HOUR, uf);
  let ents = U.entities.filter((e: any) => e.kind === 'independent' && (!o.city || e.city === o.city));
  log('today: ' + U.entities.length + ' businesses, ' + ents.length + ' independent');
  const since = new Date(Date.now() - TRIGGER_DAYS * 86400000).toISOString().slice(0, 10);
  await pool(ents, 12, async (e: any) => {
    e.f = await featuresT0(e, U.as_of);
    const r = await search(e.name + ' ' + e.city, { max_results: 10, snippet_max_length: 300, published_after: since }).catch(() => ({ results: [] }));
    const res = r.results || [];
    e.card = res.find((x: any) => /cards\.keenable\.ai/.test(x.url) && mentions(e.name, x)) ? { url: res.find((x: any) => /cards\.keenable\.ai/.test(x.url) && mentions(e.name, x)).url, text: (res.find((x: any) => /cards\.keenable\.ai/.test(x.url) && mentions(e.name, x)).snippet || '').slice(0, 400) } : null;
    // cards.keenable.ai are business cards built at query time (published_at = now): facts, not news, so never a trigger
    e.dated = res.filter((x: any) => x.published_at && !/cards\.keenable\.ai/.test(x.url) && mentions(e.name, x)).map((x: any) => ({ url: x.url, title: x.title, snippet: (x.snippet || '').slice(0, 300), published_at: x.published_at, acquired_at: x.acquired_at }));
  });
  for (const e of ents) {
    // propensity = the backtest's measured rate of starting paid ads for this visibility quartile (no fitted weights: they did not beat this)
    const bin = gate ? gate.bins.find((b: any) => e.f.mentions_t0 > b.mentions_gt && (b.mentions_le == null || e.f.mentions_t0 <= b.mentions_le)) : null;
    e.propensity = bin ? bin.rate_started_ads : 0.05; e.visibility_quartile = bin ? gate.bins.indexOf(bin) + 1 : null;
  }
  // own sites, 20 per Keenable fetch with a schema
  const withSite = ents.filter((e: any) => e.own_host);
  for (let i = 0; i < withSite.length; i += 20) {}
  const chunks: any[][] = []; for (let i = 0; i < withSite.length; i += 20) chunks.push(withSite.slice(i, i + 20));
  await pool(chunks, 4, async ch => {
    const urls = ch.map((e: any) => 'https://' + e.own_host + '/');
    const r = await fetchSchema(urls, SITE_SCHEMA, { retrieval: { max_age_hours: 72 } }).catch(() => ({ results: [] }));
    ch.forEach((e: any, i: number) => { const p = (r.results || []).find((x: any) => x.url === urls[i] || host(x.url) === e.own_host); const c = p?.structured || null;
      if (c) { const digits = String(p?.content || '').replace(/\D/g, ''); const ph = String(c.phone || '').replace(/\D/g, '').replace(/^358/, '0'); if (ph && !(digits.includes(ph) || digits.includes(ph.replace(/^0/, '358')))) { c.phone_unverified = c.phone; c.phone = ''; } if (c.email && !String(p?.content || '').toLowerCase().replace(/\s*\(at\)\s*|\s*\[at\]\s*|\s@\s/g, '@').includes(String(c.email).toLowerCase())) { c.email_unverified = c.email; c.email = ''; } }
      e.site = c ? { ...c, url: urls[i], fetched_at: new Date().toISOString(), published_at: p?.published_at, acquired_at: p?.acquired_at } : null; });
  });
  // monitor results + hunter's triggers, matched by name
  const mon = await monitor();
  const hunterTrig = existsSync('/bulk3/runs/arctichack/hunter/triggers.jsonl') ? readFileSync('/bulk3/runs/arctichack/hunter/triggers.jsonl', 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  const nowMs = Date.now();
  for (const e of ents) {
    const cands: any[] = [];
    for (const d of e.dated) cands.push({ via: 'keenable-search published_after', text: d.title, detail: d.snippet, url: d.url, published_at: d.published_at, acquired_at: d.acquired_at });
    for (const c of cands) if (Date.parse(c.published_at) > nowMs + 3600000) c.future = true;
    if (e.site?.newest_item && e.site.newest_item_date && Date.parse(e.site.newest_item_date) > nowMs - TRIGGER_DAYS * 86400000 && Date.parse(e.site.newest_item_date) <= nowMs) cands.push({ via: 'keenable-fetch schema (own site)', text: e.site.newest_item, url: e.site.url, published_at: new Date(Date.parse(e.site.newest_item_date)).toISOString(), acquired_at: e.site.acquired_at });
    for (const m of mon.results) if (mentions(e.name, { title: m.title, snippet: (m.summary || '') + ' ' + (m.structured?.business_name || ''), url: m.url })) cands.push({ via: 'keenable-monitor ' + m.monitor, text: m.structured?.what_is_new || m.title, url: m.url, published_at: m.published_at, acquired_at: m.matched_at });
    for (const t of hunterTrig) if (mentions(e.name, { title: t.title, snippet: (t.summary || '') + ' ' + (t.structured?.business_name || ''), url: t.url })) cands.push({ via: 'hunter monitor/backfill', text: t.structured?.what_is_new || t.title, url: t.url, published_at: t.published_at, acquired_at: t.at });
    const okc = cands.filter(c => !c.future && Date.parse(c.published_at) > nowMs - TRIGGER_DAYS * 86400000); cands.length = 0; cands.push(...okc);
    cands.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    const tr = cands[0];
    if (tr) { tr.age_hours = Math.round((nowMs - Date.parse(tr.published_at)) / 360000) / 10; tr.index_lag_min = tr.acquired_at ? Math.round((Date.parse(tr.acquired_at) - Date.parse(tr.published_at)) / 60000) : null; tr.minutes_to_scout = Math.round((nowMs - Date.parse(tr.published_at)) / 60000); }
    e.trigger = tr || null; e.trigger_candidates = cands.slice(0, 5);
    const fresh = tr ? Math.exp(-tr.age_hours / 24 / 14) : 0;
    const seasonal = e.site?.seasonal_now ? 0.35 : 0;
    e.why_now_strength = Math.min(1, fresh + seasonal);
    const own = e.site ? (e.site.makes_or_serves_own === false ? 0.3 : e.site.still_operating === false ? 0 : 1) : 0.85;
    e.gated_out = e.visibility_quartile === 1;   // backtest: 0 of 88 businesses this invisible a year ago started paying for ads
    e.score = e.gated_out ? 0 : Math.round(100 * own * (0.4 * (e.propensity / maxRate) + 0.6 * e.why_now_strength));
  }
  ents.sort((a: any, b: any) => b.score - a.score);
  // already running video ads? (Meta Ad Library through Keenable fetch + schema), top 40
  const top = [...ents.filter((e: any) => e.city === 'Helsinki' && !e.gated_out).slice(0, 30), ...ents.filter((e: any) => e.city === 'Rovaniemi' && !e.gated_out).slice(0, 30)];
  const ach: any[][] = []; for (let i = 0; i < top.length; i += 20) ach.push(top.slice(i, i + 20));
  await pool(ach, 2, async ch => {
    const urls = ch.map((e: any) => adUrl(e.name));
    const r = await fetchSchema(urls, AD_SCHEMA, { retrieval: { max_age_hours: 24 } }).catch(() => ({ results: [] }));
    ch.forEach((e: any, i: number) => { const p = (r.results || []).find((x: any) => x.url === urls[i]) || (r.results || [])[i]; const c = parseAdPage(p); const own = c.ads.filter(a => adIsBy(a, e.name, tokens(e.name), e.own_host, GENERIC)); e.ads_now = c.ok ? { read: true, active: own.length, video: own.filter(a => a.video).length, advertiser: own[0]?.advertiser || null, oldest_started: own.map(a => a.started).sort()[0] || null, url: urls[i] } : { read: false }; });
  });
  // one Opus pass per city over the top 40: keep only real own-product businesses, classify the trigger, write the reason to buy now from the evidence only
  const KINDW: Record<string, number> = { own_news: 1, seasonal_offer: 0.9, award_or_press: 0.8, event: 0.7, listing_mention: 0.35, none: 0.1 };
  const judgeCity = async (city: string) => {
    const pool0 = ents.filter((e: any) => e.city === city && !e.gated_out).slice(0, 40);
    const brief = pool0.map((e: any, i: number) => ({ i, name: e.name, segment: e.segments.join('/'), site: e.site ? { own: e.site.makes_or_serves_own, newest: e.site.newest_item, date: e.site.newest_item_date, seasonal_now: e.site.seasonal_now } : null, card: e.card?.text?.slice(0, 200) || null, trigger: e.trigger_candidates.slice(0, 3).map((t: any, k: number) => ({ id: 'T' + k, text: t.text, detail: t.detail?.slice(0, 220), published_at: t.published_at, url: t.url })) }));
    const prompt = 'Greenlight makes a finished vertical video ad for a local business before they ask, then offers it to them. The team is in ' + city + ' and will phone local businesses. Below is real evidence per business (' + city + '). For each i return {"i", "keep": true only if it is a real independent business that makes or serves its own thing (pizzeria, cafe, bakery, restaurant, roastery, sauna, an operator running its own husky or reindeer tours or farm) and is open, "trigger_kind": the best evidence item is "own_news" (the business itself announced a new product, menu, opening, renovation) | "seasonal_offer" (a December/Christmas/winter product, menu or tour of theirs on sale now) | "award_or_press" (an award, ranking or press story about them) | "event" (an event at their place) | "listing_mention" (only appears in a directory or list) | "none", "evidence_id": "T0".."T2" or "seasonal_now" or null, "why_now": one sentence, max 25 words, why this ad should exist THIS week, built ONLY from the evidence, "film_hook": the moment the film is built around, max 12 words, from the evidence}. Never invent facts, prices or dates. Today is ' + new Date().toISOString().slice(0, 10) + '. Return ONLY a JSON array.\n\n' + JSON.stringify(brief);
    let judged: any[] = [];
    for (let a = 0; a < 3 && !judged.length; a++) { const t = await claude(prompt + (a ? '\n(retry ' + a + ')' : ''), 'claude-fable-5-2', 16000).catch(e => { log('judge ' + city + ' failed: ' + String(e).slice(0, 200)); return '[]'; }); judged = parseJson<any[]>(t) || []; if (!judged.length) log('judge ' + city + ' unparsable (' + t.length + ' chars), retry'); }
    return pool0.map((e: any, i: number) => ({ e, j: judged.find((x: any) => x.i === i) }));
  };
  const cities = o.city ? [o.city] : ['Helsinki', 'Rovaniemi'];
  const judgedAll = (await Promise.all(cities.map(judgeCity))).flat();
  for (const { e, j } of judgedAll) { e.j = j; e.kind_w = KINDW[j?.trigger_kind] ?? 0.3; e.score_final = j?.keep === false ? 0 : Math.round(100 * (e.site?.makes_or_serves_own === false ? 0.3 : 1) * (0.4 * (e.propensity / maxRate) + 0.6 * Math.min(1, (e.why_now_strength || 0.15)) * e.kind_w)); }
  const picks = cities.flatMap(city => judgedAll.filter(({ e, j }) => e.city === city && j?.keep !== false).sort((a, b) => b.e.score_final - a.e.score_final).slice(0, n).map(({ e, j }: any, r: number) => {
    const ev = j?.evidence_id?.startsWith?.('T') ? e.trigger_candidates[Number(j.evidence_id.slice(1))] : null;
    return {
      rank: r + 1, name: e.name, city: e.city, segment: e.segments.join('/'), url: e.own_host ? 'https://' + e.own_host + '/' : null,
      score: e.score_final, propensity: Math.round(e.propensity * 1000) / 1000, visibility_quartile: e.visibility_quartile, mentions_now: e.f.mentions_t0, trigger_kind: j?.trigger_kind || null, why_now_strength: Math.round(e.why_now_strength * 100) / 100,
      why_now: j?.why_now || null, film_hook: j?.film_hook || null,
      evidence_id: j?.evidence_id || null, evidence: ev ? { ...ev, detail: undefined } : (j?.evidence_id === 'seasonal_now' ? { via: 'keenable-fetch schema (own site)', text: e.site?.seasonal_now, url: e.site?.url, fetched_at: e.site?.fetched_at } : null),
      trigger: e.trigger ? { ...e.trigger, detail: undefined } : null, seasonal_now: e.site?.seasonal_now || null, card: e.card, contact_public: e.site ? { phone: e.site.phone || null, email: e.site.email || null, address: e.site.address || null, source: e.site.url, note: 'shown on their own site, read by Keenable fetch; verified to appear in the page text' } : null,
      ads_now: e.ads_now || null, web_evidence: e.f.evidence_t0,
      hunter_dossier: existsSync('/bulk3/runs/arctichack/biz/' + (e.own_host || '').split('.')[0] + '/dossier.json') ? (e.own_host || '').split('.')[0] : null,
    };
  }));
  const trig = picks.map((p: any) => p.evidence?.published_at ? { age_hours: Math.round((nowMs - Date.parse(p.evidence.published_at)) / 360000) / 10, index_lag_min: p.evidence.acquired_at ? Math.round((Date.parse(p.evidence.acquired_at) - Date.parse(p.evidence.published_at)) / 60000) : null, minutes_to_scout: Math.round((nowMs - Date.parse(p.evidence.published_at)) / 60000) } : null).filter(Boolean);
  const med = (a: number[]) => { const s = a.filter(x => x != null && !isNaN(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const hunterFresh = hunterTrig.filter((t: any) => t.published_at && t.at).map((t: any) => Math.round((Date.parse(t.at) - Date.parse(t.published_at)) / 60000));
  const out = {
    what: 'Who Greenlight films next and why now, top N per city. Gate: drop the bottom quartile of web visibility (backtest: 0 of 88 started paid ads). score = 100 x own-product x (0.4 x propensity/max + 0.6 x why-now strength x trigger-kind weight {own_news 1, seasonal_offer 0.9, award_or_press 0.8, event 0.7, listing_mention 0.35, none 0.1}); propensity = backtest rate of starting paid ads in the business visibility quartile; why-now strength = exp(-age/14 days) of the freshest dated trigger (published_at) + 0.35 if a December item is on their own site.',
    generated_at: new Date().toISOString(), as_of_universe: U.as_of, model: gate ? { from: 'RUNS/scout/backtest.json gate (visibility quartile rates)', n: bt.counts?.evaluated, bins: gate.bins.map((b: any) => b.rate_started_ads) } : 'no backtest yet: propensity 0.05',
    counts: { businesses_today: U.entities.length, independent: ents.length, gated_out_invisible: ents.filter((e: any) => e.gated_out).length, with_dated_trigger_45d: ents.filter((e: any) => e.trigger).length, with_seasonal_item_on_site: ents.filter((e: any) => e.site?.seasonal_now).length, own_sites_read: withSite.length, monitor_results: mon.results.length, by_city: Object.fromEntries(['Helsinki', 'Rovaniemi'].map(c => [c, ents.filter((e: any) => e.city === c).length])) },
    freshness: { picks_with_dated_evidence: trig.length, picks_median_trigger_age_hours: med(trig.map((t: any) => t.age_hours)), picks_median_index_lag_min: med(trig.map((t: any) => t.index_lag_min)), picks_median_minutes_published_to_scout: med(trig.map((t: any) => t.minutes_to_scout)), hunter_triggers_median_minutes_published_to_dossier: med(hunterFresh), hunter_triggers_n: hunterFresh.length },
    monitors: mon.monitors,
    picks,
    rest: ents.slice(0, 80).filter((e: any) => !picks.find((p: any) => p.name === e.name)).map((e: any) => ({ name: e.name, city: e.city, segment: e.segments.join('/'), url: e.own_host, score: e.score, trigger: e.trigger?.text || null, seasonal_now: e.site?.seasonal_now || null })),
    keenable: { calls_this_run: L.calls, cost_usd_this_run: L.cost, cache_hits: cacheHits },
    seconds: Math.round((Date.now() - t0) / 1000),
  };
  writeJ(OUT + '/next.json', out);
  return out;
}
