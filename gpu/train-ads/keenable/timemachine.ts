// Point-in-time evidence: what Keenable's index knew about each campaign at launch vs later (time-machine search, as_of),
// plus the advertiser's own site then and now (versions + time-machine fetch). Later pages that mention the advertiser and
// were never fetched go through the same strict extraction as find.ts (via "keenable-time-machine").
//   bun timemachine.ts [--max N]   -> timemachine.jsonl (one row per evidence row), evidence rows get known_at_launch / known_later via finalize
import { Ledger, tmSearch as tmSearch0, tmFetch as tmFetch0, tmVersions as tmVersions0 } from '../../../hunter/lib/keenable.ts';
import { OUT, now, readJsonl, append, pool, host, normName, saveLedger, retry } from './common.ts';
import { processBatch, L as FL } from './find.ts';
import { finalize } from './finalize.ts';
const a = process.argv.slice(2); const flag = (k: string) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const MAX = Number(flag('max') || 100000); const RUN = now().replace(/[:.]/g, '-');
const L = FL; // one ledger for this run (find's processBatch writes into it too)
const tmSearch = (q: string, as_of: string) => retry(() => tmSearch0(L, q, as_of, { max_results: 10 }));
const DAY = 86400000; const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');

function launchOf(e: any): { t: number; basis: string } | null {
  const cd = String(e.campaign_date || ''); let m;
  if ((m = cd.match(/^(\d{4})-(\d{2})/))) return { t: Date.parse(m[1] + '-' + m[2] + '-01T00:00:00Z'), basis: 'campaign_date ' + cd };
  if ((m = cd.match(/(20\d{2})/))) return { t: Date.parse(m[1] + '-01-01T00:00:00Z'), basis: 'campaign_date year ' + cd + ' (start of year)' };
  if (e.published_at) return { t: Date.parse(e.published_at) - 90 * DAY, basis: 'evidence published_at minus 90 days (campaign date not stated)' };
  return null;
}
// a page "mentions" the campaign only if it names the advertiser AND talks about a video/ad/viral moment or the business type
const CTX = /\b(tiktok|reels?|instagram|youtube|shorts|video|videos|viral|ad|ads|advert|advertising|campaign|views|sold out|queue|lines?|mainos|kampanja|viraali|reklam|werbung|kampagne)\b/;
function nameHit(name: string, x: any, seg?: string) {
  const n = normName(name); if (!n || n.length < 4) return false;
  const t = normName((x.title || '') + ' ' + (x.snippet || '') + ' ' + (x.url || ''));
  const T = ' ' + t + ' '; const named = T.includes(' ' + n + ' ') || (n.includes(' ') && T.includes(' ' + n.replace(/ /g, '') + ' '));
  return named && (CTX.test(t) || (!!seg && t.includes(normName(seg).split(' ')[0])));
}
const SEGWORD: Record<string, string> = { cafe: 'cafe', 'coffee-roastery': 'coffee', bakery: 'bakery', restaurant: 'restaurant', chocolate: 'chocolate', icecream: 'ice cream', ceramics: 'ceramics', florist: 'flowers', candles: 'candles', skincare: 'skincare', 'craft-brewery': 'brewery', distillery: 'distillery', tea: 'tea', 'food-brand': 'food', 'drink-brand': 'drink' };
async function snapshot(q: string, name: string, at: number, label: string, seg?: string) {
  const as_of = iso(Math.min(at, Date.now() - 60000));
  const r: any = await tmSearch(q, as_of).catch(e => ({ error: String(e).slice(0, 200) }));
  const res = (r.results || []).map((x: any) => ({ url: x.url, title: x.title, published_at: x.published_at || null, acquired_at: x.acquired_at || null, mentions_advertiser: nameHit(name, x, seg), snippet: (x.snippet || '').slice(0, 300) }));
  const hits = res.filter((x: any) => x.mentions_advertiser);
  return { label, as_of, query: q, n_results: res.length, n_mentioning: hits.length, pages_mentioning: hits.map((x: any) => ({ url: x.url, title: x.title, published_at: x.published_at, acquired_at: x.acquired_at })), results: res, error: r.error };
}

