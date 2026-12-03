// scout shared helpers: cached Keenable calls (through hunter/lib/keenable.ts, so calls are logged and counted) + Claude (gateway).
import { Ledger, kpost } from '../hunter/lib/keenable.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'fs';
import { createHash } from 'crypto';
export const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
export const OUT = RUNS + '/scout';
export const CACHE = OUT + '/cache';
for (const d of [OUT, CACHE]) if (!existsSync(d)) mkdirSync(d, { recursive: true });
export const L = new Ledger();
const LOG = OUT + '/keenable_log.jsonl';
export let cacheHits = 0;
// Every real call is appended to RUNS/scout/keenable_log.jsonl (endpoint, feature, ms, cost). Cached answers are reused, not re-billed.
export async function kc(path: string, body: any, feature: string, timeoutMs = 120000): Promise<any> {
  const key = createHash('sha1').update(path + JSON.stringify(body)).digest('hex').slice(0, 20);
  const f = CACHE + '/' + key + '.json';
  if (existsSync(f)) { cacheHits++; return JSON.parse(readFileSync(f, 'utf8')); }
  const mine = new Ledger();   // one ledger per call, so concurrent calls are logged exactly once
  try {
    const j = await kpost(mine, path, body, feature, timeoutMs);
    writeFileSync(f, JSON.stringify(j));
    return j;
  } finally {
    for (const e of mine.entries) { L.entries.push(e); appendFileSync(LOG, JSON.stringify({ ...e, feature, lane: 'scout' }) + '\n'); }
    mine.features.forEach(x => L.features.add(x));
  }
}
export const tmSearch = (q: string, as_of: string, o: any = {}) => kc('/v1/time-machine/search', { query: q, as_of, ...o }, 'time-machine-search');
export const tmFetch = (urls: string[], as_of: string, o: any = {}) => kc('/v1/time-machine/fetch', { urls, as_of, ...o }, 'time-machine-fetch');
export const tmVersions = (url: string, from: string, to: string, collapse = 'month') => kc('/v1/time-machine/versions', { url, from, to, collapse, limit: 50 }, 'time-machine-versions');
export const search = (q: string, o: any = {}) => kc('/v1/search', { query: q, ...o }, o.published_after ? 'search-published_after' : 'search');
export const fetchSchema = (urls: string[], schema: any, o: any = {}) => kc('/v1/fetch', { urls, content: { schema, max_chars: 20000 }, ...o }, 'fetch-schema', 180000);
export const fetchPrompt = (urls: string[], prompt: string, o: any = {}) => kc('/v1/fetch', { urls, content: { prompt, max_chars: 20000 }, ...o }, 'fetch-prompt', 180000);

