#!/usr/bin/env bun
// Publish finished films to the owner site, so that https://tomorrowsstudio.com/v/<slug> plays the film with the buy button.
// (tomorrowsstudio.com, www.tomorrowsstudio.com and tomorrowstudio.fly.dev are one Fly app, "tomorrowstudio"; films.tomorrowsstudio.com is greenlight-arctic.)
//   bun pipeline/night-publish.ts SLUG [SLUG...]     publish (repeatable; many slugs = one push)
//   bun pipeline/night-publish.ts --check SLUG...    verify only, change nothing
//   bun pipeline/night-publish.ts --heal             after a machine restart: put every published record back into the running site's snapshot
//   bun pipeline/night-publish.ts --unpublish SLUG... take films off the owner site again (record, manifest and files; a paid film is never touched;
//                                                     pipeline/night-publish-remove.mjs runs on the machine). ok = the page has no record and no film.
// stdout: exactly one JSON line per slug {slug, ok, page, checks, error?}; everything else goes to stderr. Exit 0 when every slug is ok.
//
// What a film needs to play there (frontend/src/App.tsx, data/live.ts, pages/Offer.tsx; web/server.ts):
//   1. on greenlight-arctic (the checkout and delivery server the site passes /go, /api and /m on to): the business row with the film, and the
//      preview cut with the web lane's "TOMORROWS STUDIO PREVIEW" watermark (web/tools/sync.ts). pipeline/gl.ts make uploads the bundle's own
//      "GREENLIGHT PREVIEW" cut, which owners must not see, so a film made tonight is cut again off-box (pipeline/night-publish-cut.ts on the farm)
//      and sent with web/tools/sync.ts.
//   2. on the site's volume: /data/media/<slug>/{preview.mp4,poster.jpg,...} listed in /data/media/manifest.json (never final*.mp4).
//   3. a record for the slug with has_preview in the site's /data/snapshot.json (no record = "no such page").
// No fly deploy: a deploy takes 3 minutes, restarts the site for every owner and ships whatever frontend code is in the tree. Instead one push per
// call goes to the running machine (fly ssh): files to the volume, records to /data/site/biz/, and pipeline/night-publish-apply.mjs there merges
// them into the snapshot the site serves. The repo's frontend/public/data/snapshot.json and frontend/public/media are kept in step, so the next
// real deploy carries everything. The served snapshot lives in the image: after a machine restart without a deploy run --heal (every publish heals too).
// Never touched: /data/store (sheets, orders), takes/, paid state, launch offers. The owner page itself is never requested (its first open starts
// the owner's 48 hours): checks use /data/snapshot.json, /media/manifest.json, HEAD on media files and /api/biz/<slug>?lite=1.
import { existsSync, readFileSync, writeFileSync, appendFileSync, renameSync, mkdirSync, statSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, basename, extname, dirname } from 'node:path';
import { gateOf } from './lib/make.ts';

const REPO = join(import.meta.dir, '..');
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const SITE = (process.env.NIGHT_PUBLISH_SITE || 'https://tomorrowsstudio.com').replace(/\/$/, ''), APP = 'tomorrowstudio';   // the owner link's host; the Fly app behind it
const GL = 'https://greenlight-arctic.fly.dev';   // the address the site's own proxy passes /go, /api and /m on to (frontend/vite.config.ts)
const read = (p: string) => { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } };
const KEY = process.env.GL_KEY || read(join(RUNS, 'env/web_key'));
const WORK = join(RUNS, 'pipeline', 'night-publish');
const SNAP = join(REPO, 'frontend/public/data/snapshot.json'), MEDIA = join(REPO, 'frontend/public/media'), MANIFEST = join(MEDIA, 'manifest.json');
const FILES = ['preview.mp4', 'poster.jpg', 'poster-s.jpg', 'tile.mp4', 'preview-16x9.mp4', 'poster-16x9.jpg'] as const;
const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const log = (...a: any[]) => console.error(new Date().toISOString().slice(11, 19), ...a);
const size = (p: string) => { try { return statSync(p).size; } catch { return -1; } };
const mtime = (p: string) => { try { return statSync(p).mtimeMs; } catch { return 0; } };
const J = (p: string) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const atomic = (p: string, text: string) => { const t = p + '.np-' + process.pid + '.tmp'; writeFileSync(t, text); renameSync(t, p); };
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
mkdirSync(join(WORK, 'locks'), { recursive: true }); mkdirSync(join(WORK, 'jobs'), { recursive: true });

