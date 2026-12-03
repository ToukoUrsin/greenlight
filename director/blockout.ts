// The seam to the blender lane: blockout shots name one of its presets and a product shape; this file turns that into the
// scene.json the blender lane renders (bun blender/cli.ts blockout --scene ...), using its own preset generator.
import { join } from 'node:path'
import { existsSync, readFileSync, statSync } from 'node:fs'
import type { Shot, Storyboard } from '../contracts/types.ts'
import { REPO, RUNS, bizDir, readJson, writeJson, log } from './lib.ts'

const PY = join(REPO, 'blender/blockout/presets.py')
export const PRODUCTS = ['bottle', 'bag', 'box', 'cup', 'jar', 'can', 'tube', 'plate']
export interface Preset { name: string; desc: string; prompt_hint: string; blocks: string[]; rig: string }

function py(args: string[]): string {
  const p = Bun.spawnSync(['python3', '-I', PY, ...args], { stdout: 'pipe', stderr: 'pipe', timeout: 60_000 })
  if (p.exitCode !== 0) throw new Error('blender presets.py ' + args.join(' ') + ' failed: ' + p.stderr.toString().slice(-300))
  return p.stdout.toString()
}

let memo: Preset[] | null = null
/** The blender lane's presets, read from its generator (cached per version of presets.py). Empty when the lane has none. */
export function presets(): Preset[] {
  if (memo) return memo
  if (!existsSync(PY)) return (memo = [])
  const cache = join(RUNS, 'director', 'blender-presets.json'), mtime = statSync(PY).mtimeMs
  try { const c = readJson<any>(cache); if (c.mtime === mtime && c.presets?.length) return (memo = c.presets) } catch {}
  try {
    const list = JSON.parse(py(['--list'])) as { name: string; desc: string }[]
    memo = list.map(p => {
      const s = JSON.parse(py([p.name, '--product', 'bottle']))
      const blocks = [...new Set((s.objects ?? []).map((o: any) => String(o.name ?? o.prim).replace(/^prop_/, '').replace(/[_\d]+$/, '').replace(/_[lr]$/, '').replace(/_/g, ' ')).filter((n: string) => n && n !== 'product' && n !== 'floor' && n !== 'leg'))] as string[]
      return { name: p.name, desc: p.desc, prompt_hint: s.prompt_hint ?? '', blocks, rig: s.camera?.rig ?? '' }
    })
    writeJson(cache, { mtime, presets: memo })
  } catch (e) { log('could not read blender presets:', String(e).slice(0, 200)); memo = [] }
  return memo!
}

/** True once the blender lane has a finished hero shot command (type 3d). Until then the director does not plan 3d shots. */
export function heroWorks(): boolean {
  if (process.env.GL_3D === '1') return true
  if (process.env.GL_3D === '0') return false
  try {
    if (!/cmd === 'hero'/.test(readFileSync(join(REPO, 'blender/cli.ts'), 'utf8'))) return false
    // the blender lane marks the hero command "NOT verified yet: do not build on it" in its status until it has looked at a render
    const st = readFileSync(join(REPO, 'status/blender.md'), 'utf8')
    return !st.split('\n').some(l => /\bhero\b/i.test(l) && /not verified|do not build on it/i.test(l))
  } catch { return false }
}

