// mix: music + effects (+ voice). Every effect is placed so that its measured PEAK sits on its cut frame (risers end on the cut),
// music is ducked under hits and voice, then the master is brought to -14 LUFS with true peak under -1 dB.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, resolve as absPath } from "node:path";
import { FPS, SR, bizAudio, bizDir, exists, round } from "./paths.ts";
import { decode, writeWav, mono, findPeak, loudness, fromDb, db, rmsEnv, spectral, argmax, type Stereo } from "./dsp.ts";
import { sfx, KINDS, type SfxEntry } from "./sfx.ts";
import { loadMusic } from "./score.ts";
import { gridFrom, type Grid } from "./grid.ts";

export interface CutIn { t?: number; frame?: number; on?: string; sfx?: string | string[]; gain_db?: number }
export interface MixEvent { i: number; kind: string; id: string; mode: string; cut_t: number; cut_frame: number; peak_in_file_ms: number; start_t: number; peak_t: number; err_ms: number; gain_db: number; peak_level_db?: number; music_level_db?: number; attack_starts_ms?: number; vs_music_db?: number; heard_onset_err_ms?: number; truncated_head_ms?: number }
export interface MixInfo { slug: string; file: string; duration_s: number; fps: number; lufs: number; true_peak_db: number; target: { lufs: number; true_peak_db: number }; events: MixEvent[]; worst_err_ms: number; worst_heard_onset_err_ms: number | null; frame_ms: number; ok: boolean; music_cut_errs_ms: number[]; ducks: number; voice?: string; master_gain_db: number; limiter_max_reduction_db: number; stems: { sfx: string; music: string; voice?: string }; voice_mix?: any }

const WHOOSHES = ["whoosh", "swish", "whoosh-soft"];
/** Default sound design from a grid: whoosh on every cut, riser into the drop with a hit and a sub drop on it, a soft hit and shimmer on the end card.
 *  A calm brand gets the quiet version: soft whooshes, a reverse cymbal into a soft hit, no sub drop. A shot's own sfx (director's words) replaces the whoosh. */
export function design(g: { cuts: any[]; shots?: any[] }, calm = false): CutIn[] {
  let w = 0;
  const main = g.cuts.filter((c) => !c.kind || c.kind !== "type_hit"), lastMain = main[main.length - 1];
  const out: CutIn[] = [];
  let lastTick = -1;
  const AMB = /\b(hum|air|room|ambien\w*|steam|street|wind|rain|murmur)\b/i, sorted = [...(g.shots || [])].sort((a: any, b: any) => (a.t0 ?? 0) - (b.t0 ?? 0)), endShot = sorted.find((s: any) => s.role === "end") ?? sorted[sorted.length - 1];
  // the opening shot's room tone starts with the film even when the cut list has no entry at 0
  if (sorted[0]?.sfx && AMB.test(sorted[0].sfx) && !g.cuts.some((c) => (c.t ?? 0) < 0.05 && c.kind !== "type_hit")) out.push({ t: 0, frame: 0, on: "start", sfx: [sorted[0].sfx] });
  for (const [i, c] of g.cuts.entries()) {
    const kind = c.kind as string | undefined, shot = kind === "end_card" ? endShot : c.shot !== undefined ? g.shots?.find((s: any) => s.id === c.shot) : c.i !== undefined ? g.shots?.find((s: any) => s.i === c.i) : undefined, own: string | undefined = c.sfx_text ?? shot?.sfx;
    let fx: string[] = [];
    if (kind === "type_hit") { if (c.t - lastTick < 0.18 || main.some((m) => Math.abs(m.t - c.t) < 0.12)) continue; lastTick = c.t; out.push({ t: c.t, frame: c.frame, on: "type_hit", sfx: ["tick"], gain_db: calm ? -6 : -3 }); continue; }
    else if (c.on === "start" || (c.t ?? 0) < 0.05) fx = own && AMB.test(own) ? [own] : [];
    else if (c.on === "drop" || kind === "drop") fx = calm ? ["reverse-cymbal", "hit-soft", ...(own ? [own] : [])] : ["riser", "hit", "sub-drop", ...(own ? [own] : [])];
    else if (kind === "end_card" || (c === lastMain && kind !== "cut" && g.cuts.length > 2)) fx = own ? ["hit-soft", own] : ["hit-soft", "shimmer"];
    else fx = own ? [own] : [calm ? "whoosh-soft" : WHOOSHES[w++ % WHOOSHES.length]];
    out.push({ t: c.t, frame: c.frame, on: c.on ?? kind, sfx: fx });
    void i;
  }
  return out;
}

/** The studio film agent's cut list (studio/FILM_AGENT.md 5.3): {bpm, beats_frames, downbeats_frames, drop_frame, cuts_frames, scenes[{id, from, to, what}], sfx?[{kind|file, at_frame|peak_at_frame, gain_db?}]}.
 *  With its own sfx list: exactly those effects, each with its peak on the named frame. Without one, the studio default, few and physical:
 *  one impact on the drop (short riser ending on it, hit, sub drop; calm: reverse cymbal into a soft hit), a soft whoosh on the other scene changes, a soft hit on the end card. Inner cuts get nothing. */
export const isStudioCuts = (src: any) => !!src && !Array.isArray(src) && !Array.isArray(src.cuts) && (Array.isArray(src.cuts_frames) || Array.isArray(src.scenes) || Array.isArray(src.sfx));
export function fromStudio(src: any, calm = false, fps = FPS): CutIn[] {
  const out: CutIn[] = [];
  if (Array.isArray(src.sfx) && src.sfx.length) {
    for (const e of src.sfx) {
      const frame = e.peak_at_frame ?? e.at_frame ?? e.frame ?? (typeof (e.t ?? e.at_s ?? e.at) === "number" ? Math.round((e.t ?? e.at_s ?? e.at) * fps) : undefined), names = e.kind ?? e.sfx ?? e.file ?? e.name;
      if (frame === undefined || !names) continue;
      const kinds = (Array.isArray(names) ? names : String(names).split(/\s*[+,]\s*/)).map((k: string) => k.trim()).filter(Boolean);
      out.push({ frame, t: frame / fps, on: frame === src.drop_frame ? "drop" : "sfx", sfx: kinds, gain_db: typeof e.gain_db === "number" ? e.gain_db : undefined });
    }
    return out.sort((a, b) => a.frame! - b.frame!);
  }
  const scenes: any[] = [...(src.scenes || [])].sort((a, b) => a.from - b.from), starts: number[] = scenes.length ? scenes.map((x) => x.from) : src.cuts_frames || [], drop: number | undefined = src.drop_frame, last = starts[starts.length - 1];
  if (typeof drop === "number") out.push({ frame: drop, t: drop / fps, on: "drop", sfx: calm ? ["reverse-cymbal", "hit-soft"] : ["riser-short", "hit", "sub-drop"] });
  for (const f of starts) {
    if (f <= 1 || f === drop) continue;
    out.push({ frame: f, t: f / fps, on: f === last ? "end_card" : "cut", sfx: f === last && starts.length > 2 ? ["hit-soft"] : ["whoosh-soft"] });
  }
  return out.sort((a, b) => a.frame! - b.frame!);
}

