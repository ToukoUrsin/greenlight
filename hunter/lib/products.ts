// Read what a business sells from its own pages and APPEND it to dossier.products (names checked verbatim against the page; new evidence ids only).
//   bun hunter/cli.ts products SLUG[,SLUG] | --thin     (--thin: every SMB dossier with fewer than 3 products)
import { Ledger, fetchPages } from './keenable.ts';
import { RUNS, now, host, pool } from './util.ts';
import { readFileSync, writeFileSync, renameSync } from 'fs';
const WEAK = /workshop|kurssi|course|lahjakortti|gift ?card|event|tapahtuma|työpaja|kurssit|voucher|avoin tuote|open product|avoin studio|open studio|polttopalvelu|tutustumiskäynti|palvelu|service|tilaus$/i;
const ent = (s: string) => s.replace(/&#8211;/g, '–').replace(/&#8217;/g, '’').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/<[^>]+>/g, '').trim();
// the shop's own public catalogue first (Shopify products.json, WooCommerce Store API): exact names, prices, product URLs
async function storeProducts(url: string): Promise<{ via: string; items: any[] } | null> {
  const o = new URL(url).origin; const get = async (u: string) => { const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 greenlight-hunter' }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('http ' + r.status); return r.json(); };
  try { const j: any = await get(o + '/products.json?limit=100'); if (Array.isArray(j.products) && j.products.length) return { via: 'shopify-products-json', items: j.products.map((p: any) => ({ name: p.title, price: p.variants?.[0]?.price ? p.variants[0].price + ' EUR' : undefined, url: o + '/products/' + p.handle, cats: [p.product_type, ...(p.tags || [])].filter(Boolean), image_src: p.images?.[0]?.src, updated: p.published_at })) }; } catch {}
  try { const j: any = await get(o + '/wp-json/wc/store/products?per_page=100'); if (Array.isArray(j) && j.length) return { via: 'woocommerce-store-api', items: j.map((p: any) => { const mu = p.prices?.currency_minor_unit ?? 2; const pr = Number(p.prices?.price || 0) / 10 ** mu; return { name: ent(p.name), price: pr > 0 ? pr.toFixed(2) + ' EUR' : undefined, url: p.permalink, cats: (p.categories || []).map((c: any) => ent(c.name)), image_src: p.images?.[0]?.src }; }) }; } catch {}
  return null;
}
const schema = { type: 'object', properties: { products: { type: 'array', description: 'products this business sells on this page (its own goods: cakes, coffees, ceramics, candles...). Max 15.', items: { type: 'object', properties: {
  name: { type: 'string', description: 'product name EXACTLY as written on the page, original language' }, price: { type: 'string', description: 'price as written, or empty' }, url: { type: 'string', description: 'link to the product page if any' },
  kind: { type: 'string', enum: ['product', 'service', 'workshop', 'gift_card', 'event', 'other_brand'] } } } } } };
export async function addProducts(slug: string) {
  const f = RUNS + '/biz/' + slug + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8')); const L = new Ledger(); const dom = host(d.url);
  const store = await storeProducts(d.url);
  if (store && store.items.length >= 3) {
    const d2: any = JSON.parse(readFileSync(f, 'utf8')); d2.products ||= []; d2.evidence ||= [];
    let max = Math.max(0, ...d2.evidence.map((e: any) => Number(String(e.id).replace(/\D/g, '')) || 0));
    const have = new Set(d2.products.map((p: any) => String(p.name || '').toLowerCase().trim()));
    const SEAS = /sesonki|joulu|christmas|season|uutuu|new/i;
    const items = store.items.filter(p => p.name && !have.has(p.name.toLowerCase())).sort((a, b) => (+SEAS.test(b.cats.join(' ')) - +SEAS.test(a.cats.join(' '))) || (+!!b.image_src - +!!a.image_src));
    const strong = items.filter(p => !WEAK.test(p.name + ' ' + p.cats.join(' '))).slice(0, 15), weak = items.filter(p => WEAK.test(p.name + ' ' + p.cats.join(' '))).slice(0, 3);
    const add = [...strong, ...weak].map(p => { const id = 'e' + (++max); d2.evidence.push({ id, claim: 'Sells: ' + p.name + (p.price ? ' (' + p.price + ')' : ''), quote: p.name, source_url: p.url, source: dom, fetched_at: now(), via: store.via }); return { name: p.name, ...(p.price ? { price: p.price } : {}), url: p.url, category: p.cats.join(', ') || undefined, image_src: p.image_src, kind: WEAK.test(p.name + ' ' + p.cats.join(' ')) ? 'gift_card' : 'product', seasonal: SEAS.test(p.cats.join(' ')) || undefined, source_url: p.url, evidence_id: id, added_at: now() }; });
    const keepOld = d2.products.filter((p: any) => !WEAK.test(p.name || '')), oldWeak = d2.products.filter((p: any) => WEAK.test(p.name || ''));
    d2.products = [...keepOld, ...add.filter(p => p.kind === 'product'), ...oldWeak, ...add.filter(p => p.kind !== 'product')];
    d2.facts ||= {}; d2.facts.catalogue = { via: store.via, items: store.items.length, read_at: now() };
    writeFileSync(f + '.tmp', JSON.stringify(d2, null, 2)); renameSync(f + '.tmp', f);
    return { slug, via: store.via, catalogue: store.items.length, added: add.length, products: d2.products.length, first: d2.products.slice(0, 4).map((p: any) => p.name + (p.price ? ' ' + p.price : '')), cost: 0 };
  }
  const home = await fetchPages(L, [d.url], { content: { max_chars: 20000, links: 250 } }).catch(() => null);
  const links = [...new Set(((home?.results?.[0]?.links) || []).map((l: any) => String(l.url || '').split('#')[0]).filter((u: string) => host(u) === dom))] as string[];
  const re = /(shop|kauppa|verkkokauppa|tuotteet|tuote|products?|collections?|menu|ruokalista|kakut|cakes?|leivokset|valikoima|sortiment|tilauskakut|kahvit|coffees?|teet|teas?|oluet|beers?|kynttil|candles?|keramiikka|ceramics)/i;
  const pages = links.filter(u => { try { return re.test(new URL(u).pathname) && !/(cart|account|login|checkout|privacy|terms|cookie|ostoskori|tili)/i.test(u); } catch { return false; } }).slice(0, 3);
  const urls = [d.url, ...pages];
  const [st, raw] = await Promise.all([fetchPages(L, urls, { content: { schema, max_chars: 20000 } }).catch(() => null), pages.length ? fetchPages(L, pages, { content: { max_chars: 40000 } }).catch(() => null) : null]);
  const text = [home?.results?.[0]?.content || '', ...((raw?.results || []).map((r: any) => r.content || ''))].join('\n').toLowerCase();
  const d2: any = JSON.parse(readFileSync(f, 'utf8')); d2.products ||= []; d2.evidence ||= [];
  let max = Math.max(0, ...d2.evidence.map((e: any) => Number(String(e.id).replace(/\D/g, '')) || 0));
  const have = new Set(d2.products.map((p: any) => String(p.name || '').toLowerCase().trim())); const add: any[] = [];
  (st?.results || []).forEach((r: any, i: number) => { for (const p of r?.structured?.products || []) {
    const n = String(p.name || '').trim(); if (!n || n.length > 80 || have.has(n.toLowerCase()) || p.kind === 'other_brand' || !text.includes(n.toLowerCase())) continue; have.add(n.toLowerCase());
    const id = 'e' + (++max); d2.evidence.push({ id, claim: 'Sells: ' + n + (p.price ? ' (' + p.price + ')' : ''), quote: n, source_url: urls[i], source: dom, fetched_at: now(), via: 'keenable-fetch-schema' });
    add.push({ name: n, ...(p.price ? { price: p.price } : {}), ...(p.url && /^https?:/.test(p.url) ? { url: p.url } : {}), kind: p.kind || 'product', source_url: urls[i], evidence_id: id, added_at: now() }); } });
  const strong = add.filter(p => p.kind === 'product' && !WEAK.test(p.name)), weak = add.filter(p => !strong.includes(p));
  const keepOld = d2.products.filter((p: any) => !WEAK.test(p.name || '')), oldWeak = d2.products.filter((p: any) => WEAK.test(p.name || ''));
  d2.products = [...keepOld, ...strong.slice(0, 15), ...oldWeak, ...weak.slice(0, 5)];
  d2.keenable.calls += L.calls; d2.keenable.cost_usd = Math.round((d2.keenable.cost_usd + L.cost) * 10000) / 10000;
  writeFileSync(f + '.tmp', JSON.stringify(d2, null, 2)); renameSync(f + '.tmp', f);
  return { slug, pages: urls.length, added: add.length, products: d2.products.length, first: d2.products.slice(0, 4).map((p: any) => p.name + (p.price ? ' ' + p.price : '')), cost: L.cost };
}
export async function addProductsMany(slugs: string[]) { return pool(slugs, 6, s => addProducts(s).catch(e => ({ slug: s, error: String(e).slice(0, 200) }))); }
