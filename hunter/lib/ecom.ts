// E-commerce hunt (Touko 4 Dec 00:50 EET): online sellers most likely to pay EUR 99 tonight for a finished product video ad.
// Sources -> candidate files (RUNS/hunter/ecom/cand/<domain>.json) -> qualify (shop catalogue, public e-mail, Meta ads, never contacted) -> score
// -> buildDossier (hunter/lib/dossier.ts, unchanged) -> enrich (segment, why_likely_buyer, ads_active, deadline, contact, owner, country, timezone) -> gate -> RUNS/pipeline/night/ecom.txt
// Nothing here contacts anyone: it only reads public pages.
import { Ledger, fetchPages, search } from './keenable.ts';
import { RUNS, ensure, host, now, pool, norm, slugOf, sh } from './util.ts';
import { existsSync, readFileSync, writeFileSync, renameSync, readdirSync, appendFileSync, mkdirSync, rmdirSync, statSync, copyFileSync, rmSync, cpSync } from 'fs';
import { createHash } from 'crypto';

export const E = RUNS + '/hunter/ecom', CAND = E + '/cand', NIGHT = RUNS + '/pipeline/night', LIST = NIGHT + '/ecom.txt', BIZ = RUNS + '/biz';
ensure(CAND); ensure(NIGHT);
export const SEGS = ['ecom-ads-static', 'ecom-deadline', 'ecom-amazon', 'ecom-cards', 'ecom-social-pod', 'ecom-dtc-small'] as const;
const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9' };
const JUNK = /(^|\.)(alibaba|aliexpress|amazon|temu|shein|wish|ebay|etsy|walmart|target|bestbuy|doubleclick|fb\.me|fb\.com|facebook|instagram|messenger|whatsapp|shorturl|bit\.ly|linktr\.ee|lnk\.bio|beacons\.ai|novelflow|apple|google|youtube|tiktok|wolt|booking|shp\.ee|whatnot|kickstarter|indiegogo|backerkit|gamefound|shopify|myshopify|squarespace|wix|wordpress|gofundme|eventbrite|ticketmaster|substack|medium|patreon|typeform|calendly|hubspot|klaviyo|mailchi\.mp|app\.link|onelink\.me|smart\.link|bio\.site|stan\.store|gumroad|udemy|skool|clickfunnels|kajabi|teachable|uber|doordash|airbnb|zillow|realtor|indeed|linkedin|x\.com|twitter|pinterest|reddit|spotify|netflix|disney|hallmark|nike|adidas|ikea|costco|homedepot|lowes|wayfair|chewy|sephora|ulta|macys|nordstrom|kohls|gap|oldnavy|zara|hm|uniqlo|samsung|sony|microsoft|dell|hp|lenovo|verizon|att|t-mobile|tcgplayer|pokemoncenter|fanatics|topps|upperdeck|panini|funko|lego|mattel|hasbro|gamestop)\.[a-z.]+$|\.gov(\.|$)|\.edu(\.|$)|^(go|click|track|trk|link|links|lp|l)\./;
const md5 = (s: string) => createHash('md5').update(s).digest('hex');
export const reg = (h: string) => h.toLowerCase().replace(/^(www2?|shop|store|m|en|us|au|uk|offer|offers|try|get|go|buy|order|checkout|secure|lp|landing|pages?)\./, '');
const candFile = (dom: string) => CAND + '/' + dom.replace(/[^a-z0-9.-]/g, '_') + '.json';
export function readCand(dom: string): any | null { try { return JSON.parse(readFileSync(candFile(dom), 'utf8')); } catch { return null; } }
export function writeCand(c: any) { const f = candFile(c.domain); writeFileSync(f + '.' + process.pid + '.tmp', JSON.stringify(c, null, 1)); renameSync(f + '.' + process.pid + '.tmp', f); }
export function allCands(): any[] { return readdirSync(CAND).filter(f => f.endsWith('.json')).map(f => { try { return JSON.parse(readFileSync(CAND + '/' + f, 'utf8')); } catch { return null; } }).filter(Boolean); }
function lock(name: string): boolean { try { mkdirSync(ensure(E + '/lock') + '/' + name.replace(/[^a-z0-9.-]/gi, '_')); return true; } catch { try { const p = E + '/lock/' + name.replace(/[^a-z0-9.-]/gi, '_'); if (Date.now() - statSync(p).mtimeMs > 20 * 60000) { rmdirSync(p); return lock(name); } } catch {} return false; } }
function unlock(name: string) { try { rmdirSync(E + '/lock/' + name.replace(/[^a-z0-9.-]/gi, '_')); } catch {} }
const log = (s: string) => { const l = now().slice(11, 19) + ' ' + s; console.error(l); try { appendFileSync(E + '/ecom.log', l + '\n'); } catch {} };

// ---------- add a candidate (any source) ----------
export function addCand(o: { url: string; segment?: string; source: string; cc?: string; why?: string; deadline?: string; owner?: string; email?: string; email_source?: string; boost?: number; note?: string; ad?: any; category?: string }) {
  let url = o.url.trim(); if (!/^https?:/.test(url)) url = 'https://' + url; let h = ''; try { h = new URL(url).hostname.toLowerCase(); } catch { return { ok: false, why: 'bad url' }; }
  const dom = reg(h); if (!dom || JUNK.test(dom) || JUNK.test(h)) return { ok: false, why: 'junk or platform domain' };
  let c = readCand(dom); const fresh = !c;
  c ||= { domain: dom, url: 'https://' + (h.startsWith('www.') ? h : dom) + '/', segment: o.segment || 'ecom-ads-static', sources: [], status: 'new', added_at: now(), ads_seen: [] };
  if (!c.sources.includes(o.source)) c.sources.push(o.source);
  if (o.segment && fresh) c.segment = o.segment; if (o.segment && o.segment !== c.segment && SEGS.indexOf(o.segment as any) > 0 && c.segment === 'ecom-ads-static') c.segment_hint = o.segment;
  for (const k of ['cc', 'why', 'deadline', 'owner', 'email', 'email_source', 'note', 'category'] as const) if ((o as any)[k] && !c['hint_' + k]) c['hint_' + k] = (o as any)[k];
  if (o.boost) c.boost = Math.max(c.boost || 0, o.boost);
  if (o.ad && !c.ads_seen.some((a: any) => a.id === o.ad.id)) c.ads_seen.push(o.ad);
  writeCand(c); return { ok: true, fresh, domain: dom };
}

// ---------- Meta Ad Library (read through Keenable fetch, as hunter/lib/ads.ts does) ----------
// What the rendered page gives per ad: the page name (avatar alt), the ad text, and for image / carousel ads the creative and the landing link. A video ad shows no creative and no link.
export function adLibUrl(q: string, cc: string, media = 'all', exact = false) { return 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=' + cc + '&q=' + encodeURIComponent(exact ? '"' + q + '"' : q) + '&search_type=' + (exact ? 'keyword_exact_phrase' : 'keyword_unordered') + '&media_type=' + media; }
export function parseChunks(md: string) {
  return md.split(/Library ID:\s*/).slice(1).map(ch => {
    const id = (ch.match(/^(\d+)/) || [])[1]; const st = (ch.match(/Started running on\s+([A-Za-z]+ \d{1,2}, \d{4})/) || [])[1];
    const page = (ch.match(/!\[Image \d+: ([^\]]{2,80})\]\(https:\/\/scontent[^)\s]*s60x60/) || [])[1];
    const lands = [...ch.matchAll(/l\.php\?u=([^&)\s]+)/g)].map(m => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } });
    let dom = ''; try { dom = reg(new URL(lands[0]).hostname); } catch {}
    const creative = /s600x600|p600x600|s720x720|s1080/.test(ch); const versions = Number((ch.match(/\*\*(\d+) ads\*\* use this creative/) || [])[1] || 0) || undefined;
    const text = ch.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, ' ').replace(/(Started running on[^\n]*|Platforms|EU transparency|Open Dropdown|This ad has multiple versions|See ad details|See summary details|Active|Sponsored|\* \* \*|​)/g, ' ').replace(/^\d+/, '').replace(/\s+/g, ' ').trim().slice(0, 260);
    return { id, started: st ? new Date(Date.parse(st + ' UTC')).toISOString().slice(0, 10) : undefined, page, landing: lands[0], domain: dom, creative, versions, text: text.length > 12 ? text : undefined };
  }).filter(a => a.id);
}
export async function readLib(L: Ledger, q: string, cc: string, media = 'all', exact = false) {
  const u = adLibUrl(q, cc, media, exact);
  const r = await fetchPages(L, [u], { content: { max_chars: 200000 }, retrieval: { max_age_hours: 0 } }).catch(() => null);
  const c = r?.results?.[0]?.content as string | undefined; return { url: u, ok: !!c && /Library ID/.test(c) || (!!c && /results?/.test(c)), ads: c ? parseChunks(c) : [], raw_len: c?.length || 0 };
}
// harvest: keyword reads -> one candidate per landing domain of an active ad that shows a static creative
export async function harvest(cc: string, terms: string[], o: { segment?: string; media?: string; conc?: number; category?: string } = {}) {
  const L = new Ledger(); let added = 0, seen = 0; const per: any[] = [];
  await pool(terms, o.conc || 5, async t => {
    const r = await readLib(L, t, cc, o.media || 'image'); let n = 0;
    for (const a of r.ads) { if (!a.domain) continue; seen++; const x = addCand({ url: 'https://' + a.domain + '/', segment: o.segment, source: 'adlib:' + cc + ':' + t, cc, category: o.category, ad: { id: a.id, started: a.started, page: a.page, creative: a.creative, text: a.text, cc, term: t, landing: a.landing?.slice(0, 200), versions: a.versions } }); if (x.ok && x.fresh) { added++; n++; } }
    per.push({ term: t, ads: r.ads.length, with_domain: r.ads.filter(a => a.domain).length, new: n }); appendFileSync(E + '/harvest.jsonl', JSON.stringify({ at: now(), cc, term: t, media: o.media || 'image', ads: r.ads.length, with_domain: r.ads.filter(a => a.domain).length, new: n, url: r.url }) + '\n');
  });
  return { cc, terms: terms.length, ads_with_domain: seen, new_candidates: added, keenable: { calls: L.calls, cost_usd: L.cost }, per };
}
// one advertiser: how many active ads, how many of them video (Meta's own media filter), since when
export async function adCheck(L: Ledger, dom: string, pages: string[], cc: string, name?: string) {
  const stem = dom.split('.')[0]; const nn = (s?: string) => norm(s || '').replace(/ /g, '');
  const qs = [...new Set([pages[0], name, stem.length >= 4 ? stem : ''].filter(Boolean) as string[])].slice(0, 2);
  const mineOf = (ads: any[], names: Set<string>) => ads.filter(a => (a.domain && (a.domain === dom || a.domain.endsWith('.' + dom))) || (!a.domain && a.page && names.has(nn(a.page))));
  const names = new Set(pages.map(nn).filter(Boolean)); if (name) names.add(nn(name)); names.add(nn(stem));
  const all = await Promise.all(qs.map(q => readLib(L, q, cc, 'all')));
  for (const r of all) for (const a of r.ads) if (a.domain === dom && a.page) names.add(nn(a.page));
  const vid = await Promise.all(qs.slice(0, 1).map(q => readLib(L, q, cc, 'video')));
  const uniq = (xs: any[]) => [...new Map(xs.map(a => [a.id, a])).values()];
  const mine = uniq(all.flatMap(r => mineOf(r.ads, names))); const videos = uniq(vid.flatMap(r => r.ads.filter(a => a.page && names.has(nn(a.page)))));
  const vids = new Set(videos.map(a => a.id)); for (const a of videos) if (!mine.some(m => m.id === a.id)) mine.push(a);
  const starts = mine.map(a => a.started).filter(Boolean).sort();
  const okAll = all.some(r => r.ok), okVid = vid.some(r => r.ok); // a failed read (Keenable out of credit, Meta not answering) is "not checked", never "0 ads"
  if (!okAll) return { read_ok: false, country: cc, active: null, video: null, note: 'Meta Ad Library read failed; not checked', source_url: all[0]?.url };
  return { read_ok: okAll, country: cc, active: mine.length, video: okVid ? vids.size : null, static: mine.filter(a => !vids.has(a.id) && a.creative).length, unknown_format: mine.filter(a => !vids.has(a.id) && !a.creative).length, oldest: starts[0], newest: starts[starts.length - 1], page: pages[0] || [...names][0], source_url: all[0]?.url, video_source_url: vid[0]?.url, sample: mine.slice(0, 4).map(a => ({ id: a.id, started: a.started, video: vids.has(a.id), text: a.text?.slice(0, 140), source_url: 'https://www.facebook.com/ads/library/?id=' + a.id })) };
}

