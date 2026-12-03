// Sound for the finale's world + orbit beats and the payment moment. Called by build.ts (makeSound); also runnable alone:
//   cd /home/ubuntu/work/arctichack/world && HEAVY_OK=1 nice -n 10 bun tools/finale/sound.ts [--bpm 120] [--key "A minor"] [--force]
// ElevenLabs Music (music_v2_5, composition plan) and Sound Effects through the audio lane's own client (audio/el.ts: the key stays inside
// `hsec exec`). Every take is cached by its request hash in RUNS/world/media/finale/audio/takes/, so a rerun costs no credits.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const REPO = '/home/ubuntu/work/arctichack'
const MEDIA = '/bulk3/runs/arctichack/world/media/finale/audio'
const URL0 = './media/finale/audio'
const TAKES = MEDIA + '/takes'
const HERE = REPO + '/world/tools/finale'
const SR = 48000
const el = await import(REPO + '/audio/el.ts')
const dsp = await import(REPO + '/audio/dsp.ts')
const an = await import(REPO + '/audio/analyze.ts')
const r3 = (x: number) => Math.round(x * 1000) / 1000
const r1 = (x: number) => Math.round(x * 10) / 10
const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)
const log = (...a: unknown[]) => console.log('[finale/sound]', ...a)
const dB = (x: number) => 20 * Math.log10(Math.max(x, 1e-9))

function rmsDb(x: Float32Array, hopS = 0.1, winS = 0.1) {
  const h = Math.round(hopS * SR), w = Math.round(winS * SR), out: number[] = []
  for (let i = 0; i + w <= x.length; i += h) { let s = 0; for (let k = i; k < i + w; k++) s += x[k] * x[k]; out.push(10 * Math.log10(s / w + 1e-12)) }
  return out
}
const meanDb = (e: number[], a: number, b: number, hop = 0.1) => { const s = e.slice(Math.max(0, Math.round(a / hop)), Math.max(0, Math.round(b / hop))); if (!s.length) return -120; return 10 * Math.log10(s.reduce((p, v) => p + 10 ** (v / 10), 0) / s.length) }
function onePoleLP(x: Float32Array, hz: number) { const a = Math.exp(-2 * Math.PI * hz / SR), y = new Float32Array(x.length); let p = 0; for (let i = 0; i < x.length; i++) { p = (1 - a) * x[i] + a * p; y[i] = p } return y }
const lp = (x: Float32Array, hz: number) => onePoleLP(onePoleLP(x, hz), hz)
const hp = (x: Float32Array, hz: number) => { const l = lp(x, hz), y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] - l[i]; return y }
function sliceSt(st: [Float32Array, Float32Array], from: number, n: number, fadeIn = 0, fadeOut = 0): [Float32Array, Float32Array] {
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)]
  for (let c = 0; c < 2; c++) { for (let i = 0; i < n; i++) { const k = from + i; out[c][i] = k >= 0 && k < st[c].length ? st[c][k] : 0 }
    for (let i = 0; i < fadeIn && i < n; i++) out[c][i] *= i / fadeIn
    for (let i = 0; i < fadeOut && i < n; i++) out[c][n - 1 - i] *= Math.sin((Math.PI / 2) * (i / fadeOut)) ** 2 }
  return out
}
function ffNorm(inWav: string, outWav: string, gainDb: number, limit = true) {
  // static gain, then a true-peak-safe limiter with its delay compensated (latency=1), so no marker moves
  const af = 'volume=' + gainDb.toFixed(2) + 'dB' + (limit ? ',alimiter=limit=0.82:attack=2:release=80:level=false:latency=1' : '')
  const r = spawnSync('nice', ['-n', '10', 'ffmpeg', '-v', 'error', '-y', '-threads', '2', '-i', inWav, '-af', af, '-ar', '48000', '-c:a', 'pcm_s16le', outWav], { stdio: ['ignore', 'ignore', 'pipe'] })
  if (r.status !== 0) throw new Error('ffmpeg norm: ' + String(r.stderr).slice(-300))
}
async function normalize(src: string, dst: string, targetLufs: number | null, tpMax = -1.0) {
  const m0 = await dsp.loudness(src)
  let gain = targetLufs == null ? tpMax - 0.3 - m0.true_peak_db : targetLufs - m0.lufs
  for (let i = 0; i < 4; i++) {
    ffNorm(src, dst, gain, targetLufs != null)
    const m = await dsp.loudness(dst)
    if (m.true_peak_db <= tpMax + 0.05 && (targetLufs == null || Math.abs(m.lufs - targetLufs) <= 0.3)) return m
    if (m.true_peak_db > tpMax + 0.05) gain -= m.true_peak_db - tpMax + 0.1; else gain += targetLufs! - m.lufs
  }
  return await dsp.loudness(dst)
}
// first attack: the first 5 ms window within 24 dB of the loudest 5 ms window of the first 3 s, walked back to where it rises out of the floor
function firstAttack(x: Float32Array) {
  const w = Math.round(0.005 * SR), e: number[] = []
  for (let i = 0; i + w <= Math.min(x.length, 3 * SR); i += w) { let m = 0; for (let k = i; k < i + w; k++) m = Math.max(m, Math.abs(x[k])); e.push(dB(m)) }
  const top = Math.max(...e); let k = e.findIndex((v) => v > top - 6); while (k > 0 && e[k - 1] > top - 40 && e[k - 1] < e[k]) k--
  return { at: k * w, topDb: top, preDb: k > 0 ? Math.max(...e.slice(Math.max(0, k - 40), k)) : -120 }
}

