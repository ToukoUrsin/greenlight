// Brand font files for the editor: download the Google Fonts families mapped in brand.fonts_clean (exact = the site's own font; else the nearest free substitute).
//   bun hunter/cli.ts fonts SLUG[,SLUG] | --all     -> RUNS/biz/<slug>/assets/fonts/*.ttf and dossier.brand.font_files (additive; allowed on frozen dossiers)
import { RUNS, ensure, now, pool } from './util.ts';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'fs';

const UA = 'curl/8.5'; // a non-browser UA => css2 answers with one full truetype file per weight
async function fetchFamily(family: string, dir: string) {
  const out: { weight: number; style: string; file: string; url: string }[] = [];
  for (const spec of [family.replace(/ /g, '+') + ':ital,wght@0,400;0,700;1,400', family.replace(/ /g, '+') + ':wght@400;700', family.replace(/ /g, '+')]) {
    const r = await fetch('https://fonts.googleapis.com/css2?family=' + spec + '&display=swap', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (!r?.ok) continue; const css = await r.text();
    for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
      const b = m[1]; const url = (b.match(/url\((https:[^)]+\.ttf)\)/) || [])[1]; if (!url) continue;
      const weight = Number((b.match(/font-weight:\s*(\d+)/) || [])[1] || 400); const style = (b.match(/font-style:\s*(\w+)/) || [])[1] || 'normal';
      const file = family.replace(/[^A-Za-z0-9]+/g, '') + '-' + weight + (style === 'italic' ? 'i' : '') + '.ttf';
      if (out.some(o => o.file === file)) continue;
      if (!existsSync(dir + '/' + file)) { const fr = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null); if (!fr?.ok) continue; await Bun.write(dir + '/' + file, await fr.arrayBuffer()); }
      out.push({ weight, style, file: 'assets/fonts/' + file, url });
    }
    if (out.length) break;
  }
  return out;
}
// the site's own font files (woff2/woff/ttf from its CSS @font-face), for brand fonts that are not on Google Fonts
async function siteFonts(d: any, families: string[], dir: string) {
  const BUA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' };
  const html = await (await fetch(d.url, { headers: BUA, signal: AbortSignal.timeout(20000) })).text();
  const cssUrls = [...html.matchAll(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi)].map(m => (m[0].match(/href=["']([^"']+)["']/) || [])[1]).filter(Boolean).map(h => new URL(h.replace(/&amp;/g, '&'), d.url).href).slice(0, 25);
  const blocks: { css: string; base: string }[] = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => ({ css: m[1], base: d.url }));
  await Promise.all(cssUrls.map(async u => { try { const r = await fetch(u, { headers: BUA, signal: AbortSignal.timeout(15000) }); if (r.ok) { const css = await r.text(); blocks.push({ css, base: u }); for (const im of css.matchAll(/@import\s+(?:url\()?["']?([^"')\s]+)/g)) { try { const iu = new URL(im[1], u).href; const r2 = await fetch(iu, { headers: BUA, signal: AbortSignal.timeout(15000) }); if (r2.ok) blocks.push({ css: await r2.text(), base: iu }); } catch {} } } } catch {} }));
  const out: any = {};
  for (const fam of families) {
    const key = fam.toLowerCase().replace(/[^a-z0-9]/g, ''); const files: any[] = [];
    for (const b of blocks) for (const m of b.css.matchAll(/@font-face\s*{([^}]*)}/g)) {
      const ff = ((m[1].match(/font-family:\s*["']?([^;"']+)/) || [])[1] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!ff || !(ff === key || ff.startsWith(key) || key.startsWith(ff))) continue;
      const srcs = [...m[1].matchAll(/url\(["']?([^"')]+)["']?\)\s*format\(["']?(woff2|woff|truetype|opentype)/g)];
      const pick = srcs.find(s => s[2] === 'woff2') || srcs[0]; if (!pick) continue;
      const url = new URL(pick[1], b.base).href; const weight = Number((m[1].match(/font-weight:\s*(\d+)/) || [])[1] || 400);
      const ext = pick[2] === 'truetype' ? 'ttf' : pick[2] === 'opentype' ? 'otf' : pick[2];
      const file = 'site-' + fam.replace(/[^A-Za-z0-9]+/g, '') + '-' + weight + '-' + files.length + '.' + ext;
      if (files.length >= 4 || files.some(x => x.url === url)) continue;
      try { const r = await fetch(url, { headers: { ...BUA, referer: d.url }, signal: AbortSignal.timeout(15000) }); if (!r.ok) continue; const buf = await r.arrayBuffer(); if (buf.byteLength < 4000) continue; await Bun.write(dir + '/' + file, buf); files.push({ weight, file: 'assets/fonts/' + file, url }); } catch {}
    }
    if (files.length) out[fam] = files;
  }
  return out;
}
export async function addFonts(slug: string) {
  const dir = RUNS + '/biz/' + slug; const f = dir + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8'));
  const fc = d.brand?.fonts_clean; if (!fc) return { slug, skipped: 'no fonts_clean (run refresh first)' };
  const fdir = ensure(dir + '/assets/fonts'); const res: any = { source: 'fonts.google.com (OFL)', at: now() };
  for (const role of ['display', 'text']) { const fam = fc[role + '_google']; if (!fam) continue; const files = await fetchFamily(fam, fdir); if (files.length) res[role] = { family: fam, site_font: fc[role], exact: !!fc[role + '_exact'], files }; }
  const need = ['display', 'text'].filter(r => fc[r] && !fc[r + '_exact']).map(r => fc[r]);
  const raw = [d.brand?.fonts?.display, d.brand?.fonts?.text].filter(Boolean).map((x: string) => x.split(',')[0].replace(/["']/g, '').trim());
  if (need.length) { try { const sf = await siteFonts(d, [...new Set([...need, ...raw])], fdir); if (Object.keys(sf).length) res.site = sf; } catch {} }
  const d2: any = JSON.parse(readFileSync(f, 'utf8')); d2.brand.font_files = res; writeFileSync(f + '.tmp', JSON.stringify(d2, null, 2)); renameSync(f + '.tmp', f);
  return { slug, site: res.site ? Object.keys(res.site).join(', ') : null, display: res.display ? res.display.family + (res.display.exact ? '' : ' (substitute for ' + res.display.site_font + ')') + ' x' + res.display.files.length : null, text: res.text ? res.text.family + ' x' + res.text.files.length : null };
}
export async function addFontsMany(slugs: string[]) { return pool(slugs, 6, s => addFonts(s).catch(e => ({ slug: s, error: String(e).slice(0, 160) }))); }
