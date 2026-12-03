// Time Machine data + pictures for the dossier "timemachine" beat.
// Usage: nice -n 10 bun world/tools/dossier/timemachine.ts [slug ...] [--force] [--today-only]
// (default: the show businesses in world/public/data/show.json)
// For each business:
//  - reads RUNS/biz/<slug>/dossier.json history[] (the hunter's Keenable Time Machine captures) and keenable_log.json (the logged calls)
//  - re-requests each capture through Keenable /v1/time-machine/fetch (same url + as_of): the archived page text Keenable returns
//  - renders the same timestamp from the Wayback Machine in the lane's GPU browser (CDP, never a Chrome on the box): the id-less "if_" form,
//    any archive toolbar / donation banner removed by selector, per-visitor popups hidden; picture ${VW}x${VH}, top of page
//  - renders the live page today the same way (falls back to the hunter's own screenshot when the site blocks the browser)
//  - records for every picture the visible text blocks with their boxes, and computes "what changed" as the phrases that are verbatim on one
//    page and absent from the other's full text (and the reverse), each with the box it sits in on the picture
//  - writes world/public/data/dossier/tm-<slug>.json + pictures in /bulk3/runs/arctichack/world/media/dossier/tm/<slug>/
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, copyFileSync, unlinkSync } from 'fs';
import { homedir } from 'os';
import puppeteer from '../../node_modules/puppeteer-core';

const RUNS = '/bulk3/runs/arctichack';
const WORLD = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const OUT_DATA = WORLD + '/public/data/dossier';
const OUT_MEDIA = RUNS + '/world/media/dossier/tm';
const VW = 1280, VH = 1340;
let KEY = ''; try { KEY = JSON.parse(readFileSync(homedir() + '/.keenable/config.json', 'utf8')).api_key; } catch {} // read at run time, never written out
const FORCE = process.argv.includes('--force'); // replace a picture even when the new render is not better
const ONLY = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',') || null; // re-render only these capture dates (YYYY-MM-DD), keep the rest as they are
const RECOMPUTE = process.argv.includes('--recompute') || !!ONLY; // no rendering: marks, rows and the conclusion again from the JSON that is there
// pictures looked at by eye and refused (archive chrome, block page, unstyled, missing hero): { "<slug>": { "<as_of date>": "why" } }
const REVIEW: Record<string, Record<string, string>> = existsSync(OUT_MEDIA + '/review.json') ? JSON.parse(readFileSync(OUT_MEDIA + '/review.json', 'utf8')) : {};
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const slugs = args.length ? args : Object.values(JSON.parse(readFileSync(WORLD + '/public/data/show.json', 'utf8')).biz as Record<string, string>);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (iso: string) => MON[+iso.slice(5, 7) - 1] + ' ' + iso.slice(0, 4);
const ts14 = (iso: string) => iso.replace(/\D/g, '').slice(0, 14);
const iso14 = (t: string) => t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8) + 'T' + t.slice(8, 10) + ':' + t.slice(10, 12) + ':' + t.slice(12, 14) + 'Z';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function keenable(path: string, body: any) {
  if (!KEY) throw new Error('no keenable key');
  for (let i = 0; i < 4; i++) {
    const r = await fetch('https://api.keenable.ai' + path, { method: 'POST', headers: { 'X-API-Key': KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) }).catch(() => null);
    if (r && r.status === 429) { await sleep(1500 + Math.random() * 2000); continue; }
    if (!r || r.status >= 500) { await sleep(1500); continue; }
    const t = await r.text(); if (!r.ok) throw new Error('keenable ' + path + ' ' + r.status + ' ' + t.slice(0, 200));
    return JSON.parse(t);
  }
  throw new Error('keenable ' + path + ' failed');
}

async function cdxNear(url: string, at: string, days = 400) {
  const host = url.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  const t = Date.parse(at), f = new Date(t - days * 864e5).toISOString(), to = new Date(t + days * 864e5).toISOString();
  const out: { ts: string; original: string }[] = [];
  for (const h of [host, 'www.' + host]) {
    const q = 'http://web.archive.org/cdx/search/cdx?url=' + h + '/&from=' + ts14(f) + '&to=' + ts14(to) + '&output=json&fl=timestamp,original,statuscode,mimetype&filter=statuscode:200&filter=mimetype:text/html';
    for (let k = 0; k < 2; k++) { try { const r = await fetch(q, { signal: AbortSignal.timeout(30000) }); if (r.ok) { const j: any = await r.json(); for (const row of j.slice(1)) out.push({ ts: row[0], original: row[1] }); break; } } catch {} await sleep(1500); }
  }
  return out.sort((a, b) => Math.abs(Date.parse(iso14(a.ts)) - t) - Math.abs(Date.parse(iso14(b.ts)) - t));
}

