// Lean discovery (4.12 night): find small owner-run product businesses per city x segment without Keenable page reads.
//   bun hunter/cli.ts discover --country US|CA|AU|NZ|GB|IE --city C --segment S [--queue FILE]
// 1. candidates: one Claude gateway call with the server-side web search tool (plus the model's own knowledge); Keenable search only when GL_DISCOVER has "keenable"
// 2. each site read with plain fetch: text, photo count, Shopify catalogue size, e-mail addresses in its HTML (home, contact, about)
// 3. one Claude gateway call per 10 sites judges them (independent, makes its own product, in the metro, not a chain / reseller / dropshipper)
// 4. qualified sites WITH a direct e-mail are appended to the queue file (URL segment city country slug name, tab separated); those without go to no-email-candidates.tsv
import { Ledger, search } from './keenable.ts';
import { claude, parseJson } from './llm.ts';
import { siteContacts } from './dossier.ts';
import { RUNS, ensure, host, now, pool, norm, slugOf, ccOf, plainPage, COUNTRY_NAME, type CC } from './util.ts';
import { existsSync, readFileSync, appendFileSync, readdirSync } from 'fs';

export const LEAN_SEGS: Record<string, string> = {
  ceramics: 'ceramics / pottery studio selling its own handmade pieces', bakery: 'artisan bakery, patisserie or cake maker', 'coffee-roastery': 'specialty coffee roaster', chocolate: 'craft chocolate maker or chocolatier',
  florist: 'independent florist or flower studio', 'craft-brewery': 'craft brewery', candles: 'handmade candle maker', soap: 'handmade soap and body care maker', jewellery: 'small jewellery maker / designer',
  skincare: 'small natural skincare brand making its own products', tea: 'independent tea company or tea shop with own blends', icecream: 'ice cream or gelato maker', distillery: 'craft distillery', leather: 'handmade leather goods maker',
  stationery: 'stationery, print or paper goods studio', pantry: 'small-batch food maker (jam, hot sauce, honey, granola, pickles, spices)', textiles: 'handmade textiles studio (weaving, quilts, knitwear, hand-dyed yarn)', glass: 'glassblowing or handmade glass studio',
  woodwork: 'handmade wooden homeware or furniture maker', design: 'independent homeware / design object brand', cider: 'craft cidery, meadery or small winery', pasta: 'fresh pasta, cheese or charcuterie maker', plants: 'independent plant or botanical shop',
};
const SKIP = /(^|\.)(facebook\.com|instagram\.com|google\.|yelp\.|tripadvisor\.|foursquare\.com|linkedin\.com|youtube\.com|tiktok\.com|pinterest\.|wikipedia\.org|reddit\.com|amazon\.|etsy\.com|ebay\.|timeout\.com|eater\.com|theinfatuation\.com|thrillist\.com|medium\.com|substack\.com|blogspot\.com|wordpress\.com|faire\.com|nextdoor\.com|mapquest\.com|bbb\.org|doordash\.com|ubereats\.com|grubhub\.com|opentable\.|resy\.com|toasttab\.com|square\.site|squareup\.com|linktr\.ee|shopify\.com|squarespace\.com|wix\.com|wixsite\.com|weebly\.com|godaddysites\.com|business\.site|myshopify\.com|notonthehighstreet\.com|broadsheet\.com\.au|concreteplayground\.com|theurbanlist\.com|yellowpages\.|yell\.com|untappd\.com|bloomnation\.com|ftd\.com|teleflora\.com|interflora\.|1800flowers\.com|theknot\.com|weddingwire\.|gov|gov\.au|gov\.uk|govt\.nz|ac\.uk|edu|nytimes\.com|theguardian\.com|latimes\.com|sfgate\.com|vogue\.com|bonappetit\.com|forbes\.com|blogto\.com|narcity\.com|dailyhive\.com|stuff\.co\.nz|nzherald\.co\.nz|bbc\.|telegraph\.co\.uk|independent\.co\.uk|standard\.co\.uk|irishtimes\.com|rte\.ie|apple\.com|bing\.com|duckduckgo\.com|x\.com|twitter\.com|threads\.net|whatsapp\.com|wa\.me|bit\.ly|t\.co)$/;
const DIR = RUNS + '/hunter/lean'; const SEEN = DIR + '/seen-hosts.txt';
const reg = (h: string) => h.replace(/^(www2?|shop|store|en)\./, '');

