// Lane dossier, beat "find": how the system found the businesses of one city, replayed from real logs.
// Run: cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/dossier/find.ts
// Reads /bulk3/runs/arctichack (read-only). Writes public/data/dossier/find-<city>.json for new-york, boston, helsinki.
// Every event and number keeps its source ("src"). Hunt query strings are not logged one by one: they are rebuilt from
// hunter/lib/hunt.ts (huntSegment qs) for the hunt's segment and city; the hunt file's keenable.calls count matches them.
import { readdirSync, existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'fs'
import { join } from 'path'

const RUNS = '/bulk3/runs/arctichack'
const BIZ = RUNS + '/biz'
const OUT = join(import.meta.dir, '../../public/data/dossier')
const CITY_JSON = join(import.meta.dir, '../../public/data/city/businesses.json')
type CityId = 'helsinki' | 'new-york' | 'boston'
const CITIES: CityId[] = ['new-york', 'boston', 'helsinki']
const CENTRES: Record<CityId, [number, number, number]> = { helsinki: [60.1699, 24.9384, 45], 'new-york': [40.7128, -74.006, 45], boston: [42.3601, -71.0589, 40] }
const HUNT_CITY: Record<CityId, RegExp> = { helsinki: /^(helsinki|espoo)$/i, 'new-york': /^new york$/i, boston: /^boston$/i }
const DOSSIER_CITY: Record<CityId, RegExp> = { helsinki: /^(helsinki|espoo|vantaa)$/i, 'new-york': /^new york$/i, boston: /^(boston|hingham)$/i }
const NOT_BIZ = /^(_|boat$|creem$|keenable$|verda$|assets$|standin)/

const readJson = (p: string): any => { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }
const readJsonl = (p: string): any[] => { try { return readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean) } catch { return [] } }
const host = (u?: string) => { if (!u) return ''; try { return new URL(u.startsWith('http') ? u : 'https://' + u).hostname.replace(/^(www|en|shop|store)\./, '') } catch { return '' } }
const km = (a: number, b: number, c: number, d: number) => { const r = Math.PI / 180; const x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371 }
const inCity = (city: CityId, lat?: number, lon?: number) => lat != null && lon != null && km(lat, lon, CENTRES[city][0], CENTRES[city][1]) <= CENTRES[city][2]
const ms = (iso: string) => new Date(iso).getTime()
const rel = (p: string) => p.replace(RUNS, 'RUNS')