let browser: any = null;
// the lane's GPU browser on a Verda machine (CDP tunnelled to the box). Never launch Chrome on the box, never close this browser: disconnect only.
const launch = async () => browser ??= await puppeteer.connect({ browserURL: 'http://127.0.0.1:49322', defaultViewport: { width: VW, height: VH } });

// runs in the page: strips what is not the site (archive chrome, per-visitor popups), then reads the page
const CLEAN = () => {
  // 1. Wayback chrome: toolbar, donation banner, print header
  for (const el of Array.from(document.querySelectorAll('#wm-ipp-base, #wm-ipp, #wm-ipp-print, #donato, #wm-ipp-inside, .wb-autocomplete-suggestions, #wm-capinfo')) as HTMLElement[]) el.remove();
  // 2. per-visitor dialogs (cookie consent, newsletter popups, chat bubbles): hidden, never clicked
  const vw = innerWidth, vh = innerHeight, bodyLen = (document.body?.innerText || '').length || 1;
  const hidden: string[] = [];
  for (const el of Array.from(document.querySelectorAll('body *')) as HTMLElement[]) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') continue;
    const fixed = cs.position === 'fixed' || cs.position === 'sticky';
    if (!fixed && !(+cs.zIndex > 999)) continue;
    const r = el.getBoundingClientRect(); const txt = el.innerText || '';
    const area = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / (vw * vh);
    const consent = /cookie|privacy choices|consent|evästee|tietosuoja|gdpr/i.test(txt) && txt.length < 1500;
    const popup = cs.position === 'fixed' && area > 0.2 && txt.length < bodyLen * 0.4 && r.top > -5 && !/^(HEADER|NAV)$/.test(el.tagName) && !el.querySelector('nav, header');
    const widget = /klaviyo|privy|justuno|popup|modal|chat|intercom|gorgias|tidio|zendesk|shopify-chat|newsletter-pop|userway|uwy|acsb|accessib/i.test((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')) && cs.position === 'fixed';
    if (consent || popup || widget) { el.style.setProperty('display', 'none', 'important'); hidden.push(el.tagName + '#' + el.id + '.' + String(el.className).slice(0, 60)); }
  }
  for (const el of Array.from(document.querySelectorAll('.uwy, .uai, [class*="userway"], [id*="userway"]')) as HTMLElement[]) el.style.setProperty('display', 'none', 'important');
  for (const el of Array.from(document.querySelectorAll('[role=dialog], [aria-modal=true], iframe[title*="chat" i], iframe[id*="chat" i], .needsclick[role=dialog]')) as HTMLElement[]) { el.style.setProperty('display', 'none', 'important'); }
  document.documentElement.style.setProperty('overflow', 'visible', 'important'); document.body.style.setProperty('overflow', 'visible', 'important');
  window.scrollTo(0, 0);
  return hidden;
};
// archived pages only: pictures the page loads lazily by script (data-bgset, data-src) point at the live CDN and never arrive in the archive.
// Each is loaded from the archive's own copy of that file (same capture time, "im_" form), trying the sizes the page itself lists; when the archive
// has none, from the business's own CDN, which still serves the very file the archived page names. What was used is returned and kept in the JSON.
const FIXLAZY = async (ts: string) => {
  // the slideshow: stop it on its first slide (what the page leads with), so every picture shows the same position
  try { const jq = (window as any).jQuery; if (jq && jq.fn && jq.fn.slick) jq('.slick-initialized').each(function (this: any) { try { jq(this).slick('slickPause'); jq(this).slick('slickGoTo', 0, true); } catch {} }); } catch {}
  const abs = (u: string) => (u.startsWith('//') ? 'https:' + u : u).replace(/^https?:\/\/web\.archive\.org\/web\/\d+[a-z_]*\//, '');
  const tryLoad = (u: string) => new Promise<boolean>((res) => { const i = new Image(); const to = setTimeout(() => res(false), 9000); i.onload = () => { clearTimeout(to); res(i.naturalWidth > 40) }; i.onerror = () => { clearTimeout(to); res(false) }; i.src = u; });
  const pick = async (cands: string[]) => {
    if (ts) for (const c of cands) { const u = 'https://web.archive.org/web/' + ts + 'im_/' + abs(c); if (await tryLoad(u)) return { url: u, from: 'archive' }; }
    for (const c of cands.slice(0, 2)) { const u = abs(c); if (await tryLoad(u)) return { url: u, from: 'their CDN (file named by the archived page)' }; }
    return null;
  };
  const order = (set: string) => { const xs = set.split(',').map(s => s.trim().split(/\s+/)).filter(p => p[0]).map(p => ({ u: p[0], w: parseInt(p[1]) || 0 })); const want = 1296; return xs.sort((a, b) => Math.abs(a.w - want) - Math.abs(b.w - want) + (a.w < 700 ? 2000 : 0) - (b.w < 700 ? 2000 : 0)).map(x => x.u).slice(0, 7); };
  const fixed: any[] = [];
  const jobs: Promise<void>[] = [];
  for (const el of Array.from(document.querySelectorAll('[data-bgset]')).slice(0, 10) as HTMLElement[]) jobs.push((async () => {
    const got = await pick(order(el.getAttribute('data-bgset') || '')); if (!got) { fixed.push({ el: 'bg', ok: false, first: (el.getAttribute('data-bgset') || '').split(/\s/)[0] }); return; }
    el.style.backgroundImage = 'url("' + got.url + '")'; el.style.backgroundSize = 'cover'; el.style.opacity = '1'; el.classList.remove('lazyload', 'lazyloading'); el.classList.add('lazyloaded'); fixed.push({ el: 'bg', ok: true, ...got });
  })());
  for (const im of Array.from(document.images).filter(i => !(i.complete && i.naturalWidth > 0)).slice(0, 40)) jobs.push((async () => {
    const cands: string[] = []; const dss = im.getAttribute('data-srcset') || im.getAttribute('srcset') || ''; if (dss) cands.push(...order(dss));
    const ds = im.getAttribute('data-src'); if (ds) for (const w of ['1080', '720', '540']) cands.push(ds.replace('{width}', w));
    if (im.getAttribute('src')) cands.push(im.getAttribute('src')!);
    if (!cands.length) return;
    const got = await pick(cands); if (!got) { fixed.push({ el: 'img', ok: false, first: cands[0].slice(0, 160) }); return; }
    im.removeAttribute('srcset'); im.removeAttribute('sizes'); im.src = got.url; im.style.opacity = '1'; im.classList.remove('lazyload', 'lazyloading'); im.classList.add('lazyloaded'); fixed.push({ el: 'img', ok: true, ...got });
  })());
  await Promise.all(jobs);
  return fixed;
};
const READ = () => {
  const vw = innerWidth, vh = innerHeight;
  let rules = 0; for (const s of Array.from(document.styleSheets)) { try { rules += (s as any).cssRules.length } catch { rules += 1 } }
  const own = Array.from(document.querySelectorAll('link[rel=stylesheet]')).filter((l: any) => !/web-static\.archive\.org|fonts\.googleapis|typekit/.test(l.href));
  const ownOk = own.filter((l: any) => { try { return l.sheet && l.sheet.cssRules.length > 0 } catch { return true } }).length;
  const imgs = Array.from(document.images).filter(i => { const r = i.getBoundingClientRect(); return r.top < vh && r.width > 40 });
  const txt = (document.body?.innerText || '').trim();
  // text blocks: elements that carry text of their own, with their box on the picture
  const blocks: any[] = []; const seen = new Set<string>();
  for (const el of Array.from(document.querySelectorAll('body *')) as HTMLElement[]) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|OPTION|SELECT|TEXTAREA|SVG|PATH)$/i.test(el.tagName)) continue;
    let ownText = ''; for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) ownText += n.textContent;
    if (ownText.replace(/\s+/g, ' ').trim().length < 3) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.2) continue;
    const t = (el.innerText || '').replace(/\s+/g, ' ').trim(); if (t.length < 3 || t.length > 140) continue;
    // box of the text itself (not the block it sits in)
    const range = document.createRange(); range.selectNodeContents(el); const r = range.getBoundingClientRect();
    if (r.width < 8 || r.height < 6) continue;
    // covered by something else (a slide of a carousel that is not showing)?
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2; let shown = true;
    if (cx >= 0 && cx < vw && cy >= 0 && cy < vh) { const top = document.elementFromPoint(cx, cy); shown = !!top && (el.contains(top) || top.contains(el)); }
    const inView = r.left >= -2 && r.right <= vw + 2 && r.top >= 0 && r.bottom <= vh && shown;
    const key = t.toLowerCase() + '|' + Math.round(r.top); if (seen.has(key)) continue; seen.add(key);
    blocks.push({ t, x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height), fs: Math.round(parseFloat(cs.fontSize)), fw: +cs.fontWeight || 400, tag: el.tagName.toLowerCase(), in_view: inView, nav: !!el.closest('nav, header, footer, [role=navigation], [class*="announcement" i], [class*="menu" i], [class*="footer" i]') && !/^h[1-3]$/i.test(el.tagName) });
  }
  return { rules, sheets: own.length, sheets_ok: ownOk, font: getComputedStyle(document.body).fontFamily, text: txt.length, denied: /access denied|attention required|just a moment|verify you are human|403 forbidden|blocked/i.test(txt.slice(0, 600)) && txt.length < 2500, imgs: imgs.length, imgs_ok: imgs.filter(i => i.complete && i.naturalWidth > 0).length, title: document.title, og_title: (document.querySelector('meta[property="og:title"]') as any)?.content || null, body: txt, blocks };
};