// ---------------- music ----------------
export async function makeMusic(o: { bpm: number; key: string; force?: boolean; takes?: number }) {
  mkdirSync(TAKES, { recursive: true })
  const bpm = o.bpm, bar = 240 / bpm, ms = (s: number) => Math.round(s * 1000)
  const even = (s: number) => Math.max(2, 2 * Math.round(s / bar / 2))
  const driveBars = even(15), spaceBars = even(15), resolveS = 10
  const style = ['cinematic electronic', 'modern, confident and warm', bpm + ' BPM', o.key, 'instrumental', 'wide stereo', 'big clean modern production', 'deep sub bass', 'no vocals']
  const neg = ['vocals', 'singing', 'spoken word', 'choir words', 'lo-fi', 'jazz', 'rock guitar solo', 'cheesy']
  const chunks = [
    { text: '[Impact and drive] {Beat one is a massive impact: kick, sub boom, crash and a big chord stab at once, no intro. Then punchy drums, pulsing bass, bright arpeggio, rising}', duration_ms: ms(driveBars * bar), positive_styles: [...style, 'starts on a big hit with no intro', 'driving pulse', 'rising energy', 'arpeggiated synth'], negative_styles: [...neg, 'quiet intro', 'fade in', 'slow build at the start'] },
    { text: '[Space] {Drums drop out on the downbeat. Weightless: wide airy pads, slow shimmering arpeggio, held sub, long reverb, Earth from orbit. Even bar to bar, no build}', duration_ms: ms(spaceBars * bar), positive_styles: [...style, 'spacious ambient pads', 'no drums', 'weightless', 'steady and even', 'shimmering arpeggio'], negative_styles: [...neg, 'drums', 'build-up', 'riser'] },
    { text: '[Resolve] {One bar of swelling pads and a reverse cymbal, then one big final tonic chord hit with a sub boom on the downbeat, held, ringing out four seconds, then silence}', duration_ms: ms(resolveS), positive_styles: [...style, 'final held chord', 'resolved ending', 'swell that lands', 'long ring-out'], negative_styles: [...neg, 'drums', 'abrupt stop', 'fade out early'] },
  ]
  const body = { model_id: 'music_v2_5', composition_plan: { chunks } }
  const planned = { hit: 0, spaceStart: driveBars * bar, resolveAt: (driveBars + spaceBars) * bar + bar, length: driveBars * bar + spaceBars * bar + resolveS }
  const n = o.takes ?? 3
  const takes = await Promise.all(Array.from({ length: n }, async (_, v) => {
    const key = sha(JSON.stringify(body) + '#' + v), raw = TAKES + '/music-' + key + '.pcm', wav = TAKES + '/music-' + key + '.wav'
    if (!existsSync(wav) || o.force) {
      log('music take', v + 1, 'generating', key); const t0 = Date.now()
      const r = await el.elMusic(body, raw)
      const st = await dsp.decode(raw, SR, true); dsp.writeWav(wav, st); spawnSync('rm', ['-f', raw])
      writeFileSync(wav.replace(/\.wav$/, '.json'), JSON.stringify({ body, song_id: r.song_id, generate_s: (Date.now() - t0) / 1000, at: new Date().toISOString() }))
    }
    return { key, wav, meta: JSON.parse(readFileSync(wav.replace(/\.wav$/, '.json'), 'utf8')) }
  }))
  // earlier takes for the same tempo and key (an older prompt) compete too: nothing paid for is thrown away
  for (const f of readdirSync(TAKES).filter((f) => /^music-[0-9a-f]+\.json$/.test(f))) {
    const meta = JSON.parse(readFileSync(TAKES + '/' + f, 'utf8')), k = f.slice(6, -5), styles = JSON.stringify(meta.body?.composition_plan?.chunks?.[0]?.positive_styles || [])
    if (takes.some((t) => t.key === k) || !styles.includes('"' + bpm + ' BPM"') || !styles.includes('"' + o.key + '"') || !existsSync(TAKES + '/music-' + k + '.wav')) continue
    takes.push({ key: k, wav: TAKES + '/music-' + k + '.wav', meta })
  }
  const graded = [] as any[]
  for (const t of takes) {
    const st = await dsp.decode(t.wav), x = dsp.mono(st)
    // trim so the first attack sits at 0.000 s
    const a = firstAttack(x), cut = a.at
    const trimmed = sliceSt(st, cut, st[0].length - cut, 0, 0)
    const tw = TAKES + '/trim-' + t.key + '.wav'; dsp.writeWav(tw, trimmed)
    const m = await an.analyze(tw, { fast: true, hintBpm: bpm })
    const xm = dsp.mono(trimmed), e = rmsDb(xm), dur = xm.length / SR
    // the hit at 0 is beat one: when the tracker hears the asked tempo (within 1.5 %), the bar lines are the even grid from 0 (the fast tracker
    // anchors its phase on a 'drop' it finds, which in this track is the hit into the space section, not a bar line)
    const anchored = Math.abs(m.bpm / bpm - 1) < 0.015
    const barM = anchored ? bar : 240 / m.bpm
    const dbs: number[] = anchored ? Array.from({ length: Math.floor(dur / barM) + 1 }, (_, i) => i * barM) : m.downbeats.length ? m.downbeats : []
    // spaceStart: the downbeat between 12 and 22 s where the energy falls most (2 s before against 4 s after)
    const cand = (lo: number, hi: number) => dbs.filter((d: number) => d >= lo && d <= hi)
    const fall = (d: number) => meanDb(e, d - 2, d) - meanDb(e, d + 0.2, d + 4)
    const sc = cand(planned.spaceStart - 4, planned.spaceStart + 6); const spaceStart = sc.length ? sc.reduce((b: number, d: number) => (fall(d) > fall(b) ? d : b)) : planned.spaceStart
    // the end: the last moment within 45 dB of the loudest second
    const top = Math.max(...e); let endI = e.length - 1; while (endI > 0 && e[endI] < top - 45) endI--
    const audibleEnd = Math.min(dur, (endI + 1) * 0.1)
    // resolveAt: the downbeat after the space section where the final chord lands (largest rise: 1.5 s after against 2 s before)
    const rise = (d: number) => meanDb(e, d, d + 1.5) - meanDb(e, d - 2, d)
    const rc = cand(spaceStart + 4 * barM, Math.min(audibleEnd - 2, planned.resolveAt + 8)); const resolveAt = rc.length ? rc.reduce((b: number, d: number) => (rise(d) > rise(b) ? d : b)) : Math.min(audibleEnd - 4, planned.resolveAt)
    // the loop: whole bars inside the space section, one bar in, ending one bar before the swell into the resolve, an even number of bars
    const loopStart = dbs.find((d: number) => d >= spaceStart + barM - 0.05) ?? spaceStart
    const ends = dbs.filter((d: number) => d > loopStart + 2 * barM - 0.05 && d <= resolveAt - barM + 0.05)
    let loopEnd = ends.length ? ends[ends.length - 1] : resolveAt - barM
    const bars = Math.round((loopEnd - loopStart) / barM); if (bars % 2 === 1 && bars > 2) loopEnd = loopStart + (bars - 1) * barM
    const loopFlat = (() => { const s = e.slice(Math.round(loopStart / 0.1), Math.round(loopEnd / 0.1)); const mu = s.reduce((p, v) => p + v, 0) / s.length; return Math.sqrt(s.reduce((p, v) => p + (v - mu) ** 2, 0) / s.length) })()
    const seamDb = Math.abs(meanDb(e, loopEnd - 0.5, loopEnd) - meanDb(e, loopStart - 0.5, loopStart))
    const hitDb = (() => { let mx = 0; for (let i = 0; i < Math.round(0.06 * SR); i++) mx = Math.max(mx, Math.abs(xm[i])); return dB(mx) })() - (10 * Math.log10(e.slice(6, 20).reduce((p, v) => p + 10 ** (v / 10), 0) / 14) + 3)
    const g = { hitCrestDb: r1(hitDb), bpm: Math.round(m.bpm * 100) / 100, driveDb: r1(meanDb(e, 0.5, spaceStart)), spaceDb: r1(meanDb(e, loopStart, loopEnd)), fallDb: r1(fall(spaceStart)), riseDb: r1(rise(resolveAt)), loopFlatDb: r1(loopFlat), seamDb: r1(seamDb), audibleEnd: r3(audibleEnd), tailS: r3(audibleEnd - resolveAt) }
    const score = Math.max(-6, Math.min(g.hitCrestDb, 12)) + Math.min(g.fallDb, 12) + Math.min(g.riseDb, 10) - 2 * g.loopFlatDb - g.seamDb - 30 * Math.abs(g.bpm / bpm - 1) - (g.tailS < 3 ? 5 : 0) - (bars < 2 ? 10 : 0)
    graded.push({ ...t, trimmedWav: tw, cutS: r3(cut / SR), analysis: m, anchored, grid: dbs, markers: { hit: 0, spaceStart: r3(spaceStart), loopStart: r3(loopStart), loopEnd: r3(loopEnd), resolveAt: r3(resolveAt), end: r3(Math.min(dur, audibleEnd + 0.4)) }, loopBars: Math.round((loopEnd - loopStart) / barM), grade: g, score: Math.round(score * 100) / 100 })
    log('take', t.key, JSON.stringify(g), 'score', graded[graded.length - 1].score)
  }
  graded.sort((p, q) => q.score - p.score)
  const best = graded[0]
  // the drive should carry the world beat's pull-back and rise (about 14 to 16 s). The model writes 8-bar phrases, so at slow tempi the drive
  // runs long: take out whole bars inside it, where the bar after the cut has the harmony of the bar it replaces (per-bar chroma, bars.py),
  // keeping the first bar (the hit) and the last bar of the drive (the fill into the space).
  let splice: any = null
  {
    const barS = 240 / best.grade.bpm, sBar = Math.round(best.markers.spaceStart / barS), k = Math.round((best.markers.spaceStart - 15) / barS)
    if (best.anchored && k >= 1 && sBar - k >= 3) {
      const r = spawnSync('nice', ['-n', '10', 'python3', '-I', HERE + '/bars.py', best.trimmedWav, String(barS)], { stdio: ['ignore', 'pipe', 'pipe'] })
      const bj = JSON.parse(String(r.stdout)), sim = bj.sim as number[][]
      let a = -1, sv = -1; for (let i = 1; i + k <= sBar - 1; i++) { const v = sim[i][i + k]; if (v > sv) { sv = v; a = i } }
      if (a > 0 && sv >= 0.85) {
        const st0 = await dsp.decode(best.trimmedWav), cutA = Math.round(a * barS * SR), cutB = Math.round((a + k) * barS * SR), xf = Math.round(0.012 * SR), pre = Math.round(0.004 * SR)
        const len = st0[0].length - (cutB - cutA), out: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)]
        for (let c = 0; c < 2; c++) {
          out[c].set(st0[c].subarray(0, cutA - pre)); out[c].set(st0[c].subarray(cutB - pre), cutA - pre)
          // equal-power crossfade just before the downbeat: the old bar's tail fades out under the new bar's first transient
          for (let i = 0; i < xf; i++) { const g = i / xf, j = cutA - pre - xf + i; out[c][j] = st0[c][j] * Math.cos(g * Math.PI / 2) + st0[c][cutB - pre - xf + i] * Math.sin(g * Math.PI / 2) }
        }
        const sw = TAKES + '/splice-' + best.key + '.wav'; dsp.writeWav(sw, out)
        const d = k * barS; splice = { removedBars: [a, a + k - 1], removedS: [r3(a * barS), r3((a + k) * barS)], similarity: sv, note: 'bars ' + a + ' to ' + (a + k - 1) + ' of the drive taken out; bar ' + (a + k) + ' now follows bar ' + (a - 1) + ' (chroma similarity of bar ' + a + ' and bar ' + (a + k) + ': ' + sv + '), 12 ms equal-power crossfade 4 ms before the downbeat' }
        best.trimmedWav = sw
        for (const key of ['spaceStart', 'loopStart', 'loopEnd', 'resolveAt', 'end'] as const) best.markers[key] = r3(best.markers[key] - d)
        best.grid = best.grid.map((x: number) => (x >= (a + k) * barS - 0.01 ? r3(x - d) : x)).filter((x: number, i: number, arr: number[]) => i === 0 || x > arr[i - 1] + 0.01)
        log('spliced', splice.note)
      } else log('no splice: best bar match', sv)
    }
  }
  // the loop seam, baked into the one file: the first 0.6 s after loopStart is crossfaded (equal power) with the 0.6 s that follows loopEnd,
  // so the jump loopEnd -> loopStart continues exactly what would have played; a first pass through loopStart hears that blend of pads
  let seam: any = null
  {
    const st0 = await dsp.decode(best.trimmedWav), a = Math.round(best.markers.loopStart * SR), b = Math.round(best.markers.loopEnd * SR), xf = Math.round(0.6 * SR)
    if (b + xf < st0[0].length && b - a > 2 * xf) {
      for (let c = 0; c < 2; c++) for (let i = 0; i < xf; i++) { const g = i / xf; st0[c][a + i] = st0[c][a + i] * Math.sin(g * Math.PI / 2) + st0[c][b + i] * Math.cos(g * Math.PI / 2) }
      const sw = TAKES + '/seam-' + best.key + '.wav'; dsp.writeWav(sw, st0); best.trimmedWav = sw
      const barS = 240 / best.grade.bpm, r = spawnSync('nice', ['-n', '10', 'python3', '-I', HERE + '/bars.py', sw, String(barS)], { stdio: ['ignore', 'pipe', 'pipe'] })
      let simSeam: number | null = null; try { const bj = JSON.parse(String(r.stdout)); simSeam = bj.sim[Math.round(best.markers.loopStart / barS)][Math.round(best.markers.loopEnd / barS)] } catch {}
      seam = { crossfadeS: 0.6, kind: 'equal power, baked into the file at loopStart', barChromaSimilarity: simSeam }
    }
  }
  // final file: trimmed to the end marker with a short fade, then -14 LUFS, true peak <= -1 dBTP
  const st = await dsp.decode(best.trimmedWav), endN = Math.round(best.markers.end * SR)
  const cutW = TAKES + '/final-pre-' + best.key + '.wav'; dsp.writeWav(cutW, sliceSt(st, 0, endN, 0, Math.round(0.4 * SR)))
  const out = MEDIA + '/world-music.wav'
  const loud = await normalize(cutW, out, -14, -1)
  // check the hit still sits on 0 after the limiter
  const chk = firstAttack(dsp.mono(await dsp.decode(out)))
  spawnSync('nice', ['-n', '10', 'ffmpeg', '-v', 'error', '-y', '-threads', '2', '-i', out, '-c:a', 'aac', '-b:a', '256k', MEDIA + '/world-music.m4a'])
  return { file: URL0 + '/world-music.wav', fileM4a: URL0 + '/world-music.m4a', ...best.markers, bpm: best.grade.bpm, barS: r3(240 / best.grade.bpm), key: o.key, loopBars: best.loopBars,
    lufs: loud.lufs, truePeakDb: loud.true_peak_db, lra: loud.lra, hitCheckS: r3(chk.at / SR), downbeats: best.grid.filter((b: number) => b <= best.markers.end).map(r3), beats: best.anchored ? Array.from({ length: Math.floor(best.markers.end / (60 / bpm)) + 1 }, (_, i) => r3(i * 60 / bpm)) : best.analysis.beats.filter((b: number) => b <= best.markers.end).map(r3), gridSource: best.anchored ? 'even grid from the hit at 0 (tracker measured ' + best.grade.bpm + ' BPM)' : 'audio/analyze.ts fast-grid',
    grade: best.grade, splice, seam, takes: graded.map((t) => ({ key: t.key, score: t.score, grade: t.grade, markers: t.markers })),
    howToPlay: 'Start at 0 exactly on the cut from the film (the hit is the first sample). Let it run; past loopEnd jump back to loopStart while the presenter talks (both are bar lines, ' + best.loopBars + ' bars apart); to finish, let it play on past loopEnd: the resolve lands at resolveAt and the file ends at end. WAV for sample-exact markers (the m4a has encoder delay).',
    provenance: { provider: 'ElevenLabs Music (music_v2_5, composition plan) via audio/el.ts', song_id: best.meta.song_id, request: best.meta.body, take: best.wav, trimmedFrontS: best.cutS, analysis: best.analysis.analyzer + ' (audio/analyze.ts fast): ' + best.analysis.analyzer_note, loudness: 'static gain + alimiter (latency compensated), measured with ffmpeg ebur128' } }
}

