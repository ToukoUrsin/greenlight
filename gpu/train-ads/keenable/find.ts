// Keenable search + fetch-with-schema: named video ads / campaigns of small consumer businesses WITH published evidence of how they did.
//   bun find.ts [--set core|wide|platform|all] [--max N]   -> evidence.jsonl, advertisers.jsonl, dropped.jsonl, raw/
// Re-runnable: URLs already fetched (raw/fetched.jsonl) are skipped, so a new query set only pays for new pages.
import { Ledger, search as search0, fetchPages as fetchPages0 } from '../../../hunter/lib/keenable.ts';
import { OUT, now, readJsonl, append, writeJsonl, pool, host, normName, quoteInPage, saveLedger, retry, VIDEO_RE, platformOf, videoIdOf } from './common.ts';
import { createHash } from 'crypto';
import { finalize } from './finalize.ts';

const a = process.argv.slice(2); const flag = (k: string) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const SET = flag('set') || 'core'; const MAXQ = Number(flag('max') || 100000); const RUN = now().replace(/[:.]/g, '-');
export const L = new Ledger();
const search = (l: any, q: string, o: any) => retry(() => search0(l, q, o));
const fetchPages = (l: any, u: string[], o: any) => retry(() => fetchPages0(l, u, o));

const SEG_EN = ['cafe', 'coffee shop', 'coffee roastery', 'bakery', 'restaurant', 'chocolate brand', 'ice cream shop', 'gelato shop', 'ceramics studio', 'pottery business', 'florist', 'candle brand', 'skincare brand', 'craft brewery', 'donut shop', 'pizza restaurant', 'tea brand', 'small food brand', 'small shop', 'jewelry small business', 'cookie shop', 'cake shop', 'food truck', 'distillery', 'hot sauce brand', 'snack brand'];
const PERF_EN = ['{s} TikTok ad case study results', '{s} Instagram Reel went viral sold out', '{s} Meta ads success story sales', 'our {s} TikTok got million views and lines out the door', '{s} TikTok for Business success story', '{s} video ad campaign increased sales by percent', '{s} Facebook video ad ROAS case study', '{s} viral video queue around the block'];
const FLOP_EN = ['{s} spent money on Facebook ads and got no sales', '{s} ad campaign backlash pulled', '{s} TikTok ads did not work', '{s} viral video but no customers came', '{s} Instagram ads waste of money lesson learned'];
const GENERIC_EN = [
  'small business TikTok ad case study bakery cafe results views', 'small business Reels ad example with results numbers', 'local restaurant TikTok went viral case study revenue', 'Meta success story small business video ads coffee',
  'TikTok Spark Ads small business case study food', 'YouTube Shorts ad small business case study results', 'best small business video ads examples with results', 'award winning low budget ad local business',
  'Cannes Lions small business campaign bakery', 'Effie award small business restaurant campaign', 'case study short video ad cafe ROAS CTR', 'we spent \$1000 on TikTok ads small business results',
  'I spent \$5000 on Facebook ads for my bakery', 'Facebook ads failed my small business story', 'post-mortem ad campaign small brand failed', 'worst small business ads TikTok cringe flop',
  'ad pulled after complaints cafe', 'restaurant advert banned ASA ruling', 'ASA ruling bakery advert', 'ad flop small brand teardown low views',
  'TikTok made my bakery famous sold out in hours', 'viral TikTok saved my restaurant', 'cafe went viral on TikTok queue', 'coffee roaster TikTok ads results', 'candle business TikTok viral sales',
  'pottery TikTok viral orders', 'skincare indie brand TikTok ad case study ROAS', 'chocolate brand TikTok campaign case study', 'ice cream shop viral Instagram Reel', 'florist viral TikTok orders',
  'brewery TikTok ad case study', 'small brand UGC video ad results case study', 'Shopify store video ad case study candles', 'Meta Advantage+ small business case study food', 'Instagram Reels ads case study small business sales increase',
  'Shorts ads case study coffee brand', 'Pinterest video ad case study small food brand', 'Snapchat ad case study restaurant', 'local cafe Instagram ad results reach followers', 'bakery boosted post results',
];
const FI = ['kahvila TikTok viraali jonot', 'leipomo TikTok video viraali loppuunmyyty', 'ravintola some kampanja tulokset', 'pienyritys Facebook mainonta ei tuonut myyntiä', 'mainos vedettiin pois kohu ravintola', 'kahvila Instagram mainos tulokset', 'leipomo mainoskampanja menestys', 'suklaa brändi TikTok kampanja tulokset', 'jäätelö viraali video jono', 'keramiikka Instagram myynti viraali', 'kukkakauppa TikTok viraali', 'pienpanimo mainos kampanja palkinto', 'somemainonta pienyritys case tulokset', 'TikTok mainonta case pienyritys', 'Meta mainonta case suomalainen yritys ruoka', 'mainos floppasi', 'Kultainen hammas palkittu ravintola mainos', 'Grand One palkinto pienyritys video', 'viraali TikTok suomalainen leipomo', 'kahvipaahtimo mainos tulokset'];
const SV = ['bageri TikTok viral köer', 'kafé reklamkampanj resultat', 'småföretag Facebook annonser fungerade inte', 'reklamfilm drogs tillbaka restaurang', 'café Instagram reels viral', 'konditori TikTok viral slutsålt', 'Guldägget restaurang kampanj', 'glass TikTok viral kö', 'småföretag TikTok annonser resultat case', 'reklam kritik drogs tillbaka bryggeri'];
const DE = ['Bäckerei TikTok viral Schlange', 'Café Werbekampagne Erfolg Instagram Reels', 'Kleinunternehmen Facebook Werbung kein Umsatz', 'Werbespot zurückgezogen Restaurant Shitstorm', 'Eisdiele TikTok viral Schlange', 'Konditorei Instagram Reel viral ausverkauft', 'Kaffeerösterei Werbung Fallstudie', 'TikTok Werbung Fallstudie Kleinunternehmen Food', 'Meta Erfolgsgeschichte kleines Unternehmen Café', 'Werbung Flop Kleinunternehmen Lehrgeld', 'Brauerei Werbekampagne Erfolg Zahlen', 'Werberat Rüge Bäckerei'];
const PLATFORM = [
  { q: 'bakery', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'coffee', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'restaurant', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'chocolate', d: ['ads.tiktok.com', 'tiktok.com'] },
  { q: 'ice cream', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'candles', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'skincare small business', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'cafe', d: ['ads.tiktok.com', 'tiktok.com'] },
  { q: 'florist flowers', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'brewery beer', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'ceramics pottery homeware', d: ['ads.tiktok.com', 'tiktok.com'] }, { q: 'tea', d: ['ads.tiktok.com', 'tiktok.com'] },
  { q: 'bakery small business success story video ads', d: ['facebook.com', 'business.facebook.com', 'business.instagram.com'] }, { q: 'coffee success story Reels ads', d: ['facebook.com', 'business.facebook.com', 'business.instagram.com'] },
  { q: 'restaurant success story video ads', d: ['facebook.com', 'business.facebook.com'] }, { q: 'chocolate success story', d: ['facebook.com', 'business.facebook.com'] }, { q: 'skincare small business success story video', d: ['facebook.com', 'business.facebook.com'] },
  { q: 'candle success story', d: ['facebook.com', 'business.facebook.com'] }, { q: 'food brand success story Reels', d: ['facebook.com', 'business.facebook.com'] }, { q: 'bakery cafe YouTube Shorts ads case study', d: ['thinkwithgoogle.com', 'business.google.com', 'youtube.com'] },
  { q: 'small business coffee case study', d: ['snapchat.com', 'forbusiness.snapchat.com', 'business.pinterest.com'] }, { q: 'ice cream gelato success story', d: ['facebook.com', 'business.facebook.com'] }, { q: 'brewery success story', d: ['facebook.com', 'business.facebook.com'] },
];
function queries(): { q: string; lang: string; kind: string; include_domains?: string[] }[] {
  const out: any[] = [];
  if (SET === 'core' || SET === 'all') {
    for (const g of GENERIC_EN) out.push({ q: g, lang: 'en', kind: 'generic' });
    for (const q of FI) out.push({ q, lang: 'fi', kind: 'generic' }); for (const q of SV) out.push({ q, lang: 'sv', kind: 'generic' }); for (const q of DE) out.push({ q, lang: 'de', kind: 'generic' });
    for (const s of SEG_EN.slice(0, 12)) { for (const t of PERF_EN.slice(0, 4)) out.push({ q: t.replace('{s}', s), lang: 'en', kind: 'perf' }); for (const t of FLOP_EN.slice(0, 2)) out.push({ q: t.replace('{s}', s), lang: 'en', kind: 'flop' }); }
  }
  if (SET === 'platform' || SET === 'all') for (const p of PLATFORM) out.push({ q: p.q + ' case study results', lang: 'en', kind: 'platform', include_domains: p.d });
  if (SET === 'wide' || SET === 'all') {
    for (const s of SEG_EN) { for (const t of PERF_EN.slice(SEG_EN.indexOf(s) < 12 ? 4 : 0)) out.push({ q: t.replace('{s}', s), lang: 'en', kind: 'perf' }); for (const t of FLOP_EN.slice(SEG_EN.indexOf(s) < 12 ? 2 : 0)) out.push({ q: t.replace('{s}', s), lang: 'en', kind: 'flop' }); }
  }
  if (SET.startsWith('file:')) for (const l of require('fs').readFileSync(SET.slice(5), 'utf8').split('\n').filter(Boolean)) { const [q, lang, kind, dom] = l.split('\t'); out.push({ q, lang: lang || 'en', kind: kind || 'extra', ...(dom ? { include_domains: dom.split(',') } : {}) }); }
  const doneQ = new Set(readJsonl(OUT + '/raw/search.jsonl').filter(r => !r.error).map(r => r.query + '|' + (r.include_domains || []).join(',')));
  return out.filter(x => !doneQ.has(x.q + '|' + (x.include_domains || []).join(','))).slice(0, MAXQ);
}

