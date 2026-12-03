#!/usr/bin/env bun
// revise-live: a REAL, timed text-change revision of a real studio film, for the studio lane's "revision" station.
//   cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/studio/revise-live.ts            # new timed run (new copy) + media + JSON
//   cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/studio/revise-live.ts --latest   # media + JSON again from the newest run, no new run
//   ... --slug swmsweets [--src DIR]   # the business and its change come from CHANGES below (default kakkugalleria = the fallback run at the JSON's top level; others land in bySlug[slug])
// What a run does (every step timed with its real start and end):
//   0. copies the finished Remotion project RUNS/biz/<slug>/studio/film to /bulk3/runs/arctichack/world/revise/<slug>-<UTC>/film (the original is never touched)
//   1. renders the unchanged copy on the farm (studio/tools/render.ts) -> out/before.mp4 (not part of the revision time)
//   2. writes the owner-style note to note.txt with an ISO timestamp  <- the clock starts here
//   3. a headless Fable 5.2 agent (Claude Code on the Claude gateway, Read/Edit/Grep/Glob only, confined to the copy) reads the note and edits the film's code
//   4. renders the edited copy on the farm the same way -> out/after.mp4
//   5. verifies: ffprobe of after.mp4, the changed frame differs from before, an untouched frame is identical    <- the clock stops here
//   then: 540 px clips (no audio, -g 15, faststart) and posters into media/studio/revise/, JSON to public/data/studio/revise-live.json
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO = '/home/ubuntu/work/arctichack';
const RUNS = '/bulk3/runs/arctichack';
const argv = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const FALLBACK = 'kakkugalleria';
// One text change per business. The new words must be a fact of the business (fact + evidence), the note is ours in the owner's voice.
type Change = { name: string; about: string; what: string; lineBefore: string; lineAfter: string; note: string; noteShort: string; noteLocal?: string; fit?: string;
  win: { start: number; dur: number }; posterF: number; sameF: number; change: [number, number, number]; detail: [number, number, number, number]; verifyY: [number, number];
  fact: { text: string; evidence: string; file: string; url?: string; caveat?: string }; gaps: string[] };
