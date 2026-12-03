// The world singleton of lane city: created in preload() so the tiles start loading before the first beat. Owner: lane city.
import type { Biz, CityId, WorldBridge } from '../../contract'
import { useShow } from '../../store'
import { World, type Pose, type View } from './engine'
import { Pins } from './pins'
import { Screens } from './screens'
import { CITY_CENTRE, SAUNA, VIEWS, bizView, cityNear, cityView, startPose } from './views'

export interface Day {
  generatedAt: string
  firstHuntAt: string
  totals: Record<string, unknown> & { found: number; researched: number; pagesRead: number; films: number; runsAds: number; videoAds: number; perCity: Record<CityId, { found: number; researched: number; runsAds: number; videoAds: number; films: number }> }
  events: { t: string; kind: string; slug?: string; city?: string }[]
  sources?: Record<string, string>
}

export const S = {
  biz: [] as Biz[],
  day: null as Day | null,
  screens: {} as Record<string, unknown[]>,
  world: null as World | null,
  pins: null as Pins | null,
  screens3: null as Screens | null,
  /** screen rectangles of the HUD (CSS px in the scene): pins and screens keep out of them */
  reserved: (() => []) as () => [number, number, number, number][],
  root: null as HTMLDivElement | null,
  hiddenTimer: 0,
  loaded: null as Promise<void> | null,
  /** the views of the pitch have been queued for loading ahead (show.json is in, or was given up on) */
  planned: false,
  /** preload(): what is in and how long each part took, ms. done = every beat of the lane can show without a wait */
  ready: { done: false, ms: 0, slow: '', parts: {} as Record<string, number> },
  preloading: null as Promise<void> | null,
}

// a file caught half written (the snapshot reruns during the day) is read again, never taken as empty
const j = async <T,>(u: string): Promise<T | null> => {
  for (let i = 0; i < 4; i++) {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) return (await r.json()) as T } catch { /* again */ }
    await new Promise((res) => setTimeout(res, 400 * (i + 1)))
  }
  return null
}

/** where the day's replays end: the real time now (never before the snapshot the counts come from). One clock for sauna and orbit. */
export const dayEnd = () => Math.max(S.day ? Date.parse(S.day.generatedAt) || 0 : 0, Date.now())

export function bizFor(city: CityId): Biz | null {
  const st = useShow.getState()
  const want = (st.biz && S.biz.find((b) => b.slug === st.biz && b.city === city)) || S.biz.find((b) => b.slug === st.show?.biz?.[city])
  if (want) return want
  const rank = { paid: 6, filmed: 5, filming: 4, planned: 3, researched: 2, found: 1 } as const
  return [...S.biz].filter((b) => b.city === city).sort((a, b) => rank[b.status] - rank[a.status] || Number(!!b.image) - Number(!!a.image))[0] ?? null
}

export function viewFor(name: string): View | null {
  if (VIEWS[name]) return VIEWS[name]
  if (name.startsWith('city:')) return cityView(name.slice(5) as CityId, S.biz)
  if (name.startsWith('biz:')) {
    const b = S.biz.find((x) => x.slug === name.slice(4))
    return b ? bizView(b, S.pins?.roofOf(b.slug) ?? null) : null
  }
  return null
}

export function cityH(b: Biz) { return CITY_CENTRE[b.city].h + 12 }