/** The text the storyboard model gets: what a blockout can be today. */
export function capsText(): string {
  const P = presets()
  const lines = ['WHAT THE BLENDER LANE RENDERS TODAY (this replaces any older blockout schema):']
  if (!P.length) lines.push('No blockout presets are published yet: do not plan blockout shots.')
  else {
    lines.push('A blockout shot picks ONE preset and ONE product shape. The preset fixes the set, the blocks and the camera move; you cannot add blocks or change the move, so choose the preset whose blocks and move fit the scene you want, and write the prompt for exactly those blocks.')
    for (const p of P) lines.push('- ' + p.name + ': ' + p.desc + ' Blocks: ' + p.blocks.join(', ') + '. Their prompt hint: "' + p.prompt_hint.replace(/\ba bottle\b/g, 'the product') + '"')
    lines.push('Product shapes: ' + PRODUCTS.join(', ') + '. Pick the nearest silhouette (a loaf or a cake: plate or box; a vase: bottle or jar; a bowl: cup; a bouquet: bottle; a book or a device: box).')
    lines.push('scene_json for a blockout shot is exactly this JSON, as a string: {"preset":"<preset name>","product":"<product shape>","stands_for":"what the product block becomes: shape, colour, material, never a brand name","blocks":[{"name":"<block name from the preset>","becomes":"what it is in the real scene"}]}')
    lines.push('Blockout prompt, as the LTX lane measured it: the depth pass keeps every block where it is and the prompt decides what each block becomes. So name the objects in the order they sit in frame (the product block first, then what is left, right and behind), then the light, then what moves, then the camera move of the preset, and end with the look prompt_style sentence. Blocks smaller than about 3% of the frame get reinterpreted freely.')
    lines.push('The street-exterior preset has a passer-by block: describe it as a distant, blurred figure seen from behind, nothing more.')
    lines.push('THE REAL PRODUCT MUST BE THE REAL PRODUCT. LTX invents label text ("COCL GRMES"), and a take with made-up text or a made-up logo on the product is always rejected. So in a blockout: (a) give the real product photo as source_image whenever one exists (LTX gets it as the reference, and the i2v alt uses it), and (b) say in the prompt that the product has a plain, unprinted surface, or keep it small, turned away or out of focus. Use blockouts for places, pours, steam, counters, shelves, streets and environments; the shot where the product must be exact is i2v from the real photo.')
  }
  if (!heroWorks()) lines.push('TYPE 3d IS NOT AVAILABLE TODAY (the blender hero shot is not built yet). Do not plan 3d shots. The hero is i2v from a real photo that already shows the product in a real scene (camera locked or barely moving; light, steam or a pour as the motion), with a still of the same photo as alt. If the only clean photos are packshots on white or on a flat colour, the hero is mg: the real photo cut out on the palette background with a designed move and a light sweep, so the label is pixel-true (alt: i2v from the same photo). Where no photo is good enough, a blockout.')
  return lines.join('\n')
}

const ltxSeconds = (dur: number) => Math.min(5, Math.max(3, Math.ceil(dur - 0.05)))   // LTX clips are 8k+1 frames at 24 fps: 3, 4 or 5 s

/** Write RUNS/biz/<slug>/blockout/<id>/scene.json in the blender lane's schema. Returns the path relative to the business folder, or null. */
export function sceneFile(slug: string, s: Shot, sb: Storyboard): string | null {
  const sc: any = (s as any).scene
  if (!sc?.preset) return null
  const P = presets()
  if (!P.some(p => p.name === sc.preset)) { log(slug, s.id, 'unknown blender preset', sc.preset); return null }
  const product = PRODUCTS.includes(sc.product) ? sc.product : 'box'
  const pal = [sb.palette?.bg, sb.palette?.fg, sb.palette?.accent].filter(Boolean)
  const seconds = ltxSeconds(s.dur)
  try {
    const scene = JSON.parse(py([sc.preset, '--product', product, '--aspect', '9:16', '--seconds', String(seconds), '--fps', '24', ...(pal.length === 3 ? ['--palette', pal.join(',')] : [])]))
    // extra keys for the lanes downstream; the blender lane reads only its own keys
    scene.director = { slug, shot: s.id, dur: s.dur, prompt: s.prompt, negative: (s as any).negative, source_image: s.source_image, stands_for: sc.stands_for, blocks: sc.blocks, look: sb.look, palette: sb.palette }
    const rel = join('blockout', s.id, 'scene.json')
    writeJson(join(bizDir(slug), rel), scene)
    return rel
  } catch (e) { log(slug, s.id, 'scene not written:', String(e).slice(0, 200)); return null }
}
