#!/usr/bin/env bun
// Greenlight studio: sound tools for the film agent. The audio lane's CLI (audio/cli.ts, All-In-One) wins when status/audio.md says it works;
// this file is the stand-in so a film never waits for another lane.
//   hsec exec --only ELEVENLABS_API_KEY -- bun studio/tools/audio.ts music --prompt "..." --seconds 19 --out music.mp3
//   hsec exec --only ELEVENLABS_API_KEY -- bun studio/tools/audio.ts sfx --prompt "short deep cinematic impact" --seconds 1.5 --out hit.mp3
//   bun studio/tools/audio.ts beats music.mp3 [--out beats.json]     tempo, beats, downbeats, energy sections, the drop (signal analysis, not All-In-One)
//   bun studio/tools/audio.ts peak hit.mp3                            where the loudest transient sits (seconds) so it can be put exactly on a cut
//   bun studio/tools/audio.ts loud final.mp4                          integrated loudness and true peak
import { writeFileSync } from 'node:fs';
import { elFetch } from '../../audio/elgate.ts';
const [cmd, ...rest] = process.argv.slice(2);
const flag = (n: string, d?: string) => { const i = rest.indexOf('--' + n); return i >= 0 ? rest[i + 1] : d; };
const pos = rest.filter((a, i) => !a.startsWith('--') && !(rest[i - 1] || '').startsWith('--'));

async function pcm(file: string, sr = 22050, filter?: string): Promise<Float32Array> {
  const a = ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(sr), ...(filter ? ['-af', filter] : []), '-f', 'f32le', '-'];
  const p = Bun.spawn(['ffmpeg', ...a], { stdout: 'pipe', stderr: 'inherit' });
  const buf = await new Response(p.stdout).arrayBuffer();
  return new Float32Array(buf.slice(0, buf.byteLength - (buf.byteLength % 4)));
}
function envelope(x: Float32Array, hop: number, win: number) { const n = Math.max(0, Math.floor((x.length - win) / hop)); const e = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; const o = i * hop; for (let j = 0; j < win; j++) s += x[o + j] * x[o + j]; e[i] = Math.sqrt(s / win); } return e; }

