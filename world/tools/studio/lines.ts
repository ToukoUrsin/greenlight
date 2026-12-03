// Builds world/public/data/studio/lines.json for the businesses that can be on screen (world/public/data/show.json):
// the three directors' pitches and the creative director's pick, the film's spoken lines, one real still per beat,
// every critic round with scores and notes, and the real order of events. Every item keeps its source file.
// Run: cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/studio/lines.ts   (about 20 s; encodes go to the farm)
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const RUNS = '/bulk3/runs/arctichack'
const BIZ = RUNS + '/biz'
const MEDIA = RUNS + '/world/media/studio/lines'
const URL = './media/studio/lines'
const WORLD = '/home/ubuntu/work/arctichack/world'
const OUT = WORLD + '/public/data/studio/lines.json'
const gaps: string[] = []

const readJ = (p: string): any => { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }
const readT = (p: string): string => { try { return readFileSync(p, 'utf8') } catch { return '' } }
const mtime = (p: string) => { try { return statSync(p).mtimeMs } catch { return 0 } }
const iso = (ms: number) => new Date(ms).toISOString()
const clean = (s: string) => s.replace(/\*\*/g, '').replace(/\x60/g, '').replace(/\s+/g, ' ').trim()
const cap = (s: string) => s.replace(/^(["“']?)([a-z])/, (_, q, c) => q + c.toUpperCase())
const r2 = (x: number) => Math.round(x * 100) / 100
const section = (md: string, re: RegExp) => (md.split(re)[1] || '').split(/^## /m)[0]

// ---------- media: one ffmpeg at a time through the farm wrapper, skipped when up to date ----------
const FARM_BIN = '/home/ubuntu/work/arctichack/factory/farm/bin'
const ENV = { ...process.env, PATH: FARM_BIN + ':' + (process.env.PATH || ''), GL_FARM_QUIET: '1' }
const fresh = (out: string, src: string) => existsSync(out) && statSync(out).size > 500 && mtime(out) >= mtime(src)
function ff(args: string[], local = false) {
  const r = spawnSync('nice', ['-n', '10', local ? '/usr/bin/ffmpeg' : 'ffmpeg', '-v', 'error', '-y', '-threads', '2', ...args], { stdio: ['ignore', 'ignore', 'pipe'], env: ENV })
  if (r.status !== 0) { console.error('ffmpeg failed', args.join(' '), String(r.stderr).slice(0, 300)); return false }
  return true
}
function duration(p: string): number | null {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p])
  const d = parseFloat(String(r.stdout)); return isFinite(d) ? r2(d) : null
}
/** one frame of a film at second at, w px wide (single-frame grab: local ffmpeg, nice) */
function frame(src: string, out: string, at: number, w: number): boolean {
  if (fresh(out, src)) return true
  mkdirSync(join(out, '..'), { recursive: true })
  return ff(['-ss', String(at), '-i', src, '-frames:v', '1', '-vf', 'scale=' + w + ':-2', '-q:v', '3', out], true) && existsSync(out)
}
function previewMp4(src: string, out: string): boolean {
  if (fresh(out, src)) return true
  mkdirSync(join(out, '..'), { recursive: true })
  // shown 500 px wide in the white look, 1:1 on the projector: 540 px
  return ff(['-i', src, '-t', '20', '-an', '-vf', 'scale=540:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-preset', 'medium', '-g', '15', '-movflags', '+faststart', out])
}
// best current cut: the bundle's final.mp4, else the film agent's studio/out/final.mp4, once it has been still for 60 s
function finalOf(slug: string): string | null {
  for (const p of [join(BIZ, slug, 'final.mp4'), join(BIZ, slug, 'studio', 'out', 'final.mp4')])
    if (existsSync(p) && Date.now() - mtime(p) > 60000 && statSync(p).size > 100000) return p
  return null
}

/** how much picture each quarter second of the film holds (bytes of a small JPEG): a flat colour wipe is tiny, a product shot is big */
function richness(slug: string, film: string): number[] {
  const dir = join(MEDIA, slug, 'rich'), mark = join(dir, 'sizes.json')
  if (fresh(mark, film)) { const c = readJ(mark); if (Array.isArray(c) && c.length) return c }
  mkdirSync(dir, { recursive: true })
  for (const f of readdirSync(dir)) if (f.endsWith('.jpg')) try { (require('node:fs') as typeof import('node:fs')).unlinkSync(join(dir, f)) } catch {}
  if (!ff(['-i', film, '-vf', 'fps=4,scale=96:-2', '-q:v', '5', join(dir, '%03d.jpg')], true)) return []
  const sizes = readdirSync(dir).filter(f => f.endsWith('.jpg')).sort().map(f => statSync(join(dir, f)).size)
  writeFileSync(mark, JSON.stringify(sizes))
  return sizes
}
/** where playback starts: inside the second beat, at the moment from which the film is in a rich picture 0, 0.9, 2, 4 and 8 s later */
function richStart(rich: number[], lo: number, hi: number, dur: number): number {
  if (!rich.length) return r2(lo + 0.5)
  const at = (t: number) => rich[Math.min(rich.length - 1, Math.floor((((t % dur) + dur) % dur) * 4))]
  let best = lo + 0.5, bestV = -1
  for (let c = lo + 0.2; c <= hi + 1e-6; c += 0.1) {
    let v = Infinity
    for (const o of [0, 0.9, 2, 4, 6, 8, 12]) for (const j of [0, 0.25, 0.5]) v = Math.min(v, at(c + o + j) * (o === 0 ? 0.8 : 1))
    if (v > bestV + 1) { bestV = v; best = c }
  }
  return r2(best)
}
/** where playback starts (director 16:31 EET): the 2 s that follow are the sharpest of the film (the largest minimum frame size over the window), so no wipe and no soft macro shot opens the station */
function sharpStart(rich: number[], dur: number, cuts: number[] = []): number | null {
  if (rich.length < 12) return null
  const at = (t: number) => rich[Math.min(rich.length - 1, Math.floor(t * 4))]
  // when the film's own cut list is known: the start, and the frames on screen 1.5, 4 and 8 s after the key press (the seek costs about 0.5 s),
  // all sit at least half a second from a cut (this film blurs in and out of every cut) and outside the last scene (the end card over a blurred picture);
  // among those starts, the one whose first 2 s are the sharpest
  if (cuts.length >= 3) {
    const marks = [...cuts, dur], end = cuts[cuts.length - 1]
    let best = -1, bv = -1
    for (let c = 0; c + 2.5 <= dur; c += 0.25) {
      const looks = [c, c + 1, c + 3.5, c + 7.5].map(x => x % dur)
      if (looks.some(x => x >= end - 0.2 || marks.some(m => Math.abs(m - x) < 0.5 - 1e-6))) continue
      if (marks.some(m => m > c && m <= c + 2 + 1e-6)) continue // and no cut inside the first 2 s
      let v = Infinity
      for (let o = 0; o <= 2.001; o += 0.25) v = Math.min(v, at(c + o))
      if (v > bv) { bv = v; best = c }
    }
    if (best >= 0) return r2(best)
  }
  let best = -1, bv = -1, b0 = -1
  for (let c = 0; c + 2.5 <= Math.min(dur, rich.length / 4); c += 0.25) {
    let v = Infinity
    for (let o = 0; o <= 2.001; o += 0.25) v = Math.min(v, at(c + o))
    // and around 4 s and 8 s later (when the director looks) the film is on a sharp picture too
    for (const o of [3.75, 4, 4.25, 7.75, 8, 8.25, 8.5]) v = Math.min(v, at((c + o) % dur)) // nor on its soft end card
    if (v > bv || (v === bv && at(c) > b0)) { bv = v; b0 = at(c); best = c }
  }
  return best < 0 ? null : r2(best)
}

// ---------- pitches: plan/v2-director-N.md, pick: plan/V2.md ----------
/** the opening clause of the director's own sentence, cut only at its own punctuation so it stays a whole thought */
function thought(s: string, max = 118): string {
  s = clean(s)
  if (s.length <= max) return cap(s)
  let cutAt = -1
  for (const sep of [': ', '; ', ', and ', ' until ']) { const i = s.indexOf(sep); if (i >= 20 && i <= max) { cutAt = i; break } }
  if (cutAt < 0) { const i = s.lastIndexOf(', ', max); if (i >= 20) cutAt = i }
  if (cutAt < 0) { const i = s.lastIndexOf(' ', max); cutAt = i > 0 ? i : max }
  const t = s.slice(0, cutAt).trim()
  return cap(/[.!?"”]$/.test(t) ? t : t + '.')
}
function pitches(slug: string) {
  const dir = join(BIZ, slug, 'plan'); if (!existsSync(dir)) return null
  const files = readdirSync(dir).filter(f => /^v2-director-\d+\.md$/.test(f)).sort()
  if (!files.length) return null
  const v2p = join(dir, 'V2.md'), v2 = readT(v2p)
  const dec = section(v2, /^## DECISION[^\n]*$/m)
  const bullets = dec.split('\n').map(l => l.trim()).filter(l => l.startsWith('- ')).map(l => clean(l.slice(2)))
  const spine = (dec.match(/spine:\s*\**\s*director\s*(\d)/i) || [])[1]
  const grafts: Record<string, string> = {}
  for (const m of dec.matchAll(/from director (\d)\s*(?:\([^)]*\))?:\s*([^\n]*?)(?:\.\s|\n|$)/gi)) if (!grafts[m[1]]) grafts[m[1]] = clean(m[2])
  const cands = files.map(f => {
    const n = f.match(/director-(\d+)/)![1], md = readT(join(dir, f))
    const school = clean(((md.split('\n')[0] || '').match(/\(([^)]+)\)/) || [])[1] || '')
    const one = md.match(/\*\*The film in one sentence:?\*\*:?\s*([^\n]+)/i) || md.match(/## The film in one sentence\s*\n+([^\n]+)/i)
    const full = clean(one ? one[1] : '')
    if (!full) gaps.push(slug + ': ' + f + ' has no "film in one sentence"')
    return { key: 'director-' + n, name: 'Director ' + n, school, text: thought(full), full: full.length > 400 ? full.slice(0, 400) : full, score: null as number | null, chosen: n === spine, graft: n !== spine ? grafts[n] : undefined, kind: 'pitch', at: iso(mtime(join(dir, f))), source: join(dir, f) }
  })
  // the reason: the first DECISION bullet, the creative director's own words (first sentence or two)
  let why = (bullets.find(b => /^spine/i.test(b)) || bullets[0] || '').replace(/^spine:\s*/i, '').replace(/^director \d\s*(?:\([^)]*\))?[.,]?\s*/i, '') // the card already names the director
  const sents = why.split(/(?<=[.!?])\s+(?=[A-Z"“])/); why = ''
  for (const s of sents) { if (why.length >= 60 || (why + ' ' + s).length > 230) break; why = (why + ' ' + s).trim() }
  if (!why) why = sents[0] || ''
  // lines the creative director cut, with his reason in brackets
  const cut: { text: string; why: string; source: string }[] = []
  for (const b of bullets.filter(b => /^CUT/i.test(b))) for (const seg of b.split(/;\s+/)) {
    const m = seg.replace(/\.\s*$/, '').match(/"[^"]+"[^()]*\(([^)]+)\)$/); if (!m) continue
    for (const q of seg.slice(0, seg.lastIndexOf('(')).matchAll(/"([^"]+)"/g)) cut.push({ text: clean(q[1]), why: clean(m[1]), source: v2p })
  }
  const c = cands.find(x => x.chosen)
  if (!c) gaps.push(slug + ': plan/V2.md names no spine director')
  return { candidates: cands, pitchedAt: iso(Math.max(...cands.map(x => Date.parse(x.at)))), pickedAt: iso(mtime(v2p)), chosen: c ? { text: c.text, name: c.name + (c.school ? ' (' + c.school + ')' : ''), why: cap(why), by: 'creative director', source: v2p } : null, cut: cut.slice(0, 3), verifiedOnly: /verified words only/i.test(v2) }
}

// ---------- the spoken lines of the finished film ----------
function v2Script(slug: string) {
  const p = join(BIZ, slug, 'plan', 'V2.md'); const md = readT(p); if (!md) return []
  const voice = section(md, /^## VOICE[^\n]*$/m)
  let li = -1, ii = -1; const out: { text: string; id?: string; source: string }[] = []
  for (const l of voice.split('\n')) {
    const bm = l.match(/^\s*-\s*(\d+(?:\.\d+)?)(?:\s*-\s*[\d.]+)?\s+["“]([^"”]+)["”]/)
    if (bm) { out.push({ text: clean(bm[2]), source: p }); continue }
    if (!l.trim().startsWith('|')) continue
    const cells = l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
    if (li < 0) { const h = cells.map(c => c.toLowerCase()); li = h.findIndex(c => c.startsWith('line')); ii = h.findIndex(c => c === 'id' || c === 'source' || c.startsWith('evidence')); if (li < 0) { li = cells.findIndex(c => /["“]/.test(c)); if (li < 0) continue } else continue }
    if (/^:?-+:?$/.test(cells[0])) continue
    let t = (cells[li] || '').replace(/\([^)]*\)/g, ' ')
    const q = t.match(/["“]([^"”]+)["”]/); if (q) t = q[1]
    t = clean(t); if (!t || t.length < 6) continue
    out.push({ text: t, id: ii >= 0 ? clean((cells[ii] || '').split(/[,"(]/)[0].replace(/[._]/g, ' ')).slice(0, 26) || undefined : undefined, source: p })
  }
  return out
}
function script(slug: string) {
  const planned = v2Script(slug)
  const mp = join(BIZ, slug, 'MAKING.md'), mk = readT(mp)
  // the film agent's record of what the voice really says (MAKING.md "Voice (...)" line or "## Voice" section)
  const vl = (mk.match(/^Voice \([^\n]*$/m) || [''])[0].split(/\b(?:Checked|Scribe|\d+ words)\b/)[0] || section(mk, /^## Voice[^\n]*$/m)
  let said = [...vl.matchAll(/["“]([^"”]{6,})["”]/g)].map(m => m[1]).flatMap(s => s.split(' / ')).map(clean).filter(s => s.length >= 6 && /^[A-ZÀ-Ö0-9]/.test(s))
  const norm = (s: string) => s.toLowerCase().replace(/[^a-zà-öø-ÿ0-9]+/g, ' ').trim()
  const note = (mk.match(/(\d+ words, all their own published lines)/) || [])[1]
  if (said.length >= 3 && said.length <= 9) return { lines: said.map(t => ({ text: t, id: planned.find(p => norm(p.text) === norm(t) || norm(p.text).startsWith(norm(t)) || norm(t).startsWith(norm(p.text)))?.id, source: mp })), note, source: mp }
  if (!planned.length) gaps.push(slug + ': no spoken lines found in MAKING.md or plan/V2.md')
  return { lines: planned.slice(0, 8), note, source: join(BIZ, slug, 'plan', 'V2.md') }
}

/** a beat's title as the film agent wrote it; a long one is cut at its own first comma or bracket */
function beatTitle(s: string) { s = clean(s); if (s.length > 46) { const i = s.slice(12).search(/, | \(|; /); if (i >= 0) s = s.slice(0, 12 + i) } return cap(s) }

// ---------- storyboard: every beat with a real frame of the finished film ----------
let filmCuts: number[] = [] // the cut list of the film beats() last read, in seconds
function beats(slug: string, final: string | null, dur: number | null, rich: number[] = []) {
  filmCuts = []
  const sp = join(BIZ, slug, 'status.json'), shots: any[] = (readJ(sp)?.shots || readJ(join(BIZ, slug, 'studio', 'progress.json'))?.shots || []).filter((s: any) => s && s.id)
  const v2p = join(BIZ, slug, 'plan', 'V2.md'), mp = join(BIZ, slug, 'MAKING.md')
  const fromV2 = [...readT(v2p).matchAll(/^\**B(\d+)\**\s+(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)[^\n]*?(?:\([^)]*\))?\s*([^\n]*)$/gm)].map(m => ({ t0: +m[2], t1: +m[3], text: clean(m[4]).split(/[.,(]/)[0], source: v2p }))
  const fromMk = readT(mp).split('\n').filter(l => l.startsWith('|')).map(l => l.split('|').map(c => c.trim())).map(c => { const m = (c[1] || '').match(/^(\d+(?:\.\d+)?)\s*(?:s\s*)?(?:-|to)\s*(\d+(?:\.\d+)?)/); return m ? { t0: +m[1], t1: +m[2], text: clean((c[2] || '').replace(/^G\d+:\s*/, '')).split(/[;,:(]/)[0], source: mp } : null }).filter(Boolean) as { t0: number; t1: number; text: string; source: string }[]
  let ranges = shots.length && fromV2.length === shots.length ? fromV2 : shots.length && fromMk.length === shots.length ? fromMk : fromMk.length ? fromMk : fromV2
  const titled = shots.length === ranges.length
  if (!ranges.length && shots.length && dur) ranges = shots.map((s, i) => ({ t0: r2(i * dur / shots.length), t1: r2((i + 1) * dur / shots.length), text: '', source: sp }))
  if (!ranges.length) { gaps.push(slug + ': no beat list (status.json shots, V2.md beat sheet or MAKING.md shot table)'); return [] }
  if (dur) ranges = ranges.filter(r => r.t0 < dur - 0.2).map(r => ({ ...r, t1: Math.min(r.t1, dur) }))
  // the film's own source names the frame where its shots start (Remotion: <Shot id="b3" a={105} ...>): those are the real cuts, the plan gives the rest
  const fp = join(BIZ, slug, 'studio', 'film', 'src', 'Film.tsx'), fsrc = titled ? readT(fp) : ''
  if (fsrc) {
    const fps = +(readT(join(BIZ, slug, 'studio', 'film', 'src', 'plan.ts')).match(/FPS\s*=\s*(\d+)/)?.[1] ?? 30), starts = new Map<string, number>()
    for (const m of fsrc.matchAll(/id="(b\d+)"[^>]*?\ba=\{(\d+)\}/g)) if (!starts.has(m[1])) starts.set(m[1], +m[2] / fps)
    // its scene table, when it has one, names every scene: {on(315, 360) ? <B5 /> : null}
    for (const m of fsrc.matchAll(/\{on\((\d+),\s*\d+\)\s*\?\s*<B(\d+)[a-z]?\s*\/>/g)) { const k = 'b' + m[2], v = +m[1] / fps; if (!starts.has(k) || v < starts.get(k)!) starts.set(k, v) }
    // any scene table gives the film's real cuts: a planned beat start within 1 s of a real cut moves onto it
    const cuts = [...new Set([...fsrc.matchAll(/\{on\((\d+),\s*\d+\)\s*\?\s*</g)].map(m => +m[1] / fps))]
    filmCuts = [...cuts].sort((x, y) => x - y)
    const snap = (r: typeof ranges[number]) => { if (cuts.length < 3) return r; const n = cuts.reduce((a, c) => Math.abs(c - r.t0) < Math.abs(a - r.t0) ? c : a, cuts[0]); return n !== r.t0 && Math.abs(n - r.t0) <= 1 ? { ...r, t0: r2(n), source: fp } : r }
    const real = ranges.map((r, i) => starts.has(String(shots[i]?.id)) ? { ...r, t0: r2(starts.get(String(shots[i].id))!), source: fp } : snap(r))
    if (real.every((r, i) => i === 0 || r.t0 > real[i - 1].t0)) ranges = real.map((r, i) => ({ ...r, t1: i + 1 < real.length ? real[i + 1].t0 : r.t1 }))
  }
  // the frame of a beat: its richest moment (most picture and type on screen), away from the cuts; 62% in when the film was not sampled
  const best = (r: { t0: number; t1: number }) => {
    const mid = r2(r.t0 + (r.t1 - r.t0) * 0.62); if (!rich.length) return mid
    const m = Math.min(0.4, (r.t1 - r.t0) * 0.25); let at = mid, bv = -1
    for (let c = r.t0 + m; c <= r.t1 - m + 1e-6; c += 0.25) { const v = rich[Math.min(rich.length - 1, Math.floor(c * 4))] ?? 0; if (v > bv) { bv = v; at = c } }
    return r2(at)
  }
  return ranges.map((r, i) => {
    const at = best(r), id = titled ? String(shots[i].id) : 'b' + (i + 1)
    const b: any = { id, text: beatTitle(titled ? shots[i].title || r.text : r.text), route: titled ? shots[i].route : undefined, t0: r.t0, t1: r.t1, at, source: titled ? sp : r.source, timesFrom: r.source }
    const name = 'beat-' + (i + 1) + '-' + at + '.jpg', out = join(MEDIA, slug, name)
    // 360 px: shown up to 200 px wide
    const old = existsSync(join(MEDIA, slug)) ? readdirSync(join(MEDIA, slug)).filter(f => f.startsWith('beat-' + (i + 1) + '-') || f === 'beat-' + (i + 1) + '.jpg').sort((x, y) => mtime(join(MEDIA, slug, y)) - mtime(join(MEDIA, slug, x)))[0] : undefined
    if (final && frame(final, out, at, 360)) { b.image = URL + '/' + slug + '/' + name; b.imageSource = final + ' @' + at + 's' }
    else if (old) { b.image = URL + '/' + slug + '/' + old; b.imageSource = 'frame of the previous cut (a new cut was being written)' }
    else gaps.push(slug + ': beat ' + id + ' has no frame (no finished cut)')
    return b
  })
}

// ---------- critics: every round, every seat, its score and its notes as one sentence each ----------
/** one readable sentence from a critic's must-fix item: the critic's own words, without time codes, frame numbers or file names */
function sentence(raw: string): string | null {
  let s = raw.replace(/\x60[^\x60]*\x60/g, '').trim(), head = ''
  const bm = s.match(/^\*\*([^*]+)\*\*\s*(.*)$/s)
  if (bm) { head = bm[1]; s = bm[2] } else { const i = s.search(/:\s/); if (i > 0 && i < 70 && /\d/.test(s.slice(0, i))) s = s.slice(i + 1) }
  const strip = (x: string) => clean(x.replace(/\([^)]*\)/g, ' ')).replace(/^(?:(?:wide|vertical|both formats|16:9|9:16)[,:]?\s+)?[\d.,:\s–-]+s\b[,:]?\s*/i, '').replace(/\s+([,.;:])/g, '$1').replace(/[.:,;\s]+$/, '')
  head = strip(head)
  const body = s.split(/\bFix:/)[0].replace(/\([^)]*\)/g, ' ')
  const sents = strip(body.replace(/\.\s*$/, '')).length ? body.split(/(?<=[.!?])\s+/).map(x => strip(x.split(/;\s/)[0])).filter(Boolean) : []
  const ok = (x: string) => x.length >= 24 && x.length <= 130 && /^[A-Za-z"“']/.test(x) && !/\d|[#~_{}\/]|\bLTX\b|\bCG\b|\bScribe\b|\.md\b|^(?:And|But|This|That|It|They|Then)\b/.test(x)
  const words = (x: string) => x.split(' ').length
  let out: string | null = null
  if (head && words(head) >= 6 && ok(head)) out = head
  else { const b = sents.find(ok); if (b) out = head && words(head) <= 5 && !/\d/.test(head) && (head + b).length < 140 ? head + ': ' + b.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()) : b }
  return out ? cap(out) + '.' : null
}
function reviews(slug: string) {
  const seats: any[] = []
  for (const sub of ['studio/review', 'hero', 'hero/review', 'review', 'studio/out']) {
    const dir = join(BIZ, slug, sub); if (!existsSync(dir)) continue
    for (const f of readdirSync(dir).filter(f => /critic-\d+-[A-Z]\.md$/.test(f))) {
      const p = join(dir, f), md = readT(p), m = f.match(/^(.*?)critic-(\d+)-([A-Z])\.md$/)!
      const lens = ((md.split('\n').slice(0, 4).join(' ')).match(/(truth and brand|viewer'?s eye|motion and sound)/i) || [])[1]
      const sm = md.match(/Score:?\s*\**\s*(\d+(?:\.\d+)?)\s*\/\s*10/i)
      const bar = md.match(/(\d+(?:\.\d+)?)\s*(?:=\s*ships|ships|, the ship line)/i)
      if (!sm) { gaps.push(slug + ': ' + f + ' has no score line; left out'); continue }
      const sec = (md.split(/^##[^\n]*must[- ]?fix[^\n]*$/im)[1] || '').split(/^## /m)[0]
      const items: string[] = []; let cur = ''
      for (const l of sec.split('\n')) { if (/^\s{0,1}(\d+\.|-)\s+/.test(l)) { if (cur) items.push(cur); cur = l.replace(/^\s*(\d+\.|-)\s+/, '') } else if (cur && l.trim()) cur += ' ' + l.trim() }
      if (cur) items.push(cur)
      const notes = items.map(sentence).filter(Boolean).slice(0, 2) as string[]
      seats.push({ group: m[1] + m[2], n: +m[2], seat: m[3], by: lens ? lens.toLowerCase() : 'critic ' + m[3], score: parseFloat(sm[1]), shipsAt: bar ? parseFloat(bar[1]) : undefined, mustFix: items.length, notes, at: iso(mtime(p)), source: p })
    }
  }
  const groups = [...new Set(seats.map(s => s.group))]
  const out = groups.map(g => {
    const ss = seats.filter(s => s.group === g).sort((a, b) => a.seat.localeCompare(b.seat))
    return { at: iso(Math.max(...ss.map(s => Date.parse(s.at)))), seats: ss.map(({ group, n, ...s }) => s), mean: r2(ss.reduce((a, s) => a + s.score, 0) / ss.length), low: Math.min(...ss.map(s => s.score)), mustFix: ss.reduce((a, s) => a + s.mustFix, 0) }
  }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const shipsAt = seats.map(s => s.shipsAt).find(x => x != null)
  // a round passes when every critic's score reaches the ship line the critics' files name
  return out.map((r, i) => ({ round: i + 1, ...r, shipsAt, pass: shipsAt != null ? r.low >= shipsAt : undefined, passRule: 'every seat >= ship line' }))
}

// ---------- what happened, in order, from the files' own times ----------
function events(slug: string, pt: any, rv: any[], dur: number | null) {
  const ev: any[] = []
  const S = join(BIZ, slug, 'studio')
  if (pt) {
    ev.push({ at: pt.pitchedAt, kind: 'pitch', text: pt.candidates.length + ' directors pitch the film', source: join(BIZ, slug, 'plan') })
    if (pt.chosen) ev.push({ at: pt.pickedAt, kind: 'pick', text: 'Creative director picks ' + pt.chosen.name.split(' (')[0].toLowerCase() + ', writes the lines', source: pt.chosen.source })
  }
  const run = readJ(join(S, 'run.json')), res = readJ(join(S, 'result.json'))
  const t0 = run?.started_at ? Date.parse(run.started_at) : 0
  if (existsSync(join(S, 'review'))) {
    const looks = readdirSync(join(S, 'review')).filter(d => /^r\d+[vw]?$/.test(d)).map(d => ({ d, n: +d.match(/\d+/)![0], at: mtime(join(S, 'review', d, 'sheet.jpg')), frames: readdirSync(join(S, 'review', d)).filter(f => /^n_\d+/.test(f)).length })).filter(l => l.at > t0 && l.frames)
    for (const n of [...new Set(looks.map(l => l.n))].sort((a, b) => a - b)) {
      const l = looks.filter(x => x.n === n).sort((a, b) => a.at - b.at)[0]
      ev.push({ at: iso(l.at), kind: 'look', text: (n === 1 ? 'First cut: the film agent checks ' : 'Cut ' + n + ': it checks ') + l.frames + ' frames', source: join(S, 'review', l.d) })
    }
  }
  if (res?.ok && res.at && (!t0 || Date.parse(res.at) > t0)) ev.push({ at: res.at, kind: 'film', text: 'Film delivered' + (res.film_s ? ', ' + res.film_s + ' s' : '') + (res.minutes ? ', built in ' + Math.round(res.minutes) + ' min' : ''), source: join(S, 'result.json') })
  for (const r of rv) ev.push({ at: r.at, kind: 'critics', round: r.round, text: r.seats.length + ' critics, round ' + r.round + (r.pass ? ': it ships' : r.pass === false ? ': sent back, ' + r.mustFix + ' must-fixes' : ''), scores: r.seats.map((s: any) => s.score), pass: r.pass, source: r.seats[0].source.replace(/-[A-Z]\.md$/, '-*.md') })
  const fx = join(BIZ, slug, 'hero', 'fixes-chain.md')
  if (existsSync(fx)) { let n = 0; for (const m of readT(fx).matchAll(/^(\d+)\.\s/gm)) { if (+m[1] === n + 1) n++; else if (n) break } // the first numbered list only
    ev.push({ at: iso(mtime(fx)), kind: 'fix', text: (n ? n + ' fixes' : 'Fixes') + ' merged into one list for the next cut', source: fx }) }
  return ev.filter(e => e.at && !isNaN(Date.parse(e.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

// ---------- build ----------
const show = readJ(WORLD + '/public/data/show.json') || {}
const order = [show.biz?.[show.city], ...Object.values(show.biz || {}), show.heroAd].filter(Boolean) as string[]
const slugs = [...new Set(order)].filter(s => existsSync(join(BIZ, s)))
if (!slugs.length) throw new Error('show.json names no business with a folder under ' + BIZ)
const bySlug: Record<string, any> = {}
for (const slug of slugs) {
  const dz = readJ(join(BIZ, slug, 'dossier.json')) || {}
  const pt = pitches(slug)
  if (!pt) gaps.push(slug + ': no plan/v2-director-*.md pitches')
  else gaps.push(slug + ': nobody scored the three pitches (no judge file for V2); the creative director picked one and gave his reason in plan/V2.md. The only scores are the critics\' scores of the film.')
  const finalP = finalOf(slug)
  let film: any = null
  const dur = finalP ? duration(finalP) : existsSync(join(MEDIA, slug, 'film-540.mp4')) ? duration(join(MEDIA, slug, 'film-540.mp4')) : null
  const sc = script(slug)
  const pv = join(MEDIA, slug, 'film-540.mp4'), pvOk = !!finalP && previewMp4(finalP, pv), rich = pvOk ? richness(slug, pv) : []
  const bt = beats(slug, finalP, dur, rich)
  const rv = reviews(slug)
  if (finalP) {
    // playback and poster start inside the second beat: the first rich picture, not the opening flood
    film = { seconds: dur, source: finalP }
    if (pvOk) film.preview = URL + '/' + slug + '/film-540.mp4'
    const lo = bt.length > 1 ? bt[1].t0 : 1, hi = bt.length > 1 ? Math.max(lo + 0.6, Math.min(bt[1].t1 - 0.3, lo + 2)) : 2
    const start = (film.preview ? sharpStart(rich, dur || 20, filmCuts) ?? richStart(rich, lo, hi, dur || 20) : null) ?? r2(lo + 0.5)
    film.start = start
    if (frame(finalP, join(MEDIA, slug, 'poster-' + start + '.jpg'), start, 540)) film.poster = URL + '/' + slug + '/poster-' + start + '.jpg'
    if (!film.poster || !film.preview) { gaps.push(slug + ': film media failed to build; film left out'); film = null }
  } else {
    // a new cut is being written right now: keep the last built film and poster
    const dir = join(MEDIA, slug), last = existsSync(dir) ? readdirSync(dir).filter(f => /^poster-[\d.]+\.jpg$/.test(f)).sort((a, b) => mtime(join(dir, b)) - mtime(join(dir, a)))[0] : undefined
    if (last && existsSync(join(dir, 'film-540.mp4'))) film = { seconds: duration(join(dir, 'film-540.mp4')), start: parseFloat(last.slice(7)), source: 'previous cut (a new one was being written at ' + new Date().toISOString() + ')', preview: URL + '/' + slug + '/film-540.mp4', poster: URL + '/' + slug + '/' + last }
    else gaps.push(slug + ': no finished cut on disk yet (film: null)')
  }
  if (!rv.length) gaps.push(slug + ': no critic round on disk yet (no critic-N-X.md)')
  else if (!rv.some(r => r.pass)) gaps.push(slug + ': no critic round has passed yet (best round mean ' + Math.max(...rv.map(r => r.mean)) + ', ships at ' + rv[0].shipsAt + ')')
  const last = rv[rv.length - 1]
  bySlug[slug] = {
    slug, name: clean(dz.name || slug), city: dz.city || null, source: join(BIZ, slug, 'dossier.json'),
    candidates: pt?.candidates || [], pitchedAt: pt?.pitchedAt, pickedAt: pt?.pickedAt,
    chosen: pt?.chosen || null, cut: pt?.cut || [],
    script: sc.lines, scriptNote: sc.note, scriptSource: sc.source,
    storyboard: bt, reviews: rv, events: events(slug, pt, rv, dur),
    critics: [], rounds: [], // older shape, kept empty for the shared type
    film, passed: last?.pass ? { at: last.at, score: last.mean, source: last.seats[0].source } : undefined,
  }
}
const strip = (v: any): any => Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, strip(x)])) : v
mkdirSync(join(OUT, '..'), { recursive: true })
const json = JSON.stringify(strip({ generatedAt: new Date().toISOString(), rank: slugs, bySlug, gaps: [...new Set(gaps)] }))
JSON.parse(json)
writeFileSync(OUT + '.tmp', json); (await import('node:fs')).renameSync(OUT + '.tmp', OUT)
console.log('wrote', OUT, (json.length / 1024).toFixed(1) + ' KB', slugs.join(', '), ';', gaps.length, 'gaps')
