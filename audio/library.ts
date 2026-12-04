// Music library: about 60 instrumental tracks made once (ElevenLabs Music, All-In-One beats), and "pick": fit one of them to a film without any
// ElevenLabs or All-In-One call. Night factory, 4 Dec 2026: with 100 to 300 films at once the per-film score was the bottleneck (89 analyses at once on one
// machine, a 5-request limit at ElevenLabs).
//   bun audio/cli.ts tracks --build [--only id,id] [--limit N] [--concurrency 2] [--tries 3] [--regen]     make the missing tracks (at most 2 ElevenLabs slots)
//   bun audio/cli.ts tracks --list                                                                          what is there, and how often each was used
//   bun audio/cli.ts pick --slug S [--seconds N] [--bpm B] [--mood "..."] [--prompt "..."] [--drop T]       exit 3 = no fit or library not ready (caller scores as before)
// Layout: RUNS/audio/library/<id>/{music.wav, music.mp3, music.json, allin1.json, take.json}, RUNS/audio/library/index.json, RUNS/audio/library/usage.jsonl.
// Film workers (off the box) have their own disk and get the repo every minute, nothing of RUNS/audio: the build also copies each finished track
// (music.wav, music.json, allin1.json) and the index into REPO/audio/tracks/, and pick reads from there when RUNS/audio/library has no index
// (*.wav is in .gitignore; GL_MUSIC_LIBRARY_DIR points pick somewhere else). usage.jsonl is per machine; equal use is broken by chance, so films still spread.
// A library track is longer than a film: 4 bars of sparse intro, the drop, 4 bars of full groove, a final hit and a ring-out (21 to 27 s).
// pick cuts it to the film: the front is trimmed so the drop sits on the storyboard's drop, whole or half bars are taken out of the groove so the final hit sits
// on the end card, the end is cut at the film's length. The beats are the library track's All-In-One beats moved by the same cuts (not a new run).
// To add tracks: add a variant (or a style) to STYLES below and run "tracks --build"; only missing ids are made.
import { readFileSync, writeFileSync, copyFileSync, appendFileSync, renameSync, readdirSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { AUDIO, SR, bizAudio, bizDir, ensure, exists, round, sh, sha } from "./paths.ts";
import { elMusic } from "./el.ts";
import { analyze, allin1, quickDrop, type MusicInfo } from "./analyze.ts";
import { decode, writeWav, mono, energyCurve, type Stereo } from "./dsp.ts";
import { buildPrompt, isCalm, grade } from "./score.ts";

export const LIB = `${AUDIO}/library`;
export const MIRROR = resolve(import.meta.dir, "tracks");
/** where pick reads tracks from: the box's library, or the copy that travels with the repo */
export const dataDir = () => process.env.GL_MUSIC_LIBRARY_DIR || (exists(LIB + "/index.json") ? LIB : MIRROR);
const INTRO_BARS = 4, BODY_BARS = 4, OUTRO_MS = 6000, MIN_READY = 12, MIN_FIT = 2, FIT_MARGIN = 2.5;
type Tag = [string, number];
interface Variant { bpm: number; v: string; extra?: string[]; half?: boolean; tags?: Tag[] }
interface Style { calm: boolean; segs: string[]; sound: string[]; mood: string; intro: string; drop: string; neg?: string[]; tags: Tag[]; variants: Variant[] }

// Chosen from what the storyboards of 3 Dec asked for (105 music briefs: 30 at 88 to 94 bpm, 27 at 96, 14 at 100 to 112, 32 at 120; the largest groups are
// warm acoustic lounge and chamber jazz, quiet neo-classical, neo-soul, acoustic folk, bouncy pop, dry electronic). segs are dossier.segment values ("ecom" = every ecom-* list).
export const STYLES: Record<string, Style> = {
  "acoustic-lounge": { calm: true, segs: ["bakery", "coffee-roastery", "chocolate", "florist", "candles", "ceramics", "tea", "skincare"],
    sound: ["warm acoustic lounge", "soft felt piano", "round upright bass", "brushed drums", "small-room sound, close and dry"], mood: "warm, calm and unhurried",
    intro: "a lone felt piano figure with a lot of air, a few soft upright bass notes, tension rising gently bar by bar, a brushed fill into the drop",
    drop: "the full trio enters exactly on the downbeat: round upright bass, brushed kit and warm piano chords, one soft but clear lift",
    tags: [["felt piano", 2], ["upright bass", 1.5], ["brush", 1.5], ["lounge", 2], ["acoustic", 1.5], ["unhurried", 1], ["small-room", 1], ["small room", 1], ["calm", 1], ["cosy", 1], ["cozy", 1], ["quiet", 0.5], ["warm", 0.5], ["morning", 0.5], ["trio", 1]],
    variants: [{ bpm: 96, v: "a" }, { bpm: 90, v: "a" }, { bpm: 120, v: "a", half: true, extra: ["half-time feel"] }, { bpm: 90, v: "b", extra: ["plucked nylon guitar lead"] }, { bpm: 96, v: "b", extra: ["plucked nylon guitar", "soft handclaps"] },
      { bpm: 90, v: "c", extra: ["muted vibraphone", "low warm strings"] }, { bpm: 96, v: "c", extra: ["low warm strings open up on the drop"] }, { bpm: 120, v: "b", half: true, extra: ["half-time feel", "plucked nylon guitar"] }] },
  "chamber-jazz": { calm: true, segs: ["chocolate", "jewellery", "florist", "coffee-roastery", "tea", "candles"],
    sound: ["warm chamber jazz", "felt piano", "upright bass", "soft brushed snare", "refined and elegant"], mood: "warm, refined and unhurried",
    intro: "sparse felt piano and a single upright bass line, a held breath, a soft brushed roll into the drop",
    drop: "the small combo lands exactly on the downbeat: walking upright bass, brushed drums and full warm piano voicings",
    tags: [["jazz", 2.5], ["chamber", 1.5], ["trio", 1.5], ["felt piano", 1.5], ["upright bass", 1.5], ["brush", 1.5], ["refined", 1.5], ["elegant", 1.5], ["polished", 1.5], ["gracious", 1]],
    variants: [{ bpm: 96, v: "a" }, { bpm: 92, v: "a" }, { bpm: 108, v: "a", extra: ["light swing", "plucked nylon guitar"], tags: [["swing", 2.5], ["combo", 1.5]] }, { bpm: 92, v: "b", extra: ["soft vibraphone"] },
      { bpm: 96, v: "b", extra: ["low strings open up on the drop"] }, { bpm: 108, v: "b", extra: ["small-combo lounge jazz", "light swing", "walking upright bass"], tags: [["swing", 2.5], ["combo", 1.5]] }] },
  "ambient-neoclassical": { calm: true, segs: ["ceramics", "candles", "jewellery", "florist", "skincare", "tea"],
    sound: ["minimal neo-classical ambient", "sparse felt piano", "low bowed string drone", "a lot of air", "soft sub bass"], mood: "quiet, warm and sparse",
    intro: "single felt piano notes over a low bowed tone, almost nothing, a held breath before the drop",
    drop: "one deep warm bass note lands exactly on the downbeat, then a slow full pulse of piano chords, low strings and soft sub bass, clearly fuller than the intro",
    tags: [["ambient", 2.5], ["neo-classical", 2.5], ["neoclassical", 2.5], ["modern classical", 2.5], ["classical", 1.5], ["minimal", 1.5], ["bowed", 2], ["drone", 1.5], ["air", 1], ["sparse", 1], ["quiet", 1.5], ["felt piano", 1.5], ["held breath", 1.5], ["reverent", 1], ["gallery", 1], ["slow", 1], ["mineral", 1], ["intimate", 1]],
    variants: [{ bpm: 90, v: "a" }, { bpm: 96, v: "a" }, { bpm: 120, v: "a", half: true, extra: ["counted at 120 BPM, felt in half time"] }, { bpm: 90, v: "b", extra: ["soft nylon guitar"] }, { bpm: 96, v: "b", extra: ["light electronics", "a soft warm pulse"] },
      { bpm: 90, v: "c", extra: ["one small bell tone", "warm pad"] }, { bpm: 120, v: "b", half: true, extra: ["counted at 120 BPM, felt in half time", "bowed cello melody"] }] },
  "neo-soul": { calm: true, segs: ["coffee-roastery", "chocolate", "candles", "skincare", "bakery", "craft-brewery"],
    sound: ["warm neo-soul", "electric piano chords", "round bass guitar", "laid-back head-nod drums", "vinyl warmth"], mood: "warm, close and unhurried",
    intro: "soft electric piano chords alone, a filtered hint of the beat, tension rising bar by bar, a short drum fill into the drop",
    drop: "the full head-nod groove enters exactly on the downbeat: round bass, dry kick and snare, warm electric piano",
    tags: [["neo-soul", 3], ["neo soul", 3], ["soul", 2.5], ["head-nod", 2], ["electric piano", 2], ["rhodes", 2], ["lo-fi", 1.5], ["hip-hop", 1.5], ["groove", 0.5], ["proud", 1], ["downtempo", 1], ["laid-back", 1]],
    variants: [{ bpm: 90, v: "a" }, { bpm: 96, v: "a" }, { bpm: 90, v: "b", extra: ["lo-fi hip-hop feel", "dusty drums"] }, { bpm: 96, v: "b", extra: ["70s soul groove", "clean guitar licks", "organ pad"] }, { bpm: 90, v: "c", extra: ["down-home kitchen soul", "hammond organ", "proud and warm"] }] },
  "folk": { calm: true, segs: ["bakery", "florist", "icecream", "ceramics", "tea", "candles"],
    sound: ["warm acoustic folk-pop", "fingerpicked acoustic guitar", "soft handclaps", "light live drums with brushes", "upright bass", "sunny and homemade"], mood: "warm, friendly and homely",
    intro: "a fingerpicked acoustic guitar alone, close and dry, a soft foot tap, building bar by bar into the drop",
    drop: "the band comes in exactly on the downbeat: strummed guitar, handclaps, upright bass and a light kit, full and sunny",
    tags: [["folk", 3], ["fingerpick", 2.5], ["acoustic guitar", 2], ["nylon guitar", 1], ["guitar", 1], ["handclap", 1.5], ["hand clap", 1.5], ["homely", 1], ["homemade", 1], ["handmade", 1], ["porch", 1], ["countryside", 1], ["sunlit", 1], ["sunny", 0.5], ["acoustic", 1.5], ["friendly", 0.5]],
    variants: [{ bpm: 96, v: "a" }, { bpm: 120, v: "a" }, { bpm: 108, v: "a" }, { bpm: 96, v: "b", extra: ["mandolin", "front-porch feel"] }, { bpm: 108, v: "b", extra: ["ukulele and glockenspiel", "playful"] }, { bpm: 120, v: "b", extra: ["stomps and claps", "bright strummed guitar"] }] },
  "bouncy-pop": { calm: false, segs: ["icecream", "chocolate", "bakery", "ecom", "candles"],
    sound: ["bright bouncy pop", "plucky synth and marimba", "handclaps", "round bouncy bass", "tight punchy drums", "sunny and cheeky"], mood: "bright, bouncy and playful",
    intro: "a plucky marimba hook alone with finger snaps, light and teasing, a quick fill into the drop",
    drop: "the full bouncy groove enters exactly on the downbeat: round bass, claps and kick, the hook doubled and wide",
    tags: [["bouncy", 2.5], ["bubblegum", 3], ["pop", 1.5], ["playful", 1.5], ["cheeky", 1.5], ["sunny", 1.5], ["bright", 1.5], ["cheerful", 1.5], ["scoop", 1.5], ["light on its feet", 1], ["bounce", 1.5]],
    variants: [{ bpm: 120, v: "a" }, { bpm: 96, v: "a", extra: ["playful lo-fi pop", "handmade feel"] }, { bpm: 120, v: "b", extra: ["bubblegum pop", "whistling lead synth"] }, { bpm: 120, v: "c", extra: ["playful jazz-pop", "pizzicato strings", "upright bass"] }, { bpm: 96, v: "b", extra: ["cheeky funk-pop", "muted guitar"] }] },
  "funk-disco": { calm: false, segs: ["icecream", "craft-brewery", "ecom", "chocolate"],
    sound: ["sunny disco-pop", "round funk bass guitar", "four-on-the-floor kick", "clean rhythm guitar chops", "handclaps"], mood: "cheeky, sunny and light",
    intro: "a muted rhythm guitar and hi-hat alone, filtered, the bass teasing, a snare fill into the drop",
    drop: "the full disco groove enters exactly on the downbeat: round funk bass, kick on every beat, claps and bright guitar",
    tags: [["disco", 3], ["funk", 2.5], ["funk bass", 1], ["round bass", 0.5], ["cheeky", 1], ["sunny", 1], ["party", 1.5], ["bouncy", 1], ["bounce", 1], ["playful", 1]],
    variants: [{ bpm: 120, v: "a" }, { bpm: 108, v: "a", extra: ["lo-fi funk", "clavinet"] }, { bpm: 120, v: "b", extra: ["indie-funk bounce", "dry electro drums"] }] },
  "boom-bap": { calm: false, segs: ["coffee-roastery", "craft-brewery", "ecom", "ecom-cards"],
    sound: ["dry punchy boom-bap", "crisp drum break", "round upright bass", "warm electric piano stabs", "vinyl warmth"], mood: "dry, punchy and confident",
    intro: "a dusty electric piano loop and a closed hi-hat alone, sparse and tense, a short drum fill into the drop",
    drop: "the full drum break slams in exactly on the downbeat with round bass, hard kick and cracking snare",
    tags: [["boom-bap", 3.5], ["boom bap", 3.5], ["drum break", 2.5], ["punchy", 2], ["hip-hop", 2], ["dry", 1], ["tense", 1], ["head-nod", 1]],
    variants: [{ bpm: 90, v: "a" }, { bpm: 120, v: "a", extra: ["handclaps on the backbeat"] }, { bpm: 96, v: "a" }, { bpm: 90, v: "b", extra: ["jazzy sample chops"] }] },
  "pub-band": { calm: false, segs: ["craft-brewery", "coffee-roastery", "bakery", "pizzeria"],
    sound: ["warm live band groove", "live drum kit", "funky bass guitar", "gritty guitar stabs", "hammond organ", "loose and confident"], mood: "warm, loose and a little cheeky",
    intro: "a lone gritty guitar riff and a hi-hat count, the band holding back, a tom fill into the drop",
    drop: "the full band lands exactly on the downbeat: live kit, funky bass, organ and guitar, big and confident",
    tags: [["pub", 2.5], ["band", 1.5], ["garage", 2.5], ["live kit", 2], ["live drum", 2], ["gritty", 2], ["bar band", 2], ["loose", 1.5], ["backyard", 1.5], ["swagger", 1.5], ["guitar stab", 1.5], ["confident", 0.5], ["rock", 1.5]],
    variants: [{ bpm: 96, v: "a", extra: ["garage-soul"] }, { bpm: 120, v: "a" }, { bpm: 96, v: "b", extra: ["laid-back backyard groove", "slide guitar"] }, { bpm: 120, v: "b", extra: ["indie rock drive", "bright electric guitar"] }] },
  "minimal-electronic": { calm: false, segs: ["ecom", "ecom-cards", "jewellery"],
    sound: ["minimal dry electronic", "low synth bass pulse", "small metallic ticks", "sparse half-time kick", "sub bass", "cool and precise"], mood: "dry, confident and understated",
    intro: "a dry tick on every beat and one low held synth note, nearly empty, a short riser over the last two beats before the drop",
    drop: "a sub bass hit exactly on the downbeat, then a tight confident bass pulse with kick and the tick on top",
    tags: [["electronic", 2.5], ["minimal", 1.5], ["dry", 1], ["tick", 2], ["mechanical", 2.5], ["dark", 2], ["pulse", 1.5], ["synth", 1.5], ["deadpan", 1.5], ["metallic", 1.5], ["sub bass", 1], ["exact", 1], ["precise", 1], ["understated", 1], ["cool", 1]],
    variants: [{ bpm: 120, v: "a" }, { bpm: 110, v: "a" }, { bpm: 100, v: "a" }, { bpm: 120, v: "b", extra: ["dark and mechanical", "no melody up front"] }, { bpm: 120, v: "c", extra: ["tight modern tech groove", "sidechained bass", "crisp claps"] }] },
  "nordic-electro-pop": { calm: false, segs: ["ecom", "ecom-cards", "icecream", "skincare"],
    sound: ["light Nordic electronic pop", "plucked synth", "soft sidechained pads", "tight modern drums", "warm sub bass", "bright and clean"], mood: "light, bright and modern",
    intro: "a plucked synth motif alone over an airy pad, filtered, rising bar by bar, a short riser into the drop",
    drop: "the full groove enters exactly on the downbeat: tight kick and clap, warm sub bass, the pluck wide and bright",
    tags: [["electronic pop", 2], ["electro", 2], ["nordic", 2.5], ["pluck", 1.5], ["synth", 1.5], ["modern", 1.5], ["indie", 1.5], ["bright", 1], ["clean", 1], ["fresh", 1], ["light", 0.5]],
    variants: [{ bpm: 120, v: "a" }, { bpm: 96, v: "a" }, { bpm: 96, v: "b", extra: ["glassy plucks", "airy"] }, { bpm: 120, v: "b", extra: ["modern electronic", "confident and punchy"] }] },
  "cafe-latin": { calm: false, segs: ["coffee-roastery", "icecream", "bakery", "tea", "chocolate"],
    sound: ["acoustic cafe groove", "nylon guitar", "dry hand drums and shaker", "round upright bass", "sunny and relaxed"], mood: "warm, sunny and relaxed",
    intro: "a nylon guitar figure and a soft shaker alone, loose and casual, a hand-drum fill into the drop",
    drop: "the full groove enters exactly on the downbeat: hand drums, upright bass and guitar chords, round and sunny",
    tags: [["café", 2], ["cafe", 2], ["latin", 3], ["italian", 2.5], ["coffee-bar", 2], ["coffee bar", 2], ["lounge-pop", 2], ["lounge pop", 2], ["nylon guitar", 1.5], ["sunny", 1], ["matey", 1], ["hand drum", 2], ["hand-drum", 2], ["bossa", 2.5], ["casual", 1]],
    variants: [{ bpm: 120, v: "a", extra: ["Latin-tinged"] }, { bpm: 96, v: "a", extra: ["Italian afternoon lounge jazz"] }, { bpm: 108, v: "a", extra: ["light bossa feel"] }, { bpm: 120, v: "b", extra: ["Italian coffee-bar lounge-pop", "vibraphone and organ"] }] },
  "lounge-house": { calm: true, segs: ["candles", "jewellery", "chocolate", "skincare", "ecom"],
    sound: ["downtempo lounge house", "felt piano chords", "soft round kick", "warm sub bass", "gentle shaker", "late evening, elegant"], mood: "warm, soft and elegant",
    intro: "a lone felt piano progression with a lot of room, a filtered shaker, tension rising gently into the drop",
    drop: "a soft round kick on every beat and a warm sub bass enter exactly on the downbeat under the piano, full but soft",
    tags: [["house", 3], ["downtempo", 2], ["lounge", 1.5], ["evening", 1.5], ["dj", 2], ["elegant", 1], ["soft", 0.5], ["close", 0.5]],
    variants: [{ bpm: 96, v: "a" }, { bpm: 96, v: "b", extra: ["deep and minimal", "muted electric piano"] }] },
  "festive-warm": { calm: true, segs: ["chocolate", "bakery", "candles", "florist", "coffee-roastery"],
    sound: ["warm acoustic lounge with a quiet festive feel", "felt piano", "upright bass", "soft brushes", "one quiet bell"], mood: "warm, unhurried and gently festive", neg: ["sleigh bells", "christmas jingle"],
    intro: "felt piano and a single soft bell note, quiet and close like a room in December, a brushed fill into the drop",
    drop: "the full warm trio lands exactly on the downbeat with a low string pad and one bell on the first beat",
    tags: [["festive", 2.5], ["december", 2], ["holiday", 2.5], ["christmas", 1.5], ["bell", 2], ["gift", 1.5], ["winter", 1.5], ["celebratory", 1]],
    variants: [{ bpm: 96, v: "a" }, { bpm: 92, v: "a", extra: ["celesta and low strings"] }, { bpm: 120, v: "a", extra: ["bouncy kitchen swing", "light swing"], tags: [["swing", 2]] }] },
};

export interface TrackSpec { id: string; style: string; bpm: number; half: boolean; calm: boolean; segs: string[]; tags: Tag[]; body: Record<string, unknown>; planned: { bpm: number; drop_s: number; outro_s: number }; mood: string; order: number }
export function specs(): TrackSpec[] {
  const out: TrackSpec[] = [];
  for (const [name, s] of Object.entries(STYLES)) s.variants.forEach((v, i) => {
    const bar = 240 / v.bpm, ms = (x: number) => Math.round(x * 1000), neg = ["vocals", "singing", "spoken word", ...(s.neg || [])];
    const base = [...(v.extra || []), ...s.sound, s.mood, v.bpm + " BPM", "instrumental", "music for a short premium brand film", "clean wide mix", "great production quality"];
    const chunks = [
      { text: "[Intro] {" + s.intro + "}", duration_ms: ms(INTRO_BARS * bar), positive_styles: [...base, "sparse intro that builds", "quiet and nearly empty at first", "the full band waits for the drop"], negative_styles: [...neg, "full band from the start", "loud intro", "full drum kit in the intro"] },
      { text: "[Drop] {" + s.drop + "}", duration_ms: ms(BODY_BARS * bar), positive_styles: ["the drop: the full groove enters on the first beat", s.calm ? "full but soft, warm and steady" : "big confident hook, punchy and wide", "clearly louder and fuller than the intro", v.bpm + " BPM"], negative_styles: neg },
      { text: "[Outro] {one final hit on the downbeat, then the last chord rings out for a long time and fades to silence}", duration_ms: OUTRO_MS, positive_styles: ["one final hit on the first beat", "final chord rings out", "long clean tail", "drums stop", "resolved ending"], negative_styles: neg },
    ];
    out.push({ id: name + "-" + v.bpm + v.v, style: name, bpm: v.bpm, half: !!v.half, calm: s.calm, segs: s.segs, tags: [...s.tags, ...(v.tags || [])], body: { model_id: "music_v2_5", composition_plan: { chunks } },
      planned: { bpm: v.bpm, drop_s: round(INTRO_BARS * bar), outro_s: round((INTRO_BARS + BODY_BARS) * bar) }, mood: s.mood, order: i });
  });
  return out.sort((a, b) => a.order - b.order);   // one track of every style first, then the second of each: the library is useful long before it is complete
}

// ---- files ----
const read = (p: string) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const writeAtomic = (p: string, s: string) => { const t = p + ".tmp" + process.pid + Math.random().toString(36).slice(2, 6); writeFileSync(t, s); renameSync(t, p); };
function readWav(path: string): Stereo {   // our own files only: 16-bit stereo 48 kHz with a 44-byte header (writeWav)
  const b = readFileSync(path), n = Math.floor((b.length - 44) / 4), L = new Float32Array(n), Rr = new Float32Array(n);
  for (let i = 0, o = 44; i < n; i++, o += 4) { L[i] = b.readInt16LE(o) / 32767; Rr[i] = b.readInt16LE(o + 2) / 32767; }
  return [L, Rr];
}
function readPcm(path: string): Stereo {   // ElevenLabs pcm_48000: 16-bit stereo, no header
  const b = readFileSync(path), n = Math.floor(b.length / 4), L = new Float32Array(n), Rr = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += 4) { L[i] = b.readInt16LE(o) / 32768; Rr[i] = b.readInt16LE(o + 2) / 32768; }
  return [L, Rr];
}
const FF = (process.env.GL_FFMPEG || "ffmpeg").split(" ");   // GL_FFMPEG="…/studio/tools/ffgate.sh ffmpeg" sends the small encodes to the farm (the box rule)
function ends(x: Float32Array) {   // same rule as score.ts: where the groove stops, and the last audible moment of the ring-out
  const en = energyCurve(x, SR, 0.05), lvl = [...en].sort((a, b) => a - b)[Math.floor(en.length * 0.75)] || 1;
  let last = en.length - 1; while (last > 0 && en[last] < 0.25 * lvl) last--;
  let aud = en.length - 1; while (aud > 0 && en[aud] < 0.03 * lvl) aud--;
  return { end_s: round((last + 1) * 0.05), audible_end_s: round((aud + 1) * 0.05) };
}

