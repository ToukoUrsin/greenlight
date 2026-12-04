// Hunt: find small founder-run consumer businesses with visual products and no video ads, ranked.
// Keenable search (EN + FI queries, listicle extraction) -> Keenable fetch+schema qualification (20 URLs per call) -> Meta Ad Library check -> score.
import { Ledger, search, fetchPages } from './keenable.ts';
import { RUNS, ensure, host, now, pool, norm, ccOf, usArea, inArea, areaOk, streetOk, nominatim, areaOf, inferCC, geocodeAU, type CC } from './util.ts';
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'fs';

export const SEGMENTS: Record<string, { en: string; fi: string }> = {
  'coffee-roastery': { en: 'specialty coffee roastery', fi: 'kahvipaahtimo' }, bakery: { en: 'artisan bakery', fi: 'leipomo' }, ceramics: { en: 'ceramics studio handmade', fi: 'keramiikka käsintehty' },
  'craft-brewery': { en: 'craft brewery', fi: 'pienpanimo' }, chocolate: { en: 'chocolate maker', fi: 'suklaa käsintehty' }, skincare: { en: 'natural skincare brand', fi: 'luonnonkosmetiikka' },
  florist: { en: 'florist flower shop', fi: 'kukkakauppa' }, design: { en: 'design brand homeware', fi: 'design sisustus' }, jewellery: { en: 'jewellery designer', fi: 'korut käsintehty' },
  distillery: { en: 'craft distillery gin', fi: 'tislaamo' }, candles: { en: 'handmade candles', fi: 'kynttilät käsintehty' }, fashion: { en: 'independent clothing brand', fi: 'vaatemerkki kotimainen' },
  'bike-shop': { en: 'bike shop', fi: 'pyöräliike' }, icecream: { en: 'ice cream shop', fi: 'jäätelö' }, tea: { en: 'tea shop', fi: 'teekauppa' },
};
// extra guides, directories and delivery platforms seen in Australian and US west-coast results (only applied there)
const AGG_X = /(^|\.)(broadsheet\.com\.au|concreteplayground\.com|theurbanlist\.com|urbanlist\.com|goodfood\.com\.au|smh\.com\.au|theage\.com\.au|sitchu\.com\.au|yellowpages\.|truelocal\.com\.au|localsearch\.com\.au|whitepages\.|hotfrog\.|zomato\.com|ubereats\.com|doordash\.com|grubhub\.com|eater\.com|theinfatuation\.com|sfgate\.com|sfchronicle\.com|sfstandard\.com|7x7\.com|kqed\.org|laist\.com|latimes\.com|lamag\.com|thrillist\.com|sprudge\.com|medium\.com|substack\.com|blogspot\.com|wordpress\.com|faire\.com|nextdoor\.com|mapquest\.com|bbb\.org|abc\.net\.au|news\.com\.au|delicious\.com\.au|gourmettraveller\.com\.au|sydney\.com|visitmelbourne\.com|visitvictoria\.com|whatson\.melbourne\.vic\.gov\.au|ellaslist\.com\.au|beanhunter\.com|untappd\.com|ratebeer\.com|beeradvocate\.com|craftbeer\.com|weddingwire\.com|theknot\.com|easyweddings\.com\.au|bloomnation\.com|ftd\.com|teleflora\.com|interflora\.com\.au|1800flowers\.com|abr\.business\.gov\.au|abn\.business\.gov\.au|gov\.au|ca\.gov|vogue\.com|bonappetit\.com|sunset\.com|secretsanfrancisco\.com|secretlosangeles\.com|secretsydney\.com|secretmelbourne\.com|dailyhive\.com|purewow\.com|domino\.com|theguardian\.com|nytimes\.com|forbes\.com|shopify\.com|squarespace\.com|wix\.com|square\.site|toasttab\.com|opentable\.|resy\.com|untappd\.|crafty?pint\.com|coffeereview\.com)/;
const LIST_X = /broadsheet|concreteplayground|urbanlist|goodfood|sitchu|eater|infatuation|sfgate|7x7|laist|latimes|lamag|thrillist|sprudge|delicious|gourmettraveller|sydney\.com|visitmelbourne|whatson|secret(sanfrancisco|losangeles|sydney|melbourne)|craftypint|purewow/;
const AGGREGATORS = /(^|\.)(myhelsinki\.fi|tripadvisor\.|facebook\.com|instagram\.com|google\.|yelp\.|foursquare\.com|wolt\.com|foodora|expats\.fi|fiest\.io|stadissa\.fi|palvelukartta|suomiguide|finder\.fi|fonecta|eniro|linkedin|youtube|tiktok|pinterest|wikipedia|visitfinland|visithelsinki|timeout\.com|reddit\.com|amazon\.|etsy\.com|tuomaanmarkkinat|50bestbakeries|keenable\.ai|postcard\.inc|thearcticpure|cocoarunners|chof\.nl|greenbeanboutique|goodnewsfinland|hel\.fi|yle\.fi|hs\.fi|is\.fi|iltalehti|kauppalehti|mtvuutiset|europeancoffeetrip|ravintolat\.fi|eat\.fi|thefork|booking\.com|airbnb|stockmann\.com|s-kaupat|k-ruoka|prisma|tokmanni|verkkokauppa\.com|zalando)/;
const qualSchema = { type: 'object', properties: {
  name: { type: 'string' }, what_they_sell: { type: 'string', description: 'plain English, max 12 words' },
  city: { type: 'string' }, street_address: { type: 'string' },
  small_independent: { type: 'boolean', description: 'a small independent business (not a chain, franchise, big brand or marketplace)' },
  founder_run: { type: 'boolean', description: 'run by its founder(s), owner or a small family team, per the site' },
  is_chain: { type: 'boolean' }, locations_count: { type: 'number' },
  is_agency_or_b2b: { type: 'boolean', description: 'an agency, consultancy, wholesaler or B2B-only business' },
  consumer_visual_product: { type: 'boolean', description: 'sells physical consumer products or a place that look good on camera (food, drink, ceramics, cosmetics, flowers, design objects...)' },
  has_webshop: { type: 'boolean' }, product_photo_count: { type: 'number', description: 'how many distinct product or place photos are on this page' }, review_count: { type: 'number', description: 'number of customer reviews or rating count shown on the page, 0 if none' }, founded_year: { type: 'string' }, product_photo_quality: { type: 'string', enum: ['none', 'poor', 'ok', 'great'], description: 'quality of product photography visible on the page' },
} };