/** A director's two to four words ("ceramic cup clink") become their own ElevenLabs effect, cached; the words decide how its sync point is measured. */
async function resolve(kind: string, base?: string): Promise<SfxEntry> {
  if (KINDS[kind]) return sfx({ kind });
  // the film agent's own effect file (WORK/audio/hit.mp3): used as it is, its sync point measured here the same way as the library's
  const asFile = /\.(wav|mp3|m4a|ogg|flac)$/i.test(kind) ? [kind, base ? `${base}/${kind}` : ""].find((p) => p && exists(p)) : undefined;
  if (asFile) {
    const mode = /riser|rise|build|reverse|suck|swell-up/i.test(kind) ? "end" : /whoosh|swish|sweep|shimmer|air|wash|slide/i.test(kind) ? "swell" : "transient";
    const pk = findPeak(mono(await decode(asFile)), SR, mode as any);
    return { id: `file:${asFile}`, kind, file: asFile, prompt: "(film agent's own file)", seconds: pk.duration_ms / 1000, level_db: mode === "transient" ? -7 : -13, provider: "file", created_at: new Date().toISOString(), ...pk } as SfxEntry;
  }
  const key = kind.toLowerCase().trim();
  const AMB = /\b(hum|air|room|ambien\w*|street|rain|steam|pour\w*|wind|murmur|crackl\w*)\b/;
  const mode = /\b(riser|rising|build|reverse|suck|swell)\b/.test(key) ? "end" : AMB.test(key) || /\b(whoosh|swish|slide|sweep|shimmer|sparkle|breath|fizz|rustle|sizzle|swipe|brush|hush|breeze|drone|wash|sigh|swell|glide)\b/.test(key) ? "swell" : "transient";
  const seconds = AMB.test(key) ? 2.5 : mode === "transient" ? 1 : 1.2;
  const e = await sfx({ kind: "custom", prompt: `${kind}, one short clean sound effect, close, no music`, seconds, mode, variant: key });
  e.level_db = AMB.test(key) ? -20 : mode === "transient" ? -9 : -14;
  if (AMB.test(key)) return { ...e, mode: "bed" as any, peak_ms: e.onset_ms };   // room tone has no peak to sync: it starts on the cut and fades in and out
  return e;
}

function limiter(ch: Stereo, ceiling: number): number {
  const n = ch[0].length, look = Math.round(0.005 * SR), g = new Float32Array(n), gm = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = Math.max(Math.abs(ch[0][i]), Math.abs(ch[1][i])); g[i] = p > ceiling ? ceiling / p : 1; }
  const dq = new Int32Array(n); let h = 0, t = 0;                                  // sliding minimum over [i, i+look]
  for (let i = 0, j = 0; i < n; i++) {
    for (; j < Math.min(n, i + look + 1); j++) { while (t > h && g[dq[t - 1]] >= g[j]) t--; dq[t++] = j; }
    while (dq[h] < i) h++;
    gm[i] = g[dq[h]];
  }
  const rel = 1 - Math.exp(-1 / (0.08 * SR)); let prev = 1, minG = 1;
  for (let i = 0; i < n; i++) { prev = Math.min(gm[i], prev + (1 - prev) * rel); gm[i] = prev; }
  let acc = 0;                                                                     // attack: moving average over the lookahead
  for (let i = 0; i < n; i++) { acc += gm[i]; if (i >= look) acc -= gm[i - look]; const s = Math.min(gm[i], acc / Math.min(i + 1, look)); ch[0][i] *= s; ch[1][i] *= s; if (s < minG) minG = s; }
  return db(minG);
}

export interface VoiceIn { file: string; at?: number; at_s?: number; at_frame?: number; from?: number; to?: number; speed?: number; text?: string; gain_db?: number }
async function decodeTempo(path: string, speed: number): Promise<Stereo> {
  const p = Bun.spawn([...(process.env.GL_FFMPEG || "ffmpeg").split(" "), "-v", "error", "-i", path, "-af", `atempo=${speed}`, "-f", "f32le", "-ac", "2", "-ar", String(SR), "pipe:1"], { stdout: "pipe", stderr: "pipe" });
  const buf = await new Response(p.stdout).arrayBuffer(); if ((await p.exited) !== 0 || buf.byteLength < 8) throw new Error(`decode failed: ${path} ${await new Response(p.stderr).text()}`);
  const f = new Float32Array(buf, 0, Math.floor(buf.byteLength / 4)), n = f.length >> 1, L = new Float32Array(n), Rr = new Float32Array(n); for (let i = 0; i < n; i++) { L[i] = f[2 * i]; Rr[i] = f[2 * i + 1]; }
  return [L, Rr];
}
/** How loud the speech in a voice file is: RMS over the moments someone speaks (30 ms envelope within 30 dB of its loudest moment). */
function speechDb(x: Float32Array): number {
  const env = rmsEnv(x, SR, 30); let pk = 0; for (let i = 0; i < env.length; i += 48) if (env[i] > pk) pk = env[i];
  const thr = Math.max(pk * fromDb(-30), fromDb(-60)); let s = 0, c = 0;
  for (let i = 0; i < x.length; i++) if (env[i] > thr) { s += x[i] * x[i]; c++; }
  return c ? db(Math.sqrt(s / c)) : -120;
}
function biquad(x: Float32Array, b0: number, b1: number, b2: number, a0: number, a1: number, a2: number) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const B0 = b0 / a0, B1 = b1 / a0, B2 = b2 / a0, A1 = a1 / a0, A2 = a2 / a0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = B0 * v + B1 * x1 + B2 * x2 - A1 * y1 - A2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
}
/** The voice chain: high-pass at 90 Hz, +2.5 dB shelf from 3.5 kHz (consonants), a 3:1 compressor (5 ms in, 100 ms out) so word ends do not sink, then back to refDb speech level. */
function voiceChain(v: Stereo, refDb: number) {
  for (const ch of v) {
    { const w = (2 * Math.PI * 90) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2); biquad(ch, (1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al); }
    { const A = 10 ** (2.5 / 40), w = (2 * Math.PI * 3500) / SR, c = Math.cos(w), al = (Math.sin(w) / 2) * Math.SQRT2, q = 2 * Math.sqrt(A) * al;
      biquad(ch, A * (A + 1 + (A - 1) * c + q), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - q), A + 1 - (A - 1) * c + q, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - q); }
  }
  const n = v[0].length, env = rmsEnv(mono(v), SR, 10), thr = refDb - 2, att = 1 - Math.exp(-1 / (0.005 * SR)), rel = 1 - Math.exp(-1 / (0.1 * SR)); let g = 0;
  for (let i = 0; i < n; i++) { const over = db(env[i]) - thr, want = over > 0 ? -over * (1 - 1 / 3) : 0; g += (want - g) * (want < g ? att : rel); const k = fromDb(g); v[0][i] *= k; v[1][i] *= k; }
  const k = fromDb(refDb - speechDb(mono(v))); for (let i = 0; i < n; i++) { v[0][i] *= k; v[1][i] *= k; }
}

