// score: an ElevenLabs instrumental built for one ad (a clear build, one drop about 40 % in, a clean ending under the end card), then analysed.
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { MUSIC_DIR, SR, bizAudio, bizDir, ensure, exists, round, sh, sha } from "./paths.ts";
import { elMusic } from "./el.ts";
import { analyze, quickDrop, type MusicInfo } from "./analyze.ts";
import { decode, writeWav, mono, energyCurve } from "./dsp.ts";

export interface ScoreOpts { slug: string; seconds?: number; mood?: string; bpm?: number; prompt?: string; raw?: string; drop?: number; tries?: number; reuse?: boolean; model?: string; variant?: string; fast?: boolean }   // fast: live mode, no All-In-One (see analyze): 7 s with one take, about 15 s when the first take misses the gate and a second is made

const SEGMENT_SOUND: Record<string, string[]> = {
  "coffee-roastery": ["warm electric piano chords", "round upright bass", "crisp boom-bap drums", "vinyl warmth"],
  bakery: ["bright acoustic guitar", "handclaps", "soft live drums", "warm and sunny"],
  "craft-brewery": ["funky bass guitar", "live drum kit", "gritty guitar stabs", "confident swagger"],
  ceramics: ["marimba and kalimba plucks", "soft felt piano", "light organic percussion", "calm and tactile"],
  sauna: ["nordic ambient pads", "deep sub bass", "wooden percussion", "slow confident pulse"],
  skincare: ["airy synth pads", "glassy plucks", "soft minimal beat", "clean and fresh"],
  florist: ["light piano", "pizzicato strings", "gentle brushed drums", "bright and delicate"],
  "bike-shop": ["driving indie drums", "bright electric guitar", "energetic bass", "forward motion"],
  "tech-launch": ["modern electronic", "tight synth plucks", "sidechained bass", "crisp punchy drums", "confident and precise"],
};
const read = (p: string) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

export function plan(seconds: number, bpm: number) {
  const beat = 60 / bpm, half = 2 * beat, bar = 4 * beat;
  const near = (target: number, step: number) => Math.round(target / step) * step;
  let drop = [4 * bar, 2 * bar, 8 * bar].find((d) => d / seconds >= 0.34 && d / seconds <= 0.47) ?? near(0.4 * seconds, bar);
  if (drop / seconds < 0.34 || drop / seconds > 0.47) drop = near(0.4 * seconds, half);
  drop = Math.max(3, drop);
  let outro = near(seconds - 3.5, bar);
  if (seconds - outro < 3 || Math.abs(outro - (seconds - 3.5)) > 0.6) outro = near(seconds - 3.5, half);
  while (seconds - outro < 3) outro -= half;
  if (outro - drop < 3) outro = drop + Math.max(3, near(3, half));
  return { bpm, drop_s: round(drop), outro_s: round(Math.min(outro, seconds - 3)) };
}