const CHANGES: Record<string, Change> = {
  kakkugalleria: { name: 'Kakkugalleria', about: 'a Helsinki patisserie', what: 'price line',
    lineBefore: '28,50 € - 56,00 €', lineAfter: 'alkaen 28,50 €',
    noteLocal: 'Hintalapussa haarukka 28,50 € - 56,00 € näyttää kalliilta. Laittakaa siihen vain alkaen 28,50 €.',
    note: 'The price range 28,50 € - 56,00 € on the tag looks expensive. Just put "alkaen 28,50 €" (from 28,50 €).',
    noteShort: 'Just put "alkaen 28,50 €".',   // the words of the note the station prints (an excerpt, at most 9 words)
    win: { start: 2.8, dur: 1.4 }, posterF: 118, sameF: 300, change: [100, 107, 134], detail: [1080, 330, 0, 1275], verifyY: [1100, 1620],
    fact: { text: 'Hintaluokka: 28,50€ - 56,00€', evidence: 'd84', file: join(RUNS, 'biz/kakkugalleria/deep/evidence.json'), url: 'https://kakkugalleria.com/tuote/mustaherukkajuustokakku/' },
    gaps: ['"alkaen" (from) is our wording; the fact behind it (lowest price 28,50 €) is theirs (d84).'] },
  // end card (B8, frames 525-600): the headline rises at f527-536 and holds to the end
  swmsweets: { name: 'Stick With Me Sweets', about: 'a New York chocolate maker (202A Mott Street)', what: 'end-card headline',
    lineBefore: 'Artisanal Chocolates', lineAfter: 'Small Batches Big Flavors',
    note: 'On the last card, swap "Artisanal Chocolates" for our own line: "Small Batches Big Flavors".',
    noteShort: 'Swap "Artisanal Chocolates" for our own line.',
    fit: 'The new line is longer than the old one. It must stay on one line and fully inside the frame with the side margins the old line had, in both layouts (vertical: 1080 px wide, centred; wide: the text column starts at left 880 of 1920). Lower the font size of this one line only as much as that needs.',
    win: { start: 14.0, dur: 6.0 }, posterF: 580, sameF: 300, change: [527, 536, 600], detail: [1080, 330, 0, 684], verifyY: [660, 1040],
    fact: { text: 'Small Batches Big Flavors', evidence: 'e4, e5', file: join(RUNS, 'biz/swmsweets/dossier.json'), url: 'https://swmsweets.com',
      caveat: 'their own homepage headline as captured 2017-12-13 and 2018-02-22 (dossier facts.tagline); the homepage today reads "Artisanal Chocolates" (e7)' },
    gaps: ['"Small Batches Big Flavors" is their own line from their 2017-18 homepage (dossier e4, e5); their homepage today reads "Artisanal Chocolates" (e7).'] },
};
const SLUG = argv('--slug') ?? FALLBACK;
const C = CHANGES[SLUG]; if (!C) { console.error('no change configured for ' + SLUG + ' (have: ' + Object.keys(CHANGES).join(', ') + ')'); process.exit(2); }
const NAME = C.name;
const ORIG = join(RUNS, 'biz', SLUG, 'studio');
const REVROOT = join(RUNS, 'world/revise');
const MEDIA = join(RUNS, 'world/media/studio/revise');
const JSON_OUT = join(REPO, 'world/public/data/studio/revise-live.json');
const TMP = '/tmp/studio-revise';
const LINE_BEFORE = C.lineBefore, LINE_AFTER = C.lineAfter;
const NOTE_FI = C.noteLocal ?? '';                // the note in the owner's language when that is not English
const NOTE_EN = C.note;
const WIN = C.win;                                // clip window, seconds of the film, around the changed words
const POSTER_F = C.posterF, POSTER_T = POSTER_F / 30;   // a frame with the changed words fully in
const SAME_F = C.sameF;                           // a frame the note does not touch: must stay identical
const DETAIL = 'crop=' + C.detail.join(':');      // the changed words, full width (vertical film, 1080x1920)
const VY0 = Math.floor(C.verifyY[0] / 4), VY1 = Math.ceil(C.verifyY[1] / 4);   // the changed region as rows of the 270x480 verify frame
const PRE = SLUG === FALLBACK ? '' : SLUG + '-';  // media file prefix (the fallback keeps its bare names)
const latest = process.argv.includes('--latest');
// --src DIR: copy this Remotion project instead of the live one (e.g. a frozen snapshot while a studio run is rewriting the live one)
const SRC = (() => { const i = process.argv.indexOf('--src'); return i > 0 ? process.argv[i + 1] : join(ORIG, 'film'); })();

