#!/usr/bin/env bun
// The buyer's pack: what an owner receives after paying EUR 99, made by one command.
//   bun pipeline/deliver.ts SLUG [--no-ads] [--no-llm] [--no-zip] [--rerender-wide] [--key LICENCE-KEY] [--out DIR]
// Reads RUNS/biz/SLUG (final.mp4, the film's code and stems in studio/, dossier.json) and writes RUNS/biz/SLUG/delivery/:
//   SLUG-9x16-1080x1920.mp4        the master, byte for byte
//   SLUG-16x9-1920x1080.mp4        the film's own wide layout (composition FilmWide, rendered from the film's code), with the master's sound
//   SLUG-4x5-1080x1350.mp4         feed cut: a crop that keeps the whole type-safe area (y 260 to 1560 of the vertical film)
//   SLUG-1x1-1080x1080.mp4         square: composition FilmSquare when the film's code has one; else the type-safe area scaled to the square, edges mirrored
//   check-4x5.jpg, check-1x1.jpg   contact sheets of the two crops (not in the zip): a film that puts type outside the safe area gets it cut, so look before sending
//   SLUG-9x16-no-music.mp4, SLUG-16x9-no-music.mp4   voice and effects only (from the mix stems)
//   SLUG-9x16-no-text.mp4          only when the film's code has a composition FilmClean / FilmTextless / FilmNoText
//   SLUG-9x16-2160x3840.mp4        (beside the zip, not in it) only when a 4K copy newer than the master is in RUNS/upscale4k (factory/upscale4k.ts needs a GPU machine; not started here)
//   SLUG-poster-9x16.jpg, SLUG-poster-16x9.jpg, SLUG.srt, SLUG.vtt (when there is speech)
//   ads.md (Meta and TikTok texts, every line checked against the dossier), LICENCE.md, README.md, manifest.json, SLUG-ad-pack.zip
// Checks, per video: decodes to the end without an error, size and frame rate, duration equals the master's, loudness and true peak, no black at head or tail.
// Exit 0 when every check passed, 1 otherwise (the manifest is written either way). Whole-file ffmpeg work goes through studio/tools/ffgate.sh (farm first, box gated).
// Sends nothing, publishes nothing, changes nothing outside delivery/.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, statSync, readdirSync, realpathSync, rmSync, cpSync, symlinkSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { createHash } from 'node:crypto';

const REPO = resolve(import.meta.dir, '..');
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const argv = process.argv.slice(2); const pos: string[] = []; const opt: Record<string, string> = {};
for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); if (['no-ads', 'no-zip', 'no-llm', 'rerender-wide'].includes(k)) opt[k] = '1'; else opt[k] = argv[++i]; } else pos.push(a); }
const slug = pos[0];
if (!slug || !/^[a-z0-9][a-z0-9._-]*$/i.test(slug)) { console.error('usage: bun pipeline/deliver.ts SLUG [--no-ads] [--no-zip] [--key LICENCE-KEY] [--out DIR]'); process.exit(2); }
// the ad texts are written through the Claude gateway: wrap this process in it once (as director/llm.ts ensurePool does)
if (!opt['no-llm'] && !(process.env.ANTHROPIC_BASE_URL && process.env.ANTHROPIC_API_KEY) && !process.env.GL_POOL_WRAPPED) {
  const r = Bun.spawnSync(['hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', process.execPath, ...process.argv.slice(1)], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, GL_POOL_WRAPPED: '1' } });
  process.exit(r.exitCode ?? 1);
}

