// outcome: the ads-train words critic (gpu/train-ads/score_shots.py: logistic regression on the words of shot descriptions of 1,146 real ad clips
// labelled by how long the ad ran; AUC 0.63 on brands never seen) picks the ENDING of a generated shot.
// For every i2v shot: the same scene sentences with a few fixed endings (light, camera move), each allowed by director/PROMPTS.md for that shot,
// all scored in one CPU call (about 2 s, no GPU, no language model). A version replaces the prompt only on a NEW board and only when it beats the original.
// The score compares versions of ONE shot. It is never used to sort, drop or rank shots or businesses (the critic leans against some product types,
// which says nothing about how to film them).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { REPO, RUNS, bizDir, log, readJson, writeJson } from './lib.ts'

export const SCORER = 'ads-round2 words critic, AUC 0.63 on unseen brands'
const SCRIPT = join(REPO, 'gpu', 'train-ads', 'score_shots.py')
const CRITIC = process.env.GL_OUTCOME_CRITIC ?? '/bulk3/runs/arctichack/learn/ads-round2/critic_text/critic_text.pkl'
const PYTHON = process.env.GL_OUTCOME_PYTHON ?? 'python3'
const TIMEOUT_MS = Number(process.env.GL_OUTCOME_TIMEOUT_MS ?? 20_000)
// director 15:10 UTC: a version replaces the director's own motion sentence only when it wins by a real margin (a +0.009 gain is noise at AUC 0.63)
const MARGIN = Number(process.env.GL_OUTCOME_MARGIN ?? 0.03)
const MAX_VERSIONS = 4

/** The fixed list. tested: one of the six endings of the ads-train test, word for word (RUNS/learn/ads-round2-policy/jobs.jsonl).
 *  The two others are the daylight and the hand ending rewritten in the words PROMPTS.md allows for every i2v shot (camera locked, light moves from frame 0). */
export interface Ending { id: string; text: string; tested: boolean; from?: string; camera: string }
export const ENDINGS: Ending[] = [
  { id: 'daylight', tested: true, camera: 'locked off', text: 'Soft daylight falls from a window at the side and slowly brightens across the scene. The camera is locked off and the product stays perfectly still.' },
  { id: 'pushin', tested: true, camera: 'slow push-in', text: 'The product stays perfectly still and rigid. The camera performs a slow, steady dolly push-in toward it, shallow depth of field softening the background.' },
  { id: 'handheld', tested: true, camera: 'handheld, slight drift forward', text: 'Handheld camera with a slight drift forward under warm indoor light. The product stays still.' },
  { id: 'pullback', tested: true, camera: 'slow pull-back', text: 'The camera slowly pulls back to reveal more of the surroundings while the product stays centred and rigid.' },
  { id: 'hand', tested: true, camera: 'locked off', text: 'A hand reaches in from the side, gently touches the product and pulls back out of frame. The camera is locked off, with shallow depth of field.' },
  { id: 'orbit', tested: true, camera: 'slow lateral arc', text: 'The camera moves in a slow lateral arc of about fifteen degrees around the product, creating gentle parallax. The product stays perfectly still.' },
  { id: 'light-sweep', tested: false, from: 'daylight', camera: 'locked off', text: 'A soft highlight crosses the product from left to right within the first 1.5 seconds. The camera is locked off and the product stays perfectly still.' },
  { id: 'light-locked', tested: false, from: 'hand', camera: 'locked off', text: 'The light on the product slowly brightens from the side, starting at the first frame. The camera is locked off, with shallow depth of field.' },
]