/** Turn the director's free-text music brief into styles, per-section directions and things to avoid. */
export function parseBrief(text: string) {
  const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!])\s+/).map((s) => s.trim().replace(/\.$/, "")).filter(Boolean);
  const styles: string[] = [], neg: string[] = [], dir = { intro: [] as string[], drop: [] as string[], outro: [] as string[] };
  // the brief is read in order: everything before the first mention of the drop is the intro, then the drop, then the ending.
  // one sentence often carries the whole arc ("sparse intro, a hard drop at 5 s into a full groove, an ending hit at 17 s, then silence"), so clauses are placed one by one
  let state: "intro" | "drop" | "outro" = "intro";
  const addStyles = (items: string[]) => { for (const x of items.map((y) => y.trim())) { if (/^no\s+/i.test(x)) neg.push(x.replace(/^no\s+/i, "")); else if (x.length > 2 && x.length < 120) styles.push(x); } };
  const isDrop = (p: string) => /\bdrop\b/i.test(p);
  const isOut = (p: string) => !isDrop(p) && (/\bend(s|ing)?\b|\bthins\b|\boutro\b|\bfinal\b|\bfades?\b|\bresolves?\b|\brings? out\b/i.test(p) || (state !== "intro" && /\bsilence\b/i.test(p)));
  for (const s of sentences) {
    if (/^no\b/i.test(s)) { neg.push(...s.split(/,\s*/).map((x) => x.replace(/^(and\s+)?no\s+/i, "").trim()).filter(Boolean)); continue; }
    if (/^(instrumental|\d+\s*bpm)/i.test(s) && s.length < 70) {   // "Instrumental warm lounge pop at 96 bpm": keep the genre, drop the rest
      const rest = s.replace(/^instrumental,?\s*/i, "").replace(/\b(at\s+)?\d+\s*bpm\b/gi, "").replace(/\bin \d\/\d\b/g, "").replace(/\b(about\s+)?[\d.]+\s*seconds?(\s+long)?\b/gi, "").replace(/^[\s,]+|[\s,]+$/g, "").trim();
      addStyles(rest.split(/,\s*/)); continue;
    }
    const timed = /\bseconds?\b|\b\d+(\.\d+)?\s*s\b|\bdrop\b|\bends?\b|\bfrom \d|\bintro\b|\boutro\b|\bstarts?\b|\bresolves?\b|\bstays\b/i.test(s);
    if (!timed) { addStyles(s.split(/[:,]\s*/)); continue; }
    const clauses = s.split(/,\s*/), probe = state, kinds = new Set(clauses.map((p) => (isDrop(p) ? "d" : isOut(p) ? "o" : "x")));
    state = probe;
    const parts = kinds.has("d") && kinds.size > 1 || (kinds.has("o") && kinds.has("x") && clauses.findIndex(isOut) > 0) ? clauses : [s];
    let run: string[] = [], runState = state;
    const flush = () => { if (run.length) dir[runState].push(run.join(", ")); run = []; };
    for (const p of parts) {
      const next = isDrop(p) ? "drop" : isOut(p) ? "outro" : state;
      if (next !== runState) { flush(); runState = next; }
      state = next; run.push(p.replace(/^(and\s+)?then\s+/i, ""));
    }
    flush();
  }
  const strip = (s: string) => s.replace(/\b(at exactly|from|seconds?)\s*[\d.]+(\s*to\s*[\d.]+)?(\s*seconds?)?\s*[:,]?/gi, "").replace(/\b(exactly\s+)?(at|by|around|until|for the first)\s+(about\s+|around\s+|roughly\s+|exactly\s+)?[\d.]+\s*(s|sec|secs|seconds)\b/gi, "").replace(/\s+/g, " ").replace(/\s+([,:;])/g, "$1").replace(/^[\s:,]+/, "").trim().slice(0, 190);
  return { styles: styles.slice(0, 8), neg: [...new Set(neg.map((x) => x.toLowerCase()))].slice(0, 6), intro: dir.intro.map(strip).join("; ").slice(0, 190), drop: dir.drop.map(strip).join("; ").slice(0, 190), outro: dir.outro.map(strip).join("; ").slice(0, 190) };
}

