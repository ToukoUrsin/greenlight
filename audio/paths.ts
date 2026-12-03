// Shared paths and small helpers for the audio lane.
import { mkdirSync, existsSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const RUNS = process.env.GL_RUNS || "/bulk3/runs/arctichack";
export const AUDIO = `${RUNS}/audio`;
export const SFX_DIR = `${AUDIO}/sfx`;
export const MUSIC_DIR = `${AUDIO}/music`;
export const REVIEW = `${RUNS}/review/audio`;
export const FPS = 30;
export const SR = 48000;

export const bizDir = (slug: string) => `${RUNS}/biz/${slug}`;
export const bizAudio = (slug: string) => { const d = `${bizDir(slug)}/audio`; mkdirSync(d, { recursive: true }); return d; };
export const ensure = (d: string) => { mkdirSync(d, { recursive: true }); return d; };
export const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
export const exists = existsSync;
export const round = (x: number, d = 3) => { const k = 10 ** d; return Math.round(x * k) / k; };
export const ledger = (row: Record<string, unknown>) => { ensure(AUDIO); appendFileSync(`${AUDIO}/ledger.jsonl`, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n"); };

export async function sh(cmd: string[], opts: { env?: Record<string, string>; stdin?: Uint8Array } = {}): Promise<{ code: number; out: string; err: string }> {
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe", stdin: opts.stdin ? "pipe" : "ignore", env: { ...process.env, ...(opts.env || {}) } });
  if (opts.stdin) { p.stdin!.write(opts.stdin); p.stdin!.end(); }
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out, err };
}