export async function discover(o: { country: string; city: string; segment: string; queue?: string }) {
  const t0 = Date.now(); const L = new Ledger(); const cc: CC = ccOf(o.country); const seg = o.segment; const what = LEAN_SEGS[seg] || seg.replace(/-/g, ' '); const metro = o.city + ', ' + COUNTRY_NAME[cc];
  ensure(DIR); const queue = o.queue || RUNS + '/pipeline/night/queue-lean.tsv'; const mode = process.env.GL_DISCOVER || 'web';
  const found = new Map<string, { url: string; name?: string; via: string }>();
  const add = (url: string, name: string | undefined, via: string) => { try { if (!/^https?:/.test(url)) url = 'https://' + url; const u = new URL(url); const h = reg(u.hostname.toLowerCase()); if (!h.includes('.') || SKIP.test(h) || found.has(h)) return; found.set(h, { url: u.origin + '/', name, via }); } catch {} };
  if (mode.includes('web')) {
    const txt = await claude('Find small, independent, owner-run businesses of this kind: ' + what + ', located in the ' + metro + ' metropolitan area. They must make or prepare their own products, have their own website on their own domain (not only Etsy, Instagram, Facebook or a marketplace page) and not be a chain, franchise, wholesaler-only business, marketplace, reseller of other brands or dropshipper. Prefer ones with a shop, studio, bakery, roastery or workshop people can visit, and with good product photos on their site.\n\nUse web search (3 to 5 searches: local best-of lists, maker and market directories, "' + what + ' ' + o.city + '") together with what you already know. Then answer with ONLY a JSON array of up to 45 entries: [{"name": "business name", "url": "https://their-own-website/"}]. Official homepage URLs only; leave a business out when you are not sure of its own domain.', { max_tokens: 8000, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] }).catch(e => { console.error('[discover] web search call failed: ' + String(e).slice(0, 200)); return ''; });
    const m = txt.match(/\[\s*\{[\s\S]*\}\s*\]/); const list = (m ? (() => { try { return JSON.parse(m[0]); } catch { return null; } })() : null) || parseJson<any[]>(txt) || [];
    for (const b of Array.isArray(list) ? list : []) if (b?.url) add(String(b.url), b.name, 'claude-web-search');
  }
  if (mode.includes('keenable') || found.size < 6) {
    const qs = [what + ' ' + o.city + ' small independent shop', 'best ' + what + ' in ' + o.city, 'independent ' + what + ' ' + o.city + ' owner founder'];
    const rs = await Promise.all(qs.map(q => search(L, q, { max_results: 20 }).catch(() => null)));
    for (const r of rs) for (const x of r?.results || []) add(x.url, undefined, 'keenable-search');
  }
  // new hosts only: not in RUNS/biz, not seen by another discover run
  const seen = new Set<string>(existsSync(SEEN) ? readFileSync(SEEN, 'utf8').split('\n') : []); const biz = new Set(readdirSync(RUNS + '/biz'));
  const fresh = [...found.entries()].filter(([h, c]) => { try { return !seen.has(h) && !biz.has(slugOf(c.url)); } catch { return false; } });
  if (fresh.length) appendFileSync(SEEN, fresh.map(([h]) => h).join('\n') + '\n');
  // read each site
  const probes = (await pool(fresh, 10, async ([h, c]) => {
    const p = await plainPage(c.url, 12000); if (!p.html || p.text.length < 80) return null; const dom = host(p.final);
    if (SKIP.test(reg(dom))) return null;
    const imgs = new Set([...p.html.matchAll(/<img[^>]+(?:data-src|src)=["']([^"']+)["']/gi)].map(m => m[1].split('?')[0]).filter(s => !/\.svg$|logo|icon|sprite|pixel|badge|payment|data:image/i.test(s))).size;
    const shopify = /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/.test(p.html); let catalogue = 0, catalogueImgs = 0;
    if (shopify) { try { const r = await fetch(new URL(p.final).origin + '/products.json?limit=50', { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' } }); if (r.ok) { const j: any = await r.json(); catalogue = (j.products || []).length; catalogueImgs = (j.products || []).reduce((a: number, x: any) => a + Math.min(2, (x.images || []).length), 0); } } catch {} }
    const about = p.links.find(l => /(about|our-story|story|who-we|meet|founder|maker)/i.test(l.replace(/^https?:\/\/[^/]+/, ''))), contact = p.links.find(l => /(contact|get-in-touch|find-us|visit)/i.test(l.replace(/^https?:\/\/[^/]+/, '')));
    const con = await siteContacts([p.final, contact, about].filter(Boolean) as string[], dom.replace(/^www\./, '')).catch(() => ({ emails: [] as any[] }));
    return { host: h, url: new URL(p.final).origin + '/', name0: c.name, via: c.via, title: p.title, desc: p.desc, text: p.text.slice(0, 1800), lang: (p.html.match(/<html[^>]+lang=["']([a-zA-Z-]+)/) || [])[1], imgs, shopify, catalogue, catalogueImgs, emails: con.emails };
  })).filter(Boolean) as any[];
  // judge, 10 sites per call
  const judged: any[] = [];
  for (let i = 0; i < probes.length; i += 10) judged.push((async () => { const part = probes.slice(i, i + 10);
    const x = parseJson<any[]>(await claude('We look for small, independent, owner-run businesses of this kind: ' + what + ', in the ' + metro + ' metropolitan area, that make or prepare their own products. Below are ' + part.length + ' website homepages (title, description, start of the text). Judge each from the text only.\n\n' + part.map((p, k) => '### ' + k + ' ' + p.url + '\nTitle: ' + p.title + '\nDescription: ' + p.desc + '\nText: ' + p.text).join('\n\n') + '\n\nJSON array, one object per site: {"i": number, "name": business name as written, "what": what they sell in max 10 words, "city": town or suburb if the page says, "in_metro": true|false|null (null = page does not say; false only when clearly elsewhere), "small_independent": boolean, "is_chain": boolean (4+ locations or a franchise), "b2b_or_agency": boolean, "media_or_directory_or_marketplace": boolean, "makes_own_products": boolean, "reseller_or_dropshipper": boolean (mainly resells other brands, print-on-demand, dropshipping, Amazon-style online-only brand), "visual_consumer_product": boolean, "fits_kind": boolean (is it this kind of business, or at least a maker of physical consumer products), "owner_name": person named as owner/founder/maker or null}. JSON only.', { max_tokens: 4000 }).catch(() => '')) || [];
    return part.map((p, k) => ({ ...p, j: x.find(y => Number(y.i) === k) || null })); })());
  const all = (await Promise.all(judged)).flat();
  let queued = 0, noEmail = 0, rejected = 0; const lines: string[] = [], nolines: string[] = [];
  all.sort((a, b) => (b.imgs + b.catalogueImgs) - (a.imgs + a.catalogueImgs)); // most photos first
  for (const c of all) { const j = c.j; const name = (j?.name || c.name0 || c.title.split(/[|\-–]/)[0]).trim().replace(/\s+/g, ' ').slice(0, 80);
    const ok = !!j && j.in_metro !== false && j.small_independent !== false && !j.is_chain && !j.b2b_or_agency && !j.media_or_directory_or_marketplace && j.makes_own_products !== false && !j.reseller_or_dropshipper && j.visual_consumer_product !== false && j.fits_kind !== false && (!c.lang || /^en/i.test(c.lang)) && (c.imgs >= 3 || c.catalogueImgs >= 6);
    const row = { at: now(), country: cc, city_query: o.city, segment: seg, url: c.url, name, via: c.via, imgs: c.imgs, shopify: c.shopify, catalogue: c.catalogue, email: c.emails[0]?.email || null, emails: c.emails.length, judge: j, qualified: ok };
    appendFileSync(DIR + '/candidates.jsonl', JSON.stringify(row) + '\n');
    if (!ok) { rejected++; continue; }
    let slug = ''; try { slug = slugOf(c.url); } catch { continue; }
    const line = [c.url, seg, o.city, cc, slug, name.replace(/\t/g, ' ')].join('\t');
    if (c.emails.length) { lines.push(line); queued++; } else { nolines.push(line); noEmail++; } }
  if (lines.length) appendFileSync(queue, lines.join('\n') + '\n');
  if (nolines.length) appendFileSync(RUNS + '/pipeline/night/no-email-candidates.tsv', nolines.join('\n') + '\n');
  const out = { country: cc, city: o.city, segment: seg, found: found.size, fresh: fresh.length, read: probes.length, queued, no_email: noEmail, rejected, seconds: Math.round((Date.now() - t0) / 1000), keenable: { calls: L.calls, cost_usd: L.cost } };
  appendFileSync(DIR + '/discover.jsonl', JSON.stringify({ at: now(), ...out }) + '\n');
  return out;
}