const SEGS = 'cafe|coffee-roastery|bakery|restaurant|chocolate|icecream|ceramics|florist|candles|skincare|craft-brewery|distillery|tea|jewellery|food-brand|drink-brand|homeware|fashion|shop|service|other';
export const SCHEMA = { type: 'object', properties: {
  items: { type: 'array', description: 'Every specific, named advertiser on this page whose specific video ad, short video (TikTok, Reel, Short), or ad campaign is described together with how it performed. Only advertisers that are consumer businesses (food, drink, cafe, restaurant, bakery, beauty, homeware, crafts, small shops, consumer product brands). Empty array if the page has no such advertiser with a stated outcome.', items: { type: 'object', properties: {
    business_name: { type: 'string' }, country: { type: 'string', description: 'ISO 2-letter country code of the business if known' }, city: { type: 'string' },
    segment: { type: 'string', description: SEGS }, business_size: { type: 'string', description: 'small (independent, local, founder-run, under ~50 staff) | medium (regional brand, a few shops) | large (national/international chain or big corporation)' },
    business_website: { type: 'string', description: 'the business own website if linked or named on the page' }, social_handle: { type: 'string', description: 'its TikTok or Instagram handle if named, e.g. @name' },
    campaign: { type: 'string', description: 'what the ad / video / campaign was, one line' }, campaign_date: { type: 'string', description: 'when it ran, YYYY-MM or YYYY if stated' },
    platform: { type: 'string', description: 'tiktok|instagram|facebook|youtube|meta|tv|other' }, is_video: { type: 'boolean', description: 'the ad or post was a video' },
    outcome: { type: 'string', description: 'performer (it worked: numbers up, viral, sold out, queues, award) | non_performer (it flopped, was pulled, got no sales, low views, backlash, wasted money) | unclear' },
    signal_kind: { type: 'string', description: 'views|ctr|roas|sales|revenue|sold_out|queue|followers|engagement|cpa|award|pulled|no_sales|low_views|backlash|wasted_spend|other' },
    signal_value: { type: 'string', description: 'the number or verdict, e.g. "934,000 views", "3.2x ROAS", "sold out in 2 hours", "0 sales from 500 USD"' },
    quote: { type: 'string', description: 'ONE sentence copied EXACTLY, character for character, from the page, that states the number or verdict about how this ad/video did' },
    video_urls: { type: 'array', items: { type: 'string' }, description: 'direct links on the page to the ad video itself (tiktok.com/@x/video/..., instagram.com/reel/..., youtube.com/watch or shorts, facebook.com/.../videos/..., Meta Ad Library id link). Only links that appear on the page.' },
    ad_library_id: { type: 'string', description: 'Meta Ad Library ID if given' },
    ad_kind: { type: 'string', description: 'paid_ad (a paid/boosted/sponsored ad) | organic_post (the business own unpaid post) | creator_post (an influencer or customer video about the business) | campaign (mixed or unclear)' },
    is_real_business: { type: 'boolean', description: 'false if the business is hypothetical, illustrative, anonymised ("a local bakery"), or looks invented for the article; true only for a real, identifiable business' },
    source_kind: { type: 'string', description: 'platform-case-study|agency-case-study|news|business-own-post|forum|award|blog|other' },
  } } },
} };