export interface Entry { id: string; style: string; bpm: number; half: boolean; calm: boolean; segs: string[]; tags: Tag[]; duration_s: number; drop_s: number; drop_jump_db: number; end_hit_s?: number; music_end_s?: number; audible_end_s?: number; beat_s: number; body_beats?: number; analyzer: string; ok: boolean; problems: string[]; song_id?: string; made_at?: string }
function entryOf(dir: string): Entry | null {
  const m = read(dir + "/music.json"); if (!m?.library) return null;
  const beat = 60 / m.bpm, problems: string[] = [];
  if (m.analyzer !== "allin1") problems.push("beats are not from All-In-One (" + m.analyzer + ")");
  if (!(m.drop?.jump_db >= 8)) problems.push("weak drop (" + m.drop?.jump_db + " dB)");
  if (Math.abs(m.bpm - m.library.bpm) / m.library.bpm > 0.03) problems.push("tempo " + m.bpm + " is not the asked " + m.library.bpm);
  if (m.end_hit_s === undefined) problems.push("no final hit found");
  else if (m.end_hit_s - m.drop_s < 6 * beat) problems.push("groove after the drop is under 6 beats");
  if (m.drop_s < 6) problems.push("drop before 6 s: no room to place it on a film's drop");
  if (!exists(dir + "/allin1.json") || !exists(dir + "/music.wav")) problems.push("files missing");
  return { id: m.library.id, style: m.library.style, bpm: m.bpm, half: !!m.library.half, calm: !!m.library.calm, segs: m.library.segs, tags: m.library.tags, duration_s: m.duration_s, drop_s: m.drop_s, drop_jump_db: m.drop?.jump_db,
    end_hit_s: m.end_hit_s, music_end_s: m.music_end_s, audible_end_s: m.audible_end_s, beat_s: round(beat, 4), body_beats: m.end_hit_s !== undefined ? Math.round((m.end_hit_s - m.drop_s) / beat) : undefined,
    analyzer: m.analyzer, ok: problems.length === 0, problems, song_id: m.generated?.song_id, made_at: m.library.made_at };
}
export function reindex(): Entry[] {
  ensure(LIB);
  const es = readdirSync(LIB, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "tmp").map((d) => entryOf(LIB + "/" + d.name)).filter(Boolean) as Entry[];
  es.sort((a, b) => a.id.localeCompare(b.id)); writeAtomic(LIB + "/index.json", JSON.stringify(es, null, 1));
  return es;
}
/** copy the usable tracks to REPO/audio/tracks (what the film workers get with the repo); the index is written after the files */
export function publish(): number {
  const es = (read(LIB + "/index.json") || []) as Entry[], ok = es.filter((e) => e.ok); ensure(MIRROR);
  for (const e of ok) { const d = ensure(MIRROR + "/" + e.id), s = LIB + "/" + e.id; for (const f of ["music.wav", "allin1.json", "music.json"]) { const have = (() => { try { return readFileSync(d + "/" + f).length; } catch { return -1; } })(); if (have !== readFileSync(s + "/" + f).length || f === "music.json") { copyFileSync(s + "/" + f, d + "/" + f + ".part"); renameSync(d + "/" + f + ".part", d + "/" + f); } } }
  writeAtomic(MIRROR + "/index.json", JSON.stringify(ok, null, 1));
  return ok.length;
}
export const index = (): Entry[] => read(dataDir() + "/index.json") || [];
export function usage(): { total: Record<string, number>; bySeg: Record<string, Record<string, number>> } {
  const total: Record<string, number> = {}, bySeg: Record<string, Record<string, number>> = {};
  try { for (const l of readFileSync(LIB + "/usage.jsonl", "utf8").split("\n")) { if (!l) continue; const r = JSON.parse(l); total[r.id] = (total[r.id] || 0) + 1; (bySeg[r.seg || ""] ||= {})[r.id] = ((bySeg[r.seg || ""] || {})[r.id] || 0) + 1; } } catch {}
  return { total, bySeg };
}

