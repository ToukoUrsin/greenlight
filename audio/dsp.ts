// Signal tools for the audio lane: WAV in and out, envelopes, spectral flux, peak finding, a beat tracker and a drop detector.
// Pure TypeScript (ffmpeg only decodes), so it runs on the box without Python.
import { writeFileSync } from "node:fs";
import { SR, sh } from "./paths.ts";

export type Stereo = [Float32Array, Float32Array];

const FF = (process.env.GL_FFMPEG || "ffmpeg").split(" ");   // GL_FFMPEG="REPO/studio/tools/ffgate.sh ffmpeg": decodes and the loudness meter go to the farm (unset: as before)
export async function decode(path: string, sr = SR, rawS16Stereo = false): Promise<Stereo> {
  const args = rawS16Stereo ? ["-f", "s16le", "-ar", String(sr), "-ac", "2"] : [];
  const p = Bun.spawn([...FF, "-v", "error", ...args, "-i", path, "-f", "f32le", "-ac", "2", "-ar", String(sr), "pipe:1"], { stdout: "pipe", stderr: "pipe" });
  const buf = await new Response(p.stdout).arrayBuffer();
  if ((await p.exited) !== 0 || buf.byteLength < 8) throw new Error(`decode failed: ${path} ${await new Response(p.stderr).text()}`);
  const f = new Float32Array(buf, 0, Math.floor(buf.byteLength / 4));
  const n = f.length >> 1, L = new Float32Array(n), Rr = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; Rr[i] = f[2 * i + 1]; }
  return [L, Rr];
}

export function writeWav(path: string, ch: Stereo, sr = SR) {
  const n = ch[0].length, data = Buffer.alloc(44 + n * 4);
  data.write("RIFF", 0); data.writeUInt32LE(36 + n * 4, 4); data.write("WAVEfmt ", 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22);
  data.writeUInt32LE(sr, 24); data.writeUInt32LE(sr * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write("data", 36); data.writeUInt32LE(n * 4, 40);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) {
    const v = Math.max(-1, Math.min(1, ch[c][i]));
    data.writeInt16LE(Math.round(v * 32767), o); o += 2;
  }
  writeFileSync(path, data);
}

export const mono = (s: Stereo) => { const m = new Float32Array(s[0].length); for (let i = 0; i < m.length; i++) m[i] = 0.5 * (s[0][i] + s[1][i]); return m; };
export const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));
export const fromDb = (d: number) => 10 ** (d / 20);

// ---- FFT (radix 2, in place) ----
const tables = new Map<number, { cos: Float32Array; sin: Float32Array; rev: Uint32Array; win: Float32Array }>();
function table(n: number) {
  let t = tables.get(n); if (t) return t;
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint32Array(n), win = new Float32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
  for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  t = { cos, sin, rev, win }; tables.set(n, t); return t;
}
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length, { cos, sin, rev } = table(n);
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
      const a = i + j, b = a + half, tr = re[b] * cos[k] + im[b] * sin[k], ti = im[b] * cos[k] - re[b] * sin[k];
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}

/** Log-magnitude spectral flux (half-wave rectified) and band energies per frame. Frame i is centred on sample i*hop. */
export function spectral(x: Float32Array, sr: number, n = 2048, hop = 480, lowHz = 150) {
  const frames = Math.floor(x.length / hop) + 1, { win } = table(n);
  const flux = new Float32Array(frames), fluxLow = new Float32Array(frames), eLow = new Float32Array(frames), eFull = new Float32Array(frames);
  const re = new Float32Array(n), im = new Float32Array(n), bins = n / 2, prev = new Float32Array(bins), lowBin = Math.max(2, Math.round((lowHz * n) / sr));
  for (let f = 0; f < frames; f++) {
    const c = f * hop - n / 2;
    for (let i = 0; i < n; i++) { const k = c + i; re[i] = k >= 0 && k < x.length ? x[k] * win[i] : 0; im[i] = 0; }
    fft(re, im);
    let s = 0, sl = 0, el = 0, ef = 0;
    for (let b = 1; b < bins; b++) {
      const p = re[b] * re[b] + im[b] * im[b], m = Math.log1p(100 * Math.sqrt(p)), d = m - prev[b];
      if (d > 0) { s += d; if (b <= lowBin) sl += d; }
      prev[b] = m; ef += p; if (b <= lowBin) el += p;
    }
    flux[f] = s; fluxLow[f] = sl; eLow[f] = el; eFull[f] = ef;
  }
  return { flux, fluxLow, eLow, eFull, fps: sr / hop };
}