const PRINT = /\b(packag\w*|packshots?|bags?|pouch\w*|box\w*|cartons?|wrappers?|labels?|labelled|print\w*|bottles?|tins?|jars?|cans|tubes?|sachets?|sleeves?|stickers?|tags?|calendars?|books?|cards?|lettering|logo\w*|brand\w*|menus?|signs?)\b/i
const DAYLIGHT = /\b(daylight|window|natural light|sunlight|sunlit|morning light)\b/i
const WARM = /\bwarm\b/i
/** Why PROMPTS.md forbids this ending for this shot, or null when it is allowed. */
function forbidden(e: Ending, c: { print: boolean; hero: boolean; text: string }): string | null {
  if (e.id === 'hand') return 'PROMPTS.md rule 4: no hands (the product turns with the hand, a hand smears small print); the validator rejects the word'
  if (e.id === 'orbit') return 'PROMPTS.md: no orbits in i2v (the model pulls far back and invents a background)'
  if (e.id === 'pullback') return 'PROMPTS.md: "reveals" is a word to avoid; the model would invent surroundings the photo does not have'
  if (e.id === 'pushin' || e.id === 'handheld') {
    if (c.print) return 'PROMPTS.md: the camera never approaches a product with print (small print turns into invented letters)'
    if (c.hero) return 'PROMPTS.md: the hero from a real photo keeps the camera locked'
  }
  if (e.id === 'handheld' && !WARM.test(c.text)) return 'PROMPTS.md: names warm indoor light this photo does not have (i2v repaints the scene toward the words)'
  if (e.id === 'daylight' && !DAYLIGHT.test(c.text)) return 'PROMPTS.md: names window daylight this photo does not have (i2v repaints the scene toward the words)'
  return null
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
const sentences = (t: string) => (t.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) ?? []).map(s => s.trim()).filter(Boolean)
// a sentence about the camera, about stillness, or about the one thing that moves: the part an ending replaces
const MOVE = /\b(camera|locked[- ]off|push[- ]?in|pull(s|ing)? back|dolly|orbits?|pans?|tilts?|zooms?|handheld|parallax|drifts?|slides?|glides?|travels?|crosses|sweeps?|rolls?|brightens|rises|rising|shifts?|settles?|pours?|nothing|first frame|within the first|unchanged|does not move|(stays?|remains?|holds?|keeps?) (\w+ )?(still|rigid|its exact shape|their shape|its shape|the same part|as it is|exactly))\b/i
const STYLE_TAIL = /^(photorealistic|shot on|no (text|logos?|people|hands|new objects|faces)\b)/i

export interface ShotIn { id: string; prompt: string; style?: string; role?: string; note?: string }
export interface Outcome { p: number; chosen: string; versions: { ending: string; p: number }[]; scorer: string; at: string; original_p: number; top: string; dropped: { ending: string; why: string }[]; original_prompt?: string; original_camera?: string; note?: string }

/** Scene sentences, the style tail, the versions to score and the endings dropped, for one shot. */
export function versionsOf(s: ShotIn) {
  let body = s.prompt, tail = ''
  const st = s.style ? s.style.trim() : ''
  const at = st ? s.prompt.lastIndexOf(st) : -1
  if (st && at >= 0) { body = s.prompt.slice(0, at); tail = s.prompt.slice(at).trim() }
  else if (st && norm(s.prompt).endsWith(norm(st))) { const all = sentences(s.prompt), n = sentences(st).length; body = all.slice(0, all.length - n).join(' '); tail = all.slice(all.length - n).join(' ') }
  else { const all = sentences(s.prompt); let k = all.length; while (k > 1 && STYLE_TAIL.test(all[k - 1])) k--; body = all.slice(0, k).join(' '); tail = all.slice(k).join(' ') }
  // units: sentences, cut again at a semicolon ("The camera is locked off; the two bottles fill the same part of the frame ...": the scene sits in the second half)
  const SAME = /\s*\b(fills?|stays?|remains?|keeps?)( in)? the same part of the frame( from (the )?first frame to (the )?last)?/i
  const cap = (x: string) => { const y = x.trim().replace(/[;,]+$/, ''); return y ? y[0].toUpperCase() + y.slice(1) + (/[.!?]$/.test(y) ? '' : '.') : '' }
  const bs = sentences(body).flatMap(x => x.split(/;\s+/)).map(cap).filter(Boolean)
  const scene: string[] = []
  let mixed = false
  bs.forEach((x, i) => {
    const bare = SAME.test(x) ? cap(x.replace(SAME, '')) : x                       // "<subject> fill the same part of the frame ..." keeps its subject as scene
    if (bare !== x) { if (!MOVE.test(bare) && bare.split(/\s+/).length >= 4) scene.push(bare); return }
    if (!MOVE.test(x)) scene.push(x)
    else if (i === 0 && !/^the camera\b/i.test(x)) { scene.push(x); mixed = true }   // the first sentence names the subject: kept even when it also names a motion
  })
  const ctx = { print: PRINT.test(body + ' ' + (s.note ?? '')), hero: s.role === 'hero', text: scene.join(' ') + ' ' + tail }
  const dropped: { ending: string; why: string }[] = [], versions: { ending: Ending; prompt: string }[] = []
  // swappable false: scene and motion share the first sentence, so a version would name two motions (PROMPTS.md rule 1): scored for comparison, never made the prompt
  const base = { scene, tail, versions, dropped, ctx, swappable: !mixed }
  if (!scene.length || scene.length === bs.length) return { ...base, swappable: false, note: !scene.length ? 'no scene sentence found' : 'the prompt has no camera or motion sentence to replace' }
  for (const e of ENDINGS) {
    const why = forbidden(e, ctx)
    if (why) dropped.push({ ending: e.id, why })
    else if (versions.length < MAX_VERSIONS) versions.push({ ending: e, prompt: norm([...scene, e.text, tail].join(' ')) })
  }
  return { ...base, note: mixed ? 'scene and motion share the first sentence: versions are scored for comparison and never replace the prompt' : undefined as string | undefined }
}

