// brain: shared helpers. Bun + TypeScript, no dependencies. Reads other lanes' outputs, writes only RUNS/brain and brain/.
import { mkdirSync, existsSync, readFileSync, writeFileSync, appendFileSync, readdirSync, statSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

export const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
export const RUNS = process.env.GL_RUNS ?? '/bulk3/runs/arctichack';
export const BRAIN = process.env.GL_BRAIN ?? RUNS + '/brain';
export const WALL_BAR = 7.5;            // the director's bar for the Wall (SPEC, 13:05 EET)

export const readJson = <T = any>(p: string): T | undefined => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return undefined; } };
export const readText = (p: string): string => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
export const readJsonl = <T = any>(p: string): T[] => readText(p).split('\n').filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
export const writeJson = (p: string, v: unknown) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p + '.tmp', JSON.stringify(v, null, 1) + '\n'); renameSync(p + '.tmp', p); };
export const writeText = (p: string, s: string) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); };
export const appendJsonl = (p: string, v: unknown) => { mkdirSync(dirname(p), { recursive: true }); appendFileSync(p, JSON.stringify(v) + '\n'); };
export const ls = (p: string): string[] => { try { return readdirSync(p).sort(); } catch { return []; } };
export const mtime = (p: string): string | undefined => { try { return statSync(p).mtime.toISOString(); } catch { return undefined; } };
export { existsSync };

export const arg = (name: string, def?: string) => { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : def; };
export const flag = (name: string) => process.argv.includes('--' + name);

export const r2 = (x: number) => Math.round(x * 100) / 100;
export const r3 = (x: number) => Math.round(x * 1000) / 1000;
export const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const hhmm = (iso?: string) => (iso ? iso.slice(11, 16) + ' UTC' : '?');

// Spearman rank correlation (ties get the mean rank). Returns NaN under 4 pairs.
export function spearman(xs: number[], ys: number[]): number {
  if (xs.length < 4) return NaN;
  const rank = (a: number[]) => { const idx = a.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]); const r = new Array(a.length); for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1; i = j + 1; } return r as number[]; };
  const a = rank(xs), b = rank(ys), ma = mean(a), mb = mean(b);
  let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? n / Math.sqrt(da * db) : NaN;
}

// The four honest labels a policy can carry, weakest to strongest. Every belief names one.
export type Signal = 'designed (no data)' | 'backtest' | 'critic score (stand-in for sales)' | 'judge score (stand-in for sales)' | 'measured cost' | 'test sales (our own sandbox events)' | 'real sales';
export type Belief = { key: string; stage: string; value: unknown; text: string; signal: Signal; n: number };