/** Amplitude envelope: RMS over a sliding window of winMs, one value per sample (centred). */
export function rmsEnv(x: Float32Array, sr: number, winMs: number): Float32Array {
  const w = Math.max(1, Math.round((winMs / 1000) * sr)), h = w >> 1, out = new Float32Array(x.length), cs = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) cs[i + 1] = cs[i] + x[i] * x[i];
  for (let i = 0; i < x.length; i++) { const a = Math.max(0, i - h), b = Math.min(x.length, i + h + 1); out[i] = Math.sqrt((cs[b] - cs[a]) / (b - a)); }
  return out;
}
export function argmax(a: ArrayLike<number>, from = 0, to = a.length) { let m = -Infinity, k = from; for (let i = Math.max(0, from); i < Math.min(a.length, to); i++) if (a[i] > m) { m = a[i]; k = i; } return k; }

export type PeakMode = "transient" | "swell" | "end";
export interface PeakInfo { mode: PeakMode; peak_ms: number; onset_ms: number; end_ms: number; duration_ms: number; attack_ms: number; peak_dbfs: number; crest_db: number; confidence: number }

/**
 * Where an effect has to sit on a cut.
 * transient: the hardest hit = the amplitude-envelope peak (1 ms RMS) of the attack that follows the strongest energy rise (onset strength).
 * swell (whoosh, shimmer): the maximum of the 40 ms loudness envelope, the moment the whoosh passes.
 * end (riser, reverse): the point where the sound cuts off after its climax (last time the 20 ms envelope is within 6 dB of its maximum).
 */
export function findPeak(x: Float32Array, sr: number, mode: PeakMode): PeakInfo {
  const ms = (i: number) => (i / sr) * 1000;
  const fast = rmsEnv(x, sr, 1), mid = rmsEnv(x, sr, 20), slow = rmsEnv(x, sr, 40);
  const gmax = fast[argmax(fast)] || 1e-9, floor = gmax * fromDb(-40);
  let on = 0; while (on < x.length && mid[on] < floor) on++;
  let end = x.length - 1; while (end > 0 && mid[end] < floor) end--;
  let pk = 0, conf = 1;
  if (mode === "transient") {
    // onset strength: rise of the 5 ms log envelope over 8 ms; take the strongest rise, then the envelope peak within 30 ms after it
    const e5 = rmsEnv(x, sr, 5), lag = Math.round(0.008 * sr), win = Math.round(0.03 * sr);
    let best = -Infinity, bi = 0, second = -Infinity;
    for (let i = 0; i < x.length; i += 8) {
      const rise = (e5[i] - (i >= lag ? e5[i - lag] : 0)) * Math.sqrt(e5[i] / gmax + 1e-6);   // weight by level so the loudest hit wins over a quiet click; silence is assumed before the file starts
      if (rise > best) { if (Math.abs(i - bi) > win) second = best; best = rise; bi = i; } else if (rise > second && Math.abs(i - bi) > win) second = rise;
    }
    pk = argmax(fast, bi - lag, bi + win);
    // a low thud holds its level for many cycles and its highest cycle can come 20 to 30 ms after the hit (measured: the soft hit's maximum sat 26 ms after its start, on a flat top).
    // The hit is the FIRST crest of the attack: the first moment the envelope is within 3 dB of that maximum.
    { const top = fast[pk] * fromDb(-3); let k = Math.max(0, bi - lag); while (k < pk && fast[k] < top) k++; let c = k; while (c + 1 <= pk && fast[c + 1] >= fast[c]) c++; pk = c; }
    conf = best > 0 ? Math.min(1, 1 - Math.max(0, second) / best + 0.5) : 0;
  } else if (mode === "swell") {
    pk = argmax(slow);
  } else {
    const m = mid[argmax(mid)], thr = m * fromDb(-6);
    pk = x.length - 1; while (pk > 0 && mid[pk] < thr) pk--;
  }
  let rmsAll = 0; for (let i = on; i <= end; i++) rmsAll += x[i] * x[i]; rmsAll = Math.sqrt(rmsAll / Math.max(1, end - on + 1));
  let ap = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > ap) ap = v; }
  return { mode, peak_ms: +ms(pk).toFixed(2), onset_ms: +ms(on).toFixed(2), end_ms: +ms(end).toFixed(2), duration_ms: +ms(x.length).toFixed(1), attack_ms: +(ms(pk) - ms(on)).toFixed(2), peak_dbfs: +db(ap).toFixed(2), crest_db: +(db(ap) - db(rmsAll)).toFixed(1), confidence: +conf.toFixed(2) };
}

