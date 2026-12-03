// Per-segment pool of long-running competitor ads from the Meta Ad Library (read through Keenable fetch).
// Many keyword reads per segment -> parse -> one Keenable fetch+schema over the advertisers' landing sites to keep only real
// consumer businesses of that segment (no marketplaces, no unrelated advertisers) -> creative thumbnail downloaded -> sorted by days running.
//   bun hunter/cli.ts ads --segment coffee-roastery     -> RUNS/hunter/ads/<segment>.json (+ <segment>/<library_id>.jpg)
import { Ledger, fetchPages } from './keenable.ts';
import { RUNS, ensure, host, now, norm, pool, daysSince, ccOf, type CC } from './util.ts';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs';

export const AD_TERMS: Record<string, string[]> = {
  'coffee-roastery': ['kahvipaahtimo', 'paahtimo', 'erikoiskahvi', 'kahvipavut', 'coffee roastery', 'specialty coffee', 'coffee beans', 'kahvi'],
  bakery: ['leipomo', 'leipomo helsinki', 'konditoria', 'hapanjuuri', 'bakery', 'pastry', 'kakku'],
  ceramics: ['keramiikka', 'käsintehty keramiikka', 'ceramics', 'handmade ceramics', 'pottery', 'muki käsintehty'],
  'craft-brewery': ['pienpanimo', 'panimo', 'craft beer', 'olut', 'brewery'],
  chocolate: ['suklaa', 'käsintehty suklaa', 'chocolate', 'suklaakonvehdit', 'craft chocolate', 'suklaalevy', 'joulusuklaa', 'bean to bar', 'konvehti', 'tumma suklaa', 'chocolate gift'],
  skincare: ['luonnonkosmetiikka', 'ihonhoito', 'skincare', 'natural skincare', 'kasvoseerumi'],
  florist: ['kukkakauppa', 'kukat', 'florist', 'kukkakimppu', 'flowers delivery'],
  design: ['design sisustus', 'sisustus', 'finnish design', 'home decor', 'designtuote'],
  candles: ['kynttilä', 'tuoksukynttilä', 'candles', 'scented candle'],
  tea: ['tee', 'teekauppa', 'loose leaf tea', 'matcha'],
  jewellery: ['korut', 'käsintehdyt korut', 'jewellery', 'jewelry'],
  icecream: ['jäätelö', 'gelato', 'ice cream', 'jäätelöbaari', 'gelateria', 'kotijäätelö', 'jäätelökakku', 'pehmis', 'sorbetti'],
  fashion: ['vaatemerkki', 'kotimainen vaate', 'clothing brand'],
  distillery: ['tislaamo', 'gin', 'craft gin'],
};
// US pools (country=US): English terms only
export const AD_TERMS_US: Record<string, string[]> = {
  'coffee-roastery': ['coffee roastery', 'specialty coffee', 'coffee beans', 'coffee roasters', 'single origin coffee', 'fresh roasted coffee'],
  bakery: ['bakery', 'pastry', 'sourdough', 'croissant', 'bagels', 'cake shop', 'patisserie'],
  ceramics: ['handmade ceramics', 'pottery', 'ceramic mugs', 'stoneware', 'pottery studio'],
  'craft-brewery': ['craft beer', 'brewery', 'taproom', 'craft brewery'],
  chocolate: ['chocolate', 'craft chocolate', 'bean to bar', 'chocolate gift', 'bonbons', 'chocolate shop'],
  skincare: ['skincare', 'natural skincare', 'clean beauty', 'face serum', 'body care'],
  florist: ['florist', 'flowers delivery', 'flower shop', 'bouquet'],
  design: ['home decor', 'homeware', 'design store', 'furniture design'],
  candles: ['candles', 'scented candle', 'soy candle', 'hand poured candles'],
  tea: ['loose leaf tea', 'tea shop', 'matcha', 'tea house'],
  jewellery: ['jewelry', 'handmade jewelry', 'fine jewelry', 'gold jewelry'],
  icecream: ['ice cream', 'gelato', 'ice cream shop', 'sorbet'],
  fashion: ['clothing brand', 'independent clothing', 'streetwear', 'boutique'],
  distillery: ['distillery', 'craft gin', 'craft spirits', 'whiskey distillery'],
};
const SEG_DESC: Record<string, string> = {
  'coffee-roastery': 'sells coffee beans, coffee or runs a cafe or coffee roastery', bakery: 'a bakery, patisserie, cake maker or cafe selling baked goods', ceramics: 'sells ceramics, pottery, tableware or handmade homeware',
  'craft-brewery': 'a brewery or sells beer, cider or drinks', chocolate: 'makes or sells chocolate or confectionery', skincare: 'sells skincare, cosmetics or beauty products',
  florist: 'a florist or sells flowers or plants', design: 'sells design objects, furniture, homeware or interior decor', candles: 'sells candles, home fragrance or homeware', tea: 'sells tea or tea accessories or runs a tea room',
  jewellery: 'sells jewellery or accessories', icecream: 'sells ice cream, gelato or frozen desserts', fashion: 'sells clothing or fashion', distillery: 'a distillery or sells spirits or gin',
};
const JUNK = /(^|\.)(alibaba|aliexpress|amazon|temu|shein|wish|ebay|etsy|doubleclick|fb\.me|fb\.com|facebook\.com|shorturl|bit\.ly|linktr\.ee|whatsapp|novelflow|apps\.apple|play\.google|tiktok|youtube|google|wolt|foodora|booking|gov|go\.gov|shp\.ee|track|click)\b/;

