import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
// @ts-ignore plain JS, shared with the machine's publisher (deploy/public-data.mjs)
import { derive, readAllow, writeAll } from './deploy/public-data.mjs'

const MEDIA_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public', 'media')
const MEDIA_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
}

// Serves the film mirror (tools/mirror_media.py) from disk on every request, with
// byte ranges so video can seek and loop. Vite lists public/ once at startup, so
// films mirrored while the server is running would otherwise 404 until a restart.
function localMedia(): Plugin {
  const handle = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rel = decodeURIComponent((req.url || '/').split('?')[0])
    const file = path.join(MEDIA_ROOT, rel)
    const type = MEDIA_TYPES[path.extname(file)]
    if (!type || !file.startsWith(MEDIA_ROOT + path.sep)) return next()
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.statusCode = 404
        res.end()
        return
      }
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
      let start = 0
      let end = st.size - 1
      if (m && (m[1] || m[2])) {
        if (m[1]) {
          start = Number(m[1])
          if (m[2]) end = Math.min(Number(m[2]), end)
        } else {
          start = Math.max(0, st.size - Number(m[2]))
        }
        if (start > end || start >= st.size) {
          res.writeHead(416, { 'content-range': `bytes */${st.size}` })
          res.end()
          return
        }
        res.statusCode = 206
        res.setHeader('content-range', `bytes ${start}-${end}/${st.size}`)
      }
      res.setHeader('content-type', type)
      res.setHeader('accept-ranges', 'bytes')
      res.setHeader('content-length', end - start + 1)
      res.setHeader('cache-control', type === 'application/json' ? 'no-store' : 'public, max-age=3600')
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      fs.createReadStream(file, { start, end }).pipe(res)
    })
  }
  return {
    name: 'tomorrow-studio-local-media',
    configureServer(server) {
      server.middlewares.use('/media', handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/media', handle)
    },
  }
}

// GET /data/record/<slug>.json: one business's whole record, so a page about one business (/on/<slug>, /s/<slug>, the console at
// /v/<slug>#changes) can open without the snapshot. Not /data/biz/<slug>.json: that address is the owner page's own short record
// (publicData below: name, language, bought or not, and nothing else), which the Matinee page at /v/<slug> reads.
// One business's record, so such a page can open without
// downloading the whole snapshot (3.4 MB for 1,000+ businesses on 4 Dec). Answers { biz, media }:
// the record, and that business's files in the film mirror's manifest (what /media/manifest.json would
// list for it), so the page plays from /media at once without the 170 KB manifest either.
//
// Where the record comes from, freshest first: /data/site/biz/<slug>.json, which the online copy's
// publisher (pipeline/night-publish-apply.mjs) writes for every film it pushes, taken only when that
// film is on the volume (the publisher's own rule for the snapshot); else the snapshot (dist/ first
// under `vite preview`, public/ first under the dev server). Parsed files are kept in memory and read
// again when their mtime changes, so a push is seen on the next request.
const FRONTEND_DIR = path.dirname(fileURLToPath(import.meta.url))
const SITE_BIZ = process.env.TS_SITE_BIZ || '/data/site/biz'
const BIZ_SLUG = /^[a-z0-9][a-z0-9_-]{0,80}$/i

type Parsed<T> = { mtimeMs: number; size: number; value: Promise<T | null> }
const parsedFiles = new Map<string, Parsed<unknown>>()

/** A JSON file read through `pick`, cached until the file changes. Null when it is missing or unreadable. */
async function cachedJson<T>(file: string, pick: (raw: unknown) => T): Promise<T | null> {
  let st: fs.Stats
  try {
    st = await fs.promises.stat(file)
  } catch {
    parsedFiles.delete(file)
    return null
  }
  const hit = parsedFiles.get(file) as Parsed<T> | undefined
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value
  const value = fs.promises
    .readFile(file, 'utf8')
    .then((text) => pick(JSON.parse(text)))
    .catch(() => {
      parsedFiles.delete(file)
      return null
    })
  parsedFiles.set(file, { mtimeMs: st.mtimeMs, size: st.size, value })
  return value
}