async function render(src: string, file: string) {
  await launch();
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: VW, height: VH, deviceScaleFactor: 1 });
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36');
    await page.setExtraHTTPHeaders({ 'accept-language': 'en-US,en;q=0.9' });
    await page.evaluateOnNewDocument(() => { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); });
    // the archive's replay sets a content policy that blocks the business's own CDN; lifted so files the archive did not keep can come from there
    if (/web\.archive\.org/.test(src)) await page.setBypassCSP(true);
    try { await page.goto(src, { waitUntil: 'networkidle2', timeout: 60000 }); } catch { /* slow archive: take what loaded */ }
    await sleep(2000);
    // wait until the page has its text (archived pages arrive slowly)
    for (let k = 0; k < 12; k++) { const n = await page.evaluate(() => (document.body?.innerText || '').length).catch(() => 0); if (n > 300) break; await sleep(1500); }
    const ats = (page.url().match(/web\.archive\.org\/web\/(\d{14})/) || [])[1];
    let lazy: any[] = [];
    lazy = await page.evaluate(FIXLAZY, ats || '').catch((e: any) => [{ error: String(e).slice(0, 120) }]); await sleep(1800);
    // the server's own <title> (scripts on the live page rewrite document.title)
    let rawTitle: string | null = null;
    if (!ats) rawTitle = await page.evaluate(async () => { try { const raw = await (await fetch(location.href)).text(); const m = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i); const d = document.createElement('textarea'); d.innerHTML = m ? m[1].trim() : ''; return d.value || null } catch { return null } }).catch(() => null);
    let m: any = null, hidden: string[] = [];
    for (let k = 0; k < 4 && !m; k++) try {
      hidden = await page.evaluate(CLEAN); await sleep(700); hidden = hidden.concat(await page.evaluate(CLEAN)); await sleep(300);
      m = await page.evaluate(READ);
    } catch { await sleep(2500); }
    m ??= { error: 'page kept navigating' };
    await page.screenshot({ path: file, type: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: VW, height: VH } });
    return { final: page.url(), hidden, lazy, raw_title: rawTitle, ...m };
  } finally { await page.close().catch(() => {}); }
}

