// sfx: ElevenLabs sound effects with a measured sync point (peak_ms). Cached library in RUNS/audio/sfx/index.json.
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { SFX_DIR, SR, ensure, exists, sha, sh } from "./paths.ts";
import { elSfx } from "./el.ts";
import { decode, writeWav, mono, findPeak, db, rmsEnv, type PeakMode, type PeakInfo } from "./dsp.ts";

export interface SfxDef { prompt: string; seconds: number; mode: PeakMode; influence?: number; level_db?: number; tail_ms?: number; max_attack_ms?: number; single?: boolean }   // max_attack_ms: a hit whose attack is longer starts audibly before the cut (its peak sits on the cut); single: one hit only, no echoes   // tail_ms: keep only this much after the peak (the model sometimes repeats a short sound)
// mode says what "the peak" means: transient = hardest hit, swell = loudest moment of the pass-by, end = where the build stops.
// level_db = target sample peak in the mix before mastering.
export const KINDS: Record<string, SfxDef> = {
  hit: { prompt: "Single hard cinematic impact hit, deep punchy boom, tight, short tail", seconds: 1.5, mode: "transient", level_db: -5, max_attack_ms: 12, single: true },
  "hit-soft": { prompt: "Single soft deep thud, felt mallet on a large drum, one hit, warm, short", seconds: 1.2, mode: "transient", level_db: -8, max_attack_ms: 12, single: true },
  "sub-drop": { prompt: "Sub bass drop impact, one deep 808 boom that pitches down, clean, no distortion", seconds: 2, mode: "transient", level_db: -11, tail_ms: 700, max_attack_ms: 15, single: false },
  braam: { prompt: "Short cinematic braam, brass and synth, powerful single hit", seconds: 2, mode: "transient", level_db: -7 },
  thump: { prompt: "Single tight kick drum thump, punchy, dry, one hit", seconds: 0.6, mode: "transient", level_db: -8, tail_ms: 350, max_attack_ms: 12, single: true },
  pop: { prompt: "Single clean bubble pop, bright, short, interface sound", seconds: 0.5, mode: "transient", level_db: -12, tail_ms: 220, max_attack_ms: 12, single: true },
  click: { prompt: "Single crisp mechanical click, camera button, dry, close", seconds: 0.5, mode: "transient", level_db: -13, tail_ms: 150, max_attack_ms: 12, single: true },
  tick: { prompt: "One tiny dry high tick, a single clock tick, very short, close, no echo, no reverb", seconds: 0.5, mode: "transient", level_db: -14, tail_ms: 110, max_attack_ms: 12, single: true },
  snap: { prompt: "Single finger snap, dry, close, crisp", seconds: 0.6, mode: "transient", level_db: -10, tail_ms: 300, max_attack_ms: 12, single: true },
  clap: { prompt: "Single tight hand clap with a short room reverb", seconds: 0.8, mode: "transient", level_db: -10, max_attack_ms: 12, single: true },
  shutter: { prompt: "Single camera shutter click, DSLR, crisp, close", seconds: 0.6, mode: "transient", level_db: -11, tail_ms: 260 },
  ding: { prompt: "Single bright bell ding, clean, pleasant, short ring", seconds: 1.5, mode: "transient", level_db: -11 },
  "glass-clink": { prompt: "Two glasses clink once, bright, clean, close", seconds: 1, mode: "transient", level_db: -11 },
  stamp: { prompt: "Rubber stamp pressed firmly on paper, one thud", seconds: 0.7, mode: "transient", level_db: -10, tail_ms: 350, max_attack_ms: 12, single: false },
  "can-open": { prompt: "Beverage can opening, one sharp crack then fizz", seconds: 1.5, mode: "transient", level_db: -10 },
  "cup-down": { prompt: "Ceramic cup set down on a wooden table, one clean knock", seconds: 0.8, mode: "transient", level_db: -11, tail_ms: 400, max_attack_ms: 12, single: false },
  whoosh: { prompt: "Fast airy whoosh passing by, clean, short transition sound", seconds: 0.8, mode: "swell", level_db: -11 },
  "whoosh-deep": { prompt: "Deep heavy cinematic whoosh pass-by, low and powerful", seconds: 1.2, mode: "swell", level_db: -10 },
  "whoosh-soft": { prompt: "Soft gentle fabric whoosh, light air movement, subtle transition", seconds: 0.8, mode: "swell", level_db: -14 },
  swish: { prompt: "Quick light swish, thin, fast, interface transition", seconds: 0.5, mode: "swell", level_db: -14 },
  paper: { prompt: "One quick paper slide, a page swiped across a table", seconds: 0.6, mode: "swell", level_db: -14 },
  shimmer: { prompt: "Bright shimmer sparkle, glittering chimes swelling, elegant", seconds: 2, mode: "swell", level_db: -13 },
  riser: { prompt: "Tension riser, rising noise and synth sweep building steadily, ends with a sudden stop", seconds: 3, mode: "end", level_db: -10 },
  "riser-short": { prompt: "Short tension riser, fast rising sweep, ends with a sudden stop", seconds: 1.5, mode: "end", level_db: -11 },
  "reverse-cymbal": { prompt: "Reverse cymbal swell building up, then cut off abruptly", seconds: 2, mode: "end", level_db: -11 },
  suck: { prompt: "Reverse whoosh, air sucked in, builds and ends abruptly", seconds: 1, mode: "end", level_db: -11 },
};

