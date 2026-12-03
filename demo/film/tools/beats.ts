// Measures the audio the film is cut to. No model, plain signal maths, so it runs anywhere in a second.
//   bun demo/film/tools/beats.ts            -> RUNS/demo/music/bed.json {bpm, beat0, beats[], drop_s, rms[]} and RUNS/demo/sfx/peaks.json {id: peak_s}
// (The ads use the audio lane's All-In-One analysis; this film only needs the bed's grid and the drop.)
import fs from 'fs'
import { spawnSync } from 'child_process'
const RD = process.env.GL_DEMO_RUNS || '/bulk3/runs/arctichack/demo'
const SR = 11025
const pcm = (f: string) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 }); return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength >> 2) }

// sfx: where is the transient peak (seconds from file start)
const peaks: Record<string, { peak_s: number; dur: number }> = {}
for (const f of fs.readdirSync(RD + '/sfx').filter((x) => x.endsWith('.mp3'))) {
  const x = pcm(RD + '/sfx/' + f); let m = 0, mi = 0
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) { m = a; mi = i } }
  // first sample that reaches 60% of the peak = the audible attack
  let at = mi; for (let i = 0; i < mi; i++) if (Math.abs(x[i]) >= 0.6 * m) { at = i; break }
  peaks[f.replace('.mp3', '')] = { peak_s: +(at / SR).toFixed(3), dur: +(x.length / SR).toFixed(3) }
}
fs.writeFileSync(RD + '/sfx/peaks.json', JSON.stringify(peaks, null, 1))

const bedName = process.argv[2] || 'bed'
const x = pcm(RD + '/music/' + bedName + '.mp3')
const HOP = 128, FR = SR / HOP // ~86 frames/s
const n = Math.floor(x.length / HOP)
const en = new Float32Array(n)
for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < HOP; k++) { const v = x[i * HOP + k]; s += v * v } en[i] = Math.sqrt(s / HOP) }
const on = new Float32Array(n)
for (let i = 1; i < n; i++) on[i] = Math.max(0, Math.log(1e-4 + en[i]) - Math.log(1e-4 + en[i - 1]))
// tempo by autocorrelation of the onset envelope, 70..140 BPM
let best = 0, bestLag = 0
for (let bpm = 70; bpm <= 140; bpm += 0.25) { const lag = (60 / bpm) * FR; let s = 0; for (let i = 0; i + lag * 4 < n; i++) { const j = Math.round(i + lag), j2 = Math.round(i + 2 * lag), j4 = Math.round(i + 4 * lag); s += on[i] * (on[j] + 0.5 * on[j2] + 0.25 * on[j4]) } if (s > best) { best = s; bestLag = lag } }
const bpm = 60 / (bestLag / FR)
// phase: which offset makes the comb hit the most onset energy
let bp = 0, bpv = -1
for (let p = 0; p < bestLag; p++) { let s = 0; for (let t = p; t < n; t += bestLag) s += on[Math.round(t)] || 0; if (s > bpv) { bpv = s; bp = p } }
const beats: number[] = []; for (let t = bp; t < n; t += bestLag) beats.push(+(t / FR).toFixed(3))
// the drop: biggest jump in loudness (4 s after vs 4 s before), snapped to the nearest beat
const W = Math.round(4 * FR); let dv = -1, di = 0
const cs = new Float64Array(n + 1); for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + en[i]
for (let i = W; i + W < n; i++) { const d = (cs[i + W] - cs[i]) - (cs[i] - cs[i - W]); if (d > dv) { dv = d; di = i } }
const dropRaw = di / FR
const drop = beats.reduce((a, b) => (Math.abs(b - dropRaw) < Math.abs(a - dropRaw) ? b : a), beats[0])
// 0.5 s loudness curve for the waveform graphic and the ducking
const rms: number[] = []; const S = Math.round(0.5 * FR); for (let i = 0; i + S <= n; i += S) rms.push(+((cs[i + S] - cs[i]) / S).toFixed(4))
const out = { file: bedName + '.mp3', dur: +(x.length / SR).toFixed(2), bpm: +bpm.toFixed(2), beat_s: +(60 / bpm).toFixed(4), beat0: beats[0], drop_raw_s: +dropRaw.toFixed(2), drop_s: drop, beats, rms }
fs.writeFileSync(RD + '/music/' + bedName + '.json', JSON.stringify(out))
console.log(JSON.stringify({ ...out, beats: beats.length, rms: rms.map((v) => Math.round(v * 100)).join(' ') }), JSON.stringify(peaks))