/** One score_shots.py call for all jobs. null (and one log line) when python, the pickle or the script is missing, fails or is slow. */
export function scoreJobs(jobs: { id: string; prompt: string }[]): Map<string, number> | null {
  if (!jobs.length) return new Map()
  if (!existsSync(SCRIPT) || !existsSync(CRITIC)) { log('outcome: skipped, scorer missing (' + (existsSync(SCRIPT) ? CRITIC : SCRIPT) + '); nothing changed'); return null }
  let dir = ''
  try {
    dir = mkdtempSync(join(tmpdir(), 'gl-outcome-'))
    const jf = join(dir, 'jobs.jsonl'), of = join(dir, 'scores.json')
    writeFileSync(jf, jobs.map(j => JSON.stringify(j)).join('\n') + '\n')
    const r = spawnSync(PYTHON, [SCRIPT, '--jobs', jf, '--out', of, '--critic', CRITIC], { encoding: 'utf8', timeout: TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 16 << 20, env: { ...process.env, OMP_NUM_THREADS: '2', OPENBLAS_NUM_THREADS: '2', MKL_NUM_THREADS: '2' } })
    if (r.error || r.status !== 0) { log('outcome: skipped, scorer ' + (r.error ? ((r.error as any).code === 'ETIMEDOUT' ? 'slower than ' + TIMEOUT_MS / 1000 + ' s' : 'did not start (' + r.error.message + ')') : 'exit ' + r.status + ': ' + String(r.stderr ?? '').trim().split('\n').pop()) + '; nothing changed'); return null }
    const rows = JSON.parse(readFileSync(of, 'utf8')) as { id: string; p: number }[]
    const m = new Map(rows.map(x => [x.id, x.p]))
    if (jobs.some(j => typeof m.get(j.id) !== 'number')) { log('outcome: skipped, scorer returned ' + rows.length + ' of ' + jobs.length + ' scores; nothing changed'); return null }
    return m
  } catch (e) { log('outcome: skipped (' + String(e).slice(0, 160) + '); nothing changed'); return null }
  finally { if (dir) try { rmSync(dir, { recursive: true, force: true }) } catch {} }
}

/** Score every shot against its own versions. Returns per shot the outcome (chosen is always "original" here) and the prompt and camera of the top version. */
export function scoreShots(shots: ShotIn[]): Map<string, { outcome: Outcome; top?: { ending: Ending; prompt: string; p: number; swappable: boolean } }> | null {
  const plans = shots.map(s => ({ s, v: versionsOf(s) }))
  const jobs = plans.flatMap(({ s, v }) => [{ id: s.id + '|original', prompt: s.prompt }, ...v.versions.map(x => ({ id: s.id + '|' + x.ending.id, prompt: x.prompt }))])
  const p = scoreJobs(jobs)
  if (!p) return null
  const at = new Date().toISOString(), out = new Map<string, { outcome: Outcome; top?: { ending: Ending; prompt: string; p: number; swappable: boolean } }>()
  for (const { s, v } of plans) {
    const original_p = p.get(s.id + '|original')!
    const scored = v.versions.map(x => ({ ...x, p: p.get(s.id + '|' + x.ending.id)! })).sort((a, b) => b.p - a.p)   // versions of this one shot only
    const top = scored[0] && scored[0].p > original_p + MARGIN ? { ...scored[0], swappable: v.swappable } : undefined
    out.set(s.id, { top, outcome: { p: original_p, chosen: 'original', versions: scored.map(x => ({ ending: x.ending.id, p: x.p })), scorer: SCORER, at, original_p, top: top ? top.ending.id : 'original', dropped: v.dropped, ...(v.note ? { note: v.note } : {}) } })
  }
  return out
}

