// STAND-IN sound only, used until the audio lane's score/mix is there (status/audio.md). Everything here is synthesised from
// arithmetic at run time: no samples, no licences. The beat grid is exact by construction (beat i is at i * 60 / bpm).
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SR = 44100;
export interface Mood { name: string; bpm: number; root: number; prog: number[][]; swing?: number; bright: number; kick: number; keys: string[] }
// prog: one chord per bar, as semitone offsets from root (midi)
export const MOODS: Mood[] = [
  { name: 'warm', bpm: 96, root: 50, prog: [[0, 4, 7, 11], [5, 9, 12, 16], [-3, 0, 4, 7], [-5, -1, 2, 7]], bright: 0.5, kick: 0.8, keys: ['warm', 'cozy', 'coffee', 'bakery', 'craft', 'soft', 'gentle'] },
  { name: 'calm', bpm: 84, root: 48, prog: [[0, 7, 14, 16], [-4, 3, 10, 12], [-7, 0, 7, 9], [-2, 5, 12, 14]], bright: 0.35, kick: 0.5, keys: ['calm', 'slow', 'sauna', 'spa', 'skincare', 'ambient', 'minimal', 'quiet'] },
  { name: 'bright', bpm: 112, root: 52, prog: [[0, 4, 7, 12], [-5, -1, 2, 7], [-3, 0, 4, 9], [5, 9, 12, 16]], bright: 0.8, kick: 0.9, keys: ['bright', 'happy', 'upbeat', 'fresh', 'florist', 'sunny', 'light'] },
  { name: 'playful', bpm: 104, root: 55, prog: [[0, 4, 7, 9], [2, 5, 9, 12], [-3, 0, 4, 7], [-5, -1, 2, 5]], swing: 0.12, bright: 0.7, kick: 0.85, keys: ['playful', 'fun', 'quirky', 'bouncy', 'kids'] },
  { name: 'elegant', bpm: 90, root: 45, prog: [[0, 3, 7, 10], [-4, 0, 3, 7], [-7, -4, 0, 3], [-2, 2, 5, 9]], bright: 0.4, kick: 0.6, keys: ['elegant', 'luxury', 'refined', 'ceramics', 'jewel', 'classy', 'cinematic'] },
  { name: 'bold', bpm: 124, root: 43, prog: [[0, 7, 12, 15], [0, 7, 12, 15], [-4, 3, 8, 12], [-2, 5, 10, 14]], bright: 0.75, kick: 1, keys: ['bold', 'energetic', 'punchy', 'brewery', 'bike', 'sport', 'drive', 'hard'] },
  { name: 'tech', bpm: 128, root: 45, prog: [[0, 7, 10, 14], [-4, 3, 7, 10], [-7, 0, 3, 7], [-2, 5, 9, 12]], bright: 0.9, kick: 1, keys: ['tech', 'launch', 'electronic', 'synth', 'future', 'startup', 'digital'] },
  { name: 'drive', bpm: 118, root: 47, prog: [[0, 3, 7, 10], [5, 8, 12, 15], [-2, 2, 5, 9], [-4, 0, 3, 7]], bright: 0.65, kick: 0.95, keys: ['driving', 'confident', 'modern', 'urban', 'street'] },
];
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };

