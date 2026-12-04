#!/usr/bin/env bun
// Push RUNS/biz/<slug>/ bundles (and RUNS/learn) to the Greenlight site. Idempotent; only changed files are sent.
//   bun web/tools/sync.ts                 one pass, all slugs, to the URL in RUNS/env/web_url
//   bun web/tools/sync.ts --watch         keep running, pass every 3 s
//   bun web/tools/sync.ts --slug kaffaroastery [--force]
//   bun web/tools/sync.ts --url http://localhost:8841
import { readdirSync, statSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const arg = (n: string) => { const i = process.argv.indexOf('--' + n); return i < 0 ? undefined : process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '1'; };
const read = (p: string) => { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } };
const URL0 = (arg('url') || process.env.GL_WEB_URL || read(RUNS + '/env/web_url') || 'http://localhost:8841').replace(/\/$/, '');
const KEY = process.env.GL_KEY || read(RUNS + '/env/web_key');
const only = arg('slug'); const force = !!arg('force'); const watch = !!arg('watch');
const mainStateFile = RUNS + '/web/sync-' + URL0.replace(/[^a-z0-9]+/gi, '_') + '.json';
// GL_SYNC_SLUG_STATE=1 with --slug (pipeline/night-publish.ts, 4 Dec 06:00 UTC): this run keeps its state in a file of its own, so several slugs can be sent at once
// (one shared file meant one sync at a time, about 7 s a film: the limit of the night's publishing). It starts from the shared file's lines for this slug, sends
// only the slug's bundle (no learn or films part), and the caller merges its file back into the shared one.
const slugState = !!only && only !== '1' && process.env.GL_SYNC_SLUG_STATE === '1';
const stateFile = slugState ? RUNS + '/web/sync-state.d/' + URL0.replace(/[^a-z0-9]+/gi, '_') + '/' + only + '.json' : mainStateFile;
mkdirSync(RUNS + '/web/thumbs', { recursive: true }); if (slugState) mkdirSync(RUNS + '/web/sync-state.d/' + URL0.replace(/[^a-z0-9]+/gi, '_'), { recursive: true });
let state: Record<string, string> = {}; try { state = JSON.parse(readFileSync(stateFile, 'utf8')); } catch { if (slugState) try { const all = JSON.parse(readFileSync(mainStateFile, 'utf8')); for (const k of Object.keys(all)) if (k.startsWith(only + '/')) state[k] = all[k]; } catch {} }
const sig = (p: string) => { const s = statSync(p); return s.mtimeMs + ':' + s.size; };
const fresh = (p: string) => Date.now() - statSync(p).mtimeMs < 2500;

