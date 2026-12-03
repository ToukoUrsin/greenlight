// Append more vision-checked photos to an existing (possibly frozen) dossier: never renames or removes a file, only adds photo-NN above the current max.
//   bun hunter/cli.ts photos SLUG [--pages URL,URL]
import { Ledger, fetchPages } from './keenable.ts';
import { collectPageImages } from './site.ts';
import { collectImages } from './dossier.ts';
import { RUNS, ensure, host, sh } from './util.ts';
import { existsSync, readFileSync, writeFileSync, renameSync, copyFileSync, readdirSync, rmSync } from 'fs';
import { createHash } from 'crypto';
const md5 = (f: string) => createHash('md5').update(readFileSync(f)).digest('hex');
export async function morePhotos(slug: string, pages?: string[]) {
  const dir = RUNS + '/biz/' + slug; const f = dir + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8')); const L = new Ledger();
  const dom = host(d.url); let urls = pages || [];
  if (!urls.length) {
    const r = await fetchPages(L, [d.url], { content: { max_chars: 3000, links: 250 } }).catch(() => null);
    const links = [...new Set(((r?.results?.[0]?.links) || []).map((l: any) => String(l.url || '').split('#')[0]).filter((u: string) => host(u) === dom))] as string[];
    const re = /(shop|kauppa|verkkokauppa|tuotteet|tuote|products?|collections?|galleria|gallery|menu|ruokalista|kakut|cakes?|leivokset|pastr|bakery|leipomo|catering|tilauskakut|juhla|celebrat|wedding|hää|sortiment|valikoima|portfolio|kahvila|cafe)/i;
    urls = links.filter(u => { try { return re.test(new URL(u).pathname) && !/(cart|account|login|checkout|privacy|terms|cookie)/i.test(u); } catch { return false; } }).slice(0, 5);
  }
  const imgs = await collectPageImages(urls).catch(() => []);
  const tmp = ensure(dir + '/assets/_more'); rmSync(tmp, { recursive: true, force: true }); ensure(tmp);
  const site: any = { images: imgs.map(m => ({ src: m.src, w: m.w, h: m.h, alt: m.alt, area: m.area, header: false })), logos: [], og_image: undefined, fast: false };
  const r = await collectImages(site, { photos: [] }, tmp, d.name, (s: string) => console.error('[photos ' + slug + '] ' + s));
  const have = new Set((d.images || []).filter((i: any) => existsSync(dir + '/' + i.file)).map((i: any) => md5(dir + '/' + i.file)));
  let n = Math.max(0, ...readdirSync(dir + '/assets').map(x => Number((x.match(/^photo-(\d+)\./) || [])[1] || 0)));
  const added: any[] = [];
  for (const im of r.images.filter((i: any) => i.kind !== 'logo')) {
    const src = tmp + '/' + im.file.replace('assets/', ''); if (!existsSync(src)) continue; const h = md5(src); if (have.has(h)) continue; have.add(h);
    const nf = 'photo-' + String(++n).padStart(2, '0') + '.' + src.split('.').pop(); copyFileSync(src, dir + '/assets/' + nf);
    const { product, quality, ...rest } = im; added.push({ ...rest, file: 'assets/' + nf, note: (im.note || '') + '; added ' + new Date().toISOString().slice(11, 16) + 'Z' });
  }
  rmSync(tmp, { recursive: true, force: true });
  const d2: any = JSON.parse(readFileSync(f, 'utf8')); const firstShot = d2.images.findIndex((i: any) => i.kind === 'screenshot' || i.kind === 'logo');
  d2.images.splice(firstShot < 0 ? d2.images.length : firstShot, 0, ...added);
  d2.keenable.calls += L.calls; d2.keenable.cost_usd = Math.round((d2.keenable.cost_usd + L.cost) * 10000) / 10000;
  writeFileSync(f + '.tmp', JSON.stringify(d2, null, 2)); renameSync(f + '.tmp', f);
  const kept = d2.images.filter((i: any) => ['product', 'place', 'people'].includes(i.kind)).map((i: any) => dir + '/' + i.file);
  if (kept.length) await sh(['montage', ...kept.map((x: string) => x + '[0]'), '-tile', '6x', '-geometry', '260x260+4+4', '-background', '#111', dir + '/assets/contact-kept.jpg']);
  return { slug, pages: urls, found: imgs.length, added: added.length, photos_now: kept.length };
}
