// Copies the hero's long music and its stage cut (the film without music) into the pitch screen's data.
//   bun world/tools/music/sync.ts [slug ...]            once (default: swmsweets store-driftaway)
//   bun world/tools/music/sync.ts --watch 120 --until 15:25 [slug ...]   again every 120 s until 15:25 UTC
//   bun world/tools/music/sync.ts --standin             the test track "standin" cut from the finale's old world-music (open ?music=standin)
// From RUNS/biz/<slug>/hero/audio/music/long/{music.json,a.wav,bridge.wav,loop.wav,end.wav} and RUNS/biz/<slug>/final-16x9-stage.mp4
// to   world/public/data/music/hero/<slug>/{music.json,a.wav,a_stage.wav,bridge.wav,bridge_stage.wav,loop.wav,end.wav,end_hit.wav,track.wav,stage-16x9.mp4}. WAV stays WAV, sample for sample
// (the loop must join without a gap; never mp3). music.json is written last; the app reads it once at page load, so reload to hear a new cut.
import { rmSync, existsSync, mkdirSync, statSync, copyFileSync, renameSync, readFileSync, writeFileSync, openSync, readSync, closeSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const HERE = path.dirname(fileURLToPath(import.meta.url))

const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack'
const OUT = path.resolve(HERE, '../../public/data/music/hero')
const args = process.argv.slice(2)
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null }
const slugs = args.filter((a, i) => !a.startsWith('--') && !['--watch', '--until'].includes(args[i - 1]))
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a)

export function wavInfo(file: string) {
  const fd = openSync(file, 'r'); const size = statSync(file).size
  try {
    const h = Buffer.alloc(12); readSync(fd, h, 0, 12, 0)
    if (h.toString('latin1', 0, 4) !== 'RIFF' || h.toString('latin1', 8, 12) !== 'WAVE') throw new Error('not a WAV: ' + file)
    let at = 12, fmt: { tag: number; ch: number; sr: number; bits: number; align: number } | null = null
    while (at + 8 <= size) {
      const c = Buffer.alloc(8); readSync(fd, c, 0, 8, at)
      const id = c.toString('latin1', 0, 4), n = c.readUInt32LE(4)
      if (id === 'fmt ') { const f = Buffer.alloc(Math.min(n, 40)); readSync(fd, f, 0, f.length, at + 8); let tag = f.readUInt16LE(0); if (tag === 0xfffe && f.length >= 26) tag = f.readUInt16LE(24); fmt = { tag, ch: f.readUInt16LE(2), sr: f.readUInt32LE(4), align: f.readUInt16LE(12), bits: f.readUInt16LE(14) } }
      else if (id === 'data') {
        if (!fmt) throw new Error('data before fmt: ' + file)
        const bytes = Math.min(n, size - at - 8), frames = Math.floor(bytes / fmt.align)
        return { ...fmt, frames, seconds: frames / fmt.sr, dataAt: at + 8, bytes }
      }
      at += 8 + n + (n & 1)
    }
    throw new Error('no data chunk: ' + file)
  } finally { closeSync(fd) }
}
/** frames [f0, f1) of a WAV as a new WAV, sample for sample */
export function cutWav(from: string, to: string, f0: number, f1: number) {
  const w = wavInfo(from), raw = readFileSync(from)
  f1 = Math.min(w.frames, f1); const n = (f1 - f0) * w.align
  const h = Buffer.alloc(44)
  h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + n, 4); h.write('WAVEfmt ', 8, 'latin1'); h.writeUInt32LE(16, 16); h.writeUInt16LE(w.tag, 20); h.writeUInt16LE(w.ch, 22)
  h.writeUInt32LE(w.sr, 24); h.writeUInt32LE(w.sr * w.align, 28); h.writeUInt16LE(w.align, 32); h.writeUInt16LE(w.bits, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(n, 40)
  const tmp = to + '.tmp' + process.pid; writeFileSync(tmp, Buffer.concat([h, raw.subarray(w.dataAt + f0 * w.align, w.dataAt + f0 * w.align + n)])); renameSync(tmp, to)
  return (f1 - f0) / w.sr
}
const put = (from: string, to: string) => { const tmp = to + '.tmp' + process.pid; copyFileSync(from, tmp); renameSync(tmp, to) }
const stable = (f: string) => Date.now() - statSync(f).mtimeMs > 4000     // not while it is being written
const ver = (f: string) => Math.round(statSync(f).mtimeMs).toString(36)
const num = (...v: unknown[]) => { for (const x of v) { const n = Number(x); if (x != null && Number.isFinite(n) && n > 0) return n } return undefined }

