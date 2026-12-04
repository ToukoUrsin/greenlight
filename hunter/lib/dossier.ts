// Build one business dossier: RUNS/biz/<slug>/dossier.json + assets/. Every claim is an Evidence with a source URL.
import { Ledger, search, fetchPages, tmVersions, tmFetch, kstat } from './keenable.ts';
import { captureSite, collectPageImages, phoneShots, type SiteCapture } from './site.ts';
import { claude, parseJson, imageBlock, OPUS, HAIKU } from './llm.ts';
import { RUNS, now, slugOf, host, ensure, pool, sh, initialName, norm, daysSince, ccOf, usArea, inArea, areaOk, streetOk, nominatim, areaOf, auArea, inferCC, geocodeAU, poolSfx, plainPage, CUR, LOCALE, type CC } from './util.ts';
import { existsSync, readdirSync, renameSync, rmSync, writeFileSync, readFileSync, copyFileSync, cpSync } from 'fs';
// Site capture made off the box (hunter/precapture.ts on Fly): GL_CAPTURE_DIR/<slug>/{capture.json, assets/*}. No Chrome runs on the box then.
const PRE = new Map<string, any[]>();
function preCapture(url: string, assets: string): SiteCapture | null {
  const d = process.env.GL_CAPTURE_DIR ? process.env.GL_CAPTURE_DIR + '/' + slugOf(url) : ''; if (!d || !existsSync(d + '/capture.json')) return null;
  try { const c = JSON.parse(readFileSync(d + '/capture.json', 'utf8')); if (!c.site || c.site.error || !c.site.shots?.desktop) return null; if (existsSync(d + '/assets')) cpSync(d + '/assets', assets, { recursive: true }); PRE.set(assets, c.more || []); return c.site; } catch { return null; }
}
import { createHash } from 'crypto';

type Via = 'keenable-search' | 'keenable-fetch' | 'keenable-time-machine' | 'keenable-select' | 'keenable-monitor';
export interface Opts { segment?: string; kind?: 'smb' | 'tech'; city?: string; name?: string; slug?: string; country?: string; skipImages?: boolean; fast?: boolean; noRefresh?: boolean; log?: (s: string) => void }

const SEG_FI: Record<string, string[]> = {
  'coffee-roastery': ['kahvipaahtimo', 'coffee roastery'], bakery: ['leipomo', 'bakery'], ceramics: ['keramiikka', 'ceramics'], 'craft-brewery': ['pienpanimo', 'craft beer'],
  sauna: ['sauna', 'sauna'], skincare: ['luonnonkosmetiikka', 'skincare'], florist: ['kukkakauppa', 'florist'], 'bike-shop': ['polkupyörä', 'bike shop'], chocolate: ['suklaa', 'chocolate'],
  jewellery: ['koru', 'jewellery'], design: ['design', 'design'], 'tech-launch': ['', 'developer tool'], distillery: ['tislaamo', 'gin'], restaurant: ['ravintola', 'restaurant'], fashion: ['vaatemerkki', 'clothing'], candles: ['kynttilä', 'candles'], tea: ['tee', 'tea'], icecream: ['jäätelö', 'ice cream'],
};
const NOT_REVIEW_HOSTS = /(^|\.)(facebook\.com|instagram\.com|linkedin\.com|wolt\.com|foodora\.fi|youtube\.com|tiktok\.com|pinterest\.|finder\.fi|asiakastieto\.fi|kauppalehti\.fi\/yritykset|fonecta\.fi|eniro\.fi|ytj\.fi|proff\.fi)$/;