type BizRecord = { slug: string; paid?: unknown; [k: string]: unknown }

const snapshotIndex = (file: string) =>
  cachedJson(file, (raw) => {
    const list = (raw as { biz?: BizRecord[] })?.biz
    const map = new Map<string, BizRecord>()
    if (Array.isArray(list)) for (const b of list) if (b && typeof b.slug === 'string') map.set(b.slug, b)
    return map
  })

const manifestIndex = () =>
  cachedJson(path.join(MEDIA_ROOT, 'manifest.json'), (raw) => {
    const map = new Map<string, string[]>()
    if (Array.isArray(raw))
      for (const entry of raw) {
        if (typeof entry !== 'string') continue
        const cut = entry.indexOf('/')
        if (cut <= 0) continue
        const slug = entry.slice(0, cut)
        if (!map.has(slug)) map.set(slug, [])
        map.get(slug)!.push(entry.slice(cut + 1))
      }
    return map
  })

async function findBiz(slug: string, preview: boolean): Promise<BizRecord | null> {
  const order = preview ? ['dist', 'public'] : ['public', 'dist']
  let fromSnapshot: BizRecord | null = null
  for (const dir of order) {
    const index = await snapshotIndex(path.join(FRONTEND_DIR, dir, 'data', 'snapshot.json'))
    if (index) {
      fromSnapshot = index.get(slug) ?? null
      break
    }
  }
  let fromSite: BizRecord | null = null
  try {
    if (fs.existsSync(path.join(MEDIA_ROOT, slug, 'preview.mp4'))) {
      const rec = JSON.parse(await fs.promises.readFile(path.join(SITE_BIZ, `${slug}.json`), 'utf8')) as BizRecord
      if (rec && rec.slug === slug) fromSite = rec
    }
  } catch {
    // no pushed record for this business
  }
  if (!fromSite) return fromSnapshot
  // As the publisher does when it writes the snapshot: a payment the snapshot knows is kept.
  return fromSnapshot?.paid && !fromSite.paid ? { ...fromSite, paid: fromSnapshot.paid } : fromSite
}

