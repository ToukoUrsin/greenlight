// Music analysis: All-In-One (mir-aidj/all-in-one, pip allin1) on the Verda GPU arctic-3d for beats, downbeats, tempo and sections,
// plus our own TypeScript tracker (spectral flux + DP) as cross-check and fallback, plus our own drop detector (energy step in the low band).
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { AUDIO, MUSIC_DIR, SR, ensure, exists, round, sh, sha } from "./paths.ts";
import { decode, mono, spectral, trackBeats, pickDownbeats, findDrop, energyCurve, loudness, snapToOnset } from "./dsp.ts";

export interface Section { label: string; start: number; end: number }
export interface MusicInfo {
  slug?: string; file: string; duration_s: number; fps: number;
  bpm: number; beats: number[]; downbeats: number[]; beat_positions: number[]; sections: Section[];
  drop_s: number; energy: number[]; energy_hop_s: number;
  music_end_s?: number; audible_end_s?: number; end_hit_s?: number; end_hit_source?: string;   // audible_end_s: the last moment the ring-out is within 30 dB of the body level; a film should not run more than about half a second past it        // where the groove stops and the ring-out begins; the last beat with energy
  analyzer: "allin1" | "fallback-ts" | "fast-grid";   // which beat/downbeat model produced beats[] (said plainly). fast-grid = live mode: no All-In-One, tempo from our tracker, grid anchored on the drop
  analyzer_note: string;
  beats_measured: [number, number];              // time range the model actually heard beats in; outside it the grid is extrapolated at the measured tempo
  drop: { drop_s: number; allin1_boundary_s?: number; beat_s?: number; jump_db: number; on_downbeat: boolean; source: string; planned_s?: number; error_vs_plan_s?: number; candidates?: unknown[] };
  crosscheck?: { ts_bpm: number; allin1_bpm?: number; median_beat_diff_ms?: number };
  loudness?: { lufs: number; true_peak_db: number };
  prompt?: unknown; planned?: { bpm: number; drop_s: number; outro_s: number }; generated?: Record<string, unknown>; quality?: Record<string, unknown>;
}

function gpu(): { ip: string; key: string } | null {
  try {
    const m = JSON.parse(readFileSync(`${AUDIO}/../gpu/machines.json`, "utf8")).find((x: any) => x.name === (process.env.GL_AUDIO_GPU || "arctic-3d"));
    return m ? { ip: m.ip, key: `${process.env.HOME}/.ssh/verda_render_20260922` } : null;
  } catch { return null; }
}