export async function hunt(o: { segment?: string; city: string; n: number; dossiers?: number; country?: string }) {
  const t0 = Date.now(); const L = new Ledger(); const cc: CC = o.country ? ccOf(o.country) : inferCC(o.city);
  let segs: { seg: string; n: number }[];
  if (o.segment) segs = [{ seg: o.segment, n: o.n }];
  else {
    const arms = existsSync(RUNS + '/learn/arms.json') ? JSON.parse(readFileSync(RUNS + '/learn/arms.json', 'utf8')) : null;
    const list = (arms ? (Array.isArray(arms) ? arms : arms.segments || arms.arms || Object.entries(arms).map(([k, v]: any) => ({ segment: k, ...v }))) : []).map((a: any) => ({ ...a, segment: a.segment || a.arm })); // learn lane: {segments: [{arm, share}]}
    const shares = list.filter((a: any) => a.segment && SEGMENTS[a.segment]).map((a: any) => ({ seg: a.segment, share: a.next_budget_share ?? a.share ?? a.budget_share ?? 0 }));
    const tot = shares.reduce((s: number, a: any) => s + a.share, 0);
    segs = tot > 0 ? shares.map((a: any) => ({ seg: a.seg, n: Math.max(1, Math.round(o.n * a.share / tot)) })) : Object.keys(SEGMENTS).slice(0, 6).map(seg => ({ seg, n: Math.ceil(o.n / 6) }));
  }
  const all: any[] = [];
  await Promise.all(segs.map(async ({ seg, n }) => all.push(...await huntSegment(L, seg, o.city, n, cc))));
  all.sort((a, b) => b.score - a.score || (b.why.length - a.why.length));
  const top = Math.max(100, ...all.map((c: any) => c.score || 0)); // scale (not clamp) so the 0..100 score keeps the ranking
  for (const c of all) { c.raw_score = c.score; c.score = Math.max(0, Math.round((c.score || 0) * 100 / top)); }
  const out = { city: o.city, country: cc, segments: segs, at: now(), seconds: Math.round((Date.now() - t0) / 1000), keenable: { calls: L.calls, cost_usd: L.cost, features: [...L.features] }, candidates: all };
  ensure(RUNS + '/hunter/hunts'); const f = RUNS + '/hunter/hunts/' + (o.segment || 'bandit') + '-' + norm(o.city).replace(/ /g, '-') + '-' + Date.now() + '.json';
  writeFileSync(f, JSON.stringify(out, null, 2)); for (const c of all) appendFileSync(RUNS + '/hunter/candidates.jsonl', JSON.stringify({ ...c, city_query: o.city, country: cc, at: out.at }) + '\n');
  if (o.dossiers) { const { buildDossier } = await import('./dossier.ts'); await pool(all.filter(c => c.qualified).slice(0, o.dossiers), Number(process.env.GL_HUNT_CONC || 4), c => buildDossier(c.url, { segment: c.segment, city: cc !== 'FI' ? o.city : c.city || o.city, country: cc }).catch(() => null)); }
  return { file: f, seconds: out.seconds, keenable: out.keenable, top: all.slice(0, o.n).map(c => ({ name: c.name, url: c.url, segment: c.segment, city: c.city, address: c.address, lat: c.lat, lon: c.lon, geo_precision: c.geo_precision, score: c.score, qualified: c.qualified, ads: c.ads, why: c.why })) };
}