// ---------------- payment sound ----------------
export async function makeSfx(o: { force?: boolean; takes?: number; from?: number }) {
  mkdirSync(TAKES, { recursive: true })
  const body = { text: 'A deep cinematic sub-bass impact, one massive low boom, followed immediately by a bright rising shimmer: glittering high chimes and airy sparkling synth swelling upward like light bursting out of the ground, clean and triumphant. No coins, no cash register, no voice.', duration_seconds: 3.5, prompt_influence: 0.55 }
  const n = o.takes ?? 3
  const takes = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const v = i + (o.from ?? 0), key = sha(JSON.stringify(body) + '#' + v), raw = TAKES + '/sfx-' + key + '.pcm', wav = TAKES + '/sfx-' + key + '.wav'
    if (!existsSync(wav) || o.force) { log('sfx take', v + 1, 'generating', key); await el.elSfx(body, raw); const st = await dsp.decode(raw, SR, true); dsp.writeWav(wav, st); spawnSync('rm', ['-f', raw]) }
    return { key, wav }
  }))
  for (const f of readdirSync(TAKES).filter((f) => /^sfx-[0-9a-f]{16}\.wav$/.test(f))) { const k = f.slice(4, -4); if (!takes.some((t) => t.key === k)) takes.push({ key: k, wav: TAKES + '/' + f }) }
  const graded = [] as any[]
  for (const t of takes) {
    const st = await dsp.decode(t.wav), x = dsp.mono(st)
    let pk = 0; for (let i = 0; i < Math.min(x.length, SR * 1.2); i++) if (Math.abs(x[i]) > Math.abs(x[pk])) pk = i
    const sub = lp(x, 90), hi = hp(x, 4000)
    const rms = (y: Float32Array, a: number, b: number) => { a = Math.max(0, Math.round(a * SR)); b = Math.min(y.length, Math.round(b * SR)); let s = 0; for (let i = a; i < b; i++) s += y[i] * y[i]; return Math.sqrt(s / Math.max(1, b - a)) }
    const p = pk / SR
    const subShare = dB(rms(sub, p, p + 0.4) / (rms(x, p, p + 0.4) + 1e-9))
    const hiEarly = rms(hi, p + 0.05, p + 0.5), hiLate = rms(hi, p + 0.5, p + 1.6)
    const shimmerDb = dB(rms(hi, p + 0.2, p + 2.0) / (rms(x, p + 0.2, p + 2.0) + 1e-9)), riseDb = dB(hiLate / (hiEarly + 1e-9))
    const pre = dB(rms(x, Math.max(0, p - 0.3), Math.max(0.001, p - 0.01)) / (rms(x, p, p + 0.05) + 1e-9))
    const score = Math.max(-20, subShare) + 0.5 * Math.max(-30, shimmerDb) + Math.min(6, riseDb) - Math.max(0, pre + 20) * 0.5 - (p > 0.15 ? 10 : 0)
    graded.push({ ...t, peakS: r3(p), subShareDb: r1(subShare), shimmerDb: r1(shimmerDb), shimmerRiseDb: r1(riseDb), preDb: r1(pre), score: Math.round(score * 100) / 100 })
  }
  graded.sort((p, q) => q.score - p.score)
  for (const g of graded) log('sfx', g.key, 'peak', g.peakS, 'sub', g.subShareDb, 'shimmer', g.shimmerDb, 'rise', g.shimmerRiseDb, 'pre', g.preDb, 'score', g.score)
  const best = graded[0], st = await dsp.decode(best.wav)
  const from = Math.round((best.peakS - 0.05) * SR), len = Math.round(3.0 * SR)
  const pre = TAKES + '/sfx-pre-' + best.key + '.wav'; dsp.writeWav(pre, sliceSt(st, from, len, from > 0 ? Math.round(0.004 * SR) : 0, Math.round(0.6 * SR)))
  const out = MEDIA + '/pay.wav'
  const loud = await normalize(pre, out, null, -1)
  // where the peak landed in the final file
  const y = dsp.mono(await dsp.decode(out)); let pk = 0; for (let i = 0; i < Math.min(y.length, SR); i++) if (Math.abs(y[i]) > Math.abs(y[pk])) pk = i
  return { file: URL0 + '/pay.wav', peakAt: r3(pk / SR), duration: 3, lufs: loud.lufs, truePeakDb: loud.true_peak_db, grade: { subShareDb: best.subShareDb, shimmerDb: best.shimmerDb, shimmerRiseDb: best.shimmerRiseDb },
    takes: graded.map((g) => ({ key: g.key, score: g.score, peakS: g.peakS, subShareDb: g.subShareDb, shimmerDb: g.shimmerDb, shimmerRiseDb: g.shimmerRiseDb })),
    howToPlay: 'Start it ' + r3(pk / SR) + ' s before the payment moment so its peak lands on it. Normalised to a true peak of -1 dBTP (a 3 s hit has no meaningful integrated loudness against -14 LUFS music; play it at unity over the ducked film).',
    provenance: { provider: 'ElevenLabs Sound Effects via audio/el.ts', request: body, take: best.wav } }
}