export function ensureWorld(): World {
  if (S.world) return S.world
  const root = (S.root = document.createElement('div'))
  root.className = 'city-root'
  const gl = document.createElement('div')
  gl.className = 'city-gl'
  root.appendChild(gl)
  const w = (S.world = new World(gl, startPose(), import.meta.env.VITE_CESIUM_ION_TOKEN as string | undefined))
  S.pins = new Pins(w, root, S.biz, cityH)
  let rects: [number, number, number, number][] = [], rectsAt = 0
  S.reserved = () => {
    const now = performance.now()
    if (now - rectsAt > 250) {
      rectsAt = now
      const base = root.getBoundingClientRect()
      rects = [...(root.closest('[data-scene]') ?? root.parentElement ?? root).querySelectorAll('.ch-counters, .ch-city, .ch-ads, .ch-reserve')].filter((el) => !el.closest('.out')).map((el) => { const r = el.getBoundingClientRect(); return [r.left - base.left, r.top - base.top, r.right - base.left, r.bottom - base.top] as [number, number, number, number] }).filter((r) => r[2] > r[0])
    }
    return rects
  }
  S.pins.reserved = () => S.reserved()
  S.pins.setMark(SAUNA.lat, SAUNA.lon, 30, 'Startup Sauna', 'this room · the first hunt ran here')
  S.screens3 = new Screens(S.pins, root)
  w.onFrame(() => { S.pins?.update(); S.screens3?.update() })
  // while another scene is on screen the tiles go on loading until every view is in; then this does nothing
  S.hiddenTimer = window.setInterval(() => w.tickHidden(), 200)
  // the views are loaded ahead once show.json says which city and business the pitch opens (or after 1.5 s without it)
  let planned = ''
  const plan = () => { const st = useShow.getState(); const k = st.city + '|' + (st.show ? JSON.stringify(st.show.biz) : ''); if (k !== planned) { planned = k; planWarm(w) } }
  if (useShow.getState().show) plan()
  else window.setTimeout(plan, 1500)
  useShow.subscribe((s, p) => { if (s.show !== p.show || s.city !== p.city) plan() })
  // for the presenter, not the audience: a small white dot bottom left until every view of the pitch is in memory (no text on the
  // pitch screen; ?hud=1 shows the count beside it)
  const warmEl = document.createElement('div')
  const warmText = new URLSearchParams(location.search).get('hud') === '1'
  warmEl.style.cssText = 'position:absolute;left:14px;bottom:14px;z-index:6;height:8px;min-width:8px;border-radius:4px;background:rgba(255,255,255,.75);box-shadow:0 0 0 1px rgba(11,11,12,.25);pointer-events:none;transition:opacity 1.2s;font:400 18px/8px Inter,system-ui,sans-serif;color:#fff;text-indent:16px;white-space:nowrap'
  root.appendChild(warmEl)
  let warmMax = 0, warmDone = 0
  window.setInterval(() => {
    const left = w.warmLeft
    warmMax = Math.max(warmMax, left)
    if (w.tilesFailed) { warmEl.style.background = '#E0352B'; if (warmText) warmEl.textContent = 'tiles: ' + w.tilesFailed; warmEl.style.opacity = '1'; return }
    // once everything has been in, the dot never comes back on the pitch screen (views loaded again mid-show are silent)
    if (warmDone && !warmText) return
    if (left > 0 || w.tilesLoaded < 8) { warmDone = 0; warmEl.style.opacity = '1'; if (warmText) warmEl.textContent = 'loading views ' + (warmMax - left) + '/' + warmMax }
    else if (warmDone++ === 0) { if (warmText) warmEl.textContent = 'all views loaded'; window.setTimeout(() => { if (!w.warmLeft) warmEl.style.opacity = '0' }, warmText ? 4000 : 300) }
  }, 500)
  installBridge(w)
  ;(window as unknown as { __city: typeof S }).__city = S
  return w
}

/** every view of the pitch is loaded ahead, in the order the pitch needs them: the city it flies to, the business it opens, the globe,
 *  then the alternates behind keys N and B (coarser: they sharpen during their own flight). */
function planWarm(w: World) {
  const st = useShow.getState()
  const main = st.city
  w.clearWarm()
  S.planned = true
  if (new URLSearchParams(location.search).get('prewarm') === '0') return // measuring one view alone
  const hero = bizFor(main)
  const wide = cityView(main, S.biz), near = cityNear(main, S.biz, hero)
  // the cache drops what was used longest ago first: so the view the pitch needs first is loaded last
  w.warm(VIEWS.orbit.pose, VIEWS.orbit.detail)
  if (hero) { const v = bizView(hero, S.pins?.roofOf(hero.slug) ?? null); w.warm(v.pose, v.detail) }
  w.warm({ ...near.pose, heading: 70 }, near.detail)
  w.warm(wide.pose, wide.detail)
  // the pitch stays in one city (Touko, 16:07 EET 3.12.): nothing else is loaded ahead; another city loads during its own flight
}

function installBridge(w: World) {
  const bridge: WorldBridge = {
    get ready() { return w.tilesLoaded > 40 || !!w.tilesFailed },
    project(lat, lon, alt) {
      // a business is projected at its pin (the roof found on the tiles), whatever height the caller guessed
      const p = S.biz.find((b) => Math.abs(b.lat - lat) < 1e-5 && Math.abs(b.lon - lon) < 1e-5)
      const a = p ? (S.pins?.roofOf(p.slug) ?? cityH(p)) + 3 : (alt ?? 0)
      const s = w.project(lat, lon, a)
      return { x: s.x, y: s.y, visible: s.visible }
    },
    flyTo(view, ms = 3000) {
      const v = viewFor(view)
      if (!v) return Promise.resolve()
      w.setScreenTarget(v.sx ?? 0.5, v.sy ?? 0.5)
      return w.fly(v.pose, ms, v.spin ?? 0, v.detail ?? 1)
    },
    onFrame: (cb) => w.onFrame(cb),
  } as WorldBridge
  window.world = bridge
}

export async function loadData() {
  if (S.loaded) return S.loaded
  S.loaded = (async () => {
    const [biz, day, screens] = await Promise.all([
      j<Biz[]>('./data/city/businesses.json'),
      j<Day>('./data/city/day.json'),
      j<Record<string, unknown[]>>('./data/city/screens.json'),
    ])
    S.biz = (biz ?? []).filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lon))
    S.day = day
    S.screens = screens ?? {}
    // the pictures are decoded before the pitch
    await Promise.all(S.biz.filter((b) => b.image).map((b) => new Promise<void>((res) => { const i = new Image(); i.onload = i.onerror = () => res(); i.src = b.image!; setTimeout(res, 8000) })))
  })()
  return S.loaded
}