async function huntSegment(L: Ledger, seg: string, city: string, n: number, cc: CC = 'FI') {
  const S = SEGMENTS[seg] || { en: seg, fi: seg }; const area = areaOf(cc, city); const xm = cc === 'AU' || !!area?.cur; // xm: the markets added 4.12
  const qs = cc !== 'FI' ? [S.en + ' ' + city + ' small independent shop', 'best ' + S.en + ' in ' + city, S.en + ' ' + city + ' founder story', 'independent ' + S.en + ' ' + city + ' ' + (area?.st || '') + ' shop online', S.en + ' ' + (city === 'New York' ? 'Brooklyn' : city === 'Boston' ? 'Cambridge' : area?.alt || city) + ' owner'] : [S.en + ' ' + city + ' small independent shop', S.fi + ' ' + city, S.fi + ' ' + city + ' verkkokauppa', 'best ' + S.en + ' in ' + city, S.en + ' ' + city + ' founder story'];
  const rs = await Promise.all(qs.map(q => search(L, q, { max_results: 20 }).catch(() => null)));
  const direct = new Map<string, string>(); const listicles: string[] = [];
  const reg = (h: string) => h.replace(/^(en|fi|sv|shop|kauppa|store|www2?)\./, '');
  for (const r of rs) for (const x of r?.results || []) { const h0 = host(x.url); if (!h0) continue; const h = reg(h0); if (AGGREGATORS.test(h) || (xm && AGG_X.test(h))) { if (listicles.length < 4 && (/myhelsinki|timeout|europeancoffeetrip|50best|tripadvisor|expats|visit|eater|infatuation|nymag|bostonmagazine|boston\.com|secretnyc|yelp/.test(h) || (xm && LIST_X.test(h))) && /best|parhaat|top|places|guide|list/i.test(x.url + x.title)) listicles.push(x.url); continue; } if (!direct.has(h)) direct.set(h, 'https://' + (h0 === h ? h0 : h0.startsWith('www.') ? h0 : h) + '/'); }
  // listicles: extract named businesses + websites (Keenable fetch + schema)
  if (listicles.length) {
    const lr = await fetchPages(L, listicles, { content: { schema: { type: 'object', properties: { businesses: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, website: { type: 'string' } } } } } }, max_chars: 20000 } }).catch(() => null);
    for (const p of lr?.results || []) for (const b of p.structured?.businesses || []) { try { if (b.website && /^https?:/.test(b.website)) { const h = reg(host(b.website)); if (h && !AGGREGATORS.test(h) && !(xm && AGG_X.test(h)) && !direct.has(h)) direct.set(h, new URL(b.website).origin + '/'); } } catch {} }
  }
  const urls = [...direct.values()].slice(0, Math.max(12, n * 3));
  // qualify: 20 URLs per Keenable call, typed answer per page
  const quals: any[] = [];
  for (let i = 0; i < urls.length; i += 20) { const r = await fetchPages(L, urls.slice(i, i + 20), { content: { schema: qualSchema, max_chars: 6000 } }).catch(() => null); for (const [k, p] of (r?.results || []).entries()) quals.push({ url: urls[i + k], s: p.structured, title: p.title, err: p.error?.code }); }
  const cityOk = (c?: string) => !c || (cc !== 'FI' ? !!area && area.names.test(c) : /helsinki|espoo|vantaa|kauniainen|helsingfors|esbo/i.test(c)) || norm(c).includes(norm(city));
  const cands = quals.filter(q => q.s && q.s.name).map(q => {
    const s = q.s; const why: string[] = []; let score = 50;
    if (s.small_independent) { score += 10; why.push('small independent'); } if (s.founder_run) { score += 8; why.push('founder or owner run'); }
    if (s.is_chain || (s.locations_count || 0) > 3) { score -= 40; why.push('chain'); } if (s.is_agency_or_b2b) { score -= 40; why.push('agency or B2B'); }
    if (s.consumer_visual_product) { score += 10; why.push('visual consumer product'); } else { score -= 20; why.push('not visual'); }
    if (s.has_webshop) { score += 4; why.push('webshop'); }
    score += ({ great: 10, ok: 4, poor: -6, none: -12 } as any)[s.product_photo_quality] ?? 0; why.push('photos ' + (s.product_photo_quality || '?'));
    if (!cityOk(s.city)) { score -= 25; why.push('outside ' + city + ' area (' + s.city + ')'); }
    // tie-breakers so equal profiles do not all land on the same score: more photos to film, more social proof, a street address for the pin
    const pc = Math.max(0, Number(s.product_photo_count) || 0), rc = Math.max(0, Number(s.review_count) || 0);
    if (pc) { score += Math.min(6, Math.round(pc / 4)); why.push(pc + ' photos on the page'); }
    if (rc) { score += Math.min(4, Math.round(Math.log10(1 + rc) * 2)); why.push(rc + ' reviews shown'); }
    if (s.street_address && /\d/.test(s.street_address)) score += 1;
    if (s.founded_year && /^(19|20)\d\d$/.test(s.founded_year) && Number(s.founded_year) >= 2008) { score += 1; why.push('founded ' + s.founded_year); }
    return { name: s.name, url: q.url, segment: seg, city: s.city, address: s.street_address, what: s.what_they_sell, score, why, qualified: score >= 60 && !s.is_chain && !s.is_agency_or_b2b && s.consumer_visual_product !== false, via: ['keenable-search', 'keenable-fetch'] };
  }).sort((a, b) => b.score - a.score);
  // Meta Ad Library check for the qualified top (one Keenable fetch each)
  const top = cands.filter(c => c.qualified).slice(0, n + 2);
  await pool(top, 6, async c => {
    const u = 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=' + cc + '&q=' + encodeURIComponent(c.name) + '&search_type=keyword_unordered&media_type=all';
    const r = await fetchPages(L, [u], { content: { max_chars: 60000 } }).catch(() => null); const md = r?.results?.[0]?.content || '';
    const dn = host(c.url).split('.')[0]; const chunks = md.split(/Library ID:/).slice(1).filter(ch => ch.toLowerCase().includes(dn) || norm(ch).includes(norm(c.name)));
    const video = chunks.some(ch => /video|0:\d\d \/ \d:\d\d/i.test(ch));
    (c as any).ads = { running: chunks.length, video, source_url: u };
    if (!md) c.why.push('ad library unread'); else if (video) { c.score -= 25; c.why.push('already runs video ads'); c.qualified = false; } else if (chunks.length) { c.score += 5; c.why.push(chunks.length + ' image ads, no video (spends on ads)'); } else { c.score += 8; c.why.push('no Meta ads'); }
  });
  // pins for the map: geocode qualified candidates with an address (OpenStreetMap Nominatim, 1 request/s)
  for (const c of cands.filter(c => c.qualified).slice(0, n + 2)) {
    if (!c.address || !/\d/.test(c.address)) { (c as any).geo_precision = 'none'; continue; } // no street address: no pin (a city centroid pin would be fake)
    if (cc === 'AU') { const g = await geocodeAU(c.address, area, { suburb: c.city }); if (g) { (c as any).lat = g.lat; (c as any).lon = g.lon; (c as any).geo_precision = g.precision; } else (c as any).geo_precision = 'none'; continue; }
    if (cc === 'US' && !/^\s*\d/.test(c.address)) { (c as any).geo_precision = 'none'; continue; } // "EAST 53RD ST" is no street address
    if (cc === 'US') { c.address = c.address.replace(/,?\s*(\b(suite|ste|unit|apt|fl|floor)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)/gi, '').replace(/\([^)]*\)/g, ' ').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim(); const j: any = await nominatim('addressdetails=1&limit=1&countrycodes=us&q=' + encodeURIComponent([c.address, area && area.names.test(c.address) ? '' : (c.city || city), area?.st].filter(Boolean).join(', ')));
      const x = j?.[0]; const p = x ? (x.address?.house_number ? 'street-number' : x.address?.road ? 'street' : 'city') : 'none'; const lat = x ? +(+x.lat).toFixed(6) : undefined, lon = x ? +(+x.lon).toFixed(6) : undefined;
      if (x && p !== 'city' && streetOk(c.address, x.address) && inArea(area, lat, lon) && areaOk(area, x.display_name)) { (c as any).lat = lat; (c as any).lon = lon; (c as any).geo_precision = p; } else (c as any).geo_precision = x ? (p === 'city' ? 'city' : 'outside-area') : 'none';
      continue; }
    const q = [c.address, c.city || city, 'Finland'].filter(Boolean).join(', ');
    try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q), { headers: { 'user-agent': 'greenlight-hackathon/0.1' }, signal: AbortSignal.timeout(8000) }); const j: any = await r.json(); if (j?.[0]) { (c as any).lat = +(+j[0].lat).toFixed(6); (c as any).lon = +(+j[0].lon).toFixed(6); (c as any).geo_precision = 'street'; } } catch {}
    await Bun.sleep(1100);
  }
  return cands;
}
