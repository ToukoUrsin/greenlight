// What the time machine says about one business: what they promoted last December (so this December's ad exists before they ask),
// the line they kept over the years (the brand), and which segment competitor started video ads and is still paying for them.
import { parseAdPage, OUT, L, tmFetch, tmVersions, fetchSchema, claude, parseJson, norm, host, readJ, writeJ, cacheHits, pool } from './lib.ts';
import { adUrl, AD_TERMS } from '../hunter/lib/ads.ts';
import { existsSync, mkdirSync } from 'fs';
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const AD_SCHEMA = { type: 'object', properties: { ads: { type: 'array', items: { type: 'object', properties: { advertiser: { type: 'string', description: 'page name of the advertiser' }, started_running: { type: 'string', description: 'YYYY-MM-DD' }, is_video: { type: 'boolean' }, library_id: { type: 'string' }, landing_domain: { type: 'string' } } } } } };
const SEG_AD_TERMS: Record<string, string[]> = { pizzeria: ['pizzeria', 'pizza'], cafe: ['kahvila', 'cafe'], bakery: ['leipomo', 'bakery'], restaurant: ['ravintola', 'restaurant'], sauna: ['sauna'], 'husky-tours': ['husky safari', 'huskysafari'], 'reindeer-tours': ['reindeer', 'porotila'], 'coffee-roastery': ['kahvipaahtimo', 'coffee roastery'] };

function resolve(q: string, o: { url?: string; city?: string }) {
  const slug = q.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const d = readJ(RUNS + '/biz/' + slug + '/dossier.json');
  if (d) return { slug, name: d.name, url: d.url, city: d.facts?.city || d.city || o.city || 'Helsinki', segment: d.segment, dossier: true };
  const nx = readJ(OUT + '/next.json'); const bt = readJ(OUT + '/backtest.json');
  const all = [...(nx?.picks || []).map((p: any) => ({ name: p.name, url: p.url, city: p.city, segment: p.segment })), ...(bt?.rows || []).map((r: any) => ({ name: r.name, url: r.own_host ? 'https://' + r.own_host + '/' : null, city: r.city, segment: r.segments?.[0] }))];
  const hit = all.find(x => norm(x.name).replace(/ /g, '') === slug || norm(x.name) === norm(q) || (x.url && host(x.url).split('.')[0] === slug));
  if (hit) return { slug: (hit.url ? host(hit.url).split('.')[0] : norm(hit.name).replace(/ /g, '-')), ...hit, dossier: false };
  if (o.url) return { slug: host(o.url).split('.')[0], name: q, url: o.url, city: o.city || 'Helsinki', segment: 'restaurant', dossier: false };
  throw new Error('unknown business ' + q + ': give a hunter slug, a name from next.json/backtest.json, or --url URL');
}