const FLOP_WORDS = /(flop|fail|failed|failure|pulled|withdrawn|banned|backlash|complain|no sales|zero sales|nothing|wasted|waste|lost|didn.t work|did not work|didn.t sell|low|poor|disappoint|criticis|ruling|upheld|removed|apolog|vedettiin|kohu|ei tuonut|epäonnist|drogs|kritik|misslyck|zurückgezogen|shitstorm|kein|flopp|rüge|gerügt)/i;
const PERF_WORDS = /(\d|sold out|sell out|selling out|queue|line|lines|viral|award|winner|won|record|jono|loppuunmyy|palkit|slutsåld|kö|ausverkauft|schlange|gewann|preis)/i;
const LARGE = /^(starbucks|mcdonald|dunkin|kfc|burger king|subway|domino|pizza hut|costa|tim hortons|krispy kreme|wendy|taco bell|chipotle|nespresso|nestl|coca|pepsi|red bull|heineken|carlsberg|ab inbev|budweiser|cadbury|mars|ferrero|lindt|unilever|loreal|l oreal|sephora|ikea|h m|zara|lidl|aldi|tesco|walmart|target|amazon|uber eats|deliveroo|wolt|greggs|pret|nando|ben jerry|magnum|kitkat|oreo|haribo|paulig|fazer|valio|hartwall|hesburger|k ruoka|s ryhma|kesko|ica|coop)/;

