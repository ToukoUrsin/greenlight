// Find a film's end card and the elements that enter on it, by measurement only.
//   bun recut/detect.ts <slug>            one film, printed
//   bun recut/detect.ts --all             every mirrored preview, written to recut/endcards.json
//
// An end card here means: after the last hard cut in the final seconds, a flat-coloured frame on which
// elements appear one after another and then hold still until the film ends.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(import.meta.dir, '..');
export const MEDIA = join(ROOT, 'frontend', 'public', 'media');
const W = 180, H = 320, FPS = 30, TAIL = 6;   // analysis size; the films are 720 x 1280, so one cell is 4 px

export interface Step { t: number; box: { x: number; y: number; w: number; h: number } }   // box in film pixels
export interface EndCard {
  slug: string;
  duration: number;
  start: number | null;        // seconds; null when no end card was found
  settle: number | null;       // from here to the end nothing moves
  bg: [number, number, number] | null;
  flat: number;                // share of the final frame that is the background colour
  steps: Step[];               // each element's entrance: when it is fully in, and where
  sure: 'yes' | 'partly' | 'no';
  why: string;
}

export async function probe(file: string): Promise<{ duration: number; width: number; height: number; fps: number; frames: number }> {
  const p = Bun.spawn(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames:format=duration', '-of', 'json', file], { stdout: 'pipe' });
  const j = JSON.parse(await new Response(p.stdout).text());
  const [a, b] = j.streams[0].r_frame_rate.split('/').map(Number);
  return { duration: Number(j.format.duration), width: j.streams[0].width, height: j.streams[0].height, fps: a / (b || 1), frames: Number(j.streams[0].nb_frames) || 0 };
}

async function tailFrames(file: string, from: number): Promise<Uint8Array[]> {
  const p = Bun.spawn(['ffmpeg', '-v', 'error', '-ss', String(from), '-i', file, '-vf', `fps=${FPS},scale=${W}:${H}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { stdout: 'pipe' });
  const buf = new Uint8Array(await new Response(p.stdout).arrayBuffer());
  const size = W * H * 3, frames: Uint8Array[] = [];
  for (let o = 0; o + size <= buf.length; o += size) frames.push(buf.subarray(o, o + size));
  return frames;
}

const dist = (a: Uint8Array, b: Uint8Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

/** Share of cells that differ noticeably, and the box around them. Rows 0..27 hold the watermark chip and are ignored. */
function changed(a: Uint8Array, b: Uint8Array, thr = 26) {
  let n = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > thr * 3) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { share: n / (W * H), box: n ? { x: x0 * 4, y: y0 * 4, w: (x1 - x0 + 1) * 4, h: (y1 - y0 + 1) * 4 } : null };
}

function background(f: Uint8Array): { rgb: [number, number, number]; share: number } {
  const bins = new Map<number, number>();
  for (let i = 0; i < f.length; i += 3) { const k = (f[i] >> 4) << 8 | (f[i + 1] >> 4) << 4 | (f[i + 2] >> 4); bins.set(k, (bins.get(k) || 0) + 1); }
  let best = 0, key = 0;
  for (const [k, n] of bins) if (n > best) { best = n; key = k; }
  // the watermark shifts the background by a few levels, so count the neighbouring bins too
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < f.length; i += 3) {
    if (Math.abs((f[i] >> 4) - (key >> 8)) <= 1 && Math.abs((f[i + 1] >> 4) - ((key >> 4) & 15)) <= 1 && Math.abs((f[i + 2] >> 4) - (key & 15)) <= 1) { r += f[i]; g += f[i + 1]; b += f[i + 2]; n++; }
  }
  return { rgb: [Math.round(r / n), Math.round(g / n), Math.round(b / n)], share: n / (f.length / 3) };
}

export async function detect(slug: string): Promise<EndCard> {
  const file = join(MEDIA, slug, 'preview.mp4');
  const { duration } = await probe(file);
  const from = Math.max(0, duration - TAIL);
  const frames = await tailFrames(file, from);
  const none = (why: string, flat = 0): EndCard => ({ slug, duration, start: null, settle: null, bg: null, flat, steps: [], sure: 'no', why });
  if (frames.length < FPS) return none('too few frames');
  const last = frames[frames.length - 1];
  const time = (i: number) => +(from + i / FPS).toFixed(3);

  const { rgb, share } = background(last);
  const near = (f: Uint8Array) => { let n = 0; for (let i = 0; i < f.length; i += 3) if (Math.abs(f[i] - rgb[0]) + Math.abs(f[i + 1] - rgb[1]) + Math.abs(f[i + 2] - rgb[2]) < 60) n++; return n / (f.length / 3); };
  const same = (a: Uint8Array, b: Uint8Array) => changed(a, b, 14).share < 0.0006;

  // settle: walk back from the end while the frame still equals the last one
  let s = frames.length - 1;
  while (s > 0 && same(frames[s - 1], last)) s--;
  const held = (frames.length - 1 - s) / FPS;
  if (share < 0.5) return none(`the last frame is not a flat card (${Math.round(share * 100)}% one colour)`, share);
  if (held < 0.5) return none(`the last frame holds for only ${held.toFixed(2)} s`, share);

  // start: the first frame from which the card's colour fills the picture for good; a hard cut there makes it certain
  let cut = s;
  while (cut > 0 && near(frames[cut - 1]) >= share * 0.8) cut--;
  if (cut === 0) return none('the card colour fills the whole six-second tail; no start found', share);
  const hard = dist(frames[cut], frames[cut - 1]) > 28;

  // steps: every time the card rests, record what arrived since the previous rest
  const steps: Step[] = [];
  let ref = cut;
  for (let i = cut + 1; i <= s; i++) {
    if (!same(frames[i], frames[i - 1])) continue;
    const c = changed(frames[ref], frames[i], 14);
    if (c.box && c.share > 0.0008) { steps.push({ t: time(i), box: c.box }); ref = i; }
  }
  const c = changed(frames[ref], last, 14);
  if (c.box && c.share > 0.0008) steps.push({ t: time(s), box: c.box });

  const sure = hard && held >= 0.8 && share >= 0.6 && steps.length >= 1 ? 'yes' : 'partly';
  return { slug, duration, start: time(cut), settle: time(s), bg: rgb, flat: +share.toFixed(2), steps, sure, why: sure === 'yes' ? 'hard cut, flat card, holds still' : `${hard ? 'hard cut' : 'no hard cut (a transition)'}, held ${held.toFixed(2)} s, ${Math.round(share * 100)}% flat, ${steps.length} entrances` };
}

if (import.meta.main) {
  const arg = process.argv[2];
  if (!arg) { console.error('usage: bun recut/detect.ts <slug> | --all'); process.exit(2); }
  if (arg !== '--all') { console.log(JSON.stringify(await detect(arg), null, 1)); process.exit(0); }
  const slugs = readdirSync(MEDIA).filter(s => existsSync(join(MEDIA, s, 'preview.mp4'))).sort();
  const out: EndCard[] = [];
  for (const slug of slugs) { const e = await detect(slug); out.push(e); console.log(`${e.sure.padEnd(6)} ${slug.padEnd(24)} start ${e.start ?? '-'}  entrances ${e.steps.length}  ${e.why}`); }
  const file = join(import.meta.dir, 'endcards.json');
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, JSON.stringify({ ...prev, measured_at: new Date().toISOString(), detected: out }, null, 1));
  const n = (k: string) => out.filter(e => e.sure === k).length;
  console.log(`\n${out.length} films: ${n('yes')} sure, ${n('partly')} partly, ${n('no')} no end card found`);
}