export async function runWhy(q: string, o: { url?: string; city?: string } = {}) {
  const t0 = Date.now(); const b: any = resolve(q, o); if (!b.url) throw new Error('no website known for ' + b.name + ': pass --url');
  const home = b.url.replace(/\/$/, '') + '/';
  const nowIso = new Date(Date.now() - 3600000).toISOString().replace(/\.\d+Z$/, 'Z');
  const h = host(home); const variants = [...new Set([home, home.replace(/\/$/, ''), 'https://' + h, 'https://www.' + h.replace(/^www\./, ''), 'http://' + h])];
  let versions: string[] = []; let vurl = home;
  for (const v of variants) { const vr = await tmVersions(v, '2012-01-01T00:00:00Z', nowIso, 'month').catch(() => ({ versions: [] })); const vs = (vr.versions || []).map((x: any) => x.acquired_at).filter(Boolean).sort(); if (vs.length > versions.length) { versions = vs; vurl = v; } if (versions.length >= 6) break; }
  const byYear: Record<string, string[]> = {}; for (const v of versions) (byYear[v.slice(0, 4)] ||= []).push(v);
  // December reads: the copy at or before 31 Dec of each of the last 3 years; one mid-year read per earlier year (max 5)
  const now = new Date(); const years = Object.keys(byYear).sort();
  const decs = [1, 2, 3].map(k => now.getUTCFullYear() - k).map(y => ({ kind: 'december', year: y, as_of: y + '-12-31T23:00:00Z' }));
  const yearly = (years.length ? years : [2, 3, 4, 5, 6].map(k => String(now.getUTCFullYear() - k))).filter(y => Number(y) < now.getUTCFullYear()).slice(-6).map(y => ({ kind: 'year', year: Number(y), as_of: y + '-07-01T00:00:00Z' }));
  yearly.push({ kind: 'year', year: now.getUTCFullYear(), as_of: nowIso });
  const reads = await pool([...decs, ...yearly], 4, async r => { const x = await tmFetch([vurl], r.as_of, { content: { max_chars: 6000 } }).catch(() => null); const p = x?.results?.[0]; return { ...r, status: p?.status || (p?.error ? 'error' : 'none'), acquired_at: p?.acquired_at, title: p?.title, text: p?.content || '' }; });
  const got = reads.filter(r => r.text && r.text.length > 200);
  const prompt = 'Archived copies of the homepage of ' + b.name + ' (' + home + ', ' + b.city + '), read through a web time machine. Each copy has the date it was captured.\n' +
    'Return ONLY JSON: {"last_december": {"year", "promoted": what they promoted in December (product, menu, tour, offer, price), "quote": a VERBATIM substring of that December copy that shows it, "acquired_at"} or null,' +
    ' "kept_line": {"quote": a phrase or claim that appears (verbatim or nearly) in copies from several different years, "years": [years it appears]} or null,' +
    ' "changed": [{"year", "quote": verbatim, "what_changed": max 15 words}] (max 4),' +
    ' "ad_angle": one sentence: the December ad this business should have this year, built only on these quotes}. Quotes must be copied exactly from the text. If a copy belongs to a different owner or is a parked domain, ignore it and say so in "notes".\n\n' +
    got.map(r => '=== ' + r.kind + ' ' + r.year + ' captured ' + r.acquired_at + ' title: ' + (r.title || '') + '\n' + r.text.slice(0, 4000)).join('\n\n');
  const a: any = got.length ? (parseJson(await claude(prompt, 'claude-fable-5-2', 4000).catch(() => '{}')) || {}) : {};
  const verify = (qt?: string) => !!qt && got.some(r => norm(r.text).includes(norm(qt)));
  if (a.last_december) a.last_december.verified_verbatim = verify(a.last_december.quote);
  if (a.kept_line) { a.kept_line.verified_years = got.filter(r => r.kind === 'year' && norm(r.text).includes(norm(a.kept_line.quote))).map(r => r.year); a.kept_line.verified_verbatim = a.kept_line.verified_years.length > 0; }
  for (const c of a.changed || []) c.verified_verbatim = verify(c.quote);
  // competitor in the same segment that started video ads and is still paying: Meta Ad Library via Keenable fetch + schema
  const seg = String(b.segment || '').split('/')[0];
  const terms = (SEG_AD_TERMS[seg] || AD_TERMS[seg] || [seg]).flatMap((t: string) => [t + ' ' + b.city, t]).slice(0, 4);
  const urls = terms.map((t: string) => adUrl(t));
  const ar = await fetchSchema(urls, AD_SCHEMA, { retrieval: { max_age_hours: 24 } }).catch(() => ({ results: [] }));
  const vids: any[] = [];
  (ar.results || []).forEach((p: any, i: number) => { const c = parseAdPage(p); for (const ad of c.ads) if (ad.video && ad.started && ad.advertiser && !norm(ad.advertiser).includes(norm(b.name).split(' ')[0])) vids.push({ advertiser: ad.advertiser, library_id: ad.id, started_running: ad.started, term: terms[i], search_url: p.url, days_running: Math.round((Date.now() - Date.parse(ad.started)) / 86400000) }); });
  const seen = new Set(); for (let k = vids.length - 1; k >= 0; k--) {} 
  vids.sort((x, y) => y.days_running - x.days_running);
  const pool0 = readJ(RUNS + '/hunter/ads/' + seg + '.json');
  const out = {
    business: b, home, generated_at: new Date().toISOString(),
    time_machine: { url_with_versions: vurl, versions_captured: versions.length, first_capture: versions[0] || null, last_capture: versions[versions.length - 1] || null, by_year: Object.fromEntries(Object.entries(byYear).map(([y, v]) => [y, v.length])), reads: reads.map(r => ({ kind: r.kind, year: r.year, as_of: r.as_of, status: r.status, acquired_at: r.acquired_at, title: r.title, chars: r.text.length })) },
    last_december: a.last_december || null, kept_line: a.kept_line || null, changed: a.changed || [], ad_angle: a.ad_angle || null, notes: a.notes || null,
    competitor_video_ads: vids.slice(0, 5), competitor_proof: vids[0] ? vids[0].advertiser + ' has run a video ad since ' + vids[0].started_running + ' (' + vids[0].days_running + ' days, still active; Meta Ad Library ' + (vids[0].library_id || '') + ')' : (pool0?.ads?.[0] ? 'segment pool (hunter): ' + pool0.ads[0].advertiser + ' ' + pool0.ads[0].days_running + ' days' : null),
    keenable: { calls_this_run: L.calls, cost_usd_this_run: L.cost, cache_hits: cacheHits }, seconds: Math.round((Date.now() - t0) / 1000),
  };
  if (!existsSync(OUT + '/why')) mkdirSync(OUT + '/why', { recursive: true });
  writeJ(OUT + '/why/' + b.slug + '.json', out);
  return { path: OUT + '/why/' + b.slug + '.json', ...out, time_machine: { ...out.time_machine, reads: undefined } };
}
