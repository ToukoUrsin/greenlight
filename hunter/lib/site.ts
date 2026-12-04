// Live site capture with headless Chrome (playwright-core): screenshots (1440 desktop, 390x844 phone @3x), fonts, measured colours, image + logo candidates.
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'fs';
const CHROME = process.env.GL_CHROME || '/usr/bin/google-chrome'; // off the box (hunter/precapture.ts on a Fly machine) the image has Playwright's headless shell instead

const ACCEPT = /^(accept( all)?( cookies)?|allow( all)?( cookies)?|hyväksy( kaikki)?( evästeet)?|salli( kaikki)?|ok|got it|i agree|agree|godkänn( alla)?|acceptera( alla)?|sallin|selvä)$/i;
async function dismiss(page: Page) {
  for (const sel of ['#onetrust-accept-btn-handler', '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll', '#CybotCookiebotDialogBodyButtonAccept', '.cky-btn-accept', '[data-cookiefirst-action="accept"]', '#cookie-accept', '.cc-allow', '.cc-btn.cc-dismiss']) {
    try { const el = await page.$(sel); if (el && await el.isVisible()) { await el.click({ timeout: 1500 }); await page.waitForTimeout(400); return; } } catch {}
  }
  try {
    const btns = await page.$$('button, a[role=button], [role=button], input[type=button]');
    for (const b of btns.slice(0, 200)) {
      const t = ((await b.innerText().catch(() => '')) || '').trim();
      if (t && t.length < 40 && ACCEPT.test(t) && await b.isVisible()) { await b.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(400); return; }
    }
  } catch {}
}
async function settle(page: Page) {
  await page.evaluate(async () => { for (let y = 0; y < Math.min(document.body.scrollHeight, 14000); y += 700) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } window.scrollTo(0, 0); });
  await page.waitForTimeout(900);
}

export interface SiteCapture { url: string; final_url: string; title: string; description: string; og_image?: string; lang?: string;
  fonts: { display?: string; text?: string; all: string[] }; css_colors: { color: string; weight: number; role: string }[];
  images: { src: string; w: number; h: number; alt: string; area: number; header: boolean }[]; logos: { src: string; kind: string; w: number; h: number }[];
  links: { href: string; text: string }[]; shots: { desktop?: string; desktop_full?: string; phone?: string }; error?: string }

