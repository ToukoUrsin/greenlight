// shared helpers for the Keenable side of the ads fine-tune (round 1)
import { Ledger } from '../../../hunter/lib/keenable.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync } from 'fs';
export const OUT = '/bulk3/runs/arctichack/learn/ads-round1/keenable';
mkdirSync(OUT + '/raw', { recursive: true }); mkdirSync(OUT + '/ledger-parts', { recursive: true });
export const now = () => new Date().toISOString();
export function readJsonl(f: string): any[] { if (!existsSync(f)) return []; return readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
export const append = (f: string, rows: any[]) => { if (rows.length) appendFileSync(f, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); };
export const writeJsonl = (f: string, rows: any[]) => writeFileSync(f, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
export async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { console.error('pool', String(e).slice(0, 200)); out[k] = null as any; } } }));
  return out;
}
export function host(u?: string) { try { return new URL(u!).hostname.replace(/^www\./, ''); } catch { return ''; } }
export const normName = (s: string) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const normText = (s: string) => (s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>`|]+/g, ' ').replace(/[^\p{L}\p{N}%$€£.,'!?-]+/gu, ' ').replace(/\s+/g, ' ').trim();
// a quote counts as verbatim if it appears in the page (normalized) or a 10-word run of it does
export function quoteInPage(quote: string, page: string) {
  const q = normText(quote), p = normText(page); if (!q || q.length < 15) return false;
  if (p.includes(q)) return true;
  const w = q.split(' '); const n = Math.min(10, w.length); if (w.length < 6) return false;
  for (let i = 0; i + n <= w.length; i++) if (p.includes(w.slice(i, i + n).join(' '))) return true;
  return false;
}
// Keenable 429s (org limit 10 rps shared with other threads): back off and retry
export async function retry<T>(fn: () => Promise<T>, tries = 6): Promise<T> {
  let last: any; for (let k = 0; k < tries; k++) { try { return await fn(); } catch (e) { last = e; if (!/ 429|rate limit| 5\d\d:|timed? ?out|aborted/i.test(String(e))) throw e; await Bun.sleep(2000 * (k + 1) + Math.random() * 1500); } } throw last;
}
// one ledger part file per run; ledger.json is rebuilt from all parts
export function saveLedger(L: Ledger, script: string, runId: string) {
  writeFileSync(OUT + '/ledger-parts/' + script + '-' + runId + '.json', JSON.stringify({ script, run: runId, calls: L.calls, cost_usd: L.cost, entries: L.entries }, null, 0));
  const parts = readdirSync(OUT + '/ledger-parts').filter(f => f.endsWith('.json')).map(f => { try { return JSON.parse(readFileSync(OUT + '/ledger-parts/' + f, 'utf8')); } catch { return null; } }).filter(Boolean);
  const per: Record<string, { calls: number; cost_usd: number; errors: number }> = {}; const byScript: Record<string, { calls: number; cost_usd: number }> = {};
  let calls = 0, cost = 0;
  for (const p of parts) { for (const e of p.entries || []) { const k = e.endpoint.replace(/\/v1\//, '').replace(/\/[a-z0-9_-]{16,}.*/i, '/:id'); per[k] ||= { calls: 0, cost_usd: 0, errors: 0 }; per[k].calls++; per[k].cost_usd += e.cost_usd; if (!e.ok) per[k].errors++; calls++; cost += e.cost_usd; }
    byScript[p.script] ||= { calls: 0, cost_usd: 0 }; byScript[p.script].calls += p.calls; byScript[p.script].cost_usd += p.cost_usd; }
  for (const v of Object.values(per)) v.cost_usd = Math.round(v.cost_usd * 10000) / 10000; for (const v of Object.values(byScript)) v.cost_usd = Math.round(v.cost_usd * 10000) / 10000;
  writeFileSync(OUT + '/ledger.json', JSON.stringify({ updated_at: now(), calls, cost_usd: Math.round(cost * 10000) / 10000, per_feature: per, per_script: byScript, note: 'cost as Keenable reported it in usage.cost per response; monitor CRUD/poll calls (GET/POST /v1/monitors) are counted in calls with cost 0 unless Keenable reports one' }, null, 1));
}
// video links that can become training clips
export const VIDEO_RE = /https?:\/\/(?:www\.|m\.|vm\.|vt\.)?(?:tiktok\.com\/@[\w.-]+\/video\/\d+|tiktok\.com\/t\/\w+|vm\.tiktok\.com\/\w+|instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/[\w-]+|youtube\.com\/(?:watch\?v=[\w-]+|shorts\/[\w-]+|embed\/[\w-]+)|youtu\.be\/[\w-]+|facebook\.com\/(?:[\w.]+\/videos\/[\w.\/-]+|watch\/?\?v=\d+|reel\/\d+|ads\/library\/\?id=\d+)|fb\.watch\/\w+|vimeo\.com\/\d+)/i;
export function platformOf(u?: string | null) { if (!u) return null; const h = host(u); if (/tiktok/.test(h)) return 'tiktok'; if (/instagram/.test(h)) return 'instagram'; if (/youtu/.test(h)) return 'youtube'; if (/facebook|fb\.watch/.test(h)) return /ads\/library/.test(u) ? 'meta-ad-library' : 'facebook'; if (/vimeo/.test(h)) return 'vimeo'; return null; }
export function videoIdOf(u: string) { const m = u.match(/(?:video\/|reel\/|reels\/|\/p\/|tv\/|v=|shorts\/|embed\/|youtu\.be\/|videos\/(?:[\w.-]+\/)?|id=|fb\.watch\/|vimeo\.com\/|\/t\/|tiktok\.com\/)([\w-]{5,})/i); return m ? m[1] : null; }