export function synthTrack(m: Mood, seconds: number, dropBeat = 8): Float32Array[] {
  const n = Math.ceil(seconds * SR); const L = new Float32Array(n), Rr = new Float32Array(n);
  const beat = 60 / m.bpm; const beats = Math.ceil(seconds / beat) + 1;
  const add = (t0: number, len: number, fn: (t: number, i: number) => number, pan = 0) => {
    const a = Math.max(0, Math.floor(t0 * SR)), b = Math.min(n, Math.floor((t0 + len) * SR));
    for (let i = a; i < b; i++) { const v = fn((i - a) / SR, i); L[i] += v * (1 - Math.max(0, pan)); Rr[i] += v * (1 + Math.min(0, pan)); }
  };
  for (let bi = 0; bi < beats; bi++) {
    const t = bi * beat; const bar = Math.floor(bi / 4); const chord = m.prog[bar % m.prog.length]; const after = bi >= dropBeat;
    // pad: one soft chord per bar
    if (bi % 4 === 0) for (const [k, off] of chord.entries()) { const f = hz(m.root + 12 + off); add(t, beat * 4.05, (x) => { const env = Math.min(1, x / 0.35) * Math.min(1, (beat * 4.05 - x) / 0.5); return 0.045 * env * (Math.sin(2 * Math.PI * f * x) + 0.35 * Math.sin(2 * Math.PI * f * 2.003 * x) * m.bright); }, (k - 1.5) * 0.3); }
    // pluck arpeggio on eighths
    for (let e = 0; e < 2; e++) { const sw = e === 1 ? (m.swing ?? 0) * beat : 0; const note = chord[(bi * 2 + e) % chord.length] + 24; const f = hz(m.root + note); add(t + e * beat / 2 + sw, 0.32, (x) => 0.07 * (after ? 1 : 0.6) * Math.exp(-x * 11) * (Math.sin(2 * Math.PI * f * x) + 0.5 * m.bright * Math.sin(2 * Math.PI * f * 2 * x) * Math.exp(-x * 20)), e ? 0.35 : -0.35); }
    // hats: soft before the drop, on every eighth after
    for (let e = 0; e < 2; e++) { if (!after && e === 0) continue; const sw = e === 1 ? (m.swing ?? 0) * beat : 0; let lp = 0; add(t + e * beat / 2 + sw, 0.06, (x) => { const w = rnd(); const hp = w - lp; lp = w * 0.6 + lp * 0.4; return (after ? 0.05 : 0.03) * m.bright * hp * Math.exp(-x * 70); }, 0.15); }
    if (after) {
      // kick on every beat, bass on the root, a soft clap on 2 and 4
      add(t, 0.3, (x) => 0.55 * m.kick * Math.exp(-x * 9) * Math.sin(2 * Math.PI * (46 * x + (95 / 28) * (1 - Math.exp(-x * 28)))));
      const bf = hz(m.root - 12 + chord[0]); add(t + beat / 2, beat * 0.45, (x) => 0.2 * Math.min(1, x / 0.01) * Math.exp(-x * 5) * Math.tanh(1.6 * Math.sin(2 * Math.PI * bf * x)));
      if (bi % 4 === 1 || bi % 4 === 3) { let lp = 0; add(t, 0.16, (x) => { lp = lp * 0.55 + rnd() * 0.45; return 0.12 * lp * Math.exp(-x * 30); }); }
    } else if (bi === dropBeat - 1) {
      // riser into the drop
      let lp = 0; add(t, beat, (x) => { lp = lp * 0.7 + rnd() * 0.3; return 0.1 * Math.pow(x / beat, 2) * (rnd() - lp); });
    }
  }
  return [L, Rr];
}
export function sfx(kind: 'whoosh' | 'hit' | 'tick'): { data: Float32Array; peak: number } {
  // peak = seconds from the start of the effect to its transient, so the mixer can put the peak exactly on the cut
  if (kind === 'whoosh') { const len = 0.42, pk = 0.3; const d = new Float32Array(Math.ceil(len * SR)); let lp = 0; for (let i = 0; i < d.length; i++) { const x = i / SR; const env = x < pk ? Math.pow(x / pk, 2.2) : Math.exp(-(x - pk) * 26); const k = 0.04 + 0.5 * Math.min(1, x / pk); lp += k * (rnd() - lp); d[i] = 0.34 * env * lp; } return { data: d, peak: pk }; }
  if (kind === 'hit') { const len = 0.5; const d = new Float32Array(Math.ceil(len * SR)); for (let i = 0; i < d.length; i++) { const x = i / SR; d[i] = 0.5 * Math.exp(-x * 10) * Math.sin(2 * Math.PI * (40 * x + (70 / 22) * (1 - Math.exp(-x * 22)))) + 0.1 * Math.exp(-x * 120) * rnd(); } return { data: d, peak: 0.004 }; }
  const len = 0.05; const d = new Float32Array(Math.ceil(len * SR)); for (let i = 0; i < d.length; i++) { const x = i / SR; d[i] = 0.1 * Math.exp(-x * 160) * Math.sin(2 * Math.PI * 2100 * x); } return { data: d, peak: 0.001 };
}
export function writeWav(path: string, ch: Float32Array[]) {
  const n = ch[0].length; const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  let peak = 0; for (const c of ch) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(c[i])); const g = peak > 0.89 ? 0.89 / peak : 1;
  for (let i = 0; i < n; i++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[0][i] * g)) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[1][i] * g)) * 32767), 46 + i * 4); }
  writeFileSync(path, buf);
}
export function pickMood(text: string): Mood { const s = (text || '').toLowerCase(); let best = MOODS[0], score = 0; for (const m of MOODS) { const sc = m.keys.filter((k) => s.includes(k)).length + (s.includes(m.name) ? 2 : 0); if (sc > score) { best = m; score = sc; } } return best; }