const iso = () => new Date().toISOString();
const sh = async (cmd: string[], cwd = REPO, env: Record<string, string | undefined> = process.env) => {
  const p = Bun.spawn(cmd, { cwd, env: env as any, stdout: 'pipe', stderr: 'pipe' });
  const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: o, err: e };
};
const must = async (cmd: string[], cwd = REPO) => { const r = await sh(cmd, cwd); if (r.code) throw new Error(cmd.join(' ') + ' -> ' + r.code + '\n' + (r.out + r.err).slice(-1500)); return r; };
// encodes (libx264) go to the GPU machines' CPU farm through the farm lane's drop-in wrapper (rule 15:34 EET: nothing heavy on the box); stills stay local
const FARM_PATH = REPO + '/factory/farm/bin:' + process.env.PATH;
const ff = async (args: string[]) => { const r = await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-threads', '2', ...args], REPO, { ...process.env, PATH: FARM_PATH }); if (r.code) throw new Error('ffmpeg ' + args.join(' ') + ' -> ' + r.code + '\n' + (r.out + r.err).slice(-1500)); return r; };
const probe = async (f: string) => JSON.parse((await must(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=width,height,codec_name,pix_fmt,r_frame_rate,nb_read_packets:format=duration', '-of', 'json', f])).out);
// one frame as 270x480 gray bytes (accurate seek, light): the verify compares frames of the two films pixel by pixel
const gray = async (f: string, n: number) => {
  const p = Bun.spawn(['nice', '-n', '10', '/usr/bin/ffmpeg', '-v', 'error', '-threads', '2', '-ss', (n / 30 + 0.001).toFixed(3), '-i', f, '-frames:v', '1', '-vf', 'scale=270:480', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'], { stdout: 'pipe', stderr: 'pipe' });
  const b = new Uint8Array(await new Response(p.stdout).arrayBuffer()); await p.exited; if (b.length !== 270 * 480) throw new Error('frame ' + n + ' of ' + f + ': ' + b.length + ' bytes'); return b;
};
// mean absolute difference (0-255) over rows y0..y1 of the 270x480 frame
const mad = (a: Uint8Array, b: Uint8Array, y0 = 0, y1 = 480) => { let s = 0; for (let i = y0 * 270; i < y1 * 270; i++) s += Math.abs(a[i] - b[i]); return +(s / ((y1 - y0) * 270)).toFixed(3); };
const step = async <T>(steps: any[], what: string, fn: () => Promise<T>, timed = true): Promise<T> => {
  const s = Date.now(); const startedAt = iso(); console.error('revise-live: ' + what + ' ...');
  const r = await fn(); const e = Date.now();
  steps.push({ what, startedAt, endedAt: iso(), seconds: +((e - s) / 1000).toFixed(1), timed });
  console.error('revise-live: ' + what + ' done in ' + ((e - s) / 1000).toFixed(1) + ' s'); return r;
};
const render = async (dir: string, name: string) => {
  const r = await sh(['nice', '-n', '10', 'bun', join(REPO, 'studio/tools/render.ts'), join(dir, 'film'), join(dir, 'out', name + '.mp4'), '--comp', 'Film']);
  writeFileSync(join(dir, 'render-' + name + '.log'), r.out + r.err);
  if (r.code || !existsSync(join(dir, 'out', name + '.mp4'))) throw new Error('render ' + name + ' failed: ' + (r.out + r.err).slice(-1500));
  const line = r.out.split('\n').find((l) => l.startsWith('RENDER ')); return line ? JSON.parse(line.slice(7)) : null;
};

async function newRun(): Promise<string> {
  // never copy while a studio film/revise run is writing this project
  for (let i = 0; i < 180 && SRC === join(ORIG, 'film'); i++) {
    let lock: any = {}; try { lock = JSON.parse(readFileSync(join(ORIG, '.studio.lock'), 'utf8')); } catch {}
    let alive = false; if (lock.pid) { try { process.kill(lock.pid, 0); alive = true; } catch {} }
    if (!alive) break; if (i === 0) console.error('revise-live: studio run ' + lock.pid + ' is writing ' + SLUG + ', waiting'); await Bun.sleep(10000);
  }
  const stamp = iso().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const dir = join(REVROOT, SLUG + '-' + stamp); mkdirSync(join(dir, 'out'), { recursive: true });
  const steps: any[] = [];
  await step(steps, 'copy the finished film project (Remotion) to a revision folder', () => must(['cp', '-a', SRC, join(dir, 'film')]), false);
  const src = join(dir, 'film/src/Film.tsx');
  if (!readFileSync(src, 'utf8').includes(LINE_BEFORE)) throw new Error('the line "' + LINE_BEFORE + '" is not in ' + src + ' any more: choose a new note');
  writeFileSync(join(dir, 'Film.before.tsx'), readFileSync(src));
  // the take before: reused from an earlier run when the project is byte-for-byte the same (cp -a keeps mtimes), else rendered on the farm
  const srcHash = (await sh(['bash', '-c', 'cd ' + JSON.stringify(join(dir, 'film')) + ' && find src public package.json remotion.config.ts -type f -printf "%P %s %T@\\n" | sort | md5sum'])).out.split(' ')[0];
  const prev = existsSync(REVROOT) ? readdirSync(REVROOT).filter((d) => d.startsWith(SLUG + '-') && join(REVROOT, d) !== dir).map((d) => join(REVROOT, d)).filter((d) => existsSync(join(d, 'source.hash')) && readFileSync(join(d, 'source.hash'), 'utf8').trim() === srcHash && existsSync(join(d, 'out/before.mp4'))).sort().pop() : undefined;
  const rb = prev
    ? await step(steps, 'take before reused from ' + prev + ' (same project files)', async () => { await must(['cp', '-a', join(prev, 'out/before.mp4'), join(dir, 'out/before.mp4')]); return { reusedFrom: prev }; }, false)
    : await step(steps, 'render the unchanged copy on the farm (the take before)', () => render(dir, 'before'), false);
  writeFileSync(join(dir, 'source.hash'), srcHash + '\n');

  // ---- the clock starts: the note arrives ----
  const noteAt = iso(); const t0 = Date.now();
  writeFileSync(join(dir, 'note.txt'), noteAt + '\n' + (NOTE_FI ? NOTE_FI + '\n(' + NOTE_EN + ')' : NOTE_EN) + '\n');
  steps.push({ what: 'note from the owner written to note.txt', startedAt: noteAt, endedAt: noteAt, seconds: 0, timed: true });

  const prompt = ['You are the studio revise agent for the ' + NAME + ' ad (' + C.about + '). The film is code: a Remotion project in ' + join(dir, 'film') + ' (src/Film.tsx, src/plan.ts).',
    ...(NOTE_FI ? ['The owner just sent this revision note (Finnish, English in brackets):', '', NOTE_FI, '(' + NOTE_EN + ')', ''] : ['The owner just sent this revision note:', '', NOTE_EN, '']),
    'Make exactly that change in the film code. The vertical (Film) and wide (FilmWide) versions share the same code. Keep the line\'s style, ' + (C.fit ? '' : 'size, ') + 'position and timing; change nothing else.',
    ...(C.fit ? [C.fit] : []),
    'Do not render, do not run anything: the render runs after you. Only read and edit files inside ' + dir + '.',
    'When done, reply with one line: the file, the old text and the new text.'].join('\n');
  writeFileSync(join(dir, 'agent-prompt.md'), prompt);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) { if (v === undefined) continue; if (/^(CLAUDE_CODE_|CLAUDECODE$|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_AGENT_SDK|CLAUDE_AUTOCOMPACT|ANTHROPIC_)/.test(k)) continue; env[k] = v; }
  let agentNote = '';
  await step(steps, 'agent reads the note and edits the line in the film code (Fable 5.2)', async () => {
    const p = Bun.spawn(['hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', 'claude', '-p', '--model', 'claude-fable-5-2', '--effort', 'high',
      '--output-format', 'json', '--permission-mode', 'dontAsk', '--tools', 'Read,Edit,Grep,Glob', '--allowed-tools', 'Read Edit Grep Glob', '--strict-mcp-config', '--add-dir', dir],
      { cwd: dir, env, stdin: new Blob([prompt]), stdout: 'pipe', stderr: 'pipe' });
    const timer = setTimeout(() => p.kill(), 8 * 60000);
    const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]); clearTimeout(timer);
    writeFileSync(join(dir, 'agent.json'), o + (e ? '\n' + e : ''));
    try { const j = JSON.parse(o); agentNote = String(j.result ?? '').trim(); } catch { agentNote = 'agent exit ' + code; }
  });
  const edited = readFileSync(src, 'utf8');
  let by = 'agent';
  if (!edited.includes(LINE_AFTER) || edited.includes(LINE_BEFORE)) {
    // fallback, said plainly in the JSON: the agent did not make the change, the script does it
    by = 'script (agent did not make the change: ' + agentNote.slice(0, 200) + ')';
    await step(steps, 'script edits the line (agent fallback)', async () => writeFileSync(src, readFileSync(join(dir, 'Film.before.tsx'), 'utf8').replace(LINE_BEFORE, LINE_AFTER)));
  }
  const diff = (await sh(['diff', join(dir, 'Film.before.tsx'), src])).out; writeFileSync(join(dir, 'Film.diff'), diff);
  const ra = await step(steps, 'render the edited film on the farm (bundle, 12 chunks, join with the mix)', () => render(dir, 'after'));
  const verify = await step(steps, 'verify the new film (ffprobe; changed frame differs, untouched frame identical)', async () => {
    const pa = await probe(join(dir, 'out/after.mp4')), pb = await probe(join(dir, 'out/before.mp4'));
    const s = pa.streams[0];
    const B = join(dir, 'out/before.mp4'), A = join(dir, 'out/after.mp4');
    const [b1, a1, b2, a2] = [await gray(B, POSTER_F), await gray(A, POSTER_F), await gray(B, SAME_F), await gray(A, SAME_F)];
    // rows VY0-VY1 of 480 = the changed region (C.verifyY of 1920)
    const v: any = { after: { w: s.width, h: s.height, codec: s.codec_name, pix: s.pix_fmt, fps: s.r_frame_rate, frames: +s.nb_read_packets, duration: +pa.format.duration }, beforeFrames: +pb.streams[0].nb_read_packets,
      diff: { tagRegionAtChangedFrame: mad(b1, a1, VY0, VY1), restOfChangedFrame: +((mad(b1, a1, 0, VY0) * VY0 + mad(b1, a1, VY1, 480) * (480 - VY1)) / (480 - (VY1 - VY0))).toFixed(3), untouchedFrame: mad(b2, a2) },
      region: { y: C.verifyY, rows: [VY0, VY1] },
      frames: { changed: POSTER_F, untouched: SAME_F }, units: 'mean absolute difference of 270x480 gray pixels, 0-255' };
    v.ok = v.after.w === 1080 && v.after.h === 1920 && v.after.frames === v.beforeFrames && v.diff.tagRegionAtChangedFrame > 1 && v.diff.restOfChangedFrame < 1 && v.diff.untouchedFrame < 1;
    if (!v.ok) throw new Error('verify failed: ' + JSON.stringify(v));
    return v;
  });
  const totalSeconds = +((Date.now() - t0) / 1000).toFixed(1);
  writeFileSync(join(dir, 'run.json'), JSON.stringify({ slug: SLUG, dir, src: SRC, noteAt, note: NOTE_EN, noteFi: NOTE_FI, lineBefore: LINE_BEFORE, lineAfter: LINE_AFTER, editedBy: by, agentSays: agentNote, steps, totalSeconds, renderBefore: rb, renderAfter: ra, verify, diff }, null, 1));
  return dir;
}

async function media(dir: string) {
  mkdirSync(MEDIA, { recursive: true }); mkdirSync(TMP, { recursive: true });
  // a stamp of what the media was cut from and how: a new run or a changed window makes everything stale
  const stampF = join(MEDIA, PRE + 'stamp.json'), stamp = JSON.stringify({ dir, WIN, POSTER_F, detail: C.detail, v: 4 });
  const same = existsSync(stampF) && readFileSync(stampF, 'utf8') === stamp;
  const Bf = join(dir, 'out/before.mp4'), Af = join(dir, 'out/after.mp4');
  const fresh = (o: string, src = Af) => same && existsSync(o) && statSync(o).size > 0 && statSync(o).mtimeMs > statSync(src).mtimeMs;
  const x264 = ['-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-g', '15', '-movflags', '+faststart'];
  for (const k of ['before', 'after']) {
    const src = join(dir, 'out', k + '.mp4'), mp4 = join(MEDIA, PRE + k + '.mp4'), jpg = join(MEDIA, PRE + k + '.jpg');
    if (!fresh(mp4, src)) await ff(['-ss', String(WIN.start), '-i', src, '-t', String(WIN.dur), '-an', '-vf', 'scale=540:-2:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-g', '15', '-movflags', '+faststart', mp4]);
    if (!fresh(jpg, src)) await ff(['-ss', String(POSTER_T), '-i', src, '-frames:v', '1', '-vf', 'scale=540:-2:flags=lanczos', '-q:v', '3', jpg]);
    const det = join(MEDIA, PRE + k + '-detail.jpg');   // the changed words large, full width
    if (!fresh(det, src)) await ff(['-ss', String(POSTER_T), '-i', src, '-frames:v', '1', '-vf', DETAIL, '-q:v', '3', det]);
  }
  // two composites, so the station plays two videos and the takes can never drift:
  //   pair.mp4  = take before | take after, side by side (2 x 540x960)
  //   crops.mp4 = the changed region of the take before over the same region of the take after, at film resolution
  const two = ['-ss', String(WIN.start), '-t', String(WIN.dur), '-i', Bf, '-ss', String(WIN.start), '-t', String(WIN.dur), '-i', Af];
  const pair = join(MEDIA, PRE + 'pair.mp4'), crops = join(MEDIA, PRE + 'crops.mp4');
  if (!fresh(pair)) await ff([...two, '-filter_complex', '[0:v]scale=' + TAKE.join(':') + ':flags=lanczos[a];[1:v]scale=' + TAKE.join(':') + ':flags=lanczos[b];[a][b]hstack=inputs=2', ...x264, pair]);
  if (!fresh(crops)) await ff([...two, '-filter_complex', '[0:v]' + DETAIL + '[a];[1:v]' + DETAIL + '[b];[a][b]vstack=inputs=2,scale=' + CROPS.join(':') + ':flags=lanczos', ...x264, crops]);
  writeFileSync(stampF, stamp);
}
// the station shows both composites at 1:1 pixels in a 400 px high row (projector 1920x1080), so they are encoded at exactly that size: light to decode
const even = (n: number) => Math.round(n / 2) * 2;
const ROW_H = 400;
const TAKE = [even(ROW_H * 9 / 16), ROW_H];                                 // one 9:16 take; pair.mp4 = 452x400
const CROPS = [even(ROW_H * C.detail[0] / (C.detail[1] * 2)), ROW_H];       // crops.mp4, e.g. 654x400 for a 1080x330 region

// is the take before the film the business would get today? (the live project can hold an unaccepted variant after a studio revise)
async function matchDelivered(dir: string) {
  const fin = join(RUNS, 'biz', SLUG, 'final.mp4'), B = join(dir, 'out/before.mp4'); if (!existsSync(fin)) return { final: fin, matches: null };
  const frames = [60, POSTER_F, SAME_F, 560]; const diffs: number[] = [];
  for (const n of frames) diffs.push(mad(await gray(B, n), await gray(fin, n)));
  return { final: fin, finalAt: new Date(statSync(fin).mtimeMs).toISOString(), frames, diffs, matches: diffs.every((d) => d < 1.5) };
}

// the edit as words: each changed line of Film.diff, cut to the words that changed with a little code around them (the station prints it large)
function wordDiff(a: string, b: string) {
  const tok = (x: string) => x.match(/[A-Za-z0-9_$.]+|\s+|[^A-Za-z0-9_$.\s]/g) ?? [];
  const A = tok(a), Bt = tok(b), n = A.length, m = Bt.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === Bt[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const seg: { t: '=' | '-' | '+'; s: string }[] = []; const push = (t: '=' | '-' | '+', x: string) => { const l = seg[seg.length - 1]; if (l && l.t === t) l.s += x; else seg.push({ t, s: x }); };
  let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === Bt[j]) { push('=', A[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) push('-', A[i++]); else push('+', Bt[j++]); }
  while (i < n) push('-', A[i++]); while (j < m) push('+', Bt[j++]);
  // a lone space between two changes belongs to the change ("Artisanal Chocolates" -> "Small Batches Big Flavors" reads as one swap)
  const out: typeof seg = [];
  for (let k = 0; k < seg.length; k++) {
    const g = seg[k], p = out[out.length - 1], nx = seg[k + 1];
    if (g.t === '=' && /^\s+$/.test(g.s) && p && p.t !== '=' && nx && nx.t !== '=') { out.push({ t: '-', s: g.s }, { t: '+', s: g.s }); continue; }
    out.push({ ...g });
  }
  // order every changed run as removed-then-added, merged
  const norm: typeof seg = []; let del = '', add = '';
  const flush = () => { if (del) norm.push({ t: '-', s: del }); if (add) norm.push({ t: '+', s: add }); del = ''; add = ''; };
  for (const g of out) { if (g.t === '-') del += g.s; else if (g.t === '+') add += g.s; else { flush(); norm.push(g); } } flush();
  return norm;
}
function diffLines(dir: string) {
  const before = readFileSync(join(dir, 'Film.before.tsx'), 'utf8').split('\n'), after = readFileSync(join(dir, 'film/src/Film.tsx'), 'utf8').split('\n');
  const hunks: any[] = [];
  if (before.length === after.length) { for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) hunks.push({ line: i + 1, before: before[i].trim(), after: after[i].trim(), words: wordDiff(before[i].trim(), after[i].trim()) }); }
  return { file: 'film/src/Film.tsx', linesInFile: after.length, changedLines: hunks.length || null, hunks: hunks.slice(0, 4) };
}

function build(dir: string, delivered: any) {
  const r = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8'));
  const short = (s: string, n = 140) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…');
  const timed = r.steps.filter((s: any) => s.timed);
  const M = './media/studio/revise/' + PRE;
  const ra = r.renderAfter ?? {};
  const out = {
    generatedAt: iso(), slug: r.slug, name: NAME,
    note: short(r.note), noteShort: C.noteShort, noteFull: r.note, noteFi: r.noteFi || undefined, noteBy: 'written by us in the owner\'s voice to test a real revision; the business did not send it',
    noteAt: r.noteAt, lineBefore: r.lineBefore, lineAfter: r.lineAfter, what: C.what,
    fact: C.fact,
    path: 'note to a Fable 5.2 agent that edited the ' + C.what + ' in the film\'s Remotion code (' + (r.editedBy === 'agent' ? 'agent made the edit' : r.editedBy) + '), render on the GPU farm, ffprobe and frame check',
    editedBy: r.editedBy, agentSays: short(String(r.agentSays ?? ''), 300),
    steps: timed.map((s: any) => ({ what: s.what, startedAt: s.startedAt, endedAt: s.endedAt, seconds: s.seconds })),
    render: { seconds: ra.seconds, bundleSeconds: ra.bundle_seconds, chunksSeconds: ra.chunks_seconds, joinSeconds: ra.join_seconds, chunks: ra.chunks, frames: ra.frames, machines: ra.machines, boxChunks: ra.box_chunks, source: join(dir, 'render-after.log') },
    code: diffLines(dir),
    totalSeconds: r.totalSeconds, totalDisplay: Math.floor(r.totalSeconds / 60) + ' min ' + Math.round(r.totalSeconds % 60) + ' s',
    measured: 'from the note\'s timestamp to the verified 1080x1920 mp4 (' + r.verify.after.frames + ' frames, ' + r.verify.after.duration.toFixed(1) + ' s, with the mix); the copy of the project and the take before were made before the note and are not counted; the wide 16:9 version was not re-rendered',
    before: M + 'before.mp4', after: M + 'after.mp4',
    beforePoster: M + 'before.jpg', afterPoster: M + 'after.jpg',
    beforeDetail: M + 'before-detail.jpg', afterDetail: M + 'after-detail.jpg', detailNote: 'full-resolution crop (' + C.detail[0] + 'x' + C.detail[1] + ' at y ' + C.detail[3] + ') of the changed words at the poster frame, for a large view of the change', detailSize: [C.detail[0], C.detail[1]], detailRect: { w: C.detail[0], h: C.detail[1], x: C.detail[2], y: C.detail[3] },
    // the two composites are not shown since the white look (3.12. 16:07 EET): file names only, so the scene preload does not fetch them
    composites: { dir: 'media/studio/revise/', pair: PRE + 'pair.mp4', pairSize: [TAKE[0] * 2, TAKE[1]], crops: PRE + 'crops.mp4', cropsSize: CROPS },
    pairNote: 'pair.mp4 = take before | take after side by side; crops.mp4 = the changed region (film y ' + C.detail[3] + ' to ' + (C.detail[3] + C.detail[1]) + ') of the take before over the same region of the take after; both cut from the same ' + WIN.dur + ' s of the two renders',
    clip: { filmStart: WIN.start, seconds: WIN.dur, posterAtFilm: +POSTER_T.toFixed(2) },
    changeAt: +(C.change[0] / 30 - WIN.start).toFixed(2), changeFullAt: +(C.change[1] / 30 - WIN.start).toFixed(2), changeUntil: +(C.change[2] / 30 - WIN.start).toFixed(2),
    verify: r.verify, beforeIsDeliveredFilm: delivered,
    setup: r.steps.filter((s: any) => !s.timed).map((s: any) => ({ what: s.what, startedAt: s.startedAt, endedAt: s.endedAt, seconds: s.seconds })),
    source: { film: join(RUNS, 'biz', SLUG, 'final.mp4'), originalProject: r.src ?? join(ORIG, 'film'), project: join(dir, 'film'), before: join(dir, 'out/before.mp4'), after: join(dir, 'out/after.mp4'),
      note: join(dir, 'note.txt'), diff: join(dir, 'Film.diff'), agent: join(dir, 'agent.json'), renderLog: join(dir, 'render-after.log'), run: join(dir, 'run.json'),
      fact: (C.fact.url ? C.fact.url + ' ' : '') + '"' + C.fact.text + '" (' + C.fact.file + ' ' + C.fact.evidence + ')',
      ...(SLUG === 'kakkugalleria' ? { price: 'https://kakkugalleria.com/tuote/mustaherukkajuustokakku/ "Hintaluokka: 28,50€ - 56,00€" (' + join(RUNS, 'biz', SLUG, 'deep/evidence.json') + ' d84)' } : {}) },
    gaps: [
      'The note is ours, written in the owner\'s voice; no client has sent a revision yet.',
      ...C.gaps,
      'Only the vertical 9:16 film was re-rendered and timed; the wide 16:9 version shares the code but was not rendered.',
      'Clips have no sound (the renders carry the mix).',
      ...(delivered.matches === false ? ['The take before is not frame-identical to the film delivered now (' + delivered.final + ', ' + delivered.finalAt + '): the film was revised after this run; rerun the script.'] : []),
    ],
  };
  mkdirSync(join(REPO, 'world/public/data/studio'), { recursive: true });
  // top level = the fallback business (shape unchanged); every other business under bySlug[slug], same shape
  let cur: any = {}; try { cur = JSON.parse(readFileSync(JSON_OUT, 'utf8')); } catch {}
  const bySlug = { ...(cur.bySlug ?? {}) }; delete cur.bySlug;
  let doc: any;
  if (SLUG === FALLBACK) doc = { ...out, bySlug };
  else { bySlug[SLUG] = out; doc = { ...(cur.slug ? cur : out), bySlug }; }
  const tmp = JSON_OUT + '.tmp'; writeFileSync(tmp, JSON.stringify(doc, null, 1)); JSON.parse(readFileSync(tmp, 'utf8')); require('node:fs').renameSync(tmp, JSON_OUT);
  return out;
}

let dir: string;
if (latest) {
  const runs = existsSync(REVROOT) ? readdirSync(REVROOT).filter((d) => d.startsWith(SLUG + '-') && existsSync(join(REVROOT, d, 'run.json'))).sort() : [];
  if (!runs.length) { console.error('no finished run under ' + REVROOT); process.exit(1); }
  dir = join(REVROOT, runs[runs.length - 1]);
} else dir = await newRun();
await media(dir);
const o = build(dir, await matchDelivered(dir));
console.log(JSON.stringify({ json: JSON_OUT, dir, totalSeconds: o.totalSeconds, steps: o.steps }, null, 1));