export function buildPrompt(o: ScoreOpts) {
  const sb = read(`${bizDir(o.slug)}/storyboard.json`), dos = read(`${bizDir(o.slug)}/dossier.json`);
  // the film may be a fraction of a second long of the request: never make less music than the storyboard needs
  const seconds = Math.max(o.seconds || 0, Math.ceil((sb?.duration_s || 0) * 2) / 2) || 18;
  const mood: string = o.mood || sb?.music?.mood || "confident, warm, modern, a little playful";
  const calm = isCalm(mood), hype = /energetic|bold|hype|driving|fast|punchy|loud|rock/i.test(mood);
  const bpm = o.bpm || sb?.music?.bpm || (calm ? 100 : hype ? 120 : 120);
  const p = plan(seconds, bpm), beat = 60 / bpm, toBeat = (t: number) => Math.round(t / beat) * beat;
  // the director plans the hero shot on the drop and the end card last: follow that plan when it is there
  const shots: any[] = sb?.shots || [], hero = shots.find((s) => s.role === "hero"), end = shots.find((s) => s.role === "end") || (shots.length > 2 ? shots[shots.length - 1] : null);
  const wantDrop = o.drop ?? sb?.music?.drop_s ?? hero?.t0;
  if (typeof wantDrop === "number" && wantDrop >= 3 && wantDrop <= seconds - 6) p.drop_s = round(wantDrop);
  if (end && typeof end.t0 === "number") p.outro_s = round(end.t0);
  if (seconds - p.outro_s < 3) p.outro_s = round(toBeat(seconds - 3)); if (seconds - p.outro_s < 3) p.outro_s = seconds - 3;
  if (p.outro_s - p.drop_s < 3) p.outro_s = round(Math.min(seconds - 3, p.drop_s + 3));
  const brief = o.prompt || sb?.music?.prompt ? parseBrief(o.prompt || sb.music.prompt) : null;
  const seg = brief?.styles.length ? [] : SEGMENT_SOUND[dos?.segment || (sb?.template === "tech-launch" ? "tech-launch" : "")] || [];
  const look = sb?.look ? [sb.look.motion, sb.look.summary].filter(Boolean).map((s: string) => s.split(/[.;:]/)[0].slice(0, 90)) : [];
  const base = [...(brief?.styles || []), mood.split(/[.:;]/)[0].slice(0, 140), `${bpm} BPM`, "instrumental", ...seg, ...(!brief && dos?.brand?.tone ? [String(dos.brand.tone).slice(0, 60)] : []), "music for a short premium brand film", "clean wide mix", "great production quality"];
  const neg = [...new Set(["vocals", "singing", "spoken word", ...(brief?.neg || [])])];
  const ms = (s: number) => Math.round(s * 1000);
  // one bar of spare music at the end: the model likes 4-bar phrases and often lands the drop a bar late; we then cut that bar off the front (see score)
  const margin = Math.min(4, Math.max(3, 6 * beat));   // a bar and a half: a drop that comes later than asked eats into the ending when it is trimmed
  // measured today on six tracks: the model lands the drop after 2, 4 or 8 bars, whatever the plan says. So when the plan's drop is not there, ask for the next such length and cut the extra bars off the front afterwards (preroll).
  // measured later on the live runs (96 BPM): asked for a 5 s (2 bar) intro the model put the drop at 8.75, 9.69 and 11.87 s; asked for 10 s (4 bars) it landed at 10.0 to 12.5 s. It needs about 8 s to build.
  // So the intro we ask for is the first of 2, 4, 8 bars that is at least the planned drop and at least 7.5 s.
  const bars = p.drop_s / (4 * beat), pow = [2, 4, 8].find((b) => b >= bars - 0.15 && b * 4 * beat >= 7.5);
  const preroll = o.raw || !pow || Math.abs(pow - bars) <= 0.15 || (pow - bars) > 3.05 ? 0 : round((pow - bars) * 4 * beat);
  const chunks = [
    { text: `[Intro] {${brief?.intro || "sparse and filtered, tension rising bar by bar, a drum fill into the drop"}}`, duration_ms: ms(p.drop_s + preroll), positive_styles: [...base, "sparse intro that builds", "quiet and nearly empty at first", "the full band waits for the drop", ...(brief ? [] : look.slice(0, 1))], negative_styles: [...neg, "full band from the start", "loud intro", "full drum kit in the intro"] },   // a live take (jadelino, 11:02) played the whole band from second 0.5: no build, no drop
    { text: `[Drop] {${brief?.drop || "full kick, bass and lead enter exactly on the downbeat, big confident impact"}}`, duration_ms: ms(p.outro_s - p.drop_s), positive_styles: ["the drop: the full groove enters on the first beat", calm ? "full but soft, warm and steady" : "big confident hook, punchy and wide", "clearly louder and fuller than the intro", `${bpm} BPM`], negative_styles: neg },
    { text: `[Outro] {${brief?.outro || "one final hit on the downbeat, then the last chord rings out and fades to silence"}}`, duration_ms: ms(seconds - p.outro_s + margin), positive_styles: ["final chord rings out", "long clean tail", "drums stop", "resolved ending"], negative_styles: neg },
  ];
  const body = o.raw ? { model_id: "music_v1", prompt: o.raw, music_length_ms: ms(seconds), force_instrumental: true } : { model_id: o.model || "music_v2_5", composition_plan: { chunks } };
  return { body, planned: p, seconds, margin: o.raw ? 0 : margin, preroll, mood, sources: { storyboard: !!sb, dossier: !!dos, look: !!sb?.look, director_brief: !!brief } };
}
export const isCalm = (mood: string) => /calm|gentle|soft|cozy|cosy|slow|tender|quiet|serene|minimal|unhurried|acoustic|jazz|ambient|delicate/i.test(mood) && !/energetic|hype|driving|punchy|loud/i.test(mood);