const boardShots = (sb: any, d: any, only?: Set<string>): ShotIn[] => (sb.shots ?? []).filter((s: any) => s.type === 'i2v' && s.prompt && (!only || only.has(s.id))).map((s: any) => ({ id: s.id, prompt: s.prompt, style: sb.look?.prompt_style, role: s.role, note: (d?.images ?? []).find((i: any) => i.file === s.source_image)?.note ?? '' }))

/** A NEW board: store outcome on each i2v shot; the top version becomes the prompt when PROMPTS.md allows it, it beats the original and the board still validates.
 *  Fail-soft: returns false and leaves the board exactly as it was when the scorer is missing, fails or is slow. swap false stores the scores only. */
export function applyOutcome(sb: any, d: any, check: (sb: any) => { level: string; where: string; msg: string }[], opts: { only?: Set<string>; swap?: boolean } = {}): boolean {
  const mode = process.env.GL_OUTCOME ?? 'pick'      // pick (default): the top version may replace the prompt; score: store the scores only; off: skip
  if (mode === 'off') return false
  if (mode === 'score') opts = { ...opts, swap: false }
  const shots = boardShots(sb, d, opts.only)
  if (!shots.length) return false
  const res = scoreShots(shots)
  if (!res) return false
  const swapped: any[] = []
  for (const s of sb.shots) {
    const r = res.get(s.id); if (!r || s.type !== 'i2v' || (opts.only && !opts.only.has(s.id))) continue
    s.outcome = r.outcome
    if (r.top && r.top.swappable && opts.swap !== false) { s.outcome = { ...r.outcome, p: r.top.p, chosen: r.top.ending.id, original_prompt: s.prompt, ...(s.camera ? { original_camera: s.camera } : {}) }; s.prompt = r.top.prompt; if (s.camera) s.camera = r.top.ending.camera; swapped.push(s) }
  }
  if (swapped.length && check(sb).some(i => i.level === 'error')) {      // never trade a valid board for a score: put every swapped prompt back
    for (const s of swapped) { s.prompt = s.outcome.original_prompt; if (s.outcome.original_camera) s.camera = s.outcome.original_camera; const { original_prompt, original_camera, ...o } = s.outcome; s.outcome = { ...o, p: o.original_p, chosen: 'original', note: 'top version ' + o.top + ' broke a validator rule; the original prompt stays' } }
    log('outcome: a chosen ending broke the validator; original prompts kept, scores stored')
  }
  log('outcome:', sb.shots.filter((s: any) => s.outcome).map((s: any) => s.id + ' ' + s.outcome.chosen + ' ' + s.outcome.p.toFixed(3) + (s.outcome.chosen === 'original' ? '' : ' (was ' + s.outcome.original_p.toFixed(3) + ')')).join(', '))
  return true
}