// ---- build ----
async function makeTrack(sp: TrackSpec, tries: number, regen: boolean): Promise<Entry | null> {
  const dir = ensure(LIB + "/" + sp.id), tmp = ensure(LIB + "/tmp"), beat = 60 / sp.bpm, bar = 4 * beat, log = (s: string) => console.error("[tracks] " + sp.id + ": " + s);
  if (!regen && exists(dir + "/music.json") && exists(dir + "/music.wav")) { const e = entryOf(dir); if (e?.analyzer === "allin1") return e; }
  type Cand = { st: Stereo; gen: Record<string, unknown>; quick: Record<string, number>; qscore: number; ok: boolean };
  let best: Cand | null = null;
  const wavPath = dir + "/music.wav";
  if (!regen && exists(wavPath) && exists(dir + "/take.json")) { const t = read(dir + "/take.json"); best = { st: readWav(wavPath), gen: t.gen, quick: t.quick, qscore: 0, ok: true }; log("take on disk, analysing again"); }
  for (let v = 0; !best?.ok && v < tries; v++) {
    const key = sha(JSON.stringify(sp.body) + "library#" + v + (regen ? Date.now() : "")), raw = tmp + "/" + key + ".pcm", t0 = Date.now();
    let r: Awaited<ReturnType<typeof elMusic>>;
    try { r = await elMusic(sp.body, raw); } catch (e: any) { log("take " + (v + 1) + " failed: " + String(e.message || e).slice(0, 200)); continue; }
    const st = readPcm(raw); try { unlinkSync(raw); } catch {}
    const q = quickDrop(st, sp.planned.drop_s, sp.bpm), e = ends(mono(st)), dur = st[0].length / SR;
    const bpmErr = Math.abs(q.bpm / sp.bpm - 1), post = e.end_s - q.drop_s, ring = Math.min(dur, e.audible_end_s) - e.end_s;
    // a library take needs: a real drop, far enough in that a film's drop (4 to 8 s) can be put on it by trimming the front, the asked tempo, at least 2.5 bars of groove after the drop, and a ring-out
    const ok = q.jump_db >= 12 && bpmErr < 0.03 && q.drop_s >= 7 && q.drop_s <= sp.planned.drop_s + bar + beat && post >= 2.5 * bar && ring >= 1.5;
    const quick = { drop_s: round(q.drop_s), jump_db: q.jump_db, bpm: round(q.bpm, 2), end_s: e.end_s, audible_end_s: e.audible_end_s, duration_s: round(dur) };
    const c: Cand = { st, gen: { cached: false, key, model: sp.body.model_id, song_id: r.song_id, generate_s: (Date.now() - t0) / 1000, try: v + 1, generated_s: round(dur) }, quick, ok,
      qscore: Math.min(40, q.jump_db) - 40 * bpmErr - 2 * Math.max(0, 7 - q.drop_s) - 2 * Math.max(0, 2.5 * bar - post) - 2 * Math.max(0, 1.5 - ring) };
    if (!best || (c.ok && !best.ok) || (c.ok === best.ok && c.qscore > best.qscore)) best = c;
    if (!ok) log("take " + (v + 1) + " weak (drop step " + q.jump_db + " dB at " + quick.drop_s + " s, plan " + sp.planned.drop_s + " s, " + quick.bpm + " BPM, groove to " + e.end_s + " s, last sound " + e.audible_end_s + " s of " + quick.duration_s + " s)" + (v + 1 < tries ? ", making another" : ""));
  }
  if (!best) { log("no take"); return null; }
  if (!best.gen.kept) {
    // the whole take is kept (the front is trimmed per film by pick); 5 ms in, and a short fade when the take ends in sound
    const [L, Rr] = best.st, n = L.length, fi = Math.round(0.005 * SR), fo = Math.round(0.3 * SR);
    for (let i = 0; i < fi; i++) { L[i] *= i / fi; Rr[i] *= i / fi; }
    if (best.quick.audible_end_s >= n / SR - 0.1) for (let i = 0; i < fo; i++) { const g = Math.cos((Math.PI / 2) * (i / fo)) ** 2, k = n - fo + i; L[k] *= g; Rr[k] *= g; }
    writeWav(wavPath, [L, Rr]); best.gen.kept = true;
    writeFileSync(dir + "/take.json", JSON.stringify({ gen: best.gen, quick: best.quick, body: sp.body }));
  }
  // All-In-One, once, on the take we keep. The machine's gate answers "queue full" when the films have its slots: wait and ask again, a library track is never stored with fallback beats.
  let a1: any = null;
  for (let i = 0; i < 8 && !a1; i++) { a1 = (await allin1([wavPath]).catch(() => [null]))[0]; if (!a1) { log("All-In-One not available, asking again in 30 s"); await new Promise((ok) => setTimeout(ok, 30000)); } }
  if (!a1) { log("All-In-One did not answer: track left without music.json, run tracks --build again"); return null; }
  writeFileSync(dir + "/allin1.json", JSON.stringify(a1));
  const m = await analyze(wavPath, { expectDrop: best.quick.drop_s, hintBpm: sp.bpm, a1 });
  m.generated = { ...best.gen, provider: "ElevenLabs Music", quick: best.quick }; m.planned = { bpm: sp.bpm, drop_s: m.drop_s, outro_s: m.end_hit_s ?? sp.planned.outro_s };
  m.quality = grade(m, m.planned); m.slug = "library/" + sp.id; m.file = wavPath; m.prompt = { ...sp.body, mood: sp.mood, sources: { library: true } };
  await sh([...FF, "-v", "error", "-y", "-i", wavPath, "-b:a", "192k", dir + "/music.mp3"]);
  (m as any).mp3 = dir + "/music.mp3"; (m as any).calm = sp.calm;
  (m as any).library = { id: sp.id, style: sp.style, bpm: sp.bpm, half: sp.half, calm: sp.calm, segs: sp.segs, tags: sp.tags, asked: sp.planned, made_at: new Date().toISOString() };
  writeFileSync(dir + "/music.json", JSON.stringify(m, null, 1));
  const e = entryOf(dir)!; log((e.ok ? "ok" : "PROBLEM (" + e.problems.join("; ") + ")") + ": " + e.duration_s + " s, " + e.bpm + " BPM, drop " + e.drop_s + " s (" + e.drop_jump_db + " dB), final hit " + e.end_hit_s + " s, last sound " + e.audible_end_s + " s, " + (best.gen.try ?? "?") + " take(s)");
  return e;
}