/** Where the music stops: the groove (energy under a quarter of the body level from here on) and the last audible moment of the ring-out (30 dB under the body). */
function ends(x: Float32Array) {
  const en = energyCurve(x, SR, 0.05), lvl = [...en].sort((a, b) => a - b)[Math.floor(en.length * 0.75)] || 1;
  let last = en.length - 1; while (last > 0 && en[last] < 0.25 * lvl) last--;
  let aud = en.length - 1; while (aud > 0 && en[aud] < 0.03 * lvl) aud--;
  return { end_s: round((last + 1) * 0.05), audible_end_s: round((aud + 1) * 0.05) };
}

export function grade(m: MusicInfo, planned: { bpm: number; drop_s: number }) {
  const beat = 60 / planned.bpm;
  const bpmErr = Math.abs(m.bpm - planned.bpm) / planned.bpm, dropErr = Math.abs(m.drop_s - planned.drop_s), frac = m.drop_s / m.duration_s;
  const tail = m.audible_end_s !== undefined ? round(Math.max(0, m.duration_s - m.audible_end_s)) : undefined;   // silence before the film ends
  const ok = bpmErr < 0.04 && dropErr <= beat * 1.1 && m.drop.jump_db >= 8 && frac >= 0.25 && frac <= 0.6 && (tail === undefined || tail <= 1);
  const scoreV = m.drop.jump_db - 4 * dropErr - 50 * bpmErr + (m.drop.on_downbeat ? 2 : 0) + (m.analyzer === "allin1" ? 1 : 0);
  return { ok, score: round(scoreV, 2), bpm_error_pct: round(bpmErr * 100, 2), drop_error_s: round(dropErr), drop_fraction: round(frac), drop_jump_db: m.drop.jump_db, silent_tail_s: tail };
}

