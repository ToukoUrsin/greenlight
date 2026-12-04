// Refresh an existing dossier in place, without re-crawling: keeps every evidence id stable (only appends new ones).
//   bun hunter/cli.ts refresh SLUG[,SLUG...] | --all  [--no-geo] [--no-ads] [--no-llm]
// What it does (the independent review's blockers and majors):
//  - competitor_ads: replaced by the segment pool (hunter/lib/ads.ts): real segment businesses only, longest running first, creative thumbnail in assets/
//  - signals.trigger: kept only if an LLM check says the item is news by THIS business (else removed, score adjusted)
//  - history: Time Machine snapshots of a different business on the same domain are dropped (evidence entries stay so ids resolve)
//  - reviews: each tagged about_business / about / ad_safe; off-business quotes are dropped from reviews[] (evidence stays)
//  - brand.feel always a 3-word array; fonts cleaned (hash suffixes, system stacks) and mapped to Google Fonts in brand.font_hint
//  - lat/lon: street-level geocode from a sourced address, or removed with facts.geo_precision = 'city' (no fake pins)
//  - products with a kept photo first, workshops / gift cards / events last; city normalised
import { Ledger, search } from './keenable.ts';
import { claude, parseJson, imageBlock, HAIKU } from './llm.ts';
import { RUNS, now, host, norm, pool, daysSince, ccOf, usArea, inArea, areaOk, streetOk, nominatim, areaOf, geocodeAU, type CC } from './util.ts';
import { readPool, buildAdPool } from './ads.ts';
import { SEGMENTS } from './hunt.ts';
import { existsSync, readFileSync, writeFileSync, renameSync, copyFileSync, readdirSync } from 'fs';