// ---- beats (fallback tracker, also the cross-check for All-In-One) ----
export function trackBeats(flux: Float32Array, fps: number, hintBpm?: number) {
  const n = flux.length, o = new Float32Array(n);
  // normalise: subtract local mean (0.5 s), divide by std
  const w = Math.round(0.5 * fps); let sd = 0;
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - w); j < Math.min(n, i + w); j++) { s += flux[j]; c++; } o[i] = Math.max(0, flux[i] - s / c); sd += o[i] * o[i]; }
  sd = Math.sqrt(sd / n) || 1; for (let i = 0; i < n; i++) o[i] /= sd;
  // tempo: autocorrelation with a log-normal prior
  const centre = hintBpm || 118, minLag = Math.round((60 / 200) * fps), maxLag = Math.round((60 / 60) * fps);
  const ac = new Float32Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) { let s = 0; for (let i = lag; i < n; i++) s += o[i] * o[i - lag]; ac[lag] = s / (n - lag); }
  let bl = minLag, bs = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag, pr = Math.exp(-0.5 * (Math.log2(bpm / centre) / (hintBpm ? 0.35 : 0.9)) ** 2);
    const half = lag * 2 <= n ? 0 : 0; void half;
    const s = (ac[lag] + 0.5 * (ac[Math.min(maxLag + 1, Math.round(lag * 2))] || 0)) * pr;
    if (s > bs) { bs = s; bl = lag; }
  }
  const y0 = ac[bl - 1], y1 = ac[bl], y2 = ac[bl + 1], den = y0 - 2 * y1 + y2, period = bl + (den ? (0.5 * (y0 - y2)) / den : 0);
  // dynamic programming (Ellis 2007)
  const tight = 100, score = new Float32Array(n), back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    let best = 0, bi = -1;
    for (let p = Math.max(0, Math.round(t - 2 * period)); p <= t - Math.round(period / 2); p++) {
      const s = score[p] - tight * Math.log((t - p) / period) ** 2;
      if (bi < 0 || s > best) { best = s; bi = p; }
    }
    score[t] = o[t] + (bi >= 0 ? Math.max(best, -1e3) * 1 : 0) * (bi >= 0 ? 1 : 0); back[t] = bi;
    if (bi >= 0 && best < -50) { score[t] = o[t]; back[t] = -1; }
  }
  let t = argmax(score, Math.max(0, n - Math.round(period)), n);
  const beats: number[] = [];
  while (t >= 0) { beats.push(t / fps); t = back[t]; }
  beats.reverse();
  return { bpm: (60 * fps) / period, beats, onset: o };
}