/** Why the board of this slug must not change now (a film exists or is being made), or false. */
export function filmState(slug: string): string | false {
  const dir = bizDir(slug)
  for (const f of ['final.mp4', 'out/final.mp4', 'studio/out/final.mp4', 'final-16x9.mp4']) if (existsSync(join(dir, f))) return 'film exists (' + f + ')'
  if (existsSync(join(dir, 'studio')) || existsSync(join(dir, 'studio.bundle.json'))) return 'studio film in work'
  if (existsSync(join(dir, 'shots'))) return 'shots rendered'
  try { const pid = Number(String(readFileSync(join(dir, '.gl.lock'), 'utf8')).match(/\d+/)?.[0]); if (pid && existsSync('/proc/' + pid)) return 'pipeline lock (pid ' + pid + ')' } catch {}
  try { if (readdirSync(join(RUNS, 'films', 'claims')).some(f => f.replace(/\..*$/, '') === slug)) return 'film workflow claim' } catch {}
  try { if (readFileSync(join(RUNS, 'pipeline', 'protected.txt'), 'utf8').split(/\s+/).includes(slug)) return 'protected' } catch {}
  try {
    for (const pid of readdirSync('/proc').filter(x => /^\d+$/.test(x) && +x !== process.pid && +x !== process.ppid)) {
      let args: string[] = []; try { args = readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0') } catch { continue }
      if (args.some(a => /director\/cli\.ts$/.test(a))) continue
      if (args.some(a => a === slug || a.includes('/biz/' + slug + '/') || a.endsWith('/biz/' + slug))) return 'running process (pid ' + pid + ': ' + args.slice(0, 3).map(a => basename(a)).join(' ') + ')'
    }
  } catch {}
  return false
}

/** The image-to-video prompts a studio film agent really sent to factory/shots.ts (read from its transcripts: studio films have no storyboard.json). */
export function studioShots(slug: string): { id: string; takes: string[]; source_image: string; prompt: string }[] {
  const dir = join(bizDir(slug), 'studio'); let files: string[] = []
  try { files = readdirSync(dir).filter(f => /^agent\..*\.jsonl$/.test(f)).sort() } catch { return [] }
  const rows: { take: string; image: string; prompt: string }[] = []
  for (const f of files) for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
    if (!line.includes('factory/shots.ts') || !line.includes('i2v')) continue
    let j: any; try { j = JSON.parse(line) } catch { continue }
    for (const c of j?.message?.content ?? []) {
      const cmd: string = c?.type === 'tool_use' && typeof c.input?.command === 'string' ? c.input.command : ''
      if (!cmd.includes('factory/shots.ts') || !/--mode\s+i2v/.test(cmd)) continue
      const vars: Record<string, string> = {}
      const expand = (v: string) => v.replace(/\$\{?(\w+)\}?/g, (m, k) => vars[k] ?? m).replace(/\\(["$\\])/g, '$1')
      for (const m of cmd.matchAll(/(?:^|[\n; ])([A-Za-z_]\w*)="((?:[^"\\]|\\.)*)"/g)) vars[m[1]] = expand(m[2])
      for (const m of cmd.matchAll(/(?:^|[\n; ])([A-Za-z_]\w*)=([^\s;"']+)/g)) vars[m[1]] ??= expand(m[2])
      // a helper function called with a take name, a photo and "$PROMPT_VAR"
      for (const m of cmd.matchAll(/(?:^|[\n;])[ \t]*(?!(?:do|then|else|for|while|if|bun|echo)[ \t])[a-z_]\w*[ \t]+(\S+)[ \t]+([^\n;]*?)"\$\{?(\w+)\}?"/g)) { const pr = vars[m[3]]; const img = (m[2].match(/[^\s"'/]+\.(?:jpe?g|png|webp)/i) ?? [''])[0]; if (pr && pr.length > 40 && img) rows.push({ take: expand(m[1]), image: img, prompt: norm(pr) }) }
      // or shots.ts called with the prompt written out
      for (const m of cmd.matchAll(/shots\.ts[^\n]*?--prompt\s+"((?:[^"\\]|\\.)*)"[^\n]*/g)) { if (/^\$\{?\w+\}?$/.test(m[1]) || !/--mode\s+i2v/.test(m[0])) continue; const take = (m[0].match(/--shot\s+(\S+)/) ?? m[0].match(/--out\s+\S*\/([^\/\s.]+)\.mp4/) ?? ['', ''])[1]; const img = (m[0].match(/--image\s+\S*?([^\s"'/]+\.(?:jpe?g|png|webp))/i) ?? ['', ''])[1]; if (take && m[1].length > 40) rows.push({ take: expand(take), image: img, prompt: norm(expand(m[1])) }) }
    }
  }
  const out: { id: string; takes: string[]; source_image: string; prompt: string }[] = [], n: Record<string, number> = {}
  for (const r of rows) {
    const g = (r.take.match(/^[a-z]+\d+/i) ?? [r.take])[0]
    const have = out.find(o => o.prompt === r.prompt && (o.id === g || o.id.startsWith(g + '.')))
    if (have) { if (!have.takes.includes(r.take)) have.takes.push(r.take); continue }
    n[g] = (n[g] ?? 0) + 1
    out.push({ id: n[g] === 1 ? g : g + '.' + n[g], takes: [r.take], source_image: r.image, prompt: r.prompt })
  }
  // a take name built in a shell loop (g1_${s}_$seed): list the clips of that shot that are on disk instead
  let clips: string[] = []; try { clips = readdirSync(join(dir, 'ltx')).filter(f => f.endsWith('.mp4')).map(f => f.replace(/\.mp4$/, '')) } catch {}
  for (const o of out) if (o.takes.some(t => t.includes('$'))) { const g = o.id.replace(/\..*$/, ''); o.takes = clips.filter(c => c.startsWith(g + '_') || c === g).sort() }
  return out
}

/** bun director/cli.ts outcome SLUG [--write] [--side] [--board FILE]: score an existing board (and the prompts a studio film was shot with). */
export function outcomeCmd(slug: string, opts: { write?: boolean; side?: boolean; board?: string; check?: (sb: any, d: any) => any[] } = {}) {
  const t0 = Date.now(), dir = bizDir(slug)
  const boardFile = opts.board ?? join(dir, 'storyboard.json')
  let sb: any = null, d: any = null
  try { sb = readJson<any>(boardFile) } catch {}
  try { d = readJson<any>(join(dir, 'dossier.json')) } catch {}
  const fromBoard = sb ? boardShots(sb, d) : []
  const fromStudio = opts.board ? [] : studioShots(slug)
  const meta = new Map<string, any>()
  for (const s of fromBoard) { const b = sb.shots.find((x: any) => x.id === s.id); meta.set(s.id, { source: 'storyboard.json', role: b.role, source_image: b.source_image }) }
  const shots: ShotIn[] = [...fromBoard]
  for (const s of fromStudio) { const id = meta.has(s.id) ? 'studio-' + s.id : s.id; meta.set(id, { source: 'studio ltx prompt (agent transcript)', takes: s.takes, source_image: s.source_image }); shots.push({ id, prompt: s.prompt }) }
  if (!shots.length) return { ok: false, slug, error: 'no i2v shot found (no storyboard.json with i2v shots and no image-to-video prompt in studio/agent.*.jsonl)' }
  const res = scoreShots(shots)
  if (!res) return { ok: false, slug, error: 'scorer not available; nothing written' }
  const state = filmState(slug)
  const rows: { id: string; prompt: string; outcome: Outcome; [k: string]: any }[] = shots.map(s => ({ id: s.id, type: 'i2v', ...meta.get(s.id), prompt: s.prompt, outcome: res.get(s.id)!.outcome }))
  const f3 = (x: number) => x.toFixed(3)
  const table = ['shot       original  ' + 'versions of the same shot, best first'.padEnd(74) + 'top', ...rows.map(r => r.id.padEnd(10) + ' ' + f3(r.outcome.original_p).padEnd(9) + ' ' + (r.outcome.versions.map(v => v.ending + ' ' + f3(v.p)).join('  ') || '(none: ' + (r.outcome.note ?? 'all endings forbidden') + ')').padEnd(74) + r.outcome.top + (r.outcome.dropped.length ? '   dropped: ' + r.outcome.dropped.map(x => x.ending).join(' ') : ''))].join('\n')
  let wrote: string | null = null, mode = 'dry: nothing written'
  if (opts.write) {
    const toBoard = !opts.side && !opts.board && !state && fromBoard.length > 0
    if (toBoard) {
      writeJson(join(dir, 'director', 'storyboard.prev.json'), readJson<any>(boardFile))
      const ok = applyOutcome(sb, d, x => (opts.check ? opts.check(x, d) : []))
      if (ok) { if (sb.director) sb.director.outcome_at = new Date().toISOString(); writeJson(boardFile, sb); wrote = boardFile; mode = 'no film exists or is being made: outcome stored on the shots of storyboard.json; a prompt changed only where a version beat the original (' + (sb.shots.filter((s: any) => s.outcome && s.outcome.chosen !== 'original').map((s: any) => s.id + ' -> ' + s.outcome.chosen).join(', ') || 'none') + ')' }
    } else {
      wrote = join(dir, 'outcome.json'); mode = 'scored after the fact: side file only, no board and no prompt changed (' + (opts.side ? 'side file asked' + (state ? '; ' + state : '') : state || 'no storyboard.json') + ')'
      writeJson(wrote, { slug, at: new Date().toISOString(), scorer: SCORER, mode, film: state || null, how_to_read: 'p is the critic score of the prompt the shot was made with. versions are the same scene with another last sentence; top is the ending the critic would have picked ("original" when none beat it). Compare p only inside one shot, never across shots or businesses. Nothing here changed a film.', shots: rows })
    }
  }
  return { ok: true, slug, shots: rows.length, film: state, mode, file: wrote, seconds: +((Date.now() - t0) / 1000).toFixed(1), table, rows }
}
