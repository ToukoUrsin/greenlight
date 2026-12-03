// counts + candidate best examples for the README
//   bun report.ts -> prints JSON (README.md is written by hand from it)
import { OUT, readJsonl } from './common.ts';
import { finalize } from './finalize.ts';
const f = finalize();
const ev = readJsonl(OUT + '/evidence.jsonl'); const adv = readJsonl(OUT + '/advertisers.jsonl'); const tm = readJsonl(OUT + '/timemachine.jsonl');
const av = readJsonl(OUT + '/account-videos.jsonl'); const lib = readJsonl(OUT + '/adlib.jsonl'); const inc = readJsonl(OUT + '/incoming.jsonl');
const d1 = readJsonl(OUT + '/dropped.jsonl'); const d2 = readJsonl(OUT + '/dropped-finalize.jsonl'); const ledger = JSON.parse(require('fs').readFileSync(OUT + '/ledger.json', 'utf8'));
const cnt = (a: any[], fn: (x: any) => any) => a.reduce((m, x) => (m[fn(x)] = (m[fn(x)] || 0) + 1, m), {} as any);
const why1 = cnt(d1.flatMap((x: any) => x.dropped_because), x => x); const why2 = cnt(d2.flatMap((x: any) => x.dropped_because), x => String(x).replace(/ \(.*/, ''));
const searches = readJsonl(OUT + '/raw/search.jsonl');
console.log(JSON.stringify({ finalize: f,
  evidence: ev.length, by_label: cnt(ev, x => x.label), by_class: cnt(ev, x => x.label + '/' + x.signal_class), with_video: cnt(ev.filter(x => x.video_url), x => x.label), video_platform: cnt(ev.filter(x => x.video_url), x => x.platform),
  by_segment: cnt(ev, x => x.segment), by_country: Object.entries(cnt(ev, x => x.country)).sort((a: any, b: any) => b[1] - a[1]).slice(0, 15), by_via: cnt(ev, x => x.via), by_lang: cnt(ev, x => x.query_lang || 'n/a'),
  advertisers: adv.length, adv_label: cnt(adv, x => x.label), adv_with_adlib_matches: adv.filter(x => x.ad_library?.matching_ads?.length).length, adlib_reads: lib.length, adlib_reads_with_ads: lib.filter(x => x.n_ads).length,
  account_videos: av.filter(x => x.url).length, accounts: new Set(av.filter(x => x.handle).map(x => x.handle)).size, accounts_none: av.filter(x => !x.handle).length,
  timemachine: tm.length, tm_verdicts: cnt(tm, x => x.verdict), tm_site_history: tm.filter(x => x.site_history).length,
  incoming: inc.length, searches: searches.length, search_langs: cnt(searches, x => x.lang), pages_fetched: readJsonl(OUT + '/raw/fetched.jsonl').length,
  dropped_find: d1.length, dropped_find_why: why1, dropped_finalize: d2.length, dropped_finalize_why: why2, ledger: { calls: ledger.calls, cost_usd: ledger.cost_usd, per_feature: ledger.per_feature },
}, null, 1));
if (process.argv.includes('--cands')) {
  const show = (e: any) => [e.label, e.advertiser, e.country, e.segment, e.signal_class, e.signal?.value, '"' + (e.evidence_quote || '').slice(0, 160) + '"', e.evidence_url, e.video_url || '-', e.published_at?.slice(0, 10)].join(' | ');
  console.log('PERF'); for (const e of ev.filter(x => x.label === 'performer' && x.video_url && x.signal_class === 'performance' && x.source_kind !== 'platform-page-counter').slice(0, 60)) console.log(show(e));
  console.log('NONPERF'); for (const e of ev.filter(x => x.label === 'non_performer').slice(0, 80)) console.log(show(e));
}