export function adUrl(q: string, country = 'FI', startedBefore?: string) { return 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=' + country + '&q=' + encodeURIComponent(q) + '&search_type=keyword_unordered&media_type=all' + (startedBefore ? '&start_date[max]=' + startedBefore : ''); }
const BOILER = /(Turn off ad blocker|ad blocker|Meta's advertising tools|Open Dropdown|This ad has multiple versions|ads? use this creative|EU transparency|See ad details|See summary details|Library ID|Platforms|Sponsored|Started running|Active|Inactive|See more|Low impression count)/gi;
export function cleanAdText(t?: string) {
  if (!t) return undefined;
  let s = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, ' ').replace(/[*_#>`]+/g, ' ').replace(/\u200b/g, ' ');
  if (/ad blocker|Open Dropdown|Image \d+:|not for some audiences|^\s*on [A-Z][a-z]{2} \d/i.test(s)) return undefined;
  s = s.replace(BOILER, ' ').replace(/\s+/g, ' ').trim();
  return s.length >= 20 && /[a-zåäö]{4}/i.test(s) ? s.slice(0, 220) : undefined;
}
export function parseAdLib(md: string) {
  const total = Number((md.match(/~?([\d,]+)\s+results?/) || [])[1]?.replace(/,/g, '') || 0);
  const ads = md.split(/Library ID:\s*/).slice(1).map((chunk, k, all) => {
    const id = (chunk.match(/^(\d+)/) || [])[1];
    const started = (chunk.match(/Started running on\s+([A-Za-z]+ \d{1,2}, \d{4})/) || [])[1];
    const lands = [...chunk.matchAll(/l\.php\?u=([^&)\s]+)/g)].map(m => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } });
    const land = lands[0]; let adv = ''; try { const u = new URL(land); adv = /instagram\.com|facebook\.com/.test(u.hostname) ? u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') : u.hostname.replace(/^www\./, ''); } catch {}
    const allImg = [...chunk.matchAll(/!\[[^\]]*\]\((https:\/\/scontent[^)\s]+)\)/g)].map(m => m[1]);
    const image = allImg.find(u => /s600x600|p600x600|s720x720|s1080/.test(u)) || allImg.find(u => !/s60x60|p60x60|s148x148/.test(u));
    const imgs = (chunk.match(/!\[/g) || []).length; const page = (chunk.match(/!\[Image \d+: ([^\]]{2,80})\]\(https:\/\/scontent[^)\s]*s60x60/) || [])[1];
    const versions = Number((chunk.match(/\*\*(\d+) ads\*\* use this creative/) || [])[1] || 0) || undefined;
    const format = /video|0:\d\d \/ \d:\d\d/i.test(chunk) ? 'video' : imgs > 1 ? 'carousel' : imgs === 1 ? 'image' : 'unknown';
    const body = chunk.replace(/^\d+/, '').replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, ' ');
    return { id, started: started ? new Date(Date.parse(started + ' UTC')).toISOString().slice(0, 10) : undefined, advertiser: adv, page, landing: land, format, image, versions, text: cleanAdText(body) };
  }).filter(a => a.id && a.started);
  return { total, ads };
}
export async function readAdLib(L: Ledger, q: string, country = 'FI', startedBefore?: string) {
  const u = adUrl(q, country, startedBefore);
  const r = await fetchPages(L, [u], { content: { max_chars: 120000 }, retrieval: { max_age_hours: 0 } }).catch(() => null);
  const c = r?.results?.[0]?.content; return { url: u, data: c ? parseAdLib(c) : null };
}

