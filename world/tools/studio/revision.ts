// Station 6 "revision": real revisions of our films (note, take before, take after, real minutes).
// Run: cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/studio/revision.ts
// Rerunnable: encodes only when the output is missing or older than its source. Every value comes from a file of ours.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, readdirSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = '/home/ubuntu/work/arctichack';
const RUNS = '/bulk3/runs/arctichack';
const RS = RUNS + '/review/studio';
const LOGS = RUNS + '/studio/logs';
const MEDIA = RUNS + '/world/media/studio/revision';
const URL = './media/studio/revision';
const OUT = join(REPO, 'world/public/data/studio/revision.json');
mkdirSync(MEDIA, { recursive: true });
mkdirSync(join(REPO, 'world/public/data/studio'), { recursive: true });
const gaps: string[] = [];

const sh = (cmd: string, args: string[]) => execFileSync('nice', ['-n', '10', cmd, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
const mtime = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0);
const fresh = (out: string, src: string) => existsSync(out) && mtime(out) > mtime(src);
const probe = (f: string) => {
  const j = JSON.parse(sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', f]));
  return { w: j.streams[0].width as number, h: j.streams[0].height as number, dur: Number(j.format.duration) };
};
const X264 = ['-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-g', '15', '-movflags', '+faststart', '-threads', '2'];
// one ffmpeg at a time (execFileSync blocks)
let frozen = false; // set per item when a source was overwritten after its run: keep what we encoded then
function clip(src: string, out: string, from: number, dur: number, width: number) {
  if (fresh(out, src) || (frozen && existsSync(out))) return;
  if (frozen) throw new Error('source overwritten after the run and no earlier encode: ' + src);
  sh('ffmpeg', ['-y', '-v', 'error', '-threads', '2', '-ss', String(from), '-i', src, '-t', String(dur), '-vf', 'scale=' + width + ':-2:flags=lanczos', ...X264, out]);
}
function poster(src: string, out: string, at: number, width: number) {
  if (fresh(out, src) || (frozen && existsSync(out))) return;
  if (frozen) throw new Error('source overwritten after the run and no earlier encode: ' + src);
  sh('ffmpeg', ['-y', '-v', 'error', '-threads', '2', '-ss', String(at), '-i', src, '-frames:v', '1', '-vf', 'scale=' + width + ':-2:flags=lanczos', '-q:v', '3', out]);
}
const rel = (p: string) => p.replace(RUNS, 'RUNS').replace(REPO + '/', '');
const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/[\u201c\u201d]/g, '"').trim();

// ---- ledger: studio runs; a run whose session_id was seen before is a revise (resumed session)
type L = { at: string; lane?: string; slug: string; minutes: number; tokens_out: number; list_price_usd?: number; session_list_price_usd?: number; session_id?: string; billing?: string };
const ledger: L[] = readFileSync(RUNS + '/ledger.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((l: any) => l && l.lane === 'studio');
ledger.sort((a, b) => a.at.localeCompare(b.at));
const revises: L[] = [];
const lastAt = new Map<string, number>();
for (const l of ledger) {
  const end = Date.parse(l.at), start = end - l.minutes * 60_000;
  const prev = l.session_id ? lastAt.get(l.session_id) : undefined;
  // a resumed session that starts after the previous run of that session ended (overlapping lines are the same run written twice)
  if (prev != null && start >= prev - 30_000) revises.push(l);
  if (l.session_id) lastAt.set(l.session_id, Math.max(prev ?? 0, end));
}
// the run's own list price: new lines carry it with session_list_price_usd; older lines hold the session total (status/studio.md, ledger fix 12:02 UTC)
function runUsd(l: L): { usd: number | null; how: string } {
  if (l.list_price_usd == null) return { usd: null, how: 'not in ledger' };
  if (l.session_list_price_usd != null) return { usd: +l.list_price_usd.toFixed(2), how: 'ledger list_price_usd (this run)' };
  const prev = ledger.filter((x) => x.session_id === l.session_id && x.at < l.at).pop();
  if (!prev || prev.list_price_usd == null) return { usd: null, how: 'session total only' };
  const prevTotal = prev.session_list_price_usd ?? prev.list_price_usd;
  return { usd: +(l.list_price_usd - prevTotal).toFixed(2), how: 'ledger session total minus the previous run of the same session (line written before the 12:02 UTC ledger fix)' };
}
const near = (slug: string, endIso: string) => ledger.find((l) => l.slug === slug && Math.abs(Date.parse(l.at) - Date.parse(endIso)) < 120_000);

// ---- farm renders: every RENDER line in RUNS/biz/*/studio/out/render*.log
type Rnd = { file: string; seconds: number; mtime: number; frames: number; chunks: number; machines: number };
const renders: Rnd[] = [];
for (const slug of readdirSync(RUNS + '/biz')) {
  const d = join(RUNS, 'biz', slug, 'studio/out');
  if (!existsSync(d)) continue;
  for (const f of readdirSync(d).filter((f) => /^render.*\.log$/.test(f))) {
    const m = /RENDER (\{.*\})/.exec(readFileSync(join(d, f), 'utf8'));
    if (!m) continue;
    try { const j = JSON.parse(m[1]); if (j.seconds > 0) renders.push({ file: join(d, f), seconds: j.seconds, mtime: mtime(join(d, f)), frames: j.frames, chunks: j.chunks, machines: Object.keys(j.machines || {}).length }); } catch {}
  }
}

// ---- the chosen revisions, ranked by how visible the change is (frames checked by eye, 3 Dec 13:30 UTC)
type Pick = {
  id: string; slug: string; before: string; after: string; changeAt: number; moment: [number, number];
  noteFile?: string; promptFile?: string; agentLog?: string; log?: string; // moment = [from s, duration s]
  display: string; // verbatim pieces of the note joined by ' … '
  what: string; // what changed on screen, from looking at both takes
};
const picks: Pick[] = [
  {
    id: 'kaffaroastery-v2r', slug: 'kaffaroastery', before: RS + '/kaffaroastery/final-1223.mp4', after: RUNS + '/biz/kaffaroastery/studio/out/final.mp4',
    changeAt: 3.6, moment: [2.3, 4.2], promptFile: RUNS + '/biz/kaffaroastery/studio/prompt.md', agentLog: RUNS + '/biz/kaffaroastery/studio/agent.2026-12-03T13-15-27-066Z.jsonl',
    display: '2.47-5.0 B2: bag is a small cut-out on flat dark; full-frame orbit, bag 70 pct of height, words over it',
    what: 'The bag goes from a small cut-out on black to a full-frame orbit; the candle scene gets real mug steam and LÄMMIN HALAUS large; the price sits over a full-frame bag.',
  },
  {
    id: 'kaffaroastery-r2', slug: 'kaffaroastery', before: RS + '/kaffaroastery/final-1121.mp4', after: RS + '/kaffaroastery/final-1128.mp4',
    changeAt: 3.2, moment: [1.2, 4.0], noteFile: LOGS + '/revise2-kaffaroastery.note.txt', log: LOGS + '/revise2-kaffaroastery.log',
    display: 'Replace the generated bean heap (about 2 to 5 s; it looks generated, too perfect) with … a grey Blender blockout pushed through LTX control.',
    what: 'Generated bean heap (2 to 5 s) replaced by a steaming mug made from a Blender blockout through LTX control; end card gains their Christmas order deadline.',
  },
  {
    id: 'verda-r2', slug: 'verda', before: RS + '/verda/final-1105.mp4', after: RS + '/verda/final-1128.mp4',
    changeAt: 8.0, moment: [6.5, 4.5], noteFile: LOGS + '/revise2-verda.note.txt', log: LOGS + '/revise2-verda.log',
    display: 'The film drags in the middle: the light "Verda Inference" card fills 4.5 to 12 s as three near-identical shots. Cut it to ONE shot',
    what: 'Three near-identical Inference card shots cut to one; the freed time goes to a glass hardware shot, and the quote is replaced by the ad-safe one.',
  },
  {
    id: 'stadinpanimo-v2r', slug: 'stadinpanimo', before: RS + '/stadinpanimo/final-1224.mp4', after: RS + '/stadinpanimo/final-1303.mp4',
    changeAt: 13.0, moment: [11.6, 4.4], promptFile: RUNS + '/biz/stadinpanimo/studio/prompt.md', agentLog: RUNS + '/biz/stadinpanimo/studio/agent.2026-12-03T13-03-48-581Z.jsonl',
    display: '12.5-15.0 s VERTICAL: gift full bleed, no box on black … plates top third',
    what: 'Gift card shot goes full bleed with the lines on plates at the top; the medal scene gets the diploma wall behind it; the pour is graded orange.',
  },
  {
    id: 'boat-r2', slug: 'boat', before: RS + '/boat/final-1109.mp4', after: RS + '/boat/final-1135.mp4',
    changeAt: 8.6, moment: [7.4, 4.0], noteFile: LOGS + '/revise2-boat.note.txt', log: LOGS + '/revise2-boat.log',
    display: 'The fleet section (about 8 s): its white ground breaks the cobalt look and the boats barely move. … put it on cobalt',
    what: 'Fleet shot moved off white onto their cobalt with a push; hook readable from the first frame; terminal and testimonial larger.',
  },
];

// rank: most visible change first (by eye: flat UI card -> glass hardware; bean heap -> mug; white -> cobalt fleet; gift card full bleed)
// at most four on screen; stadinpanimo-v2r (gift card full bleed) is real but the subtlest, so it is left out
const RANK = ['kaffaroastery-v2r', 'verda-r2', 'kaffaroastery-r2', 'boat-r2'];
picks.splice(0, picks.length, ...picks.filter((p) => RANK.includes(p.id)).sort((a, b) => RANK.indexOf(a.id) - RANK.indexOf(b.id)));

const items: any[] = [];
for (const p of picks) {
  const why = (s: string) => { gaps.push(p.id + ': ' + s); };
  if (!existsSync(p.before) || !existsSync(p.after)) { why('before or after take missing (' + rel(p.before) + ', ' + rel(p.after) + ')'); continue; }
  // note
  let noteFull = '', noteSrc = '';
  const cache = join(MEDIA, p.id + '.note.txt');
  if (p.noteFile && existsSync(p.noteFile)) { noteFull = norm(readFileSync(p.noteFile, 'utf8')); noteSrc = rel(p.noteFile); }
  else if (p.promptFile && p.agentLog) {
    // prompt.md is overwritten by the next run of the slug: take it only while it belongs to this run (its "It is HH:MM:SS UTC"), and keep a copy
    const ours = /agent\.\d{4}-\d\d-\d\dT(\d\d)-(\d\d)-(\d\d)/.exec(p.agentLog)!.slice(1).join(':');
    const pr = existsSync(p.promptFile) ? readFileSync(p.promptFile, 'utf8') : '';
    if (pr && /It is (\d\d:\d\d:\d\d) UTC/.exec(pr)?.[1] === ours) {
      noteFull = norm(/Notes, in order of importance:\n([\s\S]*?)\n\nIt is /.exec(pr)?.[1] ?? '');
      writeFileSync(cache, noteFull + '\n');
    } else if (existsSync(cache)) noteFull = norm(readFileSync(cache, 'utf8'));
    noteSrc = rel(p.promptFile) + ' (the run of ' + ours + ' UTC; copy kept in ' + rel(cache) + ')';
  }
  if (!noteFull) { why('note not found'); continue; }
  const pieces = p.display.split(' … ').map(norm);
  if (!pieces.every((x) => noteFull.includes(x))) { why('display note is not verbatim in the note file; check the picks'); continue; }
  // the numbered item of the note that the display line comes from: "(3) ..." or "3) ..."
  const parts = noteFull.split(/\s(?=\(?\d{1,2}\)\s)/);
  const noteItem = parts.find((x) => x.includes(pieces[0]))?.replace(/^\(?\d{1,2}\)\s*/, '').replace(/\s+(SOUND|RENDERING|MOTION CHECK):[\s\S]*$/, '')
    .split(/(?<=[.!?])\s+(?=[A-Z])/).slice(0, 2).join(' '); // the item's first two sentences
  const note = p.display.length <= 140 ? p.display : p.display.slice(0, 139) + '\u2026';
  // timing: log (studio lane revise logs) or run.json, then the ledger line of that run
  let startedAt = '', endedAt = '', l: L | undefined, timingSrc = '';
  if (p.log && existsSync(p.log)) {
    const lg = readFileSync(p.log, 'utf8');
    const day = /agent\.(\d{4}-\d\d-\d\d)T/.exec(lg)?.[1] ?? '2026-12-03';
    const st = /\[studio \S+ (\d\d:\d\d:\d\d)\] agent start/.exec(lg)?.[1];
    const en = /\[studio \S+ (\d\d:\d\d:\d\d)\] FILM OK/.exec(lg)?.[1];
    if (st) startedAt = day + 'T' + st + 'Z';
    if (en) { l = near(p.slug, day + 'T' + en + 'Z'); }
    timingSrc = rel(p.log) + ' (start) + RUNS/ledger.jsonl (end, minutes, tokens)';
  } else if (p.agentLog) {
    const m = /agent\.(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d+)Z/.exec(p.agentLog)!;
    const st0 = m[1] + 'T' + m[2] + ':' + m[3] + ':' + m[4] + '.' + m[5] + 'Z';
    startedAt = st0.replace(/\.\d+Z$/, 'Z');
    l = ledger.find((x) => x.slug === p.slug && x.at > st0);
    timingSrc = rel(p.agentLog) + ' (start, from the agent log name) + RUNS/ledger.jsonl (end, minutes, tokens)';
  }
  if (!l) { why('no ledger line for the run'); continue; }
  endedAt = l.at.replace(/\.\d+Z$/, 'Z');
  const usd = runUsd(l);
  // farm render inside this run (the agent's last full render of the film)
  const rIn = renders.filter((r) => r.file.includes('/biz/' + p.slug + '/') && r.mtime >= Date.parse(startedAt) && r.mtime <= Date.parse(l!.at) + 5000).sort((a, b) => a.mtime - b.mtime).pop();
  // media; a take in biz/*/out can be replaced by a later revision: then keep the encode made from the take of this run
  frozen = [p.before, p.after].some((f) => mtime(f) > Date.parse(l!.at) + 120_000);
  const b = probe(p.before), a = probe(p.after);
  const tall = b.h > b.w;
  const W = tall ? 540 : 960;
  const name = (k: string) => join(MEDIA, p.id + '-' + k);
  const film = (src: string, k: string, dur: number) => { clip(src, name(k + '.mp4'), 0, Math.min(20, dur), W); return URL + '/' + p.id + '-' + k + '.mp4'; };
  const [mFrom, mDur] = p.moment;
  try {
  clip(p.before, name('before-moment.mp4'), mFrom, mDur, W);
  clip(p.after, name('after-moment.mp4'), mFrom, mDur, W);
  poster(p.before, name('before.jpg'), p.changeAt, W);
  poster(p.after, name('after.jpg'), p.changeAt, W);
  var beforeUrl = film(p.before, 'before', b.dur), afterUrl = film(p.after, 'after', a.dur);
  } catch (e) { why(String((e as Error).message)); continue; }
  const dossier = join(RUNS, 'biz', p.slug, 'dossier.json');
  const bizName = existsSync(dossier) ? (JSON.parse(readFileSync(dossier, 'utf8')).name ?? p.slug) : p.slug;
  items.push({
    id: p.id, slug: p.slug, name: bizName,
    note, noteItem, noteFull, what: p.what,
    before: beforeUrl, after: afterUrl,
    beforeMoment: URL + '/' + p.id + '-before-moment.mp4', afterMoment: URL + '/' + p.id + '-after-moment.mp4',
    momentFrom: mFrom, momentSeconds: mDur,
    beforePoster: URL + '/' + p.id + '-before.jpg', afterPoster: URL + '/' + p.id + '-after.jpg',
    changeAt: p.changeAt, aspect: tall ? '9:16' : '16:9', beforeSeconds: +b.dur.toFixed(2), afterSeconds: +a.dur.toFixed(2),
    startedAt, endedAt, minutes: l.minutes, tokensOut: l.tokens_out, usd: usd.usd, usdNote: usd.usd == null ? undefined : (l.billing ?? 'Claude gateway, list price for scale') + '; ' + usd.how,
    renderSeconds: rIn ? rIn.seconds : undefined,
    source: {
      note: noteSrc, before: rel(p.before), after: rel(p.after) + (frozen ? ' (as it was when this run ended; replaced since)' : ''), timing: timingSrc,
      render: rIn ? rel(rIn.file) : undefined, name: rel(dossier), what: 'frames of both takes compared by eye (world/tools/studio/revision.ts picks)',
    },
  });
}

// ---- totals over every studio revise run in the ledger
const mins = revises.map((r) => r.minutes).filter((m) => m > 0);
const bySlug: Record<string, number> = {};
for (const r of revises) bySlug[r.slug] = (bySlug[r.slug] ?? 0) + 1;
const totals = revises.length ? {
  reviseRuns: revises.length, minMinutes: Math.min(...mins), maxMinutes: Math.max(...mins),
  medianMinutes: [...mins].sort((a, b) => a - b)[Math.floor(mins.length / 2)],
  films: Object.keys(bySlug).length, mostRevised: Object.entries(bySlug).sort((a, b) => b[1] - a[1])[0],
  source: 'RUNS/ledger.jsonl, lane studio: a revise is a run that resumes an agent session already in the ledger and starts after that session\'s previous run ended',
} : undefined;

// ---- a changed line without the agent: the film's code re-rendered on the farm
const rs = renders.map((r) => r.seconds).sort((a, b) => a - b);
const editor = rs.length ? {
  what: 'After the agent edits a line in the film code, the whole film re-renders from code on the farm (studio/tools/render.ts: bundle, 12 chunks across the Verda machines, join)',
  seconds: rs[Math.floor(rs.length / 2)], minSeconds: rs[0], maxSeconds: rs[rs.length - 1], renders: rs.length,
  source: 'RENDER lines of RUNS/biz/*/studio/out/render*.log',
} : undefined;
gaps.push('editor lane: "bun editor/cli.ts render SLUG" re-renders a board in "about 1 minute on the farm" (status/editor.md) but works on editor boards, not the studio films above; not measured here (no renders on the box)');
gaps.push('all four items are 9:16: no earlier 16:9 take of kaffaroastery V2 was kept; the one 16:9 pair on disk is teetao RUNS/biz/teetao/studio/out/final-16x9-r1.mp4 -> final-16x9.mp4 (revise 13:07:13-13:18:19 UTC, 11.1 min; gift card gains the pudding at 12.5-14 s, a smaller change), not used');
gaps.push('no revision from a business owner yet: every note above was written by our director lane (acting as the client), from its own and a critic\'s viewing');

const json = { generatedAt: new Date().toISOString(), items, totals, editor, gaps };
writeFileSync(OUT, JSON.stringify(json, null, 2) + '\n');
console.log(JSON.stringify({ out: OUT, items: items.map((i) => [i.id, i.minutes, i.tokensOut, i.usd, i.renderSeconds]), totals, editor, gaps }, null, 1));