function ensureShared() {
  mkdirSync(OUT, { recursive: true })
  const gi = path.join(OUT, '..', '.gitignore')
  if (!existsSync(gi)) writeFileSync(gi, '# music and stage cuts are copied here by world/tools/music/sync.ts; binaries stay out of git\n*.mp4\n*.wav\n*.ogg\n*.tmp*\n')
  const lv = path.join(OUT, 'levels.json')
  if (!existsSync(lv)) writeFileSync(lv, JSON.stringify({ film_db: 0, speak_db: -6, loud_db: 0, end_db: 0, loud: [], ending: 'end', baked_grid: 'beat', sync_bias_ms: 0, handover: ['film'], note: 'dB of the hero track: film_db under the film (ad, pay), speak_db under the speaker (world, orbit), loud_db on beats listed in loud (e.g. ["world"]), end_db on the resolve. ending: "end" = end.wav (two bars of groove, then the final hit), "hit" = end_hit.wav (the final hit on the next bar line itself). Reload the page after a change.' }, null, 1) + '\n')
}

// The finale jumps into the bridge when the sale lands and cuts to Times Square when the bridge is over (world/src/scenes/finale/index.tsx),
// so the public bridge is at most this long: a longer one gives its first bars to part A (same samples, same order, only the marker moves).
const BRIDGE_MAX_S = Number(process.env.GL_BRIDGE_S || 4)
// Where the track offers several endings (music.json end_variants) the one whose final hit is nearest to this many seconds after the bar line.
const END_HIT_S = Number(process.env.GL_END_HIT_S || 4)

