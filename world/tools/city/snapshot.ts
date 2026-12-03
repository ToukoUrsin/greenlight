// Lane city: data snapshot for Greenlight World. Real data only; every value keeps its source.
// Run: cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/city/snapshot.ts [--no-media]
// Reads /bulk3/runs/arctichack (read-only). Writes public/data/city/*.json and /bulk3/runs/arctichack/world/media/city/.
import { readdirSync, existsSync, statSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'fs'
import { join, dirname } from 'path'

// bun runs this file; the app's tsconfig has no bun types, so the two bun globals used here are declared by hand
declare const Bun: any
const HERE: string = (import.meta as any).dir

const RUNS = '/bulk3/runs/arctichack'
const BIZ = RUNS + '/biz'
const OUT = join(HERE, '../../public/data/city')
const MEDIA = RUNS + '/world/media/city'
const NO_MEDIA = process.argv.includes('--no-media')
const NOT_BIZ = new Set(['boat', 'creem', 'keenable', 'verda', 'assets', 'biz', 'audio'])
type CityId = 'helsinki' | 'new-york' | 'boston'

const readJson = (p: string): any => { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }
const readJsonl = (p: string): any[] => { try { return readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean) } catch { return [] } }
const mtime = (p: string) => { try { return statSync(p).mtimeMs } catch { return 0 } }
const iso = (ms: number) => new Date(ms).toISOString()
const host = (u?: string) => { if (!u) return null; try { return new URL(u.startsWith('http') ? u : 'https://' + u).hostname.replace(/^(www|en|shop|store)\./, '') } catch { return null } }
const nkey = (s?: string) => (s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
const writeOut = (name: string, data: any) => { mkdirSync(OUT, { recursive: true }); const p = join(OUT, name); writeFileSync(p + '.tmp', JSON.stringify(data, null, 1)); renameSync(p + '.tmp', p) }
const minIso = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).sort()[0] as string | undefined

// ---------- cities ----------
const CENTRES: Record<CityId, [number, number, number]> = { helsinki: [60.1699, 24.9384, 45], 'new-york': [40.7128, -74.006, 45], boston: [42.3601, -71.0589, 40] }
const km = (a: number, b: number, c: number, d: number) => { const r = Math.PI / 180; const x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371 }
function cityOf(lat: number, lon: number): CityId | null {
  for (const [id, [la, lo, rad]] of Object.entries(CENTRES)) if (km(lat, lon, la, lo) <= rad) return id as CityId
  return null
}

// ---------- discovery sources ----------
const huntDir = RUNS + '/hunter/hunts'
type Found = { at: string; source: string; lat?: number; lon?: number; name?: string; url?: string; city?: string; seg?: string }
const foundByHost = new Map<string, Found[]>(), foundByName = new Map<string, Found[]>()
const allFound: Found[] = []
function addFound(f: Found) {
  allFound.push(f)
  const h = host(f.url); if (h) { if (!foundByHost.has(h)) foundByHost.set(h, []); foundByHost.get(h)!.push(f) }
  const n = nkey(f.name); if (n) { if (!foundByName.has(n)) foundByName.set(n, []); foundByName.get(n)!.push(f) }
}
const hunts: { file: string; at: string; city: string; calls: number; n: number }[] = []
for (const f of existsSync(huntDir) ? readdirSync(huntDir).filter(f => f.endsWith('.json')) : []) {
  const p = join(huntDir, f), d = readJson(p); if (!d?.at) continue
  hunts.push({ file: p, at: d.at, city: d.city, calls: d.keenable?.calls || 0, n: (d.candidates || []).length })
  for (const c of d.candidates || []) addFound({ at: d.at, source: p, lat: c.lat, lon: c.lon, name: c.name, url: c.url, city: c.city, seg: c.segment })
}
for (const c of readJsonl(RUNS + '/hunter/candidates.jsonl')) if (c.at) addFound({ at: c.at, source: RUNS + '/hunter/candidates.jsonl', lat: c.lat, lon: c.lon, name: c.name, url: c.url, city: c.city, seg: c.segment })
const usJsonl = RUNS + '/hunter/us.jsonl'
// us.jsonl rows carry no time; they give pins and names only (their foundAt comes from the first Keenable call of the dossier)
const usRows = readJsonl(usJsonl)
for (const c of usRows) if (c.at) addFound({ at: c.at, source: usJsonl, lat: c.lat, lon: c.lon, name: c.name, url: c.url, city: c.city, seg: c.segment })
const usPins: any[] = readJson(RUNS + '/hunter/us-pins.json') || []
const pinBySlug = new Map(usPins.map(p => [p.slug, p]))
const findMatches = (url?: string, name?: string) => { const h = host(url), n = nkey(name); const out = [...(h ? foundByHost.get(h) || [] : []), ...(n ? foundByName.get(n) || [] : [])]; return out }

// ---------- payments (CREEM webhook events) ----------
const paidLive = new Map<string, string>(), paidTest = new Map<string, string>()
const evDir = RUNS + '/creem/events'
for (const f of existsSync(evDir) ? readdirSync(evDir) : []) {
  const e = readJson(join(evDir, f)); if (!e || e.event_type !== 'checkout.completed') continue
  let body: any = null; try { body = typeof e.body === 'string' ? JSON.parse(e.body) : e.body } catch {}
  const o = body?.object; const rid: string = o?.request_id || ''; const m = rid.match(/^gl_(.+)_[a-z0-9]+$/); if (!m) continue
  if (o?.order?.status !== 'paid') continue
  const target = o.order.mode === 'test' ? paidTest : paidLive
  if (!target.has(m[1]) || target.get(m[1])! > e.created_at) target.set(m[1], e.created_at)
}

