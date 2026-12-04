import { mkdirSync, existsSync } from 'fs';
export const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
export const now = () => new Date().toISOString();
export function slugOf(url: string) { const h = new URL(url.startsWith('http') ? url : 'https://' + url).hostname.replace(/^www\./, '').replace(/\.(com|net|org|id|asn)\.au$/, '.au').replace(/\.(co|net|org)\.nz$/, '.nz').replace(/\.(co|org|ltd|me)\.uk$/, '.uk'); const parts = h.split('.'); return (parts.length > 2 && parts[0].length > 3 ? parts.slice(0, -1).join('-') : parts.slice(0, -1).join('-')).toLowerCase().replace(/[^a-z0-9-]/g, '-'); }
export function host(url: string) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }
export function ensure(d: string) { if (!existsSync(d)) mkdirSync(d, { recursive: true }); return d; }
export async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; try { out[i] = await fn(items[i], i); } catch (e) { out[i] = undefined as any; } } }));
  return out;
}
export async function sh(cmd: string[], opts: { cwd?: string } = {}): Promise<{ code: number; out: string }> {
  const p = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe', cwd: opts.cwd }); const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); const code = await p.exited; return { code, out: o + e };
}
export function initialName(n?: string) { if (!n) return undefined; const t = n.replace(/[“”"]/g, '').trim().split(/\s+/).filter(Boolean); if (!t.length) return undefined; if (t.length === 1) return t[0]; const last = t[t.length - 1]; return t[0] + ' ' + (last.endsWith('.') && last.length <= 3 ? last : last[0].toUpperCase() + '.'); }
export const norm = (s: string) => (s || '').toLowerCase().normalize('NFKC').replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function daysSince(d?: string) { if (!d) return undefined; const t = Date.parse(d); if (isNaN(t)) return undefined; return Math.max(0, Math.round((Date.now() - t) / 86400000)); }

// ---- country (default Finland; a US dossier keeps country "US", an Australian one "AU") ----
export type CC = 'FI' | 'US' | 'AU' | 'CA' | 'NZ' | 'GB' | 'IE';
export const CUR: Record<CC, string> = { FI: 'EUR', US: 'USD', AU: 'AUD', CA: 'CAD', NZ: 'NZD', GB: 'GBP', IE: 'EUR' };
export const LOCALE: Record<CC, string> = { FI: 'en-US', US: 'en-US', AU: 'en-AU', CA: 'en-CA', NZ: 'en-NZ', GB: 'en-GB', IE: 'en-IE' };
export const COUNTRY_NAME: Record<CC, string> = { FI: 'Finland', US: 'United States', AU: 'Australia', CA: 'Canada', NZ: 'New Zealand', GB: 'United Kingdom', IE: 'Ireland' };
export function ccOf(x?: any): CC { const s = String(typeof x === 'string' ? x : (x?.country_code || x?.country || '')).trim(); return /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i.test(s) ? 'US' : /^(au|aus|australia)$/i.test(s) ? 'AU' : /^(ca|can|canada)$/i.test(s) ? 'CA' : /^(nz|nzl|new zealand)$/i.test(s) ? 'NZ' : /^(gb|uk|gbr|united kingdom|great britain|england|scotland|wales|northern ireland)$/i.test(s) ? 'GB' : /^(ie|irl|ireland|republic of ireland)$/i.test(s) ? 'IE' : 'FI'; }
// US metro areas: the city as given ("New York" = five boroughs; "Boston" = Boston, Cambridge, Somerville, Brookline) and its bounding box for pins
// cur: the currency written next to catalogue prices (the first two areas have none and keep their old behaviour); alt: a second place name for the hunt queries
export type Area = { city: string; state: string; st: string; names: RegExp; box: [number, number, number, number]; cur?: string; alt?: string };
export const US_AREAS: Record<string, Area> = {
  'new york': { city: 'New York', state: 'New York', st: 'NY', names: /\b(new york|nyc|manhattan|brooklyn|queens|bronx|staten island|long island city|astoria|williamsburg|harlem|greenpoint|bushwick|flushing|ridgewood|dumbo|soho|tribeca|chelsea)\b/i, box: [40.477, 40.918, -74.26, -73.70] },
  boston: { city: 'Boston', state: 'Massachusetts', st: 'MA', names: /\b(boston|cambridge|somerville|brookline|jamaica plain|south end|back bay|dorchester|roxbury|charlestown|allston|brighton|east boston|south boston|beacon hill|north end|fenway|roslindale|west roxbury|hyde park|mattapan)\b/i, box: [42.225, 42.42, -71.20, -70.98] },
  // "San Francisco" = the Bay Area (San Francisco, the Peninsula, South Bay, East Bay, Marin, south Napa / Sonoma); "Los Angeles" = Los Angeles County south of the mountains
  'san francisco': { city: 'San Francisco', state: 'California', st: 'CA', cur: 'USD', alt: 'Oakland', names: /\b(san francisco|sf|bay area|oakland|berkeley|emeryville|alameda|san jose|palo alto|mountain view|sunnyvale|santa clara|redwood city|san mateo|daly city|south san francisco|sausalito|mill valley|san rafael|el cerrito|walnut creek|fremont|hayward|san leandro|menlo park|burlingame|half moon bay|pacifica|los gatos|campbell|cupertino|petaluma|napa|sonoma|vallejo|mission district|dogpatch|soma|noe valley|hayes valley|north beach|bernal heights|potrero hill|temescal|rockridge|fruitvale|jack london)\b/i, box: [37.10, 38.35, -123.05, -121.60] },
  'los angeles': { city: 'Los Angeles', state: 'California', st: 'CA', cur: 'USD', alt: 'Pasadena', names: /\b(los angeles|l\.a\.|dtla|santa monica|venice|culver city|pasadena|south pasadena|altadena|glendale|burbank|long beach|west hollywood|hollywood|north hollywood|silver lake|echo park|highland park|eagle rock|atwater village|los feliz|koreatown|boyle heights|arts district|little tokyo|chinatown|lincoln heights|glassell park|frogtown|beverly hills|malibu|alhambra|inglewood|el segundo|torrance|gardena|hawthorne|hermosa beach|redondo beach|san pedro|studio city|sherman oaks|van nuys|encino|westwood|mar vista|topanga)\b/i, box: [33.70, 34.35, -118.95, -117.65] },
};
// Australian metro areas, same shape (state = full name, st = NSW / VIC); prices are AUD
export const AU_AREAS: Record<string, Area> = {
  sydney: { city: 'Sydney', state: 'New South Wales', st: 'NSW', cur: 'AUD', alt: 'Marrickville', names: /\b(sydney|surry hills|newtown|marrickville|redfern|paddington|bondi|manly|balmain|leichhardt|glebe|darlinghurst|alexandria|rosebery|chippendale|enmore|st peters|waterloo|mosman|parramatta|brookvale|cronulla|coogee|randwick|potts point|rozelle|annandale|erskineville|camperdown|ultimo|pyrmont|the rocks|haymarket|crows nest|chatswood|dee why|double bay|woollahra|botany|mascot|artarmon|lane cove|inner west|northern beaches|eastern suburbs|dulwich hill|summer hill|ashfield|petersham|stanmore|zetland|kirrawee|caringbah|mona vale|avalon|freshwater|neutral bay|willoughby|ryde|penrith|blacktown|nsw|new south wales)\b/i, box: [-34.20, -33.40, 150.50, 151.45] },
  melbourne: { city: 'Melbourne', state: 'Victoria', st: 'VIC', cur: 'AUD', alt: 'Brunswick', names: /\b(melbourne|fitzroy|collingwood|brunswick|carlton|richmond|south yarra|prahran|st kilda|northcote|thornbury|preston|coburg|footscray|yarraville|abbotsford|port melbourne|windsor|hawthorn|kensington|cremorne|brighton|elsternwick|malvern|armadale|toorak|camberwell|kew|fairfield|reservoir|heidelberg|williamstown|seddon|docklands|southbank|moorabbin|cheltenham|mordialloc|clifton hill|ascot vale|moonee ponds|essendon|pascoe vale|balaclava|ripponlea|elwood|caulfield|oakleigh|box hill|ringwood|dandenong|vic|victoria)\b/i, box: [-38.25, -37.50, 144.50, 145.55] },
};
// inside the city, not just the box (Jersey City and Watertown are inside the boxes): ZIP code first, else the place names Nominatim gives
const ZIP_OK: Record<string, (z: number) => boolean> = {
  'New York': z => (z >= 10001 && z <= 10499) || z === 11004 || z === 11005 || (z >= 11100 && z <= 11499) || (z >= 11600 && z <= 11699),
  Boston: z => (z >= 2108 && z <= 2145) || z === 2163 || z === 2199 || (z >= 2201 && z <= 2228) || (z >= 2445 && z <= 2447) || z === 2467,
  'San Francisco': z => (z >= 94000 && z <= 94999) || (z >= 95000 && z <= 95199),
  'Los Angeles': z => z >= 90000 && z <= 91899,
};
// which 5-digit numbers in a text count as ZIP codes at all (the two east-coast areas keep the old rule)
const ZIP_RANGE: Record<string, (z: number) => boolean> = { 'San Francisco': z => z >= 90000 && z <= 96199, 'Los Angeles': z => z >= 90000 && z <= 96199 };
// Australian postcodes (4 digits, read only after the state name): Greater Sydney / Greater Melbourne
const AU_PC: Record<string, (p: number) => boolean> = {
  Sydney: p => (p >= 2000 && p <= 2249) || (p >= 2555 && p <= 2574) || (p >= 2740 && p <= 2786),
  Melbourne: p => (p >= 3000 && p <= 3211) || (p >= 3335 && p <= 3338) || (p >= 3427 && p <= 3429) || (p >= 3750 && p <= 3810) || (p >= 3910 && p <= 3944) || (p >= 3975 && p <= 3978),
};
const NAME_OK: Record<string, RegExp> = { 'New York': /\b(New York County|Kings County|Queens County|Bronx County|Richmond County|Manhattan|Brooklyn|Queens|Bronx|Staten Island)\b/, Boston: /(^|, ?)(Boston|Cambridge|Somerville|Brookline)(,|$)/,
  'San Francisco': /\b(San Francisco|San Mateo County|Santa Clara County|Alameda County|Contra Costa County|Marin County|Napa County|Sonoma County|Solano County)\b/, 'Los Angeles': /\bLos Angeles\b/,
  Sydney: /\b(Sydney|New South Wales|NSW)\b/, Melbourne: /\b(Melbourne|Victoria|VIC)\b/ };
export function areaOk(a: { city: string } | undefined, ...texts: (string | undefined)[]) {
  if (!a) return false; const t = texts.filter(Boolean).join(' | ');
  if (AU_PC[a.city]) { const pcs = [...t.matchAll(/\b(?:NSW|VIC|QLD|ACT|SA|WA|TAS|NT|New South Wales|Victoria|Queensland|South Australia|Western Australia|Tasmania)\b[,.]?\s+(\d{4})\b/gi)].map(m => +m[1]); return pcs.length ? pcs.some(AU_PC[a.city]) : NAME_OK[a.city].test(t); }
  const zips = [...t.matchAll(/\b(\d{5})(?:-\d{4})?\b/g)].map(m => +m[1]).filter(ZIP_RANGE[a.city] || (z => z < 2800 || (z >= 10000 && z < 15000)));
  if (zips.length) return zips.some(ZIP_OK[a.city] || (() => false));
  return NAME_OK[a.city]?.test(t) || false;
}
// the Nominatim hit is on the street that was asked for (not "Channel Center St" for "225 Center St"), and on the same house number when it has one
const SUFFIX = /^(st|street|ave|avenue|av|rd|road|blvd|boulevard|pl|place|ln|lane|dr|drive|ct|court|sq|square|ter|terrace|pkwy|parkway|hwy|way|row|wharf|plaza|n|s|e|w|north|south|east|west|saint|the|of)$/;
const ORD: Record<string, string> = { first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th' };
const stoks = (s: string) => s.toLowerCase().replace(/\./g, '').split(/[^a-z0-9]+/).map(w => ORD[w] || w).filter(w => w && !SUFFIX.test(w));
export function streetOk(q: string, a: any, lenient = false) {
  q = q.replace(/\([^)]*\)/g, ' ').replace(/,?\s*(\b(suite|ste|unit|apt|fl|floor)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)/gi, '').replace(/\s+/g, ' ');
  const m = q.trim().match(/^(\d+[a-z]?(?:-\d+)?)\s+([^,]+)/i); if (!m) return true; // no "number street" in the query: nothing to compare
  const road0 = String(a?.road || a?.pedestrian || a?.footway || ''); if (!road0) return false;
  const want = stoks(m[2]); if (!want.length) return true;
  const roads = [road0.replace(/\([^)]*\)/g, ' '), ...(road0.match(/\(([^)]*)\)/g) || []).map(x => x.slice(1, -1))]; // "Malcolm X Boulevard (Lenox Avenue)"
  if (!roads.some(r => { const have = stoks(r); return want.every(w => have.includes(w)) && (lenient || have.every(w => want.includes(w))); })) return false;
  if (a?.house_number && String(a.house_number).toLowerCase().split(/[;,]/)[0].trim().replace(/[^0-9-]/g, '') !== m[1].toLowerCase().replace(/[^0-9-]/g, '')) return false;
  return true;
}
export function usArea(city?: string) { if (!city) return undefined; const c = city.toLowerCase(); for (const [k, a] of Object.entries(US_AREAS)) if (c.includes(k) || a.names.test(c)) return a; return undefined; }
export function auArea(city?: string, keysOnly = false) { if (!city) return undefined; const c = city.toLowerCase(); for (const [k, a] of Object.entries(AU_AREAS)) if (c.includes(k)) return a; if (!keysOnly) for (const a of Object.values(AU_AREAS)) if (a.names.test(c)) return a; return undefined; }
// country when the caller gives none: the old areas as before; the new ones only by their own name (a suburb name alone never switches country)
export function inferCC(city?: string): CC { const a = usArea(city); if (a && (!a.cur || /\b(san francisco|bay area|los angeles)\b/i.test(city || ''))) return 'US'; return auArea(city, true) ? 'AU' : 'FI'; }
export function areaOf(cc: CC, city?: string) { return cc === 'US' ? usArea(city) : cc === 'AU' ? auArea(city) : undefined; }
export const poolSfx = (cc: CC) => cc === 'FI' ? '' : '-' + cc.toLowerCase();
export function inArea(a: { box: [number, number, number, number] } | undefined, lat?: number, lon?: number) { return !!a && lat != null && lon != null && lat >= a.box[0] && lat <= a.box[1] && lon >= a.box[2] && lon <= a.box[3]; }
// Nominatim, 1 request/s across every process on the box (16 hunters share it): mkdir lock + last-call stamp
export async function nominatim(params: string): Promise<any[] | null> {
  const { mkdirSync, rmdirSync, statSync, readFileSync: rf, writeFileSync: wf } = await import('fs');
  ensure(RUNS + '/hunter'); const lock = RUNS + '/hunter/.nominatim.lock', stamp = RUNS + '/hunter/.nominatim.last'; const t0 = Date.now();
  while (true) { try { mkdirSync(lock); break; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 15000) rmdirSync(lock); } catch {} if (Date.now() - t0 > 120000) break; await Bun.sleep(150 + Math.random() * 150); } }
  try {
    let last = 0; try { last = Number(rf(stamp, 'utf8')) || 0; } catch {}
    const wait = last + 1100 - Date.now(); if (wait > 0) await Bun.sleep(wait);
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&' + params, { headers: { 'user-agent': 'greenlight-hackathon/0.1' }, signal: AbortSignal.timeout(10000) }).catch(() => null);
    wf(stamp, String(Date.now()));
    if (!r || !r.ok) return null; return await r.json().catch(() => null);
  } finally { try { rmdirSync(lock); } catch {} }
}
// ---- Australian street addresses: "Shop 3, 45 King St, Newtown NSW 2042", "4/12 Smith Pde, Fitzroy VIC 3065" ----
const AU_ABBR: Record<string, string> = { pde: 'parade', cres: 'crescent', tce: 'terrace', hwy: 'highway', cl: 'close', gr: 'grove', esp: 'esplanade', cct: 'circuit', bvd: 'boulevard' };
export function auAddr(addr: string) {
  let s = addr.replace(/\([^)]*\)/g, ' ').replace(/\baustralia\b\.?/gi, '').replace(/\s+/g, ' ').trim().replace(/[,\s]+$/, '');
  const pc = (s.match(/\b(?:NSW|VIC|New South Wales|Victoria)\b[,.]?\s+(\d{4})\b/i) || s.match(/[,\s](\d{4})$/) || [])[1];
  const st = (s.match(/\b(NSW|VIC|New South Wales|Victoria)\b/i) || [])[1];
  if (pc) s = s.replace(new RegExp('[,\\s]+' + pc + '$'), '').replace(new RegExp('(\\b(?:NSW|VIC|New South Wales|Victoria)\\b[,.]?\\s+)' + pc + '\\b', 'i'), '$1');
  s = s.replace(/,?\s*\b(NSW|VIC|New South Wales|Victoria)\b\.?/gi, '').replace(/[,\s]+$/, '');
  s = s.replace(/^((shop|unit|suite|level|lvl|studio|lot|warehouse|factory|building|bldg)\.?\s*[\w-]*\s*[,/]\s*)+/i, '').replace(/^[a-z]?\d+[a-z]?\s*\/\s*(?=\d)/i, '');
  const parts = s.split(',').map(x => x.trim()).filter(Boolean);
  let first = parts[0] || ''; let suburb = parts.slice(1).find(p => !/\d/.test(p));
  if (!suburb) { const m = first.match(/^(\d+[a-z]?(?:-\d+[a-z]?)?\s+.+?\b(?:st|street|rd|road|ave|avenue|pde|parade|ln|lane|pl|place|dr|drive|hwy|highway|cres|crescent|tce|terrace|ct|court|way|cl|close|gr|grove|blvd|boulevard|sq|square|esp|esplanade|arcade|walk|row)\b\.?)\s+([a-z .'-]+)$/i); if (m) { first = m[1]; suburb = m[2].trim(); } }
  first = first.replace(/\b(pde|cres|tce|hwy|cl|gr|esp|cct|bvd)\b\.?/gi, w => AU_ABBR[w.toLowerCase().replace('.', '')] || w);
  return { first, suburb, st, pc };
}
// street-level only, inside the metro area (box + postcode), never a centroid; same result shape as the US geocoder plus display / addr
export async function geocodeAU(addr: string, area: Area | undefined, hint: { suburb?: string; pc?: string } = {}) {
  const p = auAddr(addr); if (!/^\d/.test(p.first)) return null;
  const suburb = p.suburb || (hint.suburb && !/\d/.test(hint.suburb) ? hint.suburb : undefined), pc = p.pc || ((hint.pc || '').match(/\b\d{4}\b/) || [])[0], st = area?.st || p.st || '';
  const num = (p.first.match(/^\d+/) || [])[0]!; const road = p.first.replace(/^(\d+)[a-z]?(?:-\d+[a-z]?)?/i, '$1');
  const qs = [...new Set([[road, suburb, [st, pc].filter(Boolean).join(' ')].filter(Boolean).join(', '), pc ? road + ', ' + [st, pc].filter(Boolean).join(' ') : '', suburb || !area ? '' : road + ', ' + area.city + ', ' + area.state].filter(Boolean))];
  for (const qq of qs) {
    const j: any = await nominatim('addressdetails=1&limit=1&countrycodes=au&q=' + encodeURIComponent(qq));
    const x = j?.[0]; if (!x) continue; const a = x.address || {}; const precision = a.house_number ? 'street-number' : a.road ? 'street' : 'city';
    const lat = +(+x.lat).toFixed(6), lon = +(+x.lon).toFixed(6);
    const hn = String(a.house_number || '').split(/[^0-9]+/).filter(Boolean).map(Number); const hnOk = !hn.length || hn.includes(+num) || (hn.length === 2 && +num >= hn[0] && +num <= hn[1]);
    if (precision !== 'city' && hnOk && streetOk(road, { ...a, house_number: undefined }) && (!area || (inArea(area, lat, lon) && areaOk(area, x.display_name)))) return { lat, lon, precision, source: 'nominatim: ' + x.display_name, display: x.display_name as string, addr: a, query: qq };
  }
  return null;
}
// ---- plain HTTP page read (no Keenable, no browser): html, visible text, JSON-LD, same-site links ----
const PUA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en' };
export async function plainPage(url: string, ms = 12000) {
  const empty = { url, final: url, html: '', text: '', title: '', desc: '', jsonld: '', links: [] as string[], status: 0 };
  try {
    const r = await fetch(url, { headers: PUA, signal: AbortSignal.timeout(ms), redirect: 'follow' }); if (!r.ok || !/html|text/.test(r.headers.get('content-type') || 'html')) return { ...empty, status: r.status };
    const html = (await r.text()).slice(0, 1500000); const final = r.url || url; const dom = host(final);
    const dec = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&apos;|&#8217;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&#x27;/g, "'").replace(/&ndash;|&mdash;|&#8211;|&#8212;/g, '-').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#64;/g, '@');
    const title = dec((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const desc = dec((html.match(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]*content=["']([^"']*)["']/i) || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["'](?:description|og:description)["']/i) || [])[1] || '').slice(0, 400);
    const jsonld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1].replace(/\s+/g, ' ').trim()).join('\n').slice(0, 3000);
    const text = dec(html.replace(/<(script|style|svg|noscript|template|iframe)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/(p|div|li|h\d|section|br|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t\r]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    const links = [...new Set([...html.matchAll(/href=["']([^"'#]+)["']/g)].map(m => { try { return new URL(dec(m[1]), final).href.split('#')[0]; } catch { return ''; } }).filter(h => h && /^https?:/.test(h) && host(h) === dom && !/\.(css|js|png|jpe?g|webp|svg|ico|xml|json|woff2?|pdf)(\?|$)/i.test(h)))];
    return { url, final, html, text, title, desc, jsonld, links, status: r.status };
  } catch { return empty; }
}