// Deeper under the words (added 15:40 UTC, 3 Dec): the director's round-3 mix order for the hero film (RUNS/biz/swmsweets/hero/round-3.md, item 9 and
// "Round 3c") pulled the film's own music further down under every spoken word from the drop on. On stage the film plays voice and effects only and
// the music is part A of the long track, so the same order is applied to part A here: tools/music/duck.json names, per slug, the voice track and the
// levels. Written beside a_stage.wav as a_stage_deep.wav (same length, sample-identical before from_s, back at the level of a_stage.wav on its last
// sample). GL_DUCK=0 turns it off (the page then plays a_stage.wav as before).
const DUCK_ON = process.env.GL_DUCK !== '0'
type DuckCfg = { voice: string; from_s: number; under_words_db: number; windows?: [number, number, number][]; source?: string }
function duckCfg(slug: string): DuckCfg | null {
  if (!DUCK_ON) return null
  try { const all = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'duck.json'), 'utf8')); const c = all[slug]; return c && typeof c.voice === 'string' ? c : null } catch { return null }
}
function pcm16(file: string) { const w = wavInfo(file); if (w.bits !== 16 || w.tag !== 1) return null; const raw = readFileSync(file); return { w, x: new Int16Array(raw.buffer.slice(raw.byteOffset + w.dataAt, raw.byteOffset + w.dataAt + w.frames * w.align)) } }
export function deepDuck(stageFile: string, plainFile: string, voiceFile: string, outFile: string, c: DuckCfg) {
  const s = pcm16(stageFile), p = pcm16(plainFile), v = pcm16(voiceFile)
  if (!s || !p || !v || s.w.sr !== p.w.sr || s.w.sr !== v.w.sr || s.w.ch !== p.w.ch || p.w.frames < s.w.frames) return null
  const sr = s.w.sr, ch = s.w.ch, N = s.w.frames, F = Math.round(sr / 100), nF = Math.ceil(N / F), dur = N / sr
  const db = (e: number) => 10 * Math.log10(e + 1e-12)
  const rms = (x: Int16Array, chs: number, i: number, frames: number) => { let e = 0, n = 0; for (let k = i * F * chs; k < Math.min(frames, (i + 1) * F) * chs; k++) { const y = x[k] / 32768; e += y * y; n++ } return n ? e / n : 0 }
  // what the stage track already takes off, per 10 ms (smoothed over 50 ms), and where the voice speaks
  const old = new Float64Array(nF), act = new Uint8Array(nF), vdb = new Float64Array(nF)
  for (let i = 0; i < nF; i++) { const eP = rms(p.x, ch, i, N), eS = rms(s.x, ch, i, N); old[i] = eP > 1e-7 ? Math.max(-24, Math.min(0, db(eS) - db(eP))) : (i ? old[i - 1] : 0); vdb[i] = db(rms(v.x, v.w.ch, i, v.w.frames)); act[i] = vdb[i] > -45 ? 1 : 0 }
  const oldS = old.map((_, i) => { let a = 0, n = 0; for (let k = Math.max(0, i - 2); k <= Math.min(nF - 1, i + 2); k++) { a += old[k]; n++ } return a / n })
  let last = -1e9
  for (let i = 0; i < nF; i++) { if (act[i]) { if (i - last <= 25) for (let k = last + 1; k < i; k++) act[k] = 1; last = i } }   // gaps under 250 ms are one line
  const tgt = new Float64Array(nF)
  for (let i = 0; i < nF; i++) { const t = i / 100; let on = 0; for (let k = i; k <= Math.min(nF - 1, i + 8); k++) on |= act[k]; if (on && t >= c.from_s - 0.08) tgt[i] = c.under_words_db; for (const [t0, t1, d] of c.windows ?? []) if (t >= t0 && t < t1) tgt[i] = Math.min(tgt[i], d) }
  // the extra on top of what is there, down within 80 ms, back within 250 ms, nothing on the last sample
  const ex = new Float64Array(nF), down = Math.abs(c.under_words_db) / 8, up = Math.abs(c.under_words_db) / 25
  for (let i = 0; i < nF; i++) { const want = Math.min(0, tgt[i] - oldS[i]), prev = i ? ex[i - 1] : 0; ex[i] = want < prev ? Math.max(want, prev - down) : Math.min(want, prev + up) }
  for (let i = 0; i < nF; i++) { const left = dur - (i + 0.5) / 100; if (left < 0.12) ex[i] *= Math.max(0, left - 0.01) / 0.11 }
  const out = new Int16Array(N * ch)
  for (let n = 0; n < N; n++) {
    const f = n / F - 0.5, i0 = Math.max(0, Math.min(nF - 1, Math.floor(f))), i1 = Math.min(nF - 1, i0 + 1), u = Math.max(0, Math.min(1, f - i0))
    const g = Math.pow(10, (ex[i0] + (ex[i1] - ex[i0]) * u) / 20)
    for (let k = 0; k < ch; k++) out[n * ch + k] = g === 1 ? s.x[n * ch + k] : Math.round(s.x[n * ch + k] * g)
  }
  const h = Buffer.alloc(44), nb = N * ch * 2
  h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + nb, 4); h.write('WAVEfmt ', 8, 'latin1'); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22)
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * ch * 2, 28); h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(nb, 40)
  const tmp = outFile + '.tmp' + process.pid; writeFileSync(tmp, Buffer.concat([h, Buffer.from(out.buffer)])); renameSync(tmp, outFile)
  // the proof in numbers: the music under the words from from_s on, before and after, against the voice there (dBFS RMS over the spoken 10 ms frames)
  let eB = 0, eA = 0, eV = 0, nW = 0, same = 0
  for (let i = Math.round(c.from_s * 100); i < nF; i++) if (vdb[i] > -45) { eB += rms(s.x, ch, i, N); eA += rms(out, ch, i, N); eV += rms(v.x, v.w.ch, i, v.w.frames); nW++ }
  const n0 = Math.max(0, Math.round((c.from_s - 0.1) * sr)) * ch; for (let k = 0; k < n0; k++) if (out[k] === s.x[k]) same++
  let lastDiff = 0; for (let k = (N - 1) * ch; k < N * ch; k++) lastDiff = Math.max(lastDiff, Math.abs(out[k] - s.x[k]))
  return { voiced_s_from: +(nW / 100).toFixed(2), music_dbfs_under_words_before: +db(eB / Math.max(1, nW)).toFixed(1), music_dbfs_under_words_after: +db(eA / Math.max(1, nW)).toFixed(1), voice_dbfs_there: +db(eV / Math.max(1, nW)).toFixed(1), identical_before_from_s: same === n0, last_sample_diff: lastDiff, lowest_extra_db: +Math.min(...ex).toFixed(1) }
}