function bizEndpoint(): Plugin {
  const handler =
    (preview: boolean) =>
    (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      const m = /^\/([^/?#]+)\.json(?:[?#].*)?$/.exec(req.url || '')
      if (!m) return next()
      let slug = ''
      try {
        slug = decodeURIComponent(m[1])
      } catch {
        // a malformed address is answered like an unknown business
      }
      const send = (status: number, body: unknown) => {
        const text = JSON.stringify(body)
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-cache')
        res.setHeader('content-length', Buffer.byteLength(text))
        res.end(req.method === 'HEAD' ? undefined : text)
      }
      if (!BIZ_SLUG.test(slug)) return send(404, { error: 'not found' })
      Promise.all([findBiz(slug, preview), manifestIndex()])
        .then(([biz, manifest]) => (biz ? send(200, { biz, media: manifest?.get(slug) ?? [] }) : send(404, { error: 'not found' })))
        .catch(() => send(500, { error: 'could not read the record' }))
    }
  return {
    name: 'tomorrow-studio-biz-record',
    configureServer(server) {
      server.middlewares.use('/data/record', handler(false))
    },
    configurePreviewServer(server) {
      server.middlewares.use('/data/record', handler(true))
    },
  }
}

// ---------------------------------------------------------------- the live wall (/live) and the brand mirror (/on/<slug>)
//
// (/data/wall.json is the front page's film list, publicData below; the live wall has its own address.)
// GET /data/livewall.json a slim wall for /live (some tens of KB, never the snapshot): how many films exist, the
//                         bought ones (real payments only; a test payment is never shown as a sale), a varied pick
//                         of finished films with a moving tile, today's deadline and the payment links.
// GET /data/find?site=…   is there a finished film for this site? { found, slug, name, wide } or { found: false }.
//
// Both read the snapshot index that /data/record already keeps in memory. What is set from outside, without a rebuild
// (fly secrets set …): TS_LIVE_DEADLINE (ISO time), TS_LIVE_EXPRESS_URL / TS_LIVE_PACK_URL / TS_LIVE_STAGE_URL
// (CREEM payment links for somebody whose film does not exist yet; without one the page takes a reservation
// instead), TS_LIVE_STAGE_SLOTS (default 3).
const LIVE_DEADLINE = process.env.TS_LIVE_DEADLINE || '2026-12-04T17:30:00+02:00'
const payLink = (v: string | undefined) => (v && /^https:\/\/([a-z0-9-]+\.)*creem\.io\//i.test(v.trim()) ? v.trim() : '')
const WALL_SIZE = 60

/** 'https://www.Shop.fi/en?x' -> 'shop.fi'. Empty when it is not a site address. */
function hostOf(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const bare = raw.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:\s]/)[0]
  return /^[a-z0-9]([a-z0-9-]*\.)+[a-z]{2,}$/.test(bare) ? bare : ''
}

type WallFilm = {
  slug: string; name: string; host: string; city: string; segment: string; language: string
  line: string; wide: boolean; tile: boolean; paid_at?: string; media?: string[]
}
type Derived = { total: number; hosts: Map<string, string>; films: WallFilm[]; greenlit: WallFilm[] }
const derivedOf = new WeakMap<Map<string, BizRecord>, Derived>()

function deriveWall(index: Map<string, BizRecord>): Derived {
  const hit = derivedOf.get(index)
  if (hit) return hit
  const hosts = new Map<string, string>()
  const ready: BizRecord[] = []
  for (const b of index.values()) {
    // private: a film made for one prospect's screening room (/s/<slug>) is on no public list (as in deploy/public-data.mjs)
    if (!b.has_preview || b.standin || b.private === true) continue
    ready.push(b)
    const host = hostOf(b.url)
    if (host && !hosts.has(host)) hosts.set(host, b.slug)
  }
  const film = (b: BizRecord): WallFilm => ({
    slug: b.slug,
    name: String(b.name || b.slug),
    host: hostOf(b.url),
    city: String(b.city || ''),
    segment: String(b.segment || ''),
    language: String(b.language || ''),
    line: String(b.one_liner || b.headline || '').slice(0, 140),
    wide: Boolean(b.has_wide),
    tile: Boolean(b.has_tile),
  })
  const score = (b: BizRecord) => Number((b.signals as { score?: number } | undefined)?.score) || 0
  // A varied wall: the strongest films of each trade in turn, so one trade (490 small online shops) does not fill it.
  const bySegment = new Map<string, BizRecord[]>()
  for (const b of ready.filter((x) => x.has_tile && x.has_poster && x.kind !== 'sponsor').sort((a, c) => score(c) - score(a))) {
    const seg = String(b.segment || '')
    if (!bySegment.has(seg)) bySegment.set(seg, [])
    bySegment.get(seg)!.push(b)
  }
  const picked: BizRecord[] = []
  for (let round = 0; picked.length < WALL_SIZE && round < 40; round++) {
    let any = false
    for (const list of bySegment.values()) {
      // the big trades give more per round, the small ones one
      const take = Math.max(1, Math.round(list.length / 60))
      for (let k = 0; k < take && picked.length < WALL_SIZE; k++) {
        const b = list[round * take + k]
        if (b) { picked.push(b); any = true }
      }
    }
    if (!any) break
  }
  const greenlit = ready
    .filter((b) => b.paid && (b.paid as { test?: boolean }).test === false)
    .sort((a, c) => String((c.paid as { at?: string }).at || '').localeCompare(String((a.paid as { at?: string }).at || '')))
    .map((b) => ({ ...film(b), paid_at: String((b.paid as { at?: string }).at || '') }))
  const out: Derived = { total: ready.length, hosts, films: picked.map(film), greenlit }
  derivedOf.set(index, out)
  return out
}

async function wallData(preview: boolean): Promise<Derived | null> {
  for (const dir of preview ? ['dist', 'public'] : ['public', 'dist']) {
    const index = await snapshotIndex(path.join(FRONTEND_DIR, dir, 'data', 'snapshot.json'))
    if (index) return deriveWall(index)
  }
  return null
}

function wallEndpoint(): Plugin {
  const handler =
    (preview: boolean) =>
    (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const url = new URL(req.url || '/', 'http://x')
      // /live is also the prefix of the proxy to the live site (below), which answers 404 for anything but a
      // buyer page. The wall's own address is handed to the page instead, before the proxy sees it.
      if (/^\/(live|wall)\/?$/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
        req.url = '/index.html'
        return next()
      }
      const isWall = url.pathname === '/data/livewall.json'
      const isFind = url.pathname === '/data/find'
      if ((!isWall && !isFind) || (req.method !== 'GET' && req.method !== 'HEAD')) return next()
      const send = (status: number, body: unknown, cache = 'no-cache') => {
        const text = JSON.stringify(body)
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', cache)
        res.setHeader('content-length', Buffer.byteLength(text))
        res.end(req.method === 'HEAD' ? undefined : text)
      }
      Promise.all([wallData(preview), manifestIndex()])
        .then(([wall, manifest]) => {
          if (!wall) return send(503, { error: 'no snapshot' })
          if (isFind) {
            const host = hostOf(url.searchParams.get('site'))
            if (!host) return send(400, { error: 'site: the address of a site, like example.fi' })
            const slug = wall.hosts.get(host)
            if (!slug) return send(200, { found: false, host })
            return findBiz(slug, preview).then((rec) =>
              send(200, { found: true, host, slug, name: String(rec?.name || slug), wide: Boolean(rec?.has_wide), paid: (rec?.paid as { test?: boolean } | undefined)?.test === false })
            )
          }
          const withMedia = (f: WallFilm): WallFilm => ({ ...f, media: manifest?.get(f.slug) ?? [] })
          return send(
            200,
            {
              at: new Date().toISOString(),
              deadline: LIVE_DEADLINE,
              total: wall.total,
              stage_slots: Math.max(0, Number(process.env.TS_LIVE_STAGE_SLOTS || 3) || 0),
              links: {
                express: payLink(process.env.TS_LIVE_EXPRESS_URL),
                pack: payLink(process.env.TS_LIVE_PACK_URL),
                stage: payLink(process.env.TS_LIVE_STAGE_URL),
              },
              greenlit: wall.greenlit.map(withMedia),
              films: wall.films.map(withMedia),
            },
            'public, max-age=20'
          )
        })
        .catch(() => send(500, { error: 'could not read the wall' }))
    }
  return {
    name: 'tomorrow-studio-live-wall',
    configureServer(server) {
      server.middlewares.use(handler(false))
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler(true))
    },
  }
}

