// Tail re-cut: put a sheet's closing line (and offer) onto a film's own end card, on this machine.
//
// The film's end card is kept. Only the rows holding the call to action (and the offer line) are replaced:
//   1. a "plate" frame is taken from the moment the card is up but those elements have not entered yet;
//      its rows hide the old elements and still carry the preview watermark, because the plate has it;
//   2. the new words are drawn by Chrome in the film's own typeface and fade in when the old ones did;
//   3. the watermark is lifted off the plate (it is the only thing on the flat background there) and laid
//      back over the new words, so the mark runs across them as it does across everything else.
// The sound is copied untouched. Recipes per film live in endcards.json under "cards".
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Sheet } from '../contracts/sheet';
import { MEDIA, ROOT, probe } from './detect';

const W = 720, H = 1280;
const PAPER = [243, 241, 234];                       // the watermark's colour (web/BRAND.md)
const FONTS = join(ROOT, 'editor', 'remotion', 'public', 'fonts');
const CHROME = '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe';

export interface Element {
  band: [number, number];        // rows of the film this element owns (patched from the plate)
  cy: number;                    // vertical centre of the element
  kind: 'line' | 'button';
  font: string; weight: number; size: number; color: string;
  upper?: boolean; tracking?: number;                 // letter-spacing in em
  fill?: string; height?: number; padX?: number; radius?: number;   // button only
  inAt: number; fade: number;    // when it starts to appear and for how long
  maxWidth?: number;             // the element may not be wider than this (default 600)
}
export interface Card { start: number; plateAt: number; closing: Element; offer?: Element; note?: string }

const recipes = () => { const file = join(import.meta.dir, 'endcards.json'); return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; };
export const cards = (): Record<string, Card> => recipes().cards || {};
/** Films looked at and turned down, with the reason in plain words. */
export const refused = (): Record<string, string> => recipes().refused || {};

async function run(cmd: string[], stdin?: Uint8Array): Promise<{ code: number; out: Uint8Array; err: string }> {
  const p = Bun.spawn(cmd, { stdin: stdin ? 'pipe' : 'ignore', stdout: 'pipe', stderr: 'pipe' });
  if (stdin) { p.stdin!.write(stdin); p.stdin!.end(); }
  const [out, err] = await Promise.all([new Response(p.stdout).arrayBuffer(), new Response(p.stderr).text()]);
  return { code: await p.exited, out: new Uint8Array(out), err };
}

