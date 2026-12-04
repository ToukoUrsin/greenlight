#!/usr/bin/env bun
// Finale data, media and sound for Greenlight World (lane finale, data/media/sound sub-agent).
//   cd /home/ubuntu/work/arctichack/world && HEAVY_OK=1 nice -n 10 bun tools/finale/build.ts [--hero <slug>] [--no-music] [--no-films] [--force]
// Rerunnable: every step skips work whose output is newer than its source. Reads RUNS (read-only) and the live site (public media and the
// buyer's link token only). Writes: public/data/finale/finale.json, show.json "heroAd" (that one field), RUNS/world/media/finale/{hero,audio,films}/,
// review stills in RUNS/review/world/finale/. The ops key (RUNS/env/web_key) is read at run time to derive the buyer link token; it is never written.
import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync, copyFileSync, renameSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { join, dirname } from 'node:path'

const REPO = '/home/ubuntu/work/arctichack'
const RUNS = '/bulk3/runs/arctichack'
const MEDIA = RUNS + '/world/media/finale'
const URL0 = './media/finale'
const REVIEW = RUNS + '/review/world/finale'
const OUT = REPO + '/world/public/data/finale/finale.json'
const SHOW = REPO + '/world/public/data/show.json'
const SITE = 'https://greenlight-arctic.fly.dev'
const NY = 'New York'

const argv = process.argv.slice(2)
const flag = (k: string) => argv.includes(k)
const opt = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
const FORCE = flag('--force')
for (const d of [MEDIA + '/hero', MEDIA + '/audio', MEDIA + '/films', REVIEW, dirname(OUT)]) mkdirSync(d, { recursive: true })

const readJ = (p: string): any => { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }
const mtime = (p: string) => { try { return statSync(p).mtimeMs } catch { return 0 } }
const size = (p: string) => { try { return statSync(p).size } catch { return 0 } }
const fresh = (out: string, ...src: string[]) => !FORCE && existsSync(out) && size(out) > 0 && src.every((s) => mtime(out) >= mtime(s))
const r2 = (x: number) => Math.round(x * 100) / 100
const r3 = (x: number) => Math.round(x * 1000) / 1000
const log = (...a: unknown[]) => console.log('[finale]', ...a)
const gaps: string[] = []

function run(cmd: string[], quiet = true): { ok: boolean; out: string; err: string } {
  const r = spawnSync('nice', ['-n', '10', ...cmd], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 << 20 })
  const res = { ok: r.status === 0, out: String(r.stdout || ''), err: String(r.stderr || '') }
  if (!res.ok && !quiet) console.error('[finale] failed:', cmd.slice(0, 6).join(' '), res.err.slice(-400))
  return res
}
const ff = (args: string[]) => run(['ffmpeg', '-v', 'error', '-y', '-threads', '2', ...args], false).ok
// video encodes go to the render farm (factory/farm/bin/ffmpeg: same absolute paths there, output copied back); probes, copies and frames stay here
const FARM_FF = REPO + '/factory/farm/bin/ffmpeg'
const ffFarm = (args: string[]) => existsSync(FARM_FF) ? run([FARM_FF, '-v', 'error', '-y', '-threads', '2', ...args], false).ok || ff(args) : ff(args)
function probe(p: string) {
  const r = run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', p])
  try { const j = JSON.parse(r.out); const v = j.streams.find((s: any) => s.codec_type === 'video'); const [a, b] = String(v?.r_frame_rate || '30/1').split('/').map(Number); return { duration: +j.format.duration, w: v?.width, h: v?.height, fps: a / (b || 1), audio: j.streams.some((s: any) => s.codec_type === 'audio') } } catch { return null }
}

// ---------- the buyer's private link token (same derivation as web/server.ts vt()) ----------
const KEY = (() => { try { return readFileSync(RUNS + '/env/web_key', 'utf8').trim() } catch { return '' } })()
const SIGN = KEY ? createHmac('sha256', KEY).update('gl-sign-v1').digest('hex') : ''
const vt = (slug: string) => SIGN ? createHmac('sha256', SIGN).update('view:' + slug).digest('base64url').slice(0, 16) : ''

async function head(url: string): Promise<{ status: number; length: number; modified: string | null }> {
  try { const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) }); return { status: r.status, length: +(r.headers.get('content-length') || 0), modified: r.headers.get('last-modified') } } catch { return { status: 0, length: 0, modified: null } }
}
async function download(url: string, dst: string, expect?: number) {
  if (!FORCE && existsSync(dst) && (!expect || size(dst) === expect)) return true
  try { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) return false; const b = new Uint8Array(await r.arrayBuffer()); mkdirSync(dirname(dst), { recursive: true }); writeFileSync(dst + '.part', b); renameSync(dst + '.part', dst); return true } catch { return false }
}