const LIVE = 'https://greenlight-arctic.fly.dev'

// /live/v/<slug> reads the live buyer page so the letter can show the real launch offer.
// That page is not a plain read: the first time it is opened for an unpaid business the
// server creates a real CREEM discount code and starts that business's one-time 48 hour
// launch price (web/server.ts, the /v/:slug handler). So this proxy only passes slugs
// named here; every other business gets a 404 and the letter shows the list price.
// Widen it on purpose with GL_LIVE_OFFER_SLUGS=slug-a,slug-b (or * for all).
const OFFER_SLUGS = (process.env.GL_LIVE_OFFER_SLUGS || 'helsinkiflowerstudio,swmsweets')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

function liveOfferAllowed(url: string | undefined, method: string | undefined): boolean {
  const m = /^\/live\/v\/([^/?#]+)\/?(?:[?#].*)?$/.exec(url || '')
  if (!m || (method !== 'GET' && method !== 'HEAD')) return false
  return OFFER_SLUGS.includes('*') || OFFER_SLUGS.includes(decodeURIComponent(m[1]))
}

// PostHog (project "Tomorrows Studio", EU cloud; the key is the public one the page itself carries).
// The page sends to /ingest on this site, which passes it on, so ad blockers do not hide owners (index.html, src/analytics.ts).
const PH_KEY = 'phc_tMZxbzFSutxhDUPzCyynfqGLo29edsG66KKhnMEqquZ7'
const PH_INGEST = 'https://eu.i.posthog.com'
const PH_ASSETS = 'https://eu-assets.i.posthog.com'
const unIngest = (p: string) => p.replace(/^\/ingest/, '')

// Every request for an owner page (/v/<slug>, /how/<slug>, /studio/<slug>) is also reported from the server as owner_page_hit, with the
// user agent and address. A mail scanner or link preview that never runs the page's script shows up here and nowhere else, which is how
// a real owner's visit is told from a machine's. Reading the page here starts nothing: the launch price starts in the browser (/live).
function pageHits(): Plugin {
  const hit = (req: IncomingMessage) => {
    if (req.method !== 'GET' || !req.headers.host || /^(localhost|127\.)/.test(req.headers.host)) return
    const m = /^\/(v|studio|how)\/([^/?#]+)/.exec(req.url || '')
    if (!m) return
    let id = ''
    try {
      const c = new RegExp('(?:^|; )ph_' + PH_KEY + '_posthog=([^;]+)').exec(req.headers.cookie || '')
      if (c) id = String(JSON.parse(decodeURIComponent(c[1])).distinct_id || '').slice(0, 100)
    } catch {
      id = ''
    }
    let slug = m[2]
    try {
      slug = decodeURIComponent(m[2])
    } catch {
      /* keep the raw text */
    }
    const properties: Record<string, unknown> = {
      slug,
      page_kind: m[1],
      site: 'owner',
      $groups: { business: slug },
      returning: !!id,
      $lib: 'owner-site-server',
      $current_url: 'https://' + req.headers.host + req.url,
      $host: req.headers.host,
      $pathname: (req.url || '').split('?')[0],
      $raw_user_agent: String(req.headers['user-agent'] || ''),
      $referrer: String(req.headers.referer || '$direct'),
      $ip: String(req.headers['x-forwarded-for'] || req.headers['fly-client-ip'] || '').split(',')[0].trim() || undefined,
      accept: String(req.headers.accept || '').slice(0, 120),
      accept_language: String(req.headers['accept-language'] || '').slice(0, 60),
      sec_fetch_dest: String(req.headers['sec-fetch-dest'] || ''),
    }
    if (!id) properties.$process_person_profile = false
    fetch(PH_INGEST + '/i/v0/e/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: PH_KEY,
        event: 'owner_page_hit',
        distinct_id: id || 'hit-' + Math.random().toString(36).slice(2) + Date.now().toString(36),
        properties,
        timestamp: new Date().toISOString(),
      }),
    }).catch(() => {})
  }
  return {
    name: 'tomorrow-studio-page-hits',
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        try {
          hit(req)
        } catch {
          /* reporting never blocks the page */
        }
        next()
      })
    },
  }
}