export async function buildDossier(url: string, o: Opts = {}) {
  const t0 = Date.now(); const log0 = o.log || ((s: string) => console.error('[dossier] ' + s)); const log = (s: string) => log0(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s);
  if (!url.startsWith('http')) url = 'https://' + url;
  const slug = o.slug || slugOf(url); const dir = ensure(RUNS + '/biz/' + slug); const assets = ensure(dir + '/assets');
  const L = new Ledger(); const evidence: any[] = []; let eid = 0;
  // stable evidence ids across re-runs: storyboards cite them, so an id that existed keeps its meaning and new ones are appended above the old max
  let old: any = null; try { if (existsSync(dir + '/dossier.json')) old = JSON.parse(readFileSync(dir + '/dossier.json', 'utf8')); } catch {}
  const oldKey = new Map<string, string>(); for (const e of old?.evidence || []) oldKey.set(e.source_url + '|' + (e.quote || e.claim.slice(0, 40)), e.id);
  eid = Math.max(0, ...(old?.evidence || []).map((e: any) => Number(String(e.id).replace(/\D/g, '')) || 0));
  const used = new Set<string>();
  const ev = (claim: string, source_url: string, source: string, via: Via, quote?: string) => { const k = source_url + '|' + (quote || claim.slice(0, 40)); let id = oldKey.get(k); if (!id || used.has(id)) id = 'e' + (++eid); used.add(id); evidence.push({ id, claim, ...(quote ? { quote } : {}), source_url, source, fetched_at: now(), via }); return id; };
  const fast = !!o.fast;
  const cc: CC = o.country ? ccOf(o.country) : old ? ccOf(old) : inferCC(o.city); // a US / AU dossier remembers its country
  // lean (4.12 night, Keenable nearly empty): pages are read with plain fetch + the Claude gateway; Keenable only for one Ad Library read and one review search; no Time Machine, no geocoding
  const lean = !!(o as any).lean;
  const ext = lean || (cc !== 'FI' && cc !== 'US') || (cc === 'US' && !!usArea(o.city)?.cur); // the markets added 4.12 (everything but FI and the first two US areas): right currency, owner name and public e-mails recorded
  const cur = ext ? CUR[cc] : 'EUR';
  const kind = o.kind || 'smb'; const dom = host(url);
  // director 12:57 EET: once a storyboard exists the dossier is frozen (append-only ids, no re-crawl) unless --force
  if (existsSync(dir + '/storyboard.json') && existsSync(dir + '/dossier.json') && !(o as any).force) { log('frozen: ' + slug + ' has a storyboard; returning the existing dossier (pass --force to re-crawl)'); return JSON.parse(readFileSync(dir + '/dossier.json', 'utf8')); }

  // ---------- 1. site capture (browser) + Keenable profile extraction, in parallel ----------
  log('capture + profile ' + url);
  const profileSchema = { type: 'object', properties: {
    name: { type: 'string', description: 'business or product brand name as written by the business' },
    one_liner_en: { type: 'string', description: 'what they sell, in plain English, max 18 words' },
    what_they_sell: { type: 'array', items: { type: 'string' } },
    headline_original: { type: 'string', description: 'main homepage headline, verbatim, original language' },
    tagline_original: { type: 'string' }, tagline_en: { type: 'string' },
    street_address: { type: 'string' }, postal_code: { type: 'string' }, city: { type: 'string' }, country: { type: 'string' },
    business_email: { type: 'string', description: 'a generic business email published on the site (info@, hello@), not a personal one; empty if none' },
    founded_year: { type: 'string' }, founder_or_owner_run: { type: 'boolean', description: 'site says it is run by its founder(s)/owners or a small family team' },
    staff_hint: { type: 'string' }, is_chain_or_franchise: { type: 'boolean' }, locations_count: { type: 'number' },
    tone_words: { type: 'array', items: { type: 'string' }, description: '3 adjectives for how the brand speaks' },
    language: { type: 'string', description: 'ISO code of the site main language' },
    ...(cc === 'US' ? { state: { type: 'string', description: 'US state of the street address (e.g. NY, MA)' } } : {}),
    ...(cc === 'AU' ? { state: { type: 'string', description: 'Australian state or territory of the street address (e.g. NSW, VIC)' } } : {}),
    ...(cc !== 'FI' && cc !== 'US' && cc !== 'AU' ? { state: { type: 'string', description: 'state, province, region or county of the street address' } } : {}),
    ...(ext ? { owner_or_founder_name: { type: 'string', description: 'full name of the owner, founder or maker of this business exactly as written on the page; empty if no person is named' }, owner_role: { type: 'string', description: 'their role as written (founder, owner, ceramicist, head baker...)' }, contact_emails: { type: 'array', items: { type: 'string' }, description: 'every e-mail address written on the page, verbatim' } } : {}),
    products: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, price: { type: 'string' }, url: { type: 'string' } } } },
    news_or_launch: { type: 'string', description: 'any new product, opening, collection or launch announced on this page, with its date if shown' },
  } };
  const [site, prof] = await Promise.all([
    preCapture(url, assets) || (process.env.GL_CAPTURE_ONLY_PRE ? Promise.reject(new Error('no pre-capture for ' + url + ' (GL_CAPTURE_ONLY_PRE: no Chrome on the box)')) : cc !== 'FI' && cc !== 'US' ? captureSite(url, assets, { locale: LOCALE[cc] }) : captureSite(url, assets)),
    lean ? llmProfile(url, profileSchema).catch(e => ({ error: String(e) })) : fetchPages(L, [url], { content: { schema: profileSchema, max_chars: 4000, links: 150 } }).catch(e => ({ error: String(e) })),
  ]);
  let prof1: any = prof; const incomplete: string[] = [];
  if (!lean && !(prof1 as any).results?.[0]?.structured) { // Keenable gave no profile (out of credits, timeout): read the page ourselves instead of writing an empty dossier
    log('keenable profile failed (' + String((prof1 as any).error || 'no structured answer').slice(0, 120) + '); reading the site with plain fetch + Claude gateway'); incomplete.push('profile read without Keenable');
    prof1 = await llmProfile(url, profileSchema).catch(e => ({ error: String(e) })); }
  const p0 = (prof1 as any).results?.[0] || {}; const P: any = p0.structured || {};
  if (!P.name && !P.one_liner_en) incomplete.push('no profile (' + String((prof1 as any).error || 'page unreadable').slice(0, 80) + ')');
  const homeEv = ev('Homepage: ' + (P.one_liner_en || site.title), url, dom, 'keenable-fetch', P.headline_original);
  // about / contact pages for more facts
  const allLinks = [...(site.links || []).map(l => l.href), ...((p0.links || []).map((l: any) => l.url))].filter(h => host(h) === dom);
  const pick = (re: RegExp) => allLinks.find(h => re.test(new URL(h).pathname));
  const about = pick(/(about|meista|meist%C3%A4|tietoa|tarina|story|our-story|yritys|company|me$)/i);
  const contact = pick(/(contact|yhteys|ota-yhteytta|kontakt)/i);
  const extra = [about, contact].filter(Boolean) as string[];
  let P2: any = {};
  if (extra.length && !fast && !lean && !incomplete.length) {
    const r = await fetchPages(L, extra, { content: { schema: profileSchema, max_chars: ext ? 8000 : 4000 } }).catch(() => null);
    for (const x of r?.results || []) for (const [k, v] of Object.entries(x.structured || {})) if (v && (P2[k] == null || P2[k] === '' || (Array.isArray(P2[k]) && !P2[k].length))) P2[k] = v;
    if (about) ev('About page', about, dom, 'keenable-fetch', (r?.results?.[0]?.structured?.one_liner_en) || undefined);
  }
  if (kind === 'tech') {
    const seen = new Set<string>(); const pages: string[] = [];
    for (const re of [/^\/(pricing|plans)\/?$/i, /^\/(features|product|products|platform)\/?$/i, /^\/(docs|documentation)\/?$/i, /^\/(about|company|blog)\/?$/i]) { const h = allLinks.find(x => re.test(new URL(x).pathname)); if (h && !seen.has(h)) { seen.add(h); pages.push(h); } }
    if (pages.length) {
      const extraCap = await captureSite(site.final_url, ensure(assets + '/x'), { extraPages: pages.slice(0, 3) }).catch(() => null);
      for (const [k, f] of Object.entries(extraCap?.shots || {})) if (k.startsWith('page')) { renameSync(assets + '/x/' + f, assets + '/' + f); (site.shots as any)[k] = f; }
      rmSync(assets + '/x', { recursive: true, force: true });
      Object.assign(site.shots, await phoneShots(pages.slice(0, 3), assets).catch(() => ({})));
      (site as any).extra_pages = pages.slice(0, 3);
    }
  }
  const F = (k: string) => { const a = P[k], b = P2[k]; const ok = (v: any) => v != null && v !== '' && v !== 'null' && !(Array.isArray(v) && !v.length); return ok(a) ? a : ok(b) ? b : undefined; };
  const name = o.name || F('name') || site.title.split(/[|\-–]/)[0].trim();
  const area = areaOf(cc, o.city || F('city')); const locality = F('city');
  const city = cc !== 'FI' ? (area?.city || o.city || F('city')) : (o.city || F('city')); const segment = o.segment || (kind === 'tech' ? 'tech-launch' : 'unknown');
  log('name=' + name + ' city=' + city);

  // ---------- 2. fan out: reviews, ads, history, products, trigger, geo -- and, in parallel, 3. images + 4. brand ----------
  (site as any).fast = fast;
  const prodP = readProducts(url, site, F('products') || [], cur);
  const ownerP = ext ? siteContacts([site.final_url || url, about, contact].filter(Boolean) as string[], dom).catch(() => ({ emails: [] as any[] })) : Promise.resolve({ emails: [] as any[] });
  const fanP = Promise.all([
    lean ? findReviews(L, ev, name, city, dom, kind, log, fast, [[name + ' ' + (city || '') + ' reviews', {}]], undefined, cc, true) : findReviews(L, ev, name, city, dom, kind, log, fast, undefined, undefined, cc),
    lean ? readAds(L, ev, name, segment, kind, log, dom, true, cc, true) : readAds(L, ev, name, segment, kind, log, dom, fast, cc),
    lean ? Promise.resolve([] as any[]) : readHistory(L, ev, url, log, name, fast),
    prodP,
    findTrigger(L, ev, name, dom, F('news_or_launch'), url, kind === 'smb' ? city : undefined, lean),
    lean ? Promise.resolve(null) :
    cc === 'AU' ? (kind === 'smb' && F('street_address') && /\d/.test(F('street_address')) ? geocodeAU([F('street_address'), /\b(NSW|VIC)\b|\d{4}\s*$/i.test(F('street_address')) ? '' : [locality, [F('state') || area?.st, F('postal_code')].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', '), area, { suburb: locality, pc: F('postal_code') }) : Promise.resolve(null)) :
    cc === 'US' ? (kind === 'smb' && F('street_address') && /\d/.test(F('street_address')) ? geocodeUS([F('street_address'), locality || city, F('state') || area?.st, F('postal_code')].filter(Boolean).join(', '), area) : Promise.resolve(null)) :
    kind === 'smb' && (F('street_address') || city) ? geocode([F('street_address'), F('postal_code'), city, F('country') || 'Finland'].filter(Boolean).join(', ')) : Promise.resolve(null),
  ]);
  const imgP = (async () => {
    let images: any[] = []; let logo: string | undefined;
    if (!o.skipImages) {
      const imgPages = [...new Set(allLinks.filter(h => /\/(shop|kauppa|verkkokauppa|tuotteet|products?|collections?|galleria|gallery|menu|tarjonta|valikoima|portfolio|works|teokset|store)(\/|$)/i.test(new URL(h).pathname) && !/\/(cart|account|login|checkout)/.test(h)).map(h => h.split('#')[0]))].slice(0, 4);
      if (kind === 'smb' && imgPages.length && !fast) { const more = PRE.get(assets) || await collectPageImages(imgPages).catch(() => []); site.images.push(...more.map(m => ({ src: m.src, w: m.w, h: m.h, alt: m.alt, area: m.area, header: false }))); log('crawled ' + imgPages.length + ' pages for photos, +' + more.length); }
      const r = await collectImages(site, await prodP, assets, name, log, fast);
      images = r.images; logo = r.logo;
    }
    for (const [k, f] of Object.entries(site.shots)) if (f && existsSync(assets + '/' + f)) { const d = await dims(assets + '/' + f); images.push({ file: 'assets/' + f, source_url: site.final_url, kind: 'screenshot', w: d.w, h: d.h, note: 'live capture ' + k + ' ' + now().slice(0, 16) + 'Z' }); }
    const brand = await measureBrand(site, assets, logo, F('tone_words'), name, log);
    log('images + brand done');
    return { images, logo, brand };
  })();
  const [[reviewsRes, adsRes, histRes, prodRes, trig, geo], { images, logo, brand }] = await Promise.all([fanP, imgP]);

  // ---------- 5. signals ----------
  const own = adsRes.own; const reviews = reviewsRes.reviews;
  const why: string[] = []; let score = 40;
  if (!own.has_video_ads) { score += 20; why.push(own.running === 0 ? 'No ads running in the Meta Ad Library (' + cc + ')' : 'Runs ' + own.running + ' Meta ads but no video'); } else { score -= 15; why.push('Already runs video ads (' + own.running + ' ads)'); }
  const prodPhotos = images.filter(i => i.kind === 'product').length; const placePhotos = images.filter(i => i.kind === 'place').length;
  const shots = images.filter(i => i.kind === 'screenshot').length;
  if (kind === 'tech') { if (shots >= 3) { score += 8; why.push(shots + ' product screenshots (desktop 1440 + phone)'); } }
  else if (prodPhotos >= 4) { score += 12; why.push(prodPhotos + ' usable product photos'); } else if (prodPhotos + placePhotos >= 3) { score += 6; why.push((prodPhotos + placePhotos) + ' usable photos'); } else { score -= 15; why.push('Too few usable photos for an ad (' + (prodPhotos + placePhotos) + ')'); }
  if (reviews.length >= 3) { score += 8; why.push(reviews.length + ' public customer quotes to hook on'); }
  const rating = reviewsRes.rating; if (rating && rating >= 4.5) { score += 5; why.push('Rated ' + rating + (reviewsRes.review_count ? ' over ' + reviewsRes.review_count + ' reviews' : '')); }
  if (F('founder_or_owner_run')) { score += 6; why.push('Founder or owner run'); }
  if (F('is_chain_or_franchise') || (F('locations_count') || 0) > 4) { score -= 25; why.push('Looks like a chain (' + (F('locations_count') || '?') + ' locations)'); }
  if (trig?.trigger) { score += 6; why.push('Fresh trigger: ' + trig.trigger); }
  if (adsRes.competitor_ads.some((a: any) => (a.days_running || 0) > 60)) { score += 3; why.push('Competitors keep ads running for months in this segment'); }
  if (kind === 'tech') why.push('Sponsor of Arctic Express (tech-launch template)');
  score = Math.max(0, Math.min(100, score));

  const products = prodRes.products.slice(0, 12).map((p: any) => ({ name: p.name, price: p.price, url: p.url, image: images.find(i => i.product === p.name)?.file }));
  const d: any = {
    slug, name, url: site.final_url || url, kind, segment, city, country: cc !== 'FI' ? cc : F('country') || (kind === 'smb' ? 'Finland' : undefined),
    lat: geo?.lat, lon: geo?.lon, language: cc !== 'FI' ? 'en' : F('language') || site.lang || 'en',
    one_liner: F('one_liner_en') || site.description,
    brand, products, images: images.map(({ product, hash, ...i }) => i), reviews, competitor_ads: adsRes.competitor_ads, own_ads: own, history: histRes,
    signals: { rating, review_count: reviewsRes.review_count, no_video_ads: !own.has_video_ads, trigger: trig?.trigger, score, why },
    contact: F('business_email') && /@/.test(F('business_email')) ? { email: F('business_email'), source_url: contact || url } : undefined,
    evidence,
    keenable: { calls: L.calls, cost_usd: L.cost, features: [...L.features], seconds: Math.round((Date.now() - t0) / 100) / 10, ...(L.entries.some(e => !e.ok) ? { failed: L.entries.filter(e => !e.ok).length, ...(kstat.dry ? { out_of_credits: true } : {}), ...(kstat.fallback ? { fallback_key: true } : {}) } : {}) },
    created_at: now(),
    // additive (see status/CONTRACT-CHANGES.md)
    facts: { headline: F('headline_original'), tagline: F('tagline_original'), tagline_en: F('tagline_en'), founded: F('founded_year'), address: (cc !== 'FI' ? [F('street_address'), locality || city, [F('state') || area?.st, F('postal_code')].filter(Boolean).join(' ')] : [F('street_address'), F('postal_code'), city]).filter(Boolean).join(', ') || undefined, ...(cc !== 'FI' ? { locality, geo_precision: (geo as any)?.precision, address_source: geo ? url : undefined } : {}), ...(ext ? { currency: cur, site_language: F('language') || site.lang } : {}), staff_hint: F('staff_hint'), geocoder: geo?.source, home_evidence: homeEv },
  };
  if (lean) d.facts.build = 'lean';
  if (!own.read_ok) incomplete.push('Meta Ad Library not read');
  if (kind === 'smb' && !images.filter((i: any) => ['product', 'place', 'people'].includes(i.kind)).length) incomplete.push('no photos');
  if ((site as any).error) incomplete.push('site capture: ' + String((site as any).error).slice(0, 80));
  if (L.entries.some(e => !e.ok)) incomplete.push('Keenable calls failed: ' + L.entries.filter(e => !e.ok).length + (kstat.dry ? ' (out of credits)' : ''));
  if (incomplete.length) { d.incomplete = incomplete; log('INCOMPLETE: ' + incomplete.join('; ')); }
  if (ext) { // owner / founder as named on the site, and every e-mail address the site itself publishes (read from its HTML, so verbatim)
    const oc = await ownerP; const on = String(F('owner_or_founder_name') || '').trim();
    if (on && !/^(none|null|n\/a|unknown|not (named|specified|mentioned|provided))$/i.test(on)) d.owner = { name: on, role: F('owner_role') || undefined, source_url: (P.owner_or_founder_name ? url : about || contact || url), evidence_id: ev('Owner or founder named on the site: ' + on, (P.owner_or_founder_name ? url : about || contact || url), dom, 'keenable-fetch') };
    if (oc.emails.length) { d.contact = { ...(d.contact || {}), email: oc.emails[0].email, source_url: oc.emails[0].source_url, emails: oc.emails, verified_on_site: true }; ev('Public e-mail on the site: ' + oc.emails[0].email, oc.emails[0].source_url, dom, 'keenable-fetch'); }
    else if (d.contact) d.contact.verified_on_site = false;
  }
  if (old) { // never silently lose a verified quote or an evidence id a storyboard may cite
    const have = new Set(d.reviews.map((r: any) => norm(r.quote)));
    for (const r of old.reviews || []) if (!have.has(norm(r.quote)) && d.reviews.length < 20) { d.reviews.push(r); have.add(norm(r.quote)); }
    const ids = new Set(evidence.map(e => e.id)); for (const e of old.evidence || []) if (!ids.has(e.id)) evidence.push({ ...e, carried_over: true });
  }
  writeFileSync(dir + '/dossier.json.tmp', JSON.stringify(d, null, 2)); renameSync(dir + '/dossier.json.tmp', dir + '/dossier.json');
  writeFileSync(dir + '/keenable_log.json', JSON.stringify({ calls: L.calls, cost_usd: L.cost, entries: L.entries }, null, 2));
  if (!o.noRefresh) { // checks + segment ad pool + street geocode + font mapping (hunter/lib/refresh.ts)
    const { refreshDossier } = await import('./refresh.ts'); const { readPool, buildAdPool } = await import('./ads.ts');
    if (kind === 'smb' && segment !== 'unknown' && !readPool(segment, cc) && !fast && cc === 'FI') await buildAdPool(segment, { log }).catch(e => log('ad pool failed ' + e));
    await refreshDossier(slug, { log, geo: !lean, ads: true, fromDossier: true, fast, country: cc } as any).catch(e => log('refresh failed ' + e));
    const { classifyShow } = await import('./show.ts'); const { addFonts } = await import('./fonts.ts');
    await Promise.all([classifyShow(slug).catch(e => log('show failed ' + e)), fast ? null : addFonts(slug).catch(e => log('fonts failed ' + e))]);
    const r = JSON.parse(readFileSync(dir + '/dossier.json', 'utf8')); r.keenable.seconds = Math.round((Date.now() - t0) / 100) / 10; writeFileSync(dir + '/dossier.json', JSON.stringify(r, null, 2)); Object.assign(d, r);
  }
  log('done ' + slug + ' in ' + d.keenable.seconds + 's, ' + d.keenable.calls + ' Keenable calls, $' + d.keenable.cost_usd);
  return d;
}