export async function build(o: { only?: string[]; limit?: number; concurrency?: number; tries?: number; regen?: boolean } = {}): Promise<Entry[]> {
  ensure(LIB);
  let todo = specs().filter((s) => !o.only || o.only.includes(s.id) || o.only.includes(s.style));
  if (!o.regen) todo = todo.filter((s) => entryOf(LIB + "/" + s.id)?.analyzer !== "allin1");
  if (o.limit) todo = todo.slice(0, o.limit);
  let next = 0;
  const worker = async () => { while (next < todo.length) { const sp = todo[next++]; try { await makeTrack(sp, o.tries ?? 3, !!o.regen); } catch (e: any) { console.error("[tracks] " + sp.id + ": " + String(e?.message || e).slice(0, 300)); } reindex(); publish(); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(2, o.concurrency ?? 2)) }, worker));   // never more than 2 of the 5 ElevenLabs slots: the running films need the rest
  const es = reindex(); publish();
  return es;
}

// ---- pick ----
export class NoFit extends Error {}
export interface PickOpts { slug: string; seconds?: number; bpm?: number; mood?: string; prompt?: string; drop?: number; dry?: boolean }

/** How well a track answers a music brief. Words after "no", "not", "never", "without" count against a track that has them. */
export function fit(t: Entry, want: { bpm: number; text: string; seg: string; calm: boolean }): { fit: number; why: string[] } | null {
  const err = Math.abs(t.bpm / want.bpm - 1); if (err > 0.07) return null;
  const all = want.text.toLowerCase(), negParts = all.match(/\b(no|not|never|nothing|without|rather than)\b[^.,;:]*/g) || [], neg = negParts.join(" | "), pos = all.replace(/\b(no|not|never|nothing|without|rather than)\b[^.,;:]*/g, " ");
  let s = 0; const why: string[] = [];
  for (const [w, k] of t.tags) { if (pos.includes(w)) { s += k; why.push("+" + w); } else if (neg.includes(w)) { s -= k; why.push("-" + w); } }
  s = Math.min(s, 9);
  if (t.calm === want.calm) { s += 2; why.push(want.calm ? "calm" : "lively"); } else s -= 2;
  if (want.seg && t.segs.some((x) => want.seg === x || want.seg.startsWith(x))) { s += 1.5; why.push("segment"); }
  const half = /half[- ]time/.test(pos); if (t.half) { s += half ? 2 : -1.5; if (half) why.push("half-time"); } else if (half) s -= 1;
  s -= err * 60; if (err > 0.005) why.push("tempo " + t.bpm + " for " + want.bpm);
  return { fit: round(s, 2), why };
}