export async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
export const norm = (s: string) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function host(u: string) { try { return new URL(u.startsWith('http') ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch { return ''; } }
export const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 10);

// Claude through the Claude gateway (env set by claude-gateway). Cached by prompt hash.
export async function claude(prompt: string, model = 'claude-fable-5-2', max_tokens = 32000): Promise<string> {   // SPEC 14:16 EET: Fable 5.2 at high effort
  const f = CACHE + '/llm-' + sha(model + prompt) + '.txt';
  if (existsSync(f)) return readFileSync(f, 'utf8');
  const base = process.env.ANTHROPIC_BASE_URL, key = process.env.ANTHROPIC_API_KEY;
  if (!base || !key) throw new Error('no Claude gateway env (run via scout/cli.ts, which re-execs under hsec + claude-gateway)');
  let last = '';
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(base.replace(/\/$/, '') + '/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model, max_tokens: Math.max(max_tokens, 32000), output_config: { effort: 'high' }, messages: [{ role: 'user', content: prompt }] }), signal: AbortSignal.timeout(600000) });
      const t = await r.text(); last = t.slice(0, 300);
      if (!r.ok) { await Bun.sleep(2000 * (a + 1)); continue; }
      const out = (JSON.parse(t).content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
      writeFileSync(f, out); return out;
    } catch (e: any) { last = String(e?.message || e); await Bun.sleep(1500); }
  }
  throw new Error('claude failed: ' + last);
}
export function parseJson<T = any>(s: string): T | null {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/); const raw = m ? m[1] : s;
  const i = Math.min(...['{', '['].map(c => { const k = raw.indexOf(c); return k < 0 ? 1e9 : k; }));
  const j = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
  try { return JSON.parse(raw.slice(i, j + 1)); } catch { return null; }
}
// Meta Ad Library page (read through Keenable fetch): raw markdown parsed deterministically (page name, start date, video),
// with Keenable's schema answer (`structured`) as a cross-check. Returns ads with advertiser page names.
export function parseAdPage(p: any): { ok: boolean; total: number | null; ads: { id: string; advertiser: string; landing?: string; started: string; video: boolean }[]; truncated: boolean } {
  if (!p || p.error) return { ok: false, total: null, ads: [], truncated: false };
  const md: string = p.content || '';
  const total = (md.match(/~?([\d,]+)\s+results?/) || [])[1];
  const ads = md.split(/Library ID:\s*/).slice(1).map(ch => {
    const id = (ch.match(/^(\d+)/) || [])[1] || '';
    const st = (ch.match(/Started running on\s+([A-Za-z]+ \d{1,2}, \d{4})/) || [])[1];
    const adv = (ch.match(/\n\[([^\]\n]{2,80})\]\(https:\/\/www\.facebook\.com\/(?!ads\/)[^)]*\)/) || [])[1] || (ch.match(/!\[Image \d+: ([^\]\n]{2,80})\]/) || [])[1] || '';
    const lu = (ch.match(/l\.php\?u=([^&)\s]+)/) || [])[1]; let landing = ''; try { landing = lu ? host(decodeURIComponent(lu)) : ''; } catch {}
    return { id, advertiser: adv, landing, started: st ? new Date(Date.parse(st + ' UTC')).toISOString().slice(0, 10) : '', video: /video|\b0:\d\d \/ \d:\d\d/i.test(ch) };
  }).filter(a => a.id && a.started);
  const sv = (p.structured?.ads || []) as any[];
  for (const a of ads) { const s = sv.find(x => x.library_id === a.id); if (s?.is_video) a.video = true; if (!a.advertiser && s?.advertiser) a.advertiser = s.advertiser; }
  if (!ads.length && sv.length) for (const s of sv) if (s.started_running) ads.push({ id: s.library_id || '', advertiser: s.advertiser || '', started: s.started_running, video: !!s.is_video });
  return { ok: true, total: total ? Number(total.replace(/,/g, '')) : (p.structured?.results_count ?? ads.length), ads, truncated: !!p.truncated };
}
// is this ad by this business? Strict: the advertiser page name, joined and without generic words, equals the business name
// (so "Andante Piano" is not "Andante" and "Löylykontti" is not "Löyly"); or the ad lands on the business's own site.
export function adIsBy(a: { advertiser?: string; landing?: string }, name: string, toks: string[], ownHost?: string | null, generic?: Set<string>) {
  const j = (s: string) => norm(s).split(' ').filter(w => w && !(generic && generic.has(w))).join('');
  const adv = a.advertiser || ''; const land = (a.landing || '').toLowerCase().replace(/^www\./, '');
  if (adv) { const A = norm(adv).replace(/ /g, ''), N = norm(name).replace(/ /g, ''); if (A === N || (j(adv) && j(adv) === j(name)) || (j(adv) && j(adv) === toks.join(''))) return true; }
  if (land && ownHost && land === ownHost.replace(/^www\./, '')) return true;
  if (land && !adv && toks.join('').length >= 6 && land.split('.').slice(0, -1).join('').replace(/[^a-z0-9]/g, '') === toks.join('')) return true;
  return false;
}
export const readJ = (f: string, d: any = null) => existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d;
export const writeJ = (f: string, j: any) => writeFileSync(f, JSON.stringify(j, null, 2));

// The market Touko asked for: Helsinki + Rovaniemi (team in Lapland tomorrow), businesses that make or serve their own thing.
export const MARKET: { city: string; segment: string; q: string[] }[] = [
  ...['Helsinki', 'Rovaniemi'].flatMap(city => [
    { city, segment: 'pizzeria', q: ['pizzeria ' + city, 'best pizza in ' + city, 'pizzeria ravintola ' + city] },
    { city, segment: 'cafe', q: ['cafe ' + city, 'best coffee shop in ' + city, 'kahvila ' + city] },
    { city, segment: 'bakery', q: ['bakery ' + city, 'best bakery in ' + city, 'leipomo ' + city] },
    { city, segment: 'restaurant', q: ['restaurant ' + city + ' local food', 'best restaurants in ' + city, 'ravintola ' + city] },
    { city, segment: 'sauna', q: ['public sauna ' + city, 'sauna experience ' + city, 'yleinen sauna ' + city] },
  ]),
  { city: 'Helsinki', segment: 'coffee-roastery', q: ['coffee roastery Helsinki', 'kahvipaahtimo Helsinki'] },
  { city: 'Rovaniemi', segment: 'husky-tours', q: ['husky safari Rovaniemi', 'husky farm Rovaniemi own dogs', 'huskysafari Rovaniemi'] },
  { city: 'Rovaniemi', segment: 'reindeer-tours', q: ['reindeer farm Rovaniemi', 'reindeer sleigh ride Rovaniemi family farm', 'poro tila Rovaniemi'] },
];
export const DIRECTORY = /(tripadvisor|wolt\.com|foodora|google\.|facebook\.com|instagram\.com|booking\.com|yelp|visitrovaniemi|myhelsinki|visitfinland|wikivoyage|wikipedia|raflaamo|eatbu|restaurantguru|thefork|lonelyplanet|getyourguide|viator|airbnb|expedia|hotels\.com|timeout|cylex|fonecta|finder\.fi|kauppalehti|asiakastieto|youtube|tiktok|reddit|santaclausvillage|lapland\.fi|visitlapland|klook|tiqets|hel\.fi|yle\.fi|hs\.fi|iltalehti|is\.fi|lapinkansa)/;