/** one slug: returns what changed, or null */
export function syncSlug(slug: string): string | null {
  const src = path.join(RUNS, 'biz', slug, 'hero/audio/music/long')
  const dst = path.join(OUT, slug)
  const mj = path.join(src, 'music.json')
  const S = (f: string) => path.join(src, f)
  if (!existsSync(mj) || !existsSync(S('loop.wav')) || !stable(mj)) return null
  const m = JSON.parse(readFileSync(mj, 'utf8'))
  const names = ['a.wav', 'bridge.wav', 'loop.wav', 'end.wav'].filter((f) => existsSync(S(f)))
  // the music pulled down under the film's voice lines by the music agent (MUSIC.md, "Stage"): the same track, same grid
  const duckedName = ['track_stage_ducked.wav', String(m.files?.stage_track || ''), 'track-stage.wav'].find((f) => f && existsSync(S(f))) || null
  const hasTrack = existsSync(S('track.wav'))
  // the ending: end.wav, or the offered variant with the final hit nearest END_HIT_S
  let endName = existsSync(S('end.wav')) ? 'end.wav' : null
  let endHit = [m.end_final_hit_at_s, m.end_hit_in_end_wav_s, m.end_hit_at_s].map(Number).find((x) => Number.isFinite(x)) ?? 0
  const variants = (Array.isArray(m.end_variants) ? m.end_variants : []).filter((v: any) => v && typeof v.file === 'string' && Number.isFinite(Number(v.hit_at_s)) && existsSync(S(v.file)))
  if (variants.length) {
    const best = variants.slice().sort((x: any, y: any) => Math.abs(x.hit_at_s - END_HIT_S) - Math.abs(y.hit_at_s - END_HIT_S))[0]
    endName = best.file; endHit = Number(best.hit_at_s)
  }
  const hitName = ['end_hit.wav', String(m.files?.end_hit_only || '')].find((f) => f && existsSync(S(f))) || null
  const stageSrc = path.join(RUNS, 'biz', slug, 'final-16x9-stage.mp4')
  const hasStage = existsSync(stageSrc) && statSync(stageSrc).size > 100000
  const dc = duckCfg(slug), voiceSrc = dc ? path.join(RUNS, 'biz', slug, dc.voice) : ''
  const deep = !!dc && existsSync(voiceSrc) && !!duckedName && hasTrack
  const all = [...new Set([mj, ...names.map(S), ...(duckedName ? [S(duckedName)] : []), ...(hasTrack ? [S('track.wav')] : []), ...(endName ? [S(endName)] : []), ...(hitName ? [S(hitName)] : []), ...(hasStage ? [stageSrc] : []), ...(deep ? [voiceSrc] : [])])]
  if (all.some((f) => !stable(f))) return null
  const sig = all.map((f) => path.basename(f) + ':' + statSync(f).size + ':' + Math.round(statSync(f).mtimeMs)).join('|') + '|b' + BRIDGE_MAX_S + '|e' + END_HIT_S + (deep ? '|d' + JSON.stringify([dc!.from_s, dc!.under_words_db, dc!.windows ?? []]) : '')
  const outJson = path.join(dst, 'music.json')
  let prev: any = null
  try { prev = JSON.parse(readFileSync(outJson, 'utf8')) } catch { /* first time */ }
  if (prev?.source?.sig === sig) return null
  mkdirSync(dst, { recursive: true })
  const info: Record<string, ReturnType<typeof wavInfo>> = {}
  const files: Record<string, string | null> = { a: null, bridge: null, loop: null, end: null, end_hit: null }
  for (const f of names) {
    const k = f.replace('.wav', ''), from = S(f)
    info[k] = wavInfo(from)
    put(from, path.join(dst, f))
    files[k] = f + '?v=' + ver(from)
  }
  if (endName && endName !== 'end.wav') { info.end = wavInfo(S(endName)); put(S(endName), path.join(dst, endName)); files.end = endName + '?v=' + ver(S(endName)) }
  if (hitName) { put(S(hitName), path.join(dst, 'end_hit.wav')); files.end_hit = 'end_hit.wav?v=' + ver(S(hitName)) }
  // under the film the app plays the ducked first pass when there is one; a bridge longer than BRIDGE_MAX_S gives its first bars to part A
  let a_s = info.a?.seconds, bridge_s = info.bridge?.seconds ?? 0
  let aFrom = 'a.wav (plain, full level)'
  let duckNote: Record<string, unknown> | null = null
  const fullName = duckedName || (hasTrack ? 'track.wav' : null)
  if (fullName && info.a) {
    const d = wavInfo(S(fullName)), sr = d.sr, nA = info.a.frames, nB = info.bridge?.frames ?? 0
    const keep = nB > Math.round((BRIDGE_MAX_S + 0.01) * sr) ? Math.round(BRIDGE_MAX_S * sr) : nB
    if (sr === info.a.sr && d.frames >= nA + nB && (duckedName || keep !== nB)) {
      const split = nA + nB - keep, v = ver(S(fullName))
      cutWav(S(fullName), path.join(dst, 'a_stage.wav'), 0, split); files.a_plain = files.a; files.a = 'a_stage.wav?v=' + v
      if (keep) { cutWav(S(fullName), path.join(dst, 'bridge_stage.wav'), split, nA + nB); files.bridge = 'bridge_stage.wav?v=' + v }
      a_s = split / sr; bridge_s = keep / sr
      if (deep && duckedName) {
        const r = deepDuck(path.join(dst, 'a_stage.wav'), S('track.wav'), voiceSrc, path.join(dst, 'a_stage_deep.wav'), dc!)
        if (r) { files.a_stage = files.a; files.a = 'a_stage_deep.wav?v=' + Date.now().toString(36); duckNote = { ...r, file: 'a_stage_deep.wav', voice: voiceSrc, from_s: dc!.from_s, under_words_db: dc!.under_words_db, windows: dc!.windows ?? [], source: dc!.source ?? null, off: 'GL_DUCK=0 bun world/tools/music/sync.ts ' + slug + ', then reload' } }
      }
      aFrom = fullName + ' 0 to ' + (split / sr) + ' s' + (duckedName ? ' (the music pulled down under the voice lines)' : '') + (keep !== nB ? '; the track\'s bridge is ' + (nB / sr) + ' s, its first ' + ((nB - keep) / sr) + ' s are in part A here' : '') + ', written ' + new Date(statSync(S(fullName)).mtimeMs).toISOString()
    }
  }
  let stage: string | null = null
  if (hasStage) { put(stageSrc, path.join(dst, 'stage-16x9.mp4')); stage = 'stage-16x9.mp4?v=' + ver(stageSrc) }
  // the whole track beside the parts (director's layout, INTEGRATION.md 13:59 UTC); the app does not load it
  if (hasTrack) { put(S('track.wav'), path.join(dst, 'track.wav')); files.track = 'track.wav' }
  const bpm = num(m.bpm, m.tempo)
  const bar_s = num(m.bar_s, m.bar, bpm ? 240 / bpm : undefined)
  if (!bar_s) throw new Error(slug + ': music.json has neither bar_s nor bpm')
  // lengths: the files are the truth (the app cuts on these), music.json's numbers are kept beside them when they differ
  const out = {
    ...m,
    slug, bpm, bar_s,
    a_s, bridge_s, loop_s: info.loop.seconds, end_s: info.end?.seconds,
    end_final_hit_at_s: endHit,
    files, stage,
    gain_db: num(m.stage_gain_db) ?? (Number.isFinite(Number(m.gain_db)) ? Number(m.gain_db) : 0),
    exit_every_bars: num(m.exit_every_bars) ?? 1,
    standin: false,
    a_from: aFrom,
    end_from: endName,
    track_files: m.files,
    deep_duck: duckNote,
    track_source: m.source,
    source: { dir: src, stage: hasStage ? stageSrc : null, sig, stated: { a_s: m.a_s, bridge_s: m.bridge_s, loop_s: m.loop_s, end_s: m.end_s }, wav: Object.fromEntries(Object.entries(info).map(([k, v]) => [k, { sr: v.sr, ch: v.ch, bits: v.bits, frames: v.frames }])), track_mtime: new Date(statSync(mj).mtimeMs).toISOString(), stage_mtime: hasStage ? new Date(statSync(stageSrc).mtimeMs).toISOString() : null },
    synced_at: new Date().toISOString(),
  }
  const tmp = outJson + '.tmp' + process.pid; writeFileSync(tmp, JSON.stringify(out, null, 1) + '\n'); renameSync(tmp, outJson)
  const bars = out.loop_s / bar_s
  const ab = ((a_s ?? 0) + bridge_s) / bar_s
  const warn = [
    Math.abs(bars - Math.round(bars)) > 0.002 ? 'loop is ' + bars.toFixed(3) + ' bars (not whole)' : '',
    a_s != null && Math.abs(ab - Math.round(ab)) > 0.002 ? 'a+bridge does not end on a bar line' : '',
    bridge_s > BRIDGE_MAX_S + 0.01 ? 'bridge is ' + bridge_s + ' s and could not be shortened (no whole track beside the parts)' : '',
    !files.a ? 'no a.wav' : '', !files.end ? 'no end.wav' : '',
  ].filter(Boolean)
  return slug + ': track ' + [a_s, bridge_s, out.loop_s, out.end_s].map((x) => (x == null ? '-' : x.toFixed(2))).join(' / ') + ' s (a/bridge/loop/end), ' + (bpm ?? '?') + ' BPM, ending ' + endName + ' (hit at ' + endHit + ' s), part A from ' + (files.a_plain ? fullName : 'a.wav') + ', stage cut ' + (stage ? 'yes' : 'not yet') + (warn.length ? ' WARN ' + warn.join('; ') : '')
}