/** Run All-In-One on the GPU for one or more wav files. Results are cached next to the audio cache by content hash. */
export async function allin1(wavs: string[]): Promise<(any | null)[]> {
  ensure(MUSIC_DIR);
  const ids = wavs.map((w) => sha(readFileSync(w).toString("base64").slice(0, 200000) + readFileSync(w).length));
  const cacheOf = (id: string) => `${MUSIC_DIR}/${id}.allin1.json`;
  const todo = wavs.map((w, i) => ({ w, id: ids[i] })).filter((x) => !exists(cacheOf(x.id)));
  const g = gpu();
  if (todo.length && g && !process.env.GL_NO_ALLIN1) {
    const ssh = ["-i", g.key, "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=8", "-o", "BatchMode=yes"];
    const job = `j${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, rdir = `/workspace/audio/jobs/${job}`;
    const local = ensure(`${AUDIO}/tmp/${job}`);
    for (const x of todo) copyFileSync(x.w, `${local}/${x.id}.wav`);
    const t0 = Date.now();
    let r = await sh(["ssh", ...ssh, `root@${g.ip}`, `mkdir -p ${rdir}`]);
    if (r.code === 0) r = await sh(["scp", ...ssh, "-q", ...todo.map((x) => `${local}/${x.id}.wav`), `root@${g.ip}:${rdir}/`]);
    if (r.code === 0) r = await sh(["ssh", ...ssh, `root@${g.ip}`, `cd /workspace/audio && source venv/bin/activate && python analyze.py ${rdir}/out ${todo.map((x) => `${rdir}/${x.id}.wav`).join(" ")} 2>${rdir}/log.txt; rm -rf ${rdir}/out/demix ${rdir}/out/spec ${rdir}/*.wav`]);
    if (r.code === 0 && r.out.includes("ALLIN1_OK")) {
      const lines = r.out.split("\n").filter((l) => l.startsWith("RESULT ")).map((l) => l.slice(7));
      lines.forEach((l, i) => { try { const j = JSON.parse(l); j.roundtrip_s = (Date.now() - t0) / 1000; j.machine = "arctic-3d (Verda A100 80GB)"; writeFileSync(cacheOf(todo[i].id), JSON.stringify(j)); } catch {} });
    } else console.error(`[audio] All-In-One on GPU failed (${r.code}): ${(r.err || r.out).slice(-300)}`);
    await sh(["rm", "-rf", local]);
  }
  return ids.map((id) => (exists(cacheOf(id)) ? JSON.parse(readFileSync(cacheOf(id), "utf8")) : null));
}

/** Fast local look at a fresh generation (no GPU): where is the drop, what tempo. Used to line the track up with the plan before the full analysis. */
export function quickDrop(st: [Float32Array, Float32Array], expectDrop?: number, hintBpm?: number) {
  const x = mono(st), sp = spectral(x, SR, 2048, 480, 150), ts = trackBeats(sp.flux, sp.fps, hintBpm);
  const d = fastGrid(sp, ts, x.length / SR, expectDrop, hintBpm).drop;   // since 11:40 UTC the same grid as fast mode (the tracker's own beats missed the drop on 5 of 23 tracks, this misses it on none that has one)
  return { drop_s: d.drop_s, jump_db: d.jump_db, bpm: ts.bpm };
}


/** Live-mode beat grid without the GPU: planned tempo confirmed by our tracker, beat phase from onset combs, drop among those beats, even 4/4 grid through the drop.
 *  Checked against All-In-One on the 22 analysed tracks on disk (11:40 UTC): same drop within 10 ms on 21 (the 22nd has no drop at all), median beat difference 0 to 20 ms on 20, 40 ms on one. */
export function fastGrid(sp: ReturnType<typeof spectral>, ts: ReturnType<typeof trackBeats>, duration: number, expectDrop?: number, hintBpm?: number, tag = "") {
      // 1. tempo. ElevenLabs keeps the tempo it was asked for within 0.2 % (measured on 23 tracks against All-In-One's beats): when our tracker confirms the plan within 3.5 %, the plan's tempo is the tempo.
      let period = 60 / ts.bpm;
      if (hintBpm) { const hp = 60 / hintBpm; for (const f of [0.5, 2]) if (Math.abs(period * f - hp) < 0.06 * hp && Math.abs(period - hp) > 0.2 * hp) period *= f; if (Math.abs(period - hp) < 0.035 * hp) period = hp; }
      // 2. phase. The tracker's own phase can sit on the off-beat hi-hats (measured once: 240 ms off). Kick and bass are on the beat, so the phase comes from a comb over the LOW band's onsets
      //    (10 ms steps), then is refined on the full-band onsets within 40 ms (2.5 ms steps; the low band alone reads 5 to 35 ms late).
      const norm = (f: Float32Array) => { const o2 = new Float32Array(f.length), w = Math.round(0.5 * sp.fps); for (let i = 0; i < f.length; i++) { let s2 = 0, c = 0; for (let j = Math.max(0, i - w); j < Math.min(f.length, i + w); j++) { s2 += f[j]; c++; } o2[i] = Math.max(0, f[i] - s2 / c); } return o2; };
      const lowOn = norm(sp.fluxLow), fullOn = ts.onset, at = (f: Float32Array, t: number) => { const x = t * sp.fps, i = Math.floor(x), fr = x - i; return i >= 0 && i + 1 < f.length ? f[i] * (1 - fr) + f[i + 1] * fr : 0; };
      const comb = (f: Float32Array, ph: number) => { let s2 = 0, c = 0; for (let t = ph; t < duration - 0.2; t += period) { s2 += Math.max(at(f, t - 0.01), at(f, t), at(f, t + 0.01)); c++; } return c ? s2 / c : 0; };
      let ph = 0, bs = -Infinity; for (let x = 0; x < period; x += 0.01) { const v = comb(lowOn, x); if (v > bs) { bs = v; ph = x; } }
      let ph2 = ph, bs2 = -Infinity; for (let x = ph - 0.04; x <= ph + 0.0401; x += 0.0025) { const v = comb(fullOn, x); if (v > bs2) { bs2 = v; ph2 = x; } }
      const grid0: number[] = []; for (let t = ((ph2 % period) + period) % period; t < duration - 0.05; t += period) grid0.push(t);
      // 3. the drop, among these beats only (a pickup or fill between beats cannot win), refined to the full-band onset; then the grid is laid through it. 4/4, drop = beat 1.
      let d0 = findDrop(sp.eLow, sp.eFull, sp.flux, sp.fps, grid0, pickDownbeats(grid0, sp.fluxLow, sp.fps, expectDrop), duration, expectDrop);
      // some tracks carry their bass on the off-beat (measured on two sunny 120 BPM takes: the low-band comb sat half a beat off). The drop is the largest step in the track and it is on a beat,
      // so the half-beat-shifted grid is tried too and wins only when its best step is clearly larger (6 dB): a fill half a beat before the drop is nearly as large as the drop, never clearly larger.
      { let phB = ph2 + period / 2, bsB = -Infinity; const c0 = phB; for (let x = c0 - 0.04; x <= c0 + 0.0401; x += 0.0025) { const v = comb(fullOn, x); if (v > bsB) { bsB = v; phB = x; } }
        const gridB: number[] = []; for (let t = ((phB % period) + period) % period; t < duration - 0.05; t += period) gridB.push(t);
        const dB = findDrop(sp.eLow, sp.eFull, sp.flux, sp.fps, gridB, pickDownbeats(gridB, sp.fluxLow, sp.fps, expectDrop), duration, expectDrop);
        if (process.env.GL_AUDIO_DEBUG) console.error(`[fast] ${tag} low-comb phase: drop ${d0.drop_s.toFixed(2)} step ${d0.jump_db}; half-beat shifted: drop ${dB.drop_s.toFixed(2)} step ${dB.jump_db}`);
        // steps are compared up to 40 dB: over that the intro is next to silent and both candidates are "sound out of nothing" (11:35 UTC: a pickup at 7.25 s read 86 dB, the real drop at 8.00 s 73 dB, and the pickup won)
        if (Math.min(40, dB.jump_db) >= Math.min(40, d0.jump_db) + 6) d0 = dB; }
      const use = grid0;
      const g: number[] = []; for (let t = d0.drop_s; t > -1e-6; t -= period) g.unshift(Math.max(0, t)); const first = g.length - 1; for (let t = d0.drop_s + period; t < duration - 0.05; t += period) g.push(t);
      return { beats: g, first, period, drop: d0 };
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

// a1: an All-In-One result the caller already has for this audio (the music library: audio/library.ts): no ssh, no new run
export async function analyze(wav: string, opts: { expectDrop?: number; hintBpm?: number; fps?: number; fast?: boolean; a1?: any } = {}): Promise<MusicInfo> {
  const [st, a1arr, loud] = await Promise.all([decode(wav), opts.fast ? Promise.resolve([null]) : opts.a1 ? Promise.resolve([opts.a1]) : allin1([wav]).catch((e) => { console.error("[audio] allin1 error", e); return [null]; }), loudness(wav)]);
  const a1 = a1arr[0];
  const x = mono(st), duration = x.length / SR;
  const sp = spectral(x, SR, 2048, 480, 150);
  const ts = trackBeats(sp.flux, sp.fps, opts.hintBpm);
  let beats: number[], bpm: number, analyzer: MusicInfo["analyzer"], note: string, sections: Section[] = [], positions: number[] = [], measured: [number, number], fastDrop: number | undefined;
  if (a1 && a1.beats?.length >= 4) {
    analyzer = "allin1"; beats = a1.beats.slice(); positions = a1.beat_positions.slice();
    const period = median(beats.slice(1).map((b: number, i: number) => b - beats[i]));
    bpm = 60 / period; measured = [beats[0], beats[beats.length - 1]];
    // the model hears no beats in a sparse intro or ring-out: continue the grid at the measured tempo so every cut has a beat to sit on
    while (beats[0] - period > -0.02) { beats.unshift(Math.max(0, beats[0] - period)); positions.unshift(((positions[0] + 2) % 4) + 1); }
    while (beats[beats.length - 1] + period < duration - 0.05) { beats.push(beats[beats.length - 1] + period); positions.push((positions[positions.length - 1] % 4) + 1); }
    sections = a1.segments.map((s: any) => ({ label: s.label, start: round(s.start), end: round(s.end) }));
    note = `All-In-One (allin1, harmonix-all ensemble, Demucs separation) on ${a1.machine || "GPU"}: bpm ${a1.bpm}, ${a1.beats.length} beats heard between ${measured[0]}s and ${measured[1]}s, grid extended to the full length at the measured tempo.`;
  } else {
    analyzer = "fallback-ts"; bpm = ts.bpm;
    beats = snapToOnset(ts.beats, ts.onset, sp.fps, 0.03); measured = [beats[0] ?? 0, beats[beats.length - 1] ?? 0];
    note = "All-In-One was not reachable for this track: beats from our own TypeScript tracker (spectral flux, autocorrelation tempo, dynamic programming), downbeats from low-band onset energy assuming 4/4, no section labels.";
    if (opts.fast) {
      // live mode (no GPU round trip): see fastGrid
      const fg = fastGrid(sp, ts, duration, opts.expectDrop, opts.hintBpm, wav.split("/").slice(-3, -2).join(""));
      const post = ts.beats.filter((b) => b >= fg.drop.drop_s - 0.1);
      beats = fg.beats; positions = fg.beats.map((_, i) => ((((i - fg.first) % 4) + 4) % 4) + 1); bpm = 60 / fg.period; analyzer = "fast-grid"; fastDrop = fg.drop.drop_s;
      measured = [post[0] ?? 0, ts.beats[ts.beats.length - 1] ?? 0];
      note = `Fast mode (live orders): All-In-One was NOT run. Tempo: the planned BPM, confirmed by our own TypeScript tracker (it measured ${ts.bpm.toFixed(2)}); beat phase from a comb over low-band onsets refined on full-band onsets; then an even 4/4 grid laid through the detected drop. No section labels. \`remeasure\` runs All-In-One on the same file later.`;
    }
  }
  let downbeats = positions.length ? beats.filter((_, i) => positions[i] === 1) : pickDownbeats(beats, sp.fluxLow, sp.fps, opts.expectDrop);
  if (!positions.length) { const first = beats.findIndex((b) => Math.abs(b - downbeats[0]) < 1e-6); positions = beats.map((_, i) => ((((i - first) % 4) + 4) % 4) + 1); }
  let d = findDrop(sp.eLow, sp.eFull, sp.flux, sp.fps, beats, downbeats, duration, opts.expectDrop);
  if (fastDrop !== undefined && Math.abs(d.drop_s - fastDrop) > 0.03) d = findDrop(sp.eLow, sp.eFull, sp.flux, sp.fps, [fastDrop], [fastDrop], duration, fastDrop);   // the grid was laid through this drop: keep it
  // a clear drop starts the phrase: when the bar lines say it is not beat 1, the bar lines move, not the drop (4/4 assumed)
  let rephased: string | undefined;
  if (!d.on_downbeat && d.jump_db >= 20 && (d as any).beat_s !== undefined) {
    const bs = (d as any).beat_s as number, k = beats.reduce((p, b, i) => (Math.abs(b - bs) < Math.abs(beats[p] - bs) ? i : p), 0);
    rephased = `bar lines moved so the drop is beat 1 (${analyzer === "allin1" ? "All-In-One" : "the fallback tracker"} had it on beat ${positions[k]}); the drop step is ${d.jump_db} dB`;
    positions = beats.map((_, i) => ((((i - k) % 4) + 4) % 4) + 1); downbeats = beats.filter((_, i) => positions[i] === 1);
  }
  if (!sections.length) sections = [{ label: "build", start: 0, end: round(d.drop_s) }, { label: "drop", start: round(d.drop_s), end: round(duration) }];
  // cross-check the two trackers where both heard beats
  let cross: MusicInfo["crosscheck"] = { ts_bpm: round(ts.bpm, 2) };
  if (analyzer === "allin1") {
    const diffs = a1.beats.map((b: number) => Math.min(...ts.beats.map((t) => Math.abs(t - b)))).filter((v: number) => v < 0.25);
    cross = { ts_bpm: round(ts.bpm, 2), allin1_bpm: a1.bpm, median_beat_diff_ms: Math.round(median(diffs) * 1000) };
  }
  // where the groove stops and the ring-out begins: the last beat that still has an attack (onset strength at least 35 % of the typical beat after the drop).
  // All-In-One usually puts its last section boundary on the same beat; when it does (within three quarters of a beat) we take its word.
  const en = energyCurve(x, SR, 0.05), body = [...en].sort((a, b) => a - b)[Math.floor(en.length * 0.75)] || 1;
  let lastLoud = en.length - 1; while (lastLoud > 0 && en[lastLoud] < 0.25 * body) lastLoud--;
  let lastAud = en.length - 1; while (lastAud > 0 && en[lastAud] < 0.03 * body) lastAud--;
  const musicEnd = (lastLoud + 1) * 0.05, audibleEnd = (lastAud + 1) * 0.05, period = 60 / bpm;
  const strength = (b: number) => { const k = Math.round(b * sp.fps); let s = 0; for (let i = k - 3; i <= k + 3; i++) s = Math.max(s, sp.flux[i] || 0); return s; };
  const after = beats.filter((b) => b > d.drop_s - 0.05 && b < d.drop_s + (duration - d.drop_s) * 0.6), ref = median(after.map(strength)) || 1;
  let endHit = [...beats].reverse().find((b) => b > d.drop_s + 2 * period && b <= musicEnd && strength(b) >= 0.35 * ref), endSrc = "last beat with an attack";
  const bounds = sections.map((s) => s.start).filter((s) => s > d.drop_s + 1.5);
  const nb = endHit !== undefined ? bounds.find((s) => Math.abs(s - endHit!) <= 0.75 * period) : undefined;
  if (nb !== undefined) { endHit = beats.reduce((p, b) => (Math.abs(b - nb) < Math.abs(p - nb) ? b : p)); endSrc = "last beat with an attack, confirmed by an All-In-One section boundary"; }
  const dropBound = analyzer === "allin1" ? sections.map((s) => s.start).find((s) => s > 0.5 && Math.abs(s - d.drop_s) <= 0.75 * period) : undefined;
  return {
    music_end_s: round(musicEnd), audible_end_s: round(audibleEnd), end_hit_s: endHit !== undefined ? round(endHit) : undefined, end_hit_source: endHit !== undefined ? endSrc : undefined,
    file: wav, duration_s: round(duration), fps: opts.fps || 30, bpm: round(bpm, 2), beats: beats.map((b) => round(b)), downbeats: downbeats.map((b) => round(b)), beat_positions: positions, sections,
    drop_s: round(d.drop_s), energy: energyCurve(x, SR, 0.05), energy_hop_s: 0.05, analyzer, analyzer_note: note, beats_measured: measured,
    drop: { ...d, drop_s: round(d.drop_s), on_downbeat: d.on_downbeat || !!rephased, ...(rephased ? { bar_lines: rephased } : {}), allin1_boundary_s: dropBound, planned_s: opts.expectDrop, error_vs_plan_s: opts.expectDrop !== undefined ? round(d.drop_s - opts.expectDrop) : undefined },
    crosscheck: cross, loudness: { lufs: loud.lufs, true_peak_db: loud.true_peak_db },
  };
}