const BIZ = join(RUNS, 'biz', slug);
const OUT = resolve(opt.out || join(BIZ, 'delivery'));
const T0 = Date.now();
const log = (s: string) => console.error('deliver ' + slug + ': ' + s);
const real = (p: string) => { try { return realpathSync(p); } catch { return ''; } };
const J = (p: string) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const txt = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const sh = async (cmd: string[], cwd = REPO) => { const p = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' }); const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]); return { code, out: o, err: e }; };
const FFGATE = join(REPO, 'studio/tools/ffgate.sh');
const ff = (args: string[]) => sh([FFGATE, 'ffmpeg', '-hide_banner', '-nostdin', ...args]);
const must = async (what: string, args: string[]) => { const r = await ff(args); if (r.code !== 0 || !existsSync(args[args.length - 1])) throw new Error(what + ': ffmpeg failed: ' + r.err.slice(-600)); };

type Probe = { ok: boolean; w?: number; h?: number; fps?: number; duration?: number; vcodec?: string; pix?: string; acodec?: string; arate?: number; bytes?: number };
async function probe(f: string): Promise<Probe> {
  const r = await sh(['ffprobe', '-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate', '-of', 'json', f]);
  try { const j = JSON.parse(r.out); const v = j.streams.find((s: any) => s.codec_type === 'video'); const a = j.streams.find((s: any) => s.codec_type === 'audio'); const [n, d] = String(v?.r_frame_rate || '0/1').split('/').map(Number);
    return { ok: r.code === 0 && +j.format.duration > 0, w: v?.width, h: v?.height, fps: d ? +(n / d).toFixed(3) : 0, duration: +(+j.format.duration).toFixed(3), vcodec: v?.codec_name, pix: v?.pix_fmt, acodec: a?.codec_name, arate: a ? +a.sample_rate : undefined, bytes: +j.format.size };
  } catch { return { ok: false }; }
}
// one whole-file pass: decode errors, loudness (EBU R128), true peak, black segments
async function measure(f: string, video = true) {
  const r = await ff(['-nostats', '-i', f, ...(video ? ['-vf', 'blackdetect=d=0.1:pic_th=0.98:pix_th=0.06'] : ['-vn']), '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const sum = r.err.slice(r.err.lastIndexOf('Summary:'));
  const lufs = +(sum.match(/I:\s*(-?[\d.]+) LUFS/)?.[1] ?? NaN); const peak = +(sum.match(/Peak:\s*(-?[\d.]+) dBFS/)?.[1] ?? NaN);
  const black = [...r.err.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]] as [number, number]);
  const errors = r.err.split('\n').filter((l) => /error|invalid data|corrupt|non monotonically|missing reference/i.test(l) && !/blackdetect|ebur128|Parsed_/.test(l)).slice(0, 5);
  return { code: r.code, lufs, peak, black, errors };
}
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');

// ---------- what the film has ----------
const master = join(BIZ, 'final.mp4');
if (!existsSync(master)) { console.error('deliver: no final.mp4 in ' + BIZ); process.exit(2); }
const dossier = J(join(BIZ, 'dossier.json')) || {};
const name: string = dossier.name || slug; const lang: string = dossier.language || 'en';
const STUDIO = real(join(BIZ, 'studio')); const FILM = STUDIO ? join(STUDIO, 'film') : ''; const AUDIO = STUDIO ? join(STUDIO, 'audio') : '';
const rootSrc = FILM ? txt(join(FILM, 'src/Root.tsx')) : '';
const comps = [...rootSrc.matchAll(/<Composition[^>]*\bid=["']([\w-]+)["']/g)].map((m) => m[1]);
const hasComp = (re: RegExp) => comps.find((c) => re.test(c));
mkdirSync(OUT, { recursive: true });
const TMP = join(OUT, '.tmp'); rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });

type FileRow = { name: string; role: string; route: string; bytes?: number; sha256?: string; width?: number; height?: number; fps?: number; duration_s?: number; lufs?: number; true_peak_db?: number; checks?: Record<string, boolean | string>; use_for?: string };
const files: FileRow[] = []; const skipped: { what: string; why: string }[] = []; const notes: string[] = [];
const M = await probe(master);
if (!M.ok || !M.duration) { console.error('deliver: final.mp4 does not open'); process.exit(2); }
const D = M.duration; const frame = 1 / (M.fps || 30);
if (M.w !== 1080 || M.h !== 1920) notes.push('master is ' + M.w + 'x' + M.h + ', not 1080x1920; the crops assume 1080x1920');
log('master ' + M.w + 'x' + M.h + ' ' + D + ' s, code: ' + (comps.join(', ') || 'none found'));
const N = (s: string) => slug + '-' + s;

// re-render a composition of the film's own code (farm first; studio/tools/render.ts), then lay the given sound under it
// The film's own folder is never written to: its code is staged in delivery/.tmp/film with the scaffold's node_modules beside it
// (films made on the night workers have no node_modules link, so a render in place fails at the bundle; seen 4.12. on holdfastcoffeeco).
let staged = '';
function stageFilm(): string { if (staged) return staged; const d = join(TMP, 'film'); mkdirSync(d, { recursive: true });
  for (const f of ['src', 'public', 'package.json', 'remotion.config.ts', 'tsconfig.json']) if (existsSync(join(FILM, f))) cpSync(join(FILM, f), join(d, f), { recursive: true, dereference: true });
  symlinkSync(join(REPO, 'studio/scaffold/node_modules'), join(d, 'node_modules')); staged = d; return d; }
async function renderComp(comp: string, out: string, audioFrom: string) {
  const silent = join(TMP, comp + '.silent.mp4');
  const r = await sh(['bun', join(REPO, 'studio/tools/render.ts'), stageFilm(), silent, '--comp', comp, '--audio', 'none']);
  if (r.code !== 0 || !existsSync(silent)) throw new Error('render ' + comp + ' failed: ' + (r.out + r.err).slice(-500));
  await must('mux ' + comp, ['-v', 'error', '-y', '-i', silent, '-i', audioFrom, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-t', D.toFixed(4), '-movflags', '+faststart', out]);
}
const X264 = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-threads', '4', '-movflags', '+faststart'];

let llmMod: any = null; const getLlm = async () => (llmMod ??= await import(join(REPO, 'director/llm.ts')));
const jobs: Promise<void>[] = [];
const job = (what: string, fn: () => Promise<void>) => { const p = fn().catch((e) => { skipped.push({ what, why: String(e?.message || e).slice(0, 400) }); log('! ' + what + ': ' + String(e?.message || e).slice(0, 200)); }); jobs.push(p); return p; };

// 1. vertical master: the film as it passed the critic, byte for byte
copyFileSync(master, join(OUT, N('9x16-1080x1920.mp4')));
files.push({ name: N('9x16-1080x1920.mp4'), role: 'master', route: 'final.mp4, byte for byte', use_for: 'Reels, TikTok, Stories, Shorts' });

// 2. wide: the film's own wide layout
const wideOut = join(OUT, N('16x9-1920x1080.mp4'));
const wideSrc = [join(BIZ, 'final-16x9.mp4'), STUDIO && join(STUDIO, 'out/final-16x9.mp4')].filter((p) => p && existsSync(p as string))[0] as string | undefined;
let wideReady: Promise<boolean> = Promise.resolve(false);
if (wideSrc && !(opt['rerender-wide'] && hasComp(/^FilmWide$/))) {
  wideReady = (async () => { const W = await probe(wideSrc); if (!W.ok || W.w !== 1920 || W.h !== 1080 || Math.abs((W.duration || 0) - D) > 2 * frame) throw new Error('wide render ' + wideSrc + ' is ' + W.w + 'x' + W.h + ' ' + W.duration + ' s against the master ' + D + ' s');
    await must('wide', ['-v', 'error', '-y', '-i', wideSrc, '-i', master, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-t', D.toFixed(4), '-movflags', '+faststart', wideOut]);
    files.push({ name: basename(wideOut), role: 'wide', route: 'the film agent\'s render of composition FilmWide (the film laid out again for 16:9 in code), master sound', use_for: 'YouTube, website, in-stream, screens' }); return true; })().catch((e) => { skipped.push({ what: '16:9', why: String(e.message).slice(0, 300) }); return false; });
} else if (hasComp(/^FilmWide$/)) {
  wideReady = renderComp('FilmWide', wideOut, master).then(() => { files.push({ name: basename(wideOut), role: 'wide', route: 'rendered now from the film\'s code, composition FilmWide, master sound', use_for: 'YouTube, website, in-stream, screens' }); return true; }).catch((e) => { skipped.push({ what: '16:9', why: String(e.message).slice(0, 300) }); return false; });
} else skipped.push({ what: '16:9', why: 'the film has no wide layout in its code (no FilmWide composition, no wide render); a crop of the vertical film would cut the type, so none is made' });
jobs.push(wideReady.then(() => {}));

// 3. 4:5 feed cut: a straight crop that keeps the whole type-safe area of the vertical film (words and logos sit inside y 260 to 1560, studio/FILM_AGENT.md)
let feedIsCrop = false;
const crop45 = job('4:5', async () => { const o = join(OUT, N('4x5-1080x1350.mp4')); const fd = hasComp(/^Film(Feed|Portrait|4x5)$/);
  if (fd) { await renderComp(fd, o, master); files.push({ name: basename(o), role: 'feed 4:5', route: 'rendered now from the film\'s code, composition ' + fd + ', master sound', use_for: 'Instagram and Facebook feed' }); return; }
  feedIsCrop = true;
  await must('4:5', ['-v', 'error', '-y', '-i', master, '-vf', 'crop=1080:1350:0:235', ...X264, '-c:a', 'copy', o]);
  files.push({ name: basename(o), role: 'feed 4:5', route: 'crop of the master, rows 235 to 1585: the type-safe area (260 to 1560) is whole, nothing is scaled', use_for: 'Instagram and Facebook feed' }); });

// 4. square
let squareIsReframe = false;
const crop11 = job('1:1', async () => { const o = join(OUT, N('1x1-1080x1080.mp4')); const sq = hasComp(/^FilmSquare$/);
  if (sq) { await renderComp(sq, o, master); files.push({ name: basename(o), role: 'square', route: 'rendered now from the film\'s code, composition FilmSquare, master sound', use_for: 'feed, carousel, marketplace' }); return; }
  // no square layout in the code: the type-safe area (1080 x 1300) is scaled to the square's height (0.833), so no word inside it is cut and nothing is stretched.
  // The 90 px left over on each side continue the picture: the film's outer 66 px (80 px of the master, where the brief allows no words or logos) mirrored at the edge,
  // then 24 px more of the same strip turned back, so the fill is continuous and holds no letter of a film that keeps its type inside the safe area.
  // Never black bars, a stretch or a blurred copy. Even numbers only (an odd offset leaves chroma on the wrong column). The result is looked at below and dropped when it shows.
  squareIsReframe = true;
  const fc = '[0:v]scale=900:1600:flags=lanczos,crop=900:1080:0:218,split=5[f][a1][a2][b1][b2];[a1]crop=66:1080:0:0,hflip[l1];[a2]crop=24:1080:42:0[l0];[b1]crop=66:1080:834:0,hflip[r1];[b2]crop=24:1080:834:0[r0];[l0][l1][f][r1][r0]hstack=inputs=5,format=yuv420p[v]';
  await must('1:1', ['-v', 'error', '-y', '-i', master, '-filter_complex', fc, '-map', '[v]', '-map', '0:a', ...X264, '-c:a', 'copy', o]);
  files.push({ name: basename(o), role: 'square', route: 'reframe of the master: type-safe area scaled to the square (0.83), 90 px each side mirrored from the picture\'s own word-free edge strip. The film\'s code has no FilmSquare composition; when it has one, it is rendered instead', use_for: 'feed, carousel, marketplace' }); });

// 4b. the two crops are looked at. A film that puts words outside the type-safe area gets them cut by a crop, and a mirrored edge can repeat an object:
// ffprobe cannot see either. Twelve moments of the master and of each crop go to the model; a crop it faults is taken out of the pack, with its reason.
const sheets: string[] = []; let lookCheck: any = null;
job('look at the crops', async () => { await Promise.all([crop45, crop11]);
  const mk = async (v: string, o: string) => { if (!existsSync(v)) return ''; const r = await ff(['-v', 'error', '-y', '-i', v, '-vf', 'fps=12/' + D.toFixed(3) + ',scale=380:-2,tile=4x3', '-frames:v', '1', '-q:v', '3', join(OUT, o)]); if (r.code === 0 && existsSync(join(OUT, o))) { sheets.push(o); return join(OUT, o); } return ''; };
  const v45 = join(OUT, N('4x5-1080x1350.mp4')), v11 = join(OUT, N('1x1-1080x1080.mp4'));
  const [sm, s45, s11] = await Promise.all([mk(master, 'check-master.jpg'), feedIsCrop ? mk(v45, 'check-4x5.jpg') : Promise.resolve(''), squareIsReframe ? mk(v11, 'check-1x1.jpg') : Promise.resolve('')]);
  if (opt['no-llm'] || !sm || (!s45 && !s11)) { lookCheck = { done: false, why: opt['no-llm'] ? '--no-llm' : 'no sheets' }; return; }
  try { const llm = await getLlm();
    const parts: any[] = ['Image 1: twelve moments of a vertical video ad (the master), in time order, left to right, top to bottom.', { image: sm }];
    if (s45) parts.push('Next image: the same twelve moments of a 4:5 crop of it (a band at the top and at the bottom is removed).', { image: s45 });
    if (s11) parts.push('Next image: the same twelve moments of a square version (top and bottom removed, picture slightly smaller, and the outer 8 % on the left and on the right is a mirrored continuation of the picture\'s own edge).', { image: s11 });
    parts.push('Compare each version with the master, moment by moment. type_whole = false when a word, number, price or logo that is whole in the master is cut by the frame edge or missing in that version (a word that is also partial in the master at that moment, because it is animating in or out, does not count). For the square, edges_clean = false when the left or right edge shows something a viewer would notice as wrong: mirrored or cut letters, an object visibly repeated as its mirror image, streaks or bars. A flat or softly textured ground that simply continues is clean. Say in "problem" what and at which moment (1 to 12), or "" when there is none.');
    const ver = { type: 'object', additionalProperties: false, required: ['type_whole', 'edges_clean', 'problem'], properties: { type_whole: { type: 'boolean' }, edges_clean: { type: 'boolean' }, problem: { type: 'string' } } };
    const r: any = await llm.ask({ model: process.env.GL_DELIVER_LOOK_MODEL || llm.MODELS.check, system: 'You check video ad files before they go to a paying customer. You are strict and literal: report only what you see in the frames.', parts, schema: { type: 'object', additionalProperties: false, required: ['crop_4x5', 'square'], properties: { crop_4x5: ver, square: ver } }, effort: 'medium', max_tokens: 4000, label: 'deliver-look' });
    lookCheck = { done: true, crop_4x5: s45 ? r.crop_4x5 : null, square: s11 ? r.square : null };
    const drop = (role: string, v: string, what: string, x: any) => { const i = files.findIndex((f) => f.role === role); if (i < 0) return; if (x.type_whole && x.edges_clean !== false) { files[i].checks = { ...(files[i].checks || {}), type_whole_and_edges_clean: true }; return; } files.splice(i, 1); rmSync(v, { force: true }); skipped.push({ what, why: 'made, looked at and taken out: ' + (x.problem || 'the look found a fault') + '. Sheet: ' + (what.startsWith('4:5') ? 'check-4x5.jpg' : 'check-1x1.jpg') }); };
    if (s45) drop('feed 4:5', v45, '4:5 (1080x1350)', { ...r.crop_4x5, edges_clean: true });
    if (s11) drop('square', v11, '1:1 (1080x1080)', r.square);
  } catch (e: any) { lookCheck = { done: false, why: String(e?.message || e).slice(0, 200) }; notes.push('the crops were not looked at (' + lookCheck.why + '): open check-4x5.jpg and check-1x1.jpg before sending'); }
});

// 5. without music: voice and effects only, from the mix stems
const mixInfo = AUDIO ? J(join(AUDIO, 'mix.json')) : null;
const stemMusic = AUDIO && join(AUDIO, 'stem_music.wav'); const stemSfx = AUDIO && join(AUDIO, 'stem_sfx.wav'); const voWav = AUDIO && join(AUDIO, 'vo.wav');
const mixWav = [FILM && join(FILM, 'public/mix.wav'), AUDIO && join(AUDIO, 'mix.wav')].filter((p) => p && existsSync(p as string))[0] as string | undefined;
let noMusicMethod = '';
job('no music', async () => {
  if (!stemMusic || !existsSync(stemMusic)) throw new Error('no music stem (studio/audio/stem_music.wav) for this film');
  const a = join(TMP, 'nomusic.m4a'); const red = Math.abs(Number(mixInfo?.limiter_max_reduction_db ?? 0));
  const [pm, ps] = await Promise.all([mixWav ? probe(mixWav) : Promise.resolve({ ok: false } as Probe), probe(stemMusic)]);
  if (mixWav && pm.ok && Math.abs((pm.duration || 0) - D) <= 0.05 && Math.abs((ps.duration || 0) - D) <= 0.05 && red <= 1.5) {
    // the mix minus its own music stem (same gain staging, sample aligned): what is left is the voice and the effects exactly as they sit in the film
    await must('no music', ['-v', 'error', '-y', '-i', mixWav, '-i', stemMusic, '-filter_complex', '[1:a]aeval=-val(0)|-val(1):c=same[inv];[0:a][inv]amix=inputs=2:normalize=0,aresample=192000,alimiter=limit=0.84:attack=3:release=60:level=false,aresample=48000[a]', '-map', '[a]', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2', '-t', D.toFixed(4), a]);
    noMusicMethod = 'the film\'s mix minus its music stem (limiter reduction in the mix ' + red + ' dB)';
  } else if (stemSfx && existsSync(stemSfx) && voWav && existsSync(voWav)) {
    await must('no music', ['-v', 'error', '-y', '-i', voWav, '-i', stemSfx, '-filter_complex', '[0:a][1:a]amix=inputs=2:normalize=0,aresample=192000,alimiter=limit=0.84:attack=3:release=60:level=false,aresample=48000[a]', '-map', '[a]', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2', '-t', D.toFixed(4), a]);
    noMusicMethod = 'voice track plus effects stem';
  } else throw new Error('stems do not line up with the master (mix ' + pm.duration + ' s, music stem ' + ps.duration + ' s, master ' + D + ' s)');
  const mk = async (video: string, outName: string, role: string) => { const o = join(OUT, outName); await must(role, ['-v', 'error', '-y', '-i', video, '-i', a, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-t', D.toFixed(4), '-movflags', '+faststart', o]); files.push({ name: outName, role, route: 'picture of the ' + (role.includes('wide') ? 'wide film' : 'master') + ', sound = ' + noMusicMethod, use_for: 'placements where you add a trending sound, or play it muted with captions' }); };
  await mk(master, N('9x16-no-music.mp4'), 'no music');
  if (await wideReady) await mk(wideOut, N('16x9-no-music.mp4'), 'no music wide');
});

// 6. without on-screen text: only from code
{ const clean = hasComp(/^Film(Clean|Textless|NoText)$/);
  if (clean) job('no text', async () => { const o = join(OUT, N('9x16-no-text.mp4')); await renderComp(clean, o, master); files.push({ name: basename(o), role: 'no on-screen text', route: 'rendered now from the film\'s code, composition ' + clean + ', master sound', use_for: 'your own text or another language on top' }); });
  else skipped.push({ what: 'version without on-screen text', why: 'the film\'s code has no text-free composition (FilmClean); the type is drawn into each scene, so it cannot be switched off without re-writing the film. Compositions found: ' + (comps.join(', ') || 'none') }); }

// 7. 4K: only a copy that already exists and is newer than the master
{ const u = join(RUNS, 'upscale4k', slug + '.mp4');
  if (existsSync(u) && statSync(u).mtimeMs >= statSync(master).mtimeMs) job('4K', async () => { const p = await probe(u); if (!p.ok || p.w !== 2160) throw new Error('4K copy does not open'); copyFileSync(u, join(OUT, N('9x16-2160x3840.mp4'))); files.push({ name: N('9x16-2160x3840.mp4'), role: '4K', route: 'factory/upscale4k.ts (sharp-ar: bicubic x2, unsharp, clamped to the source; never invents a letter), made earlier', use_for: 'large screens' }); });
  else skipped.push({ what: '4K (2160x3840)', why: 'no current 4K copy in RUNS/upscale4k. The route exists (bun factory/upscale4k.ts --slugs ' + slug + ' --machine IP --gpus N --upscaler sharp-ar, status/upscale4k.md) and needs a rented GPU machine, so this command does not start it' }); }

// 8. posters
job('poster', async () => { const p = join(BIZ, 'poster.jpg'); const o = join(OUT, N('poster-9x16.jpg'));
  if (existsSync(p)) copyFileSync(p, o); else await must('poster', ['-v', 'error', '-y', '-ss', (D * 0.6).toFixed(2), '-i', master, '-frames:v', '1', '-q:v', '2', o]);
  files.push({ name: basename(o), role: 'poster', route: existsSync(p) ? 'the film agent\'s poster frame' : 'frame at 60 % of the film', use_for: 'thumbnail, cover image' });
  const pw = [join(BIZ, 'poster-16x9.jpg'), STUDIO && join(STUDIO, 'out/poster-16x9.jpg')].filter((x) => x && existsSync(x as string))[0] as string | undefined;
  if (pw) { copyFileSync(pw, join(OUT, N('poster-16x9.jpg'))); files.push({ name: N('poster-16x9.jpg'), role: 'poster wide', route: 'the film agent\'s wide poster frame', use_for: 'YouTube thumbnail, website' }); } });

// 9. captions from the voice track's word times
type Word = { w: string; s: number; e: number; g?: string };
function words(p: string): Word[] { const j = J(p); if (!j) return []; let a: any[] = [];
  if (Array.isArray(j)) a = j; else if (Array.isArray(j.words)) a = j.words.filter((x: any) => !x.type || x.type === 'word'); else if (typeof j === 'object') a = Object.keys(j).filter((k) => Array.isArray(j[k])).sort((x, y) => +x - +y).flatMap((k) => j[k].map((x: any) => ({ ...x, g: k })));
  return a.map((x) => ({ w: String(x.word ?? x.text ?? x.w ?? '').trim(), s: +(x.from ?? x.start ?? x.s), e: +(x.to ?? x.end ?? x.e), g: x.g })).filter((x) => x.w && isFinite(x.s) && isFinite(x.e)).sort((x, y) => x.s - y.s); }
let transcript = '';
{ let src = ''; let ws: Word[] = [];
  if (AUDIO && existsSync(AUDIO)) { const ls = readdirSync(AUDIO); const cands = ['vo.words.json', 'vo_words.json', 'vo.stt.json', 'stt.json'].filter((f) => ls.includes(f));
    if (voWav && existsSync(voWav)) { const h = statSync(voWav).size; for (const f of ls) { const m = f.match(/^(vo?\d+\w*)\.wav$/); if (m && statSync(join(AUDIO, f)).size === h && sha(join(AUDIO, f)) === sha(voWav)) { const s = ls.find((x) => x === 'stt' + m[1].replace(/^vo?/, '') + '.json') || ls.find((x) => x === m[1] + '.stt.json'); if (s) cands.push(s); } } }
    for (const f of cands) { const w = words(join(AUDIO, f)); if (w.length >= 3 && w[w.length - 1].e <= D + 0.5) { ws = w; src = f; break; } } }
  // the voice is written the way it must be said, and speech-to-text spells by ear ("KaaFa", "Holdfast"): captions use the business's own spelling of its name
  { const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/(.)\1+/g, '$1'); const nt = name.split(/\s+/).filter(Boolean);
    for (const w of ws) { const m = w.w.match(/^([\p{L}\p{N}'’-]+)(\W*)$/u); if (!m) continue; const k = key(m[1]); if (k.length < 4) continue;
      const one = nt.find((t) => key(t) === k); if (one && one !== m[1]) { w.w = one + m[2]; continue; }
      for (let i = 0; i + 1 < nt.length; i++) if (key(nt[i] + nt[i + 1]) === k) { w.w = nt[i] + ' ' + nt[i + 1] + m[2]; break; } } }
  // names the film shows on screen ("Cait") come back spelled by ear from speech-to-text ("Kate"): ask for the spelling fixes, and accept only a word the film or the dossier really has
  let spellFix: string[] = [];
  if (ws.length && !opt['no-llm'] && FILM) { try {
    const srcDir = join(FILM, 'src'); const code = existsSync(srcDir) ? readdirSync(srcDir).filter((f) => /\.tsx?$/.test(f)).map((f) => txt(join(srcDir, f))).join('\n') : '';
    const lits = [...code.matchAll(/(['"`])((?:(?!\1)[^\n\\]){2,140})\1/g)].map((m) => m[2]).concat([...code.matchAll(/>([^<>{}\n]{2,140})</g)].map((m) => m[1].trim()));
    const shown = [...new Set(lits.filter((s) => /\p{L}{2}/u.test(s) && !/^[.\/@#]|[{}=;]|\.(png|jpe?g|webp|mp4|wav|svg|ttf|otf|woff2?)$/i.test(s)))].join('\n').slice(0, 7000);
    const tok = /[^\p{L}\p{N}'’-]+/u; const known = new Set((shown + ' ' + JSON.stringify({ ...dossier, contact: undefined })).split(tok).filter(Boolean));
    if (shown) { const llm = await getLlm();
      const r: any = await llm.ask({ model: process.env.GL_DELIVER_LOOK_MODEL || llm.MODELS.check, system: 'You fix spelling in captions made by speech-to-text for a short video ad. The speech-to-text spells names by ear. You are given the numbered words it heard and the text that the same film shows on screen. Return a fix only where a heard word is the same spoken word as a name or word in the on-screen text but spelled differently (for example a person or product name). Do not rephrase, do not fix numbers, do not change anything else. Most films need no fixes: return an empty list then.', parts: ['Business: ' + name + '\n\nHEARD WORDS\n' + ws.map((w, i) => i + ': ' + w.w).join('\n') + '\n\nON-SCREEN TEXT AND STRINGS FROM THE FILM\'S CODE\n' + shown], schema: { type: 'object', additionalProperties: false, required: ['fixes'], properties: { fixes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['i', 'to'], properties: { i: { type: 'integer' }, to: { type: 'string' } } } } } }, effort: 'low', max_tokens: 1500, label: 'deliver-captions' });
      for (const f of r?.fixes || []) { const w = ws[f.i]; const m = w?.w.match(/^([\p{L}\p{N}'’-]+)(\W*)$/u); const to = String(f.to || '').trim();
        if (!m || !/^[\p{L}\p{N}'’-]+$/u.test(to) || to === m[1] || !known.has(to) || known.has(m[1]) || Math.abs(to.length - m[1].length) > 3) continue;
        spellFix.push(m[1] + ' -> ' + to); w.w = to + m[2]; } }
  } catch (e: any) { notes.push('captions: the spelling look did not run (' + String(e?.message || e).slice(0, 120) + '); names are spelled as speech-to-text heard them'); } }
  if (ws.length) { const cues: { s: number; e: number; t: string }[] = []; let cur: Word[] = [];
    const flush = () => { if (cur.length) cues.push({ s: cur[0].s, e: cur[cur.length - 1].e, t: cur.map((x) => x.w).join(' ') }); cur = []; };
    for (const w of ws) { const prev = cur[cur.length - 1]; const len = cur.map((x) => x.w).join(' ').length; if (prev && ((/[.!?]$/.test(prev.w) && !/^\d+\.$/.test(prev.w)) || (prev.g !== undefined && prev.g !== w.g) || (len > 22 && /,$/.test(prev.w)) || w.s - prev.e > 0.6 || cur.map((x) => x.w).join(' ').length + 1 + w.w.length > 38)) flush(); cur.push(w); } flush();
    cues.forEach((c, i) => { const next = cues[i + 1]?.s ?? D; c.e = Math.min(Math.max(c.e + 0.25, c.s + 0.7), next - 0.04, D); });
    const ts = (t: number, sep: string) => { const ms = Math.max(0, Math.round(t * 1000)); const p = (n: number, l = 2) => String(n).padStart(l, '0'); return p(Math.floor(ms / 3600000)) + ':' + p(Math.floor(ms / 60000) % 60) + ':' + p(Math.floor(ms / 1000) % 60) + sep + p(ms % 1000, 3); };
    writeFileSync(join(OUT, slug + '.srt'), cues.map((c, i) => (i + 1) + '\n' + ts(c.s, ',') + ' --> ' + ts(c.e, ',') + '\n' + c.t + '\n').join('\n'));
    writeFileSync(join(OUT, slug + '.vtt'), 'WEBVTT\n\n' + cues.map((c) => ts(c.s, '.') + ' --> ' + ts(c.e, '.') + '\n' + c.t + '\n').join('\n'));
    transcript = ws.map((x) => x.w).join(' ');
    const okOrder = cues.every((c, i) => c.e > c.s && (i === 0 || c.s >= cues[i - 1].e));
    files.push({ name: slug + '.srt', role: 'captions', route: 'word times of the film\'s voice track (studio/audio/' + src + '), ' + cues.length + ' cues, language ' + lang + (spellFix.length ? '; spelling set to what the film shows on screen: ' + spellFix.join(', ') : ''), checks: { cues_in_order: okOrder, inside_film: cues[cues.length - 1].e <= D + 0.01 }, use_for: 'upload beside the video on Meta, TikTok, YouTube' });
    files.push({ name: slug + '.vtt', role: 'captions (web)', route: 'same cues as the .srt', use_for: 'website video player' });
  } else skipped.push({ what: 'captions (.srt)', why: AUDIO && voWav && existsSync(voWav) ? 'the film has a voice track but no word times were kept beside it; transcribing again costs money, so it is not done here (transcribe studio/audio/vo.wav, then run this again)' : 'the film has no voice track' }); }

// 10. ad texts, in the business's language, every line backed by the dossier
let adsCost = 0; let adsCheck: any = null;
const norm = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[\u2018\u2019\u201C\u201D"'`´]/g, '').replace(/[^\p{L}\p{N}%$€£.,]+/gu, ' ').replace(/\s+/g, ' ').trim();
if (!opt['no-ads'] && !opt['no-llm']) job('ads.md', async () => {
  const llm = await getLlm();
  const { contact, keenable, signals, images, brand, competitor_ads, own_ads, ads, ads_active, ...pub } = dossier;
  const deep = txt(join(BIZ, 'DEEP.md')).slice(0, 14000);
  const source = JSON.stringify({ ...pub, tone: brand?.tone }, null, 1).slice(0, 30000) + (deep ? '\n\nDEEP.md\n' + deep : '');
  const corpus = norm(JSON.stringify(dossier.contact ? { ...dossier, contact: undefined } : dossier) + ' ' + txt(join(BIZ, 'DEEP.md')));
  const item = { type: 'object', additionalProperties: false, required: ['text', 'evidence'], properties: { text: { type: 'string' }, evidence: { type: 'array', items: { type: 'string' } } } };
  const schema = { type: 'object', additionalProperties: false, required: ['language', 'voice', 'meta_primary_texts', 'meta_headlines', 'meta_cta', 'tiktok_texts', 'tiktok_cta'], properties: { language: { type: 'string' }, voice: { type: 'string' }, meta_primary_texts: { type: 'array', items: item }, meta_headlines: { type: 'array', items: item }, meta_cta: { type: 'string', enum: ['Shop now', 'Learn more', 'Order now', 'Book now', 'Get offer', 'Subscribe', 'Contact us', 'Sign up'] }, tiktok_texts: { type: 'array', items: item }, tiktok_cta: { type: 'string', enum: ['Shop now', 'Learn more', 'Order now', 'Book now', 'Contact us', 'Subscribe', 'Visit store'] } } };
  const system = 'You write the ad texts that go beside a finished video ad, for the owner of one small business to paste into Meta Ads and TikTok Ads. Write as the business itself, in its own language (code given) and in the voice of its own website: reuse its own phrases where they exist. Three Meta primary texts (each under 125 characters when you can, never over 280; three different angles: the product, the proof or origin, the offer or occasion), three Meta headlines (each 40 characters or fewer), three TikTok ad texts (each 100 characters or fewer, no hashtags unless the business uses them), one call-to-action button each. HARD RULE: every factual statement (a price, a number, a place, an ingredient, an offer, a delivery promise, a review, a date, a superlative) must be in the source below. For every text give "evidence": one or more passages copied character for character from the source (5 to 25 words each) that back it. No invented numbers, discounts, deadlines, guarantees, awards, customer counts or reviews; no "best", "number one" or health claims unless the source has those exact words as the business\'s own. If the source has no offer, write no offer. "voice": one sentence on the voice you matched and where you saw it. No emoji unless their own copy uses them. No dashes as punctuation.';
  const user = (extra: string) => ['Business: ' + name + '\nLanguage code: ' + lang + '\nWebsite: ' + (dossier.url || '') + (transcript ? '\nWhat the film\'s voice says (for tone and continuity; not a source of facts): ' + transcript : '') + '\n\nSOURCE (the dossier; the only source of facts):\n' + source + extra];
  const check = (r: any) => { const bad: string[] = []; const rows = [...(r.meta_primary_texts || []).map((x: any) => ['meta primary', x, 280]), ...(r.meta_headlines || []).map((x: any) => ['meta headline', x, 40]), ...(r.tiktok_texts || []).map((x: any) => ['tiktok', x, 100])] as [string, any, number][];
    for (const [kind, x, max] of rows) { x.problems = [];
      if (!x.text || [...x.text].length > max) x.problems.push('longer than ' + max + ' characters');
      if (!x.evidence?.length) x.problems.push('no evidence given');
      for (const q of x.evidence || []) if (norm(q).length < 8 || !corpus.includes(norm(q))) x.problems.push('evidence not found word for word in the dossier: "' + q.slice(0, 80) + '"');
      for (const n of norm(x.text).match(/[$€£]?\d[\d.,]*\s?%?/g) || []) { const d = n.replace(/[^\d]/g, ''); if (d && !corpus.replace(/[.,\s]/g, '').includes(d)) x.problems.push('number not in the dossier: ' + n.trim()); }
      if (x.problems.length) bad.push(kind + ' "' + x.text + '": ' + x.problems.join('; ')); }
    return { rows, bad }; };
  const model = process.env.GL_DELIVER_MODEL || llm.MODELS.creative;
  let r: any = await llm.ask({ model, system, parts: user(''), schema, effort: 'medium', max_tokens: 8000, label: 'deliver-ads' }); let c = check(r); let rounds = 1;
  if (c.bad.length) { rounds = 2; r = await llm.ask({ model, system, parts: user('\n\nYour last answer failed these checks. Write the whole answer again, fixing them (copy evidence exactly from the source, or drop the claim):\n' + c.bad.join('\n')), schema, effort: 'medium', max_tokens: 8000, label: 'deliver-ads-fix' }); c = check(r); }
  const keep = (a: any[]) => (a || []).filter((x) => !x.problems?.length);
  const P = keep(r.meta_primary_texts), H = keep(r.meta_headlines), T = keep(r.tiktok_texts);
  adsCheck = { model, rounds, written: c.rows.length, backed: P.length + H.length + T.length, dropped: c.bad, };
  const ev = (x: any) => x.evidence.map((q: string) => '  - source: "' + q.replace(/\s+/g, ' ') + '"').join('\n');
  const sec = (title: string, a: any[]) => '### ' + title + '\n\n' + a.map((x, i) => (i + 1) + '. ' + x.text + '\n' + ev(x)).join('\n\n') + '\n';
  writeFileSync(join(OUT, 'ads.md'), '# Ad texts for ' + name + '\n\nPaste these beside the video when you set up the ad. Language: ' + (r.language || lang) + '. ' + (r.voice || '') + '\n\nUnder every line is the passage that backs it, from our research file on your business (your website and public pages). Delete the "source" lines when you paste. Prices and offers were read on ' + String(dossier.refreshed_at || dossier.created_at || '').slice(0, 10) + ': check they are still right before the ad runs.\n\n## Meta (Instagram and Facebook)\n\n' + sec('Primary text (pick one, or let Meta rotate all three)', P) + '\n' + sec('Headline', H) + '\nButton: **' + r.meta_cta + '**. Link: ' + (dossier.url || 'your shop') + '\n\nVideo: the 4:5 file for the feed, the 9:16 file for Reels and Stories.\n\n## TikTok\n\n' + sec('Ad text', T) + '\nButton: **' + r.tiktok_cta + '**. Video: the 9:16 file' + (existsSync(join(OUT, slug + '.srt')) ? ', captions from the .srt' : '') + '.\n');
  files.push({ name: 'ads.md', role: 'ad texts', route: model + ' through the Claude gateway, then a word-for-word check of every evidence passage and every number against the dossier', checks: { every_line_backed: c.bad.length === 0, three_primary: P.length >= 3, three_headlines: H.length >= 3, three_tiktok: T.length >= 3 }, use_for: 'Meta Ads Manager, TikTok Ads Manager' });
});
else skipped.push({ what: 'ads.md', why: opt['no-llm'] ? '--no-llm' : '--no-ads' });

await Promise.all(jobs);
adsCost = llmMod ? +llmMod.costUsd().toFixed(3) : 0;

// ---------- the checks ----------
const vids = files.filter((f) => f.name.endsWith('.mp4'));
await Promise.all(vids.map(async (f) => { const p = join(OUT, f.name); const [pr, ms] = await Promise.all([probe(p), measure(p)]);
  const exp = f.name.match(/-(\d{3,4})x(\d{3,4})\.mp4$/); const wantW = exp ? +exp[1] : f.role.includes('wide') ? 1920 : 1080; const wantH = exp ? +exp[2] : f.role.includes('wide') ? 1080 : 1920;
  const head = ms.black.some(([a]) => a <= 0.3), tail = ms.black.some(([, b]) => b >= D - 0.3); const full = !f.role.startsWith('no music');
  Object.assign(f, { bytes: statSync(p).size, sha256: sha(p), width: pr.w, height: pr.h, fps: pr.fps, duration_s: pr.duration, lufs: ms.lufs, true_peak_db: ms.peak });
  f.checks = { plays: pr.ok && ms.code === 0 && ms.errors.length === 0 && pr.vcodec === 'h264' && pr.pix === 'yuv420p' && pr.acodec === 'aac', size: pr.w === wantW && pr.h === wantH, duration_matches_master: Math.abs((pr.duration || 0) - D) <= 2 * frame + 0.03,
    loudness_sane: isFinite(ms.lufs) && isFinite(ms.peak) && ms.peak <= -0.3 && (full ? ms.lufs >= -18 && ms.lufs <= -11 : ms.lufs >= -40 && ms.lufs <= -11), no_black_head_or_tail: !head && !tail };
  if (ms.errors.length) (f.checks as any).decode_errors = ms.errors.join(' | '); if (ms.black.length) (f.checks as any).black_segments = JSON.stringify(ms.black); }));
for (const f of files) if (!f.bytes) { const p = join(OUT, f.name); f.bytes = statSync(p).size; f.sha256 = sha(p); f.checks = { ...(f.checks || {}), not_empty: f.bytes > 200 }; }
// the no-music cut must really be quieter than the master and still carry sound
{ const m = files.find((f) => f.role === 'master'), n = files.find((f) => f.role === 'no music'); if (m && n && n.checks) n.checks.music_removed = (n.lufs ?? 0) < (m.lufs ?? 0) - 0.5; }

// ---------- licence, readme, manifest, zip ----------
const today = new Date().toISOString().slice(0, 10);
writeFileSync(join(OUT, 'LICENCE.md'), '# Your licence, in plain words\n\nThis ad was made for ' + name + ' by Tomorrows Studio (tomorrowsstudio.com). Bought on ' + today + '.' + (opt.key ? ' Licence key: ' + opt.key + '.' : ' Your licence key is on your page.') + '\n\n## What you may do\n\n- Run it as a paid ad and post it anywhere: Instagram, Facebook, TikTok, YouTube, your website, your shop, e-mail, screens, print stills.\n- For as long as you like, in every country. There is nothing to renew and no fee per view.\n- Cut it, resize it, translate it, put your own text on it, or hand it to your agency or freelancer to do so.\n- Use every file in this pack the same way: all the formats, the poster, the captions and the ad texts.\n\n## What stays yours\n\n- Your name, logo, product photos and the words from your website. We used them to make this ad for you and claim no right to them.\n\n## What you may not do\n\n- Sell or give the film on as a template or stock footage, or use it to advertise another business.\n\n## Voice, music and pictures\n\n- The voice is synthetic. It is not a recording of a real person.\n- The music and sound were made for this film.\n- Pictures of your products come from your own website. If a photo on your site belongs to someone else (a photographer, a supplier), their terms still apply to it.\n\n## What you answer for\n\n- The ad says what your website said when we made it. Prices, offers and stock change: check them before the ad runs. What an ad claims is the advertiser\'s responsibility on every platform.\n\n## Us\n\n- We may show the film as an example of our work. Tell us if you would rather we did not, and we will take it down.\n- Something wrong with a file, or a change you want: answer the message we sent you.\n');
const row = (f: FileRow) => '| ' + f.name + ' | ' + (f.width ? f.width + ' x ' + f.height + (f.duration_s ? ', ' + f.duration_s + ' s' : '') : f.role) + ' | ' + (f.use_for || '') + ' |';
writeFileSync(join(OUT, 'README.md'), '# ' + name + ': your ad pack\n\n| file | what | use it for |\n|---|---|---|\n' + files.map(row).join('\n') + '\n| LICENCE.md | what you may do with all of this | keep |\n' + '\nAll videos: H.264, 30 frames a second, stereo sound at 48 kHz, ready to upload as they are.\n');
files.push({ name: 'LICENCE.md', role: 'licence note', route: 'fixed text in pipeline/deliver.ts (draft: the terms are not approved yet)', bytes: statSync(join(OUT, 'LICENCE.md')).size, sha256: sha(join(OUT, 'LICENCE.md')), checks: { not_empty: true } });
files.push({ name: 'README.md', role: 'what is in the pack', route: 'from this manifest', bytes: statSync(join(OUT, 'README.md')).size, sha256: sha(join(OUT, 'README.md')), checks: { not_empty: true } });
rmSync(TMP, { recursive: true, force: true });
const failed = files.flatMap((f) => Object.entries(f.checks || {}).filter(([k, v]) => v === false).map(([k]) => f.name + ': ' + k));
const order = ['master', 'wide', 'feed 4:5', 'square', 'no music', 'no music wide', 'no on-screen text', '4K', 'poster', 'poster wide', 'captions', 'captions (web)', 'ad texts', 'licence note', 'what is in the pack'];
files.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
const manifest: any = { slug, name, language: lang, made_at: new Date().toISOString(), made_by: 'bun pipeline/deliver.ts ' + slug, master: { file: master, width: M.w, height: M.h, fps: M.fps, duration_s: D }, film_code: { dir: FILM || null, compositions: comps }, files, skipped, notes, ads_check: adsCheck, crops_looked_at: lookCheck, sheets,
  cost: { llm_list_price_usd: adsCost, llm_billing: 'Claude gateway, flat rate: no money is charged per pack', gpu_usd: 0, paid_api_usd: 0 }, checks_passed: failed.length === 0, checks_failed: failed, seconds: 0, zip: null as any };
if (!opt['no-zip']) { const z = join(OUT, slug + '-ad-pack.zip'); rmSync(z, { force: true }); writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
  // the 4K file stays beside the zip as its own download: it would triple the pack
  const inZip = files.filter((f) => f.role !== '4K');
  const r = await sh(['nice', '-n', '10', 'zip', '-0', '-j', '-q', z, ...inZip.map((f) => join(OUT, f.name))]); if (r.code !== 0) { failed.push('zip: ' + r.err.slice(-200)); manifest.checks_passed = false; }
  else { const t = await sh(['unzip', '-tq', z]); manifest.zip = { name: basename(z), bytes: statSync(z).size, files: inZip.length, beside_the_zip: files.filter((f) => f.role === '4K').map((f) => f.name), test_ok: t.code === 0 }; if (t.code !== 0) { failed.push('zip: unzip -t failed'); manifest.checks_passed = false; } } }
manifest.seconds = +((Date.now() - T0) / 1000).toFixed(1); manifest.checks_failed = failed;
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
for (const s of skipped) log('skipped ' + s.what + ': ' + s.why.slice(0, 160));
for (const f of failed) log('CHECK FAILED ' + f);
console.log('DELIVER ' + JSON.stringify({ slug, out: OUT, files: files.length, skipped: skipped.map((s) => s.what), checks_passed: manifest.checks_passed, failed, seconds: manifest.seconds, llm_list_price_usd: adsCost, zip_bytes: manifest.zip?.bytes ?? null }));
process.exit(manifest.checks_passed ? 0 : 1);