async function sh(cmd: string[], o: { stdin?: string; timeout?: number; env?: Record<string, string> } = {}) {
  const p = Bun.spawn(cmd, { cwd: REPO, stdin: o.stdin ? Bun.file(o.stdin) : 'ignore', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, ...(o.env || {}) } });
  const timer = setTimeout(() => { try { p.kill(); } catch {} }, o.timeout || 600000);
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); const code = await p.exited; clearTimeout(timer);
  return { code, out, err };
}
// One holder at a time, across processes: flock holds the file while its child lives, and the child ends when this process closes the pipe or dies.
async function withLock<T>(name: string, fn: () => Promise<T>, waitS = 1500): Promise<T> {
  const p = Bun.spawn(['flock', '-x', '-w', String(waitS), join(WORK, 'locks', name + '.lock'), 'sh', '-c', 'echo locked; cat >/dev/null'], { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' });
  const first = await p.stdout.getReader().read();
  if (first.done || !new TextDecoder().decode(first.value).includes('locked')) { try { p.kill(); } catch {} throw new Error('lock ' + name + ' not free after ' + waitS + ' s'); }
  try { return await fn(); } finally { try { p.stdin.end(); } catch {} await p.exited; }
}
let gateBusy = 0; const gateWait: (() => void)[] = [];
async function gate<T>(n: number, fn: () => Promise<T>): Promise<T> { while (gateBusy >= n) await new Promise<void>(r => gateWait.push(r)); gateBusy++; try { return await fn(); } finally { gateBusy--; gateWait.shift()?.(); } }
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) { const q = items.slice(); await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { for (;;) { const x = q.shift(); if (x === undefined) return; await fn(x); } })); }
// greenlight-arctic is redeployed now and then through the night (a restart of some seconds): a refused connection or a 502/503 is tried again
async function http(url: string, init: RequestInit = {}, ms = 30000): Promise<Response> {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) }); if ((r.status === 502 || r.status === 503) && i < 3) { await Bun.sleep(5000 * (i + 1)); continue; } return r; }
    catch (e) { if (i >= 3) throw e; await Bun.sleep(5000 * (i + 1)); }
  }
}
async function head(url: string) { try { const r = await http(url, { method: 'HEAD' }); return { status: r.status, type: r.headers.get('content-type') || '', len: Number(r.headers.get('content-length') ?? -1) }; } catch (e: any) { return { status: 0, type: '', len: -1 }; } }
const isMedia = (h: { status: number; type: string }, f: string) => h.status === 200 && (f.endsWith('.mp4') ? /video\/mp4/ : /image\/jpeg/).test(h.type);