export async function mix(o: { slug?: string; music?: string; cuts?: string | CutIn[] | { cuts: CutIn[] }; voice?: string; voiceAt?: number; out?: string; lufs?: number; seconds?: number; report?: string; calm?: boolean; fps?: number; fx?: number }): Promise<MixInfo> {
  if (!o.slug && !o.music) throw new Error("mix needs --slug S (the bundle's music) or --music FILE (a film agent's own track)");
  let cutsIn: CutIn[];
  // cut list: --cuts, else the editor's own list (film/cuts.json) when it exists, else our grid
  const editorCuts = o.slug ? `${bizDir(o.slug)}/film/cuts.json` : "", cutsPath = typeof o.cuts === "string" ? (o.cuts.startsWith("/") || exists(o.cuts) || !o.slug ? absPath(o.cuts) : `${bizDir(o.slug)}/${o.cuts}`) : !o.cuts && !o.music && editorCuts && exists(editorCuts) ? editorCuts : undefined;
  if (cutsPath && !exists(cutsPath)) throw new Error(`no cut list at ${cutsPath}`);
  const src: any = cutsPath ? JSON.parse(readFileSync(cutsPath, "utf8")) : o.cuts, studio = isStudioCuts(src);
  // the music: the bundle's analysed track, or any file (a studio film agent's own track, or its trimmed copy of ours); then the beats come from the cut list
  const musicFile = o.music ? absPath(o.music) : undefined, side = musicFile ? (() => { try { return JSON.parse(readFileSync(musicFile.replace(/\.\w+$/, ".json"), "utf8")); } catch { return null; } })() : null;
  const music = await decode(musicFile ?? loadMusic(o.slug!).file);
  const fps0 = o.fps || (src && !Array.isArray(src) && src.fps) || FPS;
  const m: any = musicFile ? { file: musicFile, fps: fps0, duration_s: music[0].length / SR, beats: Array.isArray(src?.beats_frames) ? src.beats_frames.map((f: number) => f / fps0) : Array.isArray(side?.beats) ? side.beats : [], calm: side?.calm } : loadMusic(o.slug!);
  const fps = m.fps || FPS;
  // where the report goes: the bundle's audio/ for a bundle mix; for a film agent's mix (own music, studio cut list or --report) next to its cut list, never into the bundle
  const dir = o.report ? absPath(o.report) : (musicFile || studio) && (cutsPath || o.out) ? dirname(cutsPath && !/\/biz\/[^/]+\/(audio|film)\/cuts\.json$/.test(cutsPath) ? cutsPath : absPath(o.out ?? cutsPath!)) : bizAudio(o.slug!);
  mkdirSync(dir, { recursive: true });
  const ownDir = dir !== (o.slug ? `${bizDir(o.slug)}/audio` : "");
  let sbShots: any[] = []; try { if (o.slug) sbShots = JSON.parse(readFileSync(`${bizDir(o.slug)}/storyboard.json`, "utf8")).shots || []; } catch {}
  const calm = o.calm ?? !!(src && !Array.isArray(src) && src.calm) ?? false, calm2 = o.calm ?? ((src && !Array.isArray(src) && typeof src.calm === "boolean") ? src.calm : !!m.calm);
  void calm;
  if (!src) { const gp = `${dir}/grid.json`; cutsIn = design(exists(gp) ? JSON.parse(readFileSync(gp, "utf8")) : gridFrom(m, { shots: 6 }), calm2); }
  else if (studio) cutsIn = fromStudio(src, calm2, fps);
  else { const arr: CutIn[] = Array.isArray(src) ? src : src.cuts; cutsIn = arr.some((c) => c.sfx !== undefined) ? arr : design({ cuts: arr, shots: (src as any).shots ?? sbShots }, calm2); }
  // the film decides the length (--seconds, the editor's duration_s, or the studio list's last scene); the music is cut to it with a fade
  const studioEnd = studio ? Math.max(0, ...(src.scenes || []).map((x: any) => x.to || 0), src.duration_frames || 0) / fps : 0;
  const D = o.seconds ?? (studioEnd > 1 ? studioEnd : src && !Array.isArray(src) && typeof src.duration_s === "number" ? Math.min(src.duration_s, m.duration_s + 2) : m.duration_s), n = Math.round(D * SR);
 const mu: Stereo = [new Float32Array(n), new Float32Array(n)];
  mu[0].set(music[0].subarray(0, n)); mu[1].set(music[1].subarray(0, n));
  if (n < music[0].length) { const fo = Math.round(0.6 * SR); for (let i = 0; i < fo; i++) { const g = Math.cos((Math.PI / 2) * (i / fo)) ** 2, k = n - fo + i; mu[0][k] *= g; mu[1][k] *= g; } }
  const fxBus: Stereo = [new Float32Array(n), new Float32Array(n)], duck = new Float32Array(n).fill(1), musicEnv = rmsEnv(mono(mu), SR, 500);
  const bodyDb = (() => { const v: number[] = []; for (let k = 0; k < n; k += 2400) v.push(musicEnv[k]); v.sort((p, q) => p - q); return db(v[Math.floor(v.length * 0.75)] || 1e-9); })();   // how loud the track's loud part is (500 ms RMS, 75th percentile)
  const events: MixEvent[] = []; let ducks = 0;
  const cache = new Map<string, { e: SfxEntry; st: Stereo }>();
  for (const c of cutsIn) {
    const frame = c.frame ?? Math.round((c.t ?? 0) * fps), cutT = frame / fps, cutS = Math.round(cutT * SR);
    for (const kind of [c.sfx ?? []].flat()) {
      if (!cache.has(kind)) { const e = await resolve(kind, cutsPath ? dirname(cutsPath) : undefined); cache.set(kind, { e, st: await decode(e.file) }); }
      const { e, st } = cache.get(kind)!;
      const peakS = Math.round((e.peak_ms / 1000) * SR), start = cutS - peakS, len = st[0].length;
      // level: each kind has a nominal peak level; it is then moved toward a fixed distance from how loud the music is around this cut (so a whoosh is not lost in the drop and does not stick out of a quiet intro), within -24 / +5 dB of nominal
      const level = KINDS[kind]?.level_db ?? e.level_db ?? -10, at = (s: number) => musicEnv[Math.min(n - 1, Math.max(0, cutS + Math.round(s * SR)))],
        mLocal = db(e.mode === "end" ? at(-0.45) : Math.max(at(0.3), at(0.6))), mAt = mLocal < -55 ? mLocal : Math.max(mLocal, bodyDb - 8);   // in a break or a sparse intro the reference is not the near-silence but 8 dB under the track's loud part: a riser into the drop must not vanish with the music   // a riser is heard against the music before the cut, everything else against the music after it (500 ms windows)
      const w0 = Math.max(0, peakS - Math.round((e.mode === "transient" ? 0.005 : 0.05) * SR)), w1 = Math.min(len, peakS + Math.round((e.mode === "transient" ? 0.08 : 0.05) * SR));
      let es = 0; for (let k = w0; k < w1; k++) { const v = 0.5 * (st[0][k] + st[1][k]); es += v * v; } const eDb = db(Math.sqrt(es / Math.max(1, w1 - w0)));
      // director, 11:20 UTC: "keep effects 4 to 6 dB under the music". Measured as the effect's RMS around its peak (transients: 5 ms before to 80 ms after; others ±50 ms) against the music's RMS around the cut (500 ms windows).
      // Hard hits 4 dB under (the music is also ducked 3.5 dB under them), everything else 5 to 6 dB under, a bed 12 dB under. Until 11:35 UTC hard hits sat 4 dB over the music and whooshes 2 dB under. --fx N moves all of them by N dB.
      const rel = ((e.mode as string) === "bed" ? -12 : kind === "tick" || kind === "click" || kind === "pop" ? -6 : e.mode === "transient" ? (level >= -9 ? -4 : -5) : -5) + (o.fx ?? 0);
      const wantPeak = Math.max(level - 24, Math.min(level + 5, -3, e.peak_dbfs + (mAt + rel - eDb)));   // the floor was level - 8 until 11:35 UTC: in a quiet intro an effect then stood up to 15 dB over the music
      const gain = fromDb((mAt < -55 ? level - 6 : wantPeak) - e.peak_dbfs + (c.gain_db ?? 0));
      const vsMusic = mAt < -55 ? undefined : round(eDb + db(gain) - mAt, 1), vsLocal = mLocal < -55 ? undefined : round(eDb + db(gain) - mLocal, 1);   // where the effect really sits against the music after the limits above and the film agent's own gain_db
      const tailMs = KINDS[kind]?.tail_ms, bed = (e.mode as string) === "bed";
      const rep1 = KINDS[kind]?.single && e.first_repeat_ms && (KINDS[kind].tail_ms ?? 1e9) <= 220 ? peakS + Math.round(((e.first_repeat_ms - 2) / 1000) * SR) : Infinity;   // a single hit whose file repeats is cut 2 ms before the repeat
      const stopAt = Math.min(rep1, e.mode === "end" ? peakS + Math.round(0.03 * SR) : tailMs ? Math.min(len, peakS + Math.round((tailMs / 1000) * SR)) : len);      // a riser stops on the cut: 30 ms fade after its end point
      const iso = new Float32Array(n), fadeIn = Math.round(0.003 * SR), fadeOut = Math.round(0.03 * SR), head = Math.max(0, -start);
      // a single hit plays from where its attack starts: anything earlier in the file (a second click, a breath) would be heard before the cut
      let from = head;
      if (KINDS[kind]?.single && e.mode === "transient") {
        const hold = Math.round(0.012 * SR), av = (k: number) => Math.abs(0.5 * (st[0][k] + st[1][k])); let pv = 0; for (let k = Math.max(0, peakS - 48); k < Math.min(len, peakS + 48); k++) pv = Math.max(pv, av(k));
        let i = Math.min(len - 1, peakS), q = 0; for (; i > 0; i--) { if (av(i) < 0.1 * pv) { if (++q >= hold) break; } else q = 0; }
        from = Math.max(head, i + (q >= hold ? hold : 0) - Math.round(0.004 * SR));
      }
      for (let k = from; k < Math.min(len, stopAt); k++) {
        const p = start + k; if (p >= n) break;
        let g = gain;
        if (k - from < fadeIn && from > 0) g *= (k - from) / fadeIn;
        if (bed) { const a = k - peakS, z = Math.min(len, stopAt) - k; g *= Math.max(0, Math.min(1, a / (0.15 * SR), z / (0.5 * SR))); }
        if (e.mode === "end" && k > peakS) g *= 1 - (k - peakS) / (stopAt - peakS);
        const tail = Math.min(n - p, Math.min(len, stopAt) - k), fo = rep1 !== Infinity ? Math.min(0.004 * SR, 0.5 * (stopAt - peakS)) : tailMs ? Math.min(0.25 * SR, 0.5 * (stopAt - peakS)) : fadeOut; if (e.mode !== "end" && tail < fo) g *= tail / fo;
        fxBus[0][p] += st[0][k] * g; fxBus[1][p] += st[1][k] * g; iso[p] = 0.5 * (st[0][k] + st[1][k]) * g;
      }
      // measure again on the placed, gained, faded effect in the timeline: where is its peak really?
      const a = Math.max(0, start), b = Math.min(n, start + len), re = findPeak(iso.subarray(a, b), SR, bed ? "swell" : (e.mode as any)), peakT = bed ? cutT : a / SR + re.peak_ms / 1000;
      // where this hit's attack starts, against the cut: walking back from its peak, the last moment the effect was still 20 dB under the peak (12 ms peak-hold, so a low boom's zero crossings do not count)
      let lead: number | undefined;
      if (e.mode === "transient") {
        const pkS = Math.round(peakT * SR), hold = Math.round(0.012 * SR), lo = Math.max(0, pkS - Math.round(0.15 * SR)); let pv = 0;
        for (let k = Math.max(0, pkS - 48); k < Math.min(n, pkS + 48); k++) pv = Math.max(pv, Math.abs(iso[k]));
        let i = pkS, quiet = 0; for (; i > lo; i--) { if (Math.abs(iso[i]) < 0.1 * pv) { if (++quiet >= hold) break; } else quiet = 0; }
        lead = ((i + (quiet >= hold ? hold : 0)) / SR - cutT) * 1000;
      }
      events.push({ i: events.length, kind, id: e.id, mode: e.mode, cut_t: round(cutT, 4), cut_frame: frame, peak_in_file_ms: e.peak_ms, start_t: round(start / SR, 4), peak_t: round(peakT, 4), err_ms: round((peakT - cutT) * 1000, 2), gain_db: round(db(gain), 1), peak_level_db: round(e.peak_dbfs + db(gain), 1), music_level_db: round(mAt, 1), attack_starts_ms: lead === undefined ? undefined : round(lead, 1), truncated_head_ms: head ? round((head / SR) * 1000, 1) : undefined, vs_music_db: vsMusic, vs_local_music_db: vsLocal, ...(from > head ? { file_head_not_played_ms: round(((from - head) / SR) * 1000, 1) } : {}) } as MixEvent);
      if (e.mode === "transient" && level >= -9) {      // duck the music under a hard hit: -3.5 dB, 12 ms in, 70 ms hold, 260 ms out
        ducks++; const depth = fromDb(-3.5), a0 = cutS - Math.round(0.012 * SR), h0 = cutS + Math.round(0.07 * SR), r0 = h0 + Math.round(0.26 * SR);
        for (let p = Math.max(0, a0); p < Math.min(n, r0); p++) { const g = p < cutS ? 1 - (1 - depth) * ((p - a0) / (cutS - a0)) : p < h0 ? depth : depth + (1 - depth) * ((p - h0) / (r0 - h0)); if (g < duck[p]) duck[p] = g; }
      }
    }
  }
  // voice: every line is brought to one speech level, cleaned (high-pass, presence, 3:1 compressor) and set 1 dB over the music's loud part.
  // While someone speaks the music is held SEP dB under the voice (side-chain, 100 ms ahead of the word, back up 0.2 s after it), effects go down half as far.
  // Until 4 Dec 2026 the voice was placed as it came and the music went down a fixed 9 dB: a quiet take under a loud track could not be heard (props-app).
  let voiceBus: Stereo | null = null, voiceMix: any;
  const voicePath = o.voice || (() => { if (!o.slug || musicFile) return undefined; try { const f = JSON.parse(readFileSync(`${bizDir(o.slug)}/storyboard.json`, "utf8")).vo?.file; return f ? (f.startsWith("/") ? f : `${bizDir(o.slug)}/${f}`) : undefined; } catch { return undefined; } })();
  const vList: VoiceIn[] = src && !Array.isArray(src) && Array.isArray(src.voice) && src.voice.length ? src.voice : voicePath && exists(voicePath) ? [{ file: voicePath, at: o.voiceAt ?? 0 }] : [];
  if (vList.length) {
    voiceBus = [new Float32Array(n), new Float32Array(n)];
    const REF = -20, SEP = 12, FLOOR = -20, lines: any[] = [], files = new Map<string, { st: Stereo; g: number; lv: number }>(), vBase = cutsPath ? dirname(cutsPath) : ".";
    for (const l of vList) {
      const fp = l.file.startsWith("/") ? l.file : absPath(vBase, l.file);
      if (!exists(fp)) throw new Error(`voice file not found: ${fp}`);
      const sp = typeof l.speed === "number" && l.speed > 0 ? Math.max(0.7, Math.min(1.5, l.speed)) : 1, fk = `${fp}@${sp}`;   // speed: said faster or slower without a change of pitch (ffmpeg atempo); from and to stay in the file's own seconds
      if (!files.has(fk)) { const st = sp === 1 ? await decode(fp) : await decodeTempo(fp, sp), lv = speechDb(mono(st)); files.set(fk, { st, lv, g: fromDb(REF - lv) }); }
      const f = files.get(fk)!, len = f.st[0].length, a = Math.max(0, Math.round(((l.from ?? 0) / sp) * SR)), b = Math.min(len, l.to !== undefined ? Math.round((l.to / sp) * SR) : len);
      const atS = typeof l.at_frame === "number" ? l.at_frame / fps : (l.at ?? l.at_s ?? 0), at = Math.round(atS * SR), fi = Math.round(0.006 * SR), fo = Math.round(0.03 * SR), g0 = f.g * fromDb(l.gain_db ?? 0);
      for (let k = a; k < b; k++) { const p = at + k - a; if (p < 0) continue; if (p >= n) break; const g = g0 * Math.min(1, (k - a + 1) / fi, (b - k) / fo); voiceBus[0][p] += f.st[0][k] * g; voiceBus[1][p] += f.st[1][k] * g; }
      lines.push({ file: fp, at_s: round(atS, 3), ends_s: round(atS + (b - a) / SR, 3), from_s: l.from, to_s: l.to, speed: sp === 1 ? undefined : sp, text: l.text, file_speech_db: round(f.lv, 1), cut_off_by_film_end_s: at + b - a > n ? round((at + b - a - n) / SR, 2) : undefined });
    }
    voiceChain(voiceBus, REF);
    const V = Math.max(bodyDb + 1, -30), gV = fromDb(V - REF);
    for (let i = 0; i < n; i++) { voiceBus[0][i] *= gV; voiceBus[1][i] *= gV; }
    limiter(voiceBus, fromDb(V + 10));   // the voice's own peaks stay within 10 dB of its speech level, so the master limiter does not have to pull the whole mix down on a loud syllable
    const vmono = mono(voiceBus), venv = rmsEnv(vmono, SR, 60), thr = fromDb(V - 28), look = Math.round(0.1 * SR), holdN = Math.round(0.18 * SR), att = 1 - Math.exp(-1 / (0.025 * SR)), rel = 1 - Math.exp(-1 / (0.2 * SR));
    const mmono = mono(mu), fmono = mono(fxBus), vd = new Float32Array(n);   // vd: how far the voice pushes the music down, in dB per sample
    const duckFor = (sep: number) => {
      let gDb = 0, hold = 0;
      for (let i = 0; i < n; i++) {
        const act = venv[i] > thr || venv[Math.min(n - 1, i + look)] > thr;
        if (act) hold = holdN; else if (hold > 0) hold--;
        const want = act || hold > 0 ? Math.max(FLOOR, Math.min(0, V - sep - db(musicEnv[i]))) : 0;
        gDb += (want - gDb) * (want < gDb ? att : rel); vd[i] = gDb;
      }
    };
    // what comes out, line by line: the voice against the music (and against music + effects) over the samples in which that line is being said
    const stat = (v: number[]) => { const s = [...v].sort((p, q) => p - q); return s.length ? { median: round(s[s.length >> 1], 1), worst: round(s[0], 1) } : null; };
    const measure = () => {
      const vsM: number[] = [], vsBed: number[] = [];
      for (const l of lines) {
        let sv = 0, sm = 0, sb = 0, c = 0;
        for (let i = Math.max(0, Math.round(l.at_s * SR)); i < Math.min(n, Math.round(l.ends_s * SR)); i++) { if (venv[i] <= thr) continue; const v = vmono[i], m = mmono[i] * Math.min(duck[i], fromDb(vd[i])), x = fmono[i] * fromDb(0.5 * vd[i]); sv += v * v; sm += m * m; sb += (m + x) * (m + x); c++; }
        if (!c) { l.silent = true; continue; }
        l.over_music_db = round(db(Math.sqrt(sv / c)) - db(Math.sqrt(sm / c)), 1); l.over_music_and_effects_db = round(db(Math.sqrt(sv / c)) - db(Math.sqrt(sb / c)), 1); l.speech_s = round(c / SR, 2);
        vsM.push(l.over_music_db); vsBed.push(l.over_music_and_effects_db);
      }
      return { m: stat(vsM), bed: stat(vsBed) };
    };
    // the distance is set on what is measured: a first pass with SEP, then up to two more that add what the middle line still lacks (drums stand over the 500 ms level the first pass aims at)
    let sepEff = SEP; duckFor(sepEff); let got = measure();
    for (let pass = 0; pass < 2 && got.m && got.m.median < SEP - 0.4; pass++) { sepEff += SEP - got.m.median; duckFor(sepEff); got = measure(); }
    let minDb = 0, speech = 0;
    for (let i = 0; i < n; i++) { if (vd[i] < minDb) minDb = vd[i]; if (venv[i] > thr) speech++; const g = fromDb(vd[i]), gf = fromDb(0.5 * vd[i]); if (g < duck[i]) duck[i] = g; fxBus[0][i] *= gf; fxBus[1][i] *= gf; }
    voiceMix = { lines, speech_s: round(speech / SR, 2), silent_lines: lines.filter((l) => l.silent).map((l) => l.text ?? l.file), voice_over_music_db: got.m, voice_over_music_and_effects_db: got.bed, music_goes_down_db: round(minDb, 1), wanted_db: SEP, texts: lines.every((l) => typeof l.text === "string" && l.text.trim()) ? lines.map((l) => l.text.trim()) : undefined, lang: (src && !Array.isArray(src) && src.lang) || undefined };
  }
  const master: Stereo = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) master[c][i] = mu[c][i] * duck[i] + fxBus[c][i] + (voiceBus ? voiceBus[c][i] : 0);
  const out = o.out || `${dir}/mix.wav`, target = o.lufs ?? -14, tmp = `${dir}/.mix_tmp.wav`;
  // master: linear gain to the target loudness, look-ahead limiter, measure, correct (ffmpeg ebur128 is the meter)
  const peakOf = (s: Stereo) => { let p = 0; for (let i = 0; i < n; i++) { const v = Math.max(Math.abs(s[0][i]), Math.abs(s[1][i])); if (v > p) p = v; } return p; };
  const pre = peakOf(master), safe = pre > 0.98 ? 0.98 / pre : 1;
  writeWav(tmp, [master[0].map((v) => v * safe) as Float32Array, master[1].map((v) => v * safe) as Float32Array]);
  let L = await loudness(tmp), gainDb = target - (L.lufs + db(1 / safe) * -1 - db(1 / safe) * -1) - db(safe) * 0, ceiling = -1.4, red = 0, res: Stereo = master;
  gainDb = target - (L.lufs - db(safe));
  for (let pass = 0; pass < 4; pass++) {
    const g = fromDb(gainDb); res = [master[0].map((v) => v * g) as Float32Array, master[1].map((v) => v * g) as Float32Array];
    red = limiter(res, fromDb(ceiling)); writeWav(out, res); L = await loudness(out);
    const lErr = target - L.lufs, pErr = L.true_peak_db - -1.0;
    if (Math.abs(lErr) <= 0.2 && pErr <= 0) break;
    if (pErr > 0) ceiling -= pErr + 0.1;
    if (Math.abs(lErr) > 0.2) gainDb += lErr;
  }
  await Bun.spawn(["rm", "-f", tmp]).exited;
  const gM = fromDb(gainDb);
  writeWav(`${dir}/stem_sfx.wav`, [fxBus[0].map((v) => v * gM) as Float32Array, fxBus[1].map((v) => v * gM) as Float32Array]);
  writeWav(`${dir}/stem_music.wav`, [mu[0].map((v, i) => v * duck[i] * gM) as Float32Array, mu[1].map((v, i) => v * duck[i] * gM) as Float32Array]);
  if (voiceBus) writeWav(`${dir}/stem_voice.wav`, [voiceBus[0].map((v) => v * gM) as Float32Array, voiceBus[1].map((v) => v * gM) as Float32Array]);
  heardOnsets(mono(res), events, mono([fxBus[0].map((v) => v * gM) as Float32Array, fxBus[1].map((v) => v * gM) as Float32Array]));
  const worst = events.reduce((w, e) => Math.max(w, Math.abs(e.err_ms)), 0), heard = events.filter((e) => e.heard_onset_err_ms !== undefined && (e as any).heard_from !== "music").map((e) => Math.abs(e.heard_onset_err_ms!));
  const info: MixInfo = { slug: o.slug ?? "", file: absPath(out), duration_s: D, fps, lufs: L.lufs, true_peak_db: L.true_peak_db, target: { lufs: target, true_peak_db: -1 }, events, worst_err_ms: round(worst, 2), worst_heard_onset_err_ms: heard.length ? Math.max(...heard) : null, frame_ms: round(1000 / fps, 2), ok: worst < 1000 / fps,
    music_cut_errs_ms: cutsIn.filter((c) => c.on !== "type_hit").map((c) => { const t = (c.frame ?? Math.round((c.t ?? 0) * fps)) / fps; return t === 0 ? 0 : round(Math.min(...m.beats.map((b) => Math.abs(b - t))) * 1000, 1); }),
    ducks, voice: voiceMix ? voiceMix.lines[0].file : undefined, ...(voiceMix ? { voice_mix: voiceMix } : {}), master_gain_db: round(gainDb, 2), limiter_max_reduction_db: round(red, 2), stems: { sfx: `${dir}/stem_sfx.wav`, music: `${dir}/stem_music.wav`, ...(voiceBus ? { voice: `${dir}/stem_voice.wav` } : {}) } };
  { const en = rmsEnv(mono(mu), SR, 50), sorted = Array.from(en.filter((_, i) => i % 2400 === 0)).sort((p, q) => p - q), bodyLvl = sorted[Math.floor(sorted.length * 0.75)] || 1; let k = n - 1; while (k > 0 && en[k] < 0.03 * bodyLvl) k -= 240;
    const audEnd = round((k + 240) / SR, 2); (info as any).music_audible_end_s = audEnd; (info as any).film_runs_past_music_s = round(Math.max(0, D - audEnd), 2);
    if (D - audEnd > 0.6) (info as any).warning = `the music's last sound is at ${audEnd} s and the film runs to ${round(D, 2)} s: end the film at about ${round(audEnd + 0.3, 1)} s (--seconds) or use a longer track`; }
  (info as any).cuts_source = cutsPath || (src ? "passed in" : "audio/grid.json"); (info as any).design = studio ? (Array.isArray(src.sfx) && src.sfx.length ? "the film agent's own sfx list" : calm2 ? "studio default, calm" : "studio default") : calm2 ? "calm" : "full"; (info as any).music = m.file; (info as any).report_dir = dir;
  writeFileSync(`${dir}/mix.json`, JSON.stringify(info, null, 1));
  writeFileSync(`${dir}/${ownDir ? "mix.design.json" : "cuts.json"}`, JSON.stringify(cutsIn, null, 1));   // the sound design that was mixed (never over a film agent's own cuts.json)
  const mp3 = out.replace(/\.wav$/, ".mp3"); await Bun.spawn(["ffmpeg", "-v", "error", "-y", "-i", out, "-b:a", "192k", mp3]).exited; (info as any).mp3 = mp3;
  // a mix made from the editor's own cut list is also put where the editor looks first, with the marker it checks
  if (o.slug && cutsPath && cutsPath === editorCuts && !o.out) { const film = `${bizDir(o.slug)}/film`; copyFileSync(out, `${film}/mix.wav`); writeFileSync(`${film}/mix.audio-lane`, new Date().toISOString()); (info as any).film_mix = `${film}/mix.wav`; }
  if (o.out && /\/film\/mix\.wav$/.test(o.out)) writeFileSync(o.out.replace(/mix\.wav$/, "mix.audio-lane"), new Date().toISOString());
  return info;
}