const CENTROIDS = [[60.16662, 24.943541], [60.169857, 24.938379], [60.2052, 24.6522], [60.1699, 24.9384]];
let GF: Set<string> | null = null; let GFL: Map<string, string> | null = null;
async function googleFonts() {
  if (GF) return GF; const f = RUNS + '/hunter/google-fonts.json';
  try { if (!existsSync(f)) { (await import('fs')).mkdirSync(RUNS + '/hunter', { recursive: true }); const t = await (await fetch('https://fonts.google.com/metadata/fonts', { signal: AbortSignal.timeout(20000) })).text(); const j = JSON.parse(t.replace(/^\)\]\}'/, '')); writeFileSync(f, JSON.stringify((j.familyMetadataList || []).map((x: any) => [x.family, x.category]))); } } catch {}
  const list: [string, string][] = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : [];
  GF = new Set(list.map(x => x[0])); GFL = new Map(list.map(x => [x[0].toLowerCase().replace(/[^a-z0-9]/g, ''), x[0]])); return GF;
}
const SYSTEM = /^(-apple-system|system-ui|blinkmacsystemfont|segoe ui|roboto$|helvetica( neue)?|arial|sans-serif|serif|monospace|ui-sans-serif|ui-serif|apple color emoji|times( new roman)?|georgia|verdana|tahoma|inherit|initial)$/i;
export function cleanFont(f?: string) {
  if (!f) return undefined; let s = f.split(',')[0].replace(/["']/g, '').trim();
  if (/^wfont_|^font\d|^[a-f0-9]{16,}/i.test(s)) return undefined;
  s = s.replace(/[-_ ](?=[a-z0-9]*\d)[a-z0-9]{5,}$/i, '').replace(/[-_](w0\d|webfont|regular|light|bold|black|semibold|medium|italic|book|\d+pt.*)$/i, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  s = s.replace(/\b(W0\d|LT ?W0\d|Pro|Std)$/i, m => /pro|std/i.test(m) ? m : '').trim();
  if (!s || SYSTEM.test(s)) return undefined; return s;
}
async function toGoogle(f: string | undefined, typeNote: string | undefined): Promise<{ font?: string; exact: boolean }> {
  if (!f) return { exact: false }; await googleFonts(); const k = f.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (GFL!.has(k)) return { font: GFL!.get(k), exact: true };
  for (const [kk, v] of GFL!) if (k.startsWith(kk) && kk.length >= 4) return { font: v, exact: true };
  try { const t = await claude('Font family "' + f + '" is used on a website' + (typeNote ? ' (looks: ' + typeNote + ')' : '') + '. Name the single closest free Google Fonts family (exact family name as on fonts.google.com). Answer with the name only.', { model: HAIKU, max_tokens: 50 }); const n = t.trim().replace(/["'.]/g, ''); const kk = n.toLowerCase().replace(/[^a-z0-9]/g, ''); if (GFL!.has(kk)) return { font: GFL!.get(kk), exact: false }; } catch {}
  return { exact: false };
}
function feel3(x: any): string[] | undefined {
  if (!x) return undefined; const a = (Array.isArray(x) ? x : [x]).flatMap((s: string) => String(s).split(/\s*[,/;&]\s*|\s+and\s+/)).map((s: string) => s.trim().toLowerCase()).filter(Boolean);
  const u = [...new Set(a)]; return u.length ? u.slice(0, 3) : undefined;
}
async function geocode(q: string, cc: CC = 'FI') {
  try { const j: any = await nominatim('addressdetails=1&limit=1&countrycodes=' + cc.toLowerCase() + '&q=' + encodeURIComponent(q));
    if (j?.[0]) { const a = j[0].address || {}; const precision = a.house_number ? 'street-number' : a.road ? 'street' : (a.suburb || a.neighbourhood || a.quarter) && !a.road ? 'district' : 'city'; return { lat: +(+j[0].lat).toFixed(6), lon: +(+j[0].lon).toFixed(6), precision, display: j[0].display_name as string, addr: a }; } } catch {}
  return null;
}
const titleCity = (c?: string) => c ? c.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : c;
const WEAK_PRODUCT = /(workshop|course|kurssi|cupping|latte art|barista|lahjakortti|gift ?card|tasting|event|ticket|lippu|kurssit|toimitus|delivery|shipping|subscription box|tilaus)/i;

export async function refreshDossier(slug: string, o: { geo?: boolean; ads?: boolean; llm?: boolean; log?: (s: string) => void } = {}) {
  const log = o.log || ((s: string) => console.error('[refresh ' + slug + '] ' + s));
  const dir = RUNS + '/biz/' + slug; const f = dir + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8'));
  if (existsSync(dir + '/storyboard.json') && !(o as any).force && !(o as any).fromDossier) { log('frozen (storyboard exists); pass --force'); return { slug, changes: ['frozen'] }; }
  const L = new Ledger(); const changes: string[] = []; const llm = o.llm !== false;
  let max = Math.max(0, ...(d.evidence || []).map((e: any) => Number(String(e.id).replace(/\D/g, '')) || 0));
  const ev = (claim: string, source_url: string, source: string, via: string, quote?: string) => { const ex = d.evidence.find((e: any) => e.source_url === source_url && e.claim === claim); if (ex) return ex.id; const id = 'e' + (++max); d.evidence.push({ id, claim, ...(quote ? { quote } : {}), source_url, source, fetched_at: now(), via }); return id; };
  const evById = (id?: string) => d.evidence.find((e: any) => e.id === id);
  d.facts ||= {};
  if ((o as any).country && ccOf((o as any).country) === 'US' && ccOf(d) !== 'US') { d.country = 'US'; changes.push('country US'); }
  if ((o as any).country && ccOf((o as any).country) === 'AU' && ccOf(d) !== 'AU') { d.country = 'AU'; changes.push('country AU'); }
  const cc = (o as any).country && !['FI', 'US', 'AU'].includes(ccOf((o as any).country)) ? ccOf((o as any).country) : ccOf(d); const area = areaOf(cc, d.city);
  if (cc === 'US') { d.country = 'US'; d.language = 'en'; }
  if (cc === 'AU') { d.country = 'AU'; d.language = 'en'; }
  { const oc = (o as any).country ? ccOf((o as any).country) : cc; if (oc !== 'FI' && oc !== 'US' && oc !== 'AU') { d.country = oc; d.language = 'en'; } }
  // ---- segment: infer when the caller gave none (other lanes run `dossier URL` bare) ----
  if (llm && d.kind === 'smb' && (!d.segment || d.segment === 'unknown')) {
    const keys = Object.keys(SEGMENTS);
    const x = parseJson<any>(await claude('Business "' + d.name + '" (' + host(d.url) + '): ' + (d.one_liner || '') + '\nProducts: ' + (d.products || []).slice(0, 8).map((p: any) => p.name).join('; ') + '\n\nPick its segment from: ' + keys.join(', ') + '. If none fits, give a new short kebab-case segment (e.g. "gelato"). JSON {"segment": "..."}', { model: HAIKU, max_tokens: 100 }).catch(() => '')) || {};
    const s = String(x.segment || '').toLowerCase().replace(/[^a-z-]/g, '');
    if (s) { d.segment = s; d.facts.segment_set_by = 'hunter refresh (Fable 5.2, from one_liner + products; no segment was given)'; changes.push('segment ' + s); }
  }

  // ---- city, brand ----
  if (d.city && d.city !== titleCity(d.city)) { d.city = titleCity(d.city); changes.push('city'); }
  const b = d.brand ||= { colors: [] };
  if (llm && (!b.feel || !b.roles?.primary) && existsSync(dir + '/assets/screenshot-desktop.png')) {
    try { const small = '/tmp/gl-hunter-shot-' + slug + '.jpg'; await Bun.spawn(['convert', dir + '/assets/screenshot-desktop.png[0]', '-crop', '1440x1800+0+0', '-resize', '1200x1500>', '-quality', '85', small]).exited;
      const blocks: any[] = [await imageBlock(existsSync(small) ? small : dir + '/assets/screenshot-desktop.png')]; if (b.logo && existsSync(dir + '/' + b.logo)) { const lg = '/tmp/gl-hunter-logo-' + slug + '.png'; await Bun.spawn(['convert', dir + '/' + b.logo + '[0]', '-resize', '800x800>', lg]).exited; blocks.push(await imageBlock(existsSync(lg) ? lg : dir + '/' + b.logo)); }
      const x = parseJson<any>(await claude([...blocks, { type: 'text', text: 'Homepage screenshot (and logo) of "' + d.name + '". Measured colours: ' + (b.colors || []).join(', ') + '. Return JSON {feel: [exactly 3 single words for the feel of the brand], tone: "how it speaks, 6 words max", primary: "#hex brand colour (from the measured list)", accent: "#hex", bg: "#hex", fg: "#hex", type_note: "what the type looks like, 8 words max"}.' }], { model: HAIKU, max_tokens: 600 })) || {};
      if (!b.feel && x.feel) b.feel = x.feel; if (!b.roles?.primary && x.primary) b.roles = { primary: x.primary, accent: x.accent, bg: x.bg, fg: x.fg }; if (!b.type_note && x.type_note) b.type_note = x.type_note; if (!b.tone && x.tone) b.tone = x.tone; changes.push('brand feel/roles');
    } catch (e) { log('feel failed ' + e); }
  }
  const f3 = feel3(b.feel); if (JSON.stringify(f3) !== JSON.stringify(b.feel)) { b.feel = f3; changes.push('feel array'); }
  if (b.fonts) {
    const disp = cleanFont(b.fonts.display), text = cleanFont(b.fonts.text);
    const alls = [...new Set((b.fonts.all || []).map((x: string) => cleanFont(x)).filter(Boolean))] as string[];
    const D = disp || alls[0], T = text || alls.find(x => x !== D) || D;
    const fc = b.fonts_clean; const sticky = fc && fc.display === D && fc.text === T && (fc.display_google || fc.text_google);
    const [gd, gt] = sticky ? [{ font: fc.display_google, exact: fc.display_exact }, { font: fc.text_google, exact: fc.text_exact }] : await Promise.all([toGoogle(D, b.type_note), toGoogle(T, b.type_note)]);
    const hint = [gd.font, gt.font].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' / ') || undefined;
    b.fonts_clean = { display: D, text: T, display_google: gd.font, text_google: gt.font, display_exact: gd.exact, text_exact: gt.exact };
    if (hint !== b.font_hint) { b.font_hint = hint; changes.push('font_hint ' + hint); }
  }

  // ---- products: photographed products first, workshops/gift cards last ----
  if (Array.isArray(d.products) && d.products.length) {
    const rank = (p: any) => (p.image ? 0 : 2) + (WEAK_PRODUCT.test(p.name || '') ? 4 : 0);
    const sorted = [...d.products].sort((a, b) => rank(a) - rank(b));
    if (sorted.map((p: any) => p.name).join('|') !== d.products.map((p: any) => p.name).join('|')) { d.products = sorted; changes.push('products order'); }
  }

  // ---- Meta Ad Library country wording ----
  const ctry = (d.own_ads?.source_url || '').match(/country=([A-Z]+)/)?.[1] || ccOf(d);
  d.signals.why = (d.signals.why || []).map((w: string) => w.replace('Meta Ad Library (FI)', 'Meta Ad Library (' + (ctry === 'ALL' ? 'all countries' : ctry) + ')'));

  const tasks: Promise<any>[] = [];
  // ---- US dossier whose own ads were read in another country's Ad Library (built before --country US): read them again with country=US ----
  const reCC = new RegExp('country=' + cc);
  if (cc !== 'FI' && o.ads !== false && d.kind === 'smb' && (!reCC.test(d.own_ads?.source_url || '') || !/keyword_exact_phrase/.test(d.own_ads?.source_url || '') || d.own_ads?.read_ok === false || !d.own_ads?.domain_read)) tasks.push((async () => {
    const { readAds } = await import('./dossier.ts');
    const r = await readAds(L, ev, d.name, d.segment || 'unknown', 'smb', log, host(d.url), true, cc).catch(() => null);
    const prevUS = reCC.test(d.own_ads?.source_url || '') && d.own_ads?.read_ok !== false ? (d.own_ads?.ads || []) : [];
    if (r?.own && prevUS.length) { // never lose an ad a hunter already verified in the US Library: union by Library ID
      const ids = new Set(r.own.ads.map((a: any) => String(a.id || a.library_id))); const keep = prevUS.filter((a: any) => (a.id || a.library_id) && !ids.has(String(a.id || a.library_id)));
      if (keep.length) { r.own.ads.push(...keep); r.own.running = Math.max(r.own.running + keep.length, d.own_ads?.running || 0); r.own.has_video_ads = r.own.has_video_ads || keep.some((a: any) => a.format === 'video'); (r.own as any).kept_from_previous = keep.length; }
      else if ((d.own_ads?.running || 0) > r.own.running) { r.own.running = d.own_ads.running; (r.own as any).kept_from_previous = 'count'; } }
    if (r?.own) { d.own_ads_dropped = [...(d.own_ads_dropped || []), { ...d.own_ads, reason: 'read in the ' + ((d.own_ads?.source_url || '').match(/country=([A-Z]+)/)?.[1] || '?') + ' Ad Library; replaced by country=' + cc }]; d.own_ads = r.own; d.signals.no_video_ads = !r.own.has_video_ads;
      d.signals.why = (d.signals.why || []).filter((w: string) => !/Meta Ad Library \(|Meta ads but no video|Already runs video ads/.test(w)); d.signals.why.unshift(r.own.has_video_ads ? 'Already runs video ads (' + r.own.running + ' ads)' : r.own.running === 0 ? 'No ads running in the Meta Ad Library (' + cc + ')' : 'Runs ' + r.own.running + ' Meta ads but no video'); changes.push('own ads re-read (' + cc + '): ' + r.own.running); }
  })());
  // ---- trigger check ----
  if (llm && d.signals?.trigger && !d.signals.trigger_checked) tasks.push((async () => {
    const e = d.evidence.find((x: any) => /^(Recent: |On their homepage now)/.test(x.claim) && (d.signals.trigger.startsWith(x.claim.replace(/^Recent: /, '').slice(0, 30)) || x.claim.includes(d.signals.trigger.slice(0, 30))));
    const x = parseJson<any>(await claude('Business: "' + d.name + '" (' + host(d.url) + '), ' + (d.one_liner || '') + (d.city ? ', ' + d.city : '') + '.\nCandidate trigger: "' + d.signals.trigger + '"' + (e ? '\nSource: ' + e.source_url + '\nSnippet: ' + (e.quote || '') : '') + '\n\nToday is ' + new Date().toISOString().slice(0, 10) + '. Answer two things. same: is it BY THIS SAME business (not a different company with a similar name, not a directory or financial listing, not someone else\'s event)? recent: is it a current or recent new thing (product, collection, menu, opening, release, feature), not an anniversary or award from past years and not a date that has already passed months ago? JSON {"same": boolean, "recent": boolean, "en": "the new thing in plain English, max 12 words"}', { model: HAIKU, max_tokens: 300 }).catch(() => '')) || {};
    const own = !!e && (host(e.source_url) === host(d.url) || host(e.source_url).endsWith('.' + host(d.url)));
    if (x.same !== undefined || x.recent !== undefined) x.ok = x.recent !== false && (x.same !== false || own);
    { // deterministic staleness guard: every year named is past, or a dd.mm.yyyy date is over 30 days ago
      const txt = d.signals.trigger + ' ' + (x.en || ''); const yNow = new Date().getUTCFullYear();
      const yrs = [...txt.matchAll(/\b(19[89]\d|20[0-4]\d)\b/g)].map(m => +m[1]); if (yrs.length && Math.max(...yrs) < yNow) x.ok = false;
      for (const m of txt.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(20\d\d)\b/g)) if (Date.UTC(+m[3], +m[2] - 1, +m[1]) < Date.now() - 30 * 864e5) x.ok = false; }
    if (x.ok === false) { d.signals.trigger_checked = true; changes.push('trigger dropped: ' + d.signals.trigger.slice(0, 60)); d.signals.trigger_rejected = d.signals.trigger; delete d.signals.trigger; delete d.signals.trigger_en; delete d.signals.trigger_evidence_id; d.signals.why = d.signals.why.filter((w: string) => !w.startsWith('Fresh trigger')); d.signals.score = Math.max(0, (d.signals.score || 0) - 6); }
    else if (x.ok && x.en) { d.signals.trigger_en = x.en; d.signals.trigger_checked = true; if (e) d.signals.trigger_evidence_id = e.id; }
  })());
  // ---- history: same business? ----
  if (llm && d.history?.some((h: any) => !h.same_business_checked)) tasks.push((async () => {
    const x = parseJson<any[]>(await claude('Today the website ' + host(d.url) + ' belongs to "' + d.name + '": ' + (d.one_liner || '') + '\nArchived homepage snapshots of that domain:\n' + d.history.map((h: any, i: number) => i + ' (' + h.as_of.slice(0, 10) + '): headline "' + (h.headline || '') + '"; ' + (h.note || '')).join('\n') + '\n\nFor each, is it the SAME business (same brand, an earlier version of it) or a different owner / unrelated site / parked domain? JSON array [{"i": n, "same": boolean}]', { model: HAIKU, max_tokens: 600 }).catch(() => '')) || [];
    const drop = new Set(x.filter(y => y && y.same === false).map(y => y.i));
    if (x.length) for (const h of d.history) h.same_business_checked = true;
    if (drop.size) { d.history_dropped = [...(d.history_dropped || []), ...d.history.filter((_: any, i: number) => drop.has(i)).map((h: any) => ({ ...h, reason: 'different business on the same domain' }))]; d.history = d.history.filter((_: any, i: number) => !drop.has(i)); changes.push('history dropped ' + drop.size); }
  })());
  // ---- reviews: about the business? usable in an ad? ----
  if (llm && d.reviews?.some((r: any) => r.about === undefined)) tasks.push((async () => {
    const x = parseJson<any[]>(await claude('Business: "' + d.name + '" (' + host(d.url) + '): ' + (d.one_liner || '') + '.\nQuotes found on the web (with source):\n' + d.reviews.map((r: any, i: number) => i + ' [' + r.source_url + ', ' + (r.sentiment || '?') + ']: ' + r.quote + (r.translation_en ? ' (EN: ' + r.translation_en + ')' : '')).join('\n') + '\n\nEach quote was extracted from a page (URL given) that was already checked to be about this business, so most quotes need not name it. For each: about_business = false ONLY if the quote clearly concerns a different business or product, or is not an opinion at all (else true); about = product|place|service|price|other; ad_safe = positive, specific, about its core products or place, no profanity or complaint, fine to show as a customer quote in its ad. JSON array [{"i": n, "about_business": boolean, "about": "...", "ad_safe": boolean}]', { model: HAIKU, max_tokens: 1500 }).catch(() => '')) || [];
    if (!x.length) return; const off: any[] = [];
    d.reviews = d.reviews.filter((r: any, i: number) => { const y = x.find(z => z?.i === i); if (!y) return true; r.about = y.about; r.ad_safe = !!y.ad_safe && r.sentiment !== 'negative'; if (y.about_business === false) { r.about_business = false; r.ad_safe = false; if (d.kind === 'tech') { off.push(r); return false; } } return true; }); // SMB quotes were already checked against their whole source page at extraction: tag, never drop
    if (off.length) { d.reviews_dropped = [...(d.reviews_dropped || []), ...off.map(r => ({ ...r, reason: 'not about this business' }))]; changes.push('reviews dropped ' + off.length); }
    d.reviews.sort((a: any, b: any) => (b.ad_safe ? 1 : 0) - (a.ad_safe ? 1 : 0));
    changes.push('reviews tagged (' + d.reviews.filter((r: any) => r.ad_safe).length + ' ad_safe)');
  })());
  // ---- geo: street-level or nothing ----
  const isCentroid = d.lat != null && CENTROIDS.some(([a, c]) => Math.abs(d.lat - a) < 1e-4 && Math.abs(d.lon - c) < 1e-4);
  const outside = cc !== 'FI' && d.lat != null && (!inArea(area, d.lat, d.lon) || !areaOk(area, d.facts?.address, String(d.facts?.geocoder || '').replace(/^nominatim:\s*/, '')));
  const weakGeo = d.kind === 'smb' && (cc !== 'FI' ? (d.lat == null || outside || !['street-number', 'street'].includes(d.facts.geo_precision)) : (d.lat == null || isCentroid || !/\d/.test(d.facts.address || '') || /nominatim:\s+\d|nominatim:\s+Helsinki/.test(d.facts.geocoder || '')) && d.facts.geo_precision !== 'street-number');
  if (o.geo !== false && weakGeo) tasks.push((async () => {
    let addr = /\d/.test(d.facts.address || '') ? d.facts.address : undefined; let src = d.facts.address_source || d.url;
    if (!addr) {
      const r = await search(L, cc !== 'FI' ? d.name + ' ' + (d.city || '') + ' ' + (area?.st || '') + ' street address' : d.name + ' ' + (d.city || 'Helsinki') + ' osoite address', { max_results: 8, snippet_max_length: 600 }).catch(() => null);
      const res = (r?.results || []).filter((y: any) => norm(y.title + ' ' + y.snippet).includes(norm(d.name).split(' ')[0]));
      if (res.length) { const x = parseJson<any>(await claude('Find the street address (street name + number, postal code, city) of the business "' + d.name + '" (' + host(d.url) + ') in these search results. Only an address clearly given for this business; null if none.\n' + res.map((y: any, i: number) => i + ' ' + y.url + '\n' + y.title + '\n' + y.snippet).join('\n\n') + '\nJSON {"address": string|null, "i": index of the result it came from}', { model: HAIKU, max_tokens: 300 }).catch(() => '')) || {};
        if (x.address && /\d/.test(x.address) && res[x.i]) { addr = x.address; src = res[x.i].url; } }
    }
    let g: any = null;
    if (addr && cc === 'US') { // US: "123 Main St, Brooklyn, NY 11201"; street-level and inside the city area, else no pin
      const parts = addr.replace(/,?\s*(\b(suite|ste|unit|apt|fl|floor)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)/gi, '').replace(/\([^)]*\)/g, ' ').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim().split(',').map((s: string) => s.trim()).filter(Boolean); const first = parts[0]; const zip = (addr.match(/\b\d{5}\b/) || [])[0]; const loc = parts.find((p: string, i: number) => i > 0 && !/\d{5}/.test(p) && !/^(NY|MA|CA|New York|Massachusetts|California|USA|US|United States)$/i.test(p) && !/^(suite|ste|apt|unit|fl|floor|#)/i.test(p)) || area?.city || d.city;
      for (const q of [zip ? first + ', ' + zip : '', first + ', ' + loc + ', ' + (area?.state || ''), addr].filter(Boolean)) { g = await geocode(q, 'US'); if (g && (g.precision === 'street-number' || g.precision === 'street') && inArea(area, g.lat, g.lon) && areaOk(area, g.display) && streetOk(q, g.addr)) break; g = null; }
      if (!g) addr = undefined as any;
    }
    if (addr && cc === 'AU') { // AU: "45 King St, Newtown NSW 2042"; street-level and inside Greater Sydney / Melbourne, else no pin
      g = await geocodeAU(addr, area, { suburb: d.facts?.locality }); if (!g) addr = undefined as any;
    }
    if (addr && cc === 'FI') { const first = addr.split(',')[0].trim(); const sn = (first.match(/^(.+?\s\d+)/) || [])[1]; const pc = (addr.match(/\b\d{5}\b/) || [])[0];
      const variants = [sn && pc ? sn + ', ' + pc : '', sn ? sn + ', ' + (d.city || 'Helsinki') : ''].filter(Boolean);
      for (const q of variants) { g = await geocode(q); if (g && (g.precision === 'street-number' || g.precision === 'street')) break; g = null; await Bun.sleep(1100); }
    }
    if (addr && !g && cc === 'FI') { const clean = addr.replace(/\b([A-H]|rak\.?|LH|krs)\s*\d*\b(?=[ ,])/gi, ' ').replace(/\s+\d+\s*(?=,)/, m => m).replace(/\s+/g, ' ');
      for (const q of [addr, clean, clean.replace(/\b\d{5}\b,?/, ''), clean.split(',')[0] + ', ' + (d.city || 'Helsinki')]) { g = await geocode(q); if (g && g.precision !== 'city' && g.precision !== 'district') break; await Bun.sleep(1100); } }
    if (g && (g.precision === 'street-number' || g.precision === 'street')) { d.lat = g.lat; d.lon = g.lon; d.facts.address = addr; d.facts.address_source = src; d.facts.geocoder = 'nominatim: ' + g.display; d.facts.geo_precision = g.precision; d.facts.geo_evidence_id = ev('Address: ' + addr, src, host(src), src === d.url ? 'keenable-fetch' : 'keenable-search'); changes.push('geo ' + g.precision + ' ' + addr); }
    else if (cc !== 'FI') { if (d.lat != null) changes.push('geo removed (not street-level inside ' + (area?.city || d.city) + ')'); delete d.lat; delete d.lon; d.facts.geo_precision = 'city'; }
    else if (d.lat != null && /^nominatim:\s+\d{5}/.test(d.facts.geocoder || '')) { d.facts.geo_precision = 'postcode'; changes.push('geo postcode-level kept'); }
    else if (isCentroid || d.lat == null || /Helsinki, (Suomi|Finland)$/.test(d.facts.geocoder || '')) { if (d.lat != null) changes.push('geo removed (city-level only)'); delete d.lat; delete d.lon; d.facts.geo_precision = 'city'; }
    else { d.facts.geo_precision = 'district'; changes.push('geo district-level kept'); }
  })());
  await Promise.all(tasks);

  // ---- competitor ads from the segment pool ----
  if (o.ads !== false && d.kind === 'smb' && d.segment && d.segment !== 'unknown' && !readPool(d.segment, cc) && !(o as any).fast && cc === 'FI') { log('building ad pool for ' + d.segment); await buildAdPool(d.segment, { log }).catch(e => log('ad pool failed ' + e)); }
  const P = o.ads !== false ? readPool(d.segment, cc) : null;
  if (P?.ads?.length) {
    const dn = host(d.url); const mine = (a: any) => a.advertiser_domain === dn || dn.endsWith(a.advertiser_domain) || a.advertiser_domain.endsWith(dn);
    const pick = P.ads.filter((a: any) => !mine(a)).slice(0, 6);
    const old = d.competitor_ads || [];
    d.competitor_ads = pick.map((a: any) => {
      let image: string | undefined; if (a.image_file && existsSync(a.image_file) && Bun.file(a.image_file).size > 6000) { image = 'assets/compad-' + a.library_id + '.jpg'; copyFileSync(a.image_file, dir + '/' + image); }
      const prev = old.find((c: any) => c.source_url === a.source_url);
      const id = prev?.evidence_id || ev('Active Meta ad by ' + a.advertiser + ' (' + a.advertiser_domain + '), running ' + a.days_running + ' days since ' + a.started + ' (' + a.format + ')', a.source_url, 'facebook.com/ads/library', 'keenable-fetch', a.text);
      return { advertiser: a.advertiser, advertiser_domain: a.advertiser_domain, sells: a.sells, started: a.started, days_running: daysSince(a.started), text: a.text, format: a.format, image, source_url: a.source_url, landing: a.landing, search_url: a.search_url, evidence_id: id };
    }).sort((x: any, y: any) => (y.days_running || 0) - (x.days_running || 0));
    d.competitor_ads_dropped = old.filter((c: any) => !d.competitor_ads.some((n: any) => n.source_url === c.source_url)).map((c: any) => ({ advertiser: c.advertiser, source_url: c.source_url, evidence_id: c.evidence_id, reason: 'not a ' + d.segment + ' business or shorter-running than the segment pool' }));
    changes.push('competitor_ads from pool, longest ' + (d.competitor_ads[0]?.days_running ?? '-') + ' d');
  } else if (d.competitor_ads?.length) {
    for (const c of d.competitor_ads) { const { cleanAdText } = await import('./ads.ts'); c.text = cleanAdText(c.text); }
    d.competitor_ads.sort((x: any, y: any) => (y.days_running || 0) - (x.days_running || 0));
  }
  const top = d.competitor_ads?.[0];
  d.signals.why = (d.signals.why || []).filter((w: string) => !/^Competitors keep ads running|^A competitor has run/.test(w));
  if (top?.days_running >= 60) d.signals.why.push('A competitor has run the same ad for ' + top.days_running + ' days (' + top.advertiser + ')');

  d.keenable.calls += L.calls; d.keenable.cost_usd = Math.round(((d.keenable.cost_usd || 0) + L.cost) * 10000) / 10000; if (L.calls) (d.keenable.features ||= []).includes('search') || d.keenable.features.push('search');
  if (L.calls && existsSync(dir + '/keenable_log.json')) { const kl = JSON.parse(readFileSync(dir + '/keenable_log.json', 'utf8')); kl.entries.push(...L.entries); kl.calls = kl.entries.length; kl.cost_usd = Math.round(kl.entries.reduce((a: number, e: any) => a + e.cost_usd, 0) * 10000) / 10000; writeFileSync(dir + '/keenable_log.json', JSON.stringify(kl, null, 2)); }
  d.refreshed_at = now(); d.refresh_changes = changes;
  writeFileSync(f + '.tmp', JSON.stringify(d, null, 2)); renameSync(f + '.tmp', f);
  log(changes.join('; ') || 'no change');
  return { slug, changes };
}

export function hunterSlugs() {
  const B = RUNS + '/biz'; return readdirSync(B).filter(s => !s.startsWith('_') && existsSync(B + '/' + s + '/dossier.json')).filter(s => { try { const d = JSON.parse(readFileSync(B + '/' + s + '/dossier.json', 'utf8')); return d.slug === s && d.keenable?.calls > 0 && !d.standin; } catch { return false; } });
}
export async function refreshMany(slugs: string[], o: any = {}) { return pool(slugs, Number(o.concurrency || 6), s => refreshDossier(s, o).catch(e => ({ slug: s, error: String(e).slice(0, 200) }))); }