export async function score(o: ScoreOpts): Promise<MusicInfo> {
  const { body, planned, seconds, margin, preroll, mood, sources } = buildPrompt(o);
  ensure(MUSIC_DIR);
  const out = bizAudio(o.slug), tries = Math.max(1, o.tries ?? 4)   /* SPEC 14:10 EET no budget modes: up to 4 takes; a further take is made only when the ones before miss the gate (drop on plan, music to the end) */, beat = 60 / planned.bpm;
  type Cand = { wav: string; gen: Record<string, unknown>; quick: { drop_s: number; jump_db: number; bpm: number; end_s?: number; audible_end_s?: number }; qscore: number; ok: boolean };
  const cands: Cand[] = [];
  for (let v = 0; v < tries; v++) {
    const key = sha(JSON.stringify(body) + (o.reuse ? "" : o.slug) + (o.variant || "") + `#${v}`), wav = `${MUSIC_DIR}/${key}.wav`, meta = `${MUSIC_DIR}/${key}.json`;
    let gen: Record<string, unknown>, quick: Cand["quick"];
    if (exists(wav) && exists(meta)) {
      // a cached take is graded again with today's detector (1 s, no credits): the stored grade may come from an older one
      const j = JSON.parse(readFileSync(meta, "utf8")), st = await decode(wav), q = quickDrop(st, planned.drop_s, planned.bpm);
      gen = { ...j.gen, cached: true }; quick = { drop_s: round(q.drop_s), jump_db: q.jump_db, bpm: round(q.bpm, 2), ...ends(mono(st)) };
    }
    else {
      const t0 = Date.now(), raw = `${MUSIC_DIR}/${key}.pcm`;
      const r = await elMusic(body, raw);
      // line the track up with the plan: when the drop comes later than planned (the pre-roll we asked for, or a bar the model added), cut that much off the front so the drop sits exactly on the planned time
      const st = await decode(raw, SR, true), n = Math.round(seconds * SR), q = quickDrop(st, planned.drop_s + preroll, planned.bpm), late = q.drop_s - planned.drop_s;
      const cut = late > 0.03 && late <= preroll + margin + beat ? Math.round(late * SR) : 0;
      const L = new Float32Array(n), Rr = new Float32Array(n); L.set(st[0].subarray(cut, cut + n)); Rr.set(st[1].subarray(cut, cut + n));
      const fi = Math.round((cut ? 0.04 : 0.005) * SR), fo = Math.round(0.6 * SR);
      for (let i = 0; i < fi; i++) { L[i] *= i / fi; Rr[i] *= i / fi; }
      for (let i = 0; i < fo; i++) { const g = Math.cos((Math.PI / 2) * (i / fo)) ** 2, k = n - fo + i; L[k] *= g; Rr[k] *= g; }
      writeWav(wav, [L, Rr]); await sh(["rm", "-f", raw]);
      gen = { cached: false, key, model: body.model_id, song_id: r.song_id, generate_s: (Date.now() - t0) / 1000, raw_drop_s: round(q.drop_s), trimmed_front_s: round(cut / SR), preroll_s: preroll, generated_s: round(st[0].length / SR) };
      // where the music stops (same rule as the full analysis): a track that ends long before the film leaves the end card in silence
      quick = { drop_s: round(q.drop_s - cut / SR), jump_db: q.jump_db, bpm: round(q.bpm, 2), ...ends(mono([L, Rr])) };
      writeFileSync(meta, JSON.stringify({ body, gen, quick }));
    }
    // fast local grade (no GPU): is there a real drop, and is it where the film needs it
    const ratio = quick.bpm / planned.bpm, bpmErr = Math.min(Math.abs(ratio - 1), Math.abs(ratio - 2), Math.abs(ratio - 0.5)), dropErr = Math.abs(quick.drop_s - planned.drop_s);
    // the film's last frame should be the music's last moment: the ring-out must still be heard 0.6 s before the end, and the groove must not stop more than 2 s before it
    // (until 11:45 UTC the only rule was "groove within 3 s", which let a take through whose music stopped 4.2 s early)
    const tail = quick.audible_end_s !== undefined ? Math.max(0, seconds - quick.audible_end_s) : 0, grooveTail = quick.end_s !== undefined ? Math.max(0, seconds - quick.end_s) : 0;
    const ok = quick.jump_db >= 12 && dropErr <= beat * 1.1 && bpmErr < 0.05 && tail <= 0.6 && grooveTail <= 2;
    cands.push({ wav, gen: { ...gen, try: v + 1 }, quick, qscore: Math.min(40, quick.jump_db) - 6 * dropErr - 40 * bpmErr - 6 * Math.max(0, tail - 0.3) - 2 * Math.max(0, grooveTail - 1.5), ok });
    if (ok) break;
    console.error(`[audio] score try ${v + 1}: weak (drop step ${quick.jump_db} dB, drop ${quick.drop_s}s vs plan ${planned.drop_s}s, ${quick.bpm} BPM, groove ends ${quick.end_s ?? "?"}s, last sound ${quick.audible_end_s ?? "?"}s of ${seconds}s)${v + 1 < tries ? ", generating another" : ""}`);
  }
  // a take that passes the gate always wins over one that does not (until 11:36 UTC the larger drop step alone could keep a failed take)
  const best = cands.reduce((a, b) => (b.ok !== a.ok ? (b.ok ? b : a) : b.qscore > a.qscore ? b : a));
  const m = await analyze(best.wav, { expectDrop: planned.drop_s, hintBpm: planned.bpm, fast: o.fast });   // All-In-One only on the take we keep (and not at all in fast mode)
  m.generated = { ...best.gen, provider: "ElevenLabs Music", tries: cands.length, quick: best.quick }; m.quality = grade(m, planned);
  copyFileSync(best.wav, `${out}/music.wav`);
  await sh(["ffmpeg", "-v", "error", "-y", "-i", `${out}/music.wav`, "-b:a", "192k", `${out}/music.mp3`]);   // the web player takes mp3
  m.slug = o.slug; m.file = `${out}/music.wav`; m.prompt = { ...body, mood, sources }; m.planned = planned; (m as any).mp3 = `${out}/music.mp3`; (m as any).calm = isCalm(mood);
  writeFileSync(`${out}/music.json`, JSON.stringify(m, null, 1));
  // the fast look that set the trim has no All-In-One beats; when the full analysis finds the drop later than planned, pull it onto the plan now
  const late = m.drop_s - planned.drop_s;
  if ((late > 0.012 && late <= 2 * beat + 0.1) || (late < -0.012 && late >= -0.35)) return remeasure({ slug: o.slug, align: true, fast: o.fast });
  return m;
}

