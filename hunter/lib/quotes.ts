// Dig deeper for real customer quotes and APPEND them (new evidence ids only; nothing removed): for dossiers whose film needs a hook.
//   bun hunter/cli.ts quotes SLUG[,SLUG]
import { Ledger } from './keenable.ts';
import { findReviews } from './dossier.ts';
import { RUNS, now, host, norm, pool, ccOf } from './util.ts';
import { readFileSync, writeFileSync, renameSync, existsSync } from 'fs';
export async function moreQuotes(slug: string) {
  const dir = RUNS + '/biz/' + slug; const f = dir + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8')); const L = new Ledger();
  const name = d.name, city = d.city || 'Helsinki', dom = host(d.url);
  const us = ccOf(d) !== 'FI'; // US and AU: English queries
  const qs: [string, any][] = us ? [[name + ' ' + city + ' review', {}], [name + ' ' + city, { site: 'yelp.com' }], [name + ' recommend', {}], [name, { site: 'tripadvisor.com' }], [name + ' ' + city, { site: 'reddit.com' }], [name + ' ' + city, { site: 'theinfatuation.com' }], [name + ' ' + city + ' blog', {}], [name + ' ' + d.segment + ' ' + city + ' best', {}], ['"' + name + '"', {}], [dom, {}]] : [[name + ' ' + city + ' kokemuksia', {}], [name + ' suosittelen', {}], [name + ' ' + city + ' review', {}], [name, { site: 'tripadvisor.fi' }], [name, { site: 'tripadvisor.com' }], [name + ' ' + city, { site: 'postcard.inc' }], [name + ' blogi', {}], [name + ' ' + d.segment + ' ' + city + ' best', {}], ['"' + name + '"', {}], [dom, {}]];
  const newEv: any[] = []; let max = Math.max(0, ...(d.evidence || []).map((e: any) => Number(String(e.id).replace(/\D/g, '')) || 0));
  const ev = (claim: string, source_url: string, source: string, via: string, quote?: string) => { const id = 'e' + (++max); newEv.push({ id, claim, ...(quote ? { quote } : {}), source_url, source, fetched_at: now(), via }); return id; };
  const skip = new Set<string>((d.reviews || []).map((r: any) => r.source_url));
  const res = await findReviews(L, ev, name, city, dom, d.kind, (s: string) => console.error('[quotes ' + slug + '] ' + s), false, qs, skip, ccOf(d));
  const d2: any = JSON.parse(readFileSync(f, 'utf8')); const have = new Set((d2.reviews || []).map((r: any) => norm(r.quote)));
  const add = res.reviews.filter((r: any) => !have.has(norm(r.quote)));
  const used = new Set(add.map((r: any) => r.evidence_id)); for (const e of newEv) if (used.has(e.id) || /^Average rating/.test(e.claim)) d2.evidence.push(e);
  d2.reviews.push(...add.map((r: any) => ({ ...r, added_at: now() })));
  if (res.rating && !d2.signals.rating) { d2.signals.rating = res.rating; d2.signals.review_count = res.review_count; }
  d2.keenable.calls += L.calls; d2.keenable.cost_usd = Math.round((d2.keenable.cost_usd + L.cost) * 10000) / 10000;
  writeFileSync(f + '.tmp', JSON.stringify(d2, null, 2)); renameSync(f + '.tmp', f);
  return { slug, added: add.length, total: d2.reviews.length, calls: L.calls, cost: L.cost, sample: add.slice(0, 3).map((r: any) => r.source + ': ' + r.quote.slice(0, 80)) };
}
export async function moreQuotesMany(slugs: string[]) { return pool(slugs, 4, s => moreQuotes(s).catch(e => ({ slug: s, error: String(e).slice(0, 200) }))); }