/** The shell's loading cover (shell.tsx Gate): white, over every scene, from load until the presenter's first key press. The sauna
 *  card and its count start when it lifts, not under it. Read from the page itself (what is at the centre of the screen: the cover, or
 *  a scene), so it follows whatever rule the shell lifts it by; without a cover it is down at once. */
const q0 = new URLSearchParams(location.search)
export const cover = { up: !q0.get('only') && !q0.get('beat') && q0.get('gate') !== '0' }
const coverSubs = new Set<() => void>()
export const onCover = (f: () => void) => { coverSubs.add(f); return () => { coverSubs.delete(f) } }
if (cover.up) {
  const id = window.setInterval(() => {
    const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
    if (!el || !el.closest('[data-scene]')) return
    clearInterval(id)
    cover.up = false
    coverSubs.forEach((f) => f())
  }, 80)
}

/** one picture, fetched and decoded (never hangs: a missing picture is not worth a stuck show) */
const pic = (u: string) => new Promise<void>((res) => { const i = new Image(); const ok = () => res(); i.onload = () => { void (i.decode?.() ?? Promise.resolve()).then(ok, ok) }; i.onerror = ok; i.src = u; setTimeout(ok, 8000); held.push(i) })
/** one film, to readyState 4 with its first frame decoded */
const clip = (u: string) => new Promise<void>((res) => {
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.preload = 'auto'
  const ok = () => res()
  const check = () => { if (v.readyState >= 4) ok() }
  v.addEventListener('canplaythrough', check); v.addEventListener('loadeddata', check); v.addEventListener('error', ok)
  v.src = u; v.load(); setTimeout(ok, 15000); held.push(v)
})
/** kept for the whole show: what is held stays decoded and in the cache */
const held: unknown[] = []

/** The lane's preload(): resolves when every beat of the lane can show without a wait. Data and pictures; the fonts of the cards;
 *  the films and posters of the show city; the tiles of every view of the pitch (Startup Sauna, the city wide and near, the opened
 *  building, the globe) with their textures on the GPU; the shaders. Nothing of this is left for a key press.
 *  It gives up waiting for the tiles after 55 s (the shell's gate allows 60) and says so in S.ready.slow. */
export function preloadAll(): Promise<void> {
  if (S.preloading) return S.preloading
  S.preloading = (async () => {
    const t0 = performance.now()
    const mark = (k: string) => { S.ready.parts[k] = Math.round(performance.now() - t0) }
    await loadData(); mark('data and pictures')
    const w = ensureWorld()
    // show.json names the city and the business: wait for it a moment (the plan in ensureWorld gives up at 1.5 s too)
    for (let n = 0; n < 20 && !useShow.getState().show; n++) await new Promise((r) => setTimeout(r, 100))
    const city = useShow.getState().city
    const fonts = Promise.all(['600 96px "Inter Tight"', '600 128px "Inter Tight"', '400 24px Inter', '500 24px Inter', '600 24px Inter'].map((f) => document.fonts?.load(f).catch(() => null))).then(() => mark('fonts'))
    const mine = S.biz.filter((b) => b.city === city || b.city === 'helsinki')
    const media = Promise.all([
      ...mine.filter((b) => b.film?.poster).map((b) => pic(b.film!.poster)),
      ...S.biz.filter((b) => b.city === city && b.film?.preview).map((b) => clip(b.film!.preview)),
    ]).then(() => mark('films and posters'))
    // the tiles go on loading under the cover whether the scene renders or not
    const pump = window.setInterval(() => w.tickHidden(), 50)
    const tiles = new Promise<void>((res) => {
      let calm = 0
      const id = window.setInterval(() => {
        const late = performance.now() - t0 > 55000
        calm = S.planned && w.settled ? calm + 1 : 0
        if (calm >= 3 || w.tilesFailed || late) {
          clearInterval(id)
          if (w.tilesFailed) S.ready.slow = w.tilesFailed
          else if (late) S.ready.slow = 'tiles still loading after 55 s: ' + w.warmLeft + ' views left'
          mark('tiles of every view')
          res()
        }
      }, 250)
    })
    await Promise.all([fonts, media, tiles])
    clearInterval(pump)
    w.compile(); mark('shaders')
    S.ready.ms = Math.round(performance.now() - t0)
    S.ready.done = true
  })()
  return S.preloading
}

export type { Pose }

// dev only: a saved edit of this file must not reload the page mid-pitch (the world would start cold); a reload picks the new code up
if (import.meta.hot) import.meta.hot.accept()