async function imgToJpg(png: string, file: string) {
  await launch();
  const page = await browser.newPage();
  await page.setViewport({ width: VW, height: VH });
  const b64 = readFileSync(png).toString('base64');
  await page.setContent('<html><body style="margin:0;background:#fff"><img style="display:block;width:' + VW + 'px" src="data:image/' + (png.endsWith('png') ? 'png' : 'jpeg') + ';base64,' + b64 + '"></body></html>', { waitUntil: 'load' });
  await page.screenshot({ path: file, type: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: VW, height: VH } });
  await page.close();
}

const stem = (u: string) => u.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[./]/)[0];
const good = (m: any, url: string) => !!m && !m.error && !m.denied && m.text > 80 && (m.final || '').includes(stem(url)) && (m.sheets ? m.sheets_ok / m.sheets >= (/web\.archive\.org/.test(m.final || '') ? 0.99 : 0.5) : m.rules > 20) && !/^"?Times New Roman"?$/.test(m.font || '');

// ---------- what changed: phrases verbatim on one page and absent from the other ----------
const norm = (s: string) => (s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const JUNK = /^(menu|search|cart|bag|log ?in|sign ?in|account|close|skip to|shop|home|about|contact|faq|next|previous|prev|more|view all|read more|learn more|subscribe|sign up|email|submit|quick view|add to cart|sold out|sale|facebook|instagram|twitter|pinterest|youtube|x|0|usd|eur|english|suomi|ostoskori|haku|kirjaudu|valikko)\b.{0,12}$|©|copyright|powered by|all rights reserved|cookie|javascript|wayback|your cart|shopping cart|item\(s\)|^\W*$/i;
function phrasesOnly(a: any, b: any) {
  // blocks of page a whose text is nowhere in page b (full text + title)
  const hay = norm((b.body || '') + ' \n ' + (b.title || ''));
  const out: any[] = []; const seen = new Set<string>();
  for (const bl of a.blocks || []) {
    const n = norm(bl.t);
    if (n.length < 4 || n.length > 90 || JUNK.test(bl.t) || seen.has(n)) continue;
    if (hay.includes(n)) continue;
    seen.add(n);
    out.push(bl);
  }
  // most prominent first: in the picture, not navigation, large type
  const score = (x: any) => (x.in_view ? 1000 : 0) + (x.nav ? -400 : 0) + x.fs * 6 + (x.fw >= 600 ? 20 : 0) + (/^h[1-3]$/.test(x.tag) ? 60 : 0) - Math.max(0, x.t.length - 40) - x.y / 40;
  return out.sort((x, y) => score(y) - score(x));
}
const slim = (b: any, from: string) => ({ text: b.t, box: b.in_view ? [b.x, b.y, b.w, b.h] : null, font_px: b.fs, tag: b.tag, from });

async function one(slug: string) {
  const B = RUNS + '/biz/' + slug, dsrc = B + '/dossier.json';
  const d = JSON.parse(readFileSync(dsrc, 'utf8'));
  const log = existsSync(B + '/keenable_log.json') ? JSON.parse(readFileSync(B + '/keenable_log.json', 'utf8')).entries || [] : [];
  const media = OUT_MEDIA + '/' + slug; mkdirSync(media, { recursive: true });
  const hist: any[] = d.history || [];

  const cap = async (h: any, i: number) => {
    const at = h.as_of, t = ts14(at), url = h.url;
    // 1. the same Keenable Time Machine call the hunter made (url + as_of), re-requested now for the page text
    let kc: any = null, content = '', ktitle = '';
    try { const r = await keenable('/v1/time-machine/fetch', { urls: [url], as_of: at, content: { max_chars: 6000 } }); const p = r.results?.[0] || {}; content = p.content || ''; ktitle = p.title || '';
      kc = { endpoint: '/v1/time-machine/fetch', arg: url, as_of: at, at: new Date().toISOString(), status: p.status, acquired_at: p.acquired_at, returns: 'page text and title only (no HTML, no snapshot URL)' };
    } catch (e: any) { kc = { endpoint: '/v1/time-machine/fetch', arg: url, as_of: at, at: new Date().toISOString(), error: String(e.message).slice(0, 200) }; }
    // 2. the picture: the Wayback capture at the same timestamp, else the nearest neighbour that renders with its styling
    const file = 'c' + i + '-' + t + '.jpg', path = media + '/' + file;
    const tries: { src: string; why: string }[] = [{ src: 'https://web.archive.org/web/' + t + 'if_/' + url, why: 'same timestamp as the Keenable capture' }];
    let m: any = null, used: any = null; const tried: any[] = []; const seen = new Set<string>();
    for (let k = 0; k < tries.length && k < 5; k++) {
      let bestS = -1, best: any = null;
      for (let a = 0; a < 3; a++) { // the archive drops stylesheets under load: again until every sheet of the page arrived; the best attempt is kept
        const tmp = path + '.try.jpg';
        const r: any = await render(tries[k].src, tmp).catch((e: any) => ({ error: String(e.message).slice(0, 120) }));
        if (r?.error) console.log(slug, at.slice(0, 10), 'render error', r.error);
        const bgNo = (r?.lazy || []).filter((l: any) => l.el === 'bg' && !l.ok).length;
        const sc = r?.error ? -1 : (good(r, url) ? 1000 : 0) + (r.sheets ? r.sheets_ok / r.sheets : 0) * 100 + (r.imgs_ok || 0) * 3 - bgNo * 25;
        if (sc > bestS && existsSync(tmp)) { bestS = sc; best = r; if (good(r, url) || !existsSync(path) || FORCE) copyFileSync(tmp, path); }
        try { unlinkSync(tmp); } catch {}
        if (good(r, url) && bgNo === 0) break;
        await sleep(3500);
      }
      m = best || { error: 'no render' };
      const fts = (m?.final || '').match(/\/web\/(\d{14})/)?.[1]; if (fts) seen.add(fts);
      tried.push({ src: tries[k].src, final: m?.final, sheets: m?.sheets, sheets_ok: m?.sheets_ok, font: m?.font, text: m?.text, imgs: m?.imgs, imgs_ok: m?.imgs_ok, error: m?.error, ok: good(m, url) });
      if (good(m, url)) { used = { ...tries[k], fts }; break; }
      if (k === 0) { seen.add(t); const near = await cdxNear(url, at); const dts = new Set<string>(); for (const n of near) { const day = n.ts.slice(0, 8); if (seen.has(n.ts) || dts.has(day)) continue; dts.add(day); tries.push({ src: 'https://web.archive.org/web/' + n.ts + 'if_/' + n.original, why: 'nearest Wayback capture that renders with its styling (' + n.ts.slice(0, 8) + ')' }); if (tries.length >= 5) break; } }
    }
    let broken = !used; if (!used) used = { ...tries[0], fts: (m?.final || '').match(/\/web\/(\d{14})/)?.[1] };
    const captured = used.fts ? iso14(used.fts) : null;
    const rej = REVIEW[slug]?.[at.slice(0, 10)] || null; if (rej) broken = true;
    console.log(slug, at.slice(0, 10), broken ? 'BROKEN' : captured === iso14(t) ? 'exact' : 'nearest', captured, 'title=' + JSON.stringify(m?.title), 'imgs', m?.imgs_ok + '/' + m?.imgs, 'lazy', JSON.stringify((m?.lazy || []).map((l: any) => (l.ok ? 'ok ' : 'NO ') + (l.from || l.first || l.error || ''))).slice(0, 500), 'hidden', JSON.stringify(m?.hidden || []).slice(0, 300), JSON.stringify(tried).slice(0, 600));
    return {
      as_of: at, label: label(at), url, headline: h.headline ?? null, note: h.note ?? null, evidence_id: h.evidence_id,
      img: './media/dossier/tm/' + slug + '/' + file, img_w: VW, img_h: VH, img_src: used.src.replace('if_/', '/'),
      img_render: 'GPU browser over CDP, ' + VW + 'x' + VH + ', top of page, ' + used.src + ' (Wayback "if_" form; archive toolbar and banner elements removed by selector; visitor popups hidden), jpg q86',
      img_captured_at: captured, shown_date: captured || at, exact: !!captured && captured === iso14(t), broken, reject: rej,
      img_note: broken ? 'archived page did not pass the styling check' : captured && captured !== iso14(t) ? used.why + '; Wayback served ' + captured : used.why,
      render_tries: tried, hidden: m?.hidden || [],
      page_title: ktitle || m?.title || m?.og_title || null, rendered_title: m?.title || null, og_title: m?.og_title || null, keenable_title: ktitle || null, lazy: m?.lazy || [], keenable_text: content, page_text: m?.body || '', blocks: m?.blocks || [],
      keenable_call: kc,
      hunter_calls: log.filter((e: any) => e.endpoint === '/v1/time-machine/fetch' && e.arg.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') === url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')).map((e: any) => ({ endpoint: e.endpoint, arg: e.arg, at: e.at, ms: e.ms })),
      src: { headline: dsrc + '#history[' + i + '].headline', note: dsrc + '#history[' + i + '].note', keenable_text: 'Keenable /v1/time-machine/fetch ' + url + ' as_of ' + at, page_text: 'document.body.innerText of ' + used.src, page_title: ktitle ? 'title returned by Keenable /v1/time-machine/fetch ' + url + ' as_of ' + at : 'document.title of ' + used.src, img: used.src.replace('if_/', '/') },
    };
  };
  const todayJob = async () => {
    const shot = ['screenshot-desktop.png', 'screenshot-desktop.jpg'].map(f => B + '/assets/' + f).find(existsSync);
    const home = (d.evidence || []).find((e: any) => e.id === d.facts?.home_evidence);
    const homeEv = home ? { id: home.id, claim: home.claim, quote: home.quote, source_url: home.source_url, fetched_at: home.fetched_at } : null;
    const live: any = await render(d.url, media + '/today.jpg').catch((e: any) => ({ error: String(e.message) }));
    console.log(slug, 'today', good(live, d.url) ? 'live ok' : 'LIVE FAILED ' + (live?.error || (live?.denied ? 'denied' : 'quality')), 'title=' + JSON.stringify(live?.title), 'imgs', live?.imgs_ok + '/' + live?.imgs, 'hidden', JSON.stringify(live?.hidden || []).slice(0, 400));
    if (good(live, d.url)) return { as_of: new Date().toISOString(), label: 'Today', url: d.url, img: './media/dossier/tm/' + slug + '/today.jpg', img_w: VW, img_h: VH, img_src: d.url, live: true,
      img_render: 'GPU browser over CDP, ' + VW + 'x' + VH + ', the live site, top of page, visitor popups hidden, jpg q86', exact: true,
      headline: d.facts?.headline ?? null, page_title: live.raw_title || live.og_title || live.title, rendered_title: live.title, og_title: live.og_title, page_text: live.body, blocks: live.blocks, hidden: live.hidden,
      src: { headline: dsrc + '#facts.headline', page_title: '<title> of ' + d.url + ' fetched ' + new Date().toISOString(), page_text: 'document.body.innerText of ' + d.url + ' rendered ' + new Date().toISOString(), home_evidence: homeEv } };
    if (shot) { await imgToJpg(shot, media + '/today.jpg');
      return { as_of: statSync(shot).mtime.toISOString(), label: 'Today', url: d.url, img: './media/dossier/tm/' + slug + '/today.jpg', img_w: VW, img_h: VH, img_src: shot, live: false,
        img_render: "the hunter's own screenshot of the live site today, re-encoded jpg q86", exact: true, headline: d.facts?.headline ?? null, page_title: null, page_text: homeEv?.quote || '', blocks: [],
        live_error: live?.error || (live?.denied ? 'the live site denied the browser' : 'live render failed the quality check'),
        src: { headline: dsrc + '#facts.headline', home_evidence: homeEv } }; }
    return null;
  };
  let captures: any[] = new Array(hist.length), today: any = null; let nx = 0;
  const prev = existsSync(OUT_DATA + '/tm-' + slug + '.json') ? JSON.parse(readFileSync(OUT_DATA + '/tm-' + slug + '.json', 'utf8')) : null;
  if (RECOMPUTE && prev) {
    captures = prev.captures.map((c: any) => { const rej = REVIEW[slug]?.[c.as_of.slice(0, 10)] || null; return { ...c, reject: rej, broken: !!rej || (c.broken && !c.reject) }; }); today = prev.today;
    for (let i = 0; i < hist.length; i++) if (ONLY?.includes(hist[i].as_of.slice(0, 10))) captures[i] = await cap(hist[i], i);
  } else {
    const worker = async () => { while (nx < hist.length) { const i = nx++; captures[i] = await cap(hist[i], i); } };
    [today] = await Promise.all([todayJob(), worker(), worker()]);
  }

  // what changed, each capture against today (and against the newest capture when today has no text)
  const ref: any = today && today.blocks?.length ? { ...today, body: today.page_text, title: today.page_title, what: 'today (live page)' } : null;
  const newest = captures[captures.length - 1];
  const R2: any = ref || (newest && { ...newest, body: newest.page_text, title: newest.page_title, what: 'the newest capture ' + newest.as_of.slice(0, 10) });
  const changes: any[] = [];
  for (const c of captures) {
    if (!R2) break;
    const A = { blocks: c.blocks, body: c.page_text + ' \n ' + (c.keenable_text || ''), title: c.page_title };
    const gone = phrasesOnly(A, R2).slice(0, 12).map(b => slim(b, c.src.page_text));
    const added = phrasesOnly(R2, A).slice(0, 12).map(b => slim(b, R2.src?.page_text || R2.what));
    changes.push({ from: c.as_of, to: R2.as_of, to_what: R2.what, title_before: c.page_title, title_after: R2.page_title ?? R2.title ?? null, title_changed: norm(c.page_title || '') !== norm(R2.page_title || R2.title || ''),
      gone, added, method: 'text blocks that are verbatim on one rendered page and nowhere in the full text or title of the other; box = [x, y, w, h] on the ' + VW + 'x' + VH + ' picture, null when below the picture' });
  }

  // what they are pushing now: the system's own fields, quoted
  const s = d.signals || {}, last = hist.at(-1), li = hist.length - 1;
  const todayText = norm((R2?.body || R2?.page_text || '') + ' \n ' + (newest?.keenable_text || '')), oldest = captures[0];
  const oldText = norm((oldest?.page_text || '') + ' ' + (oldest?.keenable_text || '') + ' ' + (oldest?.page_title || ''));
  const quoted = [...(last?.note || '').matchAll(/["“]([^"“”]{3,80})["”]/g)].map(m => m[1].trim());
  const todayTitle: string | null = (ref?.page_title) || newest?.page_title || null;
  const verb = quoted.map(q => ({ text: q, in_title: !!todayTitle && norm(todayTitle).includes(norm(q)), on_page_now: todayText.includes(norm(q)), on_oldest: oldText.includes(norm(q)) }));
  const lead = verb.find(v => v.on_page_now && !v.in_title && !v.on_oldest) || null;
  const topNew = changes[0]?.added?.find((a: any) => a.box) || null;
  const trig = s.trigger_en || s.trigger || d.trigger?.text || null;
  const conclusion = lead ? { text: lead.text, kind: 'lead', src: dsrc + '#history[' + li + '].note (quoted by the hunter from the Keenable Time Machine capture ' + last.as_of.slice(0, 10) + '), verbatim on the page today', title: verb.find(v => v.in_title)?.text || null, title_src: verb.find(v => v.in_title) ? 'document.title today, also quoted in ' + dsrc + '#history[' + li + '].note' : null }
    : trig ? { text: trig, kind: 'trigger', src: dsrc + '#signals.' + (s.trigger_en ? 'trigger_en' : 'trigger'), original: s.trigger || null, title: null }
    : topNew ? { text: topNew.text, kind: 'headline', src: topNew.from, title: null } : null;
  // the one line on screen: what the oldest clean picture led with, against what the site calls itself today
  const firstClean = captures.find((c: any) => c.img && !c.broken);
  const thenOk = firstClean && firstClean.headline && norm(firstClean.page_text + ' ' + (firstClean.keenable_text || '')).includes(norm(firstClean.headline));
  const nowText = conclusion && (conclusion as any).title ? (conclusion as any).title : conclusion?.text || null;
  const line = firstClean && thenOk && nowText ? {
    then: { text: firstClean.headline, as_of: firstClean.as_of, still_on_page_today: todayText.includes(norm(firstClean.headline)), src: firstClean.src.headline + ', verbatim in the page text of that capture (' + firstClean.src.keenable_text + ')' },
    now_lead: lead ? { text: lead.text, src: conclusion!.src, box: (today?.blocks || []).find((b: any) => norm(b.t) === norm(lead.text) && b.in_view) ? ((b: any) => [b.x, b.y, b.w, b.h])((today?.blocks || []).find((b: any) => norm(b.t) === norm(lead.text) && b.in_view)) : null } : null,
    now: { text: nowText, src: (conclusion as any).title ? '<title> of ' + d.url + ' today ("' + (today?.page_title || '') + '"), quoted in ' + dsrc + '#history[' + li + '].note' : conclusion!.src },
  } : null;
  const out = { slug, name: d.name, url: d.url, generated_at: new Date().toISOString(),
    method: 'Keenable Time Machine (/v1/time-machine/versions + /fetch) returns the archived page text at a date; its timestamps are Wayback Machine captures, so each picture is that same Wayback capture rendered in a real browser with no archive chrome ("exact" = same timestamp, else the nearest capture that renders with its styling). Today = the live page rendered now. "What changed" = phrases verbatim on one page and absent from the other.',
    keenable: { hunter_calls: log.filter((e: any) => /time-machine/.test(e.endpoint)).length, first_at: log.find((e: any) => /time-machine/.test(e.endpoint))?.at || null, last_at: log.filter((e: any) => /time-machine/.test(e.endpoint)).at(-1)?.at || null, ms: log.filter((e: any) => /time-machine/.test(e.endpoint)).reduce((a: number, e: any) => a + (e.ms || 0), 0), cost_usd: +log.filter((e: any) => /time-machine/.test(e.endpoint)).reduce((a: number, e: any) => a + (e.cost_usd || 0), 0).toFixed(3), src: B + '/keenable_log.json' },
    captures, today, line, changes, conclusion, conclusion_quotes: verb, newest_note: last ? { text: last.note, src: dsrc + '#history[' + li + '].note', as_of: last.as_of } : null,
    trigger: trig ? { text: trig, src: dsrc + '#signals' } : null,
    warm: [...captures.filter((c: any) => !c.broken).map((c: any) => c.img), today?.img].filter(Boolean) };
  mkdirSync(OUT_DATA, { recursive: true });
  writeFileSync(OUT_DATA + '/tm-' + slug + '.json', JSON.stringify(out, null, 1));
  console.log(slug, 'WROTE', 'conclusion=' + JSON.stringify(conclusion), 'changes0 gone=' + JSON.stringify(changes[0]?.gone?.slice(0, 5).map((g: any) => g.text)), 'added=' + JSON.stringify(changes[0]?.added?.slice(0, 5).map((g: any) => g.text)));
}

try { for (const s of slugs) { try { await one(s); } catch (e: any) { console.error(s, e.stack || e.message); } } }
finally { try { browser?.disconnect(); } catch {} }