async function main() {
  const qs = queries(); console.error('queries', qs.length);
  const rawSearch: any[] = []; const urlMeta = new Map<string, any>();
  await pool(qs, 8, async (x) => {
    // Keenable search takes one `site` per call (no include_domains): one call per domain
    const rs = await Promise.all((x.include_domains || [null]).map((d: string | null) => search(L, x.q, { max_results: 15, ...(d ? { site: d } : {}) }).catch(e => ({ error: String(e).slice(0, 300) }))));
    const r: any = { results: rs.flatMap((y: any) => y?.results || []), error: rs.every((y: any) => y?.error) ? rs[0].error : undefined };
    const rows = (r?.results || []).map((y: any) => ({ url: y.url, title: y.title, published_at: y.published_at || null, acquired_at: y.acquired_at || null, snippet: (y.snippet || '').slice(0, 600) }));
    rawSearch.push({ at: now(), query: x.q, lang: x.lang, kind: x.kind, include_domains: x.include_domains, error: r?.error, results: rows });
    for (const y of rows) if (!urlMeta.has(y.url)) urlMeta.set(y.url, { ...y, query: x.q, lang: x.lang, kind: x.kind });
  });
  append(OUT + '/raw/search.jsonl', rawSearch);
  const fetched = new Set(readJsonl(OUT + '/raw/fetched.jsonl').filter(r => !r.error).map(r => r.url));
  const skip = /(pinterest\.|reddit\.com\/r\/\w+\/?$|amazon\.|ebay\.|\.pdf$)/i;
  const urls = [...urlMeta.keys()].filter(u => !fetched.has(u) && !skip.test(u));
  console.error('new urls', urls.length);
  const batches: string[][] = []; for (let i = 0; i < urls.length; i += 20) batches.push(urls.slice(i, i + 20));
  let kept = 0, dropped = 0;
  await pool(batches, 6, async (b) => { const r = await processBatch(b, urlMeta, 'keenable-fetch'); kept += r.kept; dropped += r.dropped; console.error('batch', b.length, 'kept', r.kept, 'dropped', r.dropped, 'calls', L.calls, 'usd', L.cost); });
  finalize(); saveLedger(L, 'find', RUN);
  console.log(JSON.stringify({ set: SET, queries: qs.length, new_urls: urls.length, kept, dropped, calls: L.calls, cost_usd: L.cost }));
}