const advSchema = { type: 'object', properties: {
  business_name: { type: 'string', description: 'the brand or business name of this website' }, sells: { type: 'string', description: 'what it sells, max 10 words, English' },
  country: { type: 'string' }, is_marketplace_or_platform: { type: 'boolean', description: 'a marketplace, wholesaler, B2B supplier, app, media site, SaaS or platform rather than one consumer brand' },
  matches: { type: 'boolean', description: 'PLACEHOLDER' }, is_big_chain: { type: 'boolean', description: 'a large chain, supermarket or multinational' },
} };

export function poolFile(segment: string, cc: CC = 'FI') { return RUNS + '/hunter/ads/' + segment + (cc === 'US' ? '-us' : '') + '.json'; }
export function readPool(segment: string, cc: CC = 'FI'): any | null { const f = poolFile(segment, cc); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; }

export async function buildAdPool(segment: string, o: { log?: (s: string) => void; cc?: CC } = {}) {
  const cc: CC = o.cc || 'FI';
  const log = o.log || ((s: string) => console.error('[ads] ' + s)); const t0 = Date.now(); const L = new Ledger();
  const terms = (cc === 'US' ? AD_TERMS_US[segment] : AD_TERMS[segment]) || [segment.replace(/-/g, ' ')]; const long = new Date(Date.now() - 200 * 86400000).toISOString().slice(0, 10);
  const reads = await pool([...terms.map(t => [t, undefined]), ...terms.slice(0, 4).map(t => [t, long])] as [string, string | undefined][], 6, ([t, b]) => readAdLib(L, t, cc, b).then(r => ({ term: t, before: b, ...r })));
  const ads = new Map<string, any>();
  const add = (a: any, search_url: string, term: string) => { if (!a.advertiser || JUNK.test(a.advertiser)) return; const ex = ads.get(a.id); if (!ex) ads.set(a.id, { ...a, search_url, term }); };
  for (const r of reads) for (const a of r?.data?.ads || []) add(a, r!.url, r!.term);
  // real local competitors: own ads of every dossier in this segment
  const B = RUNS + '/biz';
  for (const s of readdirSync(B)) { if (s.startsWith('_')) continue; const f = B + '/' + s + '/dossier.json'; if (!existsSync(f)) continue; try { const d = JSON.parse(readFileSync(f, 'utf8')); if (d.segment !== segment || ccOf(d) !== cc) continue; for (const a of d.own_ads?.ads || []) if (a.id && a.started) add({ ...a, text: cleanAdText(a.text) }, d.own_ads.source_url, 'own ads of ' + d.name); } catch {} }
  log(segment + ': ' + reads.length + ' Ad Library reads, ' + ads.size + ' active ads');
  // one row per advertiser: keep its longest-running ad
  const byAdv = new Map<string, any>();
  for (const a of ads.values()) { const ex = byAdv.get(a.advertiser); if (!ex || (daysSince(a.started) || 0) > (daysSince(ex.started) || 0)) byAdv.set(a.advertiser, { ...a, ads_by_advertiser: (ex?.ads_by_advertiser || 0) + 1 }); else ex.ads_by_advertiser = (ex.ads_by_advertiser || 1) + 1; }
  const advs = [...byAdv.values()].sort((a, b) => (daysSince(b.started) || 0) - (daysSince(a.started) || 0)).slice(0, 40);
  // classify advertisers by reading their landing site (Keenable fetch + schema, 20 per call)
  const schema = JSON.parse(JSON.stringify(advSchema)); schema.properties.matches.description = 'true only if the MAIN line of this business is that it ' + (SEG_DESC[segment] || 'sells ' + segment) + ' to consumers (false for a restaurant, general store or brand whose main line is something else)';
  const origins = advs.map(a => { try { return /instagram\.com|facebook\.com/.test(a.advertiser) ? 'https://' + a.advertiser : new URL(a.landing).origin + '/'; } catch { return ''; } });
  const cls: any[] = [];
  for (let i = 0; i < advs.length; i += 20) { const r = await fetchPages(L, origins.slice(i, i + 20).map(u => u || 'https://example.com'), { content: { schema, max_chars: 5000 } }).catch(() => null); for (let k = 0; k < 20 && i + k < advs.length; k++) cls[i + k] = r?.results?.[k]?.structured || null; }
  const dir = ensure(RUNS + '/hunter/ads/' + segment + (cc === 'US' ? '-us' : ''));
  // social-only advertisers (no own site) are dropped: the segment cannot be checked and the page name is often a person's name
  const keep = advs.map((a, i) => ({ a, c: cls[i] })).filter(({ a, c }) => c && c.matches && !c.is_marketplace_or_platform && !/instagram\.com|facebook\.com/.test(a.advertiser));
  await pool(keep, 6, async ({ a }) => { if (!a.image) return; const f = dir + '/' + a.id + '.jpg'; if (existsSync(f) && Bun.file(f).size > 6000) { a.image_file = f; return; } try { const r = await fetch(a.image, { signal: AbortSignal.timeout(20000) }); const b = await r.arrayBuffer(); if (r.ok && b.byteLength > 6000) { await Bun.write(f, b); a.image_file = f; } } catch {} });
  const seenName = new Set<string>();
  const out = keep.filter(({ a, c }) => { const k = norm(c.business_name || a.advertiser); if (seenName.has(k)) return false; seenName.add(k); return true; }).map(({ a, c }) => ({ advertiser: (c.business_name && !/^(cyber week|black friday|sale|home|shop|etusivu|kauppa|unknown|n\/a|none|null)$/i.test(c.business_name.trim()) ? c.business_name : a.advertiser), advertiser_domain: a.advertiser, sells: c.sells, country: c.country, big_chain: !!c.is_big_chain, library_id: a.id, started: a.started, days_running: daysSince(a.started), format: a.format, text: a.text, versions: a.versions, ads_by_advertiser: a.ads_by_advertiser,
    source_url: 'https://www.facebook.com/ads/library/?id=' + a.id, landing: a.landing, search_url: a.search_url, search_term: a.term, image_file: a.image_file, fetched_at: now() }))
    .sort((x, y) => (y.days_running || 0) - (x.days_running || 0));
  const dropped = advs.filter((_, i) => !(cls[i]?.matches && !cls[i]?.is_marketplace_or_platform)).map((a, i) => a.advertiser);
  const res = { segment, country: cc, at: now(), seconds: Math.round((Date.now() - t0) / 1000), keenable: { calls: L.calls, cost_usd: L.cost }, reads: reads.map(r => ({ term: r!.term, before: r!.before, url: r!.url, total: r!.data?.total ?? null, parsed: r!.data?.ads.length ?? 0 })), advertisers_checked: advs.length, dropped_not_segment: dropped, ads: out };
  writeFileSync(poolFile(segment, cc), JSON.stringify(res, null, 2));
  log(segment + ': kept ' + out.length + '/' + advs.length + ' advertisers, longest ' + (out[0]?.days_running ?? '-') + ' d (' + (out[0]?.advertiser || '-') + '), ' + L.calls + ' calls $' + L.cost);
  return res;
}
