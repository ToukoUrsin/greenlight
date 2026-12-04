// Claude through the Claude gateway (ANTHROPIC_BASE_URL + ANTHROPIC_API_KEY set by claude-gateway). cli.ts re-execs itself under hsec when missing.
// SPEC 14:16 EET: every call is Fable 5.2 at high effort; the old names stay so callers need no change
export const FABLE = process.env.GL_HUNTER_MODEL || 'claude-opus-5-5', HAIKU = FABLE, OPUS = FABLE;   // 4 Dec 01:28 UTC: research on Opus 5.5, Fable seats are kept for storyboard final and critique
export let llmCalls = 0;
export async function claude(content: any[] | string, opts: { model?: string; max_tokens?: number; system?: string; tools?: any[] } = {}): Promise<string> {
  const base = process.env.ANTHROPIC_BASE_URL, key = process.env.ANTHROPIC_API_KEY;
  if (!base || !key) throw new Error('no Claude gateway env (run via hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway)');
  const body: any = { model: opts.model || FABLE, max_tokens: Math.max(opts.max_tokens || 4000, 32000), output_config: { effort: 'high' }, messages: [{ role: 'user', content: typeof content === 'string' ? [{ type: 'text', text: content }] : content }] };
  if (opts.system) body.system = opts.system;
  if (opts.tools) body.tools = opts.tools; // e.g. the server-side web search tool
  let last = '';
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(base.replace(/\/$/, '') + '/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(600000) });
      const t = await r.text(); last = t.slice(0, 300);
      if (!r.ok) { await Bun.sleep(2000 * (a + 1)); continue; }
      llmCalls++;
      const j = JSON.parse(t); return (j.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
    } catch (e: any) { last = String(e?.message || e); await Bun.sleep(1500); }
  }
  throw new Error('claude failed: ' + last);
}
export function parseJson<T = any>(s: string): T | null {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/); const raw = m ? m[1] : s;
  const i = Math.min(...['{', '['].map(c => { const k = raw.indexOf(c); return k < 0 ? 1e9 : k; }));
  const jx = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
  try { return JSON.parse(raw.slice(i, jx + 1)); } catch { return null; }
}
export async function imageBlock(path: string) {
  const b = Buffer.from(await Bun.file(path).arrayBuffer()).toString('base64');
  const mt = path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return { type: 'image', source: { type: 'base64', media_type: mt, data: b } };
}