// ---------- shop catalogue: Shopify JSON read through Keenable fetch (the box's IP gets a bot check on *.json; never solved, read elsewhere) ----------
function preJson(c?: string) { if (!c) return null; let s = c; const i = s.indexOf('<pre'); if (i >= 0) { s = s.slice(s.indexOf('>', i) + 1); const j = s.lastIndexOf('</pre>'); if (j >= 0) s = s.slice(0, j); } s = s.trim(); if (!/^[\[{]/.test(s)) { const k = s.search(/[\[{]"/); if (k < 0) return null; s = s.slice(k); }
  s = s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  try { return JSON.parse(s); } catch {}
  let cut = s.length; for (let k = 0; k < 60; k++) { cut = s.lastIndexOf('},{"id":', cut - 1); if (cut < 0) break; for (const tail of ['}]}', '}]}]}', '}]']) { try { return JSON.parse(s.slice(0, cut) + tail); } catch {} } }
  return null; }
const jsonCache = new Map<string, any>();
export async function kJson(L: Ledger | null, urls: string[], max = 600000) { const need = urls.filter(u => !jsonCache.has(u)); if (need.length) { const r = await fetchPages(L, need, { content: { max_chars: max } }).catch(() => null); need.forEach((u, i) => jsonCache.set(u, preJson(r?.results?.[i]?.content))); } return urls.map(u => jsonCache.get(u)); }
export async function shopCatalogue(L: Ledger, origin: string) {
  const [meta, prods] = await kJson(L, [origin + '/meta.json', origin + '/products.json?limit=40']);
  if (prods?.products?.length || meta?.myshopify_domain) { const ps = (prods?.products || []).map((p: any) => ({ name: p.title, price: p.variants?.[0]?.price, compare: p.variants?.[0]?.compare_at_price, url: origin + '/products/' + p.handle, type: p.product_type, vendor: p.vendor, tags: (p.tags || []).slice(0, 8), images: (p.images || []).map((i: any) => i.src).slice(0, 4), published: p.published_at, available: p.variants?.some((v: any) => v.available) }));
    return { platform: 'shopify', meta: meta ? { name: meta.name, city: meta.city, province: meta.province, country: meta.country, currency: meta.currency, description: meta.description, published_products_count: meta.published_products_count, myshopify_domain: meta.myshopify_domain } : null, products: ps, count: meta?.published_products_count ?? ps.length }; }
  try { const r = await fetch(origin + '/wp-json/wc/store/products?per_page=40', { headers: UA, signal: AbortSignal.timeout(15000) }); if (r.ok && /json/.test(r.headers.get('content-type') || '')) { const j: any = await r.json(); if (Array.isArray(j) && j.length) { const total = Number(r.headers.get('x-wp-total') || j.length);
    return { platform: 'woocommerce', meta: { currency: j[0]?.prices?.currency_code }, count: total, products: j.map((p: any) => { const mu = p.prices?.currency_minor_unit ?? 2; return { name: String(p.name || '').replace(/&#8211;/g, '–').replace(/&#8217;/g, '’').replace(/&amp;/g, '&').replace(/<[^>]+>/g, ''), price: p.prices?.price ? (Number(p.prices.price) / 10 ** mu).toFixed(2) : undefined, url: p.permalink, type: p.categories?.[0]?.name, images: (p.images || []).map((i: any) => i.src).slice(0, 4), available: p.is_in_stock }; }) }; } } } catch {}
  return { platform: 'other', meta: null, products: [], count: 0 };
}
// buildDossier reads ORIGIN/products.json with a plain fetch; from this box Shopify answers 403 to that. Serve it from the Keenable read instead.
var patched = false;
export function patchFetch() { if (patched) return; patched = true; const orig = globalThis.fetch;
  (globalThis as any).fetch = async (input: any, init?: any) => { const u = typeof input === 'string' ? input : input?.url || String(input);
    if (/\/products\.json(\?|$)/.test(u) && !/keenable/.test(u)) { const o = new URL(u).origin; const [j] = await kJson(null, [o + '/products.json?limit=40']); if (j?.products) return new Response(JSON.stringify(j), { status: 200, headers: { 'content-type': 'application/json' } }); }
    return orig(input, init); }; }

// ---------- public e-mail addresses the shop itself publishes ----------
export async function shopEmails(origin: string, dom: string, extra: string[] = []) {
  const emails: { email: string; source_url: string; own_domain: boolean }[] = []; const names: string[] = [];
  const cf = (h: string) => { try { const k = parseInt(h.slice(0, 2), 16); let s = ''; for (let i = 2; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.slice(i, i + 2), 16) ^ k); return s; } catch { return ''; } };
  const list = [...new Set([origin + '/', ...extra, origin + '/pages/contact', origin + '/pages/contact-us', origin + '/contact', origin + '/contact-us', origin + '/policies/contact-information', origin + '/policies/privacy-policy', origin + '/policies/refund-policy', origin + '/policies/terms-of-service', origin + '/pages/about', origin + '/pages/about-us', origin + '/about', origin + '/pages/our-story', origin + '/pages/faq', origin + '/policies/shipping-policy'])];
  let blocked = 0; const texts: Record<string, string> = {};
  await pool(list, 6, async u => {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15000), redirect: 'follow' }).catch(() => null); if (!r) return; if (r.status === 403 || r.status === 429) { blocked++; return; } if (!r.ok || !/html/.test(r.headers.get('content-type') || '')) return;
    const html = (await r.text()).slice(0, 1500000); if (/Verifying your connection|cf-challenge|Just a moment\.\.\./.test(html.slice(0, 3000))) { blocked++; return; }
    const txt = html.replace(/&#64;|&commat;|%40/gi, '@').replace(/&#46;|&period;/gi, '.');
    if (/policies|contact|about|story/.test(u)) texts[u] = txt.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 20000);
    const found = [...txt.matchAll(/[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,10}/gi)].map(m => m[0]); for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"|email-protection#([0-9a-f]+)/gi)) found.push(cf(m[1] || m[2]));
    for (let e of found) { e = e.toLowerCase().replace(/^(u003e|u003c|22|20|3a|2f)+(?=[a-z])/, '').replace(/\.$/, ''); if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) || /\.(png|jpe?g|webp|gif|svg|css|js|avif|woff2?)$/.test(e) || /(sentry|wixpress|example|domain|email|yourname|shopify|squarespace|godaddy|sentry-next|mysite|company|test|yourstore|store|website|judge|klaviyo|gorgias|zendesk|loox|okendo|yotpo|stamped|apple|google|paypal|afterpay|klarna|sezzle|shop)\.(com|io|net|org|me|app)$|^(you|your|name|email|user|example|test|xxx|john|jane|johndoe|first\.last|username)@|@\dx\.|^(privacy|dmca|abuse|legal|noreply|no-reply|donotreply|postmaster|press|pr|media|careers|jobs|wholesale|affiliates?)@/.test(e) || e.length > 60) continue;
      if (!emails.some(x => x.email === e)) emails.push({ email: e, source_url: u, own_domain: e.endsWith('@' + dom) || dom.endsWith(e.split('@')[1]) }); }
  });
  const generic = /^(hello|hi|info|contact|shop|studio|orders?|sales|enquir|inquir|hey|team|admin|mail|office|support|help|care|customer|service|cs)/;
  const rank = (x: any) => (x.own_domain ? 0 : /@(gmail|outlook|hotmail|yahoo|icloud|bigpond|live|me|proton|protonmail|aol|msn)\./.test(x.email) ? 1 : 3) * 10 + (generic.test(x.email) ? (/^(support|help|care|customer|service|cs)/.test(x.email) ? 2 : 1) : 0);
  emails.sort((a, b) => rank(a) - rank(b));
  return { emails: emails.filter(e => rank(e) < 30).slice(0, 6), other_domain: emails.filter(e => rank(e) >= 30).slice(0, 3), blocked, pages_read: list.length - blocked, texts };
}

// ---------- never contacted: mailq sent @domain --since all exits 3 ----------
export async function neverContacted(dom: string) { const r = await sh(['mailq', 'sent', '@' + dom, '--since', 'all']); return { never: r.code === 3, code: r.code, line: r.out.trim().split('\n').slice(0, 2).join(' | ').slice(0, 200) }; }

// ---------- qualify ----------
const qSchema = { type: 'object', properties: {
  brand_name: { type: 'string', description: 'the shop or brand name as the site writes it' }, sells: { type: 'string', description: 'what it sells, plain English, max 12 words' },
  hero_product: { type: 'string', description: 'the ONE product this page pushes most, exact name as written; empty if none stands out' }, headline: { type: 'string', description: 'main headline of the page, verbatim' },
  category: { type: 'string', enum: ['jewelry', 'apparel', 'beauty', 'pet', 'home', 'gadget', 'food_drink', 'toys_games', 'trading_cards', 'collectibles', 'sports_outdoor', 'auto', 'baby_kids', 'supplements', 'stationery_art', 'other'] },
  country: { type: 'string', description: 'ISO 2-letter country the business is based in, from the page (address, currency, shipping origin); empty if unclear' },
  is_big_brand: { type: 'boolean', description: 'a large, well-known brand, chain or company with a marketing department (sold in major retail chains, hundreds of products, careers page, investor relations)' },
  is_marketplace_or_not_a_shop: { type: 'boolean', description: 'a marketplace, app, service business, media site, course, software or agency rather than one shop selling physical products online' },
  regulated_goods: { type: 'boolean', description: 'sells medicines, medical devices, CBD, cannabis, vapes, nicotine, alcohol, weapons, knives sold as weapons, gambling, lottery or sweepstakes entries, adult products, or financial products' },
  medical_or_earnings_claims: { type: 'boolean', description: 'the page promises to treat, cure or relieve a medical condition, lose weight, or earn money' },
  licensed_characters_or_other_brands: { type: 'boolean', description: 'the products are mainly other brands\' goods, licensed characters, sports team merchandise, replicas or fan merchandise' },
  sells_trading_cards: { type: 'boolean', description: 'a trading card or collectibles dealer (Pokemon, sports cards, TCG singles, sealed packs, graded slabs, box breaks)' },
  owner_or_founder_name: { type: 'string', description: 'full name of the owner or founder exactly as written on the page; empty if no person is named' }, owner_role: { type: 'string' },
  contact_emails: { type: 'array', items: { type: 'string' }, description: 'every e-mail address written on the page, verbatim' },
  deadline: { type: 'string', description: 'any dated deadline the page states: Christmas order or shipping cut-off, pre-order close or ship date, launch date, crowdfunding campaign end; verbatim with its date; empty if none' },
  offer_line: { type: 'string', description: 'current offer or sale line as written (e.g. "20% off sitewide until Sunday"); empty if none' },
  product_photo_quality: { type: 'string', enum: ['none', 'poor', 'ok', 'great'], description: 'quality of the product photography on the page: great = clean studio or lifestyle photos of the product itself' },
  dropship_signs: { type: 'boolean', description: 'looks like a dropshipping store: generic unbranded product, countdown timers, "50% off today only", long shipping times, no named people' },
  sold_on_amazon: { type: 'boolean', description: 'the page says the products are also sold on Amazon' }, has_video_on_page: { type: 'boolean', description: 'the page embeds a product video' },
  english: { type: 'boolean', description: 'the site is written in English' },
} };
const CC_OK = new Set(['US', 'CA', 'GB', 'AU', 'NZ', 'IE', 'FI']);
const ccNorm = (x?: string) => { const s = String(x || '').trim().toUpperCase(); return ({ UK: 'GB', USA: 'US', 'UNITED STATES': 'US', 'UNITED KINGDOM': 'GB', AUSTRALIA: 'AU', CANADA: 'CA', 'NEW ZEALAND': 'NZ', IRELAND: 'IE', FINLAND: 'FI', SUOMI: 'FI' } as any)[s] || (s.length === 2 ? s : ''); };
const US_TZ: Record<string, string> = { california: 'America/Los_Angeles', washington: 'America/Los_Angeles', oregon: 'America/Los_Angeles', nevada: 'America/Los_Angeles', arizona: 'America/Phoenix', colorado: 'America/Denver', utah: 'America/Denver', 'new mexico': 'America/Denver', montana: 'America/Denver', wyoming: 'America/Denver', idaho: 'America/Boise', texas: 'America/Chicago', illinois: 'America/Chicago', minnesota: 'America/Chicago', wisconsin: 'America/Chicago', missouri: 'America/Chicago', iowa: 'America/Chicago', oklahoma: 'America/Chicago', kansas: 'America/Chicago', nebraska: 'America/Chicago', louisiana: 'America/Chicago', arkansas: 'America/Chicago', mississippi: 'America/Chicago', alabama: 'America/Chicago', tennessee: 'America/Chicago', 'south dakota': 'America/Chicago', 'north dakota': 'America/Chicago', hawaii: 'Pacific/Honolulu', alaska: 'America/Anchorage',
  'new york': 'America/New_York', florida: 'America/New_York', georgia: 'America/New_York', 'north carolina': 'America/New_York', 'south carolina': 'America/New_York', virginia: 'America/New_York', 'west virginia': 'America/New_York', pennsylvania: 'America/New_York', 'new jersey': 'America/New_York', massachusetts: 'America/New_York', connecticut: 'America/New_York', maryland: 'America/New_York', ohio: 'America/New_York', michigan: 'America/Detroit', indiana: 'America/Indiana/Indianapolis', kentucky: 'America/New_York', maine: 'America/New_York', vermont: 'America/New_York', 'new hampshire': 'America/New_York', 'rhode island': 'America/New_York', delaware: 'America/New_York', 'district of columbia': 'America/New_York' };
const AU_TZ: Record<string, string> = { 'new south wales': 'Australia/Sydney', victoria: 'Australia/Melbourne', queensland: 'Australia/Brisbane', 'south australia': 'Australia/Adelaide', 'western australia': 'Australia/Perth', tasmania: 'Australia/Hobart', 'northern territory': 'Australia/Darwin', 'australian capital territory': 'Australia/Sydney' };
const CA_TZ: Record<string, string> = { ontario: 'America/Toronto', quebec: 'America/Toronto', 'british columbia': 'America/Vancouver', alberta: 'America/Edmonton', manitoba: 'America/Winnipeg', saskatchewan: 'America/Regina', 'nova scotia': 'America/Halifax', 'new brunswick': 'America/Halifax', 'newfoundland and labrador': 'America/St_Johns', 'prince edward island': 'America/Halifax' };
export function tzOf(cc: string, province?: string) { const p = norm(province || ''); if (cc === 'GB') return { tz: 'Europe/London', basis: 'country' }; if (cc === 'IE') return { tz: 'Europe/Dublin', basis: 'country' }; if (cc === 'NZ') return { tz: 'Pacific/Auckland', basis: 'country' }; if (cc === 'FI') return { tz: 'Europe/Helsinki', basis: 'country' };
  const m = cc === 'US' ? US_TZ : cc === 'AU' ? AU_TZ : cc === 'CA' ? CA_TZ : {}; if (p && m[p]) return { tz: m[p], basis: 'state or province: ' + province };
  const dflt: Record<string, string> = { US: 'America/New_York', AU: 'Australia/Sydney', CA: 'America/Toronto' }; return { tz: (dflt[cc] || null) as string | null, basis: dflt[cc] ? 'ASSUMED: state not known, the country\'s most populous time zone taken' : 'state not known' }; }

export async function qualify(c: any) {
  const L = new Ledger(); const dom = c.domain; const origin = new URL(c.url).origin; const rej = (why: string) => { c.status = 'rejected'; c.reject = why; c.qualified_at = now(); writeCand(c); return c; };
  if (existsSync(BIZ + '/' + slugOf(c.url) + '/dossier.json')) { const d = JSON.parse(readFileSync(BIZ + '/' + slugOf(c.url) + '/dossier.json', 'utf8')); if (!d.ecom) return rej('already has a dossier in RUNS/biz (' + slugOf(c.url) + ')'); }
  const [cat, home, mq] = await Promise.all([shopCatalogue(L, origin), fetchPages(L, [c.url], { content: { schema: qSchema, max_chars: 9000, links: 120 } }).catch(() => null), neverContacted(dom)]);
  c.mailq = mq; if (!mq.never) return rej('mailq sent @' + dom + ' exit ' + mq.code + ' (not 3): ' + mq.line);
  const S = home?.results?.[0]?.structured || {}; c.site = S; c.platform = cat.platform; c.shop = cat.meta; c.products_count = cat.count;
  c.products = cat.products.slice(0, 12).map((p: any) => ({ name: p.name, price: p.price, url: p.url, type: p.type, vendor: p.vendor }));
  if (!S.brand_name && !cat.products.length) return rej('site unreadable (no profile, no catalogue)');
  if (S.is_marketplace_or_not_a_shop) return rej('not a shop selling physical products');
  if (S.regulated_goods) return rej('regulated goods'); if (S.medical_or_earnings_claims) return rej('medical or earnings claims on the page');
  if (S.is_big_brand) return rej('big brand');
  const cards = !!S.sells_trading_cards || S.category === 'trading_cards' || c.segment === 'ecom-cards';
  if (S.licensed_characters_or_other_brands && !cards) return rej('mainly other brands\' goods or licensed characters (not a card dealer)');
  if (S.english === false) return rej('site not in English');
  const cc = ccNorm(cat.meta?.country) || ccNorm(S.country) || (dom.endsWith('.au') ? 'AU' : dom.endsWith('.co.uk') || dom.endsWith('.uk') ? 'GB' : dom.endsWith('.ca') ? 'CA' : dom.endsWith('.nz') ? 'NZ' : dom.endsWith('.ie') ? 'IE' : dom.endsWith('.fi') ? 'FI' : '') || ccNorm(c.hint_cc);
  c.country = cc; c.country_basis = ccNorm(cat.meta?.country) ? 'Shopify shop record (meta.json)' : ccNorm(S.country) ? 'read from the homepage' : cc ? 'domain or the ad country' : 'unknown';
  if (!CC_OK.has(cc)) return rej('country ' + (cc || 'unknown') + ' outside US, CA, GB, AU, NZ, IE');
  const links = ((home?.results?.[0]?.links) || []).map((l: any) => String(l.url || '')).filter((u: string) => { try { return reg(new URL(u).hostname) === dom && /(contact|about|story|faq|policies\/contact)/i.test(new URL(u).pathname); } catch { return false; } }).slice(0, 4);
  const em = await shopEmails(origin, dom, links); c.emails = em.emails; c.emails_blocked = em.blocked;
  let schemaEmails = (S.contact_emails || []).map((e: string) => String(e).toLowerCase().trim()).filter((e: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e));
  if (!c.emails.length && schemaEmails.length) { const pagetext = (home?.results?.[0]?.content || '').toLowerCase(); c.emails = schemaEmails.filter((e: string) => !pagetext || pagetext.includes(e)).map((e: string) => ({ email: e, source_url: c.url, own_domain: e.endsWith('@' + dom), via: 'keenable-fetch-schema' })); }
  if (!c.emails.length && c.hint_email) c.emails = [{ email: c.hint_email, source_url: c.hint_email_source || 'given by the source ' + c.sources[0], own_domain: c.hint_email.endsWith('@' + dom), via: 'source' }];
  if (!c.emails.length) return rej('no public e-mail address found on the site (' + em.pages_read + ' pages read, ' + em.blocked + ' blocked)');
  c.owner = S.owner_or_founder_name && !/^(none|null|n\/a|unknown|not )/i.test(S.owner_or_founder_name) ? { name: S.owner_or_founder_name, role: S.owner_role || undefined, source_url: c.url } : c.hint_owner ? { name: c.hint_owner, source_url: 'source ' + c.sources[0] } : null;
  // Meta ads, in the shop's own country
  const pages = [...new Set((c.ads_seen || []).map((a: any) => a.page).filter(Boolean))] as string[];
  c.ads = await adCheck(L, dom, pages, cc === 'FI' ? 'FI' : cc, S.brand_name || cat.meta?.name).catch(e => ({ read_ok: false, error: String(e).slice(0, 100), active: 0, video: 0, static: 0 }));
  if (c.ads_seen?.length && c.ads.active < 1) { c.ads.active = c.ads_seen.length; c.ads.static = c.ads_seen.filter((a: any) => a.creative).length; c.ads.note = 'counted from the keyword reads only'; c.ads.oldest = c.ads_seen.map((a: any) => a.started).filter(Boolean).sort()[0]; }
  // score
  let s = 40; const why: string[] = []; const A = c.ads;
  if (A.active > 0) { const stat = A.active - A.video; if (A.video === 0) { s += A.active >= 3 && A.active <= 40 ? 26 : A.active > 40 ? 12 : 18; why.push(A.active + ' active Meta ads, none video'); } else if (A.video <= 1 && stat >= 2) { s += 16; why.push(A.active + ' active Meta ads, only ' + A.video + ' video'); } else if (A.video / A.active <= 0.4) { s += 8; why.push(A.active + ' active Meta ads, ' + A.video + ' video'); } else { s -= 6; why.push(A.active + ' active Meta ads, ' + A.video + ' already video'); }
    if (A.newest && Date.now() - Date.parse(A.newest) < 30 * 86400000) { s += 4; why.push('newest ad started ' + A.newest); } if (A.oldest) why.push('oldest running since ' + A.oldest); }
  else why.push(A.read_ok ? 'no active Meta ads found' : 'Meta Ad Library unread');
  const dl = c.hint_deadline || (S.deadline && S.deadline.length > 6 && !/^(none|null|no )/i.test(S.deadline) ? S.deadline : ''); if (dl) { s += 9; why.push('deadline: ' + dl.slice(0, 90)); c.deadline = dl; }
  if (c.owner) { s += 7; why.push('owner named: ' + c.owner.name); }
  const e0 = c.emails[0]; if (e0 && !/^(support|help|care|customer|service|cs|info|hello|contact|sales|orders?|shop|admin|team|hi|hey|enquir|inquir)/.test(e0.email)) { s += 5; why.push('direct address ' + e0.email); } else if (e0 && /^(support|help|care|customer|service|cs)/.test(e0.email)) s -= 2;
  s += ({ great: 8, ok: 3, poor: -10, none: -14 } as any)[S.product_photo_quality] ?? 0; why.push('photos ' + (S.product_photo_quality || '?'));
  const n = c.products_count || 0; if (n >= 1 && n <= 12) { s += 8; why.push(n + ' products (few-product shop)'); } else if (n <= 60 && n > 12) { s += 4; why.push(n + ' products'); } else if (n > 400) { s -= 6; why.push(n + ' products (large catalogue)'); }
  const price = Number(cat.products[0]?.price || 0); if (price >= 150) s += 7; else if (price >= 50) s += 4; else if (price > 0 && price < 12) s -= 3;
  if (cc === 'AU' || cc === 'NZ') { s += 6; why.push(cc + ': Friday working hours now'); } else if (cc === 'US' || cc === 'CA') { s += 4; } else if (cc === 'FI') { s -= 10; c.check_network = true; }
  if (S.hero_product) { s += 3; }
  if (S.dropship_signs) { c.dropship = true; why.push('dropshipping signs'); }
  if (S.sold_on_amazon) why.push('also sells on Amazon'); if (S.has_video_on_page === false) { s += 2; why.push('no video on the homepage'); }
  if (cards) { c.cards = true; s -= 2; why.push('card dealer: film shows the shop and its own photos, no licensed art animated'); }
  s += c.boost || 0; c.score = s; c.why = why; c.category = S.category || c.hint_category; c.status = 'qualified'; c.qualified_at = now(); c.keenable = { calls: L.calls, cost_usd: L.cost };
  if (cards && c.segment === 'ecom-ads-static') c.segment = 'ecom-cards'; if (c.segment_hint && c.segment === 'ecom-ads-static' && A.active < 1) c.segment = c.segment_hint;
  if (c.segment === 'ecom-ads-static' && A.active < 1) { c.score -= 10; }
  writeCand(c); return c;
}
export async function qualifyNew(max = 200, conc = 6) { const cs = allCands().filter(c => c.status === 'new').sort((a, b) => (b.boost || 0) - (a.boost || 0) || (b.ads_seen?.length || 0) - (a.ads_seen?.length || 0)).slice(0, max); const out = { n: cs.length, qualified: 0, rejected: 0 };
  await pool(cs, conc, async c => { if (!lock('q-' + c.domain)) return; try { const cur = readCand(c.domain); if (cur.status !== 'new') return; const r = await qualify(cur).catch(e => { cur.status = 'rejected'; cur.reject = 'qualify error: ' + String(e).slice(0, 120); writeCand(cur); return cur; }); r.status === 'qualified' ? out.qualified++ : out.rejected++; log('qualify ' + c.domain + ' -> ' + r.status + (r.status === 'qualified' ? ' ' + r.score + ' [' + r.segment + '] ' + (r.why || []).slice(0, 3).join('; ') : ': ' + r.reject)); } finally { unlock('q-' + c.domain); } });
  return out; }

// ---------- build + enrich + gate ----------
const BUYER: Record<string, string> = { 'ecom-ads-static': 'online shop already paying for Meta ads with static creative', 'ecom-deadline': 'seller with a dated deadline now', 'ecom-amazon': 'Amazon private-label brand with its own site', 'ecom-cards': 'trading-card or collectibles dealer', 'ecom-social-pod': 'TikTok Shop, Etsy or print-on-demand seller with its own site', 'ecom-dtc-small': 'small online shop with its own products (no Meta ad evidence read)' };
const SEGMAP: Record<string, string> = { jewelry: 'jewellery', beauty: 'skincare', home: 'design', apparel: 'fashion', food_drink: 'food' };
export async function buildOne(c: any) {
  patchFetch(); const { buildDossier } = await import('./dossier.ts'); const t0 = Date.now(); const cc = c.country;
  const d0: any = await buildDossier(c.url, { segment: SEGMAP[c.category] || c.category || 'online-shop', kind: 'smb', country: cc === 'AU' ? 'AU' : 'US', name: c.site?.brand_name || c.shop?.name || undefined, log: (s: string) => log('[' + c.domain + '] ' + s) } as any);
  const slug = d0.slug; const f = BIZ + '/' + slug + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8'));
  const cur = c.shop?.currency || ({ US: 'USD', AU: 'AUD', CA: 'CAD', GB: 'GBP', NZ: 'NZD', IE: 'EUR', FI: 'EUR' } as any)[cc];
  const fixP = (p?: string) => p ? String(p).replace(/ (EUR|AUD|USD)$/, c.platform === 'other' ? ' $1' : ' ' + cur) : p;
  for (const p of d.products || []) p.price = fixP(p.price);
  if (c.platform !== 'other' && (d.products || []).length < 3 && c.products?.length) { const have = new Set((d.products || []).map((p: any) => norm(p.name))); for (const p of c.products) if (!have.has(norm(p.name))) d.products.push({ name: p.name, price: p.price ? p.price + ' ' + cur : undefined, url: p.url }); }
  const tz = tzOf(cc, c.shop?.province);
  d.category = c.category; d.product_segment = d.segment; d.segment = c.segment;
  d.country = cc; if (c.shop?.city) { d.city = c.shop.city; d.facts ||= {}; d.facts.locality = c.shop.city; d.facts.state = c.shop.province; d.facts.location_source = c.url.replace(/\/$/, '') + '/meta.json (Shopify shop record)'; } else if (cc !== 'US' && cc !== 'AU') d.city = d.city || undefined;
  d.facts ||= {}; d.facts.currency = cur; d.timezone = tz.tz; d.timezone_basis = tz.basis; delete d.lat; delete d.lon;
  const A = c.ads || {}; d.ads_active = A.active || 0;
  d.ads = { ...A, checked_at: c.qualified_at, how: 'Meta Ad Library, country ' + A.country + ', keyword reads for the page name and domain; video count from Meta\'s media_type=video filter' };
  d.deadline = c.deadline || null;
  const seg = BUYER[c.segment] || c.segment; const bits: string[] = [];
  if (A.active > 0) bits.push(A.active + ' active Meta ad' + (A.active > 1 ? 's' : '') + (A.video === 0 ? ', none video' : ', ' + A.video + ' video') + (A.oldest ? ', oldest since ' + A.oldest : '') + ' (Ad Library ' + A.country + ')');
  if (c.deadline) bits.push('deadline: ' + String(c.deadline).slice(0, 100)); if (c.hint_why) bits.push(c.hint_why);
  if (c.products_count) bits.push(c.products_count + ' products' + (c.platform !== 'other' ? ' on ' + c.platform : '')); if (c.owner) bits.push('owner named (' + c.owner.name + ')'); if (c.dropship) bits.push('dropshipping signs'); if (c.site?.sold_on_amazon) bits.push('also on Amazon');
  d.why_likely_buyer = seg + ': ' + bits.join('; ');
  const e0 = c.emails[0]; d.contact = { email: e0.email, source_url: e0.source_url, found: 'written on ' + e0.source_url, own_domain: e0.own_domain, emails: c.emails, owner_name: c.owner?.name || null, owner_role: c.owner?.role || null, owner_source_url: c.owner?.source_url || null, country: cc, timezone: tz.tz, verified_on_site: e0.via !== 'source' };
  if (c.owner) d.owner = { ...(d.owner || {}), ...c.owner };
  if (cc === 'FI' || c.check_network) d.check_network = true;
  if (c.cards) d.ip_note = 'Card dealer: the film is about the shop, its packs, slabs and breaks, from its own photos only. Do not generate, redraw or animate licensed characters or card art; keep such photos as stills.';
  const hs = d.signals?.show || {}; const usable = hs.usable_photos ?? (d.images || []).filter((i: any) => ['product', 'place'].includes(i.kind)).length;
  const reasons: string[] = []; if (usable < 4) reasons.push('only ' + usable + ' usable photos without people'); if (!(d.products || []).length) reasons.push('no products read'); if (!d.contact?.email) reasons.push('no e-mail'); if (hs.third_party_ip && !c.cards) reasons.push('third-party IP in photos or products');
  // the hunter's rule "makes its own product" is for the makers lists; online sellers (dropshippers, dealers) are who this list is for, so it is recorded but does not block here
  d.show = { ok: reasons.length === 0, reasons, usable_photos: usable, third_party_ip: !!hs.third_party_ip, card_dealer: !!c.cards, makes_own: hs.makes_own, rule: 'ecom list: needs 4 usable photos, no third-party IP unless a card dealer (then stills only), no regulated goods, no medical or earnings claims', at: now() };
  const hero = (d.products || []).find((p: any) => c.site?.hero_product && norm(p.name).includes(norm(c.site.hero_product).slice(0, 20))) || (d.products || []).find((p: any) => p.image) || (d.products || [])[0];
  d.hero = hero ? { name: hero.name, price: hero.price, url: hero.url, image: hero.image } : null;
  d.lines = { headline: d.facts?.headline || c.site?.headline || null, tagline: d.facts?.tagline || null, offer: c.site?.offer_line || null, source_url: d.url };
  d.ecom = { score: c.score, why: c.why, platform: c.platform, currency: cur, products_count: c.products_count, dropship_signs: !!c.dropship, sold_on_amazon: !!c.site?.sold_on_amazon, sources: c.sources, never_contacted: c.mailq, country_basis: c.country_basis, built_at: now(), build_seconds: Math.round((Date.now() - t0) / 1000) };
  writeFileSync(f + '.tmp', JSON.stringify(d, null, 2)); renameSync(f + '.tmp', f);
  return d;
}
export function appendList(slug: string) { for (let i = 0; i < 200 && !lock('list'); i++) Bun.sleepSync(50); try { const have = existsSync(LIST) ? readFileSync(LIST, 'utf8').split('\n').map(s => s.trim()) : []; if (!have.includes(slug)) appendFileSync(LIST, slug + '\n'); } finally { unlock('list'); } }
export async function buildNext(max = 50, conc = 5, minScore = 55) {
  const out = { built: 0, listed: 0, failed: 0 }; let taken = 0;
  const next = () => { if (taken >= max) return null; const cs = allCands().filter(c => c.status === 'qualified' && c.score >= minScore).sort((a, b) => b.score - a.score); for (const c of cs) if (lock('b-' + c.domain)) { const cur = readCand(c.domain); if (cur.status !== 'qualified') { unlock('b-' + c.domain); continue; } taken++; cur.status = 'building'; cur.build_started = now(); writeCand(cur); return cur; } return null; };
  await Promise.all(Array.from({ length: conc }, async () => { for (let c = next(); c; c = next()) { try {
    const d = await buildOne(c); c.slug = d.slug; c.built_at = now(); out.built++;
    rmSync(E + '/cap/done/' + slugOf(c.url), { recursive: true, force: true });
    if (d.show.ok) { c.status = 'listed'; appendList(d.slug); out.listed++; appendFileSync(E + '/ready.jsonl', JSON.stringify({ at: now(), slug: d.slug, domain: c.domain, segment: c.segment, score: c.score, country: c.country, email: d.contact.email, ads_active: d.ads_active, why: d.why_likely_buyer }) + '\n'); log('LISTED ' + d.slug + ' [' + c.segment + '] ' + c.score + ' ' + d.why_likely_buyer.slice(0, 140)); }
    else { c.status = 'built-not-listed'; c.reject = d.show.reasons.join('; '); log('built, not listed ' + d.slug + ': ' + c.reject); }
  } catch (e: any) { c.status = 'failed'; c.reject = 'build error: ' + String(e?.message || e).slice(0, 200); out.failed++; log('FAILED ' + c.domain + ' ' + c.reject); } finally { writeCand(c); unlock('b-' + c.domain); } } }));
  return out;
}
export function stats() { const cs = allCands(); const by = (k: (c: any) => string) => { const m: Record<string, number> = {}; for (const c of cs) m[k(c)] = (m[k(c)] || 0) + 1; return m; };
  const listed = cs.filter(c => c.status === 'listed'); const seg: Record<string, any> = {}; for (const c of listed) { const s = (seg[c.segment] ||= { listed: 0, with_ads: 0, owner_named: 0, countries: {} }); s.listed++; if (c.ads?.active > 0) s.with_ads++; if (c.owner) s.owner_named++; s.countries[c.country] = (s.countries[c.country] || 0) + 1; }
  const rej: Record<string, number> = {}; for (const c of cs.filter(c => c.status === 'rejected')) { const k = String(c.reject || '').replace(/\(.*$/, '').replace(/@\S+/, '@x').replace(/country \S+/, 'country X').slice(0, 60).trim(); rej[k] = (rej[k] || 0) + 1; }
  return { candidates: cs.length, status: by(c => c.status), listed: listed.length, per_segment: seg, rejected_why: Object.fromEntries(Object.entries(rej).sort((a, b) => b[1] - a[1]).slice(0, 14)), list_lines: existsSync(LIST) ? readFileSync(LIST, 'utf8').split('\n').filter(Boolean).length : 0 }; }

// =====================================================================================================================
// v2 (4 Dec 01:00 EET, "1000 at every moment"): crawl off the box with plain fetch (drun -> Fly), classify on the Claude gateway, build with no Keenable calls.
// Keenable is used only for Meta Ad Library reads, under a spend cap (E/keenable-spend.json).
// status: new -> crawling -> crawled -> qualified | rejected -> building -> listed | built-not-listed | failed
// =====================================================================================================================
export const CRAWL = ensure(E + '/crawlrec'), SHARDS = ensure(E + '/crawl');
const crawlFile = (dom: string) => CRAWL + '/' + dom.replace(/[^a-z0-9.-]/g, '_') + '.json';
export function readCrawl(dom: string): any | null { try { return JSON.parse(readFileSync(crawlFile(dom), 'utf8')); } catch { return null; } }
const KCAP = Number(process.env.ECOM_KEENABLE_CAP || 6); let kDry = false;
function spend(add = 0) { const f = E + '/keenable-spend.json'; let v = 0; try { v = JSON.parse(readFileSync(f, 'utf8')).usd || 0; } catch {} if (add) { v = Math.round((v + add) * 10000) / 10000; writeFileSync(f, JSON.stringify({ usd: v, at: now() })); } return v; }

// ---- crawl dispatcher: shards of domains to Fly machines through drun; results come back as out.jsonl ----
export async function crawlLoop(o: { shard?: number; par?: number; until?: () => boolean } = {}) {
  const size = o.shard || 120, par = o.par || 8; let running = 0, seq = 0;
  for (const c of allCands()) if (c.status === 'crawling') { c.status = 'new'; writeCand(c); } // one crawl dispatcher runs at a time: left over from a stopped run
  const dispatch = async (doms: string[]) => { running++; const dir = ensure(SHARDS + '/' + Date.now().toString(36) + '-' + (seq++)); try {
    copyFileSync(import.meta.dir + '/../ecom-crawl.mjs', dir + '/crawl.mjs'); writeFileSync(dir + '/domains.txt', doms.join('\n') + '\n');
    await gate(); const r = await sh(['timeout', '1500', 'drun', '--timeout', '22', '--', 'node', 'crawl.mjs', 'domains.txt', 'out.jsonl', '16'], { cwd: dir });
    const got = new Set<string>(); if (existsSync(dir + '/out.jsonl')) for (const l of readFileSync(dir + '/out.jsonl', 'utf8').split('\n')) { if (!l.trim()) continue; try { const x = JSON.parse(l); got.add(x.domain); writeFileSync(crawlFile(x.domain), JSON.stringify(x)); const c = readCand(x.domain); if (c && c.status === 'crawling') { c.status = 'crawled'; c.crawled_at = now(); writeCand(c); } } catch {} }
    for (const d of doms) if (!got.has(d)) { const c = readCand(d); if (c && c.status === 'crawling') { c.crawl_tries = (c.crawl_tries || 0) + 1; c.status = c.crawl_tries >= 2 ? 'rejected' : 'new'; if (c.status === 'rejected') c.reject = 'crawl gave no result twice'; writeCand(c); } }
    log('crawl shard ' + dir.split('/').pop() + ': ' + got.size + '/' + doms.length + ' (drun exit ' + r.code + ')' + (got.size ? '' : ' ' + r.out.slice(-200).replace(/\n/g, ' ')));
  } catch (e) { log('crawl shard error ' + String(e).slice(0, 200)); for (const d of doms) { const c = readCand(d); if (c && c.status === 'crawling') { c.status = 'new'; writeCand(c); } } } finally { running--; } };
  let idle = 0;
  while (!(o.until && o.until())) {
    const fresh = allCands().filter(c => c.status === 'new').sort((a, b) => (b.boost || 0) - (a.boost || 0) || (b.ads_seen?.length || 0) - (a.ads_seen?.length || 0));
    while (running < par && fresh.length >= (idle >= 2 ? 1 : Math.min(size, 40))) { const batch = fresh.splice(0, size); for (const c of batch) { c.status = 'crawling'; writeCand(c); } dispatch(batch.map(c => c.domain)); idle = 0; }
    idle++; await Bun.sleep(15000);
  }
}

// ---- Claude gateway call for bulk classification (Fable 5.2, low effort: one short JSON answer per shop) ----
export async function llmJson(prompt: string, max = 3000): Promise<any | null> {
  const base = process.env.ANTHROPIC_BASE_URL, key = process.env.ANTHROPIC_API_KEY; if (!base || !key) throw new Error('no Claude gateway env');
  for (let a = 0; a < 4; a++) { try { const r = await fetch(base.replace(/\/$/, '') + '/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: process.env.GL_HUNTER_MODEL || 'claude-opus-5-5', max_tokens: max, output_config: { effort: 'low' }, messages: [{ role: 'user', content: prompt }] }), signal: AbortSignal.timeout(180000) });
    const t = await r.text(); if (!r.ok) { await Bun.sleep(2500 * (a + 1)); continue; } const j = JSON.parse(t); const s = (j.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join(''); const m = s.match(/\{[\s\S]*\}/); if (m) return JSON.parse(m[0]); } catch { await Bun.sleep(1500); } }
  return null; }
const FREE = /@(gmail|googlemail|outlook|hotmail|yahoo|ymail|icloud|me|live|msn|aol|proton|protonmail|pm|bigpond|optusnet|xtra|btinternet|sky|shaw|telus|rogers|comcast|att|verizon)\.(com|net|me|co\.uk|com\.au|co\.nz|ca|ie|net\.au)$/;
const GENERIC = /^(hello|hi|info|contact|shop|studio|orders?|sales|enquir|inquir|hey|team|admin|mail|office|support|help|care|customer|service|cs|store|web|general|ask|questions?)/;
export function pickEmails(X: any, dom: string) { const fd = X.final_domain || dom; const own = (e: string) => e.endsWith('@' + dom) || e.endsWith('@' + fd) || e.endsWith('.' + dom);
  const ok = (X.emails || []).filter((e: any) => /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9.-]+\.[a-z]{2,}$/.test(e.email) && (own(e.email) || FREE.test(e.email))).map((e: any) => ({ email: e.email, source_url: e.source_url, own_domain: own(e.email), mailto: !!e.mailto }));
  const rank = (e: any) => (e.own_domain ? 0 : 10) + (GENERIC.test(e.email) ? (/^(support|help|care|customer|service|cs)/.test(e.email) ? 3 : 1) : 0) + (e.mailto ? 0 : 0.5); return ok.sort((a: any, b: any) => rank(a) - rank(b)).slice(0, 5); }

export async function classify(c: any) {
  const dom = c.domain; const X = readCrawl(dom); const rej = (why: string) => { c.status = 'rejected'; c.reject = why; c.qualified_at = now(); writeCand(c); return c; };
  if (!X) return rej('no crawl record'); if (X.status !== 200 || !X.text) return rej(X.challenge || X.blocked ? 'site answered the crawler with a bot check or 403 (not solved)' : 'site did not answer (' + (X.status || X.err) + ')');
  if (X.final_domain && reg(X.final_domain) !== dom && JUNK.test(X.final_domain)) return rej('redirects to a platform (' + X.final_domain + ')');
  if (X.final_url) c.url = new URL(X.final_url).origin + '/';
  const slug = slugOf(c.url); if (existsSync(BIZ + '/' + slug + '/dossier.json')) { try { const d = JSON.parse(readFileSync(BIZ + '/' + slug + '/dossier.json', 'utf8')); if (!d.ecom) return rej('already has a dossier in RUNS/biz (' + slug + ')'); } catch {} }
  c.emails = pickEmails(X, dom); if (!c.emails.length && c.hint_email && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(c.hint_email)) c.emails = [{ email: c.hint_email.toLowerCase(), source_url: c.hint_email_source || c.sources[0], own_domain: c.hint_email.endsWith('@' + dom), via: 'source' }];
  if (!c.emails.length) return rej('no public e-mail address of its own on the site (' + X.pages + ' pages read' + (X.blocked ? ', ' + X.blocked + ' refused' : '') + ')');
  const cc0 = ccNorm(X.meta?.country) || (/\.(com\.au|net\.au|au)$/.test(dom) ? 'AU' : /\.(co\.uk|uk)$/.test(dom) ? 'GB' : dom.endsWith('.ca') ? 'CA' : /\.(co\.nz|nz)$/.test(dom) ? 'NZ' : dom.endsWith('.ie') ? 'IE' : dom.endsWith('.fi') ? 'FI' : '');
  if (cc0 && !CC_OK.has(cc0)) return rej('country ' + cc0 + ' outside US, CA, GB, AU, NZ, IE');
  if (X.lang && !/^en/i.test(X.lang) && !cc0) return rej('site language ' + X.lang);
  if (!process.env.ECOM_REMOTE) { const mq = await neverContacted(dom); c.mailq = mq; if (!mq.never) return rej('mailq sent @' + dom + ' exit ' + mq.code + ' (not 3): ' + mq.line); }
  const prods = (X.products || []).slice(0, 14);
  const S = await llmJson('You screen online shops for a small video studio. Judge ONLY from the text below (the shop\'s own pages, read just now). Answer with one JSON object and nothing else.\n\nDOMAIN: ' + dom + '\nTITLE: ' + (X.title || '') + '\nDESCRIPTION: ' + (X.desc || '') + (X.meta ? '\nSHOP RECORD: ' + JSON.stringify(X.meta) : '') + '\nHEADINGS: ' + (X.h1 || []).join(' | ') + '\nPRODUCTS (' + (X.meta?.published_products_count ?? prods.length) + '): ' + prods.map((p: any) => p.title + (p.price ? ' ' + p.price : '') + (p.vendor ? ' [' + p.vendor + ']' : '')).join('; ') + '\nHOMEPAGE TEXT: ' + (X.text || '').slice(0, 2400) + '\nABOUT / CONTACT TEXT: ' + (X.about || '').slice(0, 2200) +
    '\n\nJSON keys:\n"brand_name": the shop or brand name as written\n"sells": what it sells, plain English, max 12 words\n"hero_product": the one product the site pushes most, exact name as written, or ""\n"headline": the main homepage headline, verbatim, or ""\n"category": one of jewelry, apparel, beauty, pet, home, gadget, food_drink, toys_games, trading_cards, collectibles, sports_outdoor, auto, baby_kids, supplements, stationery_art, other\n"country": ISO 2-letter country the business is based in if the text shows it (address, currency, "based in"), else ""\n"is_shop": true if this is one shop or brand selling physical products online\n"is_big_brand": true for a large well-known brand, chain or corporation with a marketing department\n"regulated_goods": true if it sells medicines, medical devices, CBD, cannabis, vapes, nicotine, alcohol, weapons, gambling or sweepstakes entries, adult products, financial products\n"medical_or_earnings_claims": true if the text promises to treat, cure or relieve a medical condition, lose weight, or earn money\n"other_brands_or_licensed": true if the products are mainly other companies\' brands, licensed characters, team merchandise or replicas\n"sells_trading_cards": true for a trading-card or collectibles dealer\n"owner_name": full name of the owner or founder exactly as written in the text, or ""\n"owner_role": their role as written, or ""\n"deadline": any dated deadline the text states that is still ahead (Christmas order or shipping cut-off, pre-order close or ship date, launch, campaign end, sale end with a date), verbatim, or ""\n"deadline_date": that deadline as YYYY-MM-DD. Today is ' + now().slice(0, 10) + '. If the date is already past, or more than 60 days ahead, or the text gives no day and month, answer "" for both deadline and deadline_date\n"state": the state, province or territory the business is in if the text shows it (full name), else ""\n"offer_line": the current offer or sale line verbatim, or ""\n"dropship_signs": true if it looks like a dropshipping store (generic unbranded goods, countdowns, huge discounts, long shipping times, nobody named)\n"sold_on_amazon": true if the text says it also sells on Amazon\n"english": true if the site is in English\n"one_person_or_small_team": true if the text suggests an owner-run or small-team business');
  if (!S) { c.llm_tries = (c.llm_tries || 0) + 1; if (c.llm_tries >= 3) return rej('classification call failed 3 times'); writeCand(c); return c; }
  const all = norm((X.text || '') + ' ' + (X.about || '') + ' ' + (X.title || '') + ' ' + (X.desc || '')); const seen = (s?: string) => !!s && s.length > 3 && all.includes(norm(s).slice(0, 40));
  if (S.owner_name && !seen(S.owner_name)) S.owner_name = ''; if (S.deadline && !seen(S.deadline)) S.deadline = ''; { const t = Date.parse(S.deadline_date || ''); if (S.deadline && !(t >= Date.now() - 86400000 && t <= Date.now() + 61 * 86400000)) { S.deadline_dropped = S.deadline; S.deadline = ''; } }
  if (S.state && !(X.meta?.province) && seen(S.state)) c.state = S.state; if (S.offer_line && !seen(S.offer_line)) S.offer_line = ''; if (S.headline && !seen(S.headline)) S.headline = (X.h1 || [])[0] || '';
  c.site = S; c.platform = X.platform; c.shop = X.meta || null; c.products_count = X.meta?.published_products_count ?? (X.products || []).length;
  c.products = prods.slice(0, 12).map((p: any) => ({ name: dec(p.title), price: p.price, url: p.url || (p.handle ? c.url + 'products/' + p.handle : undefined), type: p.type, vendor: p.vendor }));
  if (S.is_shop === false) return rej('not a shop selling physical products'); if (S.regulated_goods) return rej('regulated goods'); if (S.medical_or_earnings_claims) return rej('medical or earnings claims on the page'); if (S.is_big_brand) return rej('big brand'); if (S.english === false) return rej('site not in English');
  const cards = !!S.sells_trading_cards || S.category === 'trading_cards' || c.segment === 'ecom-cards';
  if (S.other_brands_or_licensed && !cards) return rej('mainly other brands\' goods or licensed characters (not a card dealer)');
  const cc = cc0 || ccNorm(S.country) || ccNorm(c.hint_cc); c.country = cc; c.country_basis = ccNorm(X.meta?.country) ? 'Shopify shop record (meta.json)' : cc0 ? 'domain ending' : ccNorm(S.country) ? 'stated on the site' : cc ? 'the source' : 'unknown';
  if (!CC_OK.has(cc)) return rej('country ' + (cc || 'unknown') + ' outside US, CA, GB, AU, NZ, IE');
  if (!(X.products || []).length && (X.imgs || []).length < 6) return rej('no catalogue and too few photos on the homepage');
  c.owner = S.owner_name ? { name: S.owner_name, role: S.owner_role || undefined, source_url: c.url, basis: 'named in the site\'s own text' } : c.hint_owner ? { name: c.hint_owner, source_url: c.sources[0], basis: 'named by the source' } : null;
  c.cards_pre = cards;
  if (process.env.ECOM_REMOTE) { c.status = 'screened'; c.screened_at = now(); c.v = 2; writeCand(c); return c; } /* on a worker: mailq, the Ad Library check and the score are done on the box (finalize) */
  return finalize(c);
}
export async function finalize(c: any) { const dom = c.domain; const X = readCrawl(dom) || {}; const S = c.site || {}; const cc = c.country; const cards = !!c.cards_pre || !!c.cards;
  const rej = (why: string) => { c.status = 'rejected'; c.reject = why; c.qualified_at = now(); writeCand(c); return c; };
  { const sl = slugOf(c.url); if (existsSync(BIZ + '/' + sl + '/dossier.json')) { try { const d = JSON.parse(readFileSync(BIZ + '/' + sl + '/dossier.json', 'utf8')); if (!d.ecom) return rej('already has a dossier in RUNS/biz (' + sl + ')'); } catch {} } }
  if (!c.mailq) { const mq = await neverContacted(dom); c.mailq = mq; if (!mq.never) return rej('mailq sent @' + dom + ' exit ' + mq.code + ' (not 3): ' + mq.line); }
  // Meta ads: from the keyword reads (free, already made); a per-shop Ad Library check while the Keenable cap allows
  const pages = [...new Set((c.ads_seen || []).map((a: any) => a.page).filter(Boolean))] as string[];
  if (!c.ads && c.ads_seen?.length && spend() < KCAP && !kDry) { const L = new Ledger(); c.ads = await adCheck(L, dom, pages, cc === 'IE' ? 'IE' : cc, S.brand_name || X.meta?.name).catch(() => null); spend(L.cost); if (L.entries.some((e: any) => /Insufficient|credit|402/i.test(e.error || ''))) { kDry = true; log('Keenable out of credit: Ad Library checks stop; ads evidence from the keyword reads already made'); } if (c.ads && !c.ads.read_ok) c.ads = null; }
  if (!c.ads || (!c.ads.active && c.ads_seen?.length)) { const seenAds = c.ads_seen || []; c.ads = seenAds.length ? { read_ok: true, country: seenAds[0].cc, active: seenAds.length, video: null, static: seenAds.filter((a: any) => a.creative).length, oldest: seenAds.map((a: any) => a.started).filter(Boolean).sort()[0], newest: seenAds.map((a: any) => a.started).filter(Boolean).sort().pop(), note: 'counted from keyword reads of the Ad Library only (static creatives seen); video count not checked', page: pages[0], sample: seenAds.slice(0, 4).map((a: any) => ({ id: a.id, started: a.started, text: a.text?.slice(0, 140), source_url: 'https://www.facebook.com/ads/library/?id=' + a.id })) } : (c.ads || { read_ok: false, active: null, note: 'Meta Ad Library not checked for this shop' }); }
  let s = 40; const why: string[] = []; const A = c.ads;
  if (A.active > 0) { if (A.video === 0) { s += A.active >= 3 && A.active <= 40 ? 26 : A.active > 40 ? 12 : 18; why.push(A.active + ' active Meta ads, none video'); } else if (A.video == null) { s += 16; why.push(A.active + ' active Meta ads with static creative seen'); } else if (A.video <= 1 && A.active - A.video >= 2) { s += 16; why.push(A.active + ' active Meta ads, only ' + A.video + ' video'); } else if (A.video / A.active <= 0.4) { s += 8; why.push(A.active + ' active Meta ads, ' + A.video + ' video'); } else { s -= 6; why.push(A.active + ' active Meta ads, ' + A.video + ' already video'); }
    if (A.newest && Date.now() - Date.parse(A.newest) < 30 * 86400000) { s += 4; why.push('newest ad started ' + A.newest); } if (A.oldest) why.push('oldest running since ' + A.oldest); }
  else if (X.pixels?.meta) { s += 4; why.push('Meta pixel on the site' + (A.read_ok ? ', no active ads found' : '')); }
  const dl = c.hint_deadline || S.deadline || ''; if (dl) { s += 9; why.push('deadline: ' + String(dl).slice(0, 90)); c.deadline = dl; }
  if (c.hint_why) { s += 5; why.push(c.hint_why.slice(0, 120)); }
  if (c.owner) { s += 7; why.push('owner named: ' + c.owner.name); } if (S.one_person_or_small_team) s += 3;
  const e0 = c.emails[0]; if (e0 && !GENERIC.test(e0.email)) { s += 5; why.push('direct address ' + e0.email); } else if (e0 && /^(support|help|care|customer|service|cs)/.test(e0.email)) s -= 2;
  const n = c.products_count || 0; if (n >= 1 && n <= 12) { s += 8; why.push(n + ' products (few-product shop)'); } else if (n <= 60 && n > 12) { s += 4; why.push(n + ' products'); } else if (n > 400) { s -= 6; why.push(n + ' products (large catalogue)'); }
  const withImg = (X.products || []).filter((p: any) => p.images?.length).length; if (withImg >= 6) s += 6; else if (withImg < 3 && (X.imgs || []).length < 10) s -= 8;
  const price = Number((X.products || [])[0]?.price || 0); if (price >= 150) s += 7; else if (price >= 50) s += 4; else if (price > 0 && price < 12) s -= 3;
  if (cc === 'AU' || cc === 'NZ') { s += 6; why.push(cc + ': Friday working hours now'); } else if (cc === 'US' || cc === 'CA') s += 4; else if (cc === 'FI') { s -= 10; c.check_network = true; }
  if (S.hero_product) s += 3; if (S.dropship_signs) { c.dropship = true; why.push('dropshipping signs'); } if (S.sold_on_amazon || X.amazon_link) { c.amazon = true; why.push('also sells on Amazon'); } if (X.has_video === false) { s += 2; why.push('no video on the homepage'); }
  if (cards) { c.cards = true; why.push('card dealer: film shows the shop and its own photos, no licensed art animated'); }
  resegment(c);
  s += c.boost || 0; c.score = s; c.why = why; c.category = S.category || c.hint_category; c.status = 'qualified'; c.qualified_at = now(); c.v = 2; writeCand(c); return c;
}
export function resegment(c: any) { const ads = c.ads?.active > 0; c.segment0 ||= c.segment;
  if (c.cards) c.segment = 'ecom-cards'; else if (ads && c.ads.video !== null && c.ads.video / c.ads.active > 0.4 && c.deadline) c.segment = 'ecom-deadline'; else if (ads) c.segment = 'ecom-ads-static'; else if (c.deadline) c.segment = 'ecom-deadline'; else if (c.amazon || c.segment0 === 'ecom-amazon') c.segment = 'ecom-amazon'; else if (c.segment0 === 'ecom-social-pod') c.segment = 'ecom-social-pod'; else c.segment = 'ecom-dtc-small'; return c.segment; }
export async function classifyLoop(o: { conc?: number; until?: () => boolean } = {}) { const conc = o.conc || 24; const busy = new Set<string>();
  while (!(o.until && o.until())) { const cs = allCands().filter(c => c.status === 'crawled' && !busy.has(c.domain)).slice(0, 400); if (!cs.length) { await Bun.sleep(10000); continue; }
    await pool(cs, conc, async c => { await gate(); busy.add(c.domain); try { const cur = readCand(c.domain); if (!cur || cur.status !== 'crawled') return; const r = await classify(cur).catch(e => { cur.status = 'rejected'; cur.reject = 'classify error: ' + String(e).slice(0, 120); writeCand(cur); return cur; }); if (r.status !== 'crawled') log('classify ' + c.domain + ' -> ' + r.status + (r.status === 'qualified' ? ' ' + r.score + ' [' + r.segment + '] ' + (r.why || []).slice(0, 3).join('; ') : ': ' + r.reject)); } finally { busy.delete(c.domain); } }); } }

// ---- build with no Keenable calls: the dossier builder's Keenable requests are answered from the crawl record ----
const building = new Map<string, any>(); // host -> candidate being built
const SITE_PHOTO = 'site photo';
const dec = (s: string) => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&(apos|rsquo|lsquo);/g, "'").replace(/&ndash;/g, '\u2013').replace(/&nbsp;/g, ' ');
function shimPage(url: string, content: any) { let h = ''; try { h = reg(new URL(url).hostname); } catch {} const c = building.get(h); if (!c || !content?.schema?.properties?.one_liner_en) return { url, content: '', links: [] };
  const S = c.site || {}; const X = readCrawl(c.domain) || {};
  return { url, title: X.title, content: (X.text || '').slice(0, 4000), links: [], structured: { name: S.brand_name || c.shop?.name || X.site_name || '', one_liner_en: S.sells || X.desc || '', what_they_sell: (c.products || []).slice(0, 6).map((p: any) => p.name), headline_original: S.headline || '', tagline_original: '', tagline_en: '', street_address: '', postal_code: '', city: c.shop?.city || '', country: c.country, state: c.shop?.province || '', business_email: c.emails?.[0]?.email || '', founded_year: '', founder_or_owner_run: !!c.owner || !!S.one_person_or_small_team, staff_hint: '', is_chain_or_franchise: false, locations_count: 0, tone_words: [], language: 'en', owner_or_founder_name: c.owner?.name || '', owner_role: c.owner?.role || '', contact_emails: (c.emails || []).map((e: any) => e.email), products: (c.products || []).map((p: any) => ({ name: p.name, price: p.price ? String(p.price) : '', url: p.url || '' })), news_or_launch: c.deadline || S.offer_line || '' } }; }
let patched2 = false;
export function patchFetch2() { if (patched2) return; patched2 = true; patched = true; const orig = globalThis.fetch; const J = (o: any) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
  (globalThis as any).fetch = async (input: any, init?: any) => { const u = typeof input === 'string' ? input : input?.url || String(input);
    if (u.startsWith('https://api.keenable.ai/') && !(init?.headers?.['x-ecom-real'])) { const p = new URL(u).pathname; let body: any = {}; try { body = JSON.parse(init?.body || '{}'); } catch {}
      if (p === '/v1/fetch' && (body.urls || []).some((x: string) => /facebook\.com\/ads\/library/.test(x)) && !building.size) return orig(input, init); // the classifier's own Ad Library reads
      if (p === '/v1/fetch' && (body.urls || []).every((x: string) => /facebook\.com\/ads\/library/.test(x)) && (init as any)?.__real) return orig(input, init);
      if (p === '/v1/search') return J({ results: [] }); if (p.startsWith('/v1/time-machine')) return J({ versions: [], results: [] });
      if (p === '/v1/fetch') return J({ results: (body.urls || []).map((x: string) => shimPage(x, body.content)) }); return J({}); }
    if (/\/products\.json(\?|$)/.test(u)) { let h = ''; try { h = reg(new URL(u).hostname); } catch {} const c = building.get(h); const X = c ? readCrawl(c.domain) : null; if (c && X) { const ps = (X.products || []).filter((p: any) => p.title).map((p: any, i: number) => ({ title: dec(p.title), handle: p.handle || 'p' + i, product_type: p.type, variants: [{ price: p.price }], images: [...new Set((p.images || []) as string[])].map((s: string) => ({ src: dec(s) })) }));
        const withImg = ps.filter((p: any) => p.images.length).length; const extra = withImg < 6 ? (X.imgs || []).filter((s: string) => !/\b(\d{1,3})x(\d{1,3})\b|_(small|thumb|icon|pico|compact)\b|width=(\d{1,2}|[1-3]\d\d)\b/.test(s)).slice(0, 14) : [];
        for (let i = 0; i < extra.length; i += 2) ps.push({ title: SITE_PHOTO, handle: 'site-photo-' + i, product_type: '', variants: [{}], images: extra.slice(i, i + 2).map((s: string) => ({ src: dec(s) })) });
        if (ps.length) return J({ products: ps }); return new Response('', { status: 404 }); } }
    return orig(input, init); }; }
export async function buildOne2(c: any) {
  patchFetch2(); const { buildDossier } = await import('./dossier.ts'); const t0 = Date.now(); const cc = c.country; const X = readCrawl(c.domain) || {};
  const h = reg(new URL(c.url).hostname); building.set(h, c); building.set(c.domain, c); let d0: any;
  try { d0 = await buildDossier(c.url, { segment: SEGMAP[c.category] || c.category || 'online-shop', kind: 'smb', country: cc === 'AU' ? 'AU' : 'US', name: c.site?.brand_name || c.shop?.name || undefined, log: (s: string) => { if (/done |failed|error/i.test(s)) log('[' + c.domain + '] ' + s); } } as any); } finally { building.delete(h); building.delete(c.domain); }
  const slug = d0.slug; const f = BIZ + '/' + slug + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8'));
  const cur = c.shop?.currency || (X.platform !== 'shopify' && X.currency) || ({ US: 'USD', AU: 'AUD', CA: 'CAD', GB: 'GBP', NZ: 'NZD', IE: 'EUR', FI: 'EUR' } as any)[cc];
  d.products = (d.products || []).filter((p: any) => p.name !== SITE_PHOTO); for (const i of d.images || []) if (i.product === SITE_PHOTO) delete i.product;
  const byName = new Map((X.products || []).map((p: any) => [dec(p.title || ''), p]));
  for (const p of d.products) { p.name = dec(p.name); if (p.price && !/^[\d.,]+ ?(EUR|AUD|USD)?$/.test(String(p.price))) p.price = String(p.price); if (p.price) p.price = String(p.price).replace(/\s*(EUR|AUD|USD)$/, '') + ' ' + cur; if (X.platform !== 'shopify') { const xp: any = byName.get(p.name); if (xp?.url) p.url = xp.url; else if (/\/products\/(p\d+|site-photo)/.test(p.url || '')) delete p.url; delete p.shopify; } }
  const tz = tzOf(cc, c.shop?.province || c.state);
  d.category = c.category; d.product_segment = d.segment; d.segment = c.segment; d.country = cc; d.language = 'en';
  if (c.shop?.city) { d.city = c.shop.city; d.facts ||= {}; d.facts.locality = c.shop.city; d.facts.state = c.shop.province; d.facts.location_source = c.url + 'meta.json (Shopify shop record)'; } else { d.city = undefined; }
  d.facts ||= {}; d.facts.currency = cur; d.timezone = tz.tz; d.timezone_basis = tz.basis; delete d.lat; delete d.lon;
  const A = c.ads || {}; d.ads_active = A.active ?? null;
  d.ads = { ...A, checked_at: c.qualified_at, how: A.video != null ? 'Meta Ad Library, country ' + A.country + ': keyword reads for the page name and domain; video count from the media_type=video filter' : A.active ? 'Meta Ad Library keyword reads (country ' + A.country + '): ads with a static creative that link to this shop' : 'not checked' };
  d.own_ads = { running: A.active || 0, has_video_ads: A.video > 0, read_ok: !!A.read_ok, source_url: A.source_url || (A.sample?.[0]?.source_url) || null, ads: (A.sample || []).map((a: any) => ({ id: a.id, library_id: a.id, started: a.started, format: a.video ? 'video' : 'image', text: a.text, source_url: a.source_url })), note: A.note };
  if (d.signals?.why) d.signals.why = d.signals.why.filter((w: string) => !/Meta Ad Library|No ads running|Runs \d+ Meta ads/.test(w)); d.signals.no_video_ads = A.video === 0 ? true : A.video > 0 ? false : null;
  d.competitor_ads ||= []; d.reviews ||= []; d.history ||= [];
  d.deadline = c.deadline || null;
  const bits: string[] = [];
  if (A.active > 0) bits.push(A.active + ' active Meta ad' + (A.active > 1 ? 's' : '') + (A.video === 0 ? ', none video' : A.video > 0 ? ', ' + A.video + ' video' : ' with static creative seen') + (A.oldest ? ', oldest since ' + A.oldest : '') + ' (Ad Library ' + A.country + ')');
  if (c.deadline) bits.push('deadline: ' + String(c.deadline).slice(0, 100)); if (c.hint_why) bits.push(c.hint_why.slice(0, 140));
  if (c.products_count) bits.push(c.products_count + ' products' + (c.platform && c.platform !== 'other' ? ' on ' + c.platform : '')); if (c.owner) bits.push('owner named (' + c.owner.name + ')'); if (c.dropship) bits.push('dropshipping signs'); if (c.amazon) bits.push('also on Amazon'); if (X.pixels?.meta && !(A.active > 0)) bits.push('Meta pixel on the site');
  d.why_likely_buyer = (BUYER[c.segment] || c.segment) + ': ' + bits.join('; ');
  const e0 = c.emails[0]; d.contact = { email: e0.email, source_url: e0.source_url, found: (e0.via === 'source' ? 'given by ' : 'written on ') + e0.source_url, own_domain: e0.own_domain, emails: c.emails, owner_name: c.owner?.name || null, owner_role: c.owner?.role || null, owner_source_url: c.owner?.source_url || null, country: cc, timezone: tz.tz, verified_on_site: e0.via !== 'source' };
  if (c.owner) d.owner = { name: c.owner.name, role: c.owner.role, source_url: c.owner.source_url, basis: c.owner.basis }; else delete d.owner;
  if (cc === 'FI' || c.check_network) d.check_network = true;
  if (c.cards) d.ip_note = 'Card dealer: the film is about the shop, its packs, slabs and breaks, from its own photos only. Do not generate, redraw or animate licensed characters or card art; keep such photos as stills.';
  const hs = d.signals?.show || {}; const photos = (d.images || []).filter((i: any) => ['product', 'place'].includes(i.kind)); const usable = hs.usable_photos ?? photos.length;
  const reasons: string[] = []; if (usable < 4) reasons.push('only ' + usable + ' usable photos without people'); if (!(d.products || []).length) reasons.push('no products read'); if (!d.contact?.email) reasons.push('no e-mail'); if (hs.third_party_ip && !c.cards) reasons.push('third-party IP in photos or products');
  const shot = d.brand?.screenshots?.desktop ? BIZ + '/' + slug + '/' + d.brand.screenshots.desktop : ''; if (!shot || !existsSync(shot) || statSync(shot).size < 30000) reasons.push('site capture blank or met a bot check (not solved)');
  d.show = { ok: reasons.length === 0, reasons, usable_photos: usable, third_party_ip: !!hs.third_party_ip, card_dealer: !!c.cards, makes_own: hs.makes_own, rule: 'ecom list: 4 usable photos, no third-party IP unless a card dealer (then stills only), no regulated goods, no medical or earnings claims; the makers-only rule of the other lists does not apply to online sellers', at: now() };
  const hero = (d.products || []).find((p: any) => c.site?.hero_product && norm(p.name).includes(norm(c.site.hero_product).slice(0, 20))) || (d.products || []).find((p: any) => p.image) || (d.products || [])[0];
  d.hero = hero ? { name: hero.name, price: hero.price, url: hero.url, image: hero.image } : null;
  d.lines = { headline: c.site?.headline || null, offer: c.site?.offer_line || null, description: X.desc || null, source_url: d.url };
  d.keenable = { ...(d.keenable || {}), calls: d.keenable?.calls || 1, cost_usd: 0, note: 'built from a plain-fetch crawl; no Keenable calls except the Ad Library reads counted in ads' };
  d.ecom = { score: c.score, why: c.why, platform: c.platform, currency: cur, products_count: c.products_count, dropship_signs: !!c.dropship, sold_on_amazon: !!c.amazon, sources: c.sources, never_contacted: c.mailq, country_basis: c.country_basis, crawled_at: X.at, built_at: now(), build_seconds: Math.round((Date.now() - t0) / 1000), v: 2 };
  writeFileSync(f + '.tmp', JSON.stringify(d, null, 2)); renameSync(f + '.tmp', f);
  return d;
}
export async function buildLoop(o: { conc?: number; min?: number; until?: () => boolean } = {}) { const conc = o.conc || 10, min = o.min ?? 50; let cache: any[] = [], at = 0;
  process.env.GL_CAPTURE_DIR = E + '/cap/done'; process.env.GL_CAPTURE_ONLY_PRE = '1'; // no Chrome on the box: the capture was made on Fly (captureLoop)
  const back = (c: any) => existsSync(E + '/cap/done/' + slugOf(c.url) + '/capture.json') ? 'captured' : 'qualified';
  for (const c of allCands()) if (c.status === 'building') { c.status = back(c); writeCand(c); unlock('b-' + c.domain); } // one build loop runs at a time: anything left "building" is from a stopped run
  const next = () => { if (Date.now() - at > 20000 || !cache.length) { const all = allCands(); for (const c of all) if (c.status === 'building' && Date.now() - Date.parse(c.build_started || 0) > 12 * 60000) { c.status = back(c); writeCand(c); unlock('b-' + c.domain); } // left over from a stopped run
      cache = all.filter(c => c.status === 'captured' && c.v === 2 && c.score >= min).sort((a, b) => b.score - a.score); at = Date.now(); }
    while (cache.length) { const c = cache.shift(); if (!lock('b-' + c.domain)) continue; const cur = readCand(c.domain); if (!cur || cur.status !== 'captured') { unlock('b-' + c.domain); continue; } cur.status = 'building'; cur.build_started = now(); writeCand(cur); return cur; } return null; };
  await Promise.all(Array.from({ length: conc }, async (_, w) => { await Bun.sleep(w * 1500); while (!(o.until && o.until())) { await gate(); const c = next(); if (!c) { await Bun.sleep(8000); continue; } try {
    const d: any = await Promise.race([buildOne2(c), new Promise((_, rj) => setTimeout(() => rj(new Error('build timeout 6 min')), 360000))]); c.slug = d.slug; c.built_at = now();
    if (d.show.ok) { c.status = 'listed'; appendList(d.slug); appendFileSync(E + '/ready.jsonl', JSON.stringify({ at: now(), slug: d.slug, domain: c.domain, segment: c.segment, score: c.score, country: c.country, email: d.contact.email, ads_active: d.ads_active, why: d.why_likely_buyer }) + '\n'); log('LISTED ' + d.slug + ' [' + c.segment + '] ' + c.score + ' ' + d.why_likely_buyer.slice(0, 150)); }
    else { c.status = 'built-not-listed'; c.reject = d.show.reasons.join('; '); log('built, not listed ' + d.slug + ': ' + c.reject); }
  } catch (e: any) { c.status = 'failed'; c.reject = 'build error: ' + String(e?.message || e).slice(0, 200); log('FAILED ' + c.domain + ' ' + c.reject); } finally { writeCand(c); unlock('b-' + c.domain); } } })); }

// ---- ECOM.md: counts per segment, the ranking and why, sources that worked (all counted live from the candidate files) ----
export function writeMd(notes: string[] = []) {
  const cs = allCands(); const by = (f: (c: any) => string, xs = cs) => { const m: Record<string, number> = {}; for (const c of xs) { const k = f(c); m[k] = (m[k] || 0) + 1; } return m; };
  const listed = cs.filter(c => c.status === 'listed'); const st = by(c => c.status);
  const fam = (c: any) => { const s = String(c.sources?.[0] || '?'); if (s.startsWith('adlib:')) return 'Meta Ad Library keyword reads, ' + s.split(':')[1]; if (/^https?:/.test(s)) { try { return new URL(s).hostname.replace(/^www\./, ''); } catch { return 'url'; } } return s.split(':')[0].slice(0, 40); };
  const F: Record<string, any> = {}; for (const c of cs) { const x = (F[fam(c)] ||= { n: 0, done: 0, q: 0, l: 0 }); x.n++; if (!['new', 'crawling', 'crawled'].includes(c.status)) x.done++; if (['qualified', 'building', 'listed', 'built-not-listed', 'failed'].includes(c.status)) x.q++; if (c.status === 'listed') x.l++; }
  const times = listed.map(c => Date.parse(c.built_at)).filter(Boolean).sort(); const nowT = Date.now(); const lastH = times.filter(t => t > nowT - 3600000).length; const first = times[0];
  const rej = by(c => String(c.reject || '?').replace(/\(.*$/, '').replace(/@\S+/, '@x').replace(/country \S+/, 'country X').replace(/exit \d+.*$/, 'exit not 3 (already contacted)').replace(/only \d+ usable/, 'only N usable').trim().slice(0, 70), cs.filter(c => ['rejected', 'built-not-listed', 'failed'].includes(c.status)));
  const L: string[] = ['# E-commerce sellers for the night film factory', '', 'Updated ' + now().slice(0, 16).replace('T', ' ') + ' UTC by hunter/ecom-cli.ts md. Every number here is counted from the candidate files in RUNS/hunter/ecom/cand at that minute.', '',
    '## Now', '', '- Listed in ecom.txt (dossier ready, direct e-mail, never contacted): **' + listed.length + '**' + (first ? ' (first at ' + new Date(first).toISOString().slice(11, 16) + ' UTC, ' + lastH + ' in the last 60 minutes)' : ''),
    '- Candidates found: ' + cs.length + '. Waiting for crawl: ' + ((st.new || 0) + (st.crawling || 0)) + ', crawled and waiting for screening: ' + (st.crawled || 0) + ', screened in and waiting for a dossier: ' + ((st.qualified || 0) + (st.building || 0)) + ', rejected: ' + (st.rejected || 0) + ', built but not listed: ' + (st['built-not-listed'] || 0) + ', build failed: ' + (st.failed || 0) + '.',
    ...notes.map(n => '- ' + n), '',
    '## Listed per segment', '', '| segment | listed | with active Meta ads | of those no video ad | deadline stated | owner named | AU/NZ | US/CA | GB/IE | median score |', '|---|---|---|---|---|---|---|---|---|---|',
    ...SEGS.map(s => { const xs = listed.filter(c => c.segment === s); const sc = xs.map(c => c.score).sort((a, b) => a - b); const n = (f: (c: any) => boolean) => xs.filter(f).length; return '| ' + s + ' | ' + xs.length + ' | ' + n(c => c.ads?.active > 0) + ' | ' + n(c => c.ads?.active > 0 && c.ads?.video === 0) + ' | ' + n(c => !!c.deadline) + ' | ' + n(c => !!c.owner) + ' | ' + n(c => ['AU', 'NZ'].includes(c.country)) + ' | ' + n(c => ['US', 'CA'].includes(c.country)) + ' | ' + n(c => ['GB', 'IE'].includes(c.country)) + ' | ' + (sc[Math.floor(sc.length / 2)] ?? '') + ' |'; }), '',
    '## Ranking used, and why', '',
    'ecom.txt is in build order, and the builder always takes the highest-scoring screened shop next, so the best known at each minute comes first. The score of every listed shop is in its dossier (ecom.score, ecom.why) and in RUNS/hunter/ecom/ready.jsonl.', '',
    '1. **Paying for Meta ads now, static creative only** (3 to 40 active ads, none or one video). They already spend on ads every day and have no video: a finished ad is worth more to them than to anyone else. Counted per shop in the Meta Ad Library (active ads for the page; video ads from Meta\'s own media_type=video filter) while the Keenable credit lasted; after that only what the keyword reads already showed (marked "static creative seen", video count null, never 0).',
    '2. **A dated deadline on their own page** (Christmas order or dispatch cut-off, pre-order close, launch): the film is useful only this week, so the 48 h price fits. The deadline line is quoted in the dossier (deadline).',
    '3. **Few products, clean catalogue photos, price over 50**: one sale pays for the film; one hero product makes a better ad.',
    '4. **Named owner and a direct address** (not support@): the person who decides reads it.',
    '5. **Awake now**: AU and NZ (Friday working day during the whole night) before US and CA (Thursday evening), GB and IE from 07:00 UTC.',
    '6. Card dealers are in (segment ecom-cards) with ip_note: the film shows the shop, its packs, slabs and breaks from its own photos, licensed art stays a still.',
    '7. Dropshipping signs and "also on Amazon" are recorded (ecom.dropship_signs, ecom.sold_on_amazon) but neither raises nor lowers the score: no evidence yet that they buy more or less.', '',
    'Out, each checked on the shop\'s own pages: no public e-mail of its own; already contacted (mailq sent @domain --since all, exit not 3); a dossier from another list; big brand; marketplace or not a shop; medicines, CBD, vapes, alcohol, weapons, gambling, adult; medical or earnings claims; mainly other brands or licensed characters (unless a card dealer); not in English; outside US, CA, GB, AU, NZ, IE. Finnish sellers would carry check_network: true (score -10).', '',
    'Gate for the list (dossier field show, read by pipeline/night.ts before signals.show): at least 4 usable photos without people, products read, e-mail present, live site capture not blank and not a bot-check page, no third-party IP unless a card dealer. The makers-only rule of the other lists is not applied to online sellers.', '',
    '## Sources that worked', '', '| source | candidates | screened so far | screened in | listed |', '|---|---|---|---|---|',
    ...Object.entries(F).sort((a: any, b: any) => b[1].l - a[1].l || b[1].q - a[1].q || b[1].n - a[1].n).slice(0, 45).map(([k, v]: any) => '| ' + k + ' | ' + v.n + ' | ' + v.done + ' | ' + v.q + ' | ' + v.l + ' |'), '',
    '## Why shops were left out', '', ...Object.entries(rej).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => '- ' + v + ': ' + k), '',
    '## How it runs', '',
    '- Sources: Meta Ad Library keyword reads per country (hunter/ecom-cli.ts harvest) and 16 research agents reading public directories, lists, marketplaces and threads; each writes TSV files to RUNS/hunter/ecom/inbox.',
    '- Crawl: plain fetch from Fly machines (drun), 150 shops a shard, 12 shards at once: homepage, contact, about and policy pages, Shopify meta.json and products.json or the WooCommerce Store API. From the box IP Shopify answers these JSON reads with a bot check (403); it is not solved, the crawl runs from Fly instead.',
    '- Screening: one Fable 5.2 low-effort call per shop on the Claude gateway, from the crawled text only; owner name, deadline and offer lines are kept only when the exact words are in the crawled text.',
    '- Dossier: hunter/lib/dossier.ts unchanged (live Chrome capture, photos, brand, vision check), fed from the crawl record instead of Keenable (0 Keenable calls per dossier). A shop whose capture is a bot-check page is not listed.',
    '- Nobody was contacted. Files: candidates RUNS/hunter/ecom/cand, crawl records RUNS/hunter/ecom/crawlrec, log RUNS/hunter/ecom/ecom.log, listed RUNS/hunter/ecom/ready.jsonl.', ''];
  writeFileSync(NIGHT + '/ECOM.md', L.join('\n')); return { listed: listed.length, lastH, status: st };
}

export async function fixup() { let re = 0, seg = 0, dl = 0;
  for (const c of allCands()) { if (c.v !== 2) continue;
    if (c.status === 'qualified' && c.site?.deadline && !c.site?.deadline_date) { c.status = 'crawled'; delete c.ads_checked; writeCand(c); re++; continue; }
    if (c.status === 'qualified') { const s0 = c.segment; resegment(c); if (c.segment !== s0) { writeCand(c); seg++; } continue; }
    if (c.status !== 'listed' || !c.slug) continue; const f = BIZ + '/' + c.slug + '/dossier.json'; let d: any; try { d = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; } let ch = false;
    if (c.site?.deadline && !c.site?.deadline_date && !c.hint_deadline) { const r = await llmJson('Today is ' + now().slice(0, 10) + '. A shop page states this deadline: "' + c.site.deadline + '". Answer JSON {"date":"YYYY-MM-DD"} with the date it means, or {"date":""} if it gives no day and month, is already past, or is more than 60 days ahead.', 500); const t = Date.parse(r?.date || '');
      if (t >= Date.now() - 86400000 && t <= Date.now() + 61 * 86400000) c.site.deadline_date = r.date; else { c.site.deadline_dropped = c.site.deadline; c.site.deadline = ''; c.deadline = null; d.deadline = null; d.why_likely_buyer = String(d.why_likely_buyer).replace(/deadline: [^;]*(; )?/, ''); c.score -= 9; if (d.ecom) d.ecom.score = c.score; dl++; } ch = true; }
    const s0 = c.segment; resegment(c); if (c.segment !== s0) { d.segment = c.segment; d.why_likely_buyer = (BUYER[c.segment] || c.segment) + ':' + String(d.why_likely_buyer).split(':').slice(1).join(':'); seg++; ch = true; }
    if (!d.timezone) { const tz = tzOf(c.country, c.shop?.province || c.state); d.timezone = tz.tz; d.timezone_basis = tz.basis; if (d.contact) d.contact.timezone = tz.tz; ch = true; }
    if (ch) { writeCand(c); writeFileSync(f + '.tmp', JSON.stringify(d, null, 2)); renameSync(f + '.tmp', f); } }
  return { requeued_for_deadline_check: re, resegmented: seg, deadlines_dropped: dl }; }

// =====================================================================================================================
// v3 (4 Dec 01:25 EET, box load): no Chrome on the box. The site capture runs on Fly machines through drun (hunter/precapture.ts, made by the night lane);
// dossier.ts takes it from GL_CAPTURE_DIR. Every on-box worker waits for load1 < 60 before it starts a job.
// status: qualified -> capturing -> captured -> building -> listed | built-not-listed | failed
// =====================================================================================================================
export const CAPD = ensure(E + '/cap/done');
export async function gate(max0 = 78) { for (let i = 0; ; i++) { let l = 0, max = max0; try { max = Number(readFileSync(E + '/gate.txt', 'utf8')) || max0; } catch {} /* coordinator 23:38 UTC: browser-free workers run at load1 < 78 (number in RUNS/hunter/ecom/gate.txt) */ try { l = Number(readFileSync('/proc/loadavg', 'utf8').split(' ')[0]); } catch {} if (l < max) return; if (i % 30 === 0) log('waiting: box load1 ' + l + ' >= ' + max); await Bun.sleep(4000 + Math.random() * 6000); } }
export async function captureLoop(o: { batch?: number; par?: number; conc?: number; min?: number; ahead?: number; until?: () => boolean } = {}) {
  const size = o.batch || 30, par = o.par || 16, conc = o.conc || 6, min = o.min ?? 50, ahead = o.ahead || 900; let running = 0, seq = 0;
  for (const c of allCands()) if (c.status === 'capturing') { c.status = 'qualified'; writeCand(c); }
  const run = async (cs: any[]) => { running++; const id = Date.now().toString(36) + '-' + (seq++); const B = ensure(E + '/cap/b-' + id); const H0 = import.meta.dir + '/..';
    try {
      cpSync(import.meta.dir, B + '/lib', { recursive: true }); for (const f of ['precapture.ts', 'package.json', 'bun.lock', 'tsconfig.json']) copyFileSync(H0 + '/' + f, B + '/' + f);
      writeFileSync(B + '/list.tsv', cs.map(c => [c.url, 'online-shop', '', c.country === 'AU' ? 'AU' : 'US', slugOf(c.url), ''].join('\t')).join('\n') + '\n');
      writeFileSync(B + '/cap-run.sh', 'CH=$(find $HOME/.cache/ms-playwright -maxdepth 3 -type f \\( -name chrome-headless-shell -o -name headless_shell \\) 2>/dev/null | head -1)\n[ -z "$CH" ] && CH=$(command -v google-chrome || command -v chromium)\necho "chrome: $CH"\nGL_CHROME="$CH" GL_RUNS=/tmp/runs timeout 1500 bun precapture.ts list.tsv out ' + conc + '\n');
      await gate(); const r = await sh(['timeout', '2400', 'drun', '--timeout', '32', '--setup', 'bun install --no-frozen-lockfile >/dev/null 2>&1 || true', '--', 'sh', 'cap-run.sh'], { cwd: B });
      let ok = 0, bad = 0;
      for (const c of cs) { const slug = slugOf(c.url); const src = B + '/out/' + slug; let good = false, err = '';
        try { const j = JSON.parse(readFileSync(src + '/capture.json', 'utf8')); good = !!j.site && !j.site.error && !!j.site.shots?.desktop; err = String(j.error || j.site?.error || '').slice(0, 140); } catch { err = 'no capture came back'; }
        const cur = readCand(c.domain); if (!cur || cur.status !== 'capturing') continue;
        if (good) { rmSync(CAPD + '/' + slug, { recursive: true, force: true }); renameSync(src, CAPD + '/' + slug); cur.status = 'captured'; cur.captured_at = now(); ok++; }
        else { cur.cap_tries = (cur.cap_tries || 0) + 1; bad++; if (cur.cap_tries >= 2) { cur.status = 'failed'; cur.reject = 'site capture off the box failed twice: ' + err; } else cur.status = 'qualified'; }
        writeCand(cur); }
      log('capture batch ' + id + ': ' + ok + ' ok, ' + bad + ' failed of ' + cs.length + ' (drun exit ' + r.code + ')' + (ok ? '' : ' ' + r.out.slice(-240).replace(/\n/g, ' ')));
    } catch (e) { log('capture batch error ' + String(e).slice(0, 200)); for (const c of cs) { const cur = readCand(c.domain); if (cur && cur.status === 'capturing') { cur.status = 'qualified'; writeCand(cur); } } }
    finally { rmSync(B, { recursive: true, force: true }); running--; } };
  let idle = 0;
  while (!(o.until && o.until())) { const all = allCands(); const waiting = all.filter(c => c.status === 'captured' || c.status === 'capturing').length;
    const pend = all.filter(c => c.status === 'qualified' && c.v === 2 && c.score >= min).sort((a, b) => b.score - a.score);
    while (running < par && waiting + 0 < ahead && pend.length >= (idle >= 3 ? 1 : size)) { const batch = pend.splice(0, size); for (const c of batch) { c.status = 'capturing'; writeCand(c); } run(batch); idle = 0; await Bun.sleep(1500); if (running * size + waiting >= ahead) break; }
    idle++; await Bun.sleep(12000); }
}

// =====================================================================================================================
// v4 (4 Dec 23:45 UTC): the dossier build itself runs on Boat sandboxes (hunter/ecom-remote.sh makes them). The box only sends the inputs
// (candidate file, crawl record, Fly capture), starts "ecom-cli.ts build-set" there over ssh, and brings RUNS/biz/<slug> and the result lines home.
// =====================================================================================================================
export async function buildSet(doms: string[], conc: number, outFile: string) { /* runs ON THE WORKER */
  process.env.GL_CAPTURE_DIR = E + '/cap/done'; process.env.GL_CAPTURE_ONLY_PRE = '1';
  const rows = await pool(doms, conc, async dom => { const c = readCand(dom); if (!c) return { domain: dom, status: 'failed', reject: 'candidate file did not arrive on the worker' }; const t0 = Date.now();
    try { const d: any = await Promise.race([buildOne2(c), new Promise((_, rj) => setTimeout(() => rj(new Error('build timeout 5 min')), 300000))]);
      return { domain: dom, status: d.show.ok ? 'listed' : 'built-not-listed', slug: d.slug, reject: d.show.ok ? null : d.show.reasons.join('; '), secs: Math.round((Date.now() - t0) / 1000), email: d.contact?.email, ads_active: d.ads_active, why: d.why_likely_buyer };
    } catch (e: any) { return { domain: dom, status: 'failed', reject: 'build error: ' + String(e?.message || e).slice(0, 200), secs: Math.round((Date.now() - t0) / 1000) }; } });
  writeFileSync(outFile, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); return rows.length; }

export async function remoteLoop(o: { workers: string[]; batch?: number; streams?: number; min?: number; until?: () => boolean }) { /* runs on the box: no build work here */
  const RD = E + '/remote', CFG = RD + '/ssh_config', WR = '/bulk3/runs/arctichack', WE = WR + '/hunter/ecom', WH = '/home/ubuntu/work/arctichack/hunter'; const B = o.batch || 16, streams = o.streams || 2, min = o.min ?? 50; ensure(RD + '/jobs');
  const back = (c: any) => existsSync(CAPD + '/' + slugOf(c.url) + '/capture.json') ? 'captured' : 'qualified';
  for (const c of allCands()) if (c.status === 'building') { c.status = back(c); writeCand(c); unlock('b-' + c.domain); }
  let cache: any[] = [], at = 0, seq = 0;
  const take = (n: number) => { if (Date.now() - at > 20000 || cache.length < n) { const all = allCands(); for (const c of all) if (c.status === 'building' && Date.now() - Date.parse(c.build_started || 0) > 20 * 60000) { c.status = back(c); writeCand(c); unlock('b-' + c.domain); }
      cache = all.filter(c => c.status === 'captured' && c.v === 2 && c.score >= min).sort((a, b) => b.score - a.score); at = Date.now(); }
    const out: any[] = []; while (cache.length && out.length < n) { const c = cache.shift(); if (!lock('b-' + c.domain)) continue; const cur = readCand(c.domain); if (!cur || cur.status !== 'captured') { unlock('b-' + c.domain); continue; } cur.status = 'building'; cur.build_started = now(); writeCand(cur); out.push(cur); } return out; };
  const bash = (cmd: string) => sh(['bash', '-c', cmd]);
  const tunnelOk = async (w: string) => { const r = await sh(['bash', import.meta.dir + '/../ecom-remote.sh', 'tunnel', w]); return /^(200|401|403|404)\b/.test(r.out.trim()) ? r.out.trim() : ''; };
  const lastSync: Record<string, number> = {};
  const stream = async (w: string, k: number) => { const host = 'ecw-' + w; await Bun.sleep(k * 7000);
    while (!(o.until && o.until())) {
      if (!existsSync(RD + '/workers/' + w + '.ready')) { await Bun.sleep(15000); continue; }
      if (k === 0 || !lastSync[w]) { const t = await tunnelOk(w); if (!t) { log('worker ' + w + ': no tunnel to the Claude gateway, trying again'); await Bun.sleep(15000); continue; }
        if (Date.now() - (lastSync[w] || 0) > 5 * 60000) { await sh(['bash', import.meta.dir + '/../ecom-remote.sh', 'sync', w]); lastSync[w] = Date.now(); } }
      const cs = take(B); if (!cs.length) { await Bun.sleep(10000); continue; }
      const id = Date.now().toString(36) + '-' + w + '-' + (seq++); const listF = RD + '/jobs/' + id + '.files'; const t0 = Date.now();
      const giveBack = (why: string) => { for (const c of cs) { const cur = readCand(c.domain); if (cur && cur.status === 'building') { cur.remote_tries = (cur.remote_tries || 0) + 1; if (cur.remote_tries >= 3) { cur.status = 'failed'; cur.reject = 'worker run failed 3 times: ' + why; } else cur.status = back(cur); writeCand(cur); } unlock('b-' + c.domain); } };
      try {
        writeFileSync(listF, cs.flatMap(c => ['cand/' + c.domain.replace(/[^a-z0-9.-]/g, '_') + '.json', 'crawlrec/' + c.domain.replace(/[^a-z0-9.-]/g, '_') + '.json', 'cap/done/' + slugOf(c.url)]).join('\n') + '\n');
        const up = await bash('tar -C ' + E + ' -cf - -T ' + listF + ' | ssh -F ' + CFG + ' ' + host + ' "tar -C ' + WE + ' -xf -"'); if (up.code !== 0) { giveBack('send failed'); log('worker ' + w + ' job ' + id + ': send failed ' + up.out.slice(-200).replace(/\n/g, ' ')); await Bun.sleep(10000); continue; }
        const outF = WE + '/out/' + id + '.jsonl';
        const run = await sh(['ssh', '-F', CFG, host, 'cd ' + WH + ' && KEENABLE_API_KEY=none timeout 1200 bun ecom-cli.ts build-set ' + cs.map(c => c.domain).join(',') + ' --conc ' + B + ' --out ' + outF + ' > ' + WE + '/out/' + id + '.log 2>&1; cat ' + outF]);
        const rows = run.out.split('\n').filter(l => l.startsWith('{')).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) as any[];
        if (!rows.length) { const lg = await sh(['ssh', '-F', CFG, host, 'tail -c 400 ' + WE + '/out/' + id + '.log']); giveBack('no result lines'); log('worker ' + w + ' job ' + id + ': no result lines: ' + lg.out.slice(-300).replace(/\n/g, ' ')); await Bun.sleep(10000); continue; }
        const slugs = rows.filter(r => r.slug && /^[a-z0-9._-]+$/.test(r.slug)).map(r => r.slug as string);
        const keep = slugs.filter(s => { try { const f = BIZ + '/' + s + '/dossier.json'; return !existsSync(f) || !!JSON.parse(readFileSync(f, 'utf8')).ecom; } catch { return true; } }); /* never write over another list's dossier */
        let pulled = true; if (keep.length) { const dn = await bash('ssh -F ' + CFG + ' ' + host + ' "tar -C ' + WR + '/biz -cf - ' + keep.join(' ') + '" | tar -C ' + BIZ + ' -xf -'); pulled = dn.code === 0; if (!pulled) log('worker ' + w + ' job ' + id + ': fetch failed ' + dn.out.slice(-200).replace(/\n/g, ' ')); }
        let listed = 0, notl = 0, failed = 0;
        for (const r of rows) { const cur = readCand(r.domain); if (!cur) continue; const have = r.slug && keep.includes(r.slug) && pulled && existsSync(BIZ + '/' + r.slug + '/dossier.json');
          if (r.status !== 'failed' && !have) { cur.status = 'failed'; cur.reject = keep.includes(r.slug) ? 'dossier did not come back from the worker' : 'slug ' + r.slug + ' already belongs to another list\'s dossier'; failed++; }
          else { cur.status = r.status; cur.slug = r.slug; cur.reject = r.reject || undefined; cur.built_at = now(); cur.built_on = w; cur.build_seconds = r.secs;
            if (r.status === 'listed') { appendList(r.slug); appendFileSync(E + '/ready.jsonl', JSON.stringify({ at: now(), slug: r.slug, domain: cur.domain, segment: cur.segment, score: cur.score, country: cur.country, email: r.email, ads_active: r.ads_active, why: r.why }) + '\n'); listed++; } else if (r.status === 'failed') failed++; else notl++; }
          writeCand(cur); unlock('b-' + cur.domain); if (cur.status !== 'failed') rmSync(CAPD + '/' + slugOf(cur.url), { recursive: true, force: true }); }
        for (const c of cs) if (!rows.some(r => r.domain === c.domain)) { const cur = readCand(c.domain); if (cur && cur.status === 'building') { cur.status = back(cur); writeCand(cur); } unlock('b-' + c.domain); }
        log('worker ' + w + ' job ' + id + ': ' + listed + ' LISTED, ' + notl + ' not listed, ' + failed + ' failed of ' + cs.length + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s');
        sh(['ssh', '-F', CFG, host, 'cd ' + WR + ' && rm -rf ' + slugs.map(s => 'biz/' + s).join(' ') + ' ' + cs.map(c => 'hunter/ecom/cap/done/' + slugOf(c.url)).join(' ')]).catch(() => {});
      } catch (e) { giveBack(String(e).slice(0, 100)); log('worker ' + w + ' job ' + id + ' error ' + String(e).slice(0, 200)); await Bun.sleep(10000); }
      finally { try { rmSync(listF, { force: true }); } catch {} } } };
  await Promise.all(o.workers.flatMap(w => Array.from({ length: streams }, (_, k) => stream(w, k)))); }

// ---- screening on the workers too (4 Dec 23:55 UTC): the LLM part of classify() runs there; mailq, the Ad Library check and the score stay on the box (finalize) ----
export async function classifySet(listFile: string, conc: number, outFile: string) { /* runs ON THE WORKER, ECOM_REMOTE=1 */
  const doms = readFileSync(listFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean); writeFileSync(outFile, '');
  await pool(doms, conc, async dom => { const c = readCand(dom); if (!c) return; c.status = 'crawled'; let r: any; try { r = await classify(c); } catch (e) { r = c; r.status = 'rejected'; r.reject = 'classify error: ' + String(e).slice(0, 120); } appendFileSync(outFile, JSON.stringify(r) + '\n'); }); return doms.length; }
export async function remoteClassifyLoop(o: { workers: string[]; batch?: number; conc?: number; until?: () => boolean }) { /* on the box: dispatch and finalize only */
  const RD = E + '/remote', CFG = RD + '/ssh_config', WE = '/bulk3/runs/arctichack/hunter/ecom', WH = '/home/ubuntu/work/arctichack/hunter'; const B = o.batch || 200, conc = o.conc || 32; ensure(E + '/out'); let seq = 0;
  for (const c of allCands()) if (c.status === 'screening') { c.status = 'crawled'; writeCand(c); }
  let cache: any[] = [], at = 0; const fn = (d: string) => d.replace(/[^a-z0-9.-]/g, '_');
  const take = (n: number) => { if (Date.now() - at > 30000 || cache.length < n) { cache = allCands().filter(c => c.status === 'crawled'); at = Date.now(); } const out: any[] = []; while (cache.length && out.length < n) { const c = cache.shift(); const cur = readCand(c.domain); if (!cur || cur.status !== 'crawled') continue; cur.status = 'screening'; writeCand(cur); out.push(cur); } return out; };
  const stream = async (w: string, k: number) => { const host = 'ecw-' + w; await Bun.sleep(k * 5000);
    while (!(o.until && o.until())) { if (!existsSync(RD + '/workers/' + w + '.ready')) { await Bun.sleep(15000); continue; }
      const cs = take(B); if (!cs.length) { await Bun.sleep(12000); continue; } const id = 'c' + Date.now().toString(36) + '-' + w + '-' + (seq++); const t0 = Date.now();
      const giveBack = () => { for (const c of cs) { const cur = readCand(c.domain); if (cur && cur.status === 'screening') { cur.status = 'crawled'; writeCand(cur); } } };
      try { writeFileSync(E + '/out/' + id + '.doms', cs.map(c => c.domain).join('\n') + '\n'); const listF = E + '/out/' + id + '.files';
        writeFileSync(listF, ['out/' + id + '.doms', ...cs.flatMap(c => ['cand/' + fn(c.domain) + '.json', 'crawlrec/' + fn(c.domain) + '.json'])].join('\n') + '\n');
        const up = await sh(['bash', '-c', 'tar -C ' + E + ' -cf - -T ' + listF + ' | ssh -F ' + CFG + ' ' + host + ' "tar -C ' + WE + ' -xf -"']); if (up.code !== 0) { giveBack(); log('screen ' + id + ': send failed ' + up.out.slice(-160).replace(/\n/g, ' ')); await Bun.sleep(15000); continue; }
        const outF = WE + '/out/' + id + '.jsonl';
        const run = await sh(['ssh', '-F', CFG, host, 'cd ' + WH + ' && ECOM_REMOTE=1 KEENABLE_API_KEY=none timeout 1500 bun ecom-cli.ts classify-set ' + WE + '/out/' + id + '.doms --conc ' + conc + ' --out ' + outF + ' > ' + WE + '/out/' + id + '.log 2>&1; cat ' + outF + '; rm -f ' + outF + ' ' + WE + '/out/' + id + '.doms ' + cs.map(c => WE + '/crawlrec/' + fn(c.domain) + '.json').join(' ')]);
        const rows = run.out.split('\n').filter(l => l.startsWith('{')).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) as any[];
        let q = 0, rj = 0; const got = new Set<string>();
        await pool(rows, 4, async r => { got.add(r.domain); const cur = readCand(r.domain); if (!cur || cur.status !== 'screening') return; if (r.status === 'screened') { const f = await finalize(r).catch(e => { r.status = 'rejected'; r.reject = 'finalize error: ' + String(e).slice(0, 100); writeCand(r); return r; }); if (f.status === 'qualified') q++; else rj++; } else if (r.status === 'rejected') { writeCand(r); rj++; } else { r.status = 'crawled'; writeCand(r); } });
        for (const c of cs) if (!got.has(c.domain)) { const cur = readCand(c.domain); if (cur && cur.status === 'screening') { cur.status = 'crawled'; cur.llm_tries = (cur.llm_tries || 0) + 1; if (cur.llm_tries >= 3) { cur.status = 'rejected'; cur.reject = 'screening gave no answer 3 times'; } writeCand(cur); } }
        log('screen ' + id + ': ' + q + ' qualified, ' + rj + ' rejected of ' + cs.length + ' (' + rows.length + ' answers) in ' + Math.round((Date.now() - t0) / 1000) + ' s');
        if (!rows.length) await Bun.sleep(20000);
      } catch (e) { giveBack(); log('screen ' + id + ' error ' + String(e).slice(0, 200)); await Bun.sleep(15000); } finally { try { rmSync(E + '/out/' + id + '.doms', { force: true }); rmSync(E + '/out/' + id + '.files', { force: true }); } catch {} } } };
  await Promise.all(o.workers.map((w, k) => stream(w, k))); }
