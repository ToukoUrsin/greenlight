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
  const all = [...new Set([mj, ...names.map(S), ...(duckedName ? [S(duckedName)] : []), ...(hasTrack ? [S('track.wav')] : []), ...(endName ? [S(endName)] : []), ...(hitName ? [S(hitName)] : []), ...(hasStage ? [stageSrc] : [])])]
  if (all.some((f) => !stable(f))) return null
  const sig = all.map((f) => path.basename(f) + ':' + statSync(f).size + ':' + Math.round(statSync(f).mtimeMs)).join('|') + '|b' + BRIDGE_MAX_S + '|e' + END_HIT_S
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
  const fullName = duckedName || (hasTrack ? 'track.wav' : null)
  if (fullName && info.a) {
    const d = wavInfo(S(fullName)), sr = d.sr, nA = info.a.frames, nB = info.bridge?.frames ?? 0
    const keep = nB > Math.round((BRIDGE_MAX_S + 0.01) * sr) ? Math.round(BRIDGE_MAX_S * sr) : nB
    if (sr === info.a.sr && d.frames >= nA + nB && (duckedName || keep !== nB)) {
      const split = nA + nB - keep, v = ver(S(fullName))
      cutWav(S(fullName), path.join(dst, 'a_stage.wav'), 0, split); files.a_plain = files.a; files.a = 'a_stage.wav?v=' + v
      if (keep) { cutWav(S(fullName), path.join(dst, 'bridge_stage.wav'), split, nA + nB); files.bridge = 'bridge_stage.wav?v=' + v }
      a_s = split / sr; bridge_s = keep / sr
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