interface Cut { shift_s: number; removed_beats: number; head_beats: number; c1: number; c2: number; drop_s: number; end_hit_s: number; end_err_s: number; tail_s: number }
/** Where to cut a library track for a film: front trim so the drop is on the planned drop, an even number of beats out of the groove so the final hit is on the end card, music to the last half second. */
export function planCut(m: any, planned: { drop_s: number; outro_s: number }, seconds: number, wantBeat: number): Cut | null {
  const beats: number[] = m.beats, period = 60 / m.bpm;
  let shift = m.drop_s - planned.drop_s, drop = planned.drop_s;
  if (shift < 0) { if (-shift > 1.05 * wantBeat) return null; drop = m.drop_s; shift = 0; }   // the track's drop comes a little before the plan: keep it there (the grid follows the music)
  if (m.end_hit_s === undefined) return null;
  const k0 = beats.reduce((p, b, i) => (Math.abs(b - m.drop_s) < Math.abs(beats[p] - m.drop_s) ? i : p), 0), kH = beats.reduce((p, b, i) => (Math.abs(b - m.end_hit_s) < Math.abs(beats[p] - m.end_hit_s) ? i : p), 0), H = kH - k0;
  const aud = Math.min(m.audible_end_s ?? m.duration_s, m.duration_s);
  let best: Cut | null = null, bc = Infinity;
  for (let r = 0; r <= H - 2; r += 2) {
    const kept = H - r, head = kept >= 4 ? 4 : kept, c1 = beats[k0 + head], c2 = beats[k0 + head + r], rem = c2 - c1;
    const hit = m.end_hit_s - shift - rem, last = aud - shift - rem, tail = Math.max(0, seconds - last);
    if (hit > seconds - 1.5 || tail > 0.5 || hit - drop < 2 * period - 0.05) continue;
    const cost = Math.abs(hit - planned.outro_s) + (r % 4 ? 0.12 : 0) + 3 * Math.max(0, tail - 0.3);
    if (cost < bc) { bc = cost; best = { shift_s: shift, removed_beats: r, head_beats: head, c1, c2, drop_s: drop, end_hit_s: hit, end_err_s: round(hit - planned.outro_s), tail_s: round(tail) }; }
  }
  return best;
}