function listBundle(dir: string) {
  const out: { rel: string; abs: string }[] = [];
  const add = (rel: string, abs = join(dir, rel)) => { if (existsSync(abs) && statSync(abs).isFile()) out.push({ rel, abs }); };
  // poster.jpg and preview.mp4 are made here from the clean film with the web lane's own watermark (studioPreviews), so nothing clean and unbought leaves the box
  for (const f of ['dossier.json', 'storyboard.json', 'status.json', 'final.mp4', 'MAKING.md', 'critique.json', 'studio.bundle.json', 'audio/music.json', 'audio/grid.json', 'audio/mix.json']) add(f);
  if (process.env.GL_INGEST_FULL !== '1') return out;   // coordinator 4 Dec 01:46 UTC: only what the page serves goes up (no raw shots, no blockouts): the volume filled at 295 films
  for (const sub of ['shots']) if (existsSync(join(dir, sub))) for (const f of readdirSync(join(dir, sub))) if (/\.mp4$/.test(f) && !/tmp|part/.test(f)) add(sub + '/' + f);
  if (existsSync(join(dir, 'blockout'))) for (const id of readdirSync(join(dir, 'blockout'))) { const d = join(dir, 'blockout', id); if (!statSync(d).isDirectory()) { if (/\.mp4$/.test(id)) add('blockout/' + id); continue; } for (const f of ['blockout.mp4', 'depth.mp4', 'scene.json']) add('blockout/' + id + '/' + f); }
  return out;
}
async function thumbs(slug: string, dir: string) {
  // small copies of the logo and the first product photos for the console (originals stay on the box)
  const out: { rel: string; abs: string }[] = []; let d: any; try { d = JSON.parse(readFileSync(join(dir, 'dossier.json'), 'utf8')); } catch { return out; }
  const want: string[] = []; if (d.brand?.logo) want.push(d.brand.logo); for (const im of (d.images || []).filter((x: any) => x.kind !== 'logo').slice(0, 6)) want.push(im.file);
  if (d.brand?.screenshots?.desktop) want.push(d.brand.screenshots.desktop);
  // the creative of the longest-running competitor ads (hunter keeps it from the Ad Library): thumbs/compad-<id>.jpg
  for (const a of (d.competitor_ads || []).slice().sort((x: any, y: any) => (y.days_running || 0) - (x.days_running || 0)).slice(0, 3)) if (a.image) want.push(a.image);
  // photos the storyboard cites as evidence (img:assets/...), so the buyer page and the Factory can show them
  try { const sb = JSON.parse(readFileSync(join(dir, 'storyboard.json'), 'utf8')); for (const w of sb.why || []) { const m = /^img:(.+)$/.exec(String(w.evidence_id || '')); if (m && !want.includes(m[1])) want.push(m[1]); } } catch {}
  for (const rel of want) {
    const src = join(dir, rel); if (!existsSync(src)) continue;
    const isLogo = rel === d.brand?.logo; const name = basename(rel, extname(rel)) + (isLogo ? '.png' : '.jpg');
    const dst = join(RUNS, 'web/thumbs', slug, name); mkdirSync(join(RUNS, 'web/thumbs', slug), { recursive: true });
    if (!existsSync(dst) || statSync(dst).mtimeMs < statSync(src).mtimeMs) {
      const p = Bun.spawn(['ffmpeg', '-v', 'error', '-y', '-i', src, '-vf', 'scale=' + (isLogo ? 320 : 640) + ':-2', ...(isLogo ? [] : ['-q:v', '4']), '-frames:v', '1', dst], { stdout: 'ignore', stderr: 'ignore' });
      if ((await p.exited) !== 0) continue;
    }
    out.push({ rel: 'thumbs/' + name, abs: dst });
  }
  return out;
}
// The wide film (film lane, V2): RUNS/biz/<slug>/final-16x9.mp4. Its watermarked preview is made here with the editor lane's own watermark
// (bun editor/cli.ts watermark, the same one the vertical preview gets), into RUNS/web/wide/<slug>/preview-16x9.mp4, and published as preview-16x9.mp4.
const REPO = join(import.meta.dir, '..', '..');
// studio/cli.ts finish copies final.mp4, preview.mp4 and poster.jpg into the bundle, not the wide cut. So when the bundle has no final-16x9.mp4,
// take it from the film's work folder (studio/out or presenter/out), but only when that folder's final.mp4 is the very file promoted to the
// bundle (same size): the wide cut then belongs to the vertical film the buyer sees.
function wideFiles(dir: string): { rel: string; abs: string }[] {
  const pick = (base: string) => ['final-16x9.mp4'].map(f => ({ rel: f, abs: join(base, f) })).filter(f => existsSync(f.abs));
  if (existsSync(join(dir, 'final-16x9.mp4'))) return pick(dir);
  const fin = join(dir, 'final.mp4'); if (!existsSync(fin)) return [];
  const size = statSync(fin).size;
  for (const sub of ['studio/out', 'presenter/out']) { const o = join(dir, sub); if (existsSync(join(o, 'final-16x9.mp4')) && existsSync(join(o, 'final.mp4')) && statSync(join(o, 'final.mp4')).size === size) return pick(o); }
  return [];
}
// Previews and posters (checker 13:05 UTC): both previews are cut here from the clean films with the web lane's watermark (web/tools/wm-png.ts: a faint
// diagonal label and a small chip bottom-right, clear of the films' own headlines), and both posters are frames of those previews at the film's most
// picture-like moment (web/tools/look.ts), never a type card and never clean. look.json (picture share, poster moments) goes up for the reel order.
import { look } from './look.ts';
const WM = (w: number, h: number) => join(RUNS, 'web/wm', 'wm-' + w + 'x' + h + '.png');
async function run(cmd: string[]) { const p = Bun.spawn(['nice', '-n', '10', ...cmd], { stdout: 'ignore', stderr: 'pipe' }); const code = await p.exited; if (code !== 0) throw new Error(cmd[0] + ' ' + (await new Response(p.stderr).text()).slice(-300)); }
async function studioPreviews(slug: string, dir: string): Promise<{ rel: string; abs: string }[]> {
  const out: { rel: string; abs: string }[] = []; const od = join(RUNS, 'web/prev', slug); mkdirSync(od, { recursive: true });
  const fin = join(dir, 'final.mp4'); const wide = wideFiles(dir).find(f => f.rel === 'final-16x9.mp4')?.abs;
  const ok = (p?: string) => !!p && existsSync(p) && !fresh(p) && statSync(p).size > 10000;
  const stale = (dst: string, src: string, wm: string) => !existsSync(dst) || statSync(dst).mtimeMs < statSync(src).mtimeMs || (existsSync(wm) && statSync(dst).mtimeMs < statSync(wm).mtimeMs);
  const lookP = join(od, 'look.json'); let lk: any = {}; try { lk = JSON.parse(readFileSync(lookP, 'utf8')); } catch {}
  let lookChanged = false;
  for (const [src, w, h, prev, poster, key] of [[fin, 720, 1280, 'preview.mp4', 'poster.jpg', 'v'], [wide, 1280, 720, 'preview-16x9.mp4', 'poster-16x9.jpg', 'w']] as const) {
    if (!ok(src) || !existsSync(WM(w, h))) continue;
    const dst = join(od, prev), pdst = join(od, poster);
    if (stale(dst, src!, WM(w, h))) {
      const tmp = dst.replace(/\.mp4$/, '.tmp.mp4');
      await run(['ffmpeg', '-v', 'error', '-y', '-threads', '3', '-i', src!, '-i', WM(w, h), '-filter_complex', '[0:v]scale=' + w + ':' + h + ':flags=lanczos,setsar=1[v];[v][1:v]overlay=0:0,format=yuv420p[o]', '-map', '[o]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-threads', '3', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', tmp]);
      const { renameSync } = await import('node:fs'); renameSync(tmp, dst);
      const l = await look(src!); lk[key] = { picture_share: l.picture_share, poster_t: l.poster_t, duration: l.duration }; lookChanged = true;
      await run(['ffmpeg', '-v', 'error', '-y', '-ss', String(l.poster_t), '-i', dst, '-frames:v', '1', '-q:v', '3', pdst]);
    }
    if (existsSync(dst)) out.push({ rel: prev, abs: dst }); if (existsSync(pdst)) out.push({ rel: poster, abs: pdst });
  }
  if (lookChanged) { lk.picture_share = lk.v?.picture_share ?? lk.w?.picture_share; lk.poster_t = lk.v?.poster_t; lk.at = new Date().toISOString(); writeFileSync(lookP, JSON.stringify(lk)); }
  if (existsSync(lookP)) out.push({ rel: 'look.json', abs: lookP });
  // a bundle without a finished film (a draft): its own preview, and a poster cut from that watermarked preview
  if (!ok(fin) && ok(join(dir, 'preview.mp4'))) {
    const pv = join(dir, 'preview.mp4'), pdst = join(od, 'poster.jpg'); out.push({ rel: 'preview.mp4', abs: pv });
    if (!existsSync(pdst) || statSync(pdst).mtimeMs < statSync(pv).mtimeMs) { const l = await look(pv); await run(['ffmpeg', '-v', 'error', '-y', '-ss', String(l.poster_t), '-i', pv, '-frames:v', '1', '-q:v', '3', pdst]); writeFileSync(lookP, JSON.stringify({ picture_share: l.picture_share, poster_t: l.poster_t, v: { picture_share: l.picture_share, poster_t: l.poster_t, duration: l.duration }, at: new Date().toISOString() })); }
    out.push({ rel: 'poster.jpg', abs: pdst }); if (!out.some(f => f.rel === 'look.json')) out.push({ rel: 'look.json', abs: lookP });
  }
  return out;
}
async function post(slug: string, files: { rel: string; abs: string }[]) {
  const fd = new FormData();
  for (const f of files) fd.append(f.rel, new File([await Bun.file(f.abs).arrayBuffer()], basename(f.rel)));
  const r = await fetch(URL0 + '/api/ingest/' + slug + (/stand-?in/i.test(slug) ? '?standin=1' : ''), { method: 'POST', headers: { 'x-gl-key': KEY }, body: fd });
  if (!r.ok) throw new Error(slug + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
async function pass() {
  let sent = 0;
  // lanes' test bundles (_name) never go up; stand-ins only go to a local server, never to the deployed site
  const local = /localhost|127\.0\.0\.1/.test(URL0);
  const slugs = existsSync(RUNS + '/biz') ? readdirSync(RUNS + '/biz').filter(s => (!only || s === only) && !s.startsWith('_') && (local || !/stand-?in/i.test(s)) && existsSync(join(RUNS, 'biz', s, 'dossier.json'))) : [];
  for (const slug of slugs) {
    const dir = join(RUNS, 'biz', slug);
    try {
      const files = [...listBundle(dir), ...wideFiles(dir), ...(await thumbs(slug, dir)), ...(await studioPreviews(slug, dir))].filter(f => { if (/\.(mp4|wav|mp3)$/.test(f.rel) && fresh(f.abs)) return false; return force || state[slug + '/' + f.rel] !== sig(f.abs); });
      if (!files.length) continue;
      const small = files.filter(f => !/\.mp4$/.test(f.rel)), big = files.filter(f => /\.mp4$/.test(f.rel));
      small.sort((a, b) => (a.rel === 'dossier.json' ? -1 : b.rel === 'dossier.json' ? 1 : 0));
      if (small.length) await post(slug, small);
      for (const f of big) await post(slug, [f]);
      for (const f of files) state[slug + '/' + f.rel] = sig(f.abs);
      sent += files.length; console.log(new Date().toISOString().slice(11, 19), slug, files.map(f => f.rel).join(' '));
      writeFileSync(stateFile, JSON.stringify(state));   // after every slug: a restart mid-pass sends nothing twice
    } catch (e: any) { console.error('sync', slug, e.message); }
  }
  if (slugState) return sent;
  // learning: arms + round summaries + media
  try {
    const L = RUNS + '/learn'; const body: any = {};
    for (const [k, f] of [['arms', 'arms.json'], ['summary', 'summary.json'], ['rounds', 'rounds.json']] as const) { const p = join(L, f); if (existsSync(p) && (force || state['_learn/' + f] !== sig(p))) { body[k] = JSON.parse(readFileSync(p, 'utf8')); state['_learn/' + f] = sig(p); } }
    // the round that is training now, from the learn lane's own files (shown until its summary.json lands)
    const tp = join(L, 'round1/timings.json'), sp = join(L, 'round1/selection_a.json');
    if (existsSync(tp) && existsSync(sp) && (force || state['_learn/progress'] !== sig(tp) + sig(sp))) { const sel = JSON.parse(readFileSync(sp, 'utf8')); body.progress = { round: 'round 1', lora: 'gl-ltx-v1', base: 'LTX-2.3', timings: JSON.parse(readFileSync(tp, 'utf8')), kept: sel.selected, judged: sel.candidates, kept_mean: sel.judge_mean_selected, all_mean: sel.judge_mean_all }; state['_learn/progress'] = sig(tp) + sig(sp); }
    if (Object.keys(body).length) { const r = await fetch(URL0 + '/api/learn', { method: 'POST', headers: { 'x-gl-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (r.ok) { sent++; console.log('learn', Object.keys(body).join(' ')); } }
    // round media the summary points at: RUNS/learn/<round>/{compare_v0_v1.mp4,grid_v0_v1.mp4,loss_*.json|png} -> /m/_learn/<round>/<file>
    if (existsSync(L)) for (const round of readdirSync(L)) { const d = join(L, round); if (!statSync(d).isDirectory()) continue;
      const fs = readdirSync(d).filter(f => /^(compare|grid)_[\w-]+\.mp4$|^loss[\w-]*\.(json|png)$/.test(f)).map(f => ({ rel: round + '/' + f, abs: join(d, f) })).filter(f => !fresh(f.abs) && (force || state['_learn/' + f.rel] !== sig(f.abs)));
      for (const f of fs) { await post('_learn', [f]); state['_learn/' + f.rel] = sig(f.abs); sent++; console.log('learn media', f.rel); } }
  } catch (e: any) { console.error('sync learn', e.message); }
  // which films passed their critics (the producers' lines): RUNS/films/done.jsonl -> /m/_films/done.jsonl, read by the front page for its order
  try { const p = RUNS + '/films/done.jsonl'; if (existsSync(p) && !fresh(p) && (force || state['_films/done.jsonl'] !== sig(p))) { await post('_films', [{ rel: 'done.jsonl', abs: p }]); state['_films/done.jsonl'] = sig(p); sent++; console.log('films done.jsonl'); } } catch (e: any) { console.error('sync films', e.message); }
  if (sent) writeFileSync(stateFile, JSON.stringify(state));
  return sent;
}
if (!KEY) { console.error('no key (RUNS/env/web_key)'); process.exit(1); }
console.log('sync ->', URL0, watch ? '(watching)' : '');
await pass();
if (watch) for (;;) { await Bun.sleep(3000); await pass(); }
