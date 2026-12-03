// Greenlight editor: storyboard + shots -> Remotion props, cut list, chunk plan, render, join. Lane: editor.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync, renameSync } from 'node:fs';
import { join, resolve, isAbsolute, relative, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import type { Storyboard, Dossier, Shot } from '../../contracts/types.ts';
import type { FilmProps, FilmShot, FilmOverlay } from '../remotion/src/types.ts';
import { ensureMusicCache, pickMood, standinMix, MOODS } from './synth.ts';
import { cardText } from '../remotion/src/layout.ts';

export const REPO = resolve(import.meta.dir, '../..');
export const EDITOR = resolve(import.meta.dir, '..');
export const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
export const PROD = join(RUNS, 'prod/editor');
export const bizDir = (slug: string) => join(RUNS, 'biz', slug);
const FPS = 30;

// GL_FARM=1 (farm lane, status/farm.md): Remotion chunk renders and x264 encodes run on the idle CPUs of the Verda machines through
// factory/farm.ts, with the same argv and the same output paths. Anything the farm cannot do, or fails at, runs on the box as before.
const FARM_CLI = join(REPO, 'factory/farm.ts');
// farm lane 10:56 UTC: farm is the default after 3 ads rendered correctly on it (status/farm.md); GL_FARM=0 renders on the box.
export const farmOn = () => process.env.GL_FARM !== '0' && existsSync(FARM_CLI);
function farmArgv(cmd: string[]): string[] | null {
  if (!farmOn()) return null;
  if (cmd[0] === 'node' && /remotion/.test(cmd[1] ?? '') && cmd[2] === 'render') return ['bun', FARM_CLI, 'remotion', '--', ...cmd.slice(2)];
  if (cmd[0] === 'ffmpeg' && cmd.includes('libx264') && !cmd.includes('concat')) return ['bun', FARM_CLI, 'ffmpeg', '--', ...cmd.slice(1)];
  return null;
}
async function spawnOut(argv: string[], cwd?: string) {
  const p = Bun.spawn(argv, { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code };
}
export async function sh(cmd: string[], opts: { nice?: boolean; cwd?: string; quiet?: boolean } = {}): Promise<string> {
  const far = farmArgv(cmd);
  if (far) {
    const r = await spawnOut(far, opts.cwd);
    if (r.code === 0) return r.out + (opts.quiet ? '' : r.err);
    console.error('editor: farm call failed (' + cmd.slice(0, 3).join(' ') + '), running it on the box: ' + (r.err || r.out).slice(-300).replace(/\s+/g, ' '));
  }
  const argv = opts.nice === false ? cmd : ['nice', '-n', process.env.GL_NICE ?? '10', ...cmd];
  const p = Bun.spawn(argv, { cwd: opts.cwd, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`${cmd.slice(0, 3).join(' ')} ... exit ${code}\n${(err || out).slice(-1800)}`);
  return out + (opts.quiet ? '' : err);
}
const readJson = <T,>(p: string): T => JSON.parse(readFileSync(p, 'utf8'));

async function probe(path: string): Promise<{ w: number; h: number; dur: number }> {
  try {
    const out = await sh(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,duration:format=duration', '-of', 'json', path], { nice: false, quiet: true });
    const j = JSON.parse(out); const s = j.streams?.[0] ?? {};
    return { w: +s.width || 0, h: +s.height || 0, dur: +(s.duration ?? j.format?.duration ?? 0) || 0 };
  } catch { return { w: 0, h: 0, dur: 0 }; }
}

// ---------- look -> fonts, grade, motion ----------
const FAMILIES = ['Archivo Black', 'Archivo', 'Inter Tight', 'Space Grotesk', 'Fraunces', 'Instrument Serif', 'Anton', 'Barlow Condensed', 'JetBrains Mono'];
// Families the storyboards ask for by name (the business's own web fonts, or their open-licence look-alikes), all local in remotion/public/fonts.
const NAMED = ['Inter', 'DM Sans', 'Cormorant Garamond', 'Montserrat', 'Poppins', 'Nunito Sans', 'Assistant', 'Oswald', 'Jost', 'Open Sans', 'Source Sans 3', 'Raleway', 'Josefin Sans', 'Karla', 'Lato', 'Nunito', 'Libre Baskerville', 'Alegreya Sans', 'Ubuntu', 'Bebas Neue', 'Playfair Display', 'EB Garamond', 'Outfit', 'Work Sans', 'Rubik', 'DM Serif Display', 'League Gothic',
  'Syncopate', 'Bodoni Moda', 'Geist', 'Murecho', 'Gasoek One', 'Vidaloka', 'Funnel Display', 'Instrument Sans', 'Source Serif 4', 'Newsreader', 'Gelasio', 'Roboto', 'Arimo', 'Antonio', 'Grandstander', 'DM Mono', 'Mr De Haviland', 'Stack Sans Headline', 'Stack Sans Text'];
const ALL_FAMILIES = [...NAMED, 'Archivo Black', 'Archivo', 'Inter Tight', 'Space Grotesk', 'Fraunces', 'Instrument Serif', 'Anton', 'Barlow Condensed', 'JetBrains Mono'].sort((a, b) => b.length - a.length);
// the storyboard's own font name wins when we have that family ("Oswald", "Anton condensed poster")
const namedFont = (name?: string) => { const s = (name || '').trim().toLowerCase(); return s ? ALL_FAMILIES.find((f) => s === f.toLowerCase() || s.startsWith(f.toLowerCase() + ' ')) : undefined; };
const SERIF = new Set(['Fraunces', 'Instrument Serif', 'Cormorant Garamond', 'Libre Baskerville', 'Playfair Display', 'EB Garamond', 'DM Serif Display', 'Bodoni Moda', 'Vidaloka', 'Source Serif 4', 'Newsreader', 'Gelasio']);
const POSTER = new Set(['Anton', 'Barlow Condensed', 'Bebas Neue', 'League Gothic', 'Oswald', 'Antonio', 'Syncopate']);
const D_WEIGHT: Record<string, number> = { Fraunces: 600, 'Instrument Serif': 400, 'Cormorant Garamond': 600, 'Libre Baskerville': 400, 'Playfair Display': 600, 'EB Garamond': 500, 'DM Serif Display': 400, Anton: 400, 'Bebas Neue': 400, 'League Gothic': 400, Oswald: 600, 'Barlow Condensed': 500, 'Archivo Black': 400, Archivo: 700, 'Space Grotesk': 700, Lato: 700, 'Alegreya Sans': 700, Ubuntu: 500, 'JetBrains Mono': 700, 'Bodoni Moda': 500, Vidaloka: 400, 'Source Serif 4': 600, Newsreader: 500, Gelasio: 500, Antonio: 700, Syncopate: 700, 'Gasoek One': 400, 'Mr De Haviland': 400, 'DM Mono': 500 };
const D_SCALE: Record<string, number> = { Anton: 1.36, 'Barlow Condensed': 1.3, 'Bebas Neue': 1.36, 'League Gothic': 1.45, Oswald: 1.2, 'Instrument Serif': 1.14, 'Cormorant Garamond': 1.16, 'EB Garamond': 1.08, 'Archivo Black': 0.9, Montserrat: 0.92, Poppins: 0.92, 'JetBrains Mono': 0.84, Antonio: 1.3, Syncopate: 0.74, 'Gasoek One': 0.8, 'Mr De Haviland': 1.72, 'DM Mono': 0.84 };
function mapFont(hint: string | undefined, role: 'display' | 'text', tech: boolean): string {
  const s = (hint || '').toLowerCase();
  for (const f of FAMILIES) if (s.includes(f.toLowerCase())) return f;
  const sans = /sans|grotesk|grotesque|geometric|helvetica|inter|modern|neo|swiss|clean/.test(s);
  if (/mono|code|terminal|typewriter/.test(s)) return 'JetBrains Mono';
  if (/condensed|poster|impact|bebas|oswald|narrow|tall/.test(s)) return role === 'display' ? 'Anton' : 'Barlow Condensed';
  if (!sans && /serif|playfair|garamond|didot|bodoni|editorial|classic|tradition|elegant|literary|book/.test(s)) return role === 'display' ? (/elegant|editorial|italic|fashion|fine|thin|delicate/.test(s) ? 'Instrument Serif' : 'Fraunces') : 'Inter Tight';
  if (/black|heavy|ultra|chunky/.test(s) && role === 'display') return 'Archivo Black';
  if (sans) return role === 'display' ? (tech ? 'Space Grotesk' : 'Archivo') : 'Inter Tight';
  return role === 'display' ? (tech ? 'Space Grotesk' : 'Fraunces') : 'Inter Tight';
}
function fontsFor(sb: Storyboard, d?: Dossier): FilmProps['fonts'] {
  const tech = sb.template === 'tech-launch';
  const hintD = [sb.fonts?.display, sb.look?.type_style, d?.brand?.font_hint].filter(Boolean).join(' ');
  const display = namedFont(sb.fonts?.display) ?? mapFont(sb.fonts?.display || hintD, 'display', tech);
  const text = namedFont(sb.fonts?.text) ?? mapFont(sb.fonts?.text, 'text', tech);
  // the look's own words about type: "white tracked capitals", "light weight" (critic 11:06: sentence case and medium weight against the look)
  const ts = (sb.look?.type_style ?? '').toLowerCase();
  // the description leads with the headline style ("bold uppercase headlines ..., regular sentence-case body"), so whichever case is named first wins
  const iCaps = ts.search(/\b(all[- ]caps|all capitals|capitals|uppercase|upper[- ]case)\b/), iSent = ts.search(/\b(sentence[- ]case|lower[- ]?case|title[- ]case)\b/);
  const caps = !tech && iCaps >= 0 && (iSent < 0 || iCaps < iSent);
  const track = caps && !POSTER.has(display) && /track|letter[- ]?spac|spaced/.test(ts) ? 0.07 : undefined;
  const wAsk = !tech && /\b(light|thin|hairline|regular)\b/.test(ts) && !/\b(bold|heavy|black)\b/.test(ts) ? 400 : undefined;
  return { display, text: text === display && SERIF.has(display) ? 'Inter Tight' : text, condensed: tech ? 'Anton' : 'Barlow Condensed', mono: 'JetBrains Mono', displayItalic: display === 'Instrument Serif' && /italic/.test(hintD.toLowerCase()), displayWeight: wAsk ?? D_WEIGHT[display] ?? 600, displayTrack: track,
    // narrow faces are set larger (and in caps, like a poster) so they fill the same measure
    displayScale: D_SCALE[display] ?? 1, displayUpper: POSTER.has(display) || caps, capsByLook: caps && !POSTER.has(display) };
}
function gradeFor(sb: Storyboard): FilmProps['grade'] {
  const s = [sb.look?.grade, sb.look?.lighting, sb.look?.summary].filter(Boolean).join(' ').toLowerCase();
  let contrast = 1.05, sat = 1.03, sepia = 0, bright = 1, tint = sb.palette.accent, tintOpacity = 0.05, vignette = 0.3, grain = 0.045;
  if (/warm|golden|amber|honey|candle|sunset|cozy/.test(s)) { tint = '#ff9d4d'; tintOpacity = 0.09; sepia = 0.05; }
  if (/cool|cold|blue|nordic|crisp|steel|winter/.test(s)) { tint = '#6fa8ff'; tintOpacity = 0.08; }
  if (/muted|matte|soft|pastel|faded|desaturat|natural|gentle/.test(s)) { sat = 0.93; contrast = 1.02; }
  if (/punchy|vivid|saturated|high.contrast|bold|rich|deep/.test(s)) { sat = 1.1; contrast = 1.1; }
  if (/dark|moody|low.key|noir/.test(s)) { bright = 0.95; vignette = 0.42; contrast += 0.03; }
  if (/bright|airy|high.key|clean|light/.test(s)) { bright = 1.03; vignette = 0.18; }
  if (/grain|film|analog|35mm|kodak/.test(s)) grain = 0.08;
  if (/monochrome|black.and.white|b&w/.test(s)) sat = 0;
  if (sb.template === 'tech-launch') { grain = Math.min(grain, 0.03); }
  // The colour part of the grade is baked into every shot by ffmpeg (same chain for video takes and stills), so the browser only draws
  // the vignette and grain. That is about 2.5x faster per frame than CSS filters and blend modes in headless Chrome.
  const [tr, tg, tb] = [1, 3, 5].map((i) => parseInt((tint.length === 7 ? tint : '#808080').slice(i, i + 2), 16) / 255 - 0.5);
  const cb = (k: number) => [tr, tg, tb].map((c) => (c * tintOpacity * k).toFixed(3));
  const [rm, gm, bm] = cb(2.2), [rs, gs, bs] = cb(1.1);
  const ff = `eq=contrast=${contrast.toFixed(2)}:saturation=${(sat * (1 - sepia * 0.6)).toFixed(2)}:brightness=${(bright - 1).toFixed(3)},colorbalance=rm=${rm}:gm=${gm}:bm=${bm}:rs=${rs}:gs=${gs}:bs=${bs}`;
  return { filter: 'none', tint, tintOpacity: 0, vignette, grain, ff } as FilmProps['grade'] & { ff: string };
}

// ---------- beat grid ----------
export interface Grid { bpm: number; beats: number[]; downbeats?: number[]; drop_s?: number; source: string; music?: string; mood?: string }
function loadGrid(slug: string, sb: Storyboard, seconds: number): Grid {
  const dir = bizDir(slug);
  const cands = [sb.music?.beats_file, 'audio/grid.json', 'audio/music.json', 'audio/beats.json'].filter(Boolean).map((p) => (isAbsolute(p!) ? p! : join(dir, p!)));
  for (const p of cands) {
    if (!existsSync(p)) continue;
    try {
      const j: any = readJson(p);
      const beats: number[] = (Array.isArray(j) ? j : j.beats ?? j.beat_times ?? j.grid?.beats ?? []).map((b: any) => (typeof b === 'number' ? b : b.t ?? b.time)).filter((x: any) => typeof x === 'number');
      if (beats.length >= 4) {
        const bpm = j.bpm ?? sb.music?.bpm ?? Math.round(60 / ((beats[beats.length - 1] - beats[0]) / (beats.length - 1)));
        const music = [sb.music?.file, 'audio/music.wav'].filter(Boolean).map((f) => (isAbsolute(f!) ? f! : join(dir, f!))).find((f) => existsSync(f));
        return { bpm, beats, downbeats: j.downbeats, drop_s: typeof j.drop_s === 'number' ? j.drop_s : sb.music?.drop_s, source: 'audio-lane:' + relative(dir, p), music };
      }
    } catch {}
  }
  // stand-in: synthesised track from the mood cache, beat 0 at t = 0
  const idx = ensureMusicCache(join(PROD, 'music'));
  const mood = pickMood([sb.music?.mood, sb.music?.prompt, sb.template === 'tech-launch' ? 'tech' : ''].join(' '));
  const beat = 60 / mood.bpm;
  return { bpm: mood.bpm, beats: Array.from({ length: Math.ceil((seconds + 8) / beat) }, (_, i) => +(i * beat).toFixed(4)), drop_s: +(8 * beat).toFixed(4), source: 'standin-synth', music: idx.find((m: any) => m.mood === mood.name)?.file, mood: mood.name };
}
const nearestIdx = (beats: number[], t: number) => { let bi = 0, bd = Infinity; for (let i = 0; i < beats.length; i++) { const d = Math.abs(beats[i] - t); if (d < bd) { bd = d; bi = i; } } return bi; };

// ---------- prepare ----------
export interface Prepared { props: FilmProps; cuts: any; grid: Grid; film: string; notes: string[] }
export async function prepare(slug: string, opts: { write?: boolean } = {}): Promise<Prepared> {
  const dir = bizDir(slug); const film = join(dir, 'film'); const notes: string[] = [];
  if (!existsSync(join(dir, 'storyboard.json'))) throw new Error(`no storyboard.json in ${dir}`);
  const sb = readJson<Storyboard>(join(dir, 'storyboard.json'));
  const d: Dossier | undefined = existsSync(join(dir, 'dossier.json')) ? readJson<Dossier>(join(dir, 'dossier.json')) : undefined;
  const tech = sb.template === 'tech-launch';
  // paths handed to the browser are relative to the biz dir; a file elsewhere under RUNS is served through /__abs/
  const rel = (p?: string) => { if (!p) return undefined; if (/^https?:/.test(p)) return p; const abs = isAbsolute(p) ? p : join(dir, p); if (!existsSync(abs)) return undefined; const r = relative(dir, abs); return r.startsWith('..') ? '__abs/' + encodeURIComponent(abs) : r; };
  const abs = (r: string) => (r.startsWith('__abs/') ? decodeURIComponent(r.slice(6)) : join(dir, r));
  const shots = [...(sb.shots ?? [])].sort((a, b) => a.t0 - b.t0);
  const pool = (d?.images ?? []).filter((i) => i.kind !== 'logo' && rel(i.file)).sort((a, b) => (a.kind === 'product' ? 0 : 1) - (b.kind === 'product' ? 0 : 1) || b.w * b.h - a.w * a.h).map((i) => rel(i.file)!);
  if (!pool.length && existsSync(join(dir, 'assets'))) for (const f of readdirSync(join(dir, 'assets'))) if (/\.(jpe?g|png|webp)$/i.test(f) && !/logo/i.test(f)) pool.push('assets/' + f);
  let poolI = 0;

  // timing on the beat grid
  const wantTotal = Math.max(sb.duration_s || 0, shots.reduce((m, s) => Math.max(m, s.t0 + s.dur), 0));
  const grid = loadGrid(slug, sb, wantTotal);
  const B = [...grid.beats]; const bl = 60 / grid.bpm; while (B[B.length - 1] < wantTotal + 12) B.push(+(B[B.length - 1] + bl).toFixed(4));
  const bounds: number[] = [0]; let idx = nearestIdx(B, 0); if (B[idx] > 0.2) idx = -1;   // film starts at 0 even if beat 0 is later
  for (const s of shots) {
    const minB = s.type === 'type' || tech ? 1 : 2;
    let next = s.beats ? idx + Math.max(1, Math.round(s.beats)) : Math.max(idx + minB, nearestIdx(B, s.t0 + s.dur));
    idx = next; bounds.push(B[idx]);
  }
  // put the nearest cut exactly on the drop
  if (grid.drop_s != null && bounds.length > 2) { let bi = 1, bd = Infinity; for (let i = 1; i < bounds.length - 1; i++) { const dd = Math.abs(bounds[i] - grid.drop_s); if (dd < bd) { bd = dd; bi = i; } } if (bd > 0.01 && bd <= 1.2 && grid.drop_s > bounds[bi - 1] + bl * 0.9 && grid.drop_s < bounds[bi + 1] - bl * 0.9) { notes.push(`cut ${bi} moved ${bd.toFixed(2)} s onto the drop`); bounds[bi] = grid.drop_s; } }
  const shotsEnd = bounds[bounds.length - 1];
  const last = shots[shots.length - 1];
  const lastIsEnd = !!last && (last.overlay?.kind === 'cta' || (last.type === 'mg' && !last.source_image && !last.file && /end|cta|card/i.test(last.id + ' ' + (last.prompt ?? ''))));
  let endFrom = shotsEnd, endDur = Math.max(0, (sb.duration_s || 0) - shotsEnd);
  if (lastIsEnd) { endFrom = bounds[bounds.length - 2]; endDur = shotsEnd - endFrom; }
  else { const beatsEnd = Math.max(Math.ceil(2.3 / bl), Math.min(Math.round(endDur / bl), Math.floor(3.6 / bl))); endDur = beatsEnd * bl; }
  const total = endFrom + endDur;
  const fr = (t: number) => Math.round(t * FPS);

  const out: FilmShot[] = [];
  const grade = gradeFor(sb) as FilmProps['grade'] & { ff: string }; const gradeFF = grade.ff; const jobs: Promise<void>[] = [];
  // two shots may share one source: each output is made once per call, through a tmp name unique to this process, then renamed
  const once = new Map<string, Promise<void>>();
  const make = (o: string, f: (tmp: string) => Promise<unknown>): Promise<void> => {
    if (!once.has(o)) once.set(o, (async () => {
      const dst = join(dir, o); if (existsSync(dst)) return; mkdirSync(dirname(dst), { recursive: true });
      const tmp = dst.replace(/(\.[a-z0-9]+)$/i, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}$1`);
      try { await f(tmp); renameSync(tmp, dst); } finally { rmSync(tmp, { force: true }); }
    })());
    return once.get(o)!;
  };
  for (const [i, s] of shots.entries()) {
    if (lastIsEnd && i === shots.length - 1) break;
    const from = fr(bounds[i]), dur = fr(bounds[i + 1]) - from;
    const review = s.overlay?.evidence_id ? d?.reviews?.find((r) => r.evidence_id === s.overlay!.evidence_id) : undefined;
    let overlay: FilmOverlay | undefined = s.overlay && s.overlay.kind !== 'none' ? { kind: s.overlay.kind, text: s.overlay.text, attribution: s.overlay.attribution ?? review?.author, rating: review?.rating, source: review?.source } : undefined;
    if (overlay?.kind === 'quote' && overlay.attribution && overlay.source && overlay.attribution.toLowerCase().includes(overlay.source.toLowerCase())) overlay.source = undefined;
    if (overlay?.kind === 'stars') { overlay.rating = d?.signals?.rating; overlay.reviewCount = d?.signals?.review_count; if (!overlay.rating) notes.push(`${s.id}: stars overlay without a rating in the dossier, shown as a title or dropped`); }
    const base: FilmShot = { id: s.id, index: i, from, dur, kind: 'still', camera: normCamera(s.camera), overlay };
    // a pure type shot the board wants on its own card stays typography even when a take was rendered for it
    const video = s.type === 'type' && s.overlay?.place === 'card' ? undefined : [s.file, `shots/${s.id}.mp4`, ...(s.candidates ?? []).slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).map((c) => c.file)].map(rel).find((p) => p && /\.(mp4|mov|webm)$/i.test(p));
    if (video) {
      const pr = await probe(abs(video));
      if (pr.w) {
        // conform + grade once: 1080x1920 cover crop, 30 fps, the film's colour chain
        const st = statSync(abs(video)); const o = `film/media/${s.id}-${createHash('sha1').update(video + st.size + st.mtimeMs + gradeFF).digest('hex').slice(0, 8)}.mp4`;
        const vsrc = abs(video);
        jobs.push(make(o, (tmp) => sh(['ffmpeg', '-y', '-v', 'error', '-i', vsrc, '-vf', `scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,fps=30,${gradeFF},format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-g', '15', tmp], { nice: false })));
        out.push({ ...base, kind: 'video', src: o, srcDur: pr.dur, w: 1080, h: 1920 }); continue;
      }
      notes.push(`${s.id}: ${video} unreadable, falling back`);
    }
    // a logo sting: the brand's own mark set large on the page colour (never cropped, never zoomed like a photo)
    if (s.type !== 'still' && s.type !== 'screen' && s.source_image && /(^|\/)logo[^/]*\.(png|svg|webp|jpe?g)$/i.test(s.source_image) && (!s.overlay || s.overlay.kind === 'none' || !s.overlay.text)) { out.push({ ...base, kind: 'type', text: '', logo: true, overlay: undefined }); continue; }
    if (s.type === 'type' || (s.type === 'mg' && (!rel(s.source_image) || s.overlay?.kind === 'quote'))) {
      // the director's layout brief for a card may name its colour ("Static deep red #a7091f card"): honour it when it is not the page colour
      const hex = [s.camera, s.prompt].filter(Boolean).join(' ').match(/#[0-9a-fA-F]{6}\b/g)?.[0];
      out.push({ ...base, kind: 'type', text: s.overlay?.text || sb.hook, fill: hex && hex.toLowerCase() !== (sb.palette?.bg ?? '').toLowerCase() ? hex : undefined }); continue;
    }
    let img = rel(s.source_image);
    const missing = s.type !== 'still' && s.type !== 'screen';
    if (!img && pool.length) { img = pool[poolI++ % pool.length]; }
    if (!img) { notes.push(`${s.id}: no take and no image, rendered as type`); out.push({ ...base, kind: 'type', text: s.overlay?.text || sb.hook || d?.name || sb.end_card.headline, overlay: undefined, fallback: true }); continue; }
    if (missing) notes.push(`${s.id}: ${s.type} take missing, moving still of ${img}`);
    let pr = /^https?:/.test(img) ? { w: 0, h: 0, dur: 0 } : await probe(abs(img));
    // big photos are scaled once to what the frame needs (cover x 1.3), so every browser tab decodes a small JPEG instead of a 2400 px PNG
    if (pr.w && s.type !== 'screen') {
      // stills get the same colour chain, and big photos are scaled once to what the frame needs (cover x 1.3)
      const k = Math.min(1, Math.max(1080 / pr.w, 1920 / pr.h) * 1.3);
      const w2 = Math.round((pr.w * k) / 2) * 2, h2 = Math.round((pr.h * k) / 2) * 2; const o = `film/media/${img.replace(/[^a-z0-9.]+/gi, '_').slice(-60)}-${w2}-${createHash('sha1').update(gradeFF).digest('hex').slice(0, 6)}.jpg`;
      const src = abs(img);
      jobs.push(make(o, (tmp) => sh(['ffmpeg', '-y', '-v', 'error', '-i', src, '-vf', `scale=${w2}:${h2}:flags=lanczos,${gradeFF}`, '-frames:v', '1', '-q:v', '2', tmp], { nice: false })));
      img = o; pr = { w: w2, h: h2, dur: 0 };
    } else if (pr.w && pr.w > 1400) {
      const w2 = 1400, h2 = Math.round((pr.h * 1400) / pr.w / 2) * 2; const o = `film/media/${img.replace(/[^a-z0-9.]+/gi, '_')}-${w2}.jpg`;
      { const src = abs(img); jobs.push(make(o, (tmp) => sh(['ffmpeg', '-y', '-v', 'error', '-i', src, '-vf', `scale=${w2}:${h2}:flags=lanczos`, '-frames:v', '1', '-q:v', '2', tmp], { nice: false }))); }
      img = o; pr = { w: w2, h: h2, dur: 0 };
    }
    out.push({ ...base, kind: s.type === 'screen' ? 'screen' : 'still', src: img, w: pr.w || undefined, h: pr.h || undefined, fallback: missing || undefined });
  }
  let logo = rel(d?.brand?.logo) ?? (existsSync(join(dir, 'assets')) ? readdirSync(join(dir, 'assets')).filter((f) => /^logo\.(png|svg|webp|jpe?g)$/i.test(f)).map((f) => 'assets/' + f)[0] : undefined);
  // logos often come as a small mark in a big square: trim the margin so it can be set large
  if (logo && /\.(png|webp)$/i.test(logo)) { const lsrc = abs(logo); const o = `film/media/logo-trim-${createHash('sha1').update(lsrc + statSync(lsrc).size).digest('hex').slice(0, 6)}.png`; try { await make(o, (tmp) => sh(['convert', lsrc, '-trim', '+repage', tmp], { nice: false })); if (existsSync(join(dir, o))) logo = o; } catch {} }
  let logoW: number | undefined, logoH: number | undefined;
  let logoLum: number | undefined, logoOpaque: number | undefined;
  if (logo && !/\.svg$/i.test(logo)) {
    const lp = await probe(abs(logo)); if (lp.w) { logoW = lp.w; logoH = lp.h; }
    // the logo's own colour (opaque pixels only) and how much of it is see-through, so the film can tell when it would vanish on the page
    try {
      const txt = await sh(['convert', abs(logo), '-resize', '40x40!', '-colorspace', 'sRGB', '-depth', '8', 'txt:-'], { nice: false, quiet: true });
      let n = 0, on = 0, sum = 0;
      for (const m of txt.matchAll(/#([0-9A-Fa-f]{6})([0-9A-Fa-f]{2})?/g)) { n++; const a = m[2] ? parseInt(m[2], 16) : 255; if (a < 128) continue; on++; const [r, g, b] = [0, 2, 4].map((i) => { const c = parseInt(m[1].slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); sum += 0.2126 * r + 0.7152 * g + 0.0722 * b; }
      if (n && on) { logoOpaque = +(on / n).toFixed(3); logoLum = +(sum / on).toFixed(3); }
    } catch {}
  }
  await Promise.all(jobs);
  const bf = bl * FPS;
  // ---- first second (director 13:05 #4): a bare type card as shot 1 becomes the hook over the first take, and that take plays on ----
  if (out.length > 1 && out[0].kind === 'type' && !out[0].logo && !out[0].fallback && shots[0]?.overlay?.place !== 'card' && (out[1].kind === 'video' || out[1].kind === 'still') && (!out[0].overlay || out[0].overlay.kind === 'quote' || out[0].overlay.kind === 'title')) {
    const a = out[0], b = out[1]; const tot = a.dur + b.dur; const ov: FilmOverlay = { ...(a.overlay ?? { kind: 'title' }), text: a.text ?? a.overlay?.text };
    const need = (tot + 16) / FPS, have = b.srcDur ?? need;
    if (b.kind === 'still') { out[0] = { ...b, id: a.id, from: a.from, dur: a.dur, overlay: ov, span: { off: 0, total: tot }, hookOver: true }; out[1] = { ...b, span: { off: a.dur, total: tot }, cont: true }; }
    else if (have >= need * 0.55) { const rate = have >= need ? 1 : +Math.max(0.5, (have - 0.04) / need).toFixed(4); out[0] = { ...b, id: a.id, from: a.from, dur: a.dur, overlay: ov, rate, startAt: 0, hookOver: true }; out[1] = { ...b, rate, startAt: +((a.dur / FPS) * rate).toFixed(4), cont: true }; }
    if (out[0].hookOver) notes.push(`${a.id}: the opening type card is set over the first take (${b.id}), which plays on under it: no bare card in the first second`);
  }
  // ---- where type sits (director 13:05 #2, 13:20): never over the product. The board's overlay.place wins; else the calmer band of the
  // picture gets a small solid plate; when both bands are busy (the product fills the frame) the line moves to its own card after the take ----
  const bandsOf = async (s: FilmShot): Promise<{ top: number; bottom: number; mid: number } | null> => {
    if (!s.src || /^https?:/.test(s.src)) return null;
    try {
      const at = s.kind === 'video' ? ['-ss', ((s.startAt ?? 0) + Math.min((s.srcDur ?? 2) * 0.4, 1.2)).toFixed(2)] : [];
      const pr = Bun.spawn(['ffmpeg', '-v', 'error', ...at, '-i', abs(s.src), '-vf', 'scale=54:96:force_original_aspect_ratio=increase,crop=54:96,format=gray', '-frames:v', '1', '-f', 'rawvideo', '-'], { stdout: 'pipe', stderr: 'ignore' });
      const buf = new Uint8Array(await new Response(pr.stdout).arrayBuffer()); await pr.exited; if (buf.length < 54 * 96) return null;
      const band = (r0: number, r1: number) => { let sum = 0, n = 0; for (let r = r0; r < r1; r++) for (let c = 4; c < 46; c++) { const i = r * 54 + c; sum += Math.abs(buf[i] - buf[i + 1]) + Math.abs(buf[i] - buf[i + 54]); n++; } return +(sum / n).toFixed(2); };
      return { top: band(12, 32), mid: band(32, 54), bottom: band(54, 75) };       // rows of 20 px: plate bands inside the safe area, and the middle
    } catch { return null; }
  };
  const BUSY = +(process.env.GL_BUSY || 9);
  for (let i = 0; i < out.length; i++) {
    const s = out[i]; if (s.kind === 'type' || !s.overlay || !(s.overlay.text || s.overlay.kind === 'stars')) continue;
    const asked = shots.find((x) => x.id === s.id)?.overlay?.place;
    const smallStill = s.kind === 'still' && !!s.w && !!s.h && Math.max(1080 / s.w, 1920 / s.h) > 1.9;     // set as a photo card: free page below it
    const e = s.kind === 'screen' || smallStill ? null : await bandsOf(s); if (e) s.busy = e;
    const calmer: 'top' | 'bottom' = e && e.top < e.bottom * 0.8 ? 'top' : 'bottom';
    let place: 'top' | 'bottom' | 'card' = asked ?? calmer;
    if (!asked && e && i > 0 && !s.hookOver && s.overlay.kind !== 'stars' && Math.min(e.top, e.bottom) > BUSY) place = 'card';
    if (place === 'card') {
      let cd = Math.round(Math.max(1, Math.ceil((s.overlay.kind === 'quote' ? 50 : 34) / bf)) * bf);
      if (asked && s.dur - cd < 24) cd = Math.round(Math.max(1, Math.round(s.dur / 2 / bf)) * bf);      // the board asked: half and half on a beat
      if (s.dur - cd >= 24 && cd >= 24) {
        const card: FilmShot = { id: s.id + '-card', index: s.index, from: s.from + s.dur - cd, dur: cd, kind: 'type', text: s.overlay.text, overlay: { ...s.overlay, place: undefined } };
        notes.push(`${s.id}: ${asked ? 'the board asks for a card' : `the picture is busy in both bands (top ${e!.top}, bottom ${e!.bottom})`}: the line is on its own card for the last ${(cd / FPS).toFixed(2)} s, nothing over the product`);
        s.dur -= cd; s.overlay = undefined; out.splice(i + 1, 0, card); i++; continue;
      }
      place = calmer; notes.push(`${s.id}: too short for a take and a card, the line is on a plate in the calmer band (${calmer})`);
    }
    s.overlay.place = place;
  }
  // ---- transitions: a punch on the drop, a push on every second other cut (at most three), plain cuts with a settle elsewhere ----
  const dropF = grid.drop_s != null && grid.drop_s < total ? fr(grid.drop_s) : undefined;
  { let k = 0, n = 0; for (let i = 1; i < out.length; i++) { const s = out[i]; if (s.cont) continue; if (dropF != null && Math.abs(s.from - dropF) <= 1) { if (s.kind !== 'type') s.trans = 'punch'; continue; } if (k++ % 2 === 0 && n < 3) s.trans = n++ % 2 ? 'push-up' : 'push'; } }
  const lookWords = [sb.look?.motion, sb.look?.type_style].filter(Boolean).join(' ');
  const props: FilmProps = {
    slug, template: sb.template ?? (d?.kind === 'tech' ? 'tech-launch' : 'smb-product'), fps: FPS, width: 1080, height: 1920, durationInFrames: fr(total), base: '',
    palette: sb.palette ?? { bg: '#111111', fg: '#f5f2ea', accent: d?.brand?.colors?.[0] ?? '#e0b04a' },
    fonts: fontsFor(sb, d), grade, motion: tech || /fast|snappy|punchy|quick|kinetic|energetic|hard cut/i.test(sb.look?.motion ?? '') ? 'snappy' : 'calm',
    typeMotion: tech || /snap|hard (masked|ease|cut)|masked slide|no fades|dead still|on the beat|punch|stamp/i.test(lookWords) ? 'snap' : 'soft',
    brand: { name: d?.name ?? sb.slug, url: sb.end_card?.url ?? d?.url ?? '', logo, logoW, logoH, logoLum, logoOpaque, rating: d?.signals?.rating, reviewCount: d?.signals?.review_count },
    shots: out, end: { from: fr(endFrom), dur: fr(total) - fr(endFrom), headline: sb.end_card?.headline ?? d?.name ?? '', cta: sb.end_card?.cta ?? '', url: sb.end_card?.url ?? d?.url ?? '' },
    locale: d?.language,
    beatFrame: bl * FPS, dropFrame: dropF,
  };
  // poster: a product frame with the hook on it (the first shot that has a picture), not a bare type card
  { const ps = out.find((s) => s.kind !== 'type' && s.overlay?.text) ?? out.find((s) => s.kind === 'video' || s.kind === 'still') ?? out.find((s) => s.overlay?.kind === 'quote') ?? out[0];
    if (ps) props.posterFrame = Math.min(props.durationInFrames - 1, ps.from + Math.max(1, Math.min(ps.dur - 3, Math.round(Math.max(24, ps.dur * 0.6))))); }
  // cut list for the audio lane: every cut and type hit, in seconds and frames
  const cl: { t: number; frame: number; kind: string; shot?: string; note?: string }[] = [];
  const push = (t: number, kind: string, shot?: string, note?: string) => cl.push({ t: +t.toFixed(4), frame: fr(t), kind, shot, note });
  out.forEach((s, i) => {
    const t = s.from / FPS;
    // a continued take is not a cut (the picture runs on under the hook), so no cut effect lands there
    if (i > 0 && !s.cont) push(t, grid.drop_s != null && Math.abs(t - grid.drop_s) < 0.02 ? 'drop' : 'cut', s.id, s.trans);
    if (s.kind === 'type' && !s.logo) {
      // same layout maths as the TypeCard component: one hit per line as it lands
      const c = cardText(props, s.overlay?.kind, s.text ?? s.overlay?.text ?? ''); const main = c.main;
      const step = Math.max(4, Math.min(props.beatFrame, (s.dur * 0.5) / Math.max(1, main.lines.length))); const first = s.from === 0 ? -6 : -2;
      const n = main.lines.length + (c.second ? 1 : 0);
      for (let k = 0; k < n; k++) { const f = first + k * step; if (f > 0) push(t + f / FPS, 'type_hit', s.id, k < main.lines.length ? main.lines[k] : c.second!); }
    }
    else if (s.overlay?.kind === 'quote' || s.overlay?.kind === 'title') push(t + 4 / FPS, 'type_hit', s.id, s.overlay.kind);
    else if (s.overlay?.kind === 'price' || s.overlay?.kind === 'stars') push(t + 8 / FPS, 'type_hit', s.id, s.overlay.kind);
  });
  const eb = Math.max(8, Math.min(props.beatFrame, props.end.dur / 5));
  push(props.end.from / FPS, 'end_card'); push((props.end.from + eb) / FPS, 'type_hit', undefined, 'url'); push((props.end.from + 2 * eb) / FPS, 'type_hit', undefined, 'cta');
  const cuts = { slug, fps: FPS, duration_s: +(props.durationInFrames / FPS).toFixed(4), bpm: grid.bpm, grid_source: grid.source, drop_s: grid.drop_s, cuts: cl.sort((a, b) => a.t - b.t) };
  if (opts.write !== false) {
    mkdirSync(film, { recursive: true });
    writeFileSync(join(film, 'props.json'), JSON.stringify(props, null, 1));
    writeFileSync(join(film, 'cuts.json'), JSON.stringify(cuts, null, 1));
    writeFileSync(join(film, 'grid.json'), JSON.stringify(grid, null, 1));
    writeFileSync(join(film, 'notes.json'), JSON.stringify(notes, null, 1));
  }
  return { props, cuts, grid, film, notes };
}
function normCamera(c?: string): string | undefined {
  const s = (c || '').toLowerCase(); if (!s) return undefined;
  if (/pull|out|back|reveal/.test(s)) return 'pull'; if (/left/.test(s)) return 'pan-left'; if (/right|pan|truck|slide|orbit/.test(s)) return 'pan-right';
  if (/tilt.?up|rise|crane up|up/.test(s)) return 'tilt-up'; if (/tilt.?down|down/.test(s)) return 'tilt-down'; if (/push|in|dolly|zoom/.test(s)) return 'push'; return undefined;
}

// ---------- bundle (once per source hash) ----------
function srcHash(): string {
  const h = createHash('sha1'); const walk = (d: string) => { for (const f of readdirSync(d).sort()) { const p = join(d, f); const st = statSync(p); if (st.isDirectory()) walk(p); else { h.update(f); h.update(/\.(tsx?|json)$/.test(f) ? readFileSync(p) : String(st.size)); } } };
  walk(join(EDITOR, 'remotion/src')); walk(join(EDITOR, 'remotion/public')); return h.digest('hex').slice(0, 10);
}
const REMOTION = join(EDITOR, 'node_modules/.bin/remotion');
export async function ensureBundle(): Promise<string> {
  const out = join(PROD, 'bundle-' + srcHash());
  if (existsSync(join(out, 'index.html'))) return out;
  const lock = out + '.lock'; mkdirSync(PROD, { recursive: true });
  try { mkdirSync(lock); } catch { for (let i = 0; i < 240 && existsSync(lock); i++) await Bun.sleep(500); if (existsSync(join(out, 'index.html'))) return out; }
  try { const tmp = out + '.tmp-' + process.pid; await sh(['node', REMOTION, 'bundle', 'remotion/src/index.ts', '--public-dir', 'remotion/public', '--out-dir', tmp, '--log=error'], { cwd: EDITOR, nice: false }); renameSync(tmp, out); }
  finally { rmSync(lock, { recursive: true, force: true }); }
  return out;
}

// ---------- static server for the biz dir (range + CORS), one per process ----------
export function serveDir(dir: string) {
  const server = Bun.serve({
    port: 0, hostname: '127.0.0.1',
    async fetch(req) {
      const u = new URL(req.url); const p = u.pathname.startsWith('/__abs/') ? resolve(decodeURIComponent(u.pathname.slice(7))) : resolve(dir, '.' + decodeURIComponent(u.pathname));
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'content-length, content-range, accept-ranges', 'accept-ranges': 'bytes' };
      if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
      if (!(p.startsWith(resolve(dir)) || p.startsWith(resolve(RUNS))) || !existsSync(p) || statSync(p).isDirectory()) return new Response('not found', { status: 404, headers: cors });
      const f = Bun.file(p); const size = f.size; const range = req.headers.get('range');
      if (range) { const m = /bytes=(\d*)-(\d*)/.exec(range); if (m) { const a = m[1] ? +m[1] : Math.max(0, size - +m[2]); const b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1; return new Response(f.slice(a, b + 1), { status: 206, headers: { ...cors, 'content-type': f.type, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': String(b - a + 1) } }); } }
      return new Response(f, { headers: { ...cors, 'content-type': f.type, 'content-length': String(size) } });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

// ---------- chunk plan ----------
// Every command is absolute and runs from any directory on a machine that has the repo at `cwd` and RUNS mounted at the same path
// (`shared`). `needs` is what one chunk reads, for a fleet that copies files instead of mounting; `remotion` is the bare argv of the chunk
// for a machine with only node + the bundle (what factory/farm.ts runs). The media a chunk reads over http is under film/media and shots/.
export interface Plan { slug: string; frames: number; fps: number; draft: boolean; chunks: { id: number; from: number; to: number; out: string; cmd: string; argv: string[]; cwd: string; needs: string[] }[]; join: string; prepare: string; cwd: string; shared: string[]; bundle: string; inputs: string[]; outputs: string[] }
export function makePlan(slug: string, props: FilmProps, opts: { draft?: boolean; chunks?: number } = {}): Plan {
  const film = join(bizDir(slug), 'film'); const N = props.durationInFrames;
  const K = Math.max(1, Math.min(opts.chunks ?? +(process.env.GL_CHUNKS || (farmOn() ? 12 : 6)), Math.floor(N / 30)));
  // chunk edges snap to shot cuts when one is near, so every part starts on a cut
  const cutsF = [...props.shots.map((s) => s.from), props.end.from];
  const edges = [0]; for (let i = 1; i < K; i++) { const want = Math.round((N * i) / K); const near = cutsF.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), want); const e = Math.abs(near - want) <= N / K / 3 ? near : want; if (e > edges[edges.length - 1] + 12 && e < N - 12) edges.push(e); } edges.push(N);
  const d = opts.draft ? ' --draft' : ''; const CLI = join(EDITOR, 'cli.ts'); const bundle = join(PROD, 'bundle-' + srcHash());
  const needs = [join(film, 'props.json'), join(film, 'plan.json'), join(film, 'media/'), join(bizDir(slug), 'shots/'), join(bizDir(slug), 'assets/'), bundle + '/'];
  const chunks = edges.slice(0, -1).map((a, i) => ({ id: i, from: a, to: edges[i + 1] - 1, out: join(film, 'parts', `part-${String(i).padStart(2, '0')}.mp4`), cmd: `bun ${CLI} chunk ${slug} ${i}${d}`, argv: ['bun', CLI, 'chunk', slug, String(i), ...(opts.draft ? ['--draft'] : [])], cwd: REPO, needs }));
  return { slug, frames: N, fps: props.fps, draft: !!opts.draft, chunks, prepare: `bun ${CLI} prepare ${slug}${d}`, join: `bun ${CLI} join ${slug}${d}`, cwd: REPO, shared: [RUNS, REPO], bundle, inputs: [join(bizDir(slug), 'storyboard.json'), join(bizDir(slug), 'shots/'), join(bizDir(slug), 'assets/'), join(film, 'props.json'), join(film, 'plan.json')], outputs: ['final.mp4', 'preview.mp4', 'poster.jpg'].map((f) => join(bizDir(slug), f)) };
}

export async function renderChunk(slug: string, id: number, opts: { draft?: boolean; concurrency?: number; bundle?: string; base?: string } = {}) {
  const dir = bizDir(slug), film = join(dir, 'film');
  const plan = readJson<Plan>(join(film, 'plan.json')); const c = plan.chunks[id]; if (!c) throw new Error(`no chunk ${id}`);
  const bundle = opts.bundle ?? (await ensureBundle());
  const srv = opts.base ? null : serveDir(dir);
  const props = { ...readJson<FilmProps>(join(film, 'props.json')), base: opts.base ?? srv!.url };
  if (process.env.GL_GRADE === '0') props.grade = { filter: 'none', tint: '#000000', tintOpacity: 0, vignette: 0, grain: 0 };   // measuring knob
  const pf = join(film, 'parts', `props-${id}.json`); mkdirSync(dirname(pf), { recursive: true }); writeFileSync(pf, JSON.stringify(props));
  const conc = opts.concurrency ?? +(process.env.GL_CONCURRENCY || 4);
  const t0 = Date.now();
  try {
    await sh(['node', REMOTION, 'render', bundle, 'Ad', c.out, `--props=${pf}`, `--frames=${c.from}-${c.to}`, `--concurrency=${conc}`, '--muted', '--codec=h264', '--pixel-format=yuv420p', '--image-format=jpeg', ...(opts.draft ? ['--scale=0.5', '--crf=27', '--jpeg-quality=72'] : ['--crf=17', '--jpeg-quality=93']), '--x264-preset=veryfast', '--log=error', '--overwrite'], { cwd: EDITOR });
  } finally { srv?.stop(); }
  return { id, frames: c.to - c.from + 1, seconds: (Date.now() - t0) / 1000 };
}

// Review stills: a few frames of the film as it would render now, tiled into one sheet. Does not touch film/props.json.
export async function stills(slug: string, frames: number[], out: string, scale = 0.4) {
  const [p, bundle] = await Promise.all([prepare(slug, { write: false }), ensureBundle()]);
  const srv = serveDir(bizDir(slug)); const tmp = join(PROD, 'stills', slug + '-' + Date.now()); mkdirSync(tmp, { recursive: true });
  const pf = join(tmp, 'props.json'); writeFileSync(pf, JSON.stringify({ ...p.props, base: srv.url }));
  const fs = frames.length ? frames : [...p.props.shots.map((s) => s.from + Math.round(Math.min(s.dur * 0.7, 45))), p.props.end.from + Math.round(Math.min(p.props.end.dur * 0.8, 50))].filter((f, i, a) => f < p.props.durationInFrames && a.indexOf(f) === i);
  try {
    await Promise.all(fs.map((f, i) => sh(['node', REMOTION, 'still', bundle, 'Ad', join(tmp, String(i).padStart(2, '0') + '.jpg'), `--props=${pf}`, `--frame=${Math.max(0, Math.min(p.props.durationInFrames - 1, f))}`, `--scale=${scale}`, '--image-format=jpeg', '--jpeg-quality=88', '--log=error', '--overwrite'], { cwd: EDITOR })));
  } finally { srv.stop(); }
  mkdirSync(dirname(out), { recursive: true });
  await sh(['ffmpeg', '-y', '-v', 'error', '-pattern_type', 'glob', '-i', join(tmp, '*.jpg'), '-vf', `tile=${fs.length}x1`, '-frames:v', '1', '-q:v', '3', out], { nice: false });
  rmSync(tmp, { recursive: true, force: true });
  return { out, frames: fs, notes: p.notes };
}

// ---------- audio ----------
// The audio lane's mix reads film/cuts.json and writes film/mix.wav + film/mix.audio-lane (peak of every effect on its cut frame).
export async function audioLaneMix(slug: string, p: Prepared): Promise<{ file: string; source: string } | null> {
  const dir = bizDir(slug); if (!existsSync(join(dir, 'audio/music.json')) || !existsSync(join(REPO, 'audio/cli.ts'))) return null;
  const sb = readJson<Storyboard>(join(dir, 'storyboard.json')); const voice = sb.vo?.file && existsSync(isAbsolute(sb.vo.file) ? sb.vo.file : join(dir, sb.vo.file)) ? ['--voice', sb.vo.file] : [];
  try {
    rmSync(join(p.film, 'mix.audio-lane'), { force: true });
    const mo = await sh(['bun', 'audio/cli.ts', 'mix', '--slug', slug, '--seconds', (p.props.durationInFrames / FPS).toFixed(3), ...voice], { cwd: REPO, nice: false, quiet: true });
    // what the audio lane says about its own mix (music shorter than the film, a late drop) goes into the report
    try { const w = JSON.parse(mo.slice(mo.indexOf('{'), mo.lastIndexOf('}') + 1)).warning; if (w) p.notes.push('audio lane: ' + String(w).slice(0, 240)); } catch {}
    if (existsSync(join(p.film, 'mix.wav')) && existsSync(join(p.film, 'mix.audio-lane'))) return { file: join(p.film, 'mix.wav'), source: 'audio-lane mix (music + effects, peaks on cuts)' };
    p.notes.push('audio lane mix ran but left no film/mix.wav: stand-in effects used');
  } catch (e: any) { p.notes.push('audio lane mix failed, stand-in effects used: ' + String(e?.message ?? e).slice(0, 300)); }
  return null;
}
async function ensureMix(slug: string, p: Prepared): Promise<{ file: string; source: string }> {
  const dir = bizDir(slug);
  if (existsSync(join(dir, 'film/mix.wav')) && existsSync(join(dir, 'film/mix.audio-lane')) && statSync(join(dir, 'film/mix.wav')).mtimeMs >= statSync(join(dir, 'film/cuts.json')).mtimeMs - 1000) return { file: join(dir, 'film/mix.wav'), source: 'audio-lane mix (music + effects, peaks on cuts)' };
  const out = join(p.film, 'mix.standin.wav'); const secs = p.props.durationInFrames / FPS;
  if (p.grid.source !== 'standin-synth' && p.grid.music) {
    // music and beat grid from the audio lane, effects still our synth stand-in until its mix command is there
    const stem = join(p.film, 'sfx.standin.wav'); standinMix(stem, null, secs, p.cuts.cuts);
    const fo = Math.max(0, secs - 0.9).toFixed(3);
    await sh(['ffmpeg', '-y', '-v', 'error', '-i', p.grid.music, '-i', stem, '-filter_complex', `[0:a]atrim=0:${secs.toFixed(3)},afade=t=out:st=${fo}:d=0.9[m];[m][1:a]amix=inputs=2:normalize=0:duration=first[o]`, '-map', '[o]', '-ar', '48000', out], { nice: false });
    return { file: out, source: 'audio-lane music + stand-in synth effects' };
  }
  const mood = MOODS.find((m) => m.name === p.grid.mood) ?? pickMood('');
  standinMix(out, { ...mood, bpm: p.grid.bpm }, secs, p.cuts.cuts);
  return { file: out, source: 'standin-synth:' + mood.name };
}

export async function ensureWatermark(w = 720, h = 1280): Promise<string> {
  // keyed on the watermark source only, so a template change does not re-render it
  const key = createHash('sha1').update(readFileSync(join(EDITOR, 'remotion/src/Watermark.tsx'))).digest('hex').slice(0, 10);
  const out = join(PROD, `watermark-${w}x${h}-${key}.png`);
  if (existsSync(out)) return out;
  const bundle = await ensureBundle();
  if (!existsSync(out)) await sh(['node', REMOTION, 'still', bundle, 'Watermark', out, `--width=${w}`, `--height=${h}`, '--image-format=png', '--log=error', '--overwrite'], { cwd: EDITOR, nice: false });
  return out;
}
// Watermark any video: long side 1280 (9:16 gives 720x1280), repeating diagonal label + corner mark, audio kept.
export async function watermark(input: string, output: string) {
  const pr = await probe(input); if (!pr.w) throw new Error('cannot read ' + input);
  const k = 1280 / Math.max(pr.w, pr.h); const w = Math.round((pr.w * k) / 2) * 2, h = Math.round((pr.h * k) / 2) * 2;
  const wm = await ensureWatermark(w, h);
  await sh(['ffmpeg', '-y', '-v', 'error', '-i', input, '-i', wm, '-filter_complex', `[0:v]scale=${w}:${h}:flags=lanczos[v];[v][1:v]overlay=0:0,format=yuv420p[o]`, '-map', '[o]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', output], { nice: false });
  return { w, h };
}

export async function joinParts(slug: string, p: Prepared, opts: { draft?: boolean; mix?: { file: string; source: string } | null } = {}) {
  const dir = bizDir(slug), film = p.film; const plan = readJson<Plan>(join(film, 'plan.json'));
  for (const c of plan.chunks) if (!existsSync(c.out)) throw new Error('missing part ' + c.out);
  writeFileSync(join(film, 'parts.txt'), plan.chunks.map((c) => `file '${c.out}'`).join('\n'));
  const mix = opts.mix ?? (await ensureMix(slug, p));
  // two-pass loudness to -14 LUFS integrated, true peak under -1.5 dBTP
  let af = 'loudnorm=I=-14:TP=-1.5:LRA=11';
  try {
    const m = await sh(['ffmpeg', '-hide_banner', '-i', mix.file, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { nice: false });
    const j = JSON.parse(m.slice(m.lastIndexOf('{'), m.lastIndexOf('}') + 1));
    // measured first, then one static gain to -14 LUFS: the mix keeps its dynamics and its effect peaks stay on the cuts (loudnorm's dynamic
    // mode overshot to +4 dBTP on hard hits). The limiter below holds the peaks under the ceiling.
    const gain = Math.max(-20, Math.min(20, -14 - +j.input_i));
    if (Number.isFinite(gain)) af = `volume=${gain.toFixed(2)}dB`;
  } catch {}
  const final = join(dir, 'final.mp4'), tmp = join(film, 'final.tmp.mp4');
  const dur = (plan.frames / plan.fps).toFixed(4);
  const aud = ['-af', af + ',aresample=48000,alimiter=limit=0.74:attack=1:release=60:level=false', '-c:a', 'aac', '-b:a', '192k', '-t', dur, '-movflags', '+faststart'];
  if (opts.draft) {
    // draft parts are half size: stream-copy them together here, then one upscale encode (a plain x264 job, so it can run on the farm)
    const cat = join(film, 'draft-concat.mp4');
    await sh(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(film, 'parts.txt'), '-c', 'copy', cat], { nice: false });
    await sh(['ffmpeg', '-y', '-v', 'error', '-i', cat, '-i', mix.file, '-map', '0:v', '-map', '1:a', '-vf', 'scale=1080:1920:flags=bicubic', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', ...aud, tmp], { nice: false });
    rmSync(cat, { force: true });
  } else {
    await sh(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(film, 'parts.txt'), '-i', mix.file, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...aud, tmp], { nice: false });
  }
  renameSync(tmp, final);
  const posterT = (p.props.posterFrame ?? 30) / FPS;
  // the film's own check runs beside the preview encode, so it costs no wall time
  const [, , check] = await Promise.all([
    watermark(final, join(dir, 'preview.mp4')),
    sh(['ffmpeg', '-y', '-v', 'error', '-ss', posterT.toFixed(3), '-i', final, '-frames:v', '1', '-q:v', '2', join(dir, 'poster.jpg')], { nice: false }),
    checkFilm(final),
  ]);
  return { final, preview: join(dir, 'preview.mp4'), poster: join(dir, 'poster.jpg'), mix: mix.source, check };
}

// The film's own check (director 13:05 #1): after 0.2 s no frame may be near-black or near-empty (one flat colour with nothing on it)
// for 0.2 s or longer. Also reports stretches where nothing moves for a second or more (a slideshow tell; a warning, not a failure).
export interface FilmCheck { ok: boolean; frames: number; problems: string[]; empty: { from_s: number; to_s: number; kind: string }[]; static: { from_s: number; to_s: number }[]; static_s: number; seconds: number }
export async function checkFilm(file: string): Promise<FilmCheck> {
  const t0 = Date.now(); const W = 108, H = 192, N = W * H;
  const pr = Bun.spawn(['/home/ubuntu/work/arctichack/studio/tools/ffgate.sh', 'ffmpeg', '-threads', '2', '-v', 'error', '-i', file, '-an', '-vf', `scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { stdout: 'pipe', stderr: 'ignore' });
  const buf = new Uint8Array(await new Response(pr.stdout).arrayBuffer()); await pr.exited;
  const F = Math.floor(buf.length / N); const bad: string[] = new Array(F).fill(''); const still: boolean[] = new Array(F).fill(false);
  const hist = new Uint32Array(256);
  for (let f = 0; f < F; f++) {
    const o = f * N; hist.fill(0); let sum = 0, diff = 0;
    for (let i = 0; i < N; i++) { const v = buf[o + i]; hist[v]++; sum += v; if (f) diff += Math.abs(v - buf[o - N + i]); }
    let mode = 0, best = -1; for (let v = 0; v < 256; v++) { let c = 0; for (let k = Math.max(0, v - 5); k <= Math.min(255, v + 5); k++) c += hist[k]; if (c > best) { best = c; mode = v; } }
    let ink = 0; for (let v = 0; v < 256; v++) if (Math.abs(v - mode) > 16) ink += hist[v];
    const inkFrac = ink / N, mean = sum / N;
    if (mean < 18 && inkFrac < 0.02) bad[f] = 'near-black'; else if (inkFrac < 0.004) bad[f] = 'near-empty';
    still[f] = f > 0 && diff / N < 0.1;
  }
  const runs = <T,>(a: T[], on: (x: T) => boolean, min: number, from = 0) => { const r: [number, number][] = []; let s = -1; for (let f = from; f <= a.length; f++) { const y = f < a.length && on(a[f]); if (y && s < 0) s = f; if (!y && s >= 0) { if (f - s >= min) r.push([s, f - 1]); s = -1; } } return r; };
  const empty = runs(bad, (x) => !!x, 6, 6).map(([a, b]) => ({ from_s: +(a / FPS).toFixed(2), to_s: +((b + 1) / FPS).toFixed(2), kind: bad[a] }));
  const stat = runs(still, (x) => x, 30).map(([a, b]) => ({ from_s: +(a / FPS).toFixed(2), to_s: +((b + 1) / FPS).toFixed(2) }));
  const problems = empty.map((e) => `${e.kind} frames from ${e.from_s} s to ${e.to_s} s`); if (!F) problems.push('no frames decoded');
  return { ok: !problems.length, frames: F, problems, empty, static: stat, static_s: +stat.reduce((n, s) => n + s.to_s - s.from_s, 0).toFixed(2), seconds: +((Date.now() - t0) / 1000).toFixed(2) };
}

export async function loudness(file: string): Promise<{ lufs: number; tp: number }> {
  const p = Bun.spawn(['/home/ubuntu/work/arctichack/studio/tools/ffgate.sh', 'ffmpeg', '-hide_banner', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { stderr: 'pipe', stdout: 'pipe' });
  const err = await new Response(p.stderr).text(); await p.exited; const tail = err.slice(err.lastIndexOf('Summary:'));
  return { lufs: +(/I:\s+(-?[\d.]+) LUFS/.exec(tail)?.[1] ?? NaN), tp: +(/Peak:\s+(-?[\d.]+) dBFS/.exec(tail)?.[1] ?? NaN) };
}

export async function render(slug: string, opts: { draft?: boolean; chunks?: number; concurrency?: number; score?: boolean } = {}) {
  const T: Record<string, number> = {}; let t = Date.now(); const lap = (k: string) => { T[k] = +((Date.now() - t) / 1000).toFixed(2); t = Date.now(); };
  const t00 = Date.now();
  if (opts.score && !existsSync(join(bizDir(slug), 'audio/music.json')) && existsSync(join(REPO, 'audio/cli.ts'))) {
    // ask the audio lane for the music first (ElevenLabs + All-In-One, about 20 s): the cut grid comes from it
    const sb = readJson<Storyboard>(join(bizDir(slug), 'storyboard.json')); const secs = Math.ceil(Math.max(sb.duration_s || 0, (sb.shots ?? []).reduce((m, s) => Math.max(m, s.t0 + s.dur), 0) + 2.5));
    try { await sh(['bun', 'audio/cli.ts', 'score', '--slug', slug, '--seconds', String(secs)], { cwd: REPO, nice: false }); } catch (e: any) { console.error('editor: score failed, stand-in music: ' + String(e?.message ?? e).slice(0, 200)); }
    lap('score');
  }
  const [p, bundle] = await Promise.all([prepare(slug), ensureBundle()]); lap('prepare_bundle');
  const plan = makePlan(slug, p.props, opts); writeFileSync(join(p.film, 'plan.json'), JSON.stringify(plan, null, 1));
  rmSync(join(p.film, 'parts'), { recursive: true, force: true }); mkdirSync(join(p.film, 'parts'), { recursive: true });
  const srv = serveDir(bizDir(slug));
  const mixP = audioLaneMix(slug, p).catch(() => null);      // runs while the chunks render
  const wmP = ensureWatermark(720, 1280).catch(() => null);  // so the preview pass does not wait for it
  let parts;
  try { parts = await Promise.all(plan.chunks.map((c) => renderChunk(slug, c.id, { draft: opts.draft, concurrency: opts.concurrency, bundle, base: srv.url }))); } finally { srv.stop(); }
  lap('chunks');
  await wmP; const j = await joinParts(slug, p, { ...opts, mix: await mixP }); lap('join_mix_preview');
  const [pr, loud] = await Promise.all([probe(j.final), loudness(j.final)]); const check = j.check;
  if (!check.ok) console.error('editor: the film failed its own check: ' + check.problems.join('; '));
  const res = { slug, ok: check.ok, draft: !!opts.draft, ...j, seconds_total: +((Date.now() - t00) / 1000).toFixed(2), timings_s: T, parts, frames: plan.frames, duration_s: plan.frames / FPS, size: `${pr.w}x${pr.h}`, loudness_lufs: loud.lufs, true_peak_db: loud.tp, grid: p.grid.source, bpm: p.grid.bpm, notes: p.notes, fallbacks: p.props.shots.filter((s) => s.fallback).map((s) => s.id), rendered_at: new Date().toISOString() };
  writeFileSync(join(p.film, 'render.json'), JSON.stringify(res, null, 1));
  return res;
}