// ---------- reviews ----------
export async function findReviews(L: Ledger, ev: any, name: string, city: string | undefined, dom: string, kind: string, log: any, fast = false, deepQs?: [string, any][], skipUrls?: Set<string>, cc: CC = 'FI', plain = false) {
  const qs = cc === 'AU' && kind !== 'tech' ? [[name + ' ' + (city || '') + ' reviews', {}], [name + ' ' + (city || ''), { site: 'tripadvisor.com.au' }], [name + ' ' + (city || ''), { site: 'tripadvisor.com' }], [name + ' ' + (city || ''), { site: 'reddit.com' }], [name + ' ' + (city || '') + ' blog', {}], [name + ' ' + (city || ''), { site: 'broadsheet.com.au' }], [name + ' ' + (city || '') + ' google reviews', {}]]
    : cc === 'US' && kind !== 'tech' ? [[name + ' ' + (city || '') + ' reviews', {}], [name + ' ' + (city || ''), { site: 'yelp.com' }], [name + ' ' + (city || ''), { site: 'tripadvisor.com' }], [name + ' ' + (city || ''), { site: 'reddit.com' }], [name + ' ' + (city || '') + ' blog', {}], [name + ' ' + (city || ''), { site: 'theinfatuation.com' }], [name + ' ' + (city || '') + ' google reviews', {}]]
    : kind === 'tech'
    ? [[name + ' ' + dom + ' review', {}], [name + ' ' + dom, { site: 'reddit.com' }], [name + ' ' + dom, { site: 'news.ycombinator.com' }], [name + ' ' + dom, { site: 'x.com' }], [name + ' ' + dom + ' users say', {}], [name, { site: 'producthunt.com' }]]
    : [[name + ' ' + (city || '') + ' reviews', {}], [name + ' ' + (city || '') + ' arvostelu kokemuksia', {}], [name + ' ' + (city || ''), { site: 'tripadvisor.com' }], [name + ' ' + (city || ''), { site: 'reddit.com' }], [name + ' ' + (city || '') + ' blog', {}], [name, { site: 'postcard.inc' }], [name + ' ' + (city || '') + ' google reviews', {}]];
  const rs = await Promise.all((deepQs || (fast ? qs.filter((_, i) => [0, 2, 5].includes(i)) : qs)).map(([q, x]: any) => search(L, q, { max_results: 10, snippet_max_length: 1500, ...x }).catch(() => null)));
  const seen = new Set<string>(); const cands: any[] = [];
  const nameTok = norm(name).split(' ').filter(w => w.length > 2);
  for (const r of rs) for (const x of r?.results || []) {
    const h = host(x.url); if (!h || h === dom || h.endsWith('.' + dom) || NOT_REVIEW_HOSTS.test(h) || seen.has(x.url) || skipUrls?.has(x.url)) continue;
    const txt = norm((x.title || '') + ' ' + (x.snippet || '') + ' ' + x.url);
    if (!nameTok.some(t => txt.includes(t))) continue;
    seen.add(x.url); cands.push(x);
  }
  const rank = (u: string) => /tripadvisor|trustpilot|postcard\.inc|google\.|yelp|reddit|news\.ycombinator|producthunt|x\.com|twitter|foursquare|g2\.com|capterra/.test(u) ? 0 : 1;
  cands.sort((a, b) => rank(a.url) - rank(b.url));
  const top = cands.slice(0, plain ? 3 : fast ? 6 : 10).map(c => c.url);
  log('review sources: ' + top.length);
  if (!top.length) return { reviews: [], rating: undefined, review_count: undefined };
  // plain: the pages are read with plain fetch; a page that blocks it is judged on the search snippet alone (the verbatim check still holds: page text + snippet)
  const raw = plain ? { results: await Promise.all(top.map(async (u, i) => { const p = await plainPage(u, 8000); return { content: p.text.length > 400 ? p.text.slice(0, 40000) : (cands[i].title || '') + '\n' + (cands[i].snippet || ''), title: p.title || cands[i].title }; })) } as any : await fetchPages(L, top, { content: { max_chars: 40000 } }).catch(() => null);
  const reviews: any[] = []; let rating: number | undefined, review_count: number | undefined;
  await pool(top, 5, async (u, i) => {
    const content = raw?.results?.[i]?.content || ''; const title = raw?.results?.[i]?.title || '';
    if (content.length < 200) return;
    const txt = await claude('Page: ' + u + '\nTitle: ' + title + '\n\n' + content.slice(0, 30000) + '\n\n---\nIs this page about the business "' + name + '"' + (city ? ' in ' + city : '') + ' (website ' + dom + ')? If it is about a different business, return {"about": false}. Otherwise return JSON {"about": true, "overall_rating": number|null (average rating out of 5 shown for it), "rating_count": number|null, "quotes": [{"quote": exact text copied character for character from the page (1-3 sentences, original language, may be a contiguous excerpt of a longer review), "author": display name as shown or null, "rating": number|null, "date": as shown or null, "sentiment": "positive"|"mixed"|"negative"}]}. Only opinions by customers, users or reviewers about ' + name + '. Never paraphrase. Max 8 quotes, prefer vivid specific ones. JSON only.', { model: HAIKU, max_tokens: 3000 }).catch(() => '');
    const s = parseJson<any>(txt); if (!s || !s.about) return;
    const page = norm(content + ' ' + (cands[i]?.snippet || ''));
    if (s.overall_rating && s.overall_rating <= 5 && !rating) { rating = s.overall_rating; review_count = s.rating_count || undefined; ev('Average rating ' + rating + (review_count ? ' from ' + review_count + ' reviews' : ''), u, host(u), 'keenable-fetch'); }
    for (const q of s.quotes || []) {
      const qt = String(q.quote || '').replace(/(\.\.\.|…)$/, '').trim(); if (qt.length < 25) continue;
      const nq = norm(qt);
      if (!page.includes(nq.slice(0, 90)) || !page.includes(nq.slice(-40))) continue;    // verbatim check against the raw page text
      if (reviews.some(r => norm(r.quote) === nq)) continue;
      const src = host(u);
      const id = ev('Customer quote on ' + src + (q.sentiment ? ' (' + q.sentiment + ')' : ''), u, src, 'keenable-fetch', qt);
      reviews.push({ quote: qt, author: initialName(q.author || undefined), rating: q.rating || undefined, source: src, source_url: u, date: q.date || undefined, evidence_id: id, sentiment: q.sentiment, verified_verbatim: true });
    }
  });
  // translations for non-English quotes (marked)
  if (reviews.length) {
    try {
      const out = parseJson<any[]>(await claude('For each numbered quote, give its language ISO code and a faithful English rendering (same meaning, no embellishment; if already English, repeat it). JSON array of {i, lang, en}.\n' + reviews.map((r, i) => i + ': ' + r.quote).join('\n'), { model: HAIKU })) || [];
      for (const t of out) { const r = reviews[t.i]; if (r && t.lang && t.lang !== 'en') { r.language = t.lang; r.translation_en = t.en; r.translated = true; } }
    } catch {}
  }
  reviews.sort((a, b) => (a.sentiment === 'positive' ? 0 : 1) - (b.sentiment === 'positive' ? 0 : 1) || Math.abs(a.quote.length - 140) - Math.abs(b.quote.length - 140));
  log('reviews verified ' + reviews.length);
  return { reviews: reviews.slice(0, 15), rating, review_count };
}