/** Apply a cut to the audio and to the All-In-One result of the full track. */
function applyCut(src: Stereo, a1: any, c: Cut, seconds: number): { st: Stereo; a1: any } {
  const pre = 0.012, xf = Math.round(0.010 * SR), n = Math.round(seconds * SR), s0 = Math.max(0, Math.round(c.shift_s * SR));
  const p1 = c.removed_beats ? Math.round((c.c1 - pre) * SR) : src[0].length, p2 = Math.round((c.c2 - pre) * SR);   // the join sits 12 ms before the beat so the beat's own attack is never cut
  const out: Stereo = [new Float32Array(n), new Float32Array(n)];
  for (let ch = 0; ch < 2; ch++) {
    const x = src[ch], y = out[ch]; let o = 0;
    for (let i = s0; i < Math.min(p1, x.length) && o < n; i++) y[o++] = x[i];
    if (c.removed_beats) {
      for (let j = 0; j < xf && o - xf + j >= 0 && o - xf + j < n; j++) { const g = j / xf, k = o - xf + j; y[k] = y[k] * Math.cos((Math.PI / 2) * g) + (x[p2 - xf + j] || 0) * Math.sin((Math.PI / 2) * g); }   // 10 ms equal-power join
      for (let i = p2; i < x.length && o < n; i++) y[o++] = x[i];
    }
    const fi = Math.round((s0 ? 0.04 : 0.005) * SR), fo = Math.round(0.6 * SR);
    for (let i = 0; i < fi; i++) y[i] *= i / fi;
    for (let i = 0; i < fo; i++) y[n - fo + i] *= Math.cos((Math.PI / 2) * (i / fo)) ** 2;
  }
  const rem = c.removed_beats ? c.c2 - c.c1 : 0, f = (t: number) => (c.removed_beats && t >= c.c1 - 1e-6 ? (t < c.c2 - 1e-6 ? null : t - c.shift_s - rem) : t - c.shift_s);
  const beats: number[] = [], pos: number[] = [];
  (a1.beats as number[]).forEach((b, i) => { const t = f(b); if (t !== null && t >= 0 && t <= seconds - 0.02) { beats.push(round(t, 4)); pos.push(a1.beat_positions[i]); } });
  const clampT = (t: number) => { const v = f(t); return Math.max(0, Math.min(seconds, v === null ? c.c1 - c.shift_s : v)); };
  const segments = (a1.segments || []).map((s: any) => ({ label: s.label, start: round(clampT(s.start)), end: round(clampT(s.end)) })).filter((s: any) => s.end - s.start > 0.05);
  return { st: out, a1: { ...a1, beats, beat_positions: pos, downbeats: beats.filter((_, i) => pos[i] === 1), segments, machine: a1.machine, from_library: true } };
}