// ---------- 1. finished films (done.jsonl: newest line per slug wins) ----------
type Done = Record<string, any>
const lines: Done[] = readFileSync(RUNS + '/films/done.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
const newest = new Map<string, Done>()
for (const l of lines) { const p = newest.get(l.slug); if (!p || Date.parse(l.at) >= Date.parse(p.at)) newest.set(l.slug, l) }
// a forced hero (--hero) whose film is finished in its bundle but has no done.jsonl line yet (the films lane writes that line later):
// take it from the bundle's own status.json, so the pitch's ONE business can be the hero as soon as its film file exists
{ const fs = opt('--hero'); if (fs && !newest.has(fs)) { const st = readJ(RUNS + '/biz/' + fs + '/status.json'); if (st && existsSync(RUNS + '/biz/' + fs + '/final-16x9.mp4')) { newest.set(fs, { slug: fs, at: st.updated_at || new Date(mtime(RUNS + '/biz/' + fs + '/final-16x9.mp4')).toISOString(), your_score: 0, mode: st.mode || 'studio', round: st.round ?? null, voice: true, noDoneLine: 'no line in films/done.jsonl yet; from ' + RUNS + '/biz/' + fs + '/status.json (' + (st.note || st.substage || '') + ')' }); log('hero', fs, 'has no done.jsonl line: using its bundle status.json') } } }
const isV2 = (l: Done) => l.v2 === true || l.version === 'v2' || /^v2/.test(String(l.round))
const mean = (a?: number[]) => a && a.length ? a.reduce((s, x) => s + x, 0) / a.length : null
function filmFiles(l: Done) {
  const biz = RUNS + '/biz/' + l.slug
  const wideCands = [l.film_16x9, l.wide, l.film_wide, biz + '/final-16x9.mp4'].filter(Boolean) as string[]
  const wide = wideCands.find((p) => existsSync(p)) || null
  const vert = [l.film, biz + '/final.mp4'].filter(Boolean).find((p: string) => existsSync(p)) || null
  const posterWide = [l.poster_16x9, l.poster_wide, biz + '/poster-16x9.jpg', wide ? dirname(wide) + '/poster-16x9.jpg' : ''].filter(Boolean).find((p: string) => existsSync(p)) || null
  const poster = [l.poster, biz + '/poster.jpg'].filter(Boolean).find((p: string) => existsSync(p)) || null
  // the wide file the live site shows: the bundle's own final-16x9.mp4 (web/tools/sync.ts wideFiles)
  const siteWide = existsSync(biz + '/final-16x9.mp4') ? biz + '/final-16x9.mp4' : null
  return { wide, vert, posterWide, poster, siteWide }
}
const dossiers = new Map<string, any>()
const dossier = (slug: string) => { if (!dossiers.has(slug)) dossiers.set(slug, readJ(RUNS + '/biz/' + slug + '/dossier.json') || {}); return dossiers.get(slug) }

async function rank() {
  const rows = await Promise.all([...newest.values()].map(async (l) => {
    const d = dossier(l.slug), f = filmFiles(l), cm = mean(l.critic_scores)
    const live = await head(SITE + '/m/' + l.slug + '/preview-16x9.mp4')
    let paid: boolean | null = null
    try { const j: any = await (await fetch(SITE + '/api/biz/' + l.slug + '?lite=1&t=' + vt(l.slug), { signal: AbortSignal.timeout(8000) })).json(); paid = typeof j.paid === 'boolean' ? j.paid : null } catch {}
    const why: string[] = []
    let score = cm != null ? (l.your_score + cm) / 2 : l.your_score - 0.3
    why.push(cm != null ? 'own ' + l.your_score + ' + critics ' + r2(cm) : 'own ' + l.your_score + ' (no critics: -0.3)')
    if (isV2(l)) { score += 0.25; why.push('v2 +0.25') }
    const voice = !!l.voice; if (voice) { score += 0.1; why.push('voice +0.1') }
    const ny = d.city === NY; if (ny && score >= 7.0) { score += 1.0; why.push('New York +1') }
    // the payment is taken live on stage: a film that is already paid on the live site cannot be the hero (unless --hero)
    const ok = !!f.siteWide && live.status === 200 && live.length > 100000 && l.mode !== 'presenter' && paid === false
    if (!f.siteWide) why.push('no bundle final-16x9.mp4'); if (live.status !== 200 || live.length <= 100000) why.push('no live preview-16x9 (' + live.status + ')'); if (l.mode === 'presenter') why.push('presenter cut'); if (paid !== false) why.push(paid ? 'already PAID on the live site' : 'paid state unknown')
    return { slug: l.slug, name: d.name || l.slug, city: d.city || null, score: r2(score), ok, paid, why: why.join(', '), line: l, files: f, live }
  }))
  rows.sort((a, b) => (+b.ok - +a.ok) || b.score - a.score || Date.parse(b.line.at) - Date.parse(a.line.at))
  return rows
}

// ---------- 2. watermark: the web lane's own preview watermark (web/tools/wm-png.ts), rendered at 1920x1080 ----------
// sync.ts cuts preview-16x9.mp4 from final-16x9.mp4 scaled to 1280x720 with RUNS/web/wm/wm-1280x720.png on top. We render the very same
// HTML at the very same 1280x720 layout with deviceScaleFactor 1.5, so the 1920x1080 PNG is that watermark, only sharper.
function wmHtml(w: number, h: number, font: string) { const s = Math.min(w, h) / 720; const rows = Array.from({ length: 16 }, (_, i) => '<div style="margin-left:' + (i % 2) * 210 * s + 'px">' + Array(8).fill('TOMORROWS STUDIO PREVIEW').join('<i></i>') + '</div>').join('')
  return '<!doctype html><html><head><style>@font-face{font-family:G;src:url(' + font + ') format("woff2");font-weight:400 900}html,body{margin:0;width:' + w + 'px;height:' + h + 'px;overflow:hidden;background:transparent}'
  + '.d{position:absolute;left:' + (-0.9 * Math.max(w, h)) + 'px;top:' + (-0.6 * Math.max(w, h)) + 'px;width:' + 2.8 * Math.max(w, h) + 'px;height:' + 2.2 * Math.max(w, h) + 'px;transform:rotate(-30deg);display:flex;flex-direction:column;justify-content:space-between;font:700 ' + 26 * s + 'px G;letter-spacing:.24em;color:rgba(255,255,255,.2);-webkit-text-stroke:' + s + 'px rgba(0,0,0,.2);white-space:nowrap}'
  + '.d i{display:inline-block;width:' + 90 * s + 'px}'
  + '.c{position:absolute;right:' + 18 * s + 'px;bottom:' + 22 * s + 'px;display:flex;align-items:center;gap:' + 8 * s + 'px;padding:' + 7 * s + 'px ' + 12 * s + 'px ' + 7 * s + 'px ' + 10 * s + 'px;border-radius:' + 999 + 'px;background:rgba(11,13,12,.58);color:#F3F1EA;font:600 ' + 15 * s + 'px/1 G;letter-spacing:.01em}'
  + '.c b{width:' + 8 * s + 'px;height:' + 8 * s + 'px;border-radius:50%;background:#2BE47A}</style></head><body><div class="d">' + rows + '</div><div class="c"><b></b>Tomorrows Studio preview</div></body></html>' }
async function renderWatermark(dst: string) {
  const src = REPO + '/web/tools/wm-png.ts', fontP = REPO + '/web/public/fonts/schibsted-grotesk-latin-wght-normal.woff2'
  if (fresh(dst, src, fontP)) return true
  const font = 'data:font/woff2;base64,' + Buffer.from(readFileSync(fontP)).toString('base64')
  // no Chrome on the box (Touko 15:34 EET): the lane's GPU Chrome on Verda over CDP; close our page and disconnect, never close the browser
  const puppeteer = (await import('puppeteer-core')).default
  const b = await puppeteer.connect({ browserURL: process.env.GL_CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1.5 } })
  const p = await b.newPage()
  try {
    await p.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1.5 })
    await p.setContent(wmHtml(1280, 720, font)); await p.evaluate(() => (document as any).fonts.ready); await new Promise((r) => setTimeout(r, 300))
    const buf = await p.screenshot({ omitBackground: true, type: 'png' }); writeFileSync(dst, buf)
  } finally { await p.close().catch(() => {}); b.disconnect() }
  return existsSync(dst)
}

