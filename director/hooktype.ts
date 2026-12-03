// hooktype: name the kind of hook of a storyboard that has none (boards written before Storyboard.hook_type existed). Adds that one field, nothing else.
// The learn and brain lanes compare hook types on real replies (learn/bandit.ts, brain/collect.ts).
import { join } from 'node:path'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { ask, MODELS } from './llm.ts'
import { RUNS, bizDir, log, readJson, writeJson } from './lib.ts'
import { HOOK_TYPES, HOOK_TYPES_TEXT } from './storyboard.ts'

const locked = (slug: string) => { try { const pid = Number(String(readFileSync(join(bizDir(slug), '.gl.lock'), 'utf8')).match(/\d+/)?.[0]); return !!pid && existsSync('/proc/' + pid) } catch { return false } }

export async function hooktype(slug: string, file = 'storyboard.json'): Promise<{ slug: string; file: string; hook_type?: string; skipped?: string }> {
  const p = join(bizDir(slug), file)
  if (!existsSync(p)) return { slug, file, skipped: 'no board' }
  const sb = readJson<any>(p)
  if (sb.hook_type) return { slug, file, hook_type: sb.hook_type, skipped: 'already set' }
  if (file === 'storyboard.json' && locked(slug)) return { slug, file, skipped: 'pipeline lock: its next board carries the field' }
  const s1 = sb.shots?.[0] ?? {}, s2 = sb.shots?.[1] ?? {}
  const r = await ask<{ hook_type: string }>({
    label: 'hooktype', model: MODELS.cheap, effort: 'high', schema: { type: 'object', properties: { hook_type: { type: 'string', enum: [...HOOK_TYPES] } }, required: ['hook_type'], additionalProperties: false },
    parts: ['A short vertical ad opens like this. Name the kind of hook, one of: ' + HOOK_TYPES_TEXT + '. Judge what the first second really is (words and picture), not the rest of the film.\n\nHOOK AS PLANNED: ' + (sb.hook ?? '') + '\nCONCEPT: ' + (sb.concept ?? '') + '\nSHOT 1 (' + s1.type + ', ' + (s1.dur ?? '?') + ' s): ' + String(s1.prompt ?? '').slice(0, 500) + '\nWORDS ON SHOT 1: ' + (s1.overlay?.kind && s1.overlay.kind !== 'none' ? s1.overlay.kind + ': "' + (s1.overlay.text ?? '') + '"' : 'none') + '\nWORDS ON SHOT 2: ' + (s2.overlay?.kind && s2.overlay.kind !== 'none' ? s2.overlay.kind + ': "' + (s2.overlay.text ?? '') + '"' : 'none')],
  })
  if (!HOOK_TYPES.includes(r.hook_type as any)) return { slug, file, skipped: 'no answer' }
  if (file === 'storyboard.json' && locked(slug)) return { slug, file, skipped: 'pipeline lock' }
  const now = readJson<any>(p)                       // read again: another lane may have written the board meanwhile; add the one field to what is there now
  if (now.hook_type) return { slug, file, hook_type: now.hook_type, skipped: 'already set' }
  const out: any = {}
  for (const k of Object.keys(now)) { out[k] = now[k]; if (k === 'hook') out.hook_type = r.hook_type }
  if (!out.hook_type) out.hook_type = r.hook_type
  writeJson(p, out)
  return { slug, file, hook_type: r.hook_type }
}

export async function hooktypeAll(n = 8) {
  const jobs: [string, string][] = []
  for (const s of readdirSync(join(RUNS, 'biz'))) { if (s.startsWith('_')) continue; for (const f of ['storyboard.json', 'director/storyboard.next.json']) if (existsSync(join(bizDir(s), f))) jobs.push([s, f]) }
  const results: any[] = []; let next = 0
  await Promise.all(Array.from({ length: n }, async () => { while (next < jobs.length) { const [s, f] = jobs[next++]; try { results.push(await hooktype(s, f)) } catch (e) { results.push({ slug: s, file: f, skipped: 'failed: ' + String(e).slice(0, 120) }); log('hooktype failed', s, String(e).slice(0, 200)) } } }))
  const counts: Record<string, number> = {}
  for (const r of results) if (r.hook_type) counts[r.hook_type] = (counts[r.hook_type] ?? 0) + 1
  return { boards: results.length, set: results.filter(r => r.hook_type && !r.skipped).length, counts, skipped: results.filter(r => r.skipped && r.skipped !== 'already set') }
}