// ---------- Meta Ad Library (raw page read via Keenable fetch, parsed here) ----------
function adUrl(q: string, country = 'FI', startedBefore?: string, exact = false) { return 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=' + country + '&q=' + encodeURIComponent(exact ? '"' + q + '"' : q) + '&search_type=' + (exact ? 'keyword_exact_phrase' : 'keyword_unordered') + '&media_type=all' + (startedBefore ? '&start_date[max]=' + startedBefore : ''); }
export function parseAdLib(md: string) {
  const total = Number((md.match(/~?([\d,]+)\s+results?/) || [])[1]?.replace(/,/g, '') || 0);
  const ads = md.split(/Library ID:\s*/).slice(1).map(chunk => {
    const id = (chunk.match(/^(\d+)/) || [])[1];
    const started = (chunk.match(/Started running on\s+([A-Za-z]+ \d{1,2}, \d{4})/) || [])[1];
    const lands = [...chunk.matchAll(/l\.php\?u=([^&)\s]+)/g)].map(m => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } });
    const land = lands[0]; let adv = ''; try { const u = new URL(land); adv = /instagram\.com|facebook\.com/.test(u.hostname) ? u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') : u.hostname.replace(/^www\./, ''); } catch {}
    const imgs = (chunk.match(/!\[/g) || []).length; const page = (chunk.match(/!\[Image \d+: ([^\]]{2,80})\]\(https:\/\/scontent[^)\s]*s60x60/) || [])[1];
    const format = /video|0:\d\d \/ \d:\d\d/i.test(chunk) ? 'video' : imgs > 1 ? 'carousel' : imgs === 1 ? 'image' : 'unknown';
    const text = chunk.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/Turn off ad blocker[\s\S]*$/, ' ').replace(/(Started running on.*|Platforms|EU transparency|Active|See ad details|See summary details|See more|Sponsored|---|\u200b)/g, ' ').replace(/^\d+/, '').replace(/\s+/g, ' ').trim().slice(0, 200);
    return { id, started: started ? new Date(Date.parse(started + ' UTC')).toISOString().slice(0, 10) : undefined, advertiser: adv, page, landing: land, format, text: text.length > 15 ? text : undefined };
  }).filter(a => a.id);
  return { total, ads };
}
async function readAdLib(L: Ledger, q: string, country = 'FI', startedBefore?: string, exact = false) {
  const u = adUrl(q, country, startedBefore, exact);
  const r = await fetchPages(L, [u], { content: { max_chars: 120000 }, retrieval: { max_age_hours: 0 } }).catch(() => null);
  const c = r?.results?.[0]?.content; return { url: u, data: c ? parseAdLib(c) : null };
}
export async function readAds(L: Ledger, ev: any, name: string, segment: string, kind: string, log: any, dom = '', fast = false, cc: CC = 'FI', lean = false) {
  const country = kind === 'tech' ? 'ALL' : cc;
  const TECH: Record<string, string[]> = { creem: ['Paddle', 'Lemon Squeezy'], keenable: ['Exa', 'Tavily'], boat: ['E2B', 'Daytona'], verda: ['Lambda', 'RunPod'] };
  const tc = TECH[norm(name).split(' ')[0]] || ['developer platform', 'API'];
  const term = kind === 'tech' ? tc[0] : cc !== 'FI' ? (SEG_FI[segment]?.[1] || segment.replace(/-/g, ' ')) : (SEG_FI[segment]?.[0] || segment);
  const longAgo = new Date(Date.now() - 150 * 86400000).toISOString().slice(0, 10);
  const skipComp = fast || (kind === 'smb' && (() => { try { return JSON.parse(readFileSync(RUNS + '/hunter/ads/' + segment + poolSfx(cc) + '.json', 'utf8')).ads.length > 0; } catch { return false; } })()); // the segment pool (ads.ts) replaces per-dossier competitor reads
  const none = Promise.resolve({ url: '', data: null as any });
  const [mine, compLong, comp] = await Promise.all([readAdLib(L, name, country, undefined, cc !== 'FI' && kind === 'smb'), skipComp ? none : readAdLib(L, term, country, kind === 'tech' ? undefined : longAgo), skipComp ? none : readAdLib(L, cc === 'AU' && kind === 'smb' ? term + ' australia' : cc === 'US' && kind === 'smb' ? term + ' ' + (segment === 'coffee-roastery' ? 'shop' : 'nyc') : kind === 'smb' && SEG_FI[segment]?.[1] ? SEG_FI[segment][1] : tc[1] || term, country)]);
  const nn = norm(name).replace(/ /g, ''); const dn = dom.split('.')[0];
  const isMine = (a: any) => cc !== 'FI' && kind === 'smb'
    ? (a.advertiser && !/\/|^(facebook|instagram)\.com$|^fb\.me$|linktr\.ee/.test(a.advertiser) ? (a.advertiser === dom || a.advertiser.endsWith('.' + dom) || dom.endsWith('.' + a.advertiser)) : (!!a.page && norm(a.page).replace(/ /g, '') === nn) || (() => { const h = (String(a.advertiser || '').match(/^(?:instagram|facebook)\.com\/([^/?#]+)/) || [])[1]; return !!h && (norm(h).replace(/ /g, '') === norm(dn).replace(/ /g, '') || norm(h).replace(/ /g, '') === nn); })()) // US: the landing domain is the site's, or a social-only ad from a page with exactly this name (no namesakes)
    : (dom && a.advertiser.includes(dn)) || norm(a.advertiser).replace(/ /g, '').includes(nn);
  let myAds = (mine.data?.ads || []).filter(isMine);
  if (cc !== 'FI' && kind === 'smb' && dn && dn.length >= 4 && norm(dn) !== norm(name) && !lean) { // also the domain stem ("swmsweets"): ads whose name differs from the page's still land on the site
    const m2 = await readAdLib(L, dn, country); for (const a of (m2.data?.ads || []).filter(isMine)) if (!myAds.some((x: any) => x.id === a.id)) myAds.push(a);
    if (!mine.data && m2.data) Object.assign(mine, { data: m2.data }); (mine as any).domain_url = m2.url;
    if (!myAds.length) { const m3 = await readAdLib(L, name.replace(/[’‘]/g, "'"), country); for (const a of (m3.data?.ads || []).filter(isMine)) if (!myAds.some((x: any) => x.id === a.id)) myAds.push(a); (mine as any).name_url = m3.url; } } // exact phrase misses pages named differently ("Mia's Brooklyn Bakery"): the landing-domain check keeps namesakes out
  const vids = myAds.filter((a: any) => a.format === 'video');
  const ownId = ev(mine.data ? 'Meta Ad Library (' + country + ', searched "' + name + '"): ' + myAds.length + ' active ads point to ' + name + ', ' + vids.length + ' video; ' + (mine.data.total || 0) + ' keyword matches in total' : 'Meta Ad Library read failed', mine.url, 'facebook.com/ads/library', 'keenable-fetch');
  const own = { running: myAds.length, has_video_ads: vids.length > 0, source_url: mine.url, ...((mine as any).domain_url ? { domain_source_url: (mine as any).domain_url } : {}), ...(cc !== 'FI' && kind === 'smb' ? { domain_read: true } : {}), ...((mine as any).name_url ? { name_source_url: (mine as any).name_url } : {}), evidence_id: ownId, read_ok: !!mine.data, ads: myAds.slice(0, 5).map((a: any) => ({ ...a, library_id: a.id, source_url: 'https://www.facebook.com/ads/library/?id=' + a.id })) };
  const competitor_ads: any[] = [];
  for (const src of [compLong, comp]) for (const a of src?.data?.ads || []) {
    if (!a.advertiser || isMine(a) || competitor_ads.some(c => c.advertiser === a.advertiser)) continue;
    if (/^\d+\.\d+\.\d+\.\d+$|(^|\.)(fb\.com|facebook\.com$|facebookblueprint\.com|gov\.|go\.gov|shp\.ee|bit\.ly|linktr\.ee|track\.|click\.)/.test(a.advertiser)) continue;
    if (kind === 'tech' && (/instagram\.com|facebook\.com/.test(a.advertiser) || !tc.some(t => a.advertiser.replace(/[^a-z0-9]/gi, '').toLowerCase().startsWith(norm(t).replace(/ /g, ''))))) continue;
    competitor_ads.push({ advertiser: a.advertiser, started: a.started, days_running: daysSince(a.started), text: a.text, format: a.format, source_url: 'https://www.facebook.com/ads/library/?id=' + a.id, landing: a.landing, search_url: src!.url, evidence_id: '' });
  }
  const local = (a: any) => cc !== 'FI' ? 0 : /\.fi(\/|$)|instagram\.com/.test(a.advertiser) ? 1 : 0;
  competitor_ads.sort((a, b) => local(b) - local(a) || (b.days_running || 0) - (a.days_running || 0));
  const top = competitor_ads.slice(0, 8);
  for (const c of top) c.evidence_id = ev('Active Meta ad by ' + c.advertiser + ', running ' + (c.days_running ?? '?') + ' days since ' + (c.started || '?') + ' (' + c.format + ')', c.source_url, 'facebook.com/ads/library', 'keenable-fetch', c.text);
  log('ads own=' + own.running + ' video=' + vids.length + ' competitors=' + competitor_ads.length + ' longest=' + (top[0]?.days_running ?? '-'));
  return { own, competitor_ads: top };
}

// ---------- Time Machine ----------
async function readHistory(L: Ledger, ev: any, url: string, log: any, nameHint?: string, fast = false) {
  const u = new URL(url); const bare = u.hostname.replace(/^www\./, '');
  const variants = [...new Set([u.origin + '/', 'https://www.' + bare + '/', 'https://' + bare + '/', 'http://www.' + bare + '/', 'http://' + bare + '/'])];
  const all: { url: string; at: string }[] = [];
  await Promise.all(variants.map(async v => { const r = await tmVersions(L, v, '2015-01-01T00:00:00Z', now().slice(0, 19) + 'Z', 'month').catch(() => null); for (const x of r?.versions || []) all.push({ url: v, at: x.acquired_at }); }));
  if (!all.length) { log('time machine: no versions'); return []; }
  const byYear = new Map<string, any>(); for (const x of all.sort((a, b) => b.at.localeCompare(a.at))) { const y = x.at.slice(0, 4); if (!byYear.has(y)) byYear.set(y, x); }
  const picks = [...byYear.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(fast ? -4 : -6);
  const pages = await Promise.all(picks.map(p => tmFetch(L, [p.url], p.at, { content: { max_chars: 5000 } }).then(r => ({ ...p, page: r?.results?.[0] })).catch(() => null)));
  const stem = norm(u.hostname.replace(/^www\./, '').split('.')[0]); const nm = norm(nameHint || '').split(' ')[0] || stem;
  const ok = pages.filter(p => p?.page?.content && p.page.status !== 'not_captured').filter((p: any) => { const t = norm((p.page.title || '') + ' ' + p.page.content).replace(/ /g, ''); const keep = t.includes(stem) || (nm.length >= 4 && t.includes(nm)); if (!keep) log('time machine: drop ' + p.at.slice(0, 10) + ' (page does not name the business; domain likely had another owner)'); return keep; }) as any[];
  if (!ok.length) return [];
  let ext: any[] = [];
  try {
    ext = parseJson<any[]>(await claude('These are archived copies of the same business homepage at different dates. For each, give the main headline VERBATIM as it appears (original language; the first prominent heading or slogan) and one short English note on what the page offered or emphasised then (products, prices, positioning). JSON array of {i, headline, note}. Do not invent; if unclear, headline null.\n\n' + ok.map((p, i) => '### ' + i + ' (' + p.at.slice(0, 10) + ')\n' + (p.page.title || '') + '\n' + p.page.content.slice(0, 3000)).join('\n\n'), { model: HAIKU })) || [];
  } catch {}
  const hist = ok.map((p, i) => { const x = ext.find(e => e.i === i) || {}; const headline = x.headline && norm(p.page.content + ' ' + (p.page.title || '')).includes(norm(x.headline).slice(0, 40)) ? x.headline : undefined;
    const id = ev('Homepage as captured ' + p.at.slice(0, 10) + (headline ? ': "' + headline + '"' : ''), p.page.url || p.url, host(p.url), 'keenable-time-machine', headline);
    return { as_of: p.at, headline, note: x.note || (p.page.title || ''), evidence_id: id, url: p.page.url || p.url }; });
  log('time machine: ' + hist.length + ' snapshots ' + hist.map(h => h.as_of.slice(0, 4)).join(','));
  return hist;
}

// ---------- products (Shopify JSON when present, else schema extraction) ----------
async function readProducts(url: string, site: SiteCapture, schemaProducts: any[], cur = 'EUR') {
  const origin = new URL(site.final_url || url).origin; const products: any[] = []; const photos: { src: string; product?: string }[] = [];
  const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' };
  try {
    let r = await fetch(origin + '/products.json?limit=60', { signal: AbortSignal.timeout(15000), headers: UA });
    for (let k = 0; k < 3 && r.status === 429; k++) { await Bun.sleep(4000 * (k + 1)); r = await fetch(origin + '/products.json?limit=60', { headers: UA }); }
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
      const j: any = await r.json();
      for (const p of j.products || []) {
        const price = p.variants?.[0]?.price; products.push({ name: p.title, price: price ? price + ' ' + cur : undefined, url: origin + '/products/' + p.handle, shopify: true, type: p.product_type });
        for (const im of (p.images || []).slice(0, 2)) photos.push({ src: im.src, product: p.title });
      }
    }
  } catch {}
  if (!products.length) for (const p of schemaProducts || []) if (p?.name) products.push({ name: p.name, price: p.price || undefined, url: p.url || undefined });
  return { products, photos };
}

// ---------- profile without Keenable: home + about + contact read with plain fetch, one Claude gateway call with the same schema ----------
export async function llmProfile(url: string, schema: any) {
  let home = await plainPage(url, 15000);
  for (const w of [6000, 15000, 30000]) { if (home.html || ![429, 503, 0].includes(home.status)) break; await Bun.sleep(w + Math.random() * 3000); home = await plainPage(url, 15000); } // Shopify answers 429 when the discover probe, the capture and this read land within seconds
  if (!home.html) throw new Error('plain fetch failed (http ' + home.status + ')');
  const pickL = (re: RegExp) => home.links.find(h => { try { return re.test(new URL(h).pathname); } catch { return false; } });
  const about = pickL(/(about|our-story|story|who-we|meet|founder|maker)/i), contact = pickL(/(contact|get-in-touch|find-us|visit)/i);
  const extra = await Promise.all([about, contact].filter(Boolean).map(u => plainPage(u as string, 10000)));
  const pages = [{ p: home, n: 5000 }, ...extra.map((p, i) => ({ p, n: i === 0 && about ? 7000 : 3000 }))].filter(x => x.p.text);
  const txt = await claude('Pages of one business website, read just now.\n\n' + pages.map(({ p, n }) => '### PAGE ' + p.final + '\nTitle: ' + p.title + '\nMeta description: ' + p.desc + (p.jsonld ? '\nJSON-LD: ' + p.jsonld.slice(0, 1500) : '') + '\nText:\n' + p.text.slice(0, n)).join('\n\n') + '\n\n---\nFill this profile from the pages only. Leave a field out when the pages do not say; never guess; quote names, headlines and e-mail addresses exactly as written. Fields (JSON schema properties):\n' + JSON.stringify(schema.properties) + '\n\nReturn ONE JSON object, JSON only.', { model: HAIKU, max_tokens: 3000 });
  const s = parseJson<any>(txt); if (!s || Array.isArray(s)) throw new Error('profile answer unreadable');
  return { results: [{ structured: s, links: home.links.slice(0, 150).map(u => ({ url: u })), title: home.title }], via: 'plain-fetch+Claude gateway' };
}

// ---------- public e-mail addresses in the site's own HTML (plain fetch, no model: mailto links, written addresses, Cloudflare-protected ones) ----------
export async function siteContacts(urls: string[], dom: string) {
  const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' }; const emails: { email: string; source_url: string; own_domain: boolean }[] = [];
  const cf = (h: string) => { try { const k = parseInt(h.slice(0, 2), 16); let s = ''; for (let i = 2; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.slice(i, i + 2), 16) ^ k); return s; } catch { return ''; } };
  const origin = new URL(urls[0]).origin; const list = [...new Set([...urls, origin + '/pages/contact', origin + '/contact', origin + '/pages/about', origin + '/about'])].slice(0, 7);
  await pool(list, 4, async u => {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15000), redirect: 'follow' }).catch(() => null); if (!r || !r.ok || !/html/.test(r.headers.get('content-type') || '')) return;
    const html = (await r.text()).slice(0, 1500000); const txt = html.replace(/&#64;|&commat;|%40/gi, '@').replace(/&#46;|&period;/gi, '.');
    const found = [...txt.matchAll(/[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,10}/gi)].map(m => m[0]); for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"|email-protection#([0-9a-f]+)/gi)) found.push(cf(m[1] || m[2]));
    for (let e of found) { e = e.toLowerCase().replace(/^(u003e|u003c|22|20|3a)+(?=[a-z])/, '').replace(/\.$/, ''); if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) || /\.(png|jpe?g|webp|gif|svg|css|js|avif|woff2?)$/.test(e) || /(sentry|wixpress|example|domain|email|yourname|shopify|squarespace|godaddy|sentry-next|mysite|company|test)\.(com|io|net|org)$|^(you|your|name|email|user|example|test|xxx)@|@\dx\./.test(e) || e.length > 60) continue;
      if (!emails.some(x => x.email === e)) emails.push({ email: e, source_url: u, own_domain: e.endsWith('@' + dom) || dom.endsWith(e.split('@')[1]) }); }
  });
  const rank = (x: any) => (x.own_domain ? 0 : /@(gmail|outlook|hotmail|yahoo|icloud|bigpond|live|me|proton|protonmail)\./.test(x.email) ? 1 : 2) * 10 + (/^(hello|hi|info|contact|shop|studio|orders?|sales|enquir|hey|team|admin|mail|office)/.test(x.email) ? 0 : 1);
  return { emails: emails.sort((a, b) => rank(a) - rank(b)).slice(0, 6) };
}

// ---------- trigger (recent launch / news) ----------
async function findTrigger(L: Ledger, ev: any, name: string, dom: string, onSite: string | undefined, url: string, city?: string, noSearch = false) {
  const r = noSearch ? null : await search(L, name + ' new launch opening collection', { max_results: 8, published_after: new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10) }).catch(() => null);
  const full = norm(name), first = full.split(' ')[0], dn = norm(dom.split('.')[0]);
  const named = (t: string) => t.includes(full) || (dn.length >= 5 && t.replace(/ /g, '').includes(dn)) || (first.length >= 5 && new RegExp('\\b' + first + '\\b').test(t));
  const hit = (r?.results || []).find((x: any) => { const t = norm(x.title + ' ' + (x.snippet || '')); if (!city) return host(x.url) === dom || host(x.url).endsWith('.' + dom) || (x.title + ' ' + (x.snippet || '')).toLowerCase().includes(dom.toLowerCase()); return named(t) && (host(x.url) === dom || (t.includes(norm(city)) && !/\b(\w+) based\b/.test(t.replace(norm(city) + ' based', '')))); });
  if (hit) { const id = ev('Recent: ' + hit.title, hit.url, host(hit.url), 'keenable-search', (hit.snippet || '').slice(0, 300)); return { trigger: hit.title.slice(0, 120) + (hit.published_at ? ' (' + hit.published_at.slice(0, 10) + ')' : ''), evidence_id: id }; }
  if (onSite && onSite.length > 8 && !/^(none|null|no )/i.test(onSite)) { const id = ev('On their homepage now: ' + onSite, url, host(url), 'keenable-fetch'); return { trigger: onSite.slice(0, 140), evidence_id: id }; }
  return null;
}

// ---------- geocode (OpenStreetMap Nominatim) ----------
// US: street-level only, inside the city area (New York five boroughs / Boston + Cambridge + Somerville + Brookline), never a centroid
async function geocodeUS(q: string, area: any) {
  q = q.replace(/,?\s*(\b(suite|ste|unit|apt|fl|floor)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)/gi, '').replace(/\([^)]*\)/g, ' ').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim();
  const parts = q.split(',').map(s => s.trim()); const zip = (q.match(/\b\d{5}\b/) || [])[0];
  for (const qq of [q, zip ? parts[0] + ', ' + zip : '', parts[0] + ', ' + (area?.city || parts[1] || '') + ', ' + (area?.state || '')].filter(Boolean)) {
    const j: any = await nominatim('addressdetails=1&limit=1&countrycodes=us&q=' + encodeURIComponent(qq));
    const x = j?.[0]; if (!x) continue; const a = x.address || {}; const precision = a.house_number ? 'street-number' : a.road ? 'street' : 'city';
    const lat = +(+x.lat).toFixed(6), lon = +(+x.lon).toFixed(6);
    if (precision !== 'city' && streetOk(qq, a) && (!area || (inArea(area, lat, lon) && areaOk(area, x.display_name)))) return { lat, lon, precision, source: 'nominatim: ' + x.display_name };
  }
  return null;
}
async function geocode(q: string) {
  const H = { 'user-agent': 'greenlight-hackathon/0.1' };
  try {
    for (const qq of [q, q.split(',').slice(-3).join(','), q.split(',').slice(-2).join(',')]) {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(qq), { headers: H, signal: AbortSignal.timeout(10000) });
      const j: any = await r.json(); if (j?.[0]) return { lat: +(+j[0].lat).toFixed(6), lon: +(+j[0].lon).toFixed(6), source: 'nominatim: ' + qq };
      await Bun.sleep(1100);
    }
  } catch {}
  return null;
}

