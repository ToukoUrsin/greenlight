// Keenable topic monitors so new evidence keeps arriving without re-running the search.
//   bun monitors.ts create | list | trigger | poll
// poll: new monitor results -> the same strict fetch+schema extraction as find.ts -> incoming.jsonl (evidence row shape, via "keenable-monitor").
// State: monitors.json in the output folder (not RUNS/hunter/monitors.json).
import { kreq, kget, Ledger } from '../../../hunter/lib/keenable.ts';
import { OUT, now, readJsonl, append, saveLedger, retry, pool } from './common.ts';
import { processBatch, L } from './find.ts';
import { finalize } from './finalize.ts';
import { existsSync, readFileSync, writeFileSync } from 'fs';
const STATE = OUT + '/monitors.json'; const RUN = now().replace(/[:.]/g, '-');
const TOPICS = [
  { key: 'smb-video-ad-case-studies', query: 'case study or results post about a video ad, TikTok, Instagram Reel or YouTube Short by a small consumer business (cafe, bakery, restaurant, coffee roastery, chocolate maker, ice cream shop, florist, ceramics studio, candle brand, skincare brand, brewery) that states numbers: views, sales, ROAS, CTR, orders, sold out' },
  { key: 'viral-cafe-bakery-restaurant', query: 'a cafe, bakery, restaurant, ice cream or dessert shop went viral on TikTok or Instagram Reels and the article reports queues, selling out or view counts' },
  { key: 'ad-flops-postmortems', query: 'a small business or small consumer brand ad, video ad or campaign flopped, was pulled after backlash, was banned by an advertising regulator, or the owner says the paid ads brought no sales' },
  { key: 'nordic-dach-smb-viral', query: 'Finnish, Swedish or German small cafe, bakery, restaurant or food brand: viral video or ad campaign with reported results (kahvila leipomo viraali, bageri viral, Bäckerei viral)' },
];
const outputSchema = { type: 'object', properties: { business_name: { type: 'string' }, country: { type: 'string' }, segment: { type: 'string' }, outcome: { type: 'string', description: 'performer|non_performer|unclear' }, signal_value: { type: 'string', description: 'the number or verdict' }, video_url: { type: 'string', description: 'direct link to the video if on the page' } } };
const state = (): any => existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { monitors: {}, seen_results: [] };
const save = (s: any) => writeFileSync(STATE, JSON.stringify(s, null, 1));
const cmd = process.argv[2]; const s = state();
if (cmd === 'create') {
  for (const t of TOPICS) {
    if (s.monitors[t.key]?.id) { console.log('exists', t.key, s.monitors[t.key].id); continue; }
    const m = await retry(() => kreq('POST', '/v1/monitors', { name: 'greenlight-ads-' + t.key, search: { query: t.query, max_results: 25 }, schedule: { type: 'interval', value: '1h' }, output_schema: outputSchema, metadata: { app: 'greenlight-ads-round1', topic: t.key } }, { 'Idempotency-Key': 'greenlight-ads-' + t.key + '-v1' }));
    s.monitors[t.key] = { id: m.id, status: m.status, created_at: now(), query: t.query }; save(s); console.log('created', t.key, m.id, m.status);
  }
} else if (cmd === 'list') {
  for (const [k, m] of Object.entries<any>(s.monitors)) console.log(k, JSON.stringify(await kget('/v1/monitors/' + m.id).catch(e => String(e))).slice(0, 500));
} else if (cmd === 'trigger') {
  for (const [k, m] of Object.entries<any>(s.monitors)) console.log(k, JSON.stringify(await kreq('POST', '/v1/monitors/' + m.id + '/trigger', {}).catch(e => String(e))).slice(0, 300));
} else if (cmd === 'poll') {
  const seen = new Set<string>(s.seen_results || []); const fetched = new Set(readJsonl(OUT + '/raw/fetched.jsonl').filter(r => !r.error).map(r => r.url));
  const urlMeta = new Map<string, any>(); let results = 0;
  for (const [k, m] of Object.entries<any>(s.monitors)) {
    const r: any = await kget('/v1/monitors/' + m.id + '/results?limit=100').catch(e => ({ error: String(e) }));
    if (r.error) { console.error(k, r.error.slice(0, 200)); continue; }
    for (const x of r.results || r.data || []) { results++; if (seen.has(x.id)) continue; seen.add(x.id);
      append(OUT + '/raw/monitor-results.jsonl', [{ monitor: k, result_id: x.id, url: x.url, title: x.title, summary: x.summary, published_at: x.published_at, matched_at: x.matched_at, structured: x.output?.structured || x.structured || null, at: now() }]);
      if (x.url && !fetched.has(x.url) && !urlMeta.has(x.url)) urlMeta.set(x.url, { url: x.url, title: x.title, published_at: x.published_at || null, acquired_at: x.acquired_at || x.matched_at || null, query: 'monitor:' + k, lang: 'en', snippet: (x.summary || '').slice(0, 600) });
    }
  }
  s.seen_results = [...seen]; s.last_poll = now(); save(s);
  const urls = [...urlMeta.keys()]; const batches: string[][] = []; for (let i = 0; i < urls.length; i += 20) batches.push(urls.slice(i, i + 20));
  let kept = 0, dropped = 0;
  await pool(batches, 4, async b => { const r = await processBatch(b, urlMeta, 'keenable-monitor', 'monitors', RUN, OUT + '/incoming.jsonl'); kept += r.kept; dropped += r.dropped; });
  finalize(); saveLedger(L, 'monitors', RUN);
  console.log(JSON.stringify({ monitor_results: results, new_pages: urls.length, incoming_kept: kept, dropped, calls: L.calls, cost_usd: L.cost }));
} else console.log('bun monitors.ts create | list | trigger | poll');