// ---------- 3. music analysis ----------
function ebur128(file: string) {
  const r = run(['ffmpeg', '-nostats', '-threads', '2', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'])
  const txt = r.err + r.out, m: number[] = [], s: number[] = []
  for (const mm of txt.matchAll(/t:\s*([\d.]+)\s+TARGET:[^M]*M:\s*(-?[\d.]+)\s+S:\s*(-?[\d.]+)/g)) { m.push(Math.max(-60, +mm[2])); s.push(Math.max(-60, +mm[3])) }
  const sum = txt.slice(txt.lastIndexOf('Summary:'))
  const I = +(sum.match(/I:\s*(-?[\d.]+) LUFS/)?.[1] ?? NaN), LRA = +(sum.match(/LRA:\s*(-?[\d.]+) LU/)?.[1] ?? NaN), TP = +(sum.match(/Peak:\s*(-?[\d.]+) dBFS/)?.[1] ?? NaN)
  return { lufs: I, truePeakDb: TP, lra: LRA, hop: 0.1, momentary: m.map((x) => Math.round(x * 10) / 10), shortTerm: s.map((x) => Math.round(x * 10) / 10) }
}
function gridFor(slug: string, filmPath: string, fps: number) {
  // the film's own grid: the studio film agent's cuts.json (bpm, beats_frames, downbeats_frames, drop_frame) when the film came out of studio/,
  // else the editor's film/grid.json (audio lane) when the bundle film is the editor's.
  const biz = RUNS + '/biz/' + slug
  const studioOut = biz + '/studio/out', cuts = biz + '/studio/audio/cuts.json'
  const sameAsStudio = existsSync(studioOut + '/final-16x9.mp4') && size(studioOut + '/final-16x9.mp4') === size(filmPath)
  const c = readJ(cuts)
  if (c?.bpm && c.beats_frames?.length && (sameAsStudio || filmPath.startsWith(studioOut))) {
    return { source: cuts, bpm: c.bpm, beats: c.beats_frames.map((f: number) => r3(f / fps)), downbeats: (c.downbeats_frames || []).map((f: number) => r3(f / fps)), drop: c.drop_frame != null ? r3(c.drop_frame / fps) : null, scenes: (c.scenes || []).map((s: any) => ({ id: s.id, from: r3(s.from / fps), to: r3(s.to / fps), what: s.what })) }
  }
  const g = readJ(biz + '/film/grid.json') || readJ(biz + '/audio/grid.json')
  if (g?.bpm) { const beat = 60 / g.bpm, n = Math.floor((g.duration_s || 18) / beat); const beats = Array.from({ length: n + 1 }, (_, i) => r3(i * beat)); return { source: biz + '/film/grid.json', bpm: g.bpm, beats, downbeats: beats.filter((_, i) => i % 4 === 0), drop: g.drop_s ?? null, scenes: [] } }
  return null
}
async function measureBeats(wav: string, hintBpm?: number) {
  try { const { analyze } = await import(REPO + '/audio/analyze.ts'); const a = await analyze(wav, { fast: true, hintBpm }); return { bpm: r2(a.bpm), beats: a.beats.map(r3), downbeats: a.downbeats.map(r3), drop: r3(a.drop_s), analyzer: a.analyzer, note: a.analyzer_note } } catch (e: any) { gaps.push('beat tracker failed: ' + e.message); return null }
}
function chooseInOut(duration: number, beats: number[], downbeats: number[], peakAt: number, crest: number | null) {
  const dbs = downbeats.map((d) => (d < 0.1 ? 0 : d))
  // IN: the music should rise toward its peak 10 to 12 s after IN; a film whose peak comes earlier starts at 0
  const ins = [0, ...dbs.filter((d) => d > 0 && d <= peakAt - 8)]
  const IN = ins.reduce((b, d) => (Math.abs(peakAt - d - 11) < Math.abs(peakAt - b - 11) ? d : b), 0)
  // PAY: the drop when it falls 8 to 14 s after IN, else the loudest downbeat of the music in that window (crest), else the downbeat nearest IN + 10
  const win = dbs.filter((d) => d - IN >= 8 && d - IN <= 14)
  const pay = peakAt - IN >= 8 && peakAt - IN <= 14 ? peakAt : crest != null && crest - IN >= 8 && crest - IN <= 14 ? crest : win.length ? win.reduce((b, d) => (Math.abs(d - IN - 10) < Math.abs(b - IN - 10) ? d : b)) : IN + 10
  // OUT: a downbeat at least 4 s after the payment (the wipe and the licence key need the time), near IN + 16 (2:10 -> 2:26 in beats.ts), before the last 0.25 s
  const outs = dbs.filter((d) => d >= pay + 4 && d <= duration - 0.25)
  const OUT = outs.length ? outs.reduce((b, d) => (Math.abs(d - IN - 16) < Math.abs(b - IN - 16) ? d : b)) : r3(duration)
  return { in: r3(IN), payAt: r3(pay), out: r3(OUT) }
}

// ---------- main ----------
const t0 = Date.now()
const ranking = await rank()
log('ranking (score = mean of own and critics, v2 +0.25, voice +0.1, New York +1; needs a bundle final-16x9.mp4 and a live preview-16x9.mp4):')
for (const r of ranking) log((r.ok ? '  ' : 'x ') + String(r.score).padEnd(5), r.slug.padEnd(22), (r.city || '').padEnd(10), r.line.at, '|', r.why)
const nyDone = ranking.filter((r) => r.city === NY)
const forced = opt('--hero')
// stable: the hero of the last build stays (the lead and the CREEM rehearsal are tuned to it; a rehearsal payment must not flip it) as long as
// its film still exists. Only --rehero (milestones 16:00 / 17:15 EET) picks again from the ranking; --hero <slug> sets it.
const prevHero = readJ(OUT)?.hero?.slug as string | undefined
const top = ranking.find((r) => r.ok), keep = prevHero ? ranking.find((r) => r.slug === prevHero && r.files.siteWide) : undefined
const hero = forced ? ranking.find((r) => r.slug === forced) : keep && !flag('--rehero') ? keep : top
if (!forced && hero === keep && top && top !== keep) log('keeping hero', keep!.slug, keep!.score, '(best eligible now:', top.slug, top.score + '; --rehero to switch)')
if (!hero) throw new Error('no hero: ' + (forced ? forced + ' has no finished film in done.jsonl' : 'no finished wide film with a live preview'))
if (!hero.ok) gaps.push('hero ' + hero.slug + ' is not eligible by the ranking rules (' + hero.why + ')')
log('HERO', hero.slug, hero.score, forced ? '(forced with --hero)' : '', nyDone.length ? '' : '| no New York film is finished yet')
const slug = hero.slug, HD = MEDIA + '/hero/' + slug, HU = URL0 + '/hero/' + slug
mkdirSync(HD, { recursive: true })
const src = hero.files.siteWide || hero.files.wide!
const pr = probe(src)!
// clean wide film, stream-copied with faststart (same frames, same audio)
if (!fresh(HD + '/film.mp4', src)) { log('film: faststart copy'); ff(['-i', src, '-map', '0', '-c', 'copy', '-movflags', '+faststart', HD + '/film.mp4']) }
// short-GOP copy for instant seeking: keyframe every 0.5 s
const gop = Math.max(1, Math.round(pr.fps * 0.5))
if (!fresh(HD + '/film-seek.mp4', src)) { log('film-seek: x264 keyframe every', gop, 'frames (farm)'); ffFarm(['-i', src, '-map', '0:v', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-x264-params', 'threads=2', '-c:a', 'copy', '-movflags', '+faststart', HD + '/film-seek.mp4']) }
// clean poster: the film lane's poster-16x9.jpg (bundle), else a frame at 1 s
const posterSrc = hero.files.posterWide
if (posterSrc) { if (!fresh(HD + '/poster.jpg', posterSrc)) copyFileSync(posterSrc, HD + '/poster.jpg') } else if (!fresh(HD + '/poster.jpg', src)) ff(['-ss', '1', '-i', src, '-frames:v', '1', '-q:v', '2', HD + '/poster.jpg'])
// first and last frames (the last one becomes the billboard in the world beat)
if (!fresh(HD + '/first.jpg', src)) ff(['-i', src, '-frames:v', '1', '-q:v', '2', HD + '/first.jpg'])
if (!fresh(HD + '/last.jpg', src)) ff(['-sseof', '-0.1', '-i', src, '-frames:v', '1', '-q:v', '2', '-update', '1', HD + '/last.jpg'])
// watermark
const wmPng = HD + '/watermark-1920x1080.png'
const wmOk = await renderWatermark(wmPng)
// check it against the live page: a frame of the live preview-16x9.mp4 vs the clean film + the web lane's 1280x720 PNG
const livePrev = HD + '/live-preview-16x9.mp4'
await download(SITE + '/m/' + slug + '/preview-16x9.mp4', livePrev, hero.live.length)
let wmCheck: any = { livePreview: SITE + '/m/' + slug + '/preview-16x9.mp4', liveBytes: hero.live.length, liveModified: hero.live.modified }
{
  const T = '2.0', a = REVIEW + '/wm-live-' + slug + '.png', b = REVIEW + '/wm-ours720-' + slug + '.png', c = REVIEW + '/wm-ours1080-' + slug + '.png'
  ff(['-ss', T, '-i', livePrev, '-frames:v', '1', a])
  ff(['-ss', T, '-i', src, '-i', RUNS + '/web/wm/wm-1280x720.png', '-filter_complex', '[0:v]scale=1280:720:flags=lanczos,setsar=1[v];[v][1:v]overlay=0:0', '-frames:v', '1', b])
  ff(['-ss', T, '-i', src, '-i', wmPng, '-filter_complex', '[0:v][1:v]overlay=0:0,scale=1280:720:flags=lanczos', '-frames:v', '1', c])
  const psnr = (x: string, y: string) => { const r = run(['ffmpeg', '-v', 'info', '-i', x, '-i', y, '-lavfi', 'psnr', '-f', 'null', '-']); return +(((r.err + r.out).match(/average:([\d.inf]+)/) || [])[1] || NaN) }
  wmCheck = { ...wmCheck, at_s: +T, psnr_live_vs_webPng720: r2(psnr(a, b)), psnr_live_vs_our1080: r2(psnr(a, c)), stills: [a, b, c] }
  ff(['-i', a, '-i', c, '-filter_complex', 'hstack', REVIEW + '/wm-compare-' + slug + '.jpg'])
}
// audio of the film (analysis), music stem when the studio agent left one of the same length
const wav = HD + '/audio.wav'
if (!fresh(wav, src)) ff(['-i', src, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', wav])
// the analysis belongs to the film file: while the film is unchanged, the last build's analysis stands (the studio agent may already be writing
// the next revision's cuts.json and music stem next to it, which must not move IN/PAY/OUT under the lead)
const filmSig = size(src) + ':' + Math.round(mtime(src))
const prevJ = readJ(OUT)
const reuse = !FORCE && prevJ?.hero?.slug === slug && prevJ.hero.filmSig === filmSig && prevJ.hero.payAt != null ? prevJ.hero : null
if (reuse) log('analysis: film unchanged since', reuse.analysedAt || prevJ.generatedAt, '- keeping in/pay/out', reuse.in, reuse.payAt, reuse.out)
const loud = reuse ? { lufs: reuse.lufs, truePeakDb: reuse.truePeakDb, lra: reuse.lra, hop: reuse.envelope.hop, momentary: reuse.envelope.momentaryLufs, shortTerm: reuse.envelope.shortTermLufs } : ebur128(src)
const stem = RUNS + '/biz/' + slug + '/studio/audio/stem_music.wav'
const stemOk = !reuse && existsSync(stem) && mtime(stem) <= mtime(src) + 1000 && Math.abs((probe(stem)?.duration || 0) - pr.duration) < 0.6
const music = stemOk ? ebur128(stem) : null
const grid = reuse ? null : gridFor(slug, src, pr.fps)
const measured = reuse ? null : await measureBeats(stemOk ? stem : wav, grid?.bpm)
if (!grid && !reuse) gaps.push('no editor/studio grid for ' + slug + ': beats are measured only')
const beats = reuse ? reuse.beats : grid?.beats || measured?.beats || [], downbeats = reuse ? reuse.downbeats : grid?.downbeats?.length ? grid.downbeats : measured?.downbeats || []
const env = music || loud
// the crescendo: the planned drop when the grid has one (the film's hero moment), else the loudest short-term second of the music
const sMax = env.shortTerm.reduce((b, x, i, a) => (x > a[b] ? i : b), 0) * env.hop
const peakAt = reuse ? reuse.peakAt : grid?.drop ?? measured?.drop ?? r2(sMax)
// crest: the downbeat where the music is loudest over the next 1.5 s (momentary loudness of the music stem), after the first 2 s
const crest = reuse ? reuse.crestAt as number | null : (() => { const m = env.momentary, h = env.hop; let best: number | null = null, bv = -1e9
  for (const d0 of downbeats) { const d = d0 < 0.1 ? 0 : d0; if (d < 2 || d > pr.duration - 2) continue; const s = m.slice(Math.round(d / h), Math.round((d + 1.5) / h)); const v = 10 * Math.log10(s.reduce((p, x) => p + 10 ** (x / 10), 0) / Math.max(1, s.length)); if (v > bv) { bv = v; best = d } }
  return best })()
const io = reuse ? { in: reuse.in, payAt: reuse.payAt, out: reuse.out } : chooseInOut(pr.duration, beats, downbeats, peakAt, crest)
const scenes = reuse ? reuse.scenes : grid?.scenes || []
const sceneAt = (t: number) => scenes.find((s: any) => t >= s.from && t < s.to)
const reasoning = reuse ? reuse.reasoning : [
  'Grid: ' + (grid ? grid.bpm + ' BPM from ' + grid.source : 'measured') + (measured ? '; cross-check (' + measured.analyzer + ' on ' + (stemOk ? 'the music stem' : 'the film mix') + '): ' + measured.bpm + ' BPM, drop ' + measured.drop + ' s' : '') + '.',
  'Peak: ' + peakAt + ' s = ' + (grid?.drop != null ? "the film's planned drop" : 'loudest short-term second') + (sceneAt(peakAt) ? ' (' + sceneAt(peakAt).what + ')' : '') + '; loudest short-term (3 s) music window ends at ' + r2(sMax) + ' s.',
  'Crest: the music is loudest on the downbeat at ' + crest + ' s' + (crest != null && sceneAt(crest) ? ' (' + sceneAt(crest).what + ')' : '') + '.',
  'IN ' + io.in + ' s: ' + (io.in === 0 ? 'the peak comes ' + r2(peakAt) + ' s in, under the 10 to 12 s the beat wants, so the film plays from its first frame (its hook opens on frame 0)' : 'the downbeat ' + r2(peakAt - io.in) + ' s before the peak') + '.',
  'PAY ' + io.payAt + ' s (' + r2(io.payAt - io.in) + ' s after IN): the payment lands on ' + (io.payAt === peakAt ? 'the drop' : io.payAt === crest ? 'the crest of the music' : 'a downbeat') + (sceneAt(io.payAt) ? ' (' + sceneAt(io.payAt).what + ')' : '') + '.',
  'OUT ' + io.out + ' s (' + r2(io.out - io.in) + ' s after IN, ' + r2(io.out - io.payAt) + ' s after the payment): a downbeat' + (sceneAt(io.out) ? ' inside ' + sceneAt(io.out).id + ' (' + sceneAt(io.out).what + ')' : '') + ', where the cut to the world lands; the film itself runs to ' + r2(pr.duration) + ' s.',
].join(' ')
log('hero', slug, 'LUFS', loud.lufs, 'TP', loud.truePeakDb, '| in', io.in, 'pay', io.payAt, 'out', io.out, '| peak', peakAt)

// ---------- 4. world + orbit music and the payment sound (tools/finale/sound.ts) ----------
let sound: any = readJ(MEDIA + '/audio/sound.json')
if (!flag('--no-music')) {
  try { const { makeSound } = await import(REPO + '/world/tools/finale/sound.ts'); sound = await makeSound({ bpm: grid?.bpm || measured?.bpm || 120, heroSlug: slug, heroLufs: loud.lufs, heroStem: stemOk ? stem : wav, force: FORCE }) } catch (e: any) { gaps.push('sound: ' + e.message); console.error(e) }
}
if (!sound) gaps.push('no world/orbit music or payment sound yet (run without --no-music)')

// ---------- 5. every finished film for the billboards ----------
const films: any[] = []
for (const r of ranking) {
  const l = r.line, d = dossier(r.slug), f = r.files
  if (!f.wide && !f.vert) continue
  films.push({ slug: r.slug, name: d.name || r.slug, city: d.city || null, lat: d.lat ?? null, lon: d.lon ?? null, segment: d.segment || null, url: d.url || null,
    score: r.score, ownScore: l.your_score, critics: l.critic_scores || null, v2: isV2(l), mode: l.mode || 'pipeline', round: l.round ?? null, doneAt: l.at, seconds: l.seconds ?? null,
    wide: f.wide ? { file: f.wide, poster: f.posterWide } : null, vertical: f.vert ? { file: f.vert, poster: f.poster } : null,
    live: { previewWide: r.live.status === 200 ? SITE + '/m/' + r.slug + '/preview-16x9.mp4' : null, preview: SITE + '/m/' + r.slug + '/preview.mp4', posterWide: SITE + '/m/' + r.slug + '/poster-16x9.jpg', poster: SITE + '/m/' + r.slug + '/poster.jpg' },
    billboard: null as any })
}
if (!flag('--no-films')) {
  // billboards play the watermarked previews exactly as the live site serves them (nothing clean and unbought leaves the box)
  const q = [...films]; const work = async () => { for (let f; (f = q.shift());) {
    const dir = MEDIA + '/films/' + f.slug, out: any = {}
    for (const [k, name] of [['wide', 'preview-16x9.mp4'], ['vertical', 'preview.mp4'], ['posterWide', 'poster-16x9.jpg'], ['poster', 'poster.jpg']] as const) {
      const h = await head(SITE + '/m/' + f.slug + '/' + name); if (h.status !== 200 || h.length < 1000) continue
      if (await download(SITE + '/m/' + f.slug + '/' + name, dir + '/' + name, h.length)) out[k] = URL0 + '/films/' + f.slug + '/' + name
    }
    f.billboard = Object.keys(out).length ? { ...out, source: 'live site /m/' + f.slug + '/ (watermarked previews)' } : null
  } }
  await Promise.all([work(), work(), work(), work()])
} else for (const f of films) { const dir = MEDIA + '/films/' + f.slug; if (existsSync(dir)) f.billboard = Object.fromEntries((['preview-16x9.mp4', 'preview.mp4', 'poster-16x9.jpg', 'poster.jpg'] as const).filter((n) => existsSync(dir + '/' + n)).map((n) => [{ 'preview-16x9.mp4': 'wide', 'preview.mp4': 'vertical', 'poster-16x9.jpg': 'posterWide', 'poster.jpg': 'poster' }[n], URL0 + '/films/' + f.slug + '/' + n])) }

// ---------- 6. finale.json ----------
const d = dossier(slug), t = vt(slug)
let paidNow: boolean | null = null
try { const j: any = await (await fetch(SITE + '/api/biz/' + slug + '?lite=1&t=' + t, { signal: AbortSignal.timeout(8000) })).json(); paidNow = typeof j.paid === 'boolean' ? j.paid : null } catch {}
if (paidNow) gaps.push('the hero ' + slug + ' is already PAID on the live site: the live payment cannot happen until it is unpaid (POST /api/admin/unpay/' + slug + ', ops key)')
if (!t) gaps.push('no RUNS/env/web_key: buyer link token missing')
const outJ = {
  generatedAt: new Date().toISOString(),
  generator: 'world/tools/finale/build.ts',
  hero: {
    slug, name: d.name || slug, city: d.city || null, segment: d.segment || null, url: d.url || null, lat: d.lat ?? null, lon: d.lon ?? null,
    film: HU + '/film.mp4', filmSeek: HU + '/film-seek.mp4', poster: HU + '/poster.jpg', firstFrame: HU + '/first.jpg', lastFrame: HU + '/last.jpg',
    watermark: wmOk ? HU + '/watermark-1920x1080.png' : null,
    width: pr.w, height: pr.h, fps: pr.fps, duration: r3(pr.duration), gopFrames: gop,
    lufs: loud.lufs, truePeakDb: loud.truePeakDb, lra: loud.lra, musicStemLufs: reuse ? reuse.musicStemLufs : music?.lufs ?? null,
    bpm: reuse ? reuse.bpm : grid?.bpm ?? measured?.bpm ?? null, beats, downbeats, peakAt, crestAt: crest, in: io.in, payAt: io.payAt, out: io.out, scenes,
    envelope: reuse ? reuse.envelope : { hop: env.hop, source: music ? 'music stem (' + stem + ')' : 'film mix', momentaryLufs: env.momentary, shortTermLufs: env.shortTerm },
    filmSig, analysedAt: reuse ? reuse.analysedAt || prevJ.generatedAt : new Date().toISOString(),
    reasoning, score: hero.score, scoreWhy: hero.why, doneAt: hero.line.at,
    provenance: { film: src, doneLine: RUNS + '/films/done.jsonl (' + hero.line.at + ')', dossier: RUNS + '/biz/' + slug + '/dossier.json', poster: posterSrc, grid: reuse ? reuse.provenance?.grid : grid?.source || null, beatCheck: reuse ? reuse.provenance?.beatCheck : measured ? measured.analyzer + ' (audio/analyze.ts, fast)' : null, stemUsed: reuse ? reuse.provenance?.stemUsed : stemOk ? stem : null, loudness: 'ffmpeg ebur128 on the film file', watermark: 'web/tools/wm-png.ts layout (the live site preview-16x9 watermark since 13:17 UTC, RUNS/web/wm/wm-1280x720.png) rendered at 1280x720 CSS px x1.5 = 1920x1080', watermarkCheck: wmCheck },
  },
  pay: { slug, site: SITE, priceEur: 99, viewUrl: SITE + '/v/' + slug + '?t=' + t, goUrl: SITE + '/go/' + slug + '?plan=single&t=' + t, streamUrl: SITE + '/api/stream?slug=' + slug + '&t=' + t, unlockUrl: SITE + '/api/unlock/' + slug + '?t=' + t, statusUrl: SITE + '/api/biz/' + slug + '?lite=1&t=' + t, paidAtBuild: paidNow,
    note: 'viewUrl is the owner\'s private page (t = the buyer link token, HMAC of the ops key as in web/server.ts vt(); the key itself is not here). streamUrl is SSE: a message whose JSON has kind "paid" is the payment (web/public/preview.js). goUrl opens the CREEM checkout for this slug.' },
  music: sound?.music || null,
  sfx: sound?.sfx ? { ...sound.sfx, pay: { file: sound.sfx.file, peakAt: sound.sfx.peakAt, duration: sound.sfx.duration } } : null,
  films,
  nyFinished: nyDone.map((r) => r.slug),
  ranking: ranking.map((r) => ({ slug: r.slug, name: r.name, city: r.city, score: r.score, eligible: r.ok, paid: r.paid, why: r.why, doneAt: r.line.at })),
  gaps,
  provenance: { films: RUNS + '/films/done.jsonl (newest line per slug)', businesses: RUNS + '/biz/<slug>/dossier.json', live: SITE + '/m/<slug>/ (public previews and posters)', media: 'RUNS/world/media/finale/ served as ./media/finale/' },
}
writeFileSync(OUT + '.tmp', JSON.stringify(outJ, null, 1)); renameSync(OUT + '.tmp', OUT)
// show.json: only the heroAd field, edited in place
const showTxt = readFileSync(SHOW, 'utf8'); const show = JSON.parse(showTxt)
if (show.heroAd !== slug) { const nt = showTxt.replace(/("heroAd"\s*:\s*)"[^"]*"/, (_m, a) => a + JSON.stringify(slug)); if (JSON.parse(nt).heroAd === slug) writeFileSync(SHOW, nt); else gaps.push('show.json heroAd not written') }
log('wrote', OUT, '| show.json heroAd =', slug, '|', films.length, 'films |', ((Date.now() - t0) / 1000).toFixed(1), 's')
if (gaps.length) log('GAPS:\n  ' + gaps.join('\n  '))