/** Refine times to the nearest local maximum of an onset curve within ±tolS. */
export function snapToOnset(times: number[], onset: Float32Array, fps: number, tolS = 0.04): number[] {
  return times.map((t) => { const c = Math.round(t * fps), r = Math.round(tolS * fps); const k = argmax(onset, c - r, c + r + 1); return onset[k] > 0 ? k / fps : t; });
}

/** Phase of the bar (4/4): the beat class with the most low-band onset energy. */
export function pickDownbeats(beats: number[], fluxLow: Float32Array, fps: number, prefer?: number): number[] {
  let bp = 0, bs = -Infinity;
  for (let p = 0; p < 4; p++) {
    let s = 0, c = 0;
    for (let i = p; i < beats.length; i += 4) { const k = Math.round(beats[i] * fps); s += Math.max(fluxLow[k] || 0, fluxLow[k - 1] || 0, fluxLow[k + 1] || 0); c++; }
    s = c ? s / c : 0;
    if (prefer !== undefined && beats.some((b, i) => i % 4 === p && Math.abs(b - prefer) < 0.06)) s *= 1.5;
    if (s > bs) { bs = s; bp = p; }
  }
  return beats.filter((_, i) => i % 4 === bp);
}

/** The drop: the beat where low-band and full-band energy step up the most (2 s after against 2 s before), between 20 % and 70 % of the track. */
export function findDrop(eLow: Float32Array, eFull: Float32Array, fluxLow: Float32Array, fps: number, beats: number[], downbeats: number[], duration: number, expect?: number, pickupWithin?: number) {
  // Levels are medians of the frame energies, not means: a drop is a level that STAYS up. A mean lets one loud pickup note decide
  // (measured: a kick 130 ms before the beat pulled the drop a whole beat early, and a fill half a beat before pulled it half a second early).
  const L = (e: Float32Array, a: number, b: number) => { const i0 = Math.max(0, Math.round(a * fps)), i1 = Math.min(e.length, Math.round(b * fps)); if (i1 <= i0) return -120; const v = Array.from(e.subarray(i0, i1)).sort((p, q) => p - q); return 10 * Math.log10(v[v.length >> 1] + 1e-12); };
  // context: 2 s after against 2 s before. local: the 0.4 s right after against the 0.4 s right before, so the beat where the band really enters wins over the pickup before it
  const ctx = (t: number) => { const w = Math.min(2, t, duration - t); return (L(eLow, t - 0.02, t + w) - L(eLow, t - w, t - 0.03)) + 0.5 * (L(eFull, t - 0.02, t + w) - L(eFull, t - w, t - 0.03)); };
  const loc = (t: number) => (L(eLow, t - 0.02, t + 0.4) - L(eLow, t - 0.44, t - 0.03)) + 0.5 * (L(eFull, t - 0.02, t + 0.4) - L(eFull, t - 0.44, t - 0.03));
  const jump = (t: number) => 0.5 * ctx(t) + 0.5 * loc(t);
  const inRange = (t: number) => t > 0.2 * duration && t < 0.72 * duration;
  const sc = (t: number) => jump(t) - (expect !== undefined ? 0.5 * Math.abs(t - expect) : 0);
  const cand = beats.filter(inRange).map((t) => ({ t, s: sc(t), jump: jump(t), down: downbeats.some((d) => Math.abs(d - t) < 0.05) }));
  if (!cand.length) return { drop_s: expect ?? duration * 0.4, jump_db: 0, on_downbeat: false, source: "planned" as const, candidates: [] };
  cand.sort((a, b) => b.s - a.s);
  let best = cand[0];
  const bd = cand.find((c) => c.down);
  if (bd && bd.s >= best.s - 1.5) best = bd;
  // fast mode passes onsets as candidates too, so a pickup or fill just before the drop can win. When a later candidate within pickupWithin seconds is followed by a level
  // clearly above the stretch between the two (3 dB, low band plus half the full band, medians), the first was the pickup and the later one is the drop.
  if (pickupWithin) for (let pass = 0; pass < 3; pass++) {
    const Lc = (a: number, b: number) => L(eLow, a, b) + 0.5 * L(eFull, a, b);
    const later = cand.filter((c) => c.t > best.t + 0.06 && c.t - best.t <= pickupWithin).map((c) => ({ c, up: Lc(c.t - 0.01, c.t + 0.3) - Lc(best.t - 0.01, c.t - 0.02) })).filter((x) => x.up >= 3).sort((p, q) => q.up - p.up)[0];
    if (!later) break; best = later.c;
  }
  // refine to the transient right at the beat. Callers pass the FULL-band flux here: measured on nine tracks the full-band onset sits within 5 ms (median) of the beat,
  // while the low band alone builds up 5 to 35 ms later and would put the cut a frame late
  const c = Math.round(best.t * fps), r = Math.round(0.045 * fps), k = argmax(fluxLow, c - r, c + r + 1);
  const med = [...fluxLow].sort((a, b) => a - b)[Math.floor(fluxLow.length * 0.9)];
  const refined = fluxLow[k] > 1.5 * med ? k / fps : best.t;
  // how big the drop is. The median view is blind to a sparse pulse (hits less than half of the time: a calm track with one sub hit per beat measured 7 dB
  // while its hits stand 37 dB over the intro), so the size is also read at the 80th percentile, 2 s after against 2 s before, and the larger figure is reported.
  // The beat is still chosen by the medians: the 80th percentile cannot tell the drop from the beats just before it.
  const Q = (e: Float32Array, a: number, b: number) => { const i0 = Math.max(0, Math.round(a * fps)), i1 = Math.min(e.length, Math.round(b * fps)); if (i1 <= i0) return -120; const v = Array.from(e.subarray(i0, i1)).sort((p, q) => p - q); return 10 * Math.log10(v[Math.min(v.length - 1, Math.floor(v.length * 0.8))] + 1e-12); };
  const w8 = Math.min(2, best.t, duration - best.t), pulse = (Q(eLow, best.t - 0.02, best.t + w8) - Q(eLow, best.t - w8, best.t - 0.03)) + 0.5 * (Q(eFull, best.t - 0.02, best.t + w8) - Q(eFull, best.t - w8, best.t - 0.03));
  return { drop_s: refined, beat_s: best.t, jump_db: +Math.max(best.jump, pulse).toFixed(1), step_median_db: +best.jump.toFixed(1), step_p80_db: +pulse.toFixed(1), on_downbeat: best.down, source: "energy-step" as const, candidates: cand.slice(0, 4).map((c) => ({ t: +c.t.toFixed(3), jump_db: +c.jump.toFixed(1), downbeat: c.down })) };
}

export function energyCurve(x: Float32Array, sr: number, hopS = 0.05): number[] {
  const h = Math.round(hopS * sr), out: number[] = []; let mx = 1e-9;
  for (let i = 0; i < x.length; i += h) { let s = 0; const e = Math.min(x.length, i + h); for (let j = i; j < e; j++) s += x[j] * x[j]; const v = Math.sqrt(s / (e - i)); out.push(v); if (v > mx) mx = v; }
  return out.map((v) => +(v / mx).toFixed(3));
}

/** Integrated loudness and true peak, measured by ffmpeg ebur128. */
export async function loudness(path: string): Promise<{ lufs: number; true_peak_db: number; lra: number }> {
  const r = await sh([...FF, "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const tail = r.err.slice(r.err.lastIndexOf("Summary:"));
  const g = (re: RegExp) => parseFloat((tail.match(re) || [])[1] ?? "NaN");
  return { lufs: g(/I:\s*(-?[\d.]+) LUFS/), lra: g(/LRA:\s*(-?[\d.]+) LU/), true_peak_db: g(/Peak:\s*(-?[\d.]+) dBFS/) };
}
