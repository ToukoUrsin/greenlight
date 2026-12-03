// Subprocess runner: timeout, log file per stage, GL_USAGE parsing.
import { appendLine, REPO } from './common.ts';

export interface Usage { gpu_seconds?: number; machine?: string; keenable_calls?: number; keenable_usd?: number; tokens_in?: number; tokens_out?: number; model?: string; usd?: number }
export interface ProcResult { code: number; stdout: string; stderr: string; seconds: number; usage: Usage; timedOut: boolean; lastJson?: any }

/** Merge every 'GL_USAGE {json}' line (summing numbers). */
const USAGE_NUM = ['gpu_seconds', 'keenable_calls', 'keenable_usd', 'tokens_in', 'tokens_out', 'usd'] as const;
export function parseUsage(text: string): Usage {
  const u: any = {};
  for (const m of text.matchAll(/^GL_USAGE\s+(\{.*\})\s*$/gm)) {
    try {
      const j = JSON.parse(m[1]);
      if (j.list_price_usd !== undefined && j.usd === undefined) j.usd = j.list_price_usd;
      if (j.cost_usd !== undefined && j.usd === undefined) j.usd = j.cost_usd;
      for (const k of USAGE_NUM) if (typeof j[k] === 'number') u[k] = (u[k] || 0) + j[k];
      if (j.model) u.model = j.model; if (j.machine) u.machine = j.machine;
    } catch {}
  }
  return u;
}
/** The last line of stdout that parses as a JSON object (lane CLIs often print their result that way). */
export function lastJsonLine(text: string): any {
  const lines = text.trim().split('\n').filter(l => !l.startsWith('GL_USAGE'));
  for (let i = lines.length - 1; i >= 0; i--) { const t = lines[i].trim(); if (t.startsWith('{') && t.endsWith('}')) { try { return JSON.parse(t); } catch {} } }
  // pretty-printed: the last line that starts a JSON object at column 0, parsed to the end
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].startsWith('{')) { try { return JSON.parse(lines.slice(i).join('\n')); } catch {} }
}
/** usage a lane CLI reports in its result JSON (director: list_price_usd; hunter: keenable{calls,cost_usd}) */
export function usageFromJson(j: any): Usage {
  if (!j || typeof j !== 'object') return {};
  const u: Usage = {};
  const usd = j.list_price_usd ?? j.cost_usd ?? j.usd;
  if (typeof usd === 'number') u.usd = usd;
  if (j.keenable) { u.keenable_calls = j.keenable.calls; u.keenable_usd = j.keenable.cost_usd; }
  if (j.gpu_seconds) u.gpu_seconds = j.gpu_seconds;
  return u;
}

export async function run(cmd: string[], opts: { cwd?: string; timeoutMs?: number; log?: string; env?: Record<string, string>; nice?: boolean } = {}): Promise<ProcResult> {
  const t0 = performance.now();
  const full = opts.nice ? ['nice', '-n', '10', ...cmd] : cmd;
  if (opts.log) appendLine(opts.log, `\n$ ${full.join(' ')}   # ${new Date().toISOString()}`);
  const p = Bun.spawn(full, { cwd: opts.cwd || REPO, env: { ...process.env, ...(opts.env || {}) }, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
  let timedOut = false;
  const timer = opts.timeoutMs ? setTimeout(() => { timedOut = true; try { p.kill('SIGTERM'); setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 5000); } catch {} }, opts.timeoutMs) : null;
  const pump = async (s: ReadableStream<Uint8Array>, tag: string) => {
    let all = ''; const dec = new TextDecoder();
    for await (const chunk of s as any) { const t = dec.decode(chunk, { stream: true }); all += t; if (opts.log) appendLine(opts.log, t.replace(/\n$/, '').split('\n').map(l => tag + l).join('\n')); }
    return all;
  };
  const [stdout, stderr] = await Promise.all([pump(p.stdout, ''), pump(p.stderr, '! ')]);
  const code = await p.exited;
  if (timer) clearTimeout(timer);
  const seconds = (performance.now() - t0) / 1000;
  if (opts.log) appendLine(opts.log, `# exit ${code}${timedOut ? ' (timeout)' : ''} after ${seconds.toFixed(1)} s`);
  const r = { code: timedOut ? 124 : code, stdout, stderr, seconds, timedOut, lastJson: lastJsonLine(stdout), usage: {} as Usage };
  r.usage = { ...usageFromJson(r.lastJson), ...parseUsage(stdout + '\n' + stderr) };
  return r;
}

export const tail = (s: string, n = 600) => (s.length > n ? '...' + s.slice(-n) : s).trim();