export async function pick(o: PickOpts): Promise<MusicInfo> {
  const idx = index().filter((t) => t.ok);
  const DATA = dataDir();
  if (idx.length < MIN_READY) throw new NoFit("music library not ready: " + idx.length + " usable tracks in " + DATA + " (" + MIN_READY + " needed)");
  const sb = read(bizDir(o.slug) + "/storyboard.json"), dos = read(bizDir(o.slug) + "/dossier.json");
  const { planned, seconds, mood } = buildPrompt({ slug: o.slug, seconds: o.seconds, bpm: o.bpm, mood: o.mood, prompt: o.prompt, drop: o.drop });
  const seg = String(dos?.segment || ""), text = mood + ". " + (o.prompt || sb?.music?.prompt || ""), wantBeat = 60 / planned.bpm;
  const ranked = idx.map((t) => ({ t, f: fit(t, { bpm: planned.bpm, text, seg, calm: isCalm(mood) }) })).filter((x) => x.f).map((x) => ({ t: x.t, fit: x.f!.fit, why: x.f!.why })).sort((a, b) => b.fit - a.fit);
  if (!ranked.length || ranked[0].fit < MIN_FIT) throw new NoFit("no library track fits this brief (" + planned.bpm + " BPM, best fit " + (ranked[0]?.fit ?? "none") + ")");
  const metas = new Map<string, any>(), meta = (id: string) => { if (!metas.has(id)) metas.set(id, read(DATA + "/" + id + "/music.json")); return metas.get(id); };
  const withCut = ranked.filter((x) => x.fit >= MIN_FIT).map((x) => ({ ...x, cut: meta(x.t.id) ? planCut(meta(x.t.id), planned, seconds, wantBeat) : null })).filter((x) => x.cut) as (typeof ranked[0] & { cut: Cut })[];
  if (!withCut.length) throw new NoFit("no library track can be cut to this film (" + seconds + " s, drop " + planned.drop_s + " s, end card " + planned.outro_s + " s)");
  // the good fits: within FIT_MARGIN of the best one, and the final hit within a beat and a half of the end card. Least used first (in this segment, then overall), so a segment's films do not all get the same track.
  const top = withCut[0].fit; let good = withCut.filter((x) => x.fit >= top - FIT_MARGIN && Math.abs(x.cut.end_err_s) <= 1.5 * wantBeat);
  if (!good.length) good = withCut.filter((x) => x.fit >= top - FIT_MARGIN); 
  const u = usage(), us = u.bySeg[seg] || {}, jit = new Map(good.map((x) => [x.t.id, Math.random()]));
  good.sort((a, b) => (us[a.t.id] || 0) - (us[b.t.id] || 0) || (u.total[a.t.id] || 0) - (u.total[b.t.id] || 0) || jit.get(a.t.id)! - jit.get(b.t.id)!);   // equal use: chance decides (a worker only knows its own films' picks)
  const order = [...good, ...withCut.filter((x) => !good.includes(x))].slice(0, 6), tried: unknown[] = [];
  if (o.dry) { const d: any = { planned, seconds, seg, candidates: order.map((x) => ({ id: x.t.id, fit: x.fit, why: x.why, used: u.total[x.t.id] || 0, used_in_segment: us[x.t.id] || 0, ...x.cut })), ranked: ranked.slice(0, 12).map((x) => x.t.id + " " + x.fit) }; return d; }
  const out = bizAudio(o.slug), tmp = ensure(LIB + "/tmp");
  for (const x of order) {
    const lm = meta(x.t.id), dir = DATA + "/" + x.t.id, a1 = read(dir + "/allin1.json"); if (!a1 || !exists(dir + "/music.wav")) continue;
    const src = readWav(dir + "/music.wav"), wav = tmp + "/pick-" + o.slug.replace(/[^a-z0-9._-]/gi, "_") + "-" + Math.random().toString(36).slice(2, 8) + ".wav";
    let cut = x.cut, m: MusicInfo | null = null;
    for (let pass = 0; pass < 2; pass++) {
      const r = applyCut(src, a1, cut, seconds); writeWav(wav, r.st);
      m = await analyze(wav, { expectDrop: cut.drop_s, hintBpm: x.t.bpm, a1: r.a1 });
      const late = m.drop_s - cut.drop_s;   // the measured drop of the cut track against where it was put: move the front once when it is off
      if (pass === 0 && late > 0.012 && late <= 2 * x.t.beat_s + 0.1 && cut.shift_s + late < lm.drop_s) cut = { ...cut, shift_s: cut.shift_s + late, end_hit_s: cut.end_hit_s - late, end_err_s: round(cut.end_err_s - late) }; else break;
    }
    const plannedX = { bpm: x.t.bpm, drop_s: round(cut.drop_s), outro_s: planned.outro_s };
    m!.quality = grade(m!, plannedX);
    const info = { id: x.t.id, style: x.t.style, fit: x.fit, why: x.why, front_trim_s: round(cut.shift_s), removed_beats: cut.removed_beats, removed_s: round(cut.removed_beats ? cut.c2 - cut.c1 : 0), final_hit_s: round(cut.end_hit_s), final_hit_vs_end_card_s: cut.end_err_s, used_before: u.total[x.t.id] || 0, used_before_in_segment: us[x.t.id] || 0 };
    if (!(m!.quality as any).ok) { tried.push({ ...info, rejected: m!.quality }); try { unlinkSync(wav); } catch {} continue; }
    copyFileSync(wav, out + "/music.wav"); try { unlinkSync(wav); } catch {}
    await sh([...FF, "-v", "error", "-y", "-i", out + "/music.wav", "-b:a", "192k", out + "/music.mp3"]);
    m!.slug = o.slug; m!.file = out + "/music.wav"; m!.planned = plannedX; (m as any).mp3 = out + "/music.mp3"; (m as any).calm = isCalm(mood);
    m!.prompt = { ...(lm.prompt || {}), mood, sources: { storyboard: !!sb, dossier: !!dos, library: x.t.id } };
    m!.generated = { ...(lm.generated || {}), cached: true, provider: "ElevenLabs Music", tries: 0, from_library: x.t.id };
    m!.analyzer_note += " LIBRARY TRACK " + x.t.id + ": All-In-One ran once on the full library track; these beats are that analysis moved by the cut (front trimmed " + info.front_trim_s + " s, " + cut.removed_beats + " beats taken out of the groove), not a new All-In-One run. No ElevenLabs call was made for this film.";
    (m as any).library = { ...info, asked: { bpm: planned.bpm, drop_s: planned.drop_s, outro_s: planned.outro_s, seconds, segment: seg }, others_tried: tried, candidates: order.map((y) => y.t.id + " " + y.fit) };
    writeFileSync(out + "/music.json", JSON.stringify(m, null, 1));
    ensure(LIB); appendFileSync(LIB + "/usage.jsonl", JSON.stringify({ at: new Date().toISOString(), slug: o.slug, seg, id: x.t.id, fit: x.fit, front_trim_s: info.front_trim_s, removed_beats: cut.removed_beats }) + "\n");
    return m!;
  }
  throw new NoFit("library tracks tried for this film missed the gate: " + JSON.stringify(tried).slice(0, 600));
}
