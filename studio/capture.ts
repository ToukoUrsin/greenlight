#!/usr/bin/env bun
// Greenlight studio: capture a site for the film agent. Real pixels, real copy, real logo, real colours.
//   bun studio/capture.ts URL OUTDIR [--pages 3] [--no-phone]
// Writes OUTDIR/{desktop-full.png, desktop-NN.png, phone-full.png, phone-NN.png, pages/*.png, logo/*, fonts/*, site.json, copy.md}
import { chromium, type Page, type BrowserContext } from 'playwright';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const url = args[0];
const out = args[1];
if (!url || !out) { console.error('usage: bun studio/capture.ts URL OUTDIR [--pages N] [--no-phone]'); process.exit(2); }
const nPages = Number(args[args.indexOf('--pages') + 1] && args.includes('--pages') ? args[args.indexOf('--pages') + 1] : 3);
const noPhone = args.includes('--no-phone');
for (const d of ['', 'logo', 'fonts', 'pages', 'images']) mkdirSync(join(out, d), { recursive: true });

const UA_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
  // dismiss cookie banners where the button is obvious
  for (const label of ['Accept all', 'Accept All', 'Accept', 'Allow all', 'I agree', 'Got it', 'OK', 'Hyväksy kaikki', 'Hyväksy', 'Salli kaikki']) {
    const b = page.getByRole('button', { name: label, exact: true }).first();
    if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 1500 }).catch(() => {}); break; }
  }
  // scroll through once so lazy content and scroll-triggered reveals have run
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = page.viewportSize()!.height;
  for (let y = 0; y < Math.min(h, 16000); y += Math.round(vh * 0.8)) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(220); }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
}

async function open(ctx: BrowserContext, u: string) {
  const page = await ctx.newPage();
  let lastErr: unknown;
  for (const waitUntil of ['domcontentloaded', 'commit'] as const) {
    try { await page.goto(u, { waitUntil, timeout: 45000 }); lastErr = undefined; break; } catch (e) { lastErr = e; }
  }
  if (lastErr) throw lastErr;
  await settle(page);
  return page;
}

async function sections(page: Page, prefix: string, max = 8) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = page.viewportSize()!.height;
  const files: { file: string; y: number }[] = [];
  let i = 0;
  for (let y = 0; y < h && i < max; y += vh, i++) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(450);
    const f = prefix + '-' + String(i + 1).padStart(2, '0') + '.png';
    await page.screenshot({ path: join(out, f) });
    files.push({ file: f, y });
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  return { files, height: h };
}