/** What the ear gets in the finished mix (music and effects together): the steepest broadband rise (1 ms steps) within ±120 ms of each hit's cut.
 *  The window was ±50 ms until 11:20 UTC, and the old "tick" file had three echoes (at +8, +46 and +85 ms), so several mixes read 46 or 47 ms: that was the echo, not the hit. */
function onsetNear(x: Float32Array, cut_t: number): number {
  const c = Math.round(cut_t * SR), a = Math.max(0, c - Math.round(0.25 * SR)), b = Math.min(x.length, c + Math.round(0.25 * SR));
  const sp = spectral(x.subarray(a, b), SR, 512, 48, 150), k0 = Math.round(((c - a) / SR) * sp.fps), r = Math.round(0.12 * sp.fps), k = argmax(sp.flux, Math.max(6, k0 - r), k0 + r + 1);
  return round(((k - k0) / sp.fps) * 1000 + 4, 1);   // + 4 ms: a 10.7 ms analysis window sees a rise about 4 ms before it happens (measured on the click)
}
/** fx: the effects stem alone. When the effects alone rise steepest on the cut but the finished mix rises steepest somewhere else, that other rise is a drum of the track, louder than the (quiet) effect, not the effect arriving late: heard_from says "music".
 *  When the effects alone rise steepest away from the cut, the effect itself has an echo or a sound before its hit, and the row counts. */