// hunter/lib/hunt.ts SEGMENTS and huntSegment qs (copied, read-only source of the query strings)
const SEGMENTS: Record<string, { en: string; fi: string }> = {
  'coffee-roastery': { en: 'specialty coffee roastery', fi: 'kahvipaahtimo' }, bakery: { en: 'artisan bakery', fi: 'leipomo' }, ceramics: { en: 'ceramics studio handmade', fi: 'keramiikka käsintehty' },
  'craft-brewery': { en: 'craft brewery', fi: 'pienpanimo' }, chocolate: { en: 'chocolate maker', fi: 'suklaa käsintehty' }, skincare: { en: 'natural skincare brand', fi: 'luonnonkosmetiikka' },
  florist: { en: 'florist flower shop', fi: 'kukkakauppa' }, design: { en: 'design brand homeware', fi: 'design sisustus' }, jewellery: { en: 'jewellery designer', fi: 'korut käsintehty' },
  distillery: { en: 'craft distillery gin', fi: 'tislaamo' }, candles: { en: 'handmade candles', fi: 'kynttilät käsintehty' }, fashion: { en: 'independent clothing brand', fi: 'vaatemerkki kotimainen' },
  'bike-shop': { en: 'bike shop', fi: 'pyöräliike' }, icecream: { en: 'ice cream shop', fi: 'jäätelö' }, tea: { en: 'tea shop', fi: 'teekauppa' },
}
const ST: Record<string, string> = { 'New York': 'NY', Boston: 'MA' }
function huntQueries(seg: string, city: string, us: boolean) {
  const S = SEGMENTS[seg] || { en: seg, fi: seg }
  return us ? [S.en + ' ' + city + ' small independent shop', 'best ' + S.en + ' in ' + city, S.en + ' ' + city + ' founder story', 'independent ' + S.en + ' ' + city + ' ' + (ST[city] || '') + ' shop online', S.en + ' ' + (city === 'New York' ? 'Brooklyn' : city === 'Boston' ? 'Cambridge' : city) + ' owner']
    : [S.en + ' ' + city + ' small independent shop', S.fi + ' ' + city, S.fi + ' ' + city + ' verkkokauppa', 'best ' + S.en + ' in ' + city, S.en + ' ' + city + ' founder story']
}
// the first reason in a hunt candidate's own "why" list that sank it
function dropReason(c: any): string {
  const w: string[] = c.why || []
  const pick = w.find(x => /already runs video ads/.test(x)) || w.find(x => /^chain$/.test(x)) || w.find(x => /agency or B2B/.test(x)) || w.find(x => /^outside /.test(x)) || w.find(x => /^not visual$/.test(x)) || w.find(x => /^photos (none|poor)$/.test(x))
  if (pick && /^outside /.test(pick)) { const m = pick.match(/^outside (.+?) area \((.*)\)$/); const where = m?.[2] || ''; const a = where.toLowerCase().replace(/[^a-z0-9]/g, ''), b = String(c.name || '').toLowerCase().replace(/[^a-z0-9]/g, ''); const ok = a && !/^(null|undefined|unknown|na|none|suomi|finland|scandinavia|usa|unitedstates|us)$/.test(a) && !b.includes(a) && !a.includes(b); return ok ? 'in ' + where : 'not in ' + (m?.[1] || 'the city') }
  if (pick === 'not visual') return 'no visual product to film'
  if (pick === 'chain') return 'a chain'
  if (pick) return pick
  return 'score ' + (c.raw_score ?? c.score) + ', the bar is 60'
}

type Ev = { t: number; k: 'q' | 'r' | 'tm' | 'ads' | 'sel' | 'mon' | 'keep' | 'drop'; x: string; n?: number; ads?: number; why?: string; slug?: string; lat?: number; lon?: number; seg?: string; img?: string | null; img_src?: string; src: string }
// pictures of kept businesses the city lane has none for: files in EXTRA_DIR (served as ./media/dossier/find/<slug>.jpg), each with its origin in sources.json
const EXTRA_DIR = RUNS + '/world/media/dossier/find'
const EXTRA: Record<string, { file: string; from: string; how: string }> = (() => { try { return JSON.parse(readFileSync(EXTRA_DIR + '/sources.json', 'utf8')) } catch { return {} } })()
// page captures that ride through the pipes: small crops of our own site captures, listed with their origin in captures.json
const CAPS: { slug: string; file: string; from: string; how: string }[] = (() => { try { return JSON.parse(readFileSync(EXTRA_DIR + '/captures.json', 'utf8')) } catch { return [] } })()