const browser = await chromium.launch({ headless: true, args: ['--disable-blink-features=AutomationControlled'] });
const site: any = { url, captured_at: new Date().toISOString(), screenshots: [], pages: [], logo: [], fonts: [], notes: [] };
try {
  // ---------- desktop 1440 ----------
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, userAgent: UA_DESKTOP, locale: 'en-US' });
  const fontUrls = new Map<string, string>();
  desk.on('response', (r) => { const u = r.url(); if (/\.(woff2?|ttf|otf)(\?|$)/i.test(u)) fontUrls.set(u.split('?')[0].split('/').pop()!, u); });
  const page = await open(desk, url);
  site.final_url = page.url();
  site.title = await page.title();

  const info = await page.evaluate(() => {
    const txt = (el: Element) => (el as HTMLElement).innerText?.replace(/\s+/g, ' ').trim() || '';
    const vis = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const uniq = (a: string[]) => [...new Set(a.filter((s) => s && s.length > 1))];
    const meta = (n: string) => document.querySelector('meta[name="' + n + '"],meta[property="' + n + '"]')?.getAttribute('content') || undefined;
    const heads = (sel: string) => uniq([...document.querySelectorAll(sel)].filter(vis).map(txt)).slice(0, 40);
    const paras = uniq([...document.querySelectorAll('p, li, blockquote, figcaption')].filter(vis).map(txt)).filter((s) => s.length > 20 && s.length < 400).slice(0, 80);
    const ctas = uniq([...document.querySelectorAll('a, button')].filter(vis).map(txt)).filter((s) => s.length < 40).slice(0, 60);
    const links = uniq([...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href)).filter((h) => h.startsWith(location.origin)).slice(0, 80);
    // colours and fonts, weighted by painted area / occurrences
    const col = new Map<string, number>(); const fam = new Map<string, number>();
    const add = (m: Map<string, number>, k: string, w: number) => m.set(k, (m.get(k) || 0) + w);
    for (const el of [...document.querySelectorAll('body, body *')].slice(0, 4000)) {
      if (!vis(el)) continue; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); const area = Math.min(r.width * r.height, 2e6);
      if (s.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor)) add(col, 'bg ' + s.backgroundColor, area);
      if ((el as HTMLElement).innerText && el.children.length === 0) { add(col, 'fg ' + s.color, area); add(fam, s.fontFamily.split(',')[0].replace(/["']/g, '').trim() + ' ' + s.fontWeight, (el as HTMLElement).innerText.length); }
    }
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })!;
    const hex = (c: string) => { try { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('') + (d[3] < 250 ? ' @' + (d[3] / 255).toFixed(2) : ''); } catch { return undefined; } };
    const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, hex: /^(bg|fg) /.test(k) ? hex(k.slice(3)) : undefined, weight: Math.round(v) }));
    const h1 = document.querySelector('h1'); const btn = [...document.querySelectorAll('a, button')].filter(vis).map((b) => ({ b, s: getComputedStyle(b) })).filter(({ s }) => !/rgba\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor)).slice(0, 6).map(({ b, s }) => ({ text: txt(b).slice(0, 40), bg: s.backgroundColor, bg_hex: hex(s.backgroundColor), fg: s.color, fg_hex: hex(s.color), border: s.border, shadow: s.boxShadow, radius: s.borderRadius, font: s.fontFamily.split(',')[0], weight: s.fontWeight }));
    const h1s = h1 ? getComputedStyle(h1) : null;
    // logo candidates: svg or img inside header/nav, first in DOM order
    const logos: any[] = [];
    // anything drawn in the top band of the page; the one inside a link to the home page comes first
    const home = (el: Element) => { const a = el.closest('a') as HTMLAnchorElement | null; if (!a) return 1; try { const u = new URL(a.href); return u.origin === location.origin && (u.pathname === '/' || u.pathname === '') ? 0 : 1; } catch { return 1; } };
    const cands = [...document.querySelectorAll('svg, img')].filter((el) => { const r = el.getBoundingClientRect(); return r.top < 170 && r.bottom > 0 && r.width >= 20 && r.height >= 10 && r.width <= 420 && r.left < innerWidth * 0.6 && !el.parentElement?.closest('svg'); }).sort((a, b) => home(a) - home(b) || a.getBoundingClientRect().left - b.getBoundingClientRect().left).slice(0, 6);
    for (const el of cands) {
      const r = el.getBoundingClientRect();
      if (el.tagName.toLowerCase() === 'svg') {
        const c = el.cloneNode(true) as SVGElement; const cs = getComputedStyle(el);
        c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); if (!c.getAttribute('viewBox')) c.setAttribute('viewBox', '0 0 ' + r.width + ' ' + r.height);
        c.setAttribute('width', String(r.width)); c.setAttribute('height', String(r.height)); c.setAttribute('color', cs.color); if (!c.getAttribute('fill')) c.setAttribute('fill', cs.fill);
        logos.push({ kind: 'svg', w: r.width, h: r.height, x: r.left, y: r.top, svg: c.outerHTML, color: cs.color, aria: el.getAttribute('aria-label') || (el.closest('a') as HTMLElement | null)?.getAttribute('aria-label') || undefined });
      } else { const im = el as HTMLImageElement; logos.push({ kind: 'img', w: r.width, h: r.height, x: r.left, y: r.top, src: im.currentSrc || im.src, alt: im.alt }); }
    }
    const icons = [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="mask-icon"]')].map((l) => ({ rel: l.getAttribute('rel'), href: (l as HTMLLinkElement).href, sizes: l.getAttribute('sizes') }));
    const imgs = [...document.querySelectorAll('img')].filter(vis).map((im) => { const r = im.getBoundingClientRect(); return { src: (im as HTMLImageElement).currentSrc || (im as HTMLImageElement).src, alt: (im as HTMLImageElement).alt, w: Math.round(r.width), h: Math.round(r.height), nw: (im as HTMLImageElement).naturalWidth, nh: (im as HTMLImageElement).naturalHeight }; }).filter((i) => i.nw >= 400 && i.src.startsWith('http')).slice(0, 30);
    return { description: meta('description'), og_title: meta('og:title'), og_description: meta('og:description'), og_image: meta('og:image'), theme_color: meta('theme-color'), lang: document.documentElement.lang || undefined,
      h1: heads('h1'), h2: heads('h2'), h3: heads('h3'), paragraphs: paras, ctas, links, colors: top(col, 14), fonts: top(fam, 8), buttons: btn,
      h1_style: h1s ? { font: h1s.fontFamily, weight: h1s.fontWeight, size: h1s.fontSize, letterSpacing: h1s.letterSpacing, lineHeight: h1s.lineHeight, color: h1s.color, color_hex: hex(h1s.color), transform: h1s.textTransform } : undefined,
      body_style: { bg_hex: hex(getComputedStyle(document.body).backgroundColor), color_hex: hex(getComputedStyle(document.body).color), bg: getComputedStyle(document.body).backgroundColor, color: getComputedStyle(document.body).color, font: getComputedStyle(document.body).fontFamily }, logos, icons, imgs };
  });
  Object.assign(site, { ...info, logos: undefined });

  await page.screenshot({ path: join(out, 'desktop-full.png'), fullPage: true }).catch((e) => site.notes.push('desktop-full failed: ' + e.message));
  const ds = await sections(page, 'desktop');
  site.screenshots.push({ file: 'desktop-full.png', w: 1440, scale: 2, page_height_css: ds.height }, ...ds.files.map((f) => ({ ...f, w: 1440, h: 900, scale: 2 })));

  // logo files
  const save = async (u: string, name: string) => { try { const r = await desk.request.get(u, { timeout: 15000 }); if (!r.ok()) return false; writeFileSync(join(out, name), await r.body()); return true; } catch { return false; } };
  let li = 0;
  for (const l of info.logos) {
    li++;
    if (l.kind === 'svg') { const f = 'logo/header-' + li + '.svg'; writeFileSync(join(out, f), l.svg); site.logo.push({ file: f, kind: 'svg-inline', w: l.w, h: l.h, color: l.color, aria: l.aria, note: 'inline SVG from the header, computed colour applied' }); }
    else if (l.src) {
      // Next.js image optimiser: fetch the original file behind it (often the real SVG)
      try { const u = new URL(l.src); const inner = u.pathname.startsWith('/_next/image') ? u.searchParams.get('url') : null; if (inner) { const orig = new URL(inner, u.origin).href; const oext = (orig.split('?')[0].match(/\.(svg|png|webp|jpg|jpeg)$/i)?.[1] || 'png').toLowerCase(); const of = 'logo/header-' + li + '-original.' + oext; if (await save(orig, of)) site.logo.push({ file: of, kind: 'original', w: l.w, h: l.h, alt: l.alt, source_url: orig, note: 'the original file behind the image optimiser: prefer this' }); } } catch {}
      const ext = (l.src.split('?')[0].match(/\.(svg|png|webp|jpg|jpeg|avif)$/i)?.[1] || 'png').toLowerCase(); const f = 'logo/header-' + li + '.' + ext; if (await save(l.src, f)) site.logo.push({ file: f, kind: 'img', w: l.w, h: l.h, alt: l.alt, source_url: l.src }); }
  }
  for (const [i, ic] of info.icons.entries()) { const ext = (ic.href.split('?')[0].match(/\.(svg|png|ico|webp)$/i)?.[1] || 'png').toLowerCase(); const f = 'logo/icon-' + (i + 1) + '.' + ext; if (await save(ic.href, f)) site.logo.push({ file: f, kind: 'icon', rel: ic.rel, sizes: ic.sizes, source_url: ic.href }); }
  if (info.og_image) { const u = new URL(info.og_image, page.url()).href; const ext = (u.split('?')[0].match(/\.(png|webp|jpg|jpeg)$/i)?.[1] || 'png').toLowerCase(); if (await save(u, 'images/og.' + ext)) site.og_image_file = 'images/og.' + ext; }
  // a tight pixel crop of the header logo as it is drawn (fallback when the SVG does not survive on its own)
  if (info.logos[0]) { const l = info.logos[0]; await page.screenshot({ path: join(out, 'logo/header-crop.png'), clip: { x: Math.max(0, l.x - 6), y: Math.max(0, l.y - 6), width: l.w + 12, height: l.h + 12 } }).then(() => site.logo.push({ file: 'logo/header-crop.png', kind: 'pixel-crop', note: '2x crop of the header logo as rendered on the site background' })).catch(() => {}); }
  // the whole home link (mark + wordmark together), as drawn
  try { const hl = page.locator('a[href="/"], a[href="' + new URL(page.url()).origin + '"], a[href="' + new URL(page.url()).origin + '/"]').first(); if (await hl.isVisible({ timeout: 1000 })) { await hl.screenshot({ path: join(out, 'logo/home-link.png') }); site.logo.push({ file: 'logo/home-link.png', kind: 'pixel-crop', note: '2x crop of the header home link (mark and wordmark) on the site background' }); } } catch {}
  // content images (product shots, UI renders used on the page)
  site.images = [];
  for (const [i, im] of info.imgs.slice(0, 16).entries()) { const ext = (im.src.split('?')[0].match(/\.(png|webp|jpg|jpeg|avif|svg)$/i)?.[1] || 'png').toLowerCase(); const f = 'images/img-' + String(i + 1).padStart(2, '0') + '.' + ext; if (await save(im.src, f)) site.images.push({ file: f, alt: im.alt, w: im.nw, h: im.nh, source_url: im.src }); }
  // fonts actually loaded by the page
  for (const [name, u] of [...fontUrls.entries()].slice(0, 16)) { if (await save(u, 'fonts/' + name)) site.fonts_files = [...(site.fonts_files || []), { file: 'fonts/' + name, source_url: u }]; }

  // ---------- a few more pages (pricing, product, docs, about, customers) ----------
  const want = /(pricing|product|features|docs|about|customers|stories|blog|changelog|gpu|cloud|platform|search|api)/i;
  const extra = [...new Set(info.links.filter((l: string) => want.test(new URL(l).pathname) && new URL(l).pathname.split('/').filter(Boolean).length <= 2).map((l: string) => l.split('#')[0]))].filter((l) => l !== page.url()).slice(0, nPages);
  await page.close();
  for (const l of extra) {
    try {
      const p = await open(desk, l); const name = new URL(l).pathname.replace(/\W+/g, '-').replace(/^-|-$/g, '') || 'page';
      await p.screenshot({ path: join(out, 'pages', name + '-full.png'), fullPage: true });
      await p.screenshot({ path: join(out, 'pages', name + '.png') });
      const t = await p.evaluate(() => ({ title: document.title, h: [...document.querySelectorAll('h1,h2')].map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 20) }));
      site.pages.push({ url: l, files: ['pages/' + name + '.png', 'pages/' + name + '-full.png'], ...t });
      await p.close();
    } catch (e: any) { site.notes.push('page failed ' + l + ': ' + e.message.split('\n')[0]); }
  }
  await desk.close();

  // ---------- phone 390x844 @3x ----------
  if (!noPhone) {
    const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, userAgent: UA_PHONE, isMobile: true, hasTouch: true, locale: 'en-US' });
    const pp = await open(ph, url);
    await pp.screenshot({ path: join(out, 'phone-full.png'), fullPage: true }).catch((e) => site.notes.push('phone-full failed: ' + e.message));
    const ps = await sections(pp, 'phone');
    site.screenshots.push({ file: 'phone-full.png', w: 390, scale: 3, page_height_css: ps.height }, ...ps.files.map((f) => ({ ...f, w: 390, h: 844, scale: 3 })));
    await ph.close();
  }
} finally { await browser.close(); }

writeFileSync(join(out, 'site.json'), JSON.stringify(site, null, 2));
const md = ['# ' + (site.title || url), '', 'Source: ' + (site.final_url || url) + ' (captured ' + site.captured_at + '). Every line below is the site\'s own words, verbatim.', '',
  site.description ? '> ' + site.description : '', '', '## H1', ...(site.h1 || []).map((s: string) => '- ' + s), '', '## H2', ...(site.h2 || []).map((s: string) => '- ' + s), '', '## H3', ...(site.h3 || []).map((s: string) => '- ' + s), '',
  '## Paragraphs', ...(site.paragraphs || []).map((s: string) => '- ' + s), '', '## Buttons and links', (site.ctas || []).join(' | '), '',
  '## Other pages captured', ...(site.pages || []).map((p: any) => '- ' + p.url + ': ' + (p.h || []).slice(0, 6).join(' / '))].join('\n');
writeFileSync(join(out, 'copy.md'), md);
console.log(JSON.stringify({ ok: true, out, title: site.title, screenshots: site.screenshots.length, logo: site.logo.length, pages: site.pages.length, fonts: (site.fonts_files || []).length, images: (site.images || []).length, notes: site.notes }));
