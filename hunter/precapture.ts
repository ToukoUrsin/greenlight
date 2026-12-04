// Site capture off the box (4.12 night): the Chrome part of a dossier, run on a Fly machine through drun. No keys, no LLM.
//   bun precapture.ts LIST.tsv OUTDIR [CONC]     LIST lines: URL segment city country slug name (tab separated)
// Writes OUTDIR/<slug>/capture.json ({ site, imgPages, more }) and OUTDIR/<slug>/assets/* (screenshots); dossier.ts reads them through GL_CAPTURE_DIR.
import { captureSite, collectPageImages } from './lib/site.ts';
import { LOCALE, ccOf, host, pool } from './lib/util.ts';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
const [list, out, conc] = process.argv.slice(2);
const rows = readFileSync(list!, 'utf8').split('\n').filter(Boolean).map(l => l.split('\t'));
const within = <T>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout ' + ms)), ms))]);
await pool(rows, Number(conc) || 4, async r => {
  const [url, , , country, slug] = r as string[]; const t0 = Date.now(); const dir = out + '/' + slug; const assets = dir + '/assets'; mkdirSync(assets, { recursive: true }); const cc = ccOf(country || 'US'); const dom = host(url!);
  let site: any = null, more: any[] = [], imgPages: string[] = [], error: string | undefined;
  try {
    site = await within(cc !== 'FI' && cc !== 'US' ? captureSite(url!, assets, { locale: LOCALE[cc] }) : captureSite(url!, assets), 120000);
    const fdom = host(site.final_url || url!); const links = (site.links || []).map((l: any) => l.href).filter((h: string) => host(h) === dom || host(h) === fdom);
    imgPages = [...new Set<string>(links.filter((h: string) => { try { return /\/(shop|kauppa|verkkokauppa|tuotteet|products?|collections?|galleria|gallery|menu|tarjonta|valikoima|portfolio|works|teokset|store)(\/|$)/i.test(new URL(h).pathname) && !/\/(cart|account|login|checkout)/.test(h); } catch { return false; } }).map((h: string) => h.split('#')[0]!))].slice(0, 4);
    if (imgPages.length) more = await within(collectPageImages(imgPages), 90000).catch(() => []);
  } catch (e: any) { error = String(e?.message || e).slice(0, 300); }
  writeFileSync(dir + '/capture.json', JSON.stringify({ url, slug, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), site, imgPages, more, error }));
  console.log([slug, error || site?.error ? 'ERR ' + (error || site.error).slice(0, 100) : 'ok', (site?.images || []).length + ' imgs', more.length + ' more', Math.round((Date.now() - t0) / 1000) + ' s'].join('\t'));
});
process.exit(0);