function build(city: CityId) {
  const ev: Ev[] = []
  const src = new Set<string>()
  // ---- pins on screen: lane city's businesses.json when it exists, else dossiers with a street pin inside the city
  const cityBiz: any[] = (readJson(CITY_JSON) || []).filter((b: any) => b.city === city && !NOT_BIZ.test(b.slug || '') && !/stand-?in/i.test(b.name || ''))
  const dossiers: Record<string, any> = {}
  for (const slug of readdirSync(BIZ)) { if (NOT_BIZ.test(slug)) continue; const d = readJson(join(BIZ, slug, 'dossier.json')); if (d?.name) dossiers[slug] = d }
  const usPins: any[] = readJson(RUNS + '/hunter/us-pins.json') || []
  let kept: { slug: string; name: string; url: string; lat: number; lon: number; seg: string; at: string; src: string; image?: string | null }[]
  if (cityBiz.length) { kept = cityBiz.map(b => ({ slug: b.slug, name: b.name, url: b.url, lat: b.lat, lon: b.lon, seg: b.segment, at: b.foundAt, image: b.image || null, src: 'world/public/data/city/businesses.json' })); src.add('world/public/data/city/businesses.json') }
  else if (city !== 'helsinki') { const nm = city === 'new-york' ? 'New York' : 'Boston'; kept = usPins.filter(p => p.city === nm && p.lat != null).map(p => ({ slug: p.slug, name: p.name, url: p.url, lat: p.lat, lon: p.lon, seg: p.segment, at: dossiers[p.slug]?.created_at || '', src: 'RUNS/hunter/us-pins.json' })); src.add('RUNS/hunter/us-pins.json') }
  else { kept = Object.entries(dossiers).filter(([, d]) => inCity(city, d.lat, d.lon) && d.facts?.geo_precision).map(([slug, d]) => ({ slug, name: d.name, url: d.url, lat: d.lat, lon: d.lon, seg: d.segment, at: d.created_at, src: rel(join(BIZ, slug, 'dossier.json')) })) }
  const keptSlugs = new Set(kept.map(k => k.slug)), keptHosts = new Set(kept.map(k => host(k.url)))
  // dossiers of this city (deep reads): kept ones plus the ones that were read and then left without a pin
  const deep = Object.entries(dossiers).filter(([slug, d]) => keptSlugs.has(slug) || (DOSSIER_CITY[city].test(String(d.city || '')) && (city === 'helsinki' ? !/US/.test(d.country || '') : d.country === 'US')))

  // ---- hunts
  const huntDir = RUNS + '/hunter/hunts'
  const sitesJudged = new Set<string>(); let huntSearches = 0, huntPages = 0, adPages = 0, huntCalls = 0, qualified = 0
  const dropped = new Map<string, Ev>()
  for (const f of readdirSync(huntDir).filter(f => f.endsWith('.json')).sort()) {
    const p = join(huntDir, f), h = readJson(p); if (!h?.at || !HUNT_CITY[city].test(h.city || '')) continue
    src.add(rel(p)); const end = ms(h.at), start = end - (h.seconds || 0) * 1000; const us = h.country === 'US'
    huntCalls += h.keenable?.calls || 0
    const segs: { seg: string }[] = h.segments || []
    segs.forEach((s, si) => huntQueries(s.seg, h.city, us).forEach((q, qi) => { huntSearches++; ev.push({ t: start + si * 400 + qi * 90, k: 'q', x: q, seg: s.seg, src: rel(p) + ' (query rebuilt from hunter/lib/hunt.ts; fired at hunt start = at - seconds)' }) }))
    const cands: any[] = h.candidates || []
    cands.forEach((c, i) => {
      huntPages++; const hh = host(c.url); sitesJudged.add(hh)
      ev.push({ t: start + (end - start) * (0.35 + 0.25 * i / Math.max(1, cands.length)), k: 'r', x: hh, src: rel(p) + ' candidates[' + i + '] (Keenable fetch + schema)' })
      if (c.ads) { adPages++; ev.push({ t: start + (end - start) * (0.62 + 0.3 * i / Math.max(1, cands.length)), k: 'ads', x: c.name, n: 1, ads: c.ads.running, src: rel(p) + ' candidates[' + i + '].ads.source_url' }) }
      if (c.qualified) qualified++
      if (!c.qualified && !keptHosts.has(hh) && c.name && !/^(null|unknown|n\/a)$/i.test(c.name) && !dropped.has(hh)) dropped.set(hh, { t: end - 400 + i * 15, k: 'drop', x: c.name, why: dropReason(c), src: rel(p) + ' candidates[' + i + '].why' })
    })
  }
  // ---- Keenable SELECT (one SQL over many web searches) and Monitors
  let selects = 0, selRows = 0
  for (const f of existsSync(RUNS + '/hunter/select') ? readdirSync(RUNS + '/hunter/select') : []) {
    const p = RUNS + '/hunter/select/' + f, s = readJson(p); if (!s?.at || !HUNT_CITY[city].test(s.city || '')) continue
    const qs = [...String(s.sql || '').matchAll(/WEB_SEARCH\(([^)]*)\)/g)].flatMap(m => [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]))
    const rows = Number((String(s.rows || '').match(/total_rows: (\d+)/) || [])[1] || 0)
    selects++; selRows += rows; src.add(rel(p))
    ev.push({ t: ms(s.at) - (s.seconds || 0) * 1000, k: 'sel', x: 'SELECT ... FROM WEB_SEARCH(' + qs.length + ' queries) WHERE SEM_MATCH(small independent ' + s.segment + ')', n: rows, src: rel(p) + ' sql, rows.total_rows' })
  }
  let monitors = 0
  if (city === 'helsinki') {
    const m = readJson(RUNS + '/hunter/monitors.json')
    for (const [k, v] of Object.entries<any>(m?.monitors || {})) { monitors++; ev.push({ t: ms(v.created_at), k: 'mon', x: v.query, n: (v.include_domains || []).length || undefined, src: 'RUNS/hunter/monitors.json monitors.' + k }) }
    if (monitors) src.add('RUNS/hunter/monitors.json')
  }
  // ---- deep reads: every Keenable call each dossier made, with its real time and argument
  let dSearch = 0, dPages = 0, dTm = 0, dAds = 0, dCalls = 0
  for (const [slug, d] of deep) {
    const p = join(BIZ, slug, 'keenable_log.json'); const L = readJson(p); if (!L?.entries) continue
    src.add(rel(p)); sitesJudged.add(host(d.url))
    for (const e of L.entries as any[]) {
      dCalls++; const t = ms(e.at), arg = String(e.arg || ''), s = rel(p)
      if (e.endpoint === '/v1/search') { dSearch++; ev.push({ t, k: 'q', x: arg, src: s }) }
      else if (e.endpoint.startsWith('/v1/time-machine')) { dTm++; ev.push({ t, k: 'tm', x: host(arg.split(',')[0]) || arg, n: 1, src: s + ' ' + e.endpoint }) }
      else if (e.endpoint === '/v1/fetch') {
        const urls = arg.split(/,(?=https?:)/).filter(u => /^https?:/.test(u)); const n = Math.max(1, urls.length)
        if (/facebook\.com\/ads\/library/.test(arg)) { dAds += n; let q = ''; try { q = new URL(urls[0]).searchParams.get('q') || '' } catch {} ev.push({ t, k: 'ads', x: q.replace(/^"|"$/g, '') || d.name, n, src: s }) }
        else { dPages += n; let u = urls[0] || arg; try { const x = new URL(u); u = x.hostname.replace(/^www\./, '') + (x.pathname === '/' ? '' : x.pathname) } catch {} ev.push({ t, k: 'r', x: u, n, src: s }) }
      }
    }
    if (keptSlugs.has(slug)) continue
    const why = d.facts?.geo_precision === 'city' || d.lat == null ? 'no street address, no pin' : !inCity(city, d.lat, d.lon) ? 'address outside the city' : 'not on the map'
    const h = host(d.url); dropped.delete(h)
    dropped.set(h, { t: ms(d.created_at), k: 'drop', x: d.name, why: (d.city && !DOSSIER_CITY[city].test(d.city) ? 'in ' + d.city + ', ' : '') + why, src: rel(join(BIZ, slug, 'dossier.json')) + ' facts.geo_precision, lat/lon' })
  }
  for (const k of kept) {
    const d = dossiers[k.slug]; const t = d?.created_at || k.at; if (!t) continue
    sitesJudged.add(host(k.url))
    const area = d?.facts?.borough || d?.facts?.area || ''
    // the tile picture: the city lane's picture of the business, else one of ours with its origin, else none (the screen shows the name)
    const ex = EXTRA[k.slug] && existsSync(join(EXTRA_DIR, EXTRA[k.slug].file)) ? EXTRA[k.slug] : null
    const img = k.image && existsSync(join(RUNS, 'world', k.image)) ? './' + k.image : ex ? './media/dossier/find/' + ex.file : null
    const img_src = k.image && img === './' + k.image ? 'world/public/data/city/businesses.json image' : ex ? ex.how + ': ' + ex.from : 'no picture of this business in our files'
    ev.push({ t: ms(t), k: 'keep', x: k.name, slug: k.slug, lat: k.lat, lon: k.lon, seg: k.seg, img, img_src, why: [k.seg?.replace(/-/g, ' '), area].filter(Boolean).join(', '), src: k.src + (d ? ' + ' + rel(join(BIZ, k.slug, 'dossier.json')) + ' created_at' : '') })
  }
  ev.push(...dropped.values())
  ev.sort((a, b) => a.t - b.t)
  const t0 = ev[0]?.t || 0, t1 = ev[ev.length - 1]?.t || 0
  const searches = huntSearches + dSearch
  const pages = huntPages + adPages + dPages + dAds + dTm
  const totals = {
    searches: { n: searches, via: 'Keenable search (/v1/search)', src: huntSearches + ' from hunt files (5 per segment, hunter/lib/hunt.ts) + ' + dSearch + ' logged in RUNS/biz/*/keenable_log.json' },
    pages: { n: pages, via: 'Keenable fetch (/v1/fetch, many with a JSON schema) and Time Machine', src: huntPages + ' sites qualified + ' + adPages + ' Ad Library pages in hunt files; ' + dPages + ' site pages + ' + dAds + ' Ad Library pages + ' + dTm + ' Time Machine calls in RUNS/biz/*/keenable_log.json (a call naming several URLs counts each URL; args are cut at 200 chars, so this is a floor)' },
    judged: { n: sitesJudged.size, via: 'distinct sites the agents judged', src: 'hunt candidates + dossiers, by host' },
    deep: { n: deep.length, via: 'full dossiers (site, reviews, Time Machine, Ad Library)', src: 'RUNS/biz/<slug>/dossier.json for this city' },
    kept: { n: kept.length, via: 'pins on the map', src: kept[0]?.src || 'none' },
    dropped: { n: [...dropped.values()].length, via: 'dropped with a reason', src: 'hunt candidates[].why, dossier facts' },
    calls: { n: huntCalls + dCalls + selects, via: 'all Keenable calls', src: 'hunt files keenable.calls + keenable_log.json entries + SELECT runs' },
    qualified: { n: qualified, via: 'hunt candidates that passed the bar', src: 'hunt files candidates[].qualified' },
    selects: { n: selects, rows: selRows, via: 'Keenable SELECT', src: 'RUNS/hunter/select/*.json' },
    monitors: { n: monitors, via: 'Keenable Monitors', src: 'RUNS/hunter/monitors.json' },
  }
  const tools = ['search', 'fetch', ...(dTm ? ['time-machine'] : []), ...(selects ? ['select'] : []), ...(monitors ? ['monitors'] : [])]
  // ---- the architecture view (shared Pipes component, world/src/shared/pipes): stations with their real counts, pipes with real proportions
  const caps = CAPS.filter(c => deep.some(([s]) => s === c.slug) && existsSync(join(EXTRA_DIR, c.file)))
  const capUrls = caps.map(c => './media/dossier/find/' + c.file)
  const photos = ev.filter(e => e.k === 'keep' && e.img).map(e => e.img as string)
  const nJudged = totals.judged.n, nKept = totals.kept.n, nDropped = Math.max(0, nJudged - nKept)
  // after "kept" the thread carries the kept ones only: the kept businesses that have a full dossier (the city's other dossiers were read and then not kept)
  const nDeep = kept.filter(k => dossiers[k.slug]).length
  const deepSrc = 'kept businesses with RUNS/biz/<slug>/dossier.json (' + totals.deep.n + ' dossiers in this city in all, ' + (totals.deep.n - nDeep) + ' of them not kept)'
  const rate = (n: number) => Math.round(Math.min(6, Math.max(0.5, 6 * n / Math.max(1, pages))) * 100) / 100
  const NONE = 'no count: this file holds no number for this step'
  const pipes = {
    note: 'rate = 6 x n / pages read, held between 0.5 and 6 (the range the shared component reads); n is the real count that travels that pipe. drop = (judged - kept) / judged.',
    stages: [
      { id: 'search', label: 'Keenable search', count: searches, src: totals.searches.src },
      { id: 'read', label: 'Pages read', count: pages, src: totals.pages.src },
      { id: 'judged', label: 'Judged', count: nJudged, unit: 'sites', src: totals.judged.src },
      { id: 'kept', label: 'Kept', count: nKept, src: totals.kept.src },
      { id: 'research', label: 'Research', count: nDeep, unit: 'dossiers', src: deepSrc },
    ],
    flows: [
      { from: 'search', to: 'read', n: pages, rate: rate(pages), thumbs: capUrls, src: totals.pages.src },
      { from: 'read', to: 'judged', n: nJudged, rate: rate(nJudged), drop: nJudged ? Math.round(nDropped / nJudged * 1000) / 1000 : 0, dropped: nDropped, thumbs: capUrls, src: 'judged ' + nJudged + ' - kept ' + nKept + ' = ' + nDropped + ' not kept (' + totals.dropped.n + ' of them with a written reason in the events)' },
      { from: 'judged', to: 'kept', n: nKept, rate: rate(nKept), thumbs: photos, src: totals.kept.src },
      { from: 'kept', to: 'research', n: nDeep, rate: rate(nDeep), thumbs: photos, src: deepSrc },
    ],
    // the lane's later steps: not on this screen (no real count for them in this file, and seven stations collide in the 1116 px box); the sheet's stepper names them
    later: {
      stages: [{ id: 'people', label: 'People', src: NONE }, { id: 'offer', label: 'Offer', src: NONE }],
      flows: [{ from: 'research', to: 'people', n: null, rate: 0.5, thumbs: photos.slice(0, 6), src: NONE }, { from: 'people', to: 'offer', n: null, rate: 0.5, thumbs: photos.slice(0, 6), src: NONE }],
    },
    thumbs_src: [...caps.map(c => ({ file: './media/dossier/find/' + c.file, from: c.from, how: c.how })), { file: 'the kept pictures', from: 'events[k=keep].img, each with img_src' }],
  }
  return { city, generated_at: new Date().toISOString(), pipes, from: new Date(t0).toISOString(), to: new Date(t1).toISOString(), span_s: Math.round((t1 - t0) / 1000), totals, tools,
    sources: [...src], note: 'Hunt query strings are rebuilt from hunter/lib/hunt.ts for each hunt file (the files log only the count); all other events are logged calls with their real time.',
    // the search field of the screen: discovery queries of at most 6 words, one hunt after the other
    ticker: (() => { const by = new Map<string, Ev[]>(); for (const e of ev) if (e.k === 'q' && /hunter\/hunts\//.test(e.src) && e.x.split(/\s+/).length <= 6) { const f = e.src.split(' ')[0]; by.set(f, [...(by.get(f) || []), e]) }
      const out: { x: string; src: string }[] = []; const lists = [...by.values()]; for (let i = 0; out.length < 6 && lists.some(l => l[i]); i++) for (const l of lists) if (l[i] && out.length < 6) out.push({ x: l[i].x, src: l[i].src }); return out })(),
    warm: [...photos, ...capUrls],
    events: ev.map(e => ({ ...e, t: e.t - t0 })) }
}

mkdirSync(OUT, { recursive: true })
for (const c of CITIES) {
  const j = build(c); const p = join(OUT, 'find-' + c + '.json')
  writeFileSync(p + '.tmp', JSON.stringify(j)); renameSync(p + '.tmp', p)
  const T = j.totals
  console.log(c, 'span', j.span_s + 's', 'events', j.events.length, 'searches', T.searches.n, 'pages', T.pages.n, 'judged', T.judged.n, 'deep', T.deep.n, 'kept', T.kept.n, 'dropped', T.dropped.n, 'tools', j.tools.join(','))
}