// ---------- greenlight-arctic ----------
async function glBiz(slug: string): Promise<any | null> {
  const r = await http(GL + '/api/biz/' + slug, { headers: { 'x-gl-key': KEY } });
  if (r.status === 404) return null; if (!r.ok) throw new Error('greenlight-arctic /api/biz/' + slug + ' answered ' + r.status);
  return r.json();
}
async function glPost(slug: string, rel: string, abs: string) {
  const fd = new FormData(); fd.append(rel, new File([await Bun.file(abs).arrayBuffer()], basename(rel)));
  const r = await http(GL + '/api/ingest/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY }, body: fd }, 180000);
  if (!r.ok) throw new Error('greenlight-arctic ingest ' + rel + ' answered ' + r.status);
}
function wideOf(dir: string): string | null {   // as web/tools/sync.ts wideFiles()
  if (existsSync(join(dir, 'final-16x9.mp4'))) return join(dir, 'final-16x9.mp4');
  const s = size(join(dir, 'final.mp4'));
  for (const sub of ['studio/out', 'presenter/out']) { const o = join(dir, sub); if (existsSync(join(o, 'final-16x9.mp4')) && size(join(o, 'final.mp4')) === s) return join(o, 'final-16x9.mp4'); }
  return null;
}
const WM = (w: number, h: number) => join(RUNS, 'web/wm', 'wm-' + w + 'x' + h + '.png');
function cutPlan(slug: string, dir: string) {
  const od = join(RUNS, 'web/prev', slug); const fin = join(dir, 'final.mp4'), wide = wideOf(dir);
  const all = [{ src: fin, wm: WM(720, 1280), w: 720, h: 1280, dst: join(od, 'preview.mp4'), poster: join(od, 'poster.jpg'), key: 'v' as const },
    ...(wide ? [{ src: wide, wm: WM(1280, 720), w: 1280, h: 720, dst: join(od, 'preview-16x9.mp4'), poster: join(od, 'poster-16x9.jpg'), key: 'w' as const }] : [])];
  // stale exactly as sync.ts judges it, so that sync.ts itself never cuts on the box
  const stale = all.filter(p => size(p.dst) < 10000 || mtime(p.dst) < mtime(p.src) || mtime(p.dst) < mtime(p.wm) || size(p.poster) <= 0);
  return { od, fin, wide, all, stale };
}
function thumbPlan(slug: string, dir: string) {   // as web/tools/sync.ts thumbs()
  const d = J(join(dir, 'dossier.json')) || {}; const want: string[] = [];
  if (d.brand?.logo) want.push(d.brand.logo); for (const im of (d.images || []).filter((x: any) => x.kind !== 'logo').slice(0, 6)) want.push(im.file);
  if (d.brand?.screenshots?.desktop) want.push(d.brand.screenshots.desktop);
  for (const a of (d.competitor_ads || []).slice().sort((x: any, y: any) => (y.days_running || 0) - (x.days_running || 0)).slice(0, 3)) if (a.image) want.push(a.image);
  const sb = J(join(dir, 'storyboard.json')); for (const w of sb?.why || []) { const m = /^img:(.+)$/.exec(String(w.evidence_id || '')); if (m && !want.includes(m[1])) want.push(m[1]); }
  const out: { src: string; dst: string; logo: boolean }[] = [];
  for (const rel of want) { if (typeof rel !== 'string') continue; const src = join(dir, rel); if (!existsSync(src)) continue; const logo = rel === d.brand?.logo;
    const dst = join(RUNS, 'web/thumbs', slug, basename(rel, extname(rel)) + (logo ? '.png' : '.jpg')); if (!existsSync(dst) || mtime(dst) < mtime(src)) out.push({ src, dst, logo }); }
  return out;
}
// The watermarked previews, posters and thumbs of one film, made on the farm (no ffmpeg on the box).
async function cutOffbox(slug: string, dir: string) {
  const plan = cutPlan(slug, dir), thumbs = thumbPlan(slug, dir); if (!plan.stale.length && !thumbs.length) return;
  for (const p of plan.stale) if (!existsSync(p.wm)) throw new Error('watermark missing: ' + p.wm);
  const lookP = join(plan.od, 'look.json'); const job = join(WORK, 'jobs', slug + '.json');
  writeFileSync(job, JSON.stringify({ slug, previews: plan.stale, look: lookP, thumbs }));
  const ins = [job, join(REPO, 'pipeline/night-publish-cut.ts'), join(REPO, 'web/tools/look.ts'), ...plan.stale.flatMap(p => [p.src, p.wm]), ...thumbs.map(t => t.src), ...(existsSync(lookP) ? [lookP] : [])];
  const outs = [plan.od + '/', ...(thumbs.length ? [join(RUNS, 'web/thumbs', slug) + '/'] : [])]; for (const o of outs) mkdirSync(o, { recursive: true });
  const args = ['bun', 'factory/farm.ts', 'exec', ...[...new Set(ins)].flatMap(p => ['--in', p]), ...outs.flatMap(p => ['--out', p]), '--cores', '4', '--cwd', REPO, '--', 'bun', join(REPO, 'pipeline/night-publish-cut.ts'), job];
  log(slug, 'cutting ' + plan.stale.map(p => basename(p.dst)).join(' ') + (thumbs.length ? ' + ' + thumbs.length + ' thumbs' : '') + ' on the farm');
  let r = await sh(args, { timeout: 15 * 60000, env: { GL_FARM_QUIET: '1' } });
  if (r.code !== 0) { await Bun.sleep(5000); r = await sh(args, { timeout: 15 * 60000, env: { GL_FARM_QUIET: '1' } }); }
  if (r.code !== 0) throw new Error('off-box cut failed (farm exit ' + r.code + '): ' + (r.err || r.out).trim().split('\n').slice(-2).join(' | ').slice(0, 200));
  const still = cutPlan(slug, dir).stale; if (still.length) throw new Error('off-box cut left no ' + still.map(p => basename(p.dst)).join(', '));
}
// Is the film greenlight-arctic serves the current one, under the Tomorrows Studio watermark? '' when yes.
async function glState(slug: string, dir: string): Promise<{ why: string; g: any }> {
  const g = await glBiz(slug); const plan = cutPlan(slug, dir); const f = g?.files || {};
  if (!g) return { why: 'not on greenlight-arctic', g };
  if (!f['preview.mp4'] || !f['final.mp4']) return { why: 'no film on greenlight-arctic', g };
  if (f['final.mp4'].size !== size(plan.fin)) return { why: 'greenlight-arctic holds another final.mp4', g };
  if (plan.stale.length) return { why: 'no current Tomorrows Studio cut on the box', g };
  for (const p of plan.all) { const h = await head(GL + '/m/' + slug + '/' + basename(p.dst)); if (h.len !== size(p.dst)) return { why: basename(p.dst) + ' on greenlight-arctic is not the Tomorrows Studio cut', g }; }
  if (plan.wide && f['final-16x9.mp4']?.size !== size(plan.wide)) return { why: 'greenlight-arctic holds another final-16x9.mp4', g };
  return { why: '', g };
}
async function ensureOnGl(slug: string, dir: string, notes: string[]): Promise<any> {
  let s = await glState(slug, dir); if (!s.why) return s.g;
  log(slug, 'greenlight-arctic: ' + s.why + ' -> cut and sync');
  await cutOffbox(slug, dir); await Bun.sleep(2600);   // sync.ts leaves a file younger than 2.5 s for its next pass
  // one sync.ts at a time when it keeps one state file for all slugs (about 7 s a film, 30 films = 3.5 min: the limit of publishing on 4 Dec 05:55 UTC).
  // NIGHT_PUBLISH_SYNC=N (over 1): N at a time, each with a state file of its own (GL_SYNC_SLUG_STATE), merged into the shared file under the lock afterwards.
  const syncN = Math.max(1, Number(process.env.NIGHT_PUBLISH_SYNC) || 1);
  const syncIt = async () => {
    for (const force of [false, true]) {
      s = await glState(slug, dir); if (!s.why) break;
      const r = await sh(['bun', 'web/tools/sync.ts', '--slug', slug, ...(force ? ['--force'] : [])], { timeout: 15 * 60000, env: syncN > 1 ? { GL_SYNC_SLUG_STATE: '1' } : {} });
      log(slug, 'sync' + (force ? ' --force' : '') + ' exit ' + r.code + ': ' + (r.out + r.err).trim().split('\n').filter(l => l.includes(slug)).slice(-2).join(' | ').slice(0, 300));
    }
    s = await glState(slug, dir);
  };
  if (syncN > 1) {
    await gate(syncN, syncIt);
    await withLock('gl-sync', async () => { const url0 = (process.env.GL_WEB_URL || read(join(RUNS, 'env/web_url')) || 'http://localhost:8841').replace(/\/$/, '').replace(/[^a-z0-9]+/gi, '_');
      const mine = J(join(RUNS, 'web/sync-state.d', url0, slug + '.json')); const mainP = join(RUNS, 'web', 'sync-' + url0 + '.json'); const all = J(mainP);
      if (mine && all && typeof all === 'object') { Object.assign(all, mine); atomic(mainP, JSON.stringify(all)); } });
  } else await withLock('gl-sync', syncIt);
  if (s.why) throw new Error(s.why + ' (after web/tools/sync.ts)');
  notes.push('synced to greenlight-arctic');
  return s.g;
}
// tile.mp4 and poster-s.jpg are made by greenlight-arctic from the preview and the poster it was last sent. One made from an earlier upload can
// still carry the old watermark, so each is taken only when it is younger than its source; a stale one is asked for again by sending the same source file.
async function derived(slug: string, dir: string, g: any, notes: string[]): Promise<{ g: any; skip: Set<string> }> {
  const od = join(RUNS, 'web/prev', slug); const skip = new Set<string>();
  const pairs: [string, string][] = [['tile.mp4', 'preview.mp4'], ['poster-s.jpg', 'poster.jpg']];
  const staleOf = (x: any) => pairs.filter(([d, s]) => x.files?.[s] && !(x.files?.[d]?.v >= x.files[s].v));
  let st = staleOf(g);
  if (st.length) {
    // greenlight-arctic makes these one at a time in one queue; with 180 films uploading, that queue ran minutes behind and every film waited here for 114 s
    // (4 Dec 05:30 UTC: 10 films in 394 s, 85 passed films not on the site). The owner page plays preview.mp4 and needs neither, so the waits are settings:
    // NIGHT_PUBLISH_TILE_WAIT1 (s, default 24) for a file just uploaded, NIGHT_PUBLISH_TILE_WAIT2 (s, default 90; 0 = do not ask again, which would only
    // lengthen that queue). A film that went out without them is noted in tile-backfill.txt and gets them on a later publish of the same slug.
    const w1 = Math.ceil(Number(process.env.NIGHT_PUBLISH_TILE_WAIT1 ?? 24) / 3), w2 = Math.ceil(Number(process.env.NIGHT_PUBLISH_TILE_WAIT2 ?? 90) / 3);
    for (let i = 0; i < w1 && st.length; i++) { await Bun.sleep(3000); g = await glBiz(slug); st = staleOf(g); }   // just uploaded: its queue gets 24 s first
    if (w2 > 0) for (const [d, s] of st) { const abs = join(od, s); const h = await head(GL + '/m/' + slug + '/' + s); if (size(abs) > 0 && h.len === size(abs)) { await glPost(slug, s, abs); log(slug, 'asked greenlight-arctic to make ' + d + ' again'); } }
    for (let i = 0; i < w2 && st.length; i++) { await Bun.sleep(3000); g = await glBiz(slug); st = staleOf(g); }
    for (const [d] of st) { skip.add(d); notes.push(d + ' on greenlight-arctic is older than its source: left out'); }
    if (st.length) try { appendFileSync(join(WORK, 'tile-backfill.txt'), slug + '\n'); } catch {}
  }
  return { g, skip };
}

// ---------- the snapshot record (frontend/src/types.ts Business), from greenlight-arctic's own row: the shape the snapshot was written in ----------
function record(g: any, old: any, have: Set<string>) {
  const d = g.dossier || {}, f = g.files || {}, st = g.status || {}, sb = g.storyboard, sig = d.signals || {}, own = d.own_ads || {}, k = d.keenable || {}, facts = d.facts || {};
  const rec: any = {
    slug: g.slug, standin: false, paid: old?.paid ?? null, created_at: old?.created_at || g.created_at || d.created_at || null,
    has_preview: have.has('preview.mp4'), ...(have.has('preview-16x9.mp4') ? { has_wide: true } : {}), has_tile: have.has('tile.mp4'), has_poster: have.has('poster.jpg'),
    logo_path: f['thumbs/logo.png'] ? 'thumbs/logo.png' : null, photos: Object.keys(f).filter(p => /^thumbs\/photo-[\w-]+\.jpg$/.test(p)).slice(0, 4),
    name: String(d.name || ''), url: String(d.url || ''), kind: d.kind || 'smb', segment: d.segment || '', city: d.city || ({ US: 'United States', USA: 'United States', UK: 'United Kingdom', GB: 'United Kingdom', AU: 'Australia', CA: 'Canada', NZ: 'New Zealand', FI: 'Finland', IE: 'Ireland' } as Record<string, string>)[String(d.country || d.contact?.country || '').trim().toUpperCase()] || String(d.country || d.contact?.country || '').trim() /* an online seller with no city in its dossier: its country stands in the record */, lat: typeof d.lat === 'number' ? d.lat : null, lon: typeof d.lon === 'number' ? d.lon : null,
    language: d.language || 'en', one_liner: d.one_liner || '', address: facts.address || d.address || '', founded: String(facts.founded || d.founded || ''), headline: facts.headline || '',
    brand_primary: d.brand?.roles?.primary || '#2BE47A', brand_accent: d.brand?.roles?.accent || '#F3F1EA',
    signals: { score: Number(sig.score) || 0, no_video_ads: !!sig.no_video_ads, why: (sig.why || []).map(String), trigger_en: sig.trigger_en || '', usable_photos: Number(sig.show?.usable_photos) || 0 },
    own_ads: { running: Number(own.running) || 0, has_video_ads: !!own.has_video_ads, source_url: own.source_url || '' },
    keenable: { calls: Number(k.calls) || 0, cost_usd: Number(k.cost_usd) || 0, features: (k.features || []).map(String), seconds: Number(k.seconds) || 0 },
    reviews: (d.reviews || []).filter((x: any) => x?.quote).slice(0, 5).map((x: any) => ({ quote: String(x.quote), author: x.author || 'Customer', source: x.source || hostOf(x.source_url || ''), source_url: x.source_url || '' })),
    evidence: (d.evidence || []).slice(0, 6).map((e: any) => ({ id: String(e.id || ''), claim: e.claim || '', quote: e.quote || '', source: e.source || hostOf(e.source_url || ''), source_url: e.source_url || '', via: e.via || '', fetched_at: e.fetched_at || '' })),
    storyboard: sb ? { concept: sb.concept || '', hook: sb.hook || '', duration_s: Number(sb.duration_s) || 0, template: sb.template || '' } : null,
    status: { stage: st.stage || '', substage: st.substage || '', mode: st.mode || '', note: st.note || '', shots_done: Number(st.shots_done) || 0, shots_total: Number(st.shots_total) || 0, updated_at: st.updated_at || null },
    ...(d.country ? { country: String(d.country) } : {}),
    // a film for one prospect's screening room (/s/<slug>): frontend/deploy/public-data.mjs keeps a private record off the public film list
    ...(d.private === true ? { private: true } : {}),
  };
  return rec;
}
function invalid(r: any): string {
  const str = ['slug', 'name', 'url', 'kind', 'segment', 'city', 'language', 'one_liner', 'address', 'founded', 'headline', 'brand_primary', 'brand_accent'];
  for (const k of str) if (typeof r[k] !== 'string') return k + ' is not text';
  if (!r.name) return 'no business name'; if (!r.city) return 'no city';
  for (const k of ['has_preview', 'has_tile', 'has_poster', 'standin']) if (typeof r[k] !== 'boolean') return k + ' is not a boolean';
  if (!r.has_preview || !r.has_poster) return 'film or poster missing';
  for (const k of ['lat', 'lon']) if (r[k] !== null && typeof r[k] !== 'number') return k;
  if (!Array.isArray(r.photos) || !Array.isArray(r.reviews) || !Array.isArray(r.evidence) || !Array.isArray(r.signals?.why) || !Array.isArray(r.keenable?.features)) return 'a list is missing';
  if (typeof r.signals.score !== 'number' || typeof r.own_ads?.running !== 'number' || typeof r.status?.stage !== 'string' || typeof r.status.note !== 'string') return 'signals, own_ads or status malformed';
  if (r.storyboard !== null && typeof r.storyboard?.duration_s !== 'number') return 'storyboard malformed';
  if (/greenlight/i.test(r.name + ' ' + r.one_liner + ' ' + r.headline)) return 'owner-facing text says Greenlight';
  return '';
}

// ---------- one film: everything up to the push ----------
type Ready = { slug: string; rec: any; files: { name: string; abs: string; size: number }[]; notes: string[]; glPaid: boolean };
async function prepare(slug: string): Promise<Ready> {
  if (!SLUG.test(slug) || /stand-?in/i.test(slug)) throw new Error('not a publishable slug');
  const dir = join(RUNS, 'biz', slug); const notes: string[] = [];
  if (!existsSync(join(dir, 'dossier.json'))) throw new Error('no dossier at ' + dir);
  if (size(join(dir, 'final.mp4')) < 100000) throw new Error('no finished film (final.mp4) at ' + dir);
  const st = J(join(dir, 'status.json')) || {}; if (st.draft) throw new Error('the film is a draft (status.draft)');
  const gt = gateOf(dir); const hard = gt.hard_blockers || []; if (hard.length) throw new Error('hard block: ' + hard.join('; ').slice(0, 160));
  if (gt.unbacked?.length) throw new Error('on-screen text the critic could not back: ' + gt.unbacked.join('; ').slice(0, 200));
  return withLock('slug-' + slug, async () => {
    let g = await ensureOnGl(slug, dir, notes);
    if (g.standin) throw new Error('greenlight-arctic marks it a stand-in');
    const old = (J(SNAP)?.biz || []).find((b: any) => b.slug === slug) || null;
    const glPaid = !!g.paid; const dv = await derived(slug, dir, g, notes); g = dv.g;
    // a paid film's tile is cut from the clean film; while our own record says unpaid (a test payment), it stays out
    if (glPaid && !old?.paid) { dv.skip.add('tile.mp4'); notes.push('greenlight-arctic holds a ' + (g.paid.test ? 'TEST ' : '') + 'payment of ' + g.paid.at + ' for this film; the record here stays unpaid'); }
    // the films, from greenlight-arctic's public /m (what an owner could already fetch), into the repo's mirror
    const files: Ready['files'] = []; mkdirSync(join(MEDIA, slug), { recursive: true });
    await pool(FILES.filter(f => g.files?.[f] && !dv.skip.has(f)), 3, async f => {
      const url = GL + '/m/' + slug + '/' + f, abs = join(MEDIA, slug, f); const h = await head(url);
      if (!isMedia(h, f) || h.len <= 0) { if (f === 'preview.mp4' || f === 'poster.jpg') throw new Error(f + ' not served by greenlight-arctic (' + h.status + ')'); return; }
      if (size(abs) !== h.len) { const tmp = abs + '.np-' + process.pid + '.part'; const r = await http(url, {}, 300000); if (!r.ok) throw new Error(f + ' download ' + r.status); await Bun.write(tmp, r);
        if (size(tmp) !== h.len) { rmSync(tmp, { force: true }); throw new Error(f + ' download cut short'); } renameSync(tmp, abs); }
      files.push({ name: f, abs, size: h.len });
    });
    const have = new Set(files.map(f => f.name)); if (!have.has('preview.mp4') || !have.has('poster.jpg')) throw new Error('preview.mp4 or poster.jpg missing on greenlight-arctic');
    const pv = join(RUNS, 'web/prev', slug, 'preview.mp4');
    if (size(join(MEDIA, slug, 'preview.mp4')) !== size(pv)) throw new Error('the mirrored preview is not the Tomorrows Studio cut');
    const rec = record(g, old, have);
    // the page reads the film's length from the film lane's note ("film finished: 18.0 s"), else from the storyboard; a film with neither gets the measured length
    if (!(/finished/i.test(rec.status.note) && /[\d.]+\s*s\b/.test(rec.status.note)) && !rec.storyboard?.duration_s) {
      const dur = Number(J(join(dir, 'studio.bundle.json'))?.final?.duration_s) || 0;
      if (dur) rec.storyboard = { concept: rec.storyboard?.concept || '', hook: rec.storyboard?.hook || '', duration_s: dur, template: rec.storyboard?.template || '' };
    }
    const bad = invalid(rec); if (bad) throw new Error('record: ' + bad);
    return { slug, rec, files, notes, glPaid };
  });
}

// ---------- the push: repo first, then the running machine ----------
async function fly(remote: string, stdin?: string, timeout = 20 * 60000) {
  let last = { code: 1, out: '', err: '' };
  for (let i = 0; i < 3; i++) { last = await sh(['hsec', 'exec', '--only', 'FLY_API_TOKEN', '--', 'fly', 'ssh', 'console', '-a', APP, '-C', remote], { stdin, timeout }); if (last.out.includes('NP-APPLY ')) break; log('fly ssh try ' + (i + 1) + ' exit ' + last.code + ': ' + (last.err || last.out).trim().split('\n').slice(-1)[0]?.slice(0, 200)); await Bun.sleep(4000 * (i + 1)); }
  const line = last.out.split('\n').find(l => l.startsWith('NP-APPLY ')); if (!line) throw new Error('no answer from the machine (fly ssh exit ' + last.code + '): ' + (last.err || last.out).trim().split('\n').slice(-1)[0]?.slice(0, 160));
  const j = JSON.parse(line.slice(9)); if (!j.ok) throw new Error('apply on the machine: ' + j.error); return j;
}
async function liveSnapshot(): Promise<any> { const r = await http(SITE + '/data/snapshot.json?np=' + Date.now(), { headers: { 'cache-control': 'no-cache' } }); if (!r.ok) throw new Error('site /data/snapshot.json ' + r.status); return r.json(); }
async function liveManifest(): Promise<string[]> { const r = await http(SITE + '/media/manifest.json?np=' + Date.now()); if (!r.ok) throw new Error('site /media/manifest.json ' + r.status); return r.json(); }
const same = (a: any, b: any) => { const x = { ...a }, y = { ...b }; delete x.paid; delete y.paid; return JSON.stringify(x) === JSON.stringify(y); };
async function push(ready: Ready[]) {
  return withLock('site', async () => {
    // 1. the repo, so the next real deploy carries these films
    const snap = J(SNAP); if (!Array.isArray(snap?.biz)) throw new Error('cannot read ' + SNAP);
    const before = snap.biz.length;
    for (const r of ready) { const i = snap.biz.findIndex((b: any) => b.slug === r.slug); if (i >= 0) { if (snap.biz[i].paid && !r.rec.paid) r.rec.paid = snap.biz[i].paid; snap.biz[i] = r.rec; } else snap.biz.push(r.rec); }
    if (snap.biz.length < before) throw new Error('snapshot would shrink');
    atomic(SNAP, JSON.stringify(snap));
    const man: string[] = J(MANIFEST) || []; const set = new Set(man); for (const r of ready) for (const f of r.files) set.add(r.slug + '/' + f.name);
    if (set.size !== man.length) atomic(MANIFEST, '[' + [...set].sort().map(x => JSON.stringify(x)).join(', ') + ']');
    // 2. what the machine lacks
    const [ls, lm] = await Promise.all([liveSnapshot(), liveManifest()]); const lset = new Set(lm);
    const send: { slug: string; name: string }[] = [];
    await pool(ready.flatMap(r => r.files.map(f => ({ r, f }))), 8, async ({ r, f }) => { const h = await head(SITE + '/media/' + r.slug + '/' + f.name); if (!(isMedia(h, f.name) && h.len === f.size)) send.push({ slug: r.slug, name: f.name }); });
    const recChanged = ready.filter(r => { const l = (ls.biz || []).find((b: any) => b.slug === r.slug); return !l || !same(l, r.rec); });
    const unlisted = ready.some(r => r.files.some(f => !lset.has(r.slug + '/' + f.name)));
    if (!send.length && !recChanged.length && !unlisted) { log('site already holds ' + ready.map(r => r.slug).join(' ')); return { pushed: 0, apply: null }; }
    const id = Date.now().toString(36) + process.pid.toString(36); const stage = join('/tmp', 'night-publish-' + id); mkdirSync(join(stage, 'biz'), { recursive: true });
    for (const r of ready) writeFileSync(join(stage, 'biz', r.slug + '.json'), JSON.stringify(r.rec));
    copyFileSync(join(REPO, 'pipeline/night-publish-apply.mjs'), join(stage, 'apply.mjs'));
    // the machine fetches the films itself from greenlight-arctic's public /m (same Fly region: seconds, where the box's upload ran at 0.3 MB/s);
    // the box sends the records, and only a file the machine could not fetch goes up from here in a second push
    const sizeOf = (s: { slug: string; name: string }) => ready.find(r => r.slug === s.slug)!.files.find(f => f.name === s.name)!.size;
    const tar = stage + '.tar'; let apply: any = null;
    try {
      for (const round of ['fetch', 'upload'] as const) {
        const up = round === 'upload' ? (apply.fetch_failed as { slug: string; name: string }[]).filter(x => send.some(s => s.slug === x.slug && s.name === x.name)) : [];
        if (round === 'upload' && !up.length) break;
        writeFileSync(join(stage, 'fetch.json'), JSON.stringify(round === 'fetch' ? send.map(s => ({ ...s, size: sizeOf(s) })) : []));
        const t = await sh(['tar', '-cf', tar, '--owner=0', '--group=0', '-C', stage, 'biz', 'apply.mjs', 'fetch.json', ...(up.length ? ['-C', join(REPO, 'frontend/public'), ...up.map(s => 'media/' + s.slug + '/' + s.name)] : [])]);
        if (t.code !== 0) throw new Error('tar: ' + t.err.slice(-200));
        log('push (' + round + '): ' + (round === 'fetch' ? send.length : up.length) + ' files, ' + ready.length + ' records, ' + (size(tar) / 1e6).toFixed(2) + ' MB from the box');
        const D = '/data/site/in/' + id + (round === 'upload' ? 'u' : '');
        apply = await fly("sh -c 'mkdir -p " + D + ' && tar -xf - -C ' + D + ' --no-same-owner && node ' + D + '/apply.mjs ' + D + "'", tar);
        log('machine: ' + JSON.stringify({ moved: apply.moved.length, fetch_failed: apply.fetch_failed, records: apply.records.length, snapshot: apply.snapshot, manifest: apply.manifest, free_mb: apply.free_mb, problems: apply.problems }));
      }
      return { pushed: send.length, apply };
    } finally { rmSync(stage, { recursive: true, force: true }); rmSync(tar, { force: true }); }
  });
}

// ---------- checks that never touch the owner page ----------
let creem: Promise<boolean> | null = null;
const creemOk = () => creem ||= (async () => { try { const r = await http(GL + '/api/admin/config', { method: 'POST', headers: { 'x-gl-key': KEY, 'content-type': 'application/json' }, body: '{}' }); const j: any = await r.json(); const c = j.creem || j; return !!(c.apiKey && (c.products?.single || c.product || c.products)); } catch { return false; } })();
async function verify(slug: string, ls: any, lm: string[], extra: any = {}) {
  const b = (ls.biz || []).find((x: any) => x.slug === slug); const checks: any = { ...extra };
  checks.snapshot = !!b?.has_preview; if (b) { checks.name = b.name; checks.city = b.city; if (b.country) checks.country = b.country; checks.language = b.language; checks.paid = !!b.paid; }
  checks.manifest = lm.includes(slug + '/preview.mp4') && lm.includes(slug + '/poster.jpg');
  const [pv, po, tile, wide, fin, clean, lite] = await Promise.all([head(SITE + '/media/' + slug + '/preview.mp4'), head(SITE + '/media/' + slug + '/poster.jpg'), head(SITE + '/media/' + slug + '/tile.mp4'), head(SITE + '/media/' + slug + '/preview-16x9.mp4'),
    head(SITE + '/media/' + slug + '/final.mp4'), head(SITE + '/m/' + slug + '/final.mp4'), http(SITE + '/api/biz/' + slug + '?lite=1').then(r => r.ok ? r.json() : null).catch(() => null)]);
  const cut = size(join(RUNS, 'web/prev', slug, 'preview.mp4'));
  checks.preview = isMedia(pv, 'preview.mp4') && pv.len > 100000; checks.preview_bytes = pv.len; checks.watermark = checks.preview && cut === pv.len ? 'Tomorrows Studio' : 'unconfirmed';
  checks.poster = isMedia(po, 'poster.jpg'); checks.tile = isMedia(tile, 'tile.mp4'); checks.wide = isMedia(wide, 'preview-16x9.mp4');
  checks.clean_film_locked = !!b?.paid || (!isMedia(fin, 'final.mp4') && clean.status !== 200);
  checks.buy = !!lite?.files?.['preview.mp4']; checks.checkout = await creemOk(); if (lite?.paid && !b?.paid) checks.warn = 'greenlight-arctic holds a payment for this film (a test?): no launch offer is made for it until that is cleared';
  const ok = checks.snapshot && checks.manifest && checks.preview && checks.watermark === 'Tomorrows Studio' && checks.poster && checks.clean_film_locked && checks.buy && checks.checkout;
  const miss = ['snapshot', 'manifest', 'preview', 'poster', 'clean_film_locked', 'buy', 'checkout'].filter(k => !checks[k]); if (checks.preview && checks.watermark !== 'Tomorrows Studio') miss.push('watermark');
  return { slug, ok, page: SITE + '/v/' + slug, checks, ...(ok ? {} : { error: 'not live: ' + miss.join(', ') }) };
}

// ---------- main ----------
const argv = process.argv.slice(2); const flag = (n: string) => argv.includes('--' + n);
const slugs = [...new Set(argv.filter(a => !a.startsWith('--')))];
const printed = new Set<string>(); let failed = 0;
const emit = (o: any) => { if (printed.has(o.slug)) return; printed.add(o.slug); if (!o.ok) failed++; console.log(JSON.stringify(o)); };
const fail = (slug: string, e: any, checks: any = {}) => emit({ slug, ok: false, page: SITE + '/v/' + slug, checks, error: String(e?.message || e).slice(0, 300) });
if (!KEY) { for (const s of slugs) fail(s, 'no key (RUNS/env/web_key)'); process.exit(1); }
const t0 = Date.now();
try {
  if (flag('heal')) {
    const apply = await withLock('site', () => fly("sh -c 'mkdir -p /data/site && cat > /data/site/apply.mjs.np-tmp && mv /data/site/apply.mjs.np-tmp /data/site/apply.mjs && node /data/site/apply.mjs'", join(REPO, 'pipeline/night-publish-apply.mjs'), 120000));   // the tree's own apply.mjs, never an older copy left on the volume log('machine: ' + JSON.stringify(apply));
    const [ls, lm] = await Promise.all([liveSnapshot(), liveManifest()]); for (const s of apply.records) emit(await verify(s, ls, lm));
  } else if (!slugs.length) { console.error('usage: bun pipeline/night-publish.ts SLUG [SLUG...] | --check SLUG... | --heal | --unpublish SLUG...'); process.exit(2); }
  else if (flag('unpublish')) {
    const bad = slugs.filter(s => !SLUG.test(s)); if (bad.length) throw new Error('not a slug: ' + bad.join(' '));
    const apply = await withLock('site', async () => {
      // the repo's mirror first, so neither the next deploy nor --heal brings the film back
      const snap = J(SNAP); if (!Array.isArray(snap?.biz)) throw new Error('cannot read ' + SNAP);
      const paid = new Set<string>(snap.biz.filter((b: any) => b.paid && slugs.includes(b.slug)).map((b: any) => b.slug)); const go = slugs.filter(s => !paid.has(s));
      const n = snap.biz.length; snap.biz = snap.biz.filter((b: any) => !go.includes(b.slug)); if (snap.biz.length !== n) atomic(SNAP, JSON.stringify(snap));
      const man: string[] = J(MANIFEST) || []; const keep = man.filter(x => !go.includes(x.split('/')[0])); if (keep.length !== man.length) atomic(MANIFEST, '[' + keep.map(x => JSON.stringify(x)).join(', ') + ']');
      for (const s of go) rmSync(join(MEDIA, s), { recursive: true, force: true });
      if (!go.length) return { removed: [], kept_paid: [...paid] };
      return fly("sh -c 'mkdir -p /data/site && cat > /data/site/remove.mjs && node /data/site/remove.mjs " + go.join(' ') + "'", join(REPO, 'pipeline/night-publish-remove.mjs'), 180000);
    });
    log('machine: ' + JSON.stringify(apply));
    const [ls, lm] = await Promise.all([liveSnapshot(), liveManifest()]);
    for (const s of slugs) { const rec = (ls.biz || []).some((b: any) => b.slug === s), listed = lm.some(x => x.split('/')[0] === s), pv = await head(SITE + '/media/' + s + '/preview.mp4');
      const gone = !rec && !listed && !isMedia(pv, 'preview.mp4');
      emit({ slug: s, ok: gone, page: SITE + '/v/' + s, checks: { snapshot_record: rec, manifest: listed, preview_status: pv.status, paid_kept: (apply.kept_paid || []).includes(s) }, ...(gone ? {} : { error: (apply.kept_paid || []).includes(s) ? 'a paid film is not taken down' : 'still on the site' }) }); }
  }
  else if (flag('check')) { const [ls, lm] = await Promise.all([liveSnapshot(), liveManifest()]); for (const s of slugs) emit(await verify(s, ls, lm)); }
  else {
    const ready: Ready[] = [];
    await pool(slugs, Math.max(1, Number(process.env.NIGHT_PUBLISH_POOL) || 4), async s => { try { ready.push(await prepare(s)); log(s, 'ready: ' + ready[ready.length - 1].files.map(f => f.name).join(' ')); } catch (e: any) { log(s, 'FAILED before the push: ' + (e?.message || e)); fail(s, e); } });
    if (ready.length) {
      let res: any = null; try { res = await push(ready); } catch (e: any) { log('push FAILED: ' + (e?.message || e)); for (const r of ready) fail(r.slug, 'push: ' + (e?.message || e)); }
      if (res) { const [ls, lm] = await Promise.all([liveSnapshot(), liveManifest()]);
        for (const r of ready) { try { emit(await verify(r.slug, ls, lm, r.notes.length ? { notes: r.notes } : {})); } catch (e) { fail(r.slug, e); } }
        log('site now: ' + (ls.biz || []).length + ' businesses, ' + (ls.biz || []).filter((b: any) => b.has_preview).length + ' with a film, ' + lm.length + ' media files listed'); }
    }
  }
} catch (e: any) { log('FAILED: ' + (e?.message || e)); for (const s of slugs) fail(s, e); }
for (const s of slugs) if (!printed.has(s)) fail(s, 'no result');
log('done in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