// fetch up to 20 URLs with the extraction schema, check every row strictly, append to evidence-all.jsonl / dropped.jsonl
export async function processBatch(b: string[], urlMeta: Map<string, any>, via: string, script = 'find', runId = RUN, outFile = OUT + '/evidence-all.jsonl') {
  let kept = 0, dropped = 0;

    const r = await fetchPages(L, b, { content: { schema: SCHEMA, max_chars: 30000 } }).catch(e => ({ error: String(e) }));
    const res = (r as any).results || [];
    const fetchedRows: any[] = []; const ev: any[] = []; const dr: any[] = [];
    for (const p of res) {
      const url = p.url; const meta = urlMeta.get(url) || urlMeta.get(b.find(x => x.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') === String(url).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) || '') || {};
      const content = p.content || ''; const items = p.structured?.items || p.data?.items || [];
      fetchedRows.push({ url, at: now(), title: p.title, items: items.length, chars: content.length, published_at: meta.published_at, acquired_at: meta.acquired_at });
      append(OUT + '/raw/pages.jsonl', [{ url, title: p.title, published_at: meta.published_at, acquired_at: meta.acquired_at, structured: p.structured || null, content: content.slice(0, 30000) }]);
      for (const it of items) {
        const name = (it.business_name || '').trim(); const why: string[] = [];
        if (!name || /^(unknown|n\/a|none|null)$/i.test(name)) why.push('no named advertiser');
        if (!['performer', 'non_performer'].includes(it.outcome)) why.push('outcome unclear');
        if (!it.quote || !quoteInPage(it.quote, content + ' ' + (meta.snippet || ''))) why.push('quote not verbatim on page');
        const lab = it.outcome === 'non_performer' ? 'non_performer' : 'performer';
        if (it.quote && !(lab === 'performer' ? PERF_WORDS : FLOP_WORDS).test(it.quote + ' ' + (lab === 'non_performer' ? '' : ''))) why.push('quote does not state a number or verdict');
        if (it.business_size === 'large' || LARGE.test(normName(name))) why.push('large chain, not the niche');
        if (it.is_real_business === false) why.push('not a real identifiable business');
        if (it.is_video === false) why.push('not a video ad');
        const vids = [...new Set((it.video_urls || []).map((v: string) => String(v).trim()).filter((v: string) => VIDEO_RE.test(v) && (content.includes(videoIdOf(v) || '@@@') || (meta.snippet || '').includes(videoIdOf(v) || '@@@'))))] as string[];
        // the page itself may be the video (a TikTok/YouTube URL found in search)
        if (!vids.length && VIDEO_RE.test(url)) vids.push(url);
        const row = {
          id: 'kn-' + createHash('sha1').update(url + '|' + normName(name) + '|' + (it.quote || '')).digest('hex').slice(0, 12),
          advertiser: name, segment: it.segment || null, country: (it.country || '').toUpperCase().slice(0, 2) || null, city: it.city || null, business_size: it.business_size || null,
          site: it.business_website || null, social_handle: it.social_handle || null, campaign: it.campaign || null, campaign_date: it.campaign_date || null, is_video: it.is_video ?? null,
          label: lab, signal: { kind: it.signal_kind || 'other', value: it.signal_value || null, text: it.signal_value || null },
          evidence_url: url, evidence_title: p.title || meta.title || null, evidence_quote: it.quote || null, published_at: meta.published_at || p.published_at || null, acquired_at: meta.acquired_at || p.acquired_at || null,
          video_url: vids[0] || null, video_urls: vids, platform: vids[0] ? platformOf(vids[0]) : (it.platform || null), ad_library_id: (String(it.ad_library_id || '').match(/\d{8,}/) || [])[0] || null,
          source_kind: it.source_kind || null, ad_kind: it.ad_kind || null, is_real_business: it.is_real_business ?? null, known_at_launch: null, known_later: null, via, found_by_query: meta.query || null, query_lang: meta.lang || null, at: now(),
        };
        if (why.length) { dr.push({ ...row, dropped_because: why }); dropped++; } else { ev.push(row); kept++; }
      }
    }
    append(OUT + '/raw/fetched.jsonl', fetchedRows.length ? fetchedRows : b.map(u => ({ url: u, at: now(), error: (r as any).error?.slice(0, 200) })));
    append(outFile, ev); append(OUT + '/dropped.jsonl', dr);
    finalize(); saveLedger(L, script, runId);
    return { kept, dropped };
}

if (import.meta.main) await main();
