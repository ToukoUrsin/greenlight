// Read each advertiser's Meta Ad Library results through Keenable fetch (live, max_age_hours 0): video ads, active and inactive.
//   bun adlib.ts [--max N] [--only name]   -> adlib.jsonl (one row per advertiser x query), merged into advertisers.jsonl by finalize
import { Ledger, fetchPages } from '../../../hunter/lib/keenable.ts';
import { OUT, now, readJsonl, append, pool, host, normName, saveLedger, retry } from './common.ts';
import { finalize } from './finalize.ts';
const a = process.argv.slice(2); const flag = (k: string) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const MAX = Number(flag('max') || 100000); const RUN = now().replace(/[:.]/g, '-'); const L = new Ledger();
const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
export function libUrl(q: string, country: string, status: 'all' | 'active' | 'inactive', media = 'video') {
  return 'https://www.facebook.com/ads/library/?active_status=' + status + '&ad_type=all&country=' + country + '&q=' + encodeURIComponent('"' + q + '"') + '&search_type=keyword_exact_phrase&media_type=' + media;
}
// own parser: Ad Library renders dates both as "Aug 17, 2026" and "30 Sep 2026" (hunter's parseAdLib only reads the first)
export function parseLib(c: string) {
  const total = Number((c.match(/~?([\d,]+)\s+results?/) || [])[1]?.replace(/,/g, '') || 0) || null;
  const parts = c.split(/Library ID:\s*/); const ads: any[] = [];
  for (let i = 1; i < parts.length; i++) {
    const ch = parts[i]; const id = (ch.match(/^(\d+)/) || [])[1]; if (!id) continue;
    const m1 = ch.match(/Started running on\s+([A-Za-z]{3,9} \d{1,2}, \d{4})/), m2 = ch.match(/Started running on\s+(\d{1,2} [A-Za-z]{3,9},? \d{4})/);
    const rng = ch.match(/([A-Za-z]{3} \d{1,2}, \d{4}|\d{1,2} [A-Za-z]{3} \d{4})\s*-\s*([A-Za-z]{3} \d{1,2}, \d{4}|\d{1,2} [A-Za-z]{3} \d{4})/);
    const ds = m1?.[1] || m2?.[1] || rng?.[1]; const t = ds ? Date.parse(ds.replace(',', '') + ' UTC') : NaN;
    const status = (parts[i - 1].match(/(Active|Inactive)[\s\u200b]*$/) || [])[1] || null;
    const page = ((ch.match(/!\[Image \d+: ([^\]]+?)\]/) || [])[1] || '').split(' - ')[0].trim() || null;
    const land = [...ch.matchAll(/l\.php\?u=([^&)\s]+)/g)].map(m => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } })[0] || null;
    const versions = Number((ch.match(/\*\*(\d+) ads\*\* use this creative/) || [])[1] || 0) || null;
    const ended = (ch.match(/(\d{1,2} [A-Za-z]{3} \d{4}|[A-Za-z]{3} \d{1,2}, \d{4})\s*-\s*(\d{1,2} [A-Za-z]{3} \d{4}|[A-Za-z]{3} \d{1,2}, \d{4})/) || [])[2] || null;
    const text = ch.replace(/^\d+/, '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(Started running on[^\n]*|Platforms|This ad has multiple versions|Open Dropdown|See ad details|Sorry, we're having trouble playing this video\.|\u200b|\* \* \*)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
    ads.push({ id, started: isNaN(t) ? null : new Date(t).toISOString().slice(0, 10), ended: ended ? (() => { const e = Date.parse(ended.replace(',', '') + ' UTC'); return isNaN(e) ? null : new Date(e).toISOString().slice(0, 10); })() : null, status, page, landing: land,
      format: /trouble playing this video|\bvideo\b|\d:\d\d \/ \d:\d\d/i.test(ch) ? 'video' : /!\[Image/.test(ch) ? 'image' : 'unknown', versions, text });
  }
  return { total, ads };
}
async function main() {
  const adv = readJsonl(OUT + '/advertisers.jsonl'); const done = new Set(readJsonl(OUT + '/adlib.jsonl').filter(r => !r.error).map(r => r.key + '|' + r.status));
  const only = flag('only');
  const jobs: any[] = [];
  for (const v of adv) { if (only && !normName(v.name).includes(normName(only))) continue;
    const c = (v.country || '').toUpperCase(); const country = /^[A-Z]{2}$/.test(c) && c !== 'NU' ? c : 'ALL';
    for (const status of ['all', 'inactive'] as const) if (!done.has(v.key + '|' + status)) jobs.push({ v, country, status }); }
  const work = jobs.slice(0, MAX); console.error('adlib reads', work.length);
  let n = 0;
  await pool(work, Number(flag('conc') || 6), async ({ v, country, status }) => {
    const url = libUrl(v.name, country, status);
    let r: any = null, c: string | undefined;
    for (let k = 0; k < 2; k++) { r = await retry(() => fetchPages(L, [url], { content: { max_chars: 150000 }, retrieval: { max_age_hours: 0 } })).catch(e => ({ error: String(e).slice(0, 200) })); c = r.results?.[0]?.content; if (c && /results?|No ads match|didn.t find any/i.test(c)) break; }
    const parsed = c ? parseLib(c) : null;
    const siteH = host(v.site || ''); const nn = normName(v.name).replace(/ /g, '');
    const ads = (parsed?.ads || []).map((x: any) => ({ ...x,
      matches_advertiser: !x.page && !x.landing ? null : !!((siteH && (x.landing || '').includes(siteH)) || (nn.length > 3 && normName((x.page || '') + ' ' + (x.landing || '')).replace(/ /g, '').includes(nn))) }));
    append(OUT + '/adlib.jsonl', [{ key: v.key, name: v.name, country, status, media_type: 'video', url, at: now(), total: parsed?.total ?? null, n_ads: ads.length, n_matching: ads.filter((x: any) => x.matches_advertiser).length, ads: ads.slice(0, 40), chars: c?.length || 0, error: r.error || (c ? null : 'no content') }]);
    if (++n % 20 === 0) { saveLedger(L, 'adlib', RUN); console.error(n, L.calls, L.cost); }
  });
  saveLedger(L, 'adlib', RUN); finalize();
  const rows = readJsonl(OUT + '/adlib.jsonl');
  console.log(JSON.stringify({ reads: work.length, with_ads: rows.filter(r => r.n_ads).length, with_matching: rows.filter(r => r.n_matching).length, calls: L.calls, cost_usd: L.cost }));
}
if (import.meta.main) await main();