// The cache the brief asks for: RUNS/prod/editor/music/<mood>.wav + index.json (bpm, beat times, drop).
export function ensureMusicCache(dir: string, seconds = 24) {
  mkdirSync(dir, { recursive: true }); const idxPath = join(dir, 'index.json');
  if (existsSync(idxPath)) return JSON.parse(readFileSync(idxPath, 'utf8'));
  const idx = MOODS.map((m) => { seed = 7; const file = join(dir, m.name + '.wav'); writeWav(file, synthTrack(m, seconds)); const beat = 60 / m.bpm; return { mood: m.name, file, bpm: m.bpm, offset_s: 0, beats: Array.from({ length: Math.floor(seconds / beat) }, (_, i) => +(i * beat).toFixed(4)), drop_s: +(8 * beat).toFixed(4), seconds, licence: 'synthesised by editor/lib/synth.ts (stand-in, no third-party audio)', keys: m.keys }; });
  writeFileSync(idxPath, JSON.stringify(idx, null, 1)); return idx;
}
// Stand-in mix: music + a whoosh into every cut (peak on the cut), a low hit on the drop and the end card, ticks on type hits.
export function standinMix(out: string, mood: Mood | null, seconds: number, cuts: { t: number; kind: string }[]) {
  // mood null = effects stem only (the music then comes from the audio lane's music.wav)
  seed = 7; const n = Math.ceil(seconds * SR); const [L, Rr] = mood ? synthTrack(mood, seconds + 0.5) : [new Float32Array(n + SR), new Float32Array(n + SR)];
  const put = (e: { data: Float32Array; peak: number }, t: number, g: number) => { const a = Math.round((t - e.peak) * SR); for (let i = 0; i < e.data.length; i++) { const j = a + i; if (j >= 0 && j < n) { L[j] += e.data[i] * g; Rr[j] += e.data[i] * g; } } };
  const W = sfx('whoosh'), H = sfx('hit'), T = sfx('tick');
  for (const c of cuts) { if (c.kind === 'cut') put(W, c.t, 0.8); else if (c.kind === 'drop' || c.kind === 'end_card') { put(W, c.t, 1); put(H, c.t, 0.9); } else if (c.kind === 'type_hit') put(T, c.t, 0.9); }
  const fade = mood ? Math.round(0.9 * SR) : 0; for (let i = 0; i < fade; i++) { const g = i / fade; L[n - 1 - i] *= g; Rr[n - 1 - i] *= g; }
  writeWav(out, [L.subarray(0, n), Rr.subarray(0, n)]);
}