async function el(path: string, body: unknown, out: string) {
  const key = process.env.ELEVENLABS_API_KEY; if (!key) throw new Error('run under: hsec exec --only ELEVENLABS_API_KEY -- ...');
  // elFetch: waits for one of the machine's 5 ElevenLabs slots (audio/elgate.sh) and goes again after a 429, so a busy account never fails the call
  const r = await elFetch('https://api.elevenlabs.io' + path, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('ElevenLabs ' + r.status + ': ' + (await r.text()).slice(0, 400));
  const b = new Uint8Array(await r.arrayBuffer()); writeFileSync(out, b); return b.length;
}

if (cmd === 'music') {
  const out = flag('out', 'music.mp3')!; const seconds = Number(flag('seconds', '19')); const prompt = flag('prompt')!;
  const t0 = Date.now();
  let bytes: number;
  try { bytes = await el('/v1/music?output_format=mp3_44100_192', { prompt, music_length_ms: Math.round(seconds * 1000), force_instrumental: true }, out); }
  catch (e: any) { if (!/4(00|22)/.test(e.message)) throw e; bytes = await el('/v1/music?output_format=mp3_44100_128', { prompt: prompt + ' Instrumental only, no vocals.', music_length_ms: Math.round(seconds * 1000) }, out); }
  console.log(JSON.stringify({ ok: true, out, bytes, seconds_requested: seconds, took_s: (Date.now() - t0) / 1000, source: 'elevenlabs-music' }));
} else if (cmd === 'sfx') {
  const out = flag('out', 'sfx.mp3')!; const seconds = Number(flag('seconds', '1.5'));
  const bytes = await el('/v1/sound-generation?output_format=mp3_44100_192', { text: flag('prompt')!, duration_seconds: seconds, prompt_influence: Number(flag('influence', '0.5')) }, out);
  console.log(JSON.stringify({ ok: true, out, bytes, source: 'elevenlabs-sfx' }));
} else if (cmd === 'peak') {
  const sr = 48000; const x = await pcm(pos[0], sr); let m = 0, at = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > m) { m = v; at = i; } }
  // onset of the transient: first sample before the peak that is under 20 % of it, searching back at most 80 ms
  let on = at; for (let i = at; i > Math.max(0, at - sr * 0.08); i--) { if (Math.abs(x[i]) < m * 0.2) { on = i; break; } }
  console.log(JSON.stringify({ file: pos[0], peak_s: +(at / sr).toFixed(4), onset_s: +(on / sr).toFixed(4), peak_amp: +m.toFixed(3), duration_s: +(x.length / sr).toFixed(3), hint: 'start the effect at (cut_time - peak_s) so the peak sits on the cut' }));
} else if (cmd === 'loud') {
  const p = Bun.spawn(['ffmpeg', '-hide_banner', '-nostats', '-i', pos[0], '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { stderr: 'pipe', stdout: 'ignore' });
  const t = await new Response(p.stderr).text(); const j = t.slice(t.lastIndexOf('{')); console.log(j.trim());
} else if (cmd === 'beats') {
  const file = pos[0]; const sr = 22050, hop = 256, win = 1024; const dt = hop / sr;
  const [full, low] = await Promise.all([pcm(file, sr), pcm(file, sr, 'lowpass=f=160')]);
  const ef = envelope(full, hop, win), elow = envelope(low, hop, win); const n = ef.length; const dur = full.length / sr;
  // onset strength: positive change of log energy, full band plus low band (kick)
  const on = new Float32Array(n); for (let i = 1; i < n; i++) on[i] = Math.max(0, Math.log(1e-4 + ef[i]) - Math.log(1e-4 + ef[i - 1])) + 1.5 * Math.max(0, Math.log(1e-4 + elow[i]) - Math.log(1e-4 + elow[i - 1]));
  const mean = on.reduce((a, b) => a + b, 0) / n; for (let i = 0; i < n; i++) on[i] = Math.max(0, on[i] - mean);
  // tempo by autocorrelation over 70..180 BPM, mild preference for 100..140
  let best = { bpm: 120, score: -1 };
  for (let bpm = 70; bpm <= 180; bpm += 0.25) { const lag = 60 / bpm / dt; let s = 0, c = 0; for (let i = 0; i + lag * 2 < n; i++) { const j = i + lag; const j0 = Math.floor(j), f = j - j0; const k = i + lag * 2; const k0 = Math.floor(k), g = k - k0; s += on[i] * ((1 - f) * on[j0] + f * on[j0 + 1]) + 0.5 * on[i] * ((1 - g) * on[k0] + g * on[k0 + 1]); c++; } const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.6, 2)); const sc = (s / c) * prior; if (sc > best.score) best = { bpm, score: sc }; }
  const period = 60 / best.bpm;
  // phase: the offset whose beat comb collects the most onset energy
  let bph = 0, bsc = -1; for (let ph = 0; ph < period; ph += dt) { let s = 0; for (let t = ph; t < dur; t += period) { const i = Math.round(t / dt); for (let d = -1; d <= 1; d++) s += on[i + d] || 0; } if (s > bsc) { bsc = s; bph = ph; } }
  // refine each beat to the nearest local onset maximum within 45 ms, so cuts sit on the real transient
  const beats: number[] = []; for (let t = bph; t < dur - 0.05; t += period) { const i0 = Math.round(t / dt); let bi = i0, bv = -1; const r = Math.round(0.045 / dt); for (let i = Math.max(1, i0 - r); i <= Math.min(n - 1, i0 + r); i++) if (on[i] > bv) { bv = on[i]; bi = i; } beats.push(+((bv > mean * 2 ? bi * dt : t) + win / sr / 2 - dt).toFixed(3)); }
  // downbeat: which of the 4 phases carries the most low-band onset energy
  const lowOn = (t: number) => { const i = Math.round(t / dt); let s = 0; for (let d = -2; d <= 2; d++) s += Math.max(0, (elow[i + d] || 0) - (elow[i + d - 3] || 0)); return s; };
  let dph = 0, dsc = -1; for (let k = 0; k < 4; k++) { let s = 0; for (let b = k; b < beats.length; b += 4) s += lowOn(beats[b]); if (s > dsc) { dsc = s; dph = k; } }
  const downbeats = beats.filter((_, i) => i % 4 === dph);
  // energy per bar and the drop: the downbeat with the largest jump in loudness (mean RMS of the 2 s after vs the 2 s before)
  const rms = (a: number, b: number) => { let s = 0, c = 0; for (let i = Math.max(0, Math.round(a / dt)); i < Math.min(n, Math.round(b / dt)); i++) { s += ef[i] * ef[i]; c++; } return c ? Math.sqrt(s / c) : 0; };
  let drop = downbeats[0] ?? 0, dj = -1; for (const d of downbeats) { if (d < 1.5 || d > dur - 3) continue; const j = (rms(d, d + 2) + 1e-4) / (rms(d - 2, d) + 1e-4); if (j > dj) { dj = j; drop = d; } }
  const bars = downbeats.map((d, i) => ({ t: d, rms: +rms(d, downbeats[i + 1] ?? dur).toFixed(4) }));
  // ending: last moment the music is above 8 % of its peak level
  const pk = Math.max(...ef); let end = dur; for (let i = n - 1; i > 0; i--) if (ef[i] > pk * 0.08) { end = i * dt; break; }
  const res = { file, source: 'studio/tools/audio.ts (energy-flux beat tracker; stand-in for All-In-One)', duration_s: +dur.toFixed(3), bpm: +best.bpm.toFixed(2), beat_s: +period.toFixed(4), beats, downbeats, drop_s: drop, drop_jump: +dj.toFixed(2), bars, music_end_s: +end.toFixed(2), frames_at_30fps: { beats: beats.map((b) => Math.round(b * 30)), downbeats: downbeats.map((b) => Math.round(b * 30)), drop: Math.round(drop * 30) } };
  const out = flag('out'); if (out) writeFileSync(out, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ ...res, beats: beats.length + ' beats', bars: undefined, frames_at_30fps: res.frames_at_30fps }));
} else { console.error('commands: music | sfx | beats | peak | loud'); process.exit(2); }