// ---------- films ----------
const done = readJsonl(RUNS + '/films/done.jsonl')
function pickFilm(slug: string): { file: string; src: string; poster: string | null } | null {
  const dir = join(BIZ, slug)
  const from = done.filter(d => d.slug === slug && d.film && existsSync(d.film)).map(d => dirname(d.film))
  const dirs = [...new Set([dir, join(dir, 'studio/out'), ...from])]
  const wide = dirs.map(d => join(d, 'final-16x9.mp4')).filter(existsSync).sort((a, b) => mtime(b) - mtime(a))
  const tall = dirs.map(d => join(d, 'final.mp4')).filter(existsSync).sort((a, b) => mtime(b) - mtime(a))
  const f = wide[0] || tall[0]; if (!f) return null
  const poster = join(dirname(f), f.endsWith('-16x9.mp4') ? 'poster-16x9.jpg' : 'poster.jpg')
  return { file: f, src: f, poster: existsSync(poster) && mtime(poster) >= mtime(f) - 15 * 60e3 ? poster : null }
}
// a film counts as finished unless its status.json says the film agent is still cutting it
function filmFinished(slug: string): boolean {
  const st = readJson(join(BIZ, slug, 'status.json')); if (!st) return true
  if (st.stage === 'published' || st.stage === 'failed' || st.substage === 'done' || /^film finished/.test(st.note || '')) return true
  return false
}
function probeSeconds(f: string): number | null {
  const r = Bun.spawnSync(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f])
  const s = parseFloat(r.stdout.toString()); return isFinite(s) ? Math.round(s * 10) / 10 : null
}

