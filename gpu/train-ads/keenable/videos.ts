// Within-account contrast on TikTok: for each advertiser, find its own TikTok account through Keenable search (site tiktok.com),
// read every video page Keenable can fetch (the page shows "N views · likes · comments · shares · saves"), and label videos
// against the same account's median: same brand, same audience, different creative. That is the cleanest performer / non-performer
// contrast we can get without our own ad data, and every row has a fetchable video link.
//   bun videos.ts [--max N]   -> account-videos.jsonl (every parsed video), labelled rows appended to evidence-all.jsonl
import { Ledger, search as search0, fetchPages as fetchPages0 } from '../../../hunter/lib/keenable.ts';
import { OUT, now, readJsonl, append, pool, normName, saveLedger, retry } from './common.ts';
import { finalize } from './finalize.ts';
import { createHash } from 'crypto';
const a = process.argv.slice(2); const flag = (k: string) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const MAX = Number(flag('max') || 100000); const RUN = now().replace(/[:.]/g, '-'); const L = new Ledger();
const search = (q: string) => retry(() => search0(L, q, { max_results: 20, site: 'tiktok.com' }));
const fetchPages = (u: string[]) => retry(() => fetchPages0(L, u, { content: { max_chars: 2500 } }));
const CORE = new Set(['cafe', 'coffee-roastery', 'bakery', 'restaurant', 'chocolate', 'icecream', 'ceramics', 'florist', 'candles', 'skincare', 'craft-brewery', 'distillery', 'tea', 'food-brand', 'drink-brand', 'homeware', 'jewellery', 'shop']);
const SEGWORD: Record<string, string> = { cafe: 'cafe', 'coffee-roastery': 'coffee', bakery: 'bakery', restaurant: 'food', chocolate: 'chocolate', icecream: 'ice cream', ceramics: 'pottery', florist: 'flowers', candles: 'candles', skincare: 'skincare', 'craft-brewery': 'beer', tea: 'tea' };
const num = (s: string) => { const m = s.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i); if (!m) return null; return Math.round(Number(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 } as any)[(m[2] || '').toUpperCase()] || Number(m[1])); };
export function parseTikTok(c: string) {
  const by = c.match(/Video by (.+?) \(@([\w.]+)\) · (\d{4}-\d{2}-\d{2}|\d{1,2}-\d{1,2})(?: · (\d+:\d\d))?/);
  const st = c.match(/([\d.,]+[KMB]?) views · ([\d.,]+[KMB]?) likes · ([\d.,]+[KMB]?) comments · ([\d.,]+[KMB]?) shares(?: · ([\d.,]+[KMB]?) saves)?/i);
  if (!by || !st) return null;
  return { name: by[1], handle: by[2], date: by[3].length === 10 ? by[3] : null, duration: by[4] || null, views: num(st[1]), likes: num(st[2]), comments: num(st[3]), shares: num(st[4]), saves: st[5] ? num(st[5]) : null, counter_line: st[0], caption: c.slice(0, c.indexOf('Video by')).replace(/\s+/g, ' ').trim().slice(0, 300) };
}
const BIZWORD = /(bakery|bakes|bakehouse|patisserie|boulangerie|cafe|café|coffee|roaster|roastery|espresso|candle|candles|wax|ceramic|pottery|clay|studio|flower|florist|floral|bloom|chocolate|choco|gelato|creamery|ice ?cream|brew|brewing|brewery|kitchen|eatery|pizza|donut|doughnut|cookie|cakes?|sweets|deli|tea|skincare|soap|apothecary|shop|co\b|company|market|leipomo|kahvila|paahtimo|bageri|kafé|konditori|bäckerei|rösterei|eisdiele)/i;
const SBTAG = /#(smallbusiness|smallbiz|shoplocal|supportlocal|smallbusinessowner|smallbusinesscheck|localbusiness|familybusiness|handmade|pienyrittäjä|pienyritys|småföretag|kleinunternehmen|bakerytok|candletok|potterytok|cafetok|coffeetok)\b/i;
const DISCOVER = [
  ['bakery smallbusiness', 'bakery'], ['local bakery new pastry', 'bakery'], ['sourdough bakery shop', 'bakery'], ['cake shop small business', 'bakery'], ['cookie shop small business', 'bakery'], ['donut shop', 'bakery'],
  ['coffee shop small business', 'cafe'], ['cafe owner day in the life', 'cafe'], ['new cafe opening', 'cafe'], ['coffee roastery small batch', 'coffee-roastery'], ['coffee roaster smallbusiness', 'coffee-roastery'],
  ['restaurant owner small business', 'restaurant'], ['family restaurant support local', 'restaurant'], ['food truck small business', 'restaurant'], ['pizza shop owner', 'restaurant'],
  ['chocolate shop handmade', 'chocolate'], ['chocolatier small business', 'chocolate'], ['ice cream shop small business', 'icecream'], ['gelato shop', 'icecream'],
  ['pottery studio small business', 'ceramics'], ['ceramics handmade mugs shop', 'ceramics'], ['florist small business', 'florist'], ['flower shop day in the life', 'florist'],
  ['candle business small business', 'candles'], ['candle shop handmade', 'candles'], ['skincare small business handmade', 'skincare'], ['soap shop small business', 'skincare'],
  ['brewery craft beer small brewery', 'craft-brewery'], ['tea shop small business', 'tea'],
  ['leipomo', 'bakery'], ['kahvila Helsinki', 'cafe'], ['kahvipaahtimo', 'coffee-roastery'], ['pienyrittäjä leipomo', 'bakery'], ['keramiikka käsintehty', 'ceramics'], ['kukkakauppa', 'florist'], ['jäätelö kioski', 'icecream'],
  ['bageri Stockholm', 'bakery'], ['kafé Stockholm', 'cafe'], ['konditori', 'bakery'], ['Bäckerei', 'bakery'], ['Café Berlin', 'cafe'], ['Kaffeerösterei', 'coffee-roastery'], ['Eisdiele', 'icecream'], ['Konditorei', 'bakery'],
];
const CITIES = ['London', 'New York', 'Los Angeles', 'Toronto', 'Sydney', 'Melbourne', 'Dublin', 'Helsinki', 'Stockholm', 'Berlin', 'Copenhagen', 'Oslo', 'Amsterdam', 'Manchester', 'Chicago', 'Austin'];
const CITY_SEGS: [string, string][] = [['bakery', 'bakery'], ['coffee shop', 'cafe'], ['ice cream', 'icecream'], ['chocolate shop', 'chocolate'], ['pottery studio', 'ceramics'], ['florist', 'florist'], ['candle shop', 'candles'], ['small restaurant', 'restaurant']];
if (a.includes('--cities2')) { CITY_SEGS.length = 0; CITY_SEGS.push(['skincare brand', 'skincare'], ['craft brewery', 'craft-brewery'], ['donut shop', 'bakery'], ['cookie shop', 'bakery'], ['gelato', 'icecream'], ['coffee roaster', 'coffee-roastery'], ['cake shop', 'bakery'], ['tea shop', 'tea'], ['flower shop', 'florist'], ['ceramics', 'ceramics']); }
if (a.includes('--cities3')) { CITIES.length = 0; CITIES.push('Tampere', 'Turku', 'Gothenburg', 'Malmö', 'Hamburg', 'Munich', 'Vienna', 'Zurich', 'Brooklyn', 'San Francisco', 'Seattle', 'Portland', 'Vancouver', 'Brisbane', 'Auckland', 'Edinburgh'); }
if (a.includes('--cities4')) { CITIES.length = 0; CITIES.push('Philadelphia', 'Boston', 'Atlanta', 'Miami', 'Denver', 'Nashville', 'Houston', 'Dallas', 'Bristol', 'Leeds', 'Birmingham', 'Glasgow', 'Perth', 'Adelaide', 'Montreal', 'Calgary'); }
if (a.includes('--cities')) { DISCOVER.length = 0; for (const c of CITIES) for (const [s, seg] of CITY_SEGS) DISCOVER.push([s + ' ' + c, seg]); }
if (a.includes('--local')) { DISCOVER.length = 0;
  const L3: [string[], [string, string][]][] = [
    [['Helsinki', 'Tampere', 'Turku', 'Oulu', 'Jyväskylä', 'Espoo'], [['leipomo', 'bakery'], ['kahvila', 'cafe'], ['jäätelö', 'icecream'], ['kukkakauppa', 'florist'], ['keramiikka', 'ceramics'], ['suklaa', 'chocolate'], ['kahvipaahtimo', 'coffee-roastery']]],
    [['Stockholm', 'Göteborg', 'Malmö', 'Uppsala'], [['bageri', 'bakery'], ['kafé', 'cafe'], ['konditori', 'bakery'], ['blomsterhandel', 'florist'], ['keramik', 'ceramics'], ['choklad', 'chocolate'], ['glass', 'icecream']]],
    [['Berlin', 'Hamburg', 'München', 'Köln', 'Wien', 'Zürich'], [['Bäckerei', 'bakery'], ['Café', 'cafe'], ['Konditorei', 'bakery'], ['Eisdiele', 'icecream'], ['Blumenladen', 'florist'], ['Töpferei', 'ceramics'], ['Chocolaterie', 'chocolate']]]];
  for (const [cs, ss] of L3) for (const c of cs) for (const [s, seg] of ss) DISCOVER.push([s + ' ' + c, seg]); }
