// evidence-all.jsonl (every row that passed find's checks) -> evidence.jsonl (strict, deduped) + advertisers.jsonl
//   bun finalize.ts
import { OUT, readJsonl, writeJsonl, host, normName, append } from './common.ts';
import { existsSync } from 'fs';
// sites that publish invented "case studies" (generic business names, future-dated, no links): dropped
export const FARM = /(videoadsstudio\.com|earnedmediahub\.com|creativeadslab\.com|rdp\.roveir\.com|socialadsstudio\.com|mediabuyingtime\.com|adsstudio\.|marketingstudio\.)/;
const OFF_SEG = new Set(['service', 'other']);
const GENERIC = /^(the )?(daily grind|bean scene|artisan roasts?|sweet treats?|local (cafe|bakery|coffee shop)|coffee shop|bakery|cafe|brew haven|java junction|the corner bakery|the coffee house|daily bread)$/i;
const SEED_FARMS = ['videoadsstudio.com', 'earnedmediahub.com', 'creativeadslab.com', 'rdp.roveir.com', 'socialadsstudio.com', 'mediabuyingtime.com', 'brandexposurestudio.com', 'socialstrategyhub.com', 'paidmediastudio.com', 'mediaexposurehub.com', 'marketleaderbiz.com', 'appgrowthstudio.com', 'organicgrowthstudio.com', 'authorityexposure.com', 'biandgrowth.com', 'cakrastudio.com', 'vvideo.co', 'singaporedigitalmarketing.sg'];
const TRUST = /(^|\.)(tiktok\.com|instagram\.com|youtube\.com|facebook\.com|meta\.com|google\.com|reddit\.com|nytimes|bbc|theguardian|cnn|forbes|businessinsider|apnews|yahoo|today\.com|inc\.com|asa\.org\.uk|yle\.fi|hs\.fi|svt\.se|spiegel\.de)/;
// propagation only to domains whose name looks like the farm network (sister sites "xyzgrowthstudio.com", "cmonewstime.com"), never to news sites
const FARMISH = /(studio|hub|growth|exposure|visibility|leaderbiz|adslab|newstime|newsdesk|anddiscover|experts|withsolutions|outcomes|strategists|digimitrix)[^.]*\.|news-usa|searchengineoptimization|casestudies|casestudied|singaporedigitalmarketing/;
const dom = (u: string) => (String(u || '').match(/^https?:\/\/(?:www\.)?([^\/?#]+)/) || [])[1] || '';
// content farms publish invented "case studies" (generic names like "Sweet Stack Creamery", reused across sister sites, same numbers for different businesses):
// seed list + any untrusted domain that shares an invented name with a farm, + any domain that gives the same quote to two different businesses
function farmDomains(rows: any[]) {
  const farms = new Set(SEED_FARMS);
  const byQuote = new Map<string, Set<string>>();
  for (const r of rows) { const k = dom(r.evidence_url) + '|' + normName(r.evidence_quote || '').slice(0, 120); if (!byQuote.has(k)) byQuote.set(k, new Set()); byQuote.get(k)!.add(normName(r.advertiser)); }
  for (const [k, s] of byQuote) if (s.size >= 2 && k.split('|')[1].length > 60) { const d = k.split('|')[0]; if (FARMISH.test(d)) farms.add(d); }
  for (let it = 0; it < 3; it++) {
    const names = new Set(rows.filter(r => farms.has(dom(r.evidence_url))).map(r => normName(r.advertiser)));
    for (const r of rows) { const d = dom(r.evidence_url); if (!farms.has(d) && !TRUST.test(d) && FARMISH.test(d) && names.has(normName(r.advertiser))) farms.add(d); }
  }
  return farms;
}
export function finalize() {
  const all = readJsonl(OUT + '/evidence-all.jsonl'); const extra = existsSync(OUT + '/incoming.jsonl') ? readJsonl(OUT + '/incoming.jsonl') : []; // monitor rows, already strictly checked
  const tm = new Map(readJsonl(OUT + '/timemachine.jsonl').map(r => [r.evidence_id, r]));
  const out: any[] = []; const drop: any[] = []; const seen = new Set<string>();
  const farms = farmDomains([...all, ...extra, ...readJsonl(OUT + '/dropped.jsonl')]);
  for (const e of [...all, ...extra]) {
    const why: string[] = [];
    if (FARM.test(e.evidence_url) || farms.has(dom(e.evidence_url))) why.push('content-farm source (invented case studies)');
    if (GENERIC.test((e.advertiser || '').trim())) why.push('generic/invented business name');
    if (OFF_SEG.has(e.segment)) why.push('segment off niche (' + e.segment + ')');
    const nm = (e.advertiser || '').trim();
    if (/^(a|an|the owner|one|local|paikallinen|eräs|ein|eine|en|ett)\b/i.test(nm) || (/ in /.test(nm) && nm === nm.toLowerCase()) || (/^[a-zäöå]/.test(nm) && / /.test(nm) && /(kahvila|leipomo|ravintola|kauppa|bageri|kafé|bäckerei|café|cafe|bakery|restaurant|shop|store|brand|business|yritys|company)/i.test(nm))) why.push('descriptive, not a named business');
    // rows from the first pass (before the schema asked is_video / ad_kind): need video words somewhere in the row
    if (e.ad_kind === undefined && e.is_video !== true && !e.video_url && !/(video|tiktok|reel|youtube|short|viral|clip|views|film|instagram|livestream|vlog)/i.test([e.campaign, e.evidence_quote, e.signal?.value, e.platform, e.evidence_title].join(' '))) why.push('not shown to be a video ad (first-pass row)');
    // a bare TikTok page counter with no baseline says little: keep only clearly viral counts
    if (e.source_kind !== 'platform-page-counter' && /^[\d.,]+[KMB]? views · /.test(e.evidence_quote || '')) { const v = Number(((e.evidence_quote.match(/^([\d.,]+)([KMB])?/) || [])[1] || '0').replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 } as any)[((e.evidence_quote.match(/^[\d.,]+([KMB])/) || [])[1]) || ''] || Number(((e.evidence_quote.match(/^([\d.,]+)/) || [])[1] || '0').replace(/,/g, ''));
      if (e.label === 'performer' && v < 250000) why.push('page view counter under 250k with no account baseline'); if (e.label === 'non_performer') why.push('page view counter with no account baseline'); }
    // a post's own caption calling itself "viral" / "sold out" is a self-claim: keep only when it carries a number
    if (/(instagram\.com|tiktok\.com|facebook\.com|youtube\.com)/.test(dom(e.evidence_url)) && e.source_kind !== 'platform-page-counter' && !/^[\d.,]+[KMB]? views · /.test(e.evidence_quote || '') && !/\d/.test(e.evidence_quote || '')) why.push('self-claim on the post itself without a number');
    if (e.source_kind === 'platform-page-counter' && (e.account_profile?.followers || 0) > 2000000) why.push('account over 2M followers, not a small business');
    // one row per video: the same TikTok video read under two advertiser names ("Foton Candle" / "Foton Pearled Candle") counts once
    const k = e.source_kind === 'platform-page-counter' && e.video_url ? 'vid|' + String(e.video_url).replace(/\?.*$/, '') : normName(e.advertiser) + '|' + normName(e.signal?.value || e.evidence_url || '');
    if (seen.has(k)) { const first = out.find(o => o._k === k); if (first && first.evidence_url !== e.evidence_url) (first.also_reported_at ||= []).includes(e.evidence_url) || first.also_reported_at.push(e.evidence_url); continue; } seen.add(k);
    if (why.length) { drop.push({ id: e.id, advertiser: e.advertiser, evidence_url: e.evidence_url, dropped_because: why }); continue; }
    const t = tm.get(e.id); if (t) { e.known_at_launch = t.known_at_launch; e.known_later = t.known_later; }
    // what kind of outcome the signal is: performance (views, sales, ROAS...), regulatory (banned/pulled by a regulator or after complaints), backlash (public anger), award
    const sk = String(e.signal?.kind || '').toLowerCase(); const q = (e.evidence_quote || '') + ' ' + (e.signal?.value || '');
    e.signal_class = /views_vs|likes_vs/.test(sk) ? 'within-account' : /award/.test(sk) ? 'award' : /pulled|banned|ruling/.test(sk) || /\b(ASA|upheld|banned|regulator|watchdog|Werberat|Reklamombudsmannen)\b/i.test(q) ? 'regulatory' : /backlash/.test(sk) || /backlash|shitstorm|outrage|apologi[sz]/i.test(q) ? 'backlash' : 'performance';
    e._k = k; out.push(e);
  }
  for (const o of out) delete o._k;
  // link evidence rows that quote a view count but carry no video to the advertiser's own TikTok video with that count (unique match, +-35%)
  const av = new Map<string, any[]>(); for (const r of readJsonl(OUT + '/account-videos.jsonl')) if (r.url && r.views != null) { const k = normName(r.advertiser); if (!av.has(k)) av.set(k, []); av.get(k)!.push(r); }
  const parseViews = (s: string) => { const m = String(s || '').replace(/,/g, '').match(/([\d.]+)\s*(million|m|k|thousand|billion)?\s*(views|plays|times|viewers)/i); if (!m) return null; const mult = /^m|million/i.test(m[2] || '') ? 1e6 : /^k|thousand/i.test(m[2] || '') ? 1e3 : /billion/i.test(m[2] || '') ? 1e9 : 1; return Number(m[1]) * mult; };
  let linked = 0;
  for (const o of out) { if (o.video_url) continue; const n = parseViews(o.signal?.value) || parseViews(o.evidence_quote); if (!n || n < 1000) continue;
    const c = (av.get(normName(o.advertiser)) || []).filter(r => r.views >= n * 0.65 && r.views <= n * 1.35);
    if (c.length === 1) { o.video_url = c[0].url; o.video_urls = [c[0].url]; o.platform = 'tiktok'; o.video_match = 'matched by view count: the advertiser account video with ' + c[0].views + ' views (' + c[0].counter_line + ') for the quoted ' + n; linked++; } }
  (globalThis as any).__linked = linked;
  writeJsonl(OUT + '/evidence.jsonl', out); writeJsonl(OUT + '/dropped-finalize.jsonl', drop);
  require('fs').writeFileSync(OUT + '/farm-domains.json', JSON.stringify([...farms].sort(), null, 1));
  rebuildAdvertisers(out);
  return { kept: out.length, dropped: drop.length, video_linked_by_count: (globalThis as any).__linked };
}
// advertisers.jsonl: one row per business across evidence (kept) and dropped-for-quote rows that still name a small business with a stated outcome
export function rebuildAdvertisers(ev: any[]) {
  const lib = new Map<string, any[]>(); for (const r of readJsonl(OUT + '/adlib.jsonl')) { if (!lib.has(r.key)) lib.set(r.key, []); lib.get(r.key)!.push(r); }
  const by = new Map<string, any>();
  for (const e of ev) {
    const key = normName(e.advertiser); if (!key) continue;
    const cur = by.get(key) || { key, name: e.advertiser, country: e.country, segment: e.segment, site: e.site, social_handle: e.social_handle, performer_rows: 0, non_performer_rows: 0, why: [], evidence_urls: [] };
    cur.country ||= e.country; cur.segment ||= e.segment; cur.site ||= e.site; cur.social_handle ||= e.social_handle;
    if (e.label === 'performer') cur.performer_rows++; else cur.non_performer_rows++;
    if (cur.why.length < 3) cur.why.push((e.label === 'performer' ? 'performer: ' : 'flop: ') + (e.signal?.value || '') + ' | "' + (e.evidence_quote || '').slice(0, 240) + '"');
    if (!cur.evidence_urls.includes(e.evidence_url)) cur.evidence_urls.push(e.evidence_url);
    by.set(key, cur);
  }
  const rows = [...by.values()].map(c => {
    const lr = lib.get(c.key) || []; const libAds = new Map<string, any>(); for (const r of lr) for (const x of r.ads || []) if (x.matches_advertiser) libAds.set(x.id, { id: x.id, page: x.page, started: x.started, status: x.status, format: x.format, landing: x.landing, status_query: r.status });
    const terms = [c.name]; const h = host(c.site || ''); if (h && !/instagram|facebook|tiktok|linktr/.test(h)) terms.push(h.replace(/\.(com|fi|se|de|co\.uk|net|org|ca|com\.au|us|io|shop|store)$/, '').replace(/^shop\./, ''));
    if (c.social_handle) terms.push(String(c.social_handle).replace(/^@/, ''));
    return { key: c.key, name: c.name, country: c.country || null, segment: c.segment || null, site: c.site || null, social_handle: c.social_handle || null,
      label: c.performer_rows && c.non_performer_rows ? 'mixed' : c.performer_rows ? 'performer' : 'non_performer', why: c.why.join(' || '), evidence_url: c.evidence_urls[0], evidence_urls: c.evidence_urls,
      search_terms: [...new Set(terms.filter(Boolean))], ad_library: lr.length ? { reads: lr.map(r => ({ url: r.url, status: r.status, total: r.total, n_ads: r.n_ads, n_matching: r.n_matching, error: r.error })), matching_ads: [...libAds.values()].slice(0, 40) } : null };
  });
  writeJsonl(OUT + '/advertisers.jsonl', rows);
}


if (import.meta.main) console.log(JSON.stringify(finalize()));