// The public pages never read the full snapshot (every business we made a film for). An owner's page reads /data/biz/<slug>.json, the front
// page, /work and /login read /data/wall.json; both are made from the snapshot by deploy/public-data.mjs. The build writes them into dist, and
// the page server answers them from the snapshot file it holds, read again when that file changes: the night publisher patches the snapshot in
// place on the machine (pipeline/night-publish-apply.mjs), so a film published a minute ago has its page without a deploy.
// Owner pages, our own pages and the data are also marked noindex for search engines (robots.txt already asks them to stay away).
const HERE = path.dirname(fileURLToPath(import.meta.url))
const NOINDEX = /^\/(v|how|studio|portal|login|data|media|sheet|sheets)(\/|$|\?)/
function publicData(): Plugin {
  const serve = (snapPath: string) => {
    let seen = -1
    let view: { owners: Map<string, string>; wall: string } = { owners: new Map(), wall: '{"biz":[]}' }
    let allowSeen = -1
    const fresh = () => {
      let m = 0
      let a = 0
      try {
        m = fs.statSync(snapPath).mtimeMs
      } catch {
        return
      }
      try {
        a = fs.statSync(path.join(path.dirname(snapPath), 'wall-allow.json')).mtimeMs
      } catch {
        a = 0
      }
      if (m === seen && a === allowSeen) return
      try {
        view = derive(JSON.parse(fs.readFileSync(snapPath, 'utf8')), readAllow(snapPath))
        seen = m
        allowSeen = a
      } catch {
        /* a half-written file: keep the last good reading, try again on the next request */
      }
    }
    const json = (res: ServerResponse, status: number, body: string) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.setHeader('x-robots-tag', 'noindex, nofollow')
      res.end(body)
    }
    return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const url = (req.url || '/').split('?')[0]
      if (NOINDEX.test(url)) res.setHeader('x-robots-tag', 'noindex, nofollow')
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      const own = /^\/data\/biz\/([^/]+)\.json$/.exec(url)
      if (!own && url !== '/data/wall.json') return next()
      fresh()
      if (!own) return json(res, 200, view.wall)
      let slug = own[1]
      try {
        slug = decodeURIComponent(own[1])
      } catch {
        /* keep the raw text */
      }
      const rec = view.owners.get(slug)
      return rec ? json(res, 200, rec) : json(res, 404, '{"error":"no such page"}')
    }
  }
  let outDir = path.join(HERE, 'dist')
  return {
    name: 'tomorrow-studio-public-data',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use(serve(path.join(HERE, 'public', 'data', 'snapshot.json')))
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve(path.join(outDir, 'data', 'snapshot.json')))
    },
    closeBundle() {
      const snap = path.join(outDir, 'data', 'snapshot.json')
      if (fs.existsSync(snap)) console.log('public data: ' + JSON.stringify(writeAll(snap)))
    },
  }
}