export interface SfxQuality { noise_floor_dbfs: number | null; snr_db: number | null; sustained: boolean; attack_20db_ms: number | null; repeats_ms: number[]; first_repeat_ms?: number; sound_before_hit_ms?: number; problems: string[] }
export interface SfxEntry extends PeakInfo, Partial<SfxQuality> { id: string; kind: string; file: string; prompt: string; seconds: number; level_db: number; provider: string; created_at: string; takes?: number }

/** What can be measured about an effect without ears: how far its peak stands over its own noise floor, how long its attack is, and whether a single hit repeats.
 *  noise floor = the quietest tenth of its 10 ms windows; a sound that fills its whole file (riser, sub drop, room tone) has no quiet part and gets no figure. */
export function quality(x: Float32Array, pk: PeakInfo, def?: Partial<SfxDef>): SfxQuality {
  const w = 480, lv: number[] = []; for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += x[j] * x[j]; lv.push(db(Math.sqrt(s / w))); }
  const sorted = [...lv].sort((a, b) => a - b), top = sorted[sorted.length - 1] ?? -120, floor = sorted[Math.floor(sorted.length * 0.1)] ?? -120;
  const sustained = floor > top - 25;   // the quietest tenth is within 25 dB of the loudest window: the sound fills its file
  const problems: string[] = [];
  let attack: number | null = null; const repeats: number[] = [];
  if (pk.mode === "transient") {
    const p = Math.round((pk.peak_ms / 1000) * SR), hold = Math.round(0.012 * SR); let pv = 0; for (let k = Math.max(0, p - 48); k < Math.min(x.length, p + 48); k++) pv = Math.max(pv, Math.abs(x[k]));
    let i = p, q = 0; for (; i > 0; i--) { if (Math.abs(x[i]) < 0.1 * pv) { if (++q >= hold) break; } else q = 0; }
    attack = +(((p - (i + (q >= hold ? hold : 0))) / SR) * 1000).toFixed(1);
    // repeats: after the peak, the 1 ms envelope falls under 15 % of the peak for 3 ms or more and then comes back over 35 % (within 150 ms)
    const env = rmsEnv(x.subarray(Math.max(0, p - 120), Math.min(x.length, p + Math.round(0.15 * SR))), SR, 5); let pe = 0; for (let k = 0; k < Math.min(env.length, 480); k++) pe = Math.max(pe, env[k]); pe = pe || 1e-9; let low = 0, armed = false;   // 5 ms envelope: a low boom's own cycles do not count
    for (let k = 120; k < env.length; k++) { if (env[k] < 0.1 * pe) { if (++low >= 288) armed = true; } else { if (armed && env[k] > 0.5 * pe) { repeats.push(+(((k - 120) / SR) * 1000).toFixed(1)); armed = false; } low = 0; } }
  }
  if (pk.peak_dbfs < -40) problems.push(`quiet file (peak ${pk.peak_dbfs} dBFS)`);   // a quiet file is only a problem through its noise (next line) or, this low, through 16-bit steps
  const snr = sustained ? null : +(pk.peak_dbfs - floor).toFixed(1);
  if (snr !== null && snr < 30) problems.push(`peak only ${snr} dB over its noise floor`);
  if (def?.max_attack_ms && attack !== null && attack > def.max_attack_ms) problems.push(`attack ${attack} ms (limit ${def.max_attack_ms})`);
  if (def?.single && repeats.length) problems.push(`repeats ${repeats.join(", ")} ms after the hit`);
  // a sound before the hit (a second click 64 ms early on one "tick" take): the 5 ms envelope is over a quarter of the hit's level before the attack starts. The mix does not play that part of a single hit, but a clean file is better.
  let before: number | undefined;
  if (pk.mode === "transient" && def?.single) { const p = Math.round((pk.peak_ms / 1000) * SR), env = rmsEnv(x, SR, 5); let pe = 0; for (let k = Math.max(0, p - 240); k < Math.min(env.length, p + 240); k++) pe = Math.max(pe, env[k]); const stop = p - Math.round((((attack ?? 0) + 14) / 1000) * SR); for (let k = 0; k < stop; k += 24) if (env[k] > 0.25 * pe) { before = +(((p - k) / SR) * 1000).toFixed(1); break; } }
  // a short single hit must die away: 15 dB down by the end of the part the mix plays (one "tick" take was a 0.5 s buzz)
  if (pk.mode === "transient" && def?.single && def.tail_ms && def.tail_ms <= 320) { const p = Math.round((pk.peak_ms / 1000) * SR), env = rmsEnv(x, SR, 5); let pe = 0; for (let k = Math.max(0, p - 240); k < Math.min(env.length, p + 240); k++) pe = Math.max(pe, env[k]); const at = Math.min(env.length - 1, p + Math.round((def.tail_ms / 1000) * SR)), fall = db((env[at] || 1e-9) / (pe || 1e-9)); if (fall > -15) problems.push(`does not die away (${fall.toFixed(0)} dB after ${def.tail_ms} ms)`); }
  if (before !== undefined) problems.push(`a sound ${before} ms before the hit`);
  return { noise_floor_dbfs: sustained ? null : +floor.toFixed(1), snr_db: snr, sustained, attack_20db_ms: attack, repeats_ms: repeats, first_repeat_ms: repeats[0], ...(before !== undefined ? { sound_before_hit_ms: before } : {}), problems } as SfxQuality;
}
const INDEX = `${SFX_DIR}/index.json`;
export const library = (): Record<string, SfxEntry> => { try { return JSON.parse(readFileSync(INDEX, "utf8")); } catch { return {}; } };