function heardOnsets(x: Float32Array, events: MixEvent[], fx?: Float32Array) {
  for (const e of events) {
    if (e.mode !== "transient") continue;
    e.heard_onset_err_ms = onsetNear(x, e.cut_t);
    if (fx) { const own = onsetNear(fx, e.cut_t); (e as any).effect_alone_onset_ms = own; (e as any).heard_from = Math.abs(e.heard_onset_err_ms) > 12 && Math.abs(own) <= 12 ? "music" : "effect"; }
  }
}

/** Can the words be heard in the finished mix? ElevenLabs Scribe (the box's `transcribe`) listens to mix.wav with music and effects; the words it gives back are matched in order against the lines' text.
 *  ok: 80 % of the words or more. null when the transcription could not run (never fails a mix by itself). Cached next to mix.json for the same file. */
const normWords = (s: string) => s.toLowerCase().replace(/\[[^\]]*\]/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
function lev(a: string, b: string) { const d = Array.from({ length: a.length + 1 }, (_, i) => i); for (let j = 1; j <= b.length; j++) { let p = d[0]; d[0] = j; for (let i = 1; i <= a.length; i++) { const t = d[i]; d[i] = Math.min(d[i] + 1, d[i - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[a.length]; }
const sameWord = (a: string, b: string) => a === b || lev(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0);
export async function speechHeard(file: string, texts: string[], lang: string | undefined, dir: string): Promise<{ ok: boolean | null; words: number; heard: number; missing: string[]; transcript: string }> {
  const st = statSync(file), key = `${st.size}:${st.mtimeMs}:${texts.join("|")}`, cp = `${dir}/speech.json`;
  try { const c = JSON.parse(readFileSync(cp, "utf8")); if (c.key === key && c.ok !== null) return c; } catch {}
  const want = normWords(texts.join(" "));
  const p = Bun.spawn(["transcribe", ...(lang ? ["--lang", lang] : []), file], { stdout: "pipe", stderr: "pipe" }), transcript = (await new Response(p.stdout).text()).trim();
  if ((await p.exited) !== 0) return { ok: null, words: want.length, heard: 0, missing: [], transcript: "(transcribe failed) " + (await new Response(p.stderr).text()).slice(-200) };
  const got = normWords(transcript), m = want.length, k = got.length, T = Array.from({ length: m + 1 }, () => new Int16Array(k + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) T[i][j] = sameWord(want[i], got[j]) ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const missing: string[] = []; for (let i = 0, j = 0; i < m; ) { if (j < k && sameWord(want[i], got[j])) { i++; j++; } else if (j < k && T[i][j + 1] >= T[i + 1][j]) j++; else missing.push(want[i++]); }
  const r = { key, ok: m ? T[0][0] / m >= 0.8 : null, words: m, heard: T[0][0], missing, transcript };
  writeFileSync(cp, JSON.stringify(r, null, 1));
  return r;
}

/** Independent check from the files on disk: re-measure every effect's peak in the effects stem and the onsets in mix.wav. */
export class NoMix extends Error {}
export async function verify(o: { slug?: string; mix?: string }) {
  // --mix takes the mix.json itself, the mix.wav it belongs to, or the directory the report is in
  const cands = o.mix ? [o.mix, o.mix.replace(/\.wav$/, ".json"), `${o.mix}/mix.json`, `${dirname(o.mix)}/mix.json`].map((p) => absPath(p)) : [`${bizDir(o.slug!)}/audio/mix.json`];
  const jp = cands.find((p) => /\.json$/.test(p) && exists(p));
  if (!jp) throw new NoMix(`NO MIX for ${o.slug ?? o.mix}`);
  const info: MixInfo = JSON.parse(readFileSync(jp, "utf8"));
  if (!exists(info.file) || !exists(info.stems.sfx)) throw new NoMix(`NO MIX for ${o.slug ?? o.mix} (mix.json is there, ${!exists(info.file) ? info.file : info.stems.sfx} is gone)`);
  const [stem, full, L] = await Promise.all([decode(info.stems.sfx), decode(info.file), loudness(info.file)]);
  // the heard onsets are measured again here from mix.wav and the effects stem on disk (not read from mix.json)
  const again: MixEvent[] = info.events.map((e) => ({ ...e })); heardOnsets(mono(full), again, mono(stem));
  const s = mono(stem), fast = rmsEnv(s, SR, 1), slow = rmsEnv(s, SR, 40);
  const rows = info.events.map((e) => {
    // in the summed effects stem, look only near the cut so neighbours on the same cut do not hide each other: transients ±25 ms on the 1 ms envelope, swells ±120 ms on the 40 ms envelope
    const c = Math.round(e.cut_t * SR); let stem_err: number | null = null;
    if (e.mode === "transient") { const r = Math.round(0.025 * SR); stem_err = ((argmax(fast, c - r, c + r) - c) / SR) * 1000; }
    else if (e.mode === "swell") { const r = Math.round(0.12 * SR); stem_err = ((argmax(slow, c - r, c + r) - c) / SR) * 1000; }
    else { const r = Math.round(0.05 * SR), before = slow[Math.max(0, c - r)], after = slow[Math.min(s.length - 1, c + 2 * r)]; stem_err = after < before || info.events.some((x) => x !== e && x.cut_t === e.cut_t) ? 0 : NaN; }
    const ag = again[info.events.indexOf(e)] as any;
    return { kind: e.kind, mode: e.mode, cut_t: e.cut_t, cut_frame: e.cut_frame, placed_err_ms: e.err_ms, stem_err_ms: stem_err === null ? null : round(stem_err, 1), attack_starts_ms: e.attack_starts_ms, heard_onset_err_ms: ag.heard_onset_err_ms as number | undefined, vs_music_db: (e as any).vs_music_db as number | undefined, heard_from: ag.heard_from as string | undefined, effect_alone_onset_ms: ag.effect_alone_onset_ms as number | undefined };
  });
  const solo = (r: (typeof rows)[number]) => info.events.filter((x) => x.cut_t === r.cut_t).length === 1;
  const worstPlaced = Math.max(0, ...rows.map((r) => Math.abs(r.placed_err_ms)));
  const worstStem = Math.max(0, ...rows.filter((r) => solo(r) && r.stem_err_ms !== null && !Number.isNaN(r.stem_err_ms)).map((r) => Math.abs(r.stem_err_ms!)));
  const worstHeard = Math.max(0, ...rows.filter((r) => r.heard_onset_err_ms !== undefined && r.heard_from !== "music").map((r) => Math.abs(r.heard_onset_err_ms!)));
  const musicLouder = rows.filter((r) => r.heard_from === "music").length;
  const leads = rows.filter((r) => r.attack_starts_ms !== undefined).map((r) => r.attack_starts_ms!), earliest = leads.length ? Math.min(...leads) : null;
  const frame = 1000 / info.fps;
  // the voice: the middle line 10 dB or more over the music, the worst line 8 dB, no line that is silence, and (when the lines came with their text) a speech-to-text pass over the finished mix has to give the words back
  const vm = (info as any).voice_mix, voiceOk = !vm || (!!vm.voice_over_music_db && vm.voice_over_music_db.median >= 10 && vm.voice_over_music_db.worst >= 8 && !(vm.silent_lines || []).length);
  const heard = vm?.texts ? await speechHeard(info.file, vm.texts, vm.lang, dirname(jp)) : undefined;
  return { slug: o.slug ?? info.slug, mix_json: jp, file: info.file, frame_ms: round(frame, 2), effects: rows.length, effects_under_a_louder_music_beat: musicLouder, effects_vs_music_db: (() => { const v = rows.filter((r) => r.vs_music_db !== undefined && r.mode !== "bed").map((r) => r.vs_music_db!); return v.length ? { loudest: Math.max(...v), quietest: Math.min(...v) } : null; })(), warning: (info as any).warning, worst_placed_err_ms: round(worstPlaced, 2), worst_stem_err_ms_solo_cuts: round(worstStem, 1), earliest_attack_start_ms: earliest, worst_heard_onset_err_ms: round(worstHeard, 1), worst_music_beat_vs_cut_ms: Math.max(0, ...info.music_cut_errs_ms),
    lufs: L.lufs, true_peak_db: L.true_peak_db, voice: vm ? { speech_s: vm.speech_s, voice_over_music_db: vm.voice_over_music_db, voice_over_music_and_effects_db: vm.voice_over_music_and_effects_db, music_goes_down_db: vm.music_goes_down_db, loud_enough: voiceOk, heard } : undefined,
    pass: worstPlaced < frame && Math.abs(L.lufs + 14) <= 0.5 && L.true_peak_db <= -1.0 + 0.05 && voiceOk && heard?.ok !== false, rows, voice_lines: vm ? vm.lines.map((l: any) => ({ text: l.text, at_s: l.at_s, over_music_db: l.over_music_db, silent: l.silent })) : undefined,
    note: "placed = the effect's own peak, measured again after gain and fades in the timeline, against its cut frame (this is the pass criterion). stem = the same read from stem_sfx.wav near the cut. attack starts = where each hit begins to be heard (20 dB under its peak), against the cut: negative means before the cut, by the length of its attack, because the peak, not the start, sits on the cut. heard-onset = the steepest rise in the finished mix (music and effects) within 120 ms of the cut. A quiet effect (a tick at -5 dB) next to a drum of the track reads the drum: those rows say (music beat) and do not count in the worst case." };
}
