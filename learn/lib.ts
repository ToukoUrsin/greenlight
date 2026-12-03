// Shared helpers for the learn lane. Bun + TypeScript, no dependencies.
import { mkdirSync, existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
export const RUNS = process.env.GL_RUNS ?? '/bulk3/runs/arctichack';
export const LEARN = `${RUNS}/learn`;
export const SSH_KEY = `${process.env.HOME}/.ssh/verda_render_20260922`;

export type Machine = { name: string; role: string; lane: string; ip: string; gpu: string; usd_per_h: number };
export const machines = (): Machine[] => JSON.parse(readFileSync(`${RUNS}/gpu/machines.json`, 'utf8'));
export const machine = (name: string): Machine => {
  const m = machines().find((x) => x.name === name);
  if (!m) throw new Error(`no machine ${name} in RUNS/gpu/machines.json`);
  return m;
};

export const readJsonl = <T = any>(p: string): T[] =>
  existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
export const writeJson = (p: string, v: unknown) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); };
export const appendJsonl = (p: string, v: unknown) => { mkdirSync(dirname(p), { recursive: true }); appendFileSync(p, JSON.stringify(v) + '\n'); };
/** One row per GPU job in the shared ledger RUNS/gpu/usage.jsonl (the demo's per-machine table reads it). Same id is written once. */
export function usage(row: { id: string; machine: string; kind: 'fine-tune (LoRA)' | 'candidate clips' | 'evaluation clips'; gpu_seconds: number; slug: string; at?: string; [k: string]: unknown }) {
  const p = `${RUNS}/gpu/usage.jsonl`;
  if (existsSync(p) && readFileSync(p, 'utf8').includes(`"id":"${row.id}"`)) return;
  const m = machine(row.machine);
  appendJsonl(p, { at: new Date().toISOString(), ...row, gpu: row.machine, gpu_seconds: Math.round(row.gpu_seconds * 10) / 10, usd: Math.round(((row.gpu_seconds * m.usd_per_h) / 3600) * 1000) / 1000 });
}
export const arg = (name: string, def?: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
export const flag = (name: string) => process.argv.includes(`--${name}`);

export async function sh(cmd: string[], opts: { stdin?: string; quiet?: boolean } = {}): Promise<string> {
  const p = Bun.spawn(cmd, { stdin: opts.stdin ? new TextEncoder().encode(opts.stdin) : 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`${cmd.slice(0, 4).join(' ')} ... exit ${code}: ${err.slice(-800)}`);
  return out;
}
export const ssh = (ip: string, remote: string) =>
  sh(['ssh', '-i', SSH_KEY, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15', `root@${ip}`, remote]);
export const rsync = (from: string, to: string) => {
  if (!to.includes(':')) mkdirSync(to.endsWith('/') ? to : dirname(to), { recursive: true });
  return rsyncRaw(from, to);
};
const rsyncRaw = (from: string, to: string) =>
  sh(['rsync', '-a', '--partial', '-e', `ssh -i ${SSH_KEY} -o StrictHostKeyChecking=accept-new`, from, to]);

// Claude through the Claude gateway. Run scripts as:  hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun learn/<script>.ts
export type Block = { type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };
export const imageBlock = (path: string): Block => ({
  type: 'image',
  source: { type: 'base64', media_type: path.endsWith('.png') ? 'image/png' : 'image/jpeg', data: readFileSync(path).toString('base64') },
});
export let tokens = { in: 0, out: 0 };
export async function claude(content: Block[], opts: { model?: string; system?: string; max_tokens?: number } = {}): Promise<string> {
  const base = process.env.ANTHROPIC_BASE_URL, key = process.env.ANTHROPIC_API_KEY;
  if (!base || !key) throw new Error('run under: hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun ...');
  const body = { model: opts.model ?? 'claude-opus-5-5', max_tokens: opts.max_tokens ?? 1200, system: opts.system, messages: [{ role: 'user', content }] };
  let last = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(`${base}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as any);
    if (r.ok) {
      const j: any = await r.json();
      tokens.in += j.usage?.input_tokens ?? 0; tokens.out += j.usage?.output_tokens ?? 0;
      return (j.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    }
    last = `${r.status} ${(await r.text()).slice(0, 300)}`;
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  throw new Error(`claude failed: ${last}`);
}
export const parseJson = <T = any>(text: string): T => {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error(`no JSON in: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(a, b + 1));
};
export async function pool<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i], i); } }));
  return out;
}
