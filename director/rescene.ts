// rescene: bring an existing storyboard in line with what the render lanes can do today, touching only the shots that need it.
// - blockout shots whose scene is not a blender preset get a preset, a product shape and a prompt written for that preset's blocks
// - 3d shots become i2v from the same real photo while the blender lane has no hero shot (when they are short enough for one clip)
import { join } from 'node:path'
import { existsSync, readdirSync } from 'node:fs'
import type { Storyboard } from '../contracts/types.ts'
import { ask, MODELS } from './llm.ts'
import { RUNS, bizDir, loadDossier, loadStoryboard, log, prompt, writeJson } from './lib.ts'
import { capsText, heroWorks, presets, sceneFile } from './blockout.ts'
import { validate } from './validate.ts'

const S = { type: 'string' } as const
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const SCHEMA = obj({ shots: { type: 'array', items: obj({ id: S, type: { type: 'string', enum: ['blockout', 'i2v'] }, preset: S, product: S, stands_for: S, blocks: { type: 'array', items: obj({ name: S, becomes: S }) }, source_image: S, prompt: S, camera: S }) } })

export async function rescene(slug: string) {
  const t0 = Date.now()
  const d = loadDossier(slug)
  let sb: any = loadStoryboard(slug)
  const names = new Set(presets().map(p => p.name))
  const hero3d = heroWorks()
  const need = (s: any) => (s.type === 'blockout' && !(s.scene?.preset && names.has(s.scene.preset))) || (s.type === '3d' && !hero3d && s.dur <= 5.05 && !!s.source_image)
  const targets = sb.shots.filter(need)
  const changed: any[] = []
  if (targets.length) {
    const ps: string = sb.look?.prompt_style ?? ''
    const r = await ask<any>({
      label: 'rescene', model: MODELS.check, effort: 'high', system: prompt('system'), schema: SCHEMA,
      parts: [
        'THE LOOK OF THIS FILM (obey it):\n' + JSON.stringify({ look: sb.look, palette: sb.palette }, null, 1),
        '\nREAL PHOTOS IN THE DOSSIER:\n' + (d.images ?? []).map((i: any) => '- ' + i.file + ' (' + i.kind + ', ' + i.w + 'x' + i.h + ')' + (i.note ? ': ' + i.note : '')).join('\n'),
        '\nIMAGE NOTES FROM THE DIRECTOR:\n' + JSON.stringify(sb.director?.image_notes ?? [], null, 1),
        '\n' + capsText(),
        '\nTHE WHOLE STORYBOARD (for context):\n' + sb.shots.map((s: any) => s.id + ' ' + s.role + ' ' + s.type + ' ' + s.dur.toFixed(2) + ' s' + (s.source_image ? ' ' + s.source_image : '') + (s.overlay?.text ? ' | overlay: ' + s.overlay.text : '')).join('\n'),
        '\nSHOTS TO REWRITE:\n' + JSON.stringify(targets.map((s: any) => ({ id: s.id, role: s.role, type: s.type, seconds: s.dur, source_image: s.source_image ?? '', prompt: s.prompt, camera: s.camera, old_scene: s.scene, alt: s.alt })), null, 1),
        '\nTASK: rewrite exactly these shots for what renders today, keeping what each shot shows and its place in the film.\n' +
        '- A blockout shot: choose the preset whose blocks and camera move are closest to the old scene, and the nearest product shape; give stands_for and blocks; give source_image (the real photo of the product in the shot, an exact file path from the list, or "" if none fits); rewrite the prompt for exactly that preset as the blender section says (objects in frame order, light, what moves, the preset camera move, plain unprinted product surfaces), ending with this sentence word for word: ' + ps + '\n' +
        '- A 3d shot: return type i2v with the same source_image, preset and product "", blocks [], and an image-to-video prompt: what moves and how the camera moves, one or two sentences, small and physical (a slow push-in, light moving across the surface, steam), nothing that asks for text, logos, faces, people, hands or new objects, ending with the same sentence.\n' +
        'camera: the move in a few words. Return one entry per shot to rewrite, same ids.'],
    })
    sb = loadStoryboard(slug)                      // re-read: another lane may have written takes meanwhile
    for (const n of r.shots ?? []) {
      const s: any = sb.shots.find((x: any) => x.id === n.id)
      if (!s || !need(s)) continue
      let p = String(n.prompt ?? '').trim()
      if (ps && !p.replace(/\s+/g, ' ').endsWith(ps.replace(/\s+/g, ' '))) p = p.replace(/[\s.]+$/, '') + '. ' + ps
      const before = { type: s.type, engine: s.engine, prompt: s.prompt, camera: s.camera, scene: s.scene }
      if (s.type === 'blockout') {
        if (!names.has(n.preset)) { log(slug, s.id, 'model gave an unknown preset', n.preset); continue }
        s.scene = { preset: n.preset, product: n.product, stands_for: n.stands_for, blocks: n.blocks }
        if (n.source_image && (d.images ?? []).some((i: any) => i.file === n.source_image)) s.source_image = n.source_image
      } else { s.type = 'i2v'; s.engine = 'ltx'; if (!s.alt) s.alt = { type: 'still', engine: 'remotion', source_image: s.source_image } }
      s.prompt = p; if (n.camera) s.camera = n.camera
      s.rescened = { at: new Date().toISOString(), before }
      changed.push({ id: s.id, type: s.type, preset: s.scene?.preset, product: s.scene?.product, source_image: s.source_image })
    }
  }
  const scenes: string[] = []
  for (const s of sb.shots) if (s.type === 'blockout' && (s as any).scene?.preset) { const f = sceneFile(slug, s, sb as Storyboard); if (f) { s.blockout = f; scenes.push(f) } }
  let issues = validate(sb as Storyboard, d)
  // the shots that just became i2v get the outcome choice of ending (outcome.ts), fail-soft; no other shot is touched
  const newI2v = new Set<string>(changed.filter(c => c.type === 'i2v').map(c => c.id))
  if (newI2v.size && !issues.some(i => i.level === 'error')) { try { const { applyOutcome } = await import('./outcome.ts'); if (applyOutcome(sb, d, s => validate(s as Storyboard, d), { only: newI2v })) issues = validate(sb as Storyboard, d) } catch (e) { log(slug, 'outcome: skipped (' + String(e).slice(0, 160) + ')') } }
  if (changed.length || scenes.length) {
    if (sb.director) { sb.director.valid = !issues.some(i => i.level === 'error'); sb.director.issues = issues; sb.director.rescened_at = new Date().toISOString() }
    writeJson(join(bizDir(slug), 'storyboard.json'), sb)
  }
  return { slug, changed, scenes, valid: !issues.some(i => i.level === 'error'), issues: issues.filter(i => i.level === 'error'), seconds: +((Date.now() - t0) / 1000).toFixed(1) }
}

export async function resceneAll() {
  const slugs = readdirSync(join(RUNS, 'biz')).filter(s => !s.startsWith('_') && existsSync(join(RUNS, 'biz', s, 'storyboard.json')) && existsSync(join(RUNS, 'biz', s, 'dossier.json')))
  const out: any[] = []
  await Promise.all(slugs.map(async s => { try { out.push(await rescene(s)) } catch (e) { out.push({ slug: s, error: String(e).slice(0, 200) }) } }))
  return out
}