// ---------- media ----------
let running = 0; const queue: (() => void)[] = []
async function ff(args: string[], out: string): Promise<boolean> {
  while (running >= 2) await new Promise<void>(r => queue.push(r))
  running++
  try {
    mkdirSync(dirname(out), { recursive: true })
    const tmp = out.replace(/(\.[a-z0-9]+)$/, '.tmp$1')
    const p = Bun.spawn(['nice', '-n', '10', 'ffmpeg', '-y', '-v', 'error', '-threads', '2', ...args, tmp], { stdout: 'ignore', stderr: 'pipe' })
    const code = await p.exited
    if (code !== 0) { console.error('ffmpeg failed', out, (await new Response(p.stderr).text()).slice(0, 300)); return false }
    renameSync(tmp, out); return true
  } finally { running--; queue.shift()?.() }
}
const fresh = (out: string, src: string) => existsSync(out) && mtime(out) >= mtime(src)
async function makeImage(src: string, slug: string) {
  const img = MEDIA + '/img/' + slug + '.jpg', th = MEDIA + '/thumb/' + slug + '.jpg'
  if (NO_MEDIA) return { image: existsSync(img) ? 'media/city/img/' + slug + '.jpg' : null, thumb: existsSync(th) ? 'media/city/thumb/' + slug + '.jpg' : null }
  const a = fresh(img, src) || await ff(['-i', src, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4'], img)
  const b = fresh(th, src) || await ff(['-i', src, '-frames:v', '1', '-vf', 'scale=128:128:force_original_aspect_ratio=increase,crop=128:128', '-q:v', '4'], th)
  return { image: a ? 'media/city/img/' + slug + '.jpg' : null, thumb: b ? 'media/city/thumb/' + slug + '.jpg' : null }
}
async function makeFilm(src: string, slug: string, dur: number, poster: string | null) {
  const mp4 = MEDIA + '/film/' + slug + '.mp4', jpg = MEDIA + '/film/' + slug + '.jpg'
  if (NO_MEDIA) return existsSync(mp4) && existsSync(jpg)
  const start = dur > 4 ? 1 : 0, len = Math.min(12, Math.max(1, dur - start))
  const a = fresh(mp4, src) || await ff(['-ss', String(start), '-i', src, '-t', String(len), '-an', '-vf', 'scale=-2:360', '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '28', '-movflags', '+faststart'], mp4)
  // poster: the studio's own poster next to the film when there is one, else the most typical frame of seconds 1 to 7
  const psrc = poster || src
  const b = (fresh(jpg, psrc) && fresh(jpg, src)) || (poster ? await ff(['-i', poster, '-frames:v', '1', '-vf', 'scale=-2:360', '-q:v', '4'], jpg) : await ff(['-ss', String(start), '-t', '6', '-i', src, '-frames:v', '1', '-vf', 'thumbnail=60,scale=-2:360', '-q:v', '4'], jpg))
  return a && b
}

// ---------- image pick ----------
const KIND_RANK: Record<string, number> = { product: 0, place: 1, people: 3 }
function pickImage(slug: string, d: any): { file: string; source: string; kind: string; note?: string } | null {
  const dir = join(BIZ, slug)
  const people = new Set<string>(d?.signals?.show?.people_photos || [])
  const imgs = (d.images || []).filter((i: any) => i.file && i.kind in KIND_RANK && existsSync(join(dir, i.file)))
  imgs.sort((a: any, b: any) => (KIND_RANK[a.kind] + (people.has(a.file) ? 2 : 0)) - (KIND_RANK[b.kind] + (people.has(b.file) ? 2 : 0)) || (b.quality || 0) - (a.quality || 0) || ((b.w || 0) * (b.h || 0)) - ((a.w || 0) * (a.h || 0)))
  const i = imgs[0]
  if (i) return { file: join(dir, i.file), source: i.source_url || join(dir, i.file), kind: i.kind, note: i.note }
  return null
}

// ---------- own ads (Meta Ad Library): ONE definition for the pins and for every total ----------
// checked   = the hunter read the Meta Ad Library for this business today (own_ads.read_ok not false; active ads only, country FI or US)
// running   = active ads that are the business's own: the ad lands on its own domain, or comes from a page with exactly its name (hunter/lib/dossier.ts isMine)
// hasVideo  = at least one of THOSE ads is a video ad: either the ad itself is kept in own_ads.ads with format 'video' and its Ad Library id,
//             or the evidence line of that read counts "N video" with N > 0 (the dossier keeps only some of the ads). Image and carousel ads,
//             competitors' ads (competitor_ads) and our own films never count.
type AdsRead = { running: number; hasVideo: boolean; source: string; videoAds: string[]; videoBasis: string | null; readAt: string | null; evidence: string | null }
const adsNotes: string[] = []
function adsOf(slug: string, d: any): AdsRead | null {
  const oa = d.own_ads
  if (!oa || oa.read_ok === false || typeof oa.running !== 'number') return null
  const ev = (d.evidence || []).find((e: any) => e.id === oa.evidence_id)
  const listed: string[] = (oa.ads || []).filter((a: any) => a.format === 'video' && (a.id || a.library_id)).map((a: any) => a.source_url || 'https://www.facebook.com/ads/library/?id=' + (a.id || a.library_id))
  const claimed = Number((/,\s*(\d+) video/.exec(ev?.claim || '') || [])[1] || 0)
  const hasVideo = oa.running > 0 && (listed.length > 0 || (!!oa.has_video_ads && claimed > 0))
  if (!!oa.has_video_ads !== hasVideo) adsNotes.push(slug + ': own_ads.has_video_ads is ' + !!oa.has_video_ads + ' but ' + (hasVideo ? 'a video ad is on record' : 'no video ad is on record (none kept in own_ads.ads, evidence counts 0)') + '; counted as ' + (hasVideo ? 'video ad' : 'no video ad'))
  const videoBasis = !hasVideo ? null : listed.length ? listed.length + ' video ad' + (listed.length === 1 ? '' : 's') + ' kept in own_ads.ads with Ad Library id' : 'evidence ' + oa.evidence_id + ': "' + ev.claim + '" (the video ads are not among the ads kept in the dossier)'
  return { running: oa.running, hasVideo, source: oa.source_url || join(BIZ, slug, 'dossier.json'), videoAds: listed, videoBasis, readAt: ev?.fetched_at ?? oa.checked_at ?? null, evidence: ev?.claim ?? null }
}

// ---------- coordinates checked by hand (lane city data agent, 2026-12-03 ~14:00 UTC) ----------
// The camera sits on these buildings for 40 s. Each dossier pin was compared with OpenStreetMap Nominatim for the street address in the dossier.
// If a dossier pin moves more than 40 m away from the checked point, the checked point wins and the gap is reported.
const GEO_CHECKED: Record<string, { lat: number; lon: number; source: string; address?: string }> = {
  // two pins the reverse-geocode pass over all pins (Nominatim, 2026-12-03 13:57 UTC) showed on the wrong spot:
  helsinkiflowerstudio: { lat: 60.1803394, lon: 24.9506971, source: 'OpenStreetMap address point Hämeentie 2 B, Siltasaari, Helsinki (node 1589624914); the dossier address is "hämeentie 2b M1" but its pin was the middle of the 5 km long Hämeentie, 3.3 km north in Toukola' },
  studiomuoto: { lat: 60.1736402, lon: 24.7280905, address: 'Puolikuu 1 B, 02210 Espoo', source: 'schema.org GeoCoordinates and address on https://studiomuoto.fi/yhteystiedot (Puolikuu 1 B, 02210 Espoo; OpenStreetMap building way 67870011 is 45 m away); the dossier only had the district "Olari, 02210, Espoo" and its pin was the district point' },
  swmsweets: { lat: 40.7213942, lon: -73.9954496, source: 'OpenStreetMap node 2547247000 (house, 202 Mott Street, Manhattan 10012); the shop is 202A in that building; dossier address from https://swmsweets.com/pages/contact' },
  kaffaroastery: { lat: 60.1584874, lon: 24.9340139, source: 'OpenStreetMap node 4691849228 (cafe "Kaffa Roastery", Pursimiehenkatu 29A, Helsinki)' },
  phillipschocolate: { lat: 42.2941895, lon: -71.0468298, source: 'OpenStreetMap way 29720168 (shop=chocolate "Phillips Chocolate", 818 William T. Morrissey Boulevard, Dorchester, Boston)' },
}

// ---------- working line ----------
function workingLine(slug: string, d: any): { text: string; source: string } | null {
  const dir = join(BIZ, slug)
  const st = readJson(join(dir, 'status.json')), cr = readJson(join(dir, 'critique.json')), sb = readJson(join(dir, 'storyboard.json'))
  const crText = () => { const s = cr?.scores; if (!s) return null; const vals = Object.values(s).filter((v: any) => typeof v === 'number') as number[]; return 'critique: score ' + (cr.score ?? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) + (cr.ship === false ? ', sent back' : cr.ship ? ', ship' : '') }
  if (st) {
    const src = join(dir, 'status.json')
    const filmed = st.note && /^film finished: ([\d.]+) s/.exec(st.note)
    if (filmed) return { text: 'film finished: ' + filmed[1] + ' s', source: src }
    if (st.stage === 'edit' && st.substage === 'done') return { text: 'final cut done, ' + (st.shots_total ?? '?') + ' shots', source: src }
    if (st.stage === 'published') return { text: 'film published', source: src }
    if (st.stage === 'failed' && cr) { const t = crText(); if (t) return { text: t, source: join(dir, 'critique.json') } }
    if (st.stage === 'failed') return { text: (st.substage || 'stage') + ' sent back' + (st.round != null ? ', round ' + st.round : ''), source: src }
    if (st.shots_total) return { text: 'shots ' + (st.shots_done || 0) + ' of ' + st.shots_total + ' rendering', source: src }
    if (st.stage) return { text: 'stage: ' + st.stage + (st.substage ? ' / ' + st.substage : ''), source: src }
  }
  if (cr) { const t = crText(); if (t) return { text: t, source: join(dir, 'critique.json') } }
  if (sb?.shots?.length) return { text: 'storyboard: ' + sb.shots.length + ' shots', source: join(dir, 'storyboard.json') }
  const k = d.keenable; if (k?.calls) return { text: k.calls + ' Keenable calls' + (k.seconds ? ', ' + Math.round(k.seconds) + ' s' : ''), source: join(dir, 'dossier.json') + '#keenable' }
  return null
}

function statusOf(slug: string, film: boolean): Biz['status'] {
  const dir = join(BIZ, slug)
  if (paidLive.has(slug)) return 'paid'
  if (film) return 'filmed'
  const st = readJson(join(dir, 'status.json'))
  if (st && ['blockout', 'shots', 'edit', 'critique', 'music', 'audio', 'render', 'published', 'failed', 'storyboard'].includes(st.stage) && (st.shots_total || st.stage !== 'storyboard')) return 'filming'
  if (existsSync(join(dir, 'storyboard.json')) || existsSync(join(dir, 'plan'))) return 'planned'
  return 'researched'
}
type Biz = { slug: string; name: string; city: CityId; lat: number; lon: number; segment: string; url: string; image: string | null; foundAt: string; status: 'found' | 'researched' | 'planned' | 'filming' | 'filmed' | 'paid'; working: string | null; ownAds: { running: number; hasVideo: boolean; source: string } | null; film: { poster: string; preview: string; seconds: number } | null }

// ---------- found time ----------
const klog = (slug: string) => { const p = join(BIZ, slug, 'keenable_log.json'); const k = readJson(p); return { p, entries: (k?.entries || []) as any[] } }
function foundAtOf(slug: string, d: any, matches: Found[]): { at: string; source: string } {
  const opts: { at: string; source: string }[] = matches.map(m => ({ at: m.at, source: m.source }))
  const k = klog(slug); const first = k.entries.map(e => e.at).filter(Boolean).sort()[0]
  if (first) opts.push({ at: first, source: k.p + ' (first Keenable call for it)' })
  if (d.created_at) opts.push({ at: d.created_at, source: join(BIZ, slug, 'dossier.json') + '#created_at' })
  if (!opts.length) opts.push({ at: iso(mtime(join(BIZ, slug, 'dossier.json'))), source: join(BIZ, slug, 'dossier.json') + ' (file mtime)' })
  return opts.sort((a, b) => a.at.localeCompare(b.at))[0]
}

// ---------- main pass ----------
const gaps: string[] = []
const bizList: Biz[] = [], extra: Record<string, any> = {}, sources: Record<string, any> = {}, dossiers: Record<string, any> = {}
const outOfArea: string[] = []
const slugs = readdirSync(BIZ).filter(s => !s.startsWith('_') && !NOT_BIZ.has(s)).sort()
const mediaJobs: Promise<any>[] = []
for (const slug of slugs) {
  const dir = join(BIZ, slug), dp = join(dir, 'dossier.json'), d = readJson(dp)
  if (!d) { if (statSync(dir).isDirectory()) gaps.push(slug + ': folder without dossier.json, skipped'); continue }
  if (d.kind !== 'smb') continue
  if (/not a real business|stand-?in/i.test(d.name || '') || /\.(example|invalid)$/.test(host(d.url) || '')) { gaps.push(slug + ': stand-in test dossier, not a real business; skipped'); continue }
  dossiers[slug] = d
  const matches = findMatches(d.url, d.name)
  const pin = pinBySlug.get(slug)
  let lat = d.lat ?? d.facts?.lat, lon = d.lon ?? d.facts?.lon, geoSrc = dp, geoPrecision = d.facts?.geo_precision ?? d.geo_precision ?? null
  if (lat == null && pin?.lat != null) { lat = pin.lat; lon = pin.lon; geoSrc = RUNS + '/hunter/us-pins.json'; geoPrecision = pin.geo_precision ?? geoPrecision }
  // a pin from the hunt lists is used only when the dossier has a street address with a number: a business known only by its city would be pinned on the city centre, which is no building
  if (lat == null) { const m = matches.find(m => m.lat != null); if (m && /\d/.test(d.facts?.address || '')) { lat = m.lat; lon = m.lon; geoSrc = m.source; geoPrecision = (geoPrecision ? geoPrecision + ', ' : '') + 'candidate pin' } else if (m) { gaps.push(slug + ': the dossier has no street address (' + (d.facts?.address || 'none') + '); the hunt list pin ' + m.lat + ', ' + m.lon + ' would be a city-level point, so it is left out of businesses.json'); continue } }
  if (lat == null || lon == null) { gaps.push(slug + ': no lat/lon in dossier, us-pins or hunt candidates; left out of businesses.json'); continue }
  const chk = GEO_CHECKED[slug]
  if (chk) { const off = km(lat, lon, chk.lat, chk.lon) * 1000; if (off > 40) { gaps.push(slug + ': dossier pin ' + lat + ', ' + lon + ' is ' + Math.round(off) + ' m from the hand-checked point; using the checked point (' + chk.source + ')'); lat = chk.lat; lon = chk.lon; geoSrc = chk.source; geoPrecision = 'street-number (hand-checked)' } }
  const city = cityOf(lat, lon)
  if (!city) { outOfArea.push(slug + ' (' + (d.city || '?') + ')'); continue }
  const foundAt = foundAtOf(slug, d, matches)
  const ar = adsOf(slug, d)
  const ownAds = ar ? { running: ar.running, hasVideo: ar.hasVideo, source: ar.source } : null
  const pf = pickFilm(slug)
  const work = workingLine(slug, d)
  const pick = pickImage(slug, d)
  const reviewsN = (d.reviews || []).length
  const rating = d.facts?.rating ?? d.rating ?? null, reviewCount = d.facts?.review_count ?? d.facts?.reviews_count ?? null
  const finished = !!pf && filmFinished(slug)
  const b: Biz = { slug, name: d.name, city, lat, lon, segment: d.segment || '', url: d.url || '', image: null, foundAt: foundAt.at, status: statusOf(slug, finished), working: work ? work.text.slice(0, 44) : null, ownAds, film: null }
  bizList.push(b)
  extra[slug] = { thumb: null, address: chk?.address ?? d.facts?.address ?? pin?.address ?? null, geoPrecision, geoSource: geoSrc, foundSource: foundAt.source, borough: pin?.borough ?? d.facts?.borough ?? d.facts?.locality ?? null, rating, reviewCount, reviewsKept: reviewsN, keenableCalls: d.keenable?.calls ?? null, segmentLabel: (d.segment || '').replace(/-/g, ' '), workingSource: work?.source ?? null, imageSource: pick?.source ?? null, imageKind: pick?.kind ?? null, filmSource: pf?.file ?? null, filmDraft: !!pf && !finished, draftPreview: null, draftPoster: null, ads: ar ? { videoAds: ar.videoAds, videoBasis: ar.videoBasis, readAt: ar.readAt, evidence: ar.evidence } : null, geoChecked: chk ? chk.source : null, creemTestPaidAt: paidTest.get(slug) ?? null, statusNote: paidTest.has(slug) && !paidLive.has(slug) ? 'CREEM checkout paid in test mode only' : null }
  if (!pick) gaps.push(slug + ': no product/place/people photo in dossier.images; image null')
  mediaJobs.push((async () => {
    if (pick) { const r = await makeImage(pick.file, slug); b.image = r.image; extra[slug].thumb = r.thumb }
    if (pf) {
      const secs = probeSeconds(pf.file)
      if (secs && await makeFilm(pf.file, slug, secs, pf.poster)) {
        const f = { poster: 'media/city/film/' + slug + '.jpg', preview: 'media/city/film/' + slug + '.mp4', seconds: secs }
        // a draft cut still being edited is not our finished film: it goes to the screens as a shot, not into Biz.film
        if (finished) b.film = f; else { extra[slug].draftPreview = f.preview; extra[slug].draftPoster = f.poster; extra[slug].draftSeconds = secs }
      }
    }
  })())
}
if (outOfArea.includes('glasshousehelsinki (Helsinki)')) gaps.push('glasshousehelsinki: dossier says Helsinki but its address (Kuningattarenkatu 13 D, 07900) and pin (60.457, 26.227) are in Loviisa, so it is left out')
if (outOfArea.length) gaps.push('outside Helsinki/New York/Boston areas, left out of businesses.json (still counted in day totals): ' + outOfArea.join(', '))
// first write before media only when there is no file yet; on a rerun the old file stays until the new one is complete (pictures never blink out)
if (!existsSync(join(OUT, 'businesses.json'))) writeOut('businesses.json', bizList)
await Promise.all(mediaJobs)
writeOut('businesses.json', bizList)
writeOut('extra.json', extra)

// ---------- screens ----------
const cut = (t: string, n = 110) => { t = (t || '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' }
const FEATURE: Record<string, string> = { '/v1/search': 'search', '/v1/fetch': 'fetch', '/v1/time-machine/versions': 'time-machine versions', '/v1/time-machine/fetch': 'time-machine fetch', '/v1/time-machine/search': 'time-machine search' }
const screens: Record<string, any[]> = {}
const smallJobs: Promise<any>[] = []
for (const b of bizList) {
  const slug = b.slug, dir = join(BIZ, slug), d = dossiers[slug], dp = join(dir, 'dossier.json'), items: any[] = []
  const evAt = new Map<string, string>((d.evidence || []).map((e: any) => [e.id, e.fetched_at]))
  // reviews: verbatim quotes kept in the dossier
  const revs = (d.reviews || []).filter((r: any) => r.quote && r.verified_verbatim !== false && r.ad_safe !== false && r.sentiment !== 'negative')
  for (const r of revs.slice(0, 2)) items.push({ kind: 'review', at: evAt.get(r.evidence_id) || d.created_at, source: r.source_url || dp, quote: cut(r.quote), author: r.author ?? null, rating: r.rating ?? null, site: r.source ?? host(r.source_url) })
  // keenable: one search query and one page read
  const k = klog(slug)
  const srch = k.entries.find(e => e.ok && e.endpoint === '/v1/search'), fetch = k.entries.find(e => e.ok && e.endpoint === '/v1/fetch')
  for (const e of [srch, fetch].filter(Boolean)) items.push({ kind: 'keenable', at: e.at, source: k.p, feature: FEATURE[e.endpoint] || e.endpoint, ...(e.endpoint.includes('search') ? { query: e.arg } : { url: e.arg }), calls: d.keenable?.calls ?? k.entries.length })
  // storyboard
  const sbp = join(dir, 'storyboard.json'), sb = readJson(sbp)
  if (sb?.shots?.length) {
    const titles = new Map<string, string>((readJson(join(dir, 'status.json'))?.shots || []).map((x: any) => [x.id, x.title]))
    const shots = sb.shots.map((x: any) => ({ id: x.id, title: titles.get(x.id) ?? null, role: x.role ?? null, dur: x.dur ?? null, type: x.type ?? null, image: null as string | null, imageSource: x.source_image ? join(dir, x.source_image) : null }))
    let n = 0
    for (const sh of shots) {
      if (!sh.imageSource || !existsSync(sh.imageSource) || n >= 3) continue
      n++; const out = MEDIA + '/sb/' + slug + '-' + n + '.jpg', rel = 'media/city/sb/' + slug + '-' + n + '.jpg', src = sh.imageSource
      if (NO_MEDIA) { sh.image = existsSync(out) ? rel : null; continue }
      smallJobs.push((async () => { if (fresh(out, src) || await ff(['-i', src, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '4'], out)) sh.image = rel })())
    }
    items.push({ kind: 'storyboard', at: iso(mtime(sbp)), source: sbp, concept: sb.concept ? cut(sb.concept) : null, seconds: sb.duration_s ?? null, aspect: sb.aspect ?? null, shots })
  }
  // shot: one rendered clip from shots/
  const shotDir = join(dir, 'shots')
  if (existsSync(shotDir)) {
    const clips = readdirSync(shotDir).filter(f => /^s\d+\.mp4$/.test(f) || /\.i2v-(ltx|wan)\.mp4$/.test(f)).sort((a, b) => (/ltx/.test(b) ? 1 : 0) - (/ltx/.test(a) ? 1 : 0) || a.localeCompare(b))
    const f = clips[0]
    if (f) {
      const src = join(shotDir, f), out = MEDIA + '/shot/' + slug + '.mp4', rel = 'media/city/shot/' + slug + '.mp4'
      const item: any = { kind: 'shot', at: iso(mtime(src)), source: src, shot: f.replace(/\.mp4$/, ''), clip: null }
      items.push(item)
      if (NO_MEDIA) item.clip = existsSync(out) ? rel : null
      else smallJobs.push((async () => { if (fresh(out, src) || await ff(['-i', src, '-t', '3', '-an', '-vf', 'scale=-2:240', '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '28', '-movflags', '+faststart'], out)) item.clip = rel })())
    }
  }
  if (extra[slug].draftPreview) items.push({ kind: 'shot', at: iso(mtime(extra[slug].filmSource)), source: extra[slug].filmSource, shot: 'draft cut, still in edit', clip: extra[slug].draftPreview, poster: extra[slug].draftPoster })
  // critique
  const cp = join(dir, 'critique.json'), cr = readJson(cp)
  if (cr?.scores) items.push({ kind: 'critique', at: iso(mtime(cp)), source: cp, score: cr.score ?? null, scores: cr.scores, ship: cr.ship ?? null, note: cr.fixes?.[0]?.issue ? cut(cr.fixes[0].issue) : (cr.fail_reasons?.[0] ?? null) })
  // film
  if (b.film) {
    const dn = done.filter(x => x.slug === slug).map(x => x.at).sort()[0]
    items.push({ kind: 'film', at: dn || iso(mtime(extra[slug].filmSource)), source: dn ? RUNS + '/films/done.jsonl' : extra[slug].filmSource, preview: b.film.preview, poster: b.film.poster, seconds: b.film.seconds })
  }
  // keep at most 6: drop the second review, then the second keenable item, when over
  const pruned = items.filter(Boolean)
  while (pruned.length > 6) { const i = pruned.map(x => x.kind).lastIndexOf(pruned.filter(x => x.kind === 'review').length > 1 ? 'review' : 'keenable'); if (i < 0) break; pruned.splice(i, 1) }
  screens[slug] = pruned.filter(x => x.at).sort((a, b) => a.at.localeCompare(b.at))
}
await Promise.all(smallJobs)
writeOut('screens.json', screens)

// ---------- day ----------
const CITY_NAMES: [RegExp, CityId][] = [[/helsinki|espoo|vantaa|kauniainen|helsingfors/i, 'helsinki'], [/new york|brooklyn|queens|astoria|bronx|manhattan|staten/i, 'new-york'], [/boston|cambridge|somerville|brookline|dorchester|charlestown|roxbury|jamaica plain|roslindale/i, 'boston']]
const cityFromName = (s?: string) => { for (const [re, c] of CITY_NAMES) if (s && re.test(s)) return c; return null }
const events: any[] = []
const cityOfSlug = (slug: string): CityId | null => { const b = bizList.find(x => x.slug === slug); if (b) return b.city; const d = dossiers[slug]; if (!d) return null; const la = d.lat ?? d.facts?.lat, lo = d.lon ?? d.facts?.lon; return la != null ? cityOf(la, lo) : cityFromName(d.city) }
// found: each distinct business in the hunt outputs plus every dossier, at its first time
const firstSeen = new Map<string, { t: string; city: CityId | null; slug?: string }>()
const bizKey = (url?: string, name?: string) => host(url) || nkey(name)
for (const f of allFound) {
  const key = bizKey(f.url, f.name); if (!key) continue
  const c = f.lat != null ? cityOf(f.lat, f.lon!) : cityFromName(f.city)
  const prev = firstSeen.get(key); if (!prev || f.at < prev.t) firstSeen.set(key, { t: f.at, city: prev?.city || c })
}
for (const c of usRows) { const key = bizKey(c.url, c.name); if (key && !firstSeen.has(key)) firstSeen.set(key, { t: '', city: c.lat != null ? cityOf(c.lat, c.lon) : cityFromName(c.city) }) }
const smbSlugs = Object.keys(dossiers)
for (const slug of smbSlugs) {
  const d = dossiers[slug], key = bizKey(d.url, d.name); if (!key) continue
  const b = bizList.find(x => x.slug === slug)
  const fa = b ? { at: b.foundAt } : foundAtOf(slug, d, findMatches(d.url, d.name))
  const prev = firstSeen.get(key)
  const city = b ? b.city : cityOfSlug(slug)
  if (!prev || !prev.t || fa.at < prev.t) firstSeen.set(key, { t: fa.at, city: city ?? prev?.city ?? null, slug })
  else prev.slug = slug
}
let foundNoTime = 0
for (const [, v] of firstSeen) { if (v.t) events.push({ t: v.t, kind: 'found', ...(v.slug ? { slug: v.slug } : {}), ...(v.city ? { city: v.city } : {}) }); else foundNoTime++ }
// researched, film, paid
let filmsTotal = 0
const perInit = () => ({ found: 0, researched: 0, runsAds: 0, videoAds: 0, films: 0, adsChecked: 0, pinned: { researched: 0, runsAds: 0, videoAds: 0 }, unpinned: 0 })
const per: Record<CityId, any> = { helsinki: perInit(), 'new-york': perInit(), boston: perInit() }
let runsAds = 0, videoAds = 0, adsRead = 0
const outside = { researched: 0, runsAds: 0, videoAds: 0 }
const adRows: { slug: string; name: string; city: string; pinned: boolean; running: number; video: boolean; basis: string | null; ads: string[]; source: string }[] = []
const pinnedSet = new Set(bizList.map(b => b.slug))
for (const slug of smbSlugs) {
  const d = dossiers[slug], c = cityOfSlug(slug)
  events.push({ t: d.created_at || iso(mtime(join(BIZ, slug, 'dossier.json'))), kind: 'researched', slug, ...(c ? { city: c } : {}) })
  const pinned = pinnedSet.has(slug), bucket = c ? per[c] : outside
  bucket.researched++
  if (c) { if (pinned) per[c].pinned.researched++; else per[c].unpinned++ }
  const ar = adsOf(slug, d)
  if (ar) {
    adsRead++; if (c) per[c].adsChecked++
    if (ar.running > 0) { runsAds++; bucket.runsAds++; if (c && pinned) per[c].pinned.runsAds++ }
    if (ar.hasVideo) { videoAds++; bucket.videoAds++; if (c && pinned) per[c].pinned.videoAds++ }
    if (ar.running > 0) adRows.push({ slug, name: d.name, city: c ?? 'outside (' + (d.city || '?') + ')', pinned, running: ar.running, video: ar.hasVideo, basis: ar.videoBasis, ads: ar.videoAds, source: ar.source })
  }
  const pf = pickFilm(slug)
  if (pf && filmFinished(slug)) {
    filmsTotal++; if (c) per[c].films++
    const dn = done.filter(x => x.slug === slug).map(x => x.at).sort()[0]
    const t = dn || iso(Math.min(...[join(BIZ, slug, 'final.mp4'), join(BIZ, slug, 'studio/out/final.mp4'), pf.file].filter(existsSync).map(mtime)))
    events.push({ t, kind: 'film', slug, ...(c ? { city: c } : {}) })
  }
}
for (const [slug, t] of paidLive) events.push({ t, kind: 'paid', slug, ...(cityOfSlug(slug) ? { city: cityOfSlug(slug) } : {}) })
for (const [, v] of firstSeen) if (v.city && v.t) per[v.city].found++
// the pins must say exactly what the totals say
for (const b of bizList) { const ar = adsOf(b.slug, dossiers[b.slug]); if (!!ar !== !!b.ownAds || (ar && b.ownAds && (ar.running !== b.ownAds.running || ar.hasVideo !== b.ownAds.hasVideo))) throw new Error('ownAds of pin ' + b.slug + ' differs from the totals definition') }
const unpinnedSlugs = smbSlugs.filter(x => !pinnedSet.has(x))
const adsTotals = {
  researched: smbSlugs.length, adsChecked: adsRead, runsAds, videoAds,
  pinned: { researched: bizList.length, runsAds: bizList.filter(b => (b.ownAds?.running ?? 0) > 0).length, videoAds: bizList.filter(b => b.ownAds?.hasVideo).length },
  unpinned: unpinnedSlugs.length,
  unpinnedRunsAds: adRows.filter(r => !r.pinned).map(r => r.slug),
  outsideCities: outside,
  runsAdsSlugs: adRows.map(r => r.slug),
  videoSlugs: adRows.filter(r => r.video).map(r => r.slug),
  videoAdLinks: Object.fromEntries(adRows.filter(r => r.video).map(r => [r.slug, r.ads.length ? r.ads.slice(0, 3) : [r.source]])),
  notes: adsNotes.filter((x, i, a) => a.indexOf(x) === i),
  source: 'RUNS/biz/<slug>/dossier.json own_ads of every real smb dossier (pinned or not; stand-ins, _folders and kind tech left out). The hunter read the Meta Ad Library today through Keenable fetch (active ads only; country FI for Finnish, US for US businesses) and kept only the ads that are the business\'s own (landing on its own domain, or from a page with exactly its name). researched = dossiers; adsChecked = dossiers whose Ad Library read worked; runsAds = own active ads > 0; videoAds = at least one of those own active ads is a video ad (kept in own_ads.ads with format video and its Ad Library id, or counted in the evidence line of that read). Image and carousel ads, competitor ads and our own films never count. perCity counts every researched business of that city (by pin, else by the city named in the dossier); perCity.pinned counts only the pins in businesses.json; outsideCities = researched outside Helsinki / New York / Boston.',
  countedAt: new Date().toISOString(),
}
// pages: every successful Keenable page fetch (live page or Time Machine snapshot), from the call logs
const PAGE = new Set(['/v1/fetch', '/v1/time-machine/fetch'])
let pages = 0, calls = 0
const scoutLog = RUNS + '/scout/keenable_log.jsonl'
for (const e of readJsonl(scoutLog)) { calls++; if (e.ok && PAGE.has(e.endpoint)) { pages++; events.push({ t: e.at, kind: 'page' }) } }
let bizLogs = 0
for (const slug of readdirSync(BIZ).filter(s => !s.startsWith('_'))) {
  const k = klog(slug); if (!k.entries.length) continue; bizLogs++
  const c = cityOfSlug(slug)
  for (const e of k.entries) { calls++; if (e.ok && PAGE.has(e.endpoint)) { pages++; events.push({ t: e.at, kind: 'page', slug, ...(c ? { city: c } : {}) }) } }
}
const huntCalls = hunts.reduce((a, h) => a + h.calls, 0)
calls += huntCalls
events.sort((a, b) => a.t.localeCompare(b.t))
const firstHuntAt = [...hunts.map(h => h.at), ...allFound.map(f => f.at)].sort()[0] || null
const day = {
  generatedAt: new Date().toISOString(),
  firstHuntAt,
  sauna: null,
  totals: { found: events.filter(e => e.kind === 'found').length, foundNoTime, researched: smbSlugs.length, pagesRead: pages, keenableCalls: calls, films: filmsTotal, runsAds, videoAds, adsChecked: adsRead, paid: paidLive.size, ads: adsTotals, perCity: per },
  events,
  sources: {
    firstHuntAt: 'earliest "at" of RUNS/hunter/hunts/*.json and RUNS/hunter/candidates.jsonl',
    found: 'distinct businesses (by web host, else name) in RUNS/hunter/hunts/*.json candidates, RUNS/hunter/candidates.jsonl, RUNS/hunter/us.jsonl, plus every smb dossier in RUNS/biz; event time = first hunt file or candidates.jsonl time, else the first Keenable call for it (RUNS/biz/<slug>/keenable_log.json), else dossier created_at. us.jsonl rows have no time and count without an event unless a dossier gives one.',
    researched: 'RUNS/biz/<slug>/dossier.json with kind smb (folders starting with _ and kind tech skipped), event at created_at; includes businesses outside the three cities (perCity counts only those inside)',
    pagesRead: 'successful /v1/fetch and /v1/time-machine/fetch calls (a live page or an archived snapshot read) in RUNS/scout/keenable_log.jsonl and RUNS/biz/*/keenable_log.json; searches and version lists are not counted as pages. Hunt files only carry per-hunt totals without per-call times, so their fetches are not in pagesRead.',
    keenableCalls: 'all entries of RUNS/scout/keenable_log.jsonl (' + readJsonl(scoutLog).length + ') + RUNS/biz/*/keenable_log.json (' + bizLogs + ' logs) + keenable.calls of RUNS/hunter/hunts/*.json (' + huntCalls + ')',
    films: 'smb businesses with final.mp4 or final-16x9.mp4 in RUNS/biz/<slug>/ or studio/out/ (or the path in RUNS/films/done.jsonl); event at the first done.jsonl "at", else the file mtime',
    runsAds: 'see totals.ads.source; same number as totals.ads.runsAds',
    videoAds: 'see totals.ads.source; same number as totals.ads.videoAds; the businesses are listed in totals.ads.videoSlugs with links to the ads',
    events: 'the counters replay these: the number of events of kind found = totals.found, film = totals.films, page = totals.pagesRead, researched = totals.researched (checked by tools/city/snapshot.ts on every run, which fails if they differ). totals.foundNoTime = businesses in RUNS/hunter/us.jsonl with no time and no dossier: they have no event and are not in totals.found.',
    paid: 'RUNS/creem/events/*.json checkout.completed with order.status paid and mode not test; all ' + paidTest.size + ' paid checkouts found so far are CREEM test mode, so none counts',
  },
  gaps,
}
// the replayed counters must end on the totals
for (const [kind, total] of [['found', day.totals.found], ['film', day.totals.films], ['page', day.totals.pagesRead], ['researched', day.totals.researched]] as [string, number][]) { const n = events.filter(e => e.kind === kind).length; if (n !== total) throw new Error('day.json: ' + n + ' events of kind ' + kind + ' but total ' + total) }
if (events.some(e => !e.t || isNaN(Date.parse(e.t)))) throw new Error('day.json: an event without a valid time')
// pins that cannot be right: far from the centre, shared points, coarse precision
const suspects: string[] = []
const byPoint = new Map<string, string[]>()
for (const b of bizList) { const k = b.lat.toFixed(4) + ',' + b.lon.toFixed(4); byPoint.set(k, [...(byPoint.get(k) || []), b.slug]) }
for (const [k, v] of byPoint) if (v.length > 1) suspects.push('same point ' + k + ': ' + v.join(', '))
for (const b of bizList) { const [la, lo] = CENTRES[b.city]; const dist = km(b.lat, b.lon, la, lo); if (dist > 20) suspects.push(b.slug + ': ' + Math.round(dist) + ' km from the centre of ' + b.city + ' (' + (extra[b.slug].address || 'no address') + ')'); const gp = extra[b.slug].geoPrecision; if (gp && !/street-number/.test(gp)) suspects.push(b.slug + ': pin precision "' + gp + '" (' + (extra[b.slug].address || 'no address') + ')') }
;(day as any).pinSuspects = suspects
writeOut('day.json', day)
console.log('businesses', bizList.length, Object.fromEntries((['helsinki', 'new-york', 'boston'] as CityId[]).map(c => [c, bizList.filter(b => b.city === c).length])), 'image', bizList.filter(b => b.image).length, 'film', bizList.filter(b => b.film).length, 'ownAds', bizList.filter(b => b.ownAds).length)
console.log('totals', JSON.stringify({ ...day.totals, ads: undefined, perCity: undefined }))
console.log('\nADS (Meta Ad Library, own active ads)   researched  checked  runsAds  videoAds   pins: researched runsAds videoAds  unpinned')
for (const c of ['helsinki', 'new-york', 'boston'] as CityId[]) console.log('  ' + c.padEnd(36), String(per[c].researched).padStart(10), String(per[c].adsChecked).padStart(8), String(per[c].runsAds).padStart(8), String(per[c].videoAds).padStart(9), String(per[c].pinned.researched).padStart(17), String(per[c].pinned.runsAds).padStart(7), String(per[c].pinned.videoAds).padStart(8), String(per[c].unpinned).padStart(9))
console.log('  ' + 'outside the three cities'.padEnd(36), String(outside.researched).padStart(10), ''.padStart(8), String(outside.runsAds).padStart(8), String(outside.videoAds).padStart(9))
console.log('  ' + 'TOTAL'.padEnd(36), String(adsTotals.researched).padStart(10), String(adsTotals.adsChecked).padStart(8), String(adsTotals.runsAds).padStart(8), String(adsTotals.videoAds).padStart(9), String(adsTotals.pinned.researched).padStart(17), String(adsTotals.pinned.runsAds).padStart(7), String(adsTotals.pinned.videoAds).padStart(8), String(adsTotals.unpinned).padStart(9))
console.log('\nVIDEO AD (check by eye):')
for (const r of adRows.filter(r => r.video)) console.log('  ' + r.slug.padEnd(26), r.city.padEnd(10), (r.pinned ? 'pin' : 'no pin').padEnd(7), String(r.running).padStart(3) + ' ads  ', r.basis, r.ads[0] || r.source)
console.log('\nRUNS ADS, NO VIDEO:', adRows.filter(r => !r.video).map(r => r.slug + ' (' + r.running + (r.pinned ? '' : ', no pin') + ')').join(', '))
if (adsTotals.notes.length) console.log('\nADS NOTES:\n  ' + adsTotals.notes.join('\n  '))
if (suspects.length) console.log('\nPIN SUSPECTS:\n  ' + suspects.join('\n  '))
console.log('\nevents', JSON.stringify(events.reduce((a: any, e) => (a[e.kind] = (a[e.kind] || 0) + 1, a), {})), 'foundNoTime', foundNoTime)
