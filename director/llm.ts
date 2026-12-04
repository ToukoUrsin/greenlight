// Claude through the Claude gateway. One helper: ask() returns parsed JSON (structured output when the proxy takes it, tolerant parse otherwise).
import Anthropic from '@anthropic-ai/sdk'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

// 4 Dec 00:41 UTC (coordinator): the Fable seats ran dry at 00:00 UTC. Fable 5.2 only where it decides quality: the final storyboard call and the
// critique. Every other call (look, concepts, judges, claims check, repair, pick, hooktype, rescene) runs on Opus 5.5 at high effort.
// To turn it back: GL_MODEL_REST=claude-fable-5-2. GL_MODEL_FINAL and GL_MODEL_CRITIQUE set the two Fable calls.
const REST_MODEL = process.env.GL_MODEL_REST || 'claude-opus-5-5'
export const MODELS = { creative: REST_MODEL, check: REST_MODEL, cheap: REST_MODEL, final: process.env.GL_MODEL_FINAL || 'claude-fable-5-2', critique: process.env.GL_MODEL_CRITIQUE || 'claude-fable-5-2' }
export type Effort = 'low' | 'medium' | 'high'

/** Re-run this process inside the Claude gateway when no pool credentials are in the environment. Call first in a CLI. */
export function ensurePool(): void {
  if (process.env.ANTHROPIC_BASE_URL && process.env.ANTHROPIC_API_KEY) return
  if (process.env.GL_POOL_WRAPPED) throw new Error('Claude gateway credentials missing after wrap (hsec locked?)')
  const r = spawnSync('hsec', ['exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', process.execPath, ...process.argv.slice(1)],
    { stdio: 'inherit', env: { ...process.env, GL_POOL_WRAPPED: '1' } })
  process.exit(r.status ?? 1)
}

let _client: Anthropic | null = null
const client = () => (_client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, authToken: null, maxRetries: 3, timeout: 15 * 60_000 }))

export interface Usage { model: string; input: number; cache_read: number; cache_write: number; output: number; seconds: number; label: string }
export const usage: Usage[] = []
// Anthropic list prices per MTok (in, out); the Claude gateway is flat-rate, so this is the list-price equivalent, shown as such.
const PRICE: Record<string, [number, number]> = { 'claude-fable-5-2': [8, 40], 'claude-opus-5-5': [4, 20], 'claude-haiku-5-5': [0.1, 0.5] }
// cache reads at 0.1x input, cache writes at 1.25x input
export function costUsd(): number { return usage.reduce((s, u) => { const [pi, po] = PRICE[u.model] ?? [0, 0]; return s + (pi * (u.input + 0.1 * u.cache_read + 1.25 * u.cache_write) + po * u.output) / 1e6 }, 0) }
export function usageLine(extra: Record<string, unknown> = {}): string { return 'GL_USAGE ' + JSON.stringify({ tokens_in: usage.reduce((a, u) => a + u.input + u.cache_read + u.cache_write, 0), tokens_out: usage.reduce((a, u) => a + u.output, 0), cache_read: usage.reduce((a, u) => a + u.cache_read, 0), model: [...new Set(usage.map(u => u.model))].join('+'), list_price_usd: +costUsd().toFixed(3), calls: usage.length, ...extra }) }

export type Part = { text: string } | { image: string }   // image = file path (jpg/png/webp)

function toBlocks(parts: (Part | string)[], cachePrefix = 0): Anthropic.ContentBlockParam[] {
  const blocks = toBlocks0(parts)
  // mark the end of the shared prefix (dossier + images) so parallel and later calls on the same model read it from cache
  if (cachePrefix > 0 && cachePrefix <= blocks.length) (blocks[cachePrefix - 1] as any).cache_control = { type: 'ephemeral' }
  return blocks
}
// a string cut in the middle of an emoji leaves half a surrogate pair, and the API then refuses the whole request body ("unexpected end of hex escape"):
// 4 Dec 2026, a dossier quote ending in half an emoji turned the storyboard of a film into a stand-in
const wf = (s: string): string => typeof (s as any).toWellFormed === 'function' ? (s as any).toWellFormed() : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')
function toBlocks0(parts: (Part | string)[]): Anthropic.ContentBlockParam[] {
  return parts.map((p): Anthropic.ContentBlockParam => {
    if (typeof p === 'string') return { type: 'text', text: wf(p) }
    if ('text' in p) return { type: 'text', text: wf(p.text) }
    const ext = p.image.toLowerCase().split('.').pop()
    const media_type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    return { type: 'image', source: { type: 'base64', media_type, data: readFileSync(p.image).toString('base64') } }
  })
}