export async function sfx(o: { kind: string; prompt?: string; seconds?: number; mode?: PeakMode; variant?: string; remeasure?: boolean; regen?: boolean }): Promise<SfxEntry> {
  ensure(SFX_DIR);
  const def = KINDS[o.kind] || (o.prompt ? { prompt: o.prompt, seconds: o.seconds || 1, mode: o.mode || "transient" as PeakMode } : null);
  if (!def) throw new Error(`unknown sfx kind "${o.kind}" (known: ${Object.keys(KINDS).join(", ")}); pass --prompt to make a new one`);
  const prompt = o.prompt || def.prompt, seconds = o.seconds || def.seconds, mode = o.mode || def.mode;
  const id = o.kind + (o.prompt || o.variant ? "-" + sha(prompt + seconds + (o.variant || "")).slice(0, 6) : "");
  const lib = library();
  if (lib[id] && exists(lib[id].file) && !o.remeasure && !o.regen) return lib[id];
  const file = `${SFX_DIR}/${id}.wav`;
  const gen = async (influence: number) => { const raw = `${SFX_DIR}/${id}.pcm`; await elSfx({ text: prompt, duration_seconds: seconds, prompt_influence: influence }, raw); writeWav(file, await decode(raw, SR, true)); await sh(["rm", "-f", raw]); };
  const measure = async () => { const st = await decode(file), x = mono(st), pk = findPeak(x, SR, mode); return { pk, q: quality(x, pk, def) }; };
  // every take is measured: too quiet (raising it would raise its noise), peak under 30 dB over its own noise floor, a hit with a slow attack, a single hit that repeats.
  // A take with a problem is made again (three takes at most) and the take with the fewest problems is kept; what is still wrong with it is written in the index.
  const had = exists(file) && !o.regen;
  if (!had) await gen(def.influence ?? 0.55);
  let best = await measure(), takes = 1; const pen = (m: typeof best) => m.q.problems.length * 10 + (m.q.attack_20db_ms ?? 0) / 10 + Math.max(0, -30 - m.pk.peak_dbfs);
  if (!(had && o.remeasure)) for (const inf of [0.75, 0.35]) {
    if (!best.q.problems.length) break;
    copyFileSync(file, `${file}.keep`); await gen(inf); const m = await measure(); takes++;
    if (pen(m) < pen(best)) best = m; else copyFileSync(`${file}.keep`, file);
  }
  await sh(["rm", "-f", `${file}.keep`]);
  const pk = best.pk;
  const entry: SfxEntry = { id, kind: o.kind, file, prompt, seconds, level_db: def.level_db ?? -10, provider: "ElevenLabs sound effects", created_at: new Date().toISOString(), ...pk, ...best.q, ...(takes > 1 ? { takes } : {}) } as SfxEntry;
  const now = library(); now[id] = entry; writeFileSync(INDEX, JSON.stringify(now, null, 1));   // re-read: several kinds may be generated at once
  return entry;
}