function heroKey(stem: string): string | null {
  const r = spawnSync('nice', ['-n', '10', 'python3', '-I', HERE + '/key.py', stem], { stdio: ['ignore', 'pipe', 'pipe'] })
  try { return JSON.parse(String(r.stdout)).key } catch { return null }
}

export async function makeSound(o: { bpm: number; heroSlug: string; heroLufs: number; heroStem: string; force?: boolean; redo?: 'music' | 'sfx'; musicTakes?: number; sfxTakes?: number; sfxFrom?: number }) {
  const prev = (() => { try { return JSON.parse(readFileSync(MEDIA + '/sound.json', 'utf8')) } catch { return null } })()
  const key = heroKey(o.heroStem) || 'A minor'
  const want = { bpm: Math.round(o.bpm), key, v: 5 }
  if (!o.force && prev && prev.want?.bpm === want.bpm && prev.want?.key === want.key && prev.want?.v === want.v && existsSync(MEDIA + '/world-music.wav') && existsSync(MEDIA + '/pay.wav')) { log('sound up to date', JSON.stringify(want)); return prev }
  log('making sound for', o.heroSlug, JSON.stringify(want))
  const [music, sfx] = await Promise.all([makeMusic({ bpm: want.bpm, key, force: o.force && o.redo !== 'sfx', takes: o.musicTakes }), makeSfx({ force: o.force && o.redo !== 'music', takes: o.sfxTakes, from: o.sfxFrom })])
  const res = { want, heroSlug: o.heroSlug, music: { ...music, followsHero: o.heroSlug + ': ' + want.bpm + ' BPM, ' + key + ' (key measured on the hero music with world/tools/finale/key.py, Krumhansl-Schmuckler)', heroFilmLufs: o.heroLufs }, sfx, at: new Date().toISOString() }
  writeFileSync(MEDIA + '/sound.json.tmp', JSON.stringify(res, null, 1)); renameSync(MEDIA + '/sound.json.tmp', MEDIA + '/sound.json')
  return res
}

if ((import.meta as any).main) {
  const a = process.argv.slice(2), opt = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined }
  const res = await makeSound({ bpm: +(opt('--bpm') || 120), heroSlug: opt('--slug') || 'manual', heroLufs: NaN, heroStem: opt('--stem') || '', force: a.includes('--force'), redo: opt('--redo') as any, musicTakes: opt('--music-takes') ? +opt('--music-takes')! : undefined, sfxTakes: opt('--sfx-takes') ? +opt('--sfx-takes')! : undefined, sfxFrom: opt('--sfx-from') ? +opt('--sfx-from')! : undefined })
  console.log(JSON.stringify({ music: { ...res.music, beats: undefined, downbeats: undefined }, sfx: res.sfx }, null, 1))
}