async function frameRGB(file: string, t: number): Promise<Uint8Array> {
  const r = await run(['ffmpeg', '-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  if (r.out.length !== W * H * 3) throw new Error(`could not read a ${W}x${H} frame at ${t}s (${r.err.trim().slice(0, 120)})`);
  return r.out;
}
const writePNG = async (rgba: Uint8Array, file: string, y0 = 0, y1 = H - 1) => {
  const r = await run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', '-', '-vf', `crop=${W}:${y1 - y0 + 1}:0:${y0}`, '-frames:v', '1', file], rgba);
  if (r.code) throw new Error('png: ' + r.err.slice(0, 160));
};
export const readRGBA = async (png: string) => (await run(['ffmpeg', '-v', 'error', '-i', png, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'])).out;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fontFace(family: string, weight: number): string {
  let css = '';
  for (const [subset, range] of [['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'], ['latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF']] as const) {
    const f = join(FONTS, `${family}-${subset}-${weight}-normal.woff2`);
    if (existsSync(f)) css += `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(f).toString('base64')}) format("woff2");unicode-range:${range}}\n`;
  }
  if (!css) throw new Error(`the film's typeface ${family} ${weight} is not in editor/remotion/public/fonts`);
  return css;
}

/** One transparent 720x1280 page with the new elements where the old ones stood. Text shrinks until it fits. */
export function page(items: { el: Element; text: string }[]): string {
  const faces = [...new Set(items.map(i => `${i.el.font}|${i.el.weight}`))].map(k => fontFace(k.split('|')[0], Number(k.split('|')[1]))).join('');
  const divs = items.map(({ el, text }, i) => {
    const t = esc(el.upper ? text.toLocaleUpperCase('fi') : text);
    const common = `position:absolute;left:50%;top:${el.cy}px;transform:translate(-50%,-50%);white-space:nowrap;font-family:'${el.font}';font-weight:${el.weight};font-size:${el.size}px;line-height:1;color:${el.color};letter-spacing:${el.tracking || 0}em;`;
    const box = el.kind === 'button' ? `background:${el.fill};height:${el.height}px;padding:0 ${el.padX}px;border-radius:${el.radius || 0}px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;` : '';
    return `<div class="el" data-max="${el.maxWidth || 600}" data-size="${el.size}" id="el${i}" style="${common}${box}">${t}</div>`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><style>${faces}html,body{margin:0;width:${W}px;height:${H}px;background:transparent;overflow:hidden;-webkit-font-smoothing:antialiased}</style>${divs}
<script>document.fonts.ready.then(()=>{for(const e of document.querySelectorAll('.el')){let s=+e.dataset.size;while(e.getBoundingClientRect().width>+e.dataset.max&&s>+e.dataset.size*0.72){s-=1;e.style.fontSize=s+'px'}e.dataset.final=s}document.title='ready'})</script>`;
}

let winTmp: string | null = null;
export async function chromeShot(html: string, png: string): Promise<void> {
  // A Linux machine (the online copy): RECUT_CHROME names its Chrome, and paths are plain.
  const linuxChrome = process.env.RECUT_CHROME;
  if (linuxChrome) {
    const dir = join(tmpdir(), 'glrecut');
    mkdirSync(dir, { recursive: true });
    const name = `card-${process.pid}-${Date.now()}`;
    const htmlFile = join(dir, name + '.html'), shot = join(dir, name + '.png');
    writeFileSync(htmlFile, html);
    const r = await run([linuxChrome, '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000', `--user-data-dir=${join(dir, 'profile')}`, `--window-size=${W},${H}`, '--virtual-time-budget=3000', `--screenshot=${shot}`, 'file://' + htmlFile]);
    if (!existsSync(shot)) throw new Error('Chrome wrote no screenshot: ' + r.err.slice(0, 200));
    const raw = await readRGBA(shot);
    if (raw.length !== W * H * 4) throw new Error(`Chrome's screenshot is not ${W}x${H}`);
    await writePNG(raw, png);
    rmSync(shot, { force: true }); rmSync(htmlFile, { force: true });
    return;
  }
  if (!existsSync(CHROME)) throw new Error('Chrome is not at ' + CHROME);
  if (!winTmp) winTmp = new TextDecoder().decode((await run(['cmd.exe', '/c', 'echo %TEMP%'])).out).trim().replace(/\r/g, '');
  const dirU = new TextDecoder().decode((await run(['wslpath', '-u', winTmp])).out).trim() + '/glrecut';
  mkdirSync(dirU, { recursive: true });
  const name = `card-${process.pid}-${Date.now()}`;
  writeFileSync(join(dirU, name + '.html'), html);
  const win = (f: string) => `${winTmp}\\glrecut\\${f}`;
  const r = await run([CHROME, '--headless=new', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000', `--user-data-dir=${win('profile')}`, `--window-size=${W},${H}`, '--virtual-time-budget=3000', `--screenshot=${win(name + '.png')}`, 'file:///' + win(name + '.html').replace(/\\/g, '/')]);
  const shot = join(dirU, name + '.png');
  if (!existsSync(shot)) throw new Error('Chrome wrote no screenshot: ' + r.err.split('\n').filter(l => !/external_registry/.test(l)).join(' ').slice(0, 200));
  const raw = await readRGBA(shot);                 // Chrome's window may be a few px off; normalise through ffmpeg
  if (raw.length !== W * H * 4) throw new Error(`Chrome's screenshot is not ${W}x${H}`);
  await writePNG(raw, png);   // full frame; the caller crops
  rmSync(shot, { force: true }); rmSync(join(dirU, name + '.html'), { force: true });
}

let queue: Promise<unknown> = Promise.resolve();   // one Chrome and one encode at a time

export function recutTail(args: { slug: string; sheet: Sheet; rev: number }): Promise<{ ok: boolean; file?: string; url?: string; seconds?: number; endCardStart?: number; why?: string }> {
  const job = queue.then(() => recutOne(args).catch(e => ({ ok: false, why: String(e?.message || e) })));
  queue = job;
  return job;
}

async function recutOne({ slug, sheet, rev }: { slug: string; sheet: Sheet; rev: number }) {
  const t0 = performance.now();
  const src = join(MEDIA, slug, 'preview.mp4');
  if (!existsSync(src)) return { ok: false, why: `no preview film for ${slug} on this machine` };
  if (refused()[slug]) return { ok: false, why: refused()[slug] };
  const card = cards()[slug];
  if (!card) return { ok: false, why: `no end-card recipe for ${slug} yet: its card has not been measured and matched by eye` };
  const closing = sheet.closing.text.trim();
  if (!closing) return { ok: false, why: 'the sheet has no closing line' };
  const items: { el: Element; text: string }[] = [{ el: card.closing, text: closing }];
  if (sheet.offer && card.offer) items.push({ el: card.offer, text: sheet.offer.text.trim() });
  if (sheet.offer && !card.offer) return { ok: false, why: `this film's end card has no offer line to put "${sheet.offer.text}" on` };

  const { duration, width, height, fps, frames } = await probe(src);
  if (width !== W || height !== H) return { ok: false, why: `the film is ${width}x${height}, the recipe is for ${W}x${H}` };

  const lap: Record<string, number> = {}; let tLap = performance.now();
  const mark_ = (k: string) => { lap[k] = +((performance.now() - tLap) / 1000).toFixed(2); tLap = performance.now(); };
  const work = join('/tmp', `gl-recut-${slug}-${process.pid}-${rev}`);
  mkdirSync(work, { recursive: true });
  const plate = await frameRGB(src, card.plateAt);

  // background colour of the rows we own, taken as the median of the plate there
  const rows: number[] = [];   // one run of rows from the first element's top to the last one's bottom
  for (let y = Math.min(...items.map(i => i.el.band[0])); y <= Math.max(...items.map(i => i.el.band[1])); y++) rows.push(y);
  const med = (c: number) => { const v: number[] = []; for (const y of rows) for (let x = 0; x < W; x += 3) v.push(plate[(y * W + x) * 3 + c]); v.sort((a, b) => a - b); return v[v.length >> 1]; };
  const bg = [med(0), med(1), med(2)];
  const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
  const span = lum(PAPER[0], PAPER[1], PAPER[2]) - lum(bg[0], bg[1], bg[2]);

  // the plate must really be empty in those rows: nothing but background and a faint mark
  let loud = 0;
  for (const y of rows) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (Math.abs(lum(plate[i], plate[i + 1], plate[i + 2]) - lum(bg[0], bg[1], bg[2])) > Math.max(70, Math.abs(span) * 0.6)) loud++; }
  if (loud / (rows.length * W) > 0.01) return { ok: false, why: 'the plate frame is not empty where the new line goes; the recipe needs re-measuring' };

  const mark = new Uint8Array(W * H * 4);
  for (const y of rows) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, o = (y * W + x) * 4;
    // how much paper is mixed into the background here: that is the watermark's coverage
    let a = Math.abs(span) < 24 ? 0 : (lum(plate[i], plate[i + 1], plate[i + 2]) - lum(bg[0], bg[1], bg[2])) / span;
    a = a < 0.035 ? 0 : Math.min(1, a);
    mark[o] = PAPER[0]; mark[o + 1] = PAPER[1]; mark[o + 2] = PAPER[2]; mark[o + 3] = Math.round(a * 255);
  }
  const y0 = Math.min(...rows), y1 = Math.max(...rows);
  await writePNG(mark, join(work, 'mark.png'), y0, y1);
  mark_('plate');
  await chromeShot(page(items), join(work, 'words.png'));
  mark_('chrome');

  // the words must be there and must sit inside the rows and the side margins
  const words = await readRGBA(join(work, 'words.png'));
  await writePNG(words, join(work, 'words-rows.png'), y0, y1);
  let ink = 0, outside = 0, xmin = W, xmax = -1;
  const inRows = new Set(rows);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (words[(y * W + x) * 4 + 3] > 24) { ink++; if (!inRows.has(y)) outside++; if (x < xmin) xmin = x; if (x > xmax) xmax = x; }
  if (ink < 200) return { ok: false, why: 'the new line drew nothing (the typeface may not have loaded)' };
  if (outside > ink * 0.01) return { ok: false, why: 'the new line is taller than the space the old one left' };
  const widest = Math.max(...items.map(i => i.el.maxWidth || 600));
  if (xmin < 40 || xmax > W - 40 || xmax - xmin > widest + 6) return { ok: false, why: `the new line is too long for this end card at a size that still matches it` };

  const inAt = Math.min(...items.map(i => i.el.inAt)), fade = items[0].el.fade;
  const dir = join(MEDIA, slug, 'takes');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `r${rev}.mp4`), part = join(work, 'take.mp4');   // encoded outside the media folder, moved in when it has passed
  const enable = `enable='gte(t,${card.start})'`;   // from the card's first frame, so no frame of the old line can show
  // The patch is taken from the film itself and stays in the film's own colour space: a still of the plate
  // frame, cropped to our rows and held. (Going through an RGB image shifted a light card by a few levels,
  // which showed as a band.)
  const bandH = y1 - y0 + 1;
  const graph = [
    `[1:v]crop=${W}:${bandH}:0:${y0},loop=loop=-1:size=1:start=0,setpts=N/(${fps}*TB)[patch]`,
    `[2:v]format=rgba,fade=t=in:st=${inAt}:d=${fade}:alpha=1[words]`,
    `[3:v]format=rgba[mark]`,
    `[0:v][patch]overlay=0:${y0}:${enable}[a]`,
    `[a][words]overlay=0:${y0}:enable='gte(t,${inAt})'[b]`,
    `[b][mark]overlay=0:${y0}:${enable},format=yuv420p[v]`,
  ].join(';');
  const enc = await run(['ffmpeg', '-v', 'error', '-y', '-i', src,
    '-ss', String(card.plateAt), '-t', '0.2', '-an', '-i', src,
    '-loop', '1', '-framerate', String(fps), '-i', join(work, 'words-rows.png'),
    '-loop', '1', '-framerate', String(fps), '-i', join(work, 'mark.png'),
    '-filter_complex', graph, '-map', '[v]', '-map', '0:a?', '-c:a', 'copy',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-profile:v', 'high', '-r', String(fps), '-frames:v', String(frames),
    '-movflags', '+faststart', part]);
  if (enc.code || !existsSync(part)) return { ok: false, why: 'ffmpeg: ' + enc.err.trim().slice(-200) };

  mark_('encode');
  // checks on the result, in code
  const out = await probe(part);
  if (out.frames !== frames || Math.abs(out.duration - duration) > 1 / fps + 0.02) { rmSync(part, { force: true }); return { ok: false, why: `the take is ${out.frames} frames and ${out.duration.toFixed(2)} s, the film is ${frames} frames and ${duration.toFixed(2)} s` }; }
  const tail = (f: string) => run(['ffmpeg', '-v', 'info', '-ss', String(Math.max(0, card.start - 0.5)), '-i', f, '-vf', 'blackdetect=d=0.1:pix_th=0.02', '-an', '-f', 'null', '-']);
  const [black, blackOrig] = await Promise.all([tail(part), tail(src)]);
  const nBlack = (s: string) => (s.match(/black_start/g) || []).length;
  if (nBlack(black.err) > nBlack(blackOrig.err)) { rmSync(part, { force: true }); return { ok: false, why: 'the take has black frames the film does not' }; }
  // outside our rows the last frame must be the film's own; inside them it must have changed
  const [was, now] = await Promise.all([frameRGB(src, duration - 0.15), frameRGB(part, duration - 0.15)]);
  let dOut = 0, nOut = 0, dIn = 0, nIn = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 3; const d = Math.abs(was[i] - now[i]) + Math.abs(was[i + 1] - now[i + 1]) + Math.abs(was[i + 2] - now[i + 2]); if (inRows.has(y)) { dIn += d; nIn++; } else { dOut += d; nOut++; } }
  if (dOut / nOut > 9) { rmSync(part, { force: true }); return { ok: false, why: 'the take changed the film outside the end-card lines' }; }
  if (dIn / nIn < 2) { rmSync(part, { force: true }); return { ok: false, why: 'the take shows the same end card as before' }; }

  mark_('checks');
  if (process.env.RECUT_TIMING) console.error('timing', JSON.stringify(lap));
  copyFileSync(part, file + '.tmp'); renameSync(file + '.tmp', file);
  rmSync(work, { recursive: true, force: true });
  writeFileSync(join(dir, `r${rev}.json`), JSON.stringify({ slug, rev, closing, offer: sheet.offer?.text ?? null, endCardStart: card.start, bytes: statSync(file).size, made_at: new Date().toISOString() }, null, 1));
  return { ok: true, file, url: `/media/${slug}/takes/r${rev}.mp4`, seconds: +((performance.now() - t0) / 1000).toFixed(1), endCardStart: card.start };
}
