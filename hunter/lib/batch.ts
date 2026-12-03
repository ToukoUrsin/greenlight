// Build many dossiers in parallel. FILE lines: URL [segment] [kind] [city]   (# comments ok)
import { buildDossier } from './dossier.ts';
import { pool, RUNS, ensure } from './util.ts';
import { appendFileSync, readFileSync } from 'fs';
export async function runBatch(file: string, conc = 4, country?: string) {
  const lines = readFileSync(file, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  ensure(RUNS + '/hunter'); const t0 = Date.now(); const log = RUNS + '/hunter/batch.jsonl';
  const res = await pool(lines, conc, async (l) => {
    const [url, segment, kind, ...city] = l.split(/\s+/); const t = Date.now();
    try { const d = await buildDossier(url, { segment, kind: (kind as any) || 'smb', city: city.join(' ') || undefined, country, log: (s: string) => console.error('[' + url + '] ' + s) });
      const r = { url, slug: d.slug, ok: true, score: d.signals.score, reviews: d.reviews.length, photos: d.images.filter((i: any) => ['product', 'place', 'people'].includes(i.kind)).length, history: d.history.length, calls: d.keenable.calls, cost: d.keenable.cost_usd, s: Math.round((Date.now() - t) / 1000) };
      appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), ...r }) + '\n'); return r;
    } catch (e: any) { const r = { url, ok: false, error: String(e?.message || e).slice(0, 200) }; appendFileSync(log, JSON.stringify(r) + '\n'); return r; }
  });
  console.log(JSON.stringify({ n: res.length, ok: res.filter((r: any) => r?.ok).length, seconds: Math.round((Date.now() - t0) / 1000), results: res }, null, 1));
}