async function discover(): Promise<any[]> {
  const seen = new Set(readJsonl(OUT + '/account-videos.jsonl').map(r => r.handle).filter(Boolean));
  const found = new Map<string, any>();
  await pool(DISCOVER, 6, async ([q, seg]) => {
    for (const qq of [q, q + ' fyp']) { const r: any = await search(qq).catch(() => null);
      for (const x of r?.results || []) { const m = String(x.snippet || '').match(/Video by (.+?) \(@([\w.]+)\)/); if (!m || seen.has(m[2])) continue;
        const cap = String(x.snippet || ''); if (!(BIZWORD.test(m[1] + ' ' + m[2]) || SBTAG.test(cap))) continue;
        if (!found.has(m[2])) found.set(m[2], { key: 'tt:' + m[2].toLowerCase(), name: m[1], segment: seg, country: null, site: null, social_handle: '@' + m[2], handle_known: m[2], discovered_by: qq }); } }
  });
  console.error('discovered accounts', found.size); return [...found.values()];
}
async function main() {
  const adv = a.includes('--discover') ? await discover() : readJsonl(OUT + '/advertisers.jsonl').filter(v => CORE.has(v.segment));
  const done = new Set(readJsonl(OUT + '/account-videos.jsonl').map(r => r.advertiser_key));
  // most useful first: the core niche segments, then advertisers with more evidence rows
  const PRI = ['bakery', 'cafe', 'coffee-roastery', 'icecream', 'chocolate', 'ceramics', 'florist', 'candles', 'restaurant', 'skincare', 'craft-brewery', 'tea', 'distillery'];
  const pri = (v: any) => { const i = PRI.indexOf(v.segment); return (i < 0 ? 50 : i) - Math.min(5, (v.evidence_urls || []).length) * 0.5; };
  const todo = adv.filter(v => !done.has(v.key)).sort((x, y) => pri(x) - pri(y)).slice(0, MAX); console.error('advertisers', todo.length);
  // known handles from evidence video links
  const ev = readJsonl(OUT + '/evidence.jsonl'); const handleOf = new Map<string, string>();
  for (const e of ev) for (const u of e.video_urls || []) { const m = u.match(/tiktok\.com\/@([\w.]+)\/video/); if (m && normName(m[1]).replace(/ /g, '').includes(normName(e.advertiser).replace(/ /g, '').slice(0, 6))) handleOf.set(normName(e.advertiser), m[1]); }
  let accounts = 0, videos = 0, labelled = 0;
  await pool(todo, 6, async (v) => {
    const qs = [v.name + ' ' + (SEGWORD[v.segment] || ''), v.social_handle ? '@' + String(v.social_handle).replace(/^@/, '') : v.name + ' tiktok'];
    const res = (await Promise.all(qs.map(q => search(q).catch(() => null)))).flatMap((r: any) => r?.results || []);
    // the account: a handle whose "Video by NAME (@handle)" names this advertiser, or the handle seen in evidence
    const nn = normName(v.name).replace(/ /g, ''); const counts = new Map<string, number>();
    for (const x of res) { const m = String(x.snippet || '').match(/Video by (.+?) \(@([\w.]+)\)/) || String(x.url).match(/()@([\w.]+)\//);
      if (!m) continue; const owner = normName((m[1] || '') + ' ' + m[2]).replace(/ /g, ''); const hn = normName(m[2]).replace(/ /g, ''); if (nn.length >= 4 && (normName(m[1] || '').replace(/ /g, '') === nn || (hn.includes(nn) && nn.length / hn.length >= 0.5) || (owner.includes(nn) && nn.length >= 8))) counts.set(m[2], (counts.get(m[2]) || 0) + 1); }
    let handle = v.handle_known || handleOf.get(v.key) || [...counts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
    if (!handle) { append(OUT + '/account-videos.jsonl', [{ advertiser_key: v.key, advertiser: v.name, handle: null, note: 'no own TikTok account found', at: now() }]); return; }
    // more of the account's videos (search returns only a few per query, so several phrasings) + the profile counters
    const mq = ['@' + handle, handle, handle + ' fyp', 'Video by ' + v.name, v.name + ' new', v.name + ' ' + (SEGWORD[v.segment] || 'shop') + ' viral'];
    const more = (await Promise.all(mq.map(q => search(q).catch(() => null)))).flatMap((r: any) => r?.results || []);
    const prof: any = await retry(() => fetchPages0(L, ['https://www.tiktok.com/@' + handle], { content: { max_chars: 1000 } })).catch(() => null);
    const pc = prof?.results?.[0]?.content || ''; const pm = pc.match(/([\d.,]+[KMB]?) followers · ([\d.,]+[KMB]?) likes · ([\d.,]+[KMB]?) videos/);
    const profile = pm ? { followers: num(pm[1]), likes: num(pm[2]), videos: num(pm[3]) } : null; const avgLikes = profile && profile.videos ? Math.round((profile.likes || 0) / profile.videos) : null;
    const urls = [...new Set([...res, ...more].map((x: any) => String(x.url).replace(/\?.*$/, '')).filter(u => new RegExp('tiktok\\.com/@' + handle.replace(/\./g, '\\.') + '/video/\\d+$', 'i').test(u)))].slice(0, 40);
    const vids: any[] = [];
    for (let i = 0; i < urls.length; i += 20) { const f: any = await fetchPages(urls.slice(i, i + 20)).catch(() => null);
      for (const p of f?.results || []) { const t = parseTikTok(p.content || ''); if (t && t.views != null) vids.push({ url: p.url, ...t }); } }
    accounts++; videos += vids.length;
    const fetchedAt = now(); const old = vids.filter(x => !x.date || Date.now() - Date.parse(x.date) > 14 * 86400000);
    const sorted = old.map(x => x.views).sort((p, q) => p - q); const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
    const rows: any[] = [];
    for (const x of vids) {
      let label: string | null = null; const age = x.date ? Math.round((Date.now() - Date.parse(x.date)) / 86400000) : null;
      let basis = '';
      if (age == null || age > 14) {
        if (old.length >= 5 && median != null) { basis = 'median'; if (x.views >= Math.max(3 * median, 10000)) label = 'performer'; else if (x.views <= median / 3) label = 'non_performer'; }
        else if (avgLikes && x.likes != null && (profile!.videos || 0) >= 8) { basis = 'profile'; if (x.likes >= 3 * avgLikes && x.views >= 10000) label = 'performer'; else if (x.likes <= 0.15 * avgLikes) label = 'non_performer'; }
      }
      append(OUT + '/account-videos.jsonl', [{ advertiser_key: v.key, advertiser: v.name, segment: v.segment, country: v.country, handle, ...x, age_days: age, account_videos_read: vids.length, account_median_views: median, profile, avg_likes_per_video: avgLikes, label, label_basis: basis || null, fetched_at: fetchedAt }]);
      if (!label) continue; labelled++;
      rows.push({ id: 'kv-' + createHash('sha1').update(x.url).digest('hex').slice(0, 12), advertiser: v.name, segment: v.segment, country: v.country, city: null, business_size: 'small', site: v.site, social_handle: '@' + handle,
        campaign: x.caption, campaign_date: x.date, is_video: true, ad_kind: 'organic_post', label,
        signal: basis === 'median' ? { kind: 'views_vs_account_median', value: x.views + ' views vs account median ' + median + ' (' + (Math.round(x.views / Math.max(1, median!) * 10) / 10) + 'x, ' + old.length + ' videos read)', text: x.counter_line }
          : { kind: 'likes_vs_account_average', value: x.likes + ' likes vs account average ' + avgLikes + ' per video (' + (Math.round(x.likes / Math.max(1, avgLikes!) * 100) / 100) + 'x; profile: ' + pc.match(/[\d.,]+[KMB]? followers · [\d.,]+[KMB]? likes · [\d.,]+[KMB]? videos/)![0] + ')', text: x.counter_line },
        evidence_url: x.url, evidence_title: x.caption, evidence_quote: x.counter_line, published_at: x.date ? x.date + 'T00:00:00Z' : null, acquired_at: fetchedAt,
        video_url: x.url, video_urls: [x.url], platform: 'tiktok', ad_library_id: null, source_kind: 'platform-page-counter', is_real_business: true, duration: x.duration,
        account_profile: profile, engagement: { views: x.views, likes: x.likes, comments: x.comments, shares: x.shares, saves: x.saves }, account_median_views: median, known_at_launch: null, known_later: null, via: 'keenable-fetch', found_by_query: v.discovered_by ? 'tiktok discovery: ' + v.discovered_by : 'tiktok account @' + handle, at: fetchedAt });
    }
    append(OUT + '/evidence-all.jsonl', rows);
    if (accounts % 10 === 0) { saveLedger(L, 'videos', RUN); finalize(); console.error('accounts', accounts, 'videos', videos, 'labelled', labelled, 'calls', L.calls, 'usd', L.cost); }
  });
  saveLedger(L, 'videos', RUN); const f = finalize();
  console.log(JSON.stringify({ advertisers: todo.length, accounts, videos, labelled, finalize: f, calls: L.calls, cost_usd: L.cost }));
}
if (import.meta.main) await main();
