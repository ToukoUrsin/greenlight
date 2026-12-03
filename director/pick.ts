// pick: look at frames of every take in Shot.candidates, score them, keep the best, record why.
import { join, isAbsolute } from 'node:path'
import { existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { ask, MODELS, costUsd } from './llm.ts'
import { bizDir, ffprobe, log, prompt, readJson, writeJson, RUNS } from './lib.ts'
import { sheet } from './vision.ts'
import type { Storyboard } from '../contracts/types.ts'

const S = { type: 'string' } as const, N = { type: 'number' } as const
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const SCHEMA = obj({
  takes: { type: 'array', items: obj({ label: S, product_intact: N, looks_real: N, fits_look: N, holds_in_paid_ad: N, artifacts: S, note: S }) },
  best: S, why: S,
})
const W = { product_intact: 0.35, looks_real: 0.25, fits_look: 0.15, holds_in_paid_ad: 0.25 }

export async function pick(slug: string, shotId: string) {
  const T0 = Date.now()
  const dir = bizDir(slug)
  const sbPath = join(dir, 'storyboard.json')
  const sb = readJson<Storyboard>(sbPath)
  const shot: any = sb.shots.find(s => s.id === shotId)
  if (!shot) throw new Error('no shot ' + shotId + ' in ' + sbPath)
  const abs = (f: string) => isAbsolute(f) ? f : join(dir, f)
  const cands = (shot.candidates ?? []).filter((c: any) => c.file && existsSync(abs(c.file)))
  if (!cands.length) throw new Error('shot ' + shotId + ' has no candidates with files on disk (Shot.candidates[].file)')
  const out = join(dir, 'director', 'picks', shotId); mkdirSync(out, { recursive: true })
  const review = join(RUNS, 'review', 'director'); mkdirSync(review, { recursive: true })
  const labels = 'ABCDEFGHIJ'.split('')
  const strips: { label: string; strip: string; c: any }[] = []
  cands.slice(0, 8).forEach((c: any, i: number) => {
    const p = ffprobe(abs(c.file)); const L = labels[i]
    const s = sheet(abs(c.file), [0.03, 0.35, 0.65, 0.97].map(f => ({ t: Math.max(0, Math.min(p.dur * f, p.dur - 0.05)), label: L + ' ' + (p.dur * f).toFixed(1) + 's' })), join(out, 'take-' + L + '.jpg'), { cols: 4, w: 300 })
    if (s) { strips.push({ label: L, strip: s, c }); try { copyFileSync(s, join(review, slug + '-pick-' + shotId + '-' + L + '.jpg')) } catch {} }
  })
  if (!strips.length) throw new Error('could not read frames from any candidate of ' + shotId)
  const ref = shot.source_image && existsSync(abs(shot.source_image)) ? abs(shot.source_image) : null
  let refThumb: string | null = null
  if (ref) { refThumb = join(out, 'ref.jpg'); const { sh } = await import('./lib.ts'); sh('ffmpeg', ['-v', 'error', '-y', '-i', ref, '-frames:v', '1', '-update', '1', '-vf', "scale='if(gt(iw,ih),min(900,iw),-2)':'if(gt(iw,ih),-2,min(900,ih))',format=yuvj420p", '-q:v', '4', refThumb]); if (!existsSync(refThumb)) refThumb = null }

  const r = await ask<any>({
    label: 'pick', model: MODELS.check, effort: 'high', system: prompt('system'), schema: SCHEMA,
    parts: ['THE SHOT: ' + shot.id + ' (' + shot.type + (shot.role ? ', ' + shot.role : '') + ', ' + shot.dur + ' s). Intended: ' + (shot.prompt ?? '') + (shot.camera ? ' Camera: ' + shot.camera : '') + '\nTHE LOOK: ' + JSON.stringify(sb.look ?? {}) + '\nPALETTE: ' + JSON.stringify(sb.palette),
      ...(refThumb ? [{ text: 'THE REAL PRODUCT PHOTO this shot was made from (the product must still be this product):' }, { image: refThumb }] : [{ text: 'No reference photo for this shot; judge the product by whether it stays one consistent, undistorted object.' }]),
      ...strips.flatMap(s => [{ text: 'TAKE ' + s.label + ' (four frames, left to right in time):' }, { image: s.strip }]),
      '\nTASK: these are takes of the same shot made by different routes or seeds. You do not know which engine made which. Look at all four frames of each take and score each take 0 to 10:\n' +
      '- product_intact: the product keeps its shape, proportions, packaging and label from first frame to last; nothing melts, duplicates or changes into another product.\n' +
      '- looks_real: reads as footage from a real camera in a real place; no AI shimmer, warped geometry, plastic surfaces, impossible reflections or stray objects; no garbled text.\n' +
      '- fits_look: light, materials, grade and motion match the look.\n' +
      '- holds_in_paid_ad: would this hold up full screen in a paid placement next to studio work?\n' +
      'artifacts: what is wrong, concretely, or "none". note: one sentence. Then best: the label of the take to keep, and why in one or two sentences. If no take is good enough to ship (all below 5 on product_intact or looks_real), still name the best and say so in why.'],
  })
  const total = (t: any) => +(t.product_intact * W.product_intact + t.looks_real * W.looks_real + t.fits_look * W.fits_look + t.holds_in_paid_ad * W.holds_in_paid_ad).toFixed(2)
  const scored = strips.map(s => { const t = r.takes.find((x: any) => x.label === s.label); return { ...s, t, score: t ? total(t) : 0 } })
  for (const s of scored) { s.c.score = s.score; s.c.note = s.t ? s.t.note + (s.t.artifacts && s.t.artifacts !== 'none' ? ' Artifacts: ' + s.t.artifacts : '') : 'not scored'; s.c.scores = s.t ? { product_intact: s.t.product_intact, looks_real: s.t.looks_real, fits_look: s.t.fits_look, holds_in_paid_ad: s.t.holds_in_paid_ad } : undefined }
  // highest weighted score; within 0.3 of the top, the take the judge named wins the tie
  const top = [...scored].sort((a, b) => b.score - a.score)
  const best = top.find(s => s.label === r.best && top[0].score - s.score <= 0.3) ?? top[0]
  const usable = best.score >= 6 && (best.t?.product_intact ?? 0) >= 5 && (best.t?.looks_real ?? 0) >= 5
  // write back: re-read the storyboard so we do not clobber another lane's concurrent edit of other shots
  const fresh = readJson<Storyboard>(sbPath)
  const fs: any = fresh.shots.find(s => s.id === shotId)
  fs.candidates = (fs.candidates ?? []).map((c: any) => { const m = scored.find(s => s.c.file === c.file && s.c.engine === c.engine); return m ? { ...c, score: m.c.score, note: m.c.note, scores: m.c.scores } : c })
  fs.file = best.c.file
  if (['ltx', 'wan', 'blender', 'remotion'].includes(best.c.engine)) fs.engine = best.c.engine
  fs.pick = { file: best.c.file, engine: best.c.engine, score: best.score, usable, why: r.why, model_best: r.best, at: new Date().toISOString() }
  writeJson(sbPath, fresh)
  const res = { slug, shot: shotId, kept: best.c.file, engine: best.c.engine, score: best.score, usable, why: r.why, takes: scored.map(s => ({ label: s.label, engine: s.c.engine, file: s.c.file, score: s.score, ...s.t })), seconds: +((Date.now() - T0) / 1000).toFixed(1), list_price_usd: +costUsd().toFixed(3) }
  writeJson(join(out, 'pick.json'), res)
  log(slug, shotId, 'kept', best.c.engine, best.c.file, 'score', best.score, usable ? '' : '(NOT usable: fall back to still or regenerate)')
  return res
}