/** the test track: the finale's old world-music cut on its own markers, and a "stage cut" whose sound is that same music (so the check can measure film against track) */
async function standin() {
  const fin = JSON.parse(readFileSync(path.resolve(HERE, '../../public/data/finale/finale.json'), 'utf8'))
  const MEDIA = process.env.GL_WORLD_MEDIA || '/bulk3/runs/arctichack/world/media'
  const wav = path.join(MEDIA, String(fin.music.file).replace(/^.*\/media\//, ''))
  const w = wavInfo(wav), raw = readFileSync(wav)
  const dst = path.join(OUT, 'standin'); mkdirSync(dst, { recursive: true })
  const cut = (name: string, from: number, to: number) => {
    const f0 = Math.round(from * w.sr), f1 = Math.min(w.frames, Math.round(to * w.sr)), n = (f1 - f0) * w.align
    const h = Buffer.alloc(44)
    h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + n, 4); h.write('WAVEfmt ', 8, 'latin1'); h.writeUInt32LE(16, 16); h.writeUInt16LE(w.tag, 20); h.writeUInt16LE(w.ch, 22)
    h.writeUInt32LE(w.sr, 24); h.writeUInt32LE(w.sr * w.align, 28); h.writeUInt16LE(w.align, 32); h.writeUInt16LE(w.bits, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(n, 40)
    writeFileSync(path.join(dst, name), Buffer.concat([h, raw.subarray(w.dataAt + f0 * w.align, w.dataAt + f0 * w.align + n)]))
    return (f1 - f0) / w.sr
  }
  const m = fin.music, ls = m.loopStart, le = m.loopEnd
  const a_s = cut('a.wav', 0, ls), loop_s = cut('loop.wav', ls, le), end_s = cut('end.wav', le, w.seconds)
  // test film: the current hero's picture, its sound replaced by the same music the module plays (a, then the loop round and round)
  const film = path.join(MEDIA, String(fin.hero.filmSeek || fin.hero.film).replace(/^.*\/media\//, ''))
  const dur = Number(fin.hero.duration)
  cut('film-audio.tmp.wav', 0, Math.min(dur, le))
  const p = spawnSync('nice', ['-n', '10', 'ffmpeg', '-v', 'error', '-y', '-i', film, '-i', path.join(dst, 'film-audio.tmp.wav'), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', path.join(dst, 'stage-16x9.mp4')])
  if (p.status !== 0) throw new Error('ffmpeg: ' + String(p.stderr))
  rmSync(path.join(dst, 'film-audio.tmp.wav'), { force: true })
  const v = Date.now().toString(36)
  writeFileSync(path.join(dst, 'music.json'), JSON.stringify({ slug: 'standin', standin: true, bpm: m.bpm, bar_s: m.barS ?? 240 / m.bpm, a_s, bridge_s: 0, loop_s, end_s, files: { a: 'a.wav?v=' + v, bridge: null, loop: 'loop.wav?v=' + v, end: 'end.wav?v=' + v }, stage: 'stage-16x9.mp4?v=' + v, gain_db: 0, exit_every_bars: 1, source: { track: wav, film, note: 'TEST ONLY: the old world-music cut at its markers; stage.mp4 = ' + fin.hero.slug + ' picture with this music as its sound' }, synced_at: new Date().toISOString() }, null, 1) + '\n')
  log('standin: a ' + a_s + ' s, loop ' + loop_s + ' s, end ' + end_s.toFixed(2) + ' s, stage.mp4 from ' + fin.hero.slug)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureShared()
  if (args.includes('--standin')) await standin()
  else {
    const list = slugs.length ? slugs : ['swmsweets', 'store-driftaway']
    const every = Number(opt('--watch') || 0), until = opt('--until')
    const stopAt = until ? Date.parse(new Date().toISOString().slice(0, 11) + until + ':00Z') : 0
    for (;;) {
      for (const s of list) { try { const r = syncSlug(s); if (r) log('synced', r) } catch (e) { log('ERROR', s, String(e)) } }
      if (!every || (stopAt && Date.now() >= stopAt)) break
      await new Promise((ok) => setTimeout(ok, every * 1000))
    }
  }
}
