// Shared helpers for the pipeline lane. Bun + TS, no deps.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync, readdirSync, statSync } from 'fs';
import { dirname, join } from 'path';

export const REPO = join(import.meta.dir, '..', '..');
export const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
export const BIZ = join(RUNS, 'biz');
export const bizDir = (slug: string) => join(BIZ, slug);
export const nowIso = () => new Date().toISOString();
export const hhmm = () => new Date().toISOString().slice(11, 16) + ' UTC';

export function readJSON<T = any>(p: string, fallback?: T): T {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { if (fallback !== undefined) return fallback; throw e; }
}
export function writeJSON(p: string, v: unknown) {
  mkdirSync(dirname(p), { recursive: true });
  const tmp = p + '.tmp' + process.pid + Math.random().toString(36).slice(2, 6);
  writeFileSync(tmp, JSON.stringify(v, null, 2));
  renameSync(tmp, p);
}
export const exists = (p?: string) => !!p && existsSync(p);
export const nonEmpty = (p?: string) => { try { const s = statSync(p!); return s.isFile() && s.size > 0; } catch { return false; } };
export const mkdirp = (p: string) => (mkdirSync(p, { recursive: true }), p);
export const appendLine = (p: string, line: string) => { mkdirp(dirname(p)); appendFileSync(p, line + '\n'); };
export const readText = (p: string, fb = '') => { try { return readFileSync(p, 'utf8'); } catch { return fb; } };
export const ls = (p: string) => { try { return readdirSync(p); } catch { return []; } };

/** slug from a URL: hostname labels minus www and the TLD, joined by '-' (creem.io -> creem, www.cafe-x.fi -> cafe-x). */
export function slugFromUrl(u: string): string {
  let h = u;
  try { h = new URL(u.includes('://') ? u : 'https://' + u).hostname; } catch {}
  const parts = h.toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
  if (parts.length > 1) parts.pop();
  return parts.join('-').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'biz';
}
export const isUrl = (s: string) => /^https?:\/\//i.test(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s);
export const normUrl = (s: string) => (/^https?:\/\//i.test(s) ? s : 'https://' + s);
export const hostOf = (u: string) => { try { return new URL(normUrl(u)).hostname.replace(/^www\./, ''); } catch { return u; } };

/** Find an existing biz dir for a URL (any lane may have chosen the slug). */
export function findSlugForUrl(u: string): string | undefined {
  const h = hostOf(u);
  // the slug the hostname gives wins; lanes' test dirs (_x, standin-x) never match (11:13: an order for kaffaroastery.fi matched _editor-standin-video)
  const own = slugFromUrl(u); const od = readJSON<any>(join(BIZ, own, 'dossier.json'), null as any);
  if (od?.url && hostOf(od.url) === h) return own;
  for (const s of ls(BIZ)) {
    if (s.startsWith('_') || s.startsWith('standin')) continue;
    const d = readJSON<any>(join(BIZ, s, 'dossier.json'), null as any);
    if (d?.url && hostOf(d.url) === h) return s;
  }
}
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