/** Measure one entry's file again with the current detector and stamp the result in the index (no credits). */
export async function remeasureEntry(e: SfxEntry): Promise<SfxEntry> {
  const xs = mono(await decode(e.file)), mode = ((e.mode as string) === "bed" ? "swell" : e.mode) as PeakMode, pk = findPeak(xs, SR, mode), q = quality(xs, pk, KINDS[e.kind]);
  const entry = { ...e, ...pk, ...q, mode: e.mode } as SfxEntry, now = library(); now[e.id] = entry; writeFileSync(INDEX, JSON.stringify(now, null, 1)); return entry;
}

/** Generate (or load) the whole library, a few at a time. */
export async function buildLibrary(kinds = Object.keys(KINDS), concurrency = 4, remeasure = false): Promise<SfxEntry[]> {
  const out: SfxEntry[] = []; let i = 0;
  const lock = { p: Promise.resolve() as Promise<unknown> };
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (i < kinds.length) {
      const k = kinds[i++];
      try {
        const def = KINDS[k], file = `${SFX_DIR}/${k}.wav`;
        if (!exists(file)) { const raw = `${SFX_DIR}/${k}.pcm`; await elSfx({ text: def.prompt, duration_seconds: def.seconds, prompt_influence: def.influence ?? 0.55 }, raw); writeWav(file, await decode(raw, SR, true)); await sh(["rm", "-f", raw]); }
        // index writes are serialised
        const e = await (lock.p = lock.p.then(() => sfx({ kind: k, remeasure })));
        out.push(e as SfxEntry);
      } catch (e) { console.error(`[audio] sfx ${k} failed: ${String(e).slice(0, 200)}`); }
    }
  }));
  return out.sort((a, b) => a.kind.localeCompare(b.kind));
}
