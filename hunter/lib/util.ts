import { mkdirSync, existsSync } from 'fs';
export const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
export const now = () => new Date().toISOString();
export function slugOf(url: string) { const h = new URL(url.startsWith('http') ? url : 'https://' + url).hostname.replace(/^www\./, ''); const parts = h.split('.'); return (parts.length > 2 && parts[0].length > 3 ? parts.slice(0, -1).join('-') : parts.slice(0, -1).join('-')).toLowerCase().replace(/[^a-z0-9-]/g, '-'); }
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

// ---- country (default Finland; a US dossier keeps country "US") ----
export type CC = 'FI' | 'US';
export function ccOf(x?: any): CC { const s = String(typeof x === 'string' ? x : (x?.country_code || x?.country || '')).trim(); return /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i.test(s) ? 'US' : 'FI'; }
// US metro areas: the city as given ("New York" = five boroughs; "Boston" = Boston, Cambridge, Somerville, Brookline) and its bounding box for pins
export const US_AREAS: Record<string, { city: string; state: string; st: string; names: RegExp; box: [number, number, number, number] }> = {
  'new york': { city: 'New York', state: 'New York', st: 'NY', names: /\b(new york|nyc|manhattan|brooklyn|queens|bronx|staten island|long island city|astoria|williamsburg|harlem|greenpoint|bushwick|flushing|ridgewood|dumbo|soho|tribeca|chelsea)\b/i, box: [40.477, 40.918, -74.26, -73.70] },
  boston: { city: 'Boston', state: 'Massachusetts', st: 'MA', names: /\b(boston|cambridge|somerville|brookline|jamaica plain|south end|back bay|dorchester|roxbury|charlestown|allston|brighton|east boston|south boston|beacon hill|north end|fenway|roslindale|west roxbury|hyde park|mattapan)\b/i, box: [42.225, 42.42, -71.20, -70.98] },
};
// inside the city, not just the box (Jersey City and Watertown are inside the boxes): ZIP code first, else the place names Nominatim gives
const ZIP_OK: Record<string, (z: number) => boolean> = {
  'New York': z => (z >= 10001 && z <= 10499) || z === 11004 || z === 11005 || (z >= 11100 && z <= 11499) || (z >= 11600 && z <= 11699),
  Boston: z => (z >= 2108 && z <= 2145) || z === 2163 || z === 2199 || (z >= 2201 && z <= 2228) || (z >= 2445 && z <= 2447) || z === 2467,
};
const NAME_OK: Record<string, RegExp> = { 'New York': /\b(New York County|Kings County|Queens County|Bronx County|Richmond County|Manhattan|Brooklyn|Queens|Bronx|Staten Island)\b/, Boston: /(^|, ?)(Boston|Cambridge|Somerville|Brookline)(,|$)/ };
export function areaOk(a: { city: string } | undefined, ...texts: (string | undefined)[]) {
  if (!a) return false; const t = texts.filter(Boolean).join(' | ');
  const zips = [...t.matchAll(/\b(\d{5})(?:-\d{4})?\b/g)].map(m => +m[1]).filter(z => z < 2800 || (z >= 10000 && z < 15000));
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