// ---------- images ----------
export function upgradeUrl(u: string) {
  try {
    const x = new URL(u);
    if (/cdn\.shopify\.com|\/cdn\/shop\//.test(u)) { x.searchParams.delete('height'); x.searchParams.delete('crop'); x.searchParams.set('width', '2400'); x.pathname = x.pathname.replace(/_(\d+x\d*|\d*x\d+|small|medium|large|grande|compact)(?=\.\w+$)/, ''); return x.href; }
    if (/squarespace-cdn\.com/.test(u)) { x.searchParams.set('format', '2500w'); return x.href; }
    if (/wixstatic\.com/.test(u)) return u.replace(/\/v1\/.*$/, '');
    if (/\/wp-content\/uploads\//.test(u)) return u.replace(/-\d+x\d+(?=\.\w+$)/, '');
    return u;
  } catch { return u; }
}
async function dims(f: string) { const r = await sh(['identify', '-format', '%w %h\n', f + '[0]']); const [w, h] = r.out.trim().split(/\s+/).map(Number); return { w: w || 0, h: h || 0 }; }
async function download(u: string, f: string, ms = 30000) {
  const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('http ' + r.status); const b = Buffer.from(await r.arrayBuffer()); if (b.length < 3000) throw new Error('tiny'); await Bun.write(f, b); return b;
}
export async function collectImages(site: SiteCapture, prod: any, assets: string, name: string, log: any, fast = false) {
  const rawDir = ensure(assets + '/raw');
  const cands: { src: string; product?: string; area: number }[] = [];
  const push = (src: string, product?: string, area = 0) => { if (!src || /\.svg(\?|$)|data:|\.gif(\?|$)|logo|icon|favicon|payment|klarna|visa|mastercard|flag/i.test(src)) return; const key = src.replace(/[?#].*$/, ''); if (cands.some(c => c.src.replace(/[?#].*$/, '') === key)) return; cands.push({ src, product, area }); };
  for (const i of [...site.images].sort((a, b) => b.area - a.area)) if (i.area > 15000 || i.w >= 600) push(i.src, undefined, i.area);
  for (const p of prod.photos) push(p.src, p.product, 1);
  if (site.og_image) push(site.og_image, undefined, 0);
  const list = cands.slice(0, (site as any).fast ? 18 : 36);
  const got = await pool(list, (site as any).fast ? list.length : 8, async (c, i) => {
    const ext = (c.src.match(/\.(jpe?g|png|webp|avif)(\?|$)/i)?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
    const f = rawDir + '/' + String(i).padStart(2, '0') + '.' + ext; let used = upgradeUrl(c.src);
    const ms = (site as any).fast ? 10000 : 30000;
    try { await download(used, f, ms); } catch { used = c.src; await download(used, f, ms); }
    let file = f; const head = readFileSync(f).subarray(0, 16).toString('latin1');
    if (ext === 'avif' || ext === 'webp' || /ftypavif|WEBP/.test(head)) { const j = f.replace(/\.\w+$/, '') + '-c.jpg'; await sh(['convert', f + '[0]', '-quality', '92', j]); rmSync(f); file = j; }
    const d = await dims(file); const hash = createHash('md5').update(readFileSync(file)).digest('hex');
    return { file, src: used, product: c.product, w: d.w, h: d.h, hash };
  });
  const seenH = new Set<string>(); const usable = (got.filter(Boolean) as any[]).filter(g => { if (seenH.has(g.hash) || Math.max(g.w, g.h) < 500) return false; seenH.add(g.hash); return true; });
  usable.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  const sel = usable.slice(0, 24);
  log('images downloaded ' + got.filter(Boolean).length + ', usable size ' + usable.length);
  // LOOK: contact sheet -> Claude vision judges each photo
  let verdicts: any[] = [];
  if (sel.length) {
    const sheet = assets + '/contact-raw.jpg';
    await sh(['montage', ...sel.flatMap((s, i) => ['-label', String(i), s.file + '[0]']), '-tile', '6x', '-geometry', '300x300+6+6', '-pointsize', '28', '-background', '#222', '-fill', 'white', sheet]);
    try {
      const txt = await claude([await imageBlock(sheet), { type: 'text', text: 'Contact sheet of photos from the website of "' + name + '", numbered 0..' + (sel.length - 1) + ' (label under each). For a video ad we need real, clean, usable photos of their products or their place. For each number return {i, keep, kind, quality, note}: keep=true only for a sharp, well lit real photo of their product (packshot or lifestyle), their place, or their people at work; keep=false for graphics with lots of text, banners, logos, icons, collages, unrelated stock, near-duplicates (keep the better one), payment badges. kind: product|place|people|screenshot|logo|junk. quality 1-5 (5 = studio grade). note: 3-8 words of what it shows. JSON array only.' }], { model: fast ? HAIKU : OPUS, max_tokens: 3000 }); // --fast: Haiku picks (about 15 s faster)
      verdicts = parseJson<any[]>(txt) || [];
    } catch (e) { log('vision judge failed ' + e); }
  }
  const images: any[] = []; let n = 0;
  for (let i = 0; i < sel.length; i++) {
    const s = sel[i]; const v = verdicts.find(x => x.i === i);
    if (verdicts.length && (!v || !v.keep || !['product', 'place', 'people'].includes(v.kind))) continue;
    const ext = s.file.split('.').pop(); const nf = 'photo-' + String(++n).padStart(2, '0') + '.' + ext;
    copyFileSync(s.file, assets + '/' + nf);
    images.push({ file: 'assets/' + nf, source_url: s.src, kind: v?.kind || 'product', w: s.w, h: s.h, note: [v?.note, v?.quality ? 'q' + v.quality : '', s.product ? 'product: ' + s.product : '', verdicts.length ? '' : 'not vision-checked'].filter(Boolean).join('; ') || undefined, product: s.product, quality: v?.quality });
  }
  images.sort((a, b) => (b.quality || 0) - (a.quality || 0) || b.w * b.h - a.w * a.h);
  // logo
  let logo: string | undefined;
  for (const l of site.logos) {
    try {
      if (l.src === 'file:logo-inline.svg') { if (!logo) { await svgToPng(assets + '/logo-inline.svg', assets + '/logo.png'); if (existsSync(assets + '/logo.png')) logo = 'assets/logo.png'; } continue; }
      if (l.kind.startsWith('icon') && logo) continue;
      const isSvg = /\.svg(\?|$)/i.test(l.src); const f = assets + (isSvg ? '/logo.svg' : '/logo-src');
      const u = isSvg ? l.src.replace(/([?&])width=\d+&?/, '$1') : upgradeUrl(l.src); await download(u, f).catch(() => download(l.src, f));
      if (isSvg) { await svgToPng(f, assets + '/logo.png'); }
      else { await sh(['convert', f + '[0]', '-resize', '1200x1200>', assets + '/logo.png']); rmSync(f, { force: true }); }
      if (existsSync(assets + '/logo.png')) { const d = await dims(assets + '/logo.png'); if (d.w >= 64 || l.kind.startsWith('icon')) { logo = 'assets/logo.png'; if (!l.kind.startsWith('icon')) break; } }
    } catch {}
  }
  if (logo) { const d = await dims(assets + '/logo.png'); images.push({ file: logo, source_url: site.final_url, kind: 'logo', w: d.w, h: d.h }); }
  const kept = images.filter(i => i.kind !== 'logo').map(i => assets + '/' + i.file.replace('assets/', ''));
  if (kept.length) await sh(['montage', ...kept.map(f => f + '[0]'), '-tile', '6x', '-geometry', '260x260+4+4', '-background', '#111', assets + '/contact-kept.jpg']);
  return { images, logo };
}

// ---------- brand: fonts, measured colours, feel ----------
async function quantize(f: string, n = 6) {
  const r = await sh(['convert', f + '[0]', '-resize', '300x300', '-alpha', 'remove', '-colors', String(n), '-depth', '8', '-format', '%c', 'histogram:info:-']);
  return r.out.split('\n').map(l => { const m = l.match(/^\s*(\d+):.*?(#[0-9A-Fa-f]{6})/); return m ? { n: +m[1], hex: m[2].toLowerCase() } : null; }).filter(Boolean).sort((a: any, b: any) => b.n - a.n) as { n: number; hex: string }[];
}
function rgb(h: string) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
function dist(a: string, b: string) { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); }
async function measureBrand(site: SiteCapture, assets: string, logo: string | undefined, toneWords: string[] | undefined, name: string, log: any) {
  const shot = assets + '/screenshot-desktop.png';
  const fromShot = existsSync(shot) ? await quantize(shot, 8) : [];
  let fromLogo: any[] = [];
  if (logo) { const r = await sh(['convert', assets + '/logo.png', '-resize', '200x200', '-depth', '8', '-format', '%c', 'histogram:info:-']);
    const agg = new Map<string, number>();
    for (const l of r.out.split('\n')) { const m = l.match(/^\s*(\d+):\s*\(([^)]*)\)\s*(#[0-9A-Fa-f]{6,8})/); if (!m) continue; const a = m[2].split(',').map(s => parseFloat(s)); if (a.length >= 4 && a[3] < 128) continue; const hx = m[3].slice(0, 7).toLowerCase(); const q = '#' + rgb(hx).map(v => Math.min(255, Math.round(v / 24) * 24).toString(16).padStart(2, '0').slice(-2)).join(''); agg.set(q, (agg.get(q) || 0) + +m[1]); }
    fromLogo = [...agg.entries()].map(([hex, n]) => ({ hex, n })).sort((a, b) => b.n - a.n); }
  const colors: string[] = [];
  const add = (h?: string) => { if (h && /^#[0-9a-f]{6}$/.test(h) && !colors.some(c => dist(c, h) < 28)) colors.push(h); };
  site.css_colors.filter(c => c.role === 'background').slice(0, 2).forEach(c => add(c.color));
  site.css_colors.filter(c => c.role === 'text').slice(0, 1).forEach(c => add(c.color));
  fromLogo.slice(0, 2).forEach(c => add(c.hex));
  site.css_colors.filter(c => c.role === 'button').slice(0, 2).forEach(c => add(c.color));
  fromShot.slice(0, 4).forEach(c => add(c.hex));
  let feel: any = {};
  if (existsSync(shot)) {
    try {
      const blocks: any[] = [await imageBlock(shot)]; if (logo) blocks.push(await imageBlock(assets + '/logo.png'));
      feel = parseJson(await claude([...blocks, { type: 'text', text: 'Homepage screenshot (and logo) of "' + name + '". Measured colours: ' + colors.join(', ') + '. Fonts in CSS: ' + site.fonts.all.join(', ') + '. Return JSON {feel: [2-3 words for the feel of the brand], tone: "how it speaks, 6 words max", primary: "#hex the brand colour (from the measured list)", accent: "#hex", bg: "#hex", fg: "#hex", type_note: "what the type looks like, 8 words max"}.' }], { model: HAIKU, max_tokens: 600 })) || {};
    } catch (e) { log('feel failed ' + e); }
  }
  return { colors: colors.slice(0, 6), logo, tone: feel.tone || (toneWords || []).join(', ') || undefined, font_hint: [site.fonts.display, site.fonts.text].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' / ') || undefined,
    fonts: site.fonts, feel: feel.feel, roles: { primary: feel.primary, accent: feel.accent, bg: feel.bg, fg: feel.fg }, type_note: feel.type_note,
    measured: { css: site.css_colors, screenshot: fromShot.slice(0, 6).map(c => c.hex), logo: fromLogo.slice(0, 4).map((c: any) => c.hex) },
    screenshots: Object.fromEntries(Object.entries(site.shots).map(([k, v]) => [k, 'assets/' + v])) };
}

async function svgToPng(svg: string, png: string) {
  const { chromium } = await import('playwright-core');
  const b = await chromium.launch({ executablePath: process.env.GL_CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  try {
    const p = await b.newPage({ deviceScaleFactor: 4 });
    await p.setContent('<html><body style="margin:0;background:transparent"><img id="i" src="data:image/svg+xml;base64,' + readFileSync(svg).toString('base64') + '" style="height:150px;display:block"></body></html>');
    await p.waitForTimeout(300); const el = await p.$('#i'); if (el) await el.screenshot({ path: png, omitBackground: true });
  } finally { await b.close(); }
}
