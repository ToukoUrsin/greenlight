// One limit for every ElevenLabs request made on this machine: audio/elgate.sh (5 flock slots in /tmp; a caller waits for a slot, it never fails on the limit).
// The subscription allows 5 requests at once; the sixth gets HTTP 429 concurrent_limit_exceeded. Music, sound effects and speech share that limit.
//   gated(cmd)        prefix for a command that makes ONE request (a curl): the slot is held exactly as long as that command runs
//   withElSlot(fn)    holds a slot while fn runs (for fetch() callers)
//   elFetch(url, init) fetch through a slot, body read inside the slot, a 429 waits and goes again (the backstop for requests made on other machines)
import { resolve } from "node:path";

export const EL_GATE = resolve(import.meta.dir, "elgate.sh");
export const gated = (cmd: string[]) => [EL_GATE, ...cmd];
export const wait429 = () => new Promise((ok) => setTimeout(ok, 6000 + Math.random() * 12000));
export const RETRIES_429 = 60;   // about 12 minutes

/** Take a slot; the returned function gives it back. The slot is held by a small child process that ends when this process ends, so a crash cannot keep it. */
export async function elSlot(): Promise<() => Promise<void>> {
  let p: any;
  try {
    p = Bun.spawn([EL_GATE, "sh", "-c", "echo READY; exec cat >/dev/null"], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    const rd = p.stdout.getReader(); await rd.read(); rd.releaseLock();   // READY: the slot is ours (end of file instead: the gate could not run, go on without it)
  } catch { return async () => {}; }
  let done = false;
  return async () => { if (done) return; done = true; try { p.stdin.end(); } catch {} const t = setTimeout(() => { try { p.kill(); } catch {} }, 2000); try { await p.exited; } catch {} clearTimeout(t); };
}

export async function withElSlot<T>(fn: () => Promise<T>): Promise<T> {
  const release = await elSlot();
  try { return await fn(); } finally { await release(); }
}

/** fetch() for api.elevenlabs.io: one slot per request, the whole answer read before the slot is given back, 429 retried for about 12 minutes. */
export async function elFetch(url: string, init?: RequestInit): Promise<Response> {
  let r: Response | undefined;
  for (let i = 0; i <= RETRIES_429; i++) {
    r = await withElSlot(async () => { const x = await fetch(url, init); const buf = await x.arrayBuffer(); const h = new Headers(x.headers); h.delete("content-encoding"); h.delete("content-length"); return new Response(buf, { status: x.status, statusText: x.statusText, headers: h }); });
    if (r.status !== 429) break;
    if (i < RETRIES_429) await wait429();
  }
  return r!;
}