/** Measure the music on disk again (after a detector fix), and with align pull a late drop onto the planned time by cutting the front. Costs no ElevenLabs credits. */
export async function remeasure(o: { slug: string; align?: boolean; fast?: boolean }): Promise<MusicInfo> {
  const out = bizAudio(o.slug), old = loadMusic(o.slug) as any, wav = `${out}/music.wav`;
  const planned = old.planned ?? { bpm: old.bpm, drop_s: old.drop_s, outro_s: old.end_hit_s };
  let m = await analyze(wav, { expectDrop: planned.drop_s, hintBpm: planned.bpm, fast: o.fast }), shifted = 0;
  const late = m.drop_s - planned.drop_s;
  if (o.align && ((late > 0.012 && late <= 2 * (60 / m.bpm) + 0.1) || (late < -0.012 && late >= -0.35))) {
    // late: cut the front (the end is padded with silence). a little early: put that much silence in front.
    const st = await decode(wav), n = st[0].length, cut = Math.round(late * SR), fi = Math.round(0.04 * SR);
    const L = new Float32Array(n), Rr = new Float32Array(n);
    if (cut >= 0) { L.set(st[0].subarray(cut)); Rr.set(st[1].subarray(cut)); for (let i = 0; i < fi; i++) { L[i] *= i / fi; Rr[i] *= i / fi; } }
    else { L.set(st[0].subarray(0, n + cut), -cut); Rr.set(st[1].subarray(0, n + cut), -cut); }
    writeWav(wav, [L, Rr]); shifted = cut / SR;
    await sh(["ffmpeg", "-v", "error", "-y", "-i", wav, "-b:a", "192k", `${out}/music.mp3`]);
    m = await analyze(wav, { expectDrop: planned.drop_s, hintBpm: planned.bpm, fast: o.fast });
  }
  m.generated = { ...(old.generated || {}), ...(shifted ? { realigned_front_s: round(shifted + (old.generated?.realigned_front_s || 0)) } : {}), remeasured_at: new Date().toISOString() };
  m.quality = grade(m, planned);
  m.slug = o.slug; m.file = wav; m.prompt = old.prompt; m.planned = planned; (m as any).mp3 = old.mp3 ?? `${out}/music.mp3`; (m as any).calm = old.calm ?? false;
  writeFileSync(`${out}/music.json`, JSON.stringify(m, null, 1));
  return m;
}

export function loadMusic(slug: string): MusicInfo {
  const p = `${bizAudio(slug)}/music.json`;
  if (!exists(p)) throw new Error(`no music for ${slug}: run \`bun audio/cli.ts score --slug ${slug}\` first`);
  return JSON.parse(readFileSync(p, "utf8"));
}