export function parseJson<T>(text: string): T {
  const t = text.trim()
  try { return JSON.parse(t) } catch {}
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fence) { try { return JSON.parse(fence[1]) } catch {} }
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1))
  throw new Error('model did not return JSON: ' + t.slice(0, 200))
}

let formatOk: boolean | null = null   // does the proxy accept output_config.format?

type AskOpts = { label: string; model: string; effort?: Effort; system?: string; parts: (Part | string)[]; schema?: Record<string, unknown>; max_tokens?: number; cachePrefix?: number }
// 4 Dec 05:20 UTC (coordinator): the Fable seats run dry again. Between 04:20 and 04:45 UTC critiques on Fable hung until their 18 minute stage timeout and
// 113 films were failed on the verdict of the round before. A Fable call that answers 429/5xx, loses its connection or makes no end in GL_FABLE_WALL_MS
// (8 min) is asked again on Opus 5.5 (GL_MODEL_FALLBACK) instead of stalling or failing. The usage line names the model that answered.
const FALLBACK = process.env.GL_MODEL_FALLBACK || 'claude-opus-5-5'
const poolish = (e: any) => { const s = Number(e?.status); return s === 429 || s >= 500 || e instanceof Anthropic.APIConnectionError || /abort|timed? ?out|auth_unavailable|overloaded|rate_limit|ECONNRESET|socket|fetch failed|terminated/i.test(String(e?.name || '') + ' ' + String(e?.message || e)) }
export async function ask<T>(o: AskOpts): Promise<T> {
  if (o.model === FALLBACK || process.env.GL_NO_FALLBACK === '1') return askOnce<T>(o)
  try { return await askOnce<T>(o, { maxRetries: 1, wallMs: Number(process.env.GL_FABLE_WALL_MS || 8 * 60_000) }) }
  catch (e: any) {
    if (!poolish(e)) throw e
    console.error('! [llm] ' + o.label + ': ' + o.model + ' did not answer (' + String(e?.message || e).replace(/\s+/g, ' ').slice(0, 140) + '): asking ' + FALLBACK)
    return askOnce<T>({ ...o, model: FALLBACK })
  }
}
async function askOnce<T>(o: AskOpts, lim: { maxRetries?: number; wallMs?: number } = {}): Promise<T> {
  const t0 = Date.now()
  const run = async (useFormat: boolean) => {
    const ac = new AbortController(); const timer = lim.wallMs ? setTimeout(() => ac.abort(), lim.wallMs) : null
    try {
    const output_config: any = { effort: o.effort ?? 'high' }
    if (useFormat && o.schema) output_config.format = { type: 'json_schema', schema: o.schema }
    const stream = client().messages.stream({
      model: o.model, max_tokens: o.max_tokens ?? 64000, system: o.system ? wf(o.system) : o.system, output_config,
      messages: [{ role: 'user', content: toBlocks(o.parts, o.cachePrefix) }],
    }, { signal: ac.signal, ...(lim.maxRetries != null ? { maxRetries: lim.maxRetries } : {}) })
    return await stream.finalMessage()
    } finally { if (timer) clearTimeout(timer) }
  }
  let msg: Anthropic.Message
  const hint = o.schema ? '\n\nReturn ONLY one JSON object matching this JSON Schema, no prose, no code fence:\n' + JSON.stringify(o.schema) : ''
  try {
    if (formatOk === false && o.schema) throw new Anthropic.BadRequestError(400, undefined, 'format off', undefined as any)
    msg = await run(true)
    if (o.schema) formatOk = true
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError) || !o.schema) throw e
    formatOk = false
    o = { ...o, parts: [...o.parts, hint] }
    msg = await run(false)
  }
  usage.push({ model: o.model, input: msg.usage.input_tokens, cache_read: msg.usage.cache_read_input_tokens ?? 0, cache_write: msg.usage.cache_creation_input_tokens ?? 0, output: msg.usage.output_tokens, seconds: (Date.now() - t0) / 1000, label: o.label })
  if (msg.stop_reason === 'refusal') throw new Error(o.label + ': model refused')
  if (msg.stop_reason === 'max_tokens') throw new Error(o.label + ': hit max_tokens')
  const text = msg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('')
  return parseJson<T>(text)
}