async function main() {
  finalize();
  const ev = readJsonl(OUT + '/evidence.jsonl');
  const done = new Set(readJsonl(OUT + '/timemachine.jsonl').map(r => r.evidence_id));
  // one time-machine study per advertiser+campaign; prefer rows with a stated campaign date
  const seenCamp = new Set<string>(); const todo: any[] = [];
  for (const e of ev.sort((x, y) => (y.campaign_date ? 1 : 0) - (x.campaign_date ? 1 : 0))) {
    if (done.has(e.id)) continue; const k = normName(e.advertiser) + '|' + (e.campaign_date || '');
    if (seenCamp.has(k)) continue; seenCamp.add(k); if (launchOf(e)) todo.push(e);
  }
  const work = todo.slice(0, MAX); console.error('time-machine studies', work.length);
  const fetchedUrls = new Set(readJsonl(OUT + '/raw/fetched.jsonl').filter(r => !r.error).map(r => r.url));
  const newUrls = new Map<string, any>(); const siteDone = new Set(readJsonl(OUT + '/timemachine.jsonl').filter(r => r.site_history).map(r => host(r.site_history.url)));
  await pool(work, 6, async (e) => {
    const lo = launchOf(e)!; const sw = SEGWORD[e.segment] || ''; const words = ['"' + e.advertiser + '"', sw, e.platform && !/other|meta/.test(e.platform) ? e.platform : '', e.label === 'non_performer' ? 'ad' : 'video'].filter(Boolean).join(' ');
    const [at, later, nowS, evv] = await Promise.all([snapshot(words, e.advertiser, lo.t + 7 * DAY, 'launch week', sw), snapshot(words, e.advertiser, lo.t + 120 * DAY, 'launch + 4 months', sw), snapshot(words, e.advertiser, Date.now(), 'today', sw),
      // when did the evidence page itself first enter the index (versions are free)
      retry(() => tmVersions0(L, e.evidence_url, iso(lo.t - 3 * 365 * DAY), iso(Date.now()), 'month')).catch(er => ({ error: String(er).slice(0, 200) }))]);
    const evFirst = ((evv as any).versions || []).map((v: any) => v.acquired_at).sort()[0] || null;
    let site_history: any = null; const h = host(e.site || '');
    if (h && !/instagram|facebook|tiktok|linktr|youtube/.test(h) && !siteDone.has(h)) {
      siteDone.add(h); const url = 'https://' + h;
      const v: any = await retry(() => tmVersions0(L, url, iso(lo.t - 730 * DAY), iso(Date.now()), 'month')).catch(er => ({ error: String(er).slice(0, 200) }));
      const f: any = await retry(() => tmFetch0(L, [url], iso(lo.t + 7 * DAY), { content: { max_chars: 4000 } })).catch(er => ({ error: String(er).slice(0, 200) }));
      const fc = f.results?.[0]; site_history = { url, versions: (v.versions || []).map((x: any) => x.acquired_at), versions_error: v.error, at_launch: fc ? { acquired_at: fc.acquired_at || null, title: fc.title || null, excerpt: (fc.content || '').slice(0, 1500) } : null, at_launch_error: f.error || (fc?.error ?? null) };
    }
    const row = { evidence_id: e.id, advertiser: e.advertiser, label: e.label, evidence_url: e.evidence_url, evidence_published_at: e.published_at, launch_date: iso(lo.t), launch_basis: lo.basis, evidence_first_indexed: evFirst, evidence_days_after_launch: evFirst ? Math.round((Date.parse(evFirst) - lo.t) / DAY) : null, evidence_published_days_after_launch: e.published_at ? Math.round((Date.parse(e.published_at) - lo.t) / DAY) : null,
      known_at_launch: { as_of: at.as_of, query: at.query, n_mentioning: at.n_mentioning, pages: at.pages_mentioning.slice(0, 8), evidence_page_indexed: evFirst ? Date.parse(evFirst) <= Date.parse(at.as_of) : null },
      known_later: { as_of: later.as_of, query: later.query, n_mentioning: later.n_mentioning, evidence_page_indexed: evFirst ? Date.parse(evFirst) <= Date.parse(later.as_of) : null, pages: later.pages_mentioning.slice(0, 8), today_as_of: nowS.as_of, today_n_mentioning: nowS.n_mentioning, today_pages: nowS.pages_mentioning.slice(0, 8) },
      verdict: at.n_mentioning === 0 && (later.n_mentioning > 0 || nowS.n_mentioning > 0) ? 'nothing written at launch, written about later' : at.n_mentioning > 0 && later.n_mentioning > at.n_mentioning ? 'more written later than at launch' : at.n_mentioning === 0 && later.n_mentioning === 0 && nowS.n_mentioning === 0 ? 'index never had pages naming it for this query' : 'about the same before and after',
      snapshots: [at, later, nowS], site_history, via: 'keenable-time-machine', at: now() };
    append(OUT + '/timemachine.jsonl', [row]); if (L.calls % 40 < 4) saveLedger(L, 'timemachine', RUN);
    for (const s of [later, nowS]) for (const p of s.pages_mentioning) if (!fetchedUrls.has(p.url) && !newUrls.has(p.url)) newUrls.set(p.url, { url: p.url, title: p.title, published_at: p.published_at, acquired_at: p.acquired_at, query: 'time-machine: ' + s.query + ' as_of ' + s.as_of, lang: 'en' });
  });
  // pages the time machine surfaced that we never read: strict extraction, via keenable-time-machine
  const urls = [...newUrls.keys()].filter(u => !/pinterest|amazon\.|ebay\./.test(u)); let kept = 0, dropped = 0;
  const batches: string[][] = []; for (let i = 0; i < urls.length; i += 20) batches.push(urls.slice(i, i + 20));
  await pool(batches, 5, async b => { const r = await processBatch(b, newUrls, 'keenable-time-machine', 'timemachine', RUN); kept += r.kept; dropped += r.dropped; });
  const f = finalize(); saveLedger(L, 'timemachine', RUN);
  console.log(JSON.stringify({ studies: work.length, new_pages: urls.length, new_rows_kept: kept, new_rows_dropped: dropped, finalize: f, calls: L.calls, cost_usd: L.cost }));
}
if (import.meta.main) await main();