export async function captureSite(url: string, outDir: string, opts: { extraPages?: string[]; locale?: string } = {}): Promise<SiteCapture> {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const res: SiteCapture = { url, final_url: url, title: '', description: '', fonts: { all: [] }, css_colors: [], images: [], logos: [], links: [], shots: {} };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: opts.locale || 'en-US', userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await dismiss(page); await settle(page); await dismiss(page);
    res.final_url = page.url();
    await page.screenshot({ path: outDir + '/screenshot-desktop.png' }); res.shots.desktop = 'screenshot-desktop.png';
    await page.screenshot({ path: outDir + '/screenshot-desktop-full.jpg', fullPage: true, quality: 80, type: 'jpeg', clip: undefined }).catch(() => {});
    res.shots.desktop_full = 'screenshot-desktop-full.jpg';
    const info = await page.evaluate(() => {
      const abs = (u: string) => { try { return new URL(u, location.href).href; } catch { return ''; } };
      const bestSrcset = (ss: string) => { let best = '', bw = 0; for (const part of (ss || '').split(/,\s+(?=\S)/)) { const [u, d] = part.trim().split(/\s+/); const w = parseFloat(d || '1') * (d?.endsWith('x') ? 1000 : 1); if (u && w >= bw) { bw = w; best = u; } } return best ? abs(best) : ''; };
      const meta = (n: string) => (document.querySelector(`meta[property="${n}"],meta[name="${n}"]`) as HTMLMetaElement)?.content || '';
      const images: any[] = [];
      document.querySelectorAll('img').forEach((i: any) => {
        const r = i.getBoundingClientRect(); const pic = i.closest('picture');
        let src = bestSrcset(i.srcset || i.dataset?.srcset || '') || abs(i.currentSrc || i.src || i.dataset?.src || '');
        if (pic) pic.querySelectorAll('source').forEach((s: any) => { const b = bestSrcset(s.srcset); if (b && !/\.svg/.test(b)) src = src || b; });
        images.push({ src, w: i.naturalWidth, h: i.naturalHeight, alt: (i.alt || '').slice(0, 120), area: Math.round(r.width * r.height), header: !!i.closest('header,nav,[class*="header"],[id*="header"]'), cls: (i.className?.baseVal ?? i.className ?? '') + ' ' + (i.id || '') + ' ' + (i.closest('a')?.getAttribute('href') || '') });
      });
      document.querySelectorAll('*').forEach((el: any) => { const bg = getComputedStyle(el).backgroundImage; if (bg && bg.startsWith('url(')) { const r = el.getBoundingClientRect(); if (r.width * r.height > 60000) { const m = bg.match(/url\(["']?(.*?)["']?\)/); if (m) images.push({ src: abs(m[1]), w: 0, h: 0, alt: 'css-bg', area: Math.round(r.width * r.height), header: false, cls: '' }); } } });
      const logos: any[] = [];
      for (const i of images) if (/logo/i.test(i.src + ' ' + i.alt + ' ' + i.cls) || (i.header && /^(\/|https?:\/\/[^/]+\/?)$/.test((i.cls.split(' ').pop() || '').replace(location.origin, '') ))) logos.push({ src: i.src, kind: 'img', w: i.w, h: i.h });
      const svg = document.querySelector('header svg, [class*="logo"] svg, a[href="/"] svg, nav svg') as SVGElement | null;
      const svgLogo = svg && svg.getBoundingClientRect().width > 40 ? svg.outerHTML : '';
      for (const l of document.querySelectorAll('link[rel*="icon"]')) logos.push({ src: abs((l as any).href), kind: 'icon:' + ((l as any).sizes?.value || ''), w: 0, h: 0 });
      // fonts
      const ff = (sel: string) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily : ''; };
      const fams = new Set<string>(); (document as any).fonts.forEach((f: any) => { if (f.status === 'loaded') fams.add(f.family.replace(/["']/g, '')); });
      // colours weighted by painted area (bg) and text length (fg)
      const bgW: Record<string, number> = {}, fgW: Record<string, number> = {}, btnW: Record<string, number> = {};
      document.querySelectorAll('body, body *').forEach((el: any) => {
        const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') return;
        const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
        const bg = cs.backgroundColor; if (bg && !/rgba\(.*, 0\)$/.test(bg) && bg !== 'transparent') bgW[bg] = (bgW[bg] || 0) + Math.min(r.width * r.height, 1440 * 3000);
        const tl = [...el.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.textContent.trim()).join('').length; if (tl) fgW[cs.color] = (fgW[cs.color] || 0) + tl;
        if (/^(BUTTON|A)$/.test(el.tagName) && (el.tagName === 'BUTTON' || /btn|button/i.test(el.className)) && bg && !/rgba\(.*, 0\)$/.test(bg)) btnW[bg] = (btnW[bg] || 0) + 1;
      });
      const links = [...document.querySelectorAll('a[href]')].map((a: any) => ({ href: a.href, text: (a.innerText || '').trim().slice(0, 80) })).filter(l => l.href.startsWith('http')).slice(0, 400);
      return { title: document.title, description: meta('description') || meta('og:description'), og_image: abs(meta('og:image')), lang: document.documentElement.lang,
        images, logos, svgLogo, fonts: { display: ff('h1') || ff('h2'), text: ff('p') || ff('body'), nav: ff('nav a') , button: ff('button'), loaded: [...fams] }, bgW, fgW, btnW, links };
    });
    res.title = info.title; res.description = info.description; res.og_image = info.og_image || undefined; res.lang = info.lang;
    const clean = (s: string) => (s || '').split(',')[0].replace(/["']/g, '').trim();
    res.fonts = { display: clean(info.fonts.display), text: clean(info.fonts.text), all: [...new Set([clean(info.fonts.display), clean(info.fonts.text), clean(info.fonts.nav), clean(info.fonts.button), ...info.fonts.loaded].filter(Boolean))] };
    const hex = (c: string) => { const m = c.match(/\d+(\.\d+)?/g); if (!m) return ''; return '#' + m.slice(0, 3).map(x => Math.round(+x).toString(16).padStart(2, '0')).join(''); };
    const top = (o: Record<string, number>, role: string, n: number) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([c, w]) => ({ color: hex(c), weight: Math.round(w), role }));
    res.css_colors = [...top(info.bgW, 'background', 6), ...top(info.fgW, 'text', 4), ...top(info.btnW, 'button', 3)].filter(c => c.color);
    res.images = info.images.filter((i: any) => i.src && !i.src.startsWith('data:'));
    res.logos = info.logos;
    if (info.svgLogo) { await Bun.write(outDir + '/logo-inline.svg', info.svgLogo.includes('xmlns') ? info.svgLogo : info.svgLogo.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')); res.logos.unshift({ src: 'file:logo-inline.svg', kind: 'inline-svg', w: 0, h: 0 }); }
    res.links = info.links;
    // phone 390x844 @3x = 1170x2532
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const pp = await pctx.newPage();
    await pp.goto(res.final_url, { waitUntil: 'domcontentloaded', timeout: 45000 }); await pp.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await dismiss(pp); await pp.waitForTimeout(800); await dismiss(pp);
    await pp.screenshot({ path: outDir + '/screenshot-phone.png' }); res.shots.phone = 'screenshot-phone.png';
    for (const [k, u] of (opts.extraPages || []).entries()) {
      try { const p2 = await ctx.newPage(); await p2.goto(u, { waitUntil: 'domcontentloaded', timeout: 30000 }); await p2.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await dismiss(p2); await p2.waitForTimeout(600);
        await p2.screenshot({ path: `${outDir}/screenshot-page${k + 1}.png` }); (res.shots as any)['page' + (k + 1)] = `screenshot-page${k + 1}.png`; await p2.close(); } catch {}
    }
  } catch (e: any) { res.error = String(e?.message || e).slice(0, 300); }
  finally { await browser.close(); }
  return res;
}

// Visit a few internal pages (shop, products, gallery, menu) and return their images (largest srcset candidate, natural size, painted area).
export async function collectPageImages(urls: string[]): Promise<{ src: string; w: number; h: number; alt: string; area: number; page: string }[]> {
  if (!urls.length) return [];
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const out: any[] = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await Promise.all(urls.slice(0, 5).map(async u => {
      const p = await ctx.newPage();
      try {
        await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 30000 }); await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await settle(p);
        const imgs = await p.evaluate(() => { const abs = (x: string) => { try { return new URL(x, location.href).href; } catch { return ''; } };
          const best = (ss: string) => { let b = '', bw = 0; for (const part of (ss || '').split(/,\s+(?=\S)/)) { const [x, d] = part.trim().split(/\s+/); const w = parseFloat(d || '1') * (d?.endsWith('x') ? 1000 : 1); if (x && w >= bw) { bw = w; b = x; } } return b ? abs(b) : ''; };
          return [...document.images].map((i: any) => { const r = i.getBoundingClientRect(); return { src: best(i.srcset || i.dataset?.srcset || '') || abs(i.currentSrc || i.src || i.dataset?.src || ''), w: i.naturalWidth, h: i.naturalHeight, alt: (i.alt || '').slice(0, 100), area: Math.round(r.width * r.height) }; }); });
        for (const i of imgs) if (i.src && !i.src.startsWith('data:')) out.push({ ...i, page: u });
      } catch {} finally { await p.close(); }
    }));
  } finally { await browser.close(); }
  return out;
}
export async function phoneShots(urls: string[], outDir: string, prefix = 'screenshot-page') {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const shots: Record<string, string> = {};
  try {
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    for (const [k, u] of urls.entries()) { try { const p = await pctx.newPage(); await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 30000 }); await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await dismiss(p); await p.waitForTimeout(500); await dismiss(p);
      const f = prefix + (k + 1) + '-phone.png'; await p.screenshot({ path: outDir + '/' + f }); shots['page' + (k + 1) + '_phone'] = f; await p.close(); } catch {} }
  } finally { await browser.close(); }
  return shots;
}