export default defineConfig({
  plugins: [publicData(), localMedia(), pageHits(), bizEndpoint(), wallEndpoint(), react(), tailwindcss()],
  server: {
    proxy: {
      // PostHog: its script and settings come from the assets host, everything else goes to the ingest host.
      '^/ingest/(static|array)/': { target: PH_ASSETS, changeOrigin: true, rewrite: unIngest },
      '/ingest': { target: PH_INGEST, changeOrigin: true, rewrite: unIngest },
      '/live': {
        target: LIVE,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/live/, ''),
        // Returning false makes Vite answer 404 without contacting the live site.
        bypass: (req) => (liveOfferAllowed(req.url, req.method) ? undefined : false),
      },
      // The sheet service (sheets/server.ts). Reached through the page's own address, so the letter works
      // from any device that can open the page, not only from this machine's localhost.
      '/sheet': {
        target: 'http://localhost:5180',
        changeOrigin: true,
      },
      '/api': {
        target: 'https://greenlight-arctic.fly.dev',
        changeOrigin: true,
      },
      '/m': {
        target: 'https://greenlight-arctic.fly.dev',
        changeOrigin: true,
      },
      '/go': {
        target: 'https://greenlight-arctic.fly.dev',
        changeOrigin: true,
      },
      // the buyer's signed download links (/api/unlock answers with them)
      '/dl': {
        target: 'https://greenlight-arctic.fly.dev',
        changeOrigin: true,
      },
    },
  },
})
