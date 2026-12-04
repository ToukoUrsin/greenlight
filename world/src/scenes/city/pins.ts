// The pins: one red map pin per business the system found, on its roof. Every pin on screen carries its real picture as a small round
// thumbnail; two at most (the hero first) carry a white name chip. Plain DOM over the canvas.
// Per frame: one projection per pin (no allocations) and a transform write when it moved. The layout (who gets a chip, a picture,
// which side, how high) is solved ten times a second with hysteresis, so nothing overlaps and nothing jumps. Owner: lane city.
import type { Biz } from '../../contract'
import type { World } from './engine'
import { ecef, haversine } from './geo'
import * as THREE from 'three'

export type PinMode = 'off' | 'dots' | 'full' | 'ads' | 'focus'
const RANK: Record<Biz['status'], number> = { paid: 6, filmed: 5, filming: 4, planned: 3, researched: 2, found: 1 }

interface Pin {
  b: Biz
  i: number
  el: HTMLDivElement
  card: HTMLDivElement
  tag: HTMLDivElement
  stem: HTMLElement
  roof: number | null
  tries: number
  nextTry: number
  pos: THREE.Vector3
  gx: number; gy: number; gz: number // on the ellipsoid
  ux: number; uy: number; uz: number // up
  h: number; hWant: number
  shown: number // landed 0..1
  landAt: number // ms timestamp when it lands, Infinity = not yet
  x: number; y: number; vis: boolean; dist: number
  /** 0 dot, 1 round picture, 2 name chip (round picture + name; maxCards at most) */
  tier: number
  slot: number
  hold: number
  near: boolean
  covered: boolean
  cov: boolean
  /** far away on the horizon (seen from Startup Sauna): a name above it at most, never a card hanging over the view */
  far: boolean
  /** a floating work screen stands on this pin (screens.ts): it shows the name, so the pin shows no label */
  host: boolean
  farOn: boolean
  w: number; wAds: number
  adRank: number
  tx: number; ty: number; op: number; sc: number
  flip: boolean
}

const CH = 48, TH = 44, TW = 44
/** stem lengths of the slots, tried in this order; negative = the label hangs below its pin */
const CARD_STEM = [8, -40, 52, -84, 100, -130, 150, -180, 210, 280]
const TAG_STEM = [6, 0, -26, 40, -56, 76, -86, 112, -116, 150, -150, 190, -190, 240, -240, 300, -300]
const KEEP = 2, NEW = 7
const NEAR_IN = 5, NEAR_OUT = 9
const MAX_FAR = 5
const PV = new THREE.Matrix4()
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

export class Pins {
  /** screen rectangles the cards keep out of (the type of the HUD, the work screens), set by the scene */
  reserved: () => [number, number, number, number][] = () => []
  pins: Pin[] = []
  bySlug = new Map<string, Pin>()
  mode: PinMode = 'off'
  focus: string | null = null
  /** only pins of these cities are drawn (null = all) */
  cities: Set<string> | null = null
  layer: HTMLDivElement
  private lastSample = 0
  private lastSolve = 0
  private dirty = true
  /** until then the layout may still re-rank who carries a name (pins are landing, the mode changed); after it every decision holds until it would overlap */
  private settleUntil = 0
  private cand: Pin[] = []
  private byDist: Pin[] = []
  private obs = new Float32Array(4 * 512)
  private nObs = 0
  private dot0 = 0
  private dot1 = 0
  private bx = new Float32Array(8)
  private anyVis = false
  maxCards = 2
  /** this business always carries its name: the hero of the pitch */
  hero: string | null = null
  /** ms spent in update(), for measuring (window.__city.pins.cost) */
  cost = { ms: 0, n: 0 }
  /** how many times a label or card changed place (a steady layout barely counts up) */
  changes = 0

  constructor(public world: World, parent: HTMLElement, biz: Biz[], public cityH: (b: Biz) => number) {
    const L = (this.layer = document.createElement('div'))
    L.className = 'cp-layer'
    parent.appendChild(L)
    biz.forEach((b, i) => {
      const el = document.createElement('div')
      const ads = b.ownAds
      el.className = 'cp-pin s-' + b.status + (b.film ? ' has-film' : '') + (ads?.running ? ' runs-ads' : '') + (ads?.hasVideo ? ' video-ad' : '') + (ads ? '' : ' ads-unknown') + (b.image ? '' : ' no-img')
      const initial = (b.name.trim()[0] ?? '').toUpperCase()
      const img = (cls: string) => (b.image ? '<img class="' + cls + '" src="' + b.image + '" alt="" decoding="async" loading="eager">' : '<div class="' + cls + ' cp-noimg">' + initial + '</div>')
      el.innerHTML = '<i class="cp-stem"></i><i class="cp-dot"></i><i class="cp-ring"></i><i class="cp-play"></i>'
        + '<div class="cp-tag">' + img('cp-timg') + '</div>'
        + '<div class="cp-card">' + img('cp-img') + '<span class="cp-name"></span></div>'
      const card = el.querySelector('.cp-card') as HTMLDivElement
      const tag = el.querySelector('.cp-tag') as HTMLDivElement
      ;(el.querySelector('.cp-name') as HTMLElement).textContent = b.name
      L.appendChild(el)
      const h = cityH(b)
      const g = ecef(b.lat, b.lon, 0), u = ecef(b.lat, b.lon, 1).sub(g).normalize()
      const p: Pin = {
        b, i, el, card, tag, stem: el.querySelector('.cp-stem') as HTMLElement, roof: null, tries: 0, nextTry: 0,
        pos: new THREE.Vector3(g.x + u.x * h, g.y + u.y * h, g.z + u.z * h), gx: g.x, gy: g.y, gz: g.z, ux: u.x, uy: u.y, uz: u.z, h, hWant: h,
        shown: 0, landAt: Infinity, x: 0, y: 0, vis: false, dist: 1e9, tier: 0, slot: -1, hold: 0, near: false, covered: false, cov: false, far: false, host: false, farOn: false,
        w: 200, wAds: 300, adRank: ads?.hasVideo ? 2 : ads?.running ? 1 : 0, tx: -1e9, ty: -1e9, op: -1, sc: -1, flip: false,
      }
      this.pins.push(p)
      this.bySlug.set(b.slug, p)
    })
    this.measure()
    // the label widths are known without reading layout: measured once on a canvas, again when the brand font has arrived
    void document.fonts?.load('600 20px ' + this.family()).then(() => this.measure()).catch(() => {})
    void document.fonts?.ready.then(() => this.measure()).catch(() => {})
  }

  /** the title face of the look (tokens.css --l-title), read once */
  private fam = ''
  private family() {
    if (!this.fam) { try { this.fam = getComputedStyle(document.documentElement).getPropertyValue('--l-title').trim() } catch { /* no styles yet */ } if (!this.fam) this.fam = "'Inter Tight', 'Schibsted Grotesk', sans-serif" }
    return this.fam
  }

  private measure() {
    const ctx = document.createElement('canvas').getContext('2d')
    if (!ctx) return
    ctx.font = '600 20px ' + this.family()
    for (const p of this.pins) {
      const tw = Math.min(300, Math.ceil(ctx.measureText(p.b.name).width) + 2)
      p.w = 4 + 40 + 10 + tw + 18 + 4
      p.wAds = p.w
    }
    this.applyWidths()
  }
  private applyWidths() {
    for (const p of this.pins) p.card.style.width = p.w + 'px'
    this.dirty = true
  }

  /** the hero of the pitch (from show.json, set by the scene): a larger pin that always carries its name */
  setHero(slug: string | null) {
    if (slug === this.hero) return
    const was = this.hero ? this.bySlug.get(this.hero) : undefined, next = slug ? this.bySlug.get(slug) : undefined
    this.hero = slug
    if (was) { was.el.classList.remove('hero'); this.unplace(was) }
    if (next) { next.el.classList.add('hero'); this.unplace(next) }
    this.settleUntil = performance.now() + 1200
    this.dirty = true
  }
  /** forget where a pin's picture or chip stood (its pin changed size): the next layout places it afresh */
  private unplace(p: Pin) {
    if (p.tier === 0 && p.slot === -1) return
    p.tier = 0; p.slot = -1; p.hold = 0
    p.el.classList.remove('card-on', 'tag-on', 'stem-on', 'down')
  }

  setMode(m: PinMode, focus: string | null = null) {
    const was = this.mode
    this.mode = m
    this.focus = focus
    if (m !== was) {
      // the ads toggle passes over the city as a wave, left to right
      if (m === 'ads' || was === 'ads') { const W = this.world.W || 1920; for (const p of this.pins) p.el.style.setProperty('--d', (p.vis ? Math.round(clamp01(p.x / W) * 1100) : 0) + 'ms') }
      this.layer.dataset.mode = m
      this.settleUntil = performance.now() + 1200
      // the pins with a video ad change size on the ads beat: their pictures are placed afresh
      if (m === 'ads' || was === 'ads') for (const p of this.pins) if (p.adRank === 2) this.unplace(p)
      this.dirty = true
    }
  }

  /** pins of a city land one after another, nearest to the city centre first, starting at t0 (ms) over ms */
  land(city: string | null, t0: number, ms: number, order?: (a: Biz, b: Biz) => number) {
    const list = this.pins.filter((p) => !city || p.b.city === city)
    if (order) list.sort((a, b) => order(a.b, b.b))
    list.forEach((p, i) => { if (p.landAt === Infinity || p.landAt > t0 + ms) p.landAt = t0 + (ms * i) / Math.max(1, list.length) })
  }
  landNow(city: string | null) { for (const p of this.pins) if (!city || p.b.city === city) { p.landAt = 0 } }

  roofOf(slug: string) { return this.bySlug.get(slug)?.roof ?? null }

  private hide(p: Pin) { if (p.vis) { p.el.style.display = 'none'; p.vis = false; p.tx = -1e9 } }

  update() {
    const m = this.mode
    if (m === 'off' && !this.markOn && !this.anyVis && !this.markVis) return
    const t0 = performance.now()
    const now = t0
    const w = this.world
    const cam = w.camera
    const e = PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z
    const W = w.W, H = w.H
    this.updateMark(e, cx, cy, cz, W, H)
    const alt = w.altitude()
    // the roofs of pins near the camera: one ray per 110 ms; a found roof is checked twice more as finer tiles arrive
    if (now - this.lastSample > 110 && alt < 60000 && w.tiles && m !== 'off') {
      this.lastSample = now
      for (const p of this.pins) {
        if (p.tries > 12 || now < p.nextTry) continue
        const dx = cx - p.pos.x, dy = cy - p.pos.y, dz = cz - p.pos.z
        if (dx * dx + dy * dy + dz * dz > 9e8) continue
        const h = w.surfaceHeight(p.b.lat, p.b.lon)
        p.tries++
        if (h != null) { p.roof = h; p.hWant = h + 3; p.nextTry = now + 3500; if (p.tries < 10) p.tries = 10 } else p.nextTry = now + 700
        break
      }
    }
    const small = alt > 120000
    const cand = this.cand
    let n = 0
    for (const p of this.pins) {
      const on = m !== 'off' && (!this.cities || this.cities.has(p.b.city)) && (m !== 'focus' || p.b.slug === this.focus)
      const land = on ? clamp01((now - p.landAt) / 600) : 0
      p.shown = land
      if (!on || land <= 0) { this.hide(p); continue }
      if (p.h !== p.hWant) {
        p.h += (p.hWant - p.h) * 0.14
        if (Math.abs(p.hWant - p.h) < 0.05) p.h = p.hWant
        p.pos.set(p.gx + p.ux * p.h, p.gy + p.uy * p.h, p.gz + p.uz * p.h)
      }
      const X = p.pos.x, Y = p.pos.y, Z = p.pos.z
      const cw = e[3] * X + e[7] * Y + e[11] * Z + e[15]
      if (!(cw > 0)) { this.hide(p); continue }
      const nz = (e[2] * X + e[6] * Y + e[10] * Z + e[14]) / cw
      const x = ((e[0] * X + e[4] * Y + e[8] * Z + e[12]) / cw * 0.5 + 0.5) * W
      const y = (-(e[1] * X + e[5] * Y + e[9] * Z + e[13]) / cw * 0.5 + 0.5) * H
      const dx = cx - X, dy = cy - Y, dz = cz - Z
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const facing = p.ux * dx + p.uy * dy + p.uz * dz > -Math.max(30, dist * 0.002)
      if (!(nz < 1 && nz > -1 && facing && x > -200 && x < W + 200 && y > -200 && y < H + 200)) { this.hide(p); continue }
      p.x = x; p.y = y; p.dist = dist
      if (!p.vis) { p.el.style.display = 'block'; p.vis = true }
      cand[n++] = p
    }
    this.anyVis = n > 0
    if (this.dirty || now - this.lastSolve > 95) { this.lastSolve = now; this.dirty = false; this.solve(now, n, small, Math.max(3000, alt * 12)) }
    const scale = small ? 0.55 : 1
    for (let i = 0; i < n; i++) {
      const p = cand[i]
      const land = p.shown
      // it drops onto its roof and bounces once
      const u = 1 - land
      const ty = p.y - Math.abs(Math.cos(land * 4.712)) * u * u * u * 90
      if (Math.abs(p.x - p.tx) > 0.04 || Math.abs(ty - p.ty) > 0.04 || scale !== p.sc) {
        p.tx = p.x; p.ty = ty; p.sc = scale
        p.el.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0)' + (scale !== 1 ? ' scale(' + scale + ')' : '')
      }
      const op = land >= 0.625 ? 1 : Math.round(land * 160) / 100
      if (op !== p.op) { p.op = op; p.el.style.opacity = String(op) }
    }
    this.cost.ms += performance.now() - t0
    this.cost.n++
  }

  /** the box of a slot into this.bx: [0..3] the label or card, [4..7] its stem (zero when it sits beside the dot) */
  private box(p: Pin, tier: number, slot: number) {
    const b = this.bx, left = (slot & 1) === 1, lvl = slot >> 1
    const st = tier === 2 ? CARD_STEM[lvl] : TAG_STEM[lvl]
    const wd = tier === 2 ? p.w : TW, ht = tier === 2 ? CH : TH
    const edge = tier === 2 ? 24 : 22
    // the red pin stands on the point: its head ends 31 px above it (the hero's 43, a far one's 16)
    const hero = p.b.slug === this.hero
    // (on the ads beat the ink pin of a business with a video ad is a quarter larger: 39)
    const big = this.mode === 'ads' && p.adRank === 2
    const top = hero ? 44 : big ? 40 : p.far ? 17 : 32
    if (st === 0) { const off = hero || big ? 25 : 20; b[0] = left ? p.x - off - wd : p.x + off; b[1] = p.y - (hero || big ? 22 : 17) - ht / 2; b[4] = b[5] = b[6] = b[7] = 0 }
    else {
      b[0] = left ? p.x + edge - wd : p.x - edge
      b[4] = p.x - 2; b[6] = p.x + 2
      if (st > 0) { b[1] = p.y - top - st - ht; b[5] = p.y - top - st; b[7] = p.y - top }
      else { b[1] = p.y - st; b[5] = p.y + 10; b[7] = p.y - st }
    }
    b[2] = b[0] + wd; b[3] = b[1] + ht
  }
  private fit(p: Pin, tier: number, slot: number, gap: number): boolean {
    if (slot < 0) return false
    this.box(p, tier, slot)
    const b = this.bx, o = this.obs, n = this.nObs * 4
    if (b[0] < 10 || b[2] > this.world.W - 10 || b[1] < 10 || b[3] > this.world.H - 58) return false
    const stem = b[7] > b[5]
    // its own dot is in the list: the boxes of a slot never reach it (16 px away at least, the gap is under that)
    const d0 = this.dot0 * 4, d1 = this.dot1 * 4
    for (let i = 0; i < n; i += 4) {
      // a label may come close to another pin's dot, never over it
      const g = i >= d0 && i < d1 ? 2 : gap
      if (b[0] < o[i + 2] + g && b[2] > o[i] - g && b[1] < o[i + 3] + g && b[3] > o[i + 1] - g) return false
      if (stem && b[4] < o[i + 2] + 2 && b[6] > o[i] - 2 && b[5] < o[i + 3] && b[7] > o[i + 1] && !(o[i] === p.x - 9 && o[i + 1] === p.y - 9)) return false
    }
    return true
  }
  private push(x0: number, y0: number, x1: number, y1: number) {
    if (this.nObs >= 512) return
    const o = this.obs, i = this.nObs++ * 4
    o[i] = x0; o[i + 1] = y0; o[i + 2] = x1; o[i + 3] = y1
  }

  private solve(now: number, n: number, small: boolean, farDist: number) {
    const m = this.mode
    const c = this.cand
    const W = this.world.W, H = this.world.H
    this.nObs = 0
    const res = this.reserved()
    for (const r of res) this.push(r[0], r[1], r[2], r[3])
    if (this.markOn && this.markVis) this.push(this.markX - 34, this.markY - 232, this.markX - 26 + this.markW, this.markY + 10)
    const nRes = this.nObs
    const full = (m === 'full' || m === 'ads') && !small
    const o = this.obs
    for (let i = 0; i < n; i++) {
      const p = c[i]
      let cov = p.x < 4 || p.x > W - 4 || p.y < 4 || p.y > H - 40
      // (a panel also hides the pin whose head would reach up into it; the thin boxes are stems)
      // (the hero stands right at the edge of the find panel, by design of that view: it stays)
      const hero = p.b.slug === this.hero
      for (let k = 0; k < nRes * 4 && !cov; k += 4) { const wide = o[k + 2] - o[k] > 8, mx = hero && o[k + 3] - o[k + 1] > H ? 2 : 14; cov = p.x > o[k] - (wide ? mx : 6) && p.x < o[k + 2] + (wide ? mx : 6) && p.y > o[k + 1] - 6 && p.y < o[k + 3] + (wide ? 34 : 6) }
      if (p.shown < 1) this.settleUntil = now + 1200
      p.covered = cov
      // a pin under the type of the HUD or under a work screen is not drawn through it
      if (cov !== p.cov) { p.cov = cov; p.el.classList.toggle('cov', cov) }
      p.far = p.dist > farDist
      if (p.far !== p.farOn) { p.farOn = p.far; p.el.classList.toggle('far', p.far); this.unplace(p) }
    }
    if (!full) { for (let i = 0; i < n; i++) this.place(c[i], 0, -1, now); return }
    this.dot0 = this.nObs
    for (let i = 0; i < n; i++) { const p = c[i]; if (p.covered) continue; if (p.far) this.push(p.x - 7, p.y - 16, p.x + 7, p.y + 2); else if (p.b.slug === this.hero) this.push(p.x - 18, p.y - 43, p.x + 18, p.y + 5); else if (m === 'ads' && p.adRank === 2) this.push(p.x - 16, p.y - 39, p.x + 16, p.y + 5); else this.push(p.x - 13, p.y - 31, p.x + 13, p.y + 4) }
    this.dot1 = this.nObs
    // the nearest few get a card as well as everything in production; who counts as near changes with a margin, not every frame
    const d = this.byDist
    d.length = n
    for (let i = 0; i < n; i++) d[i] = c[i]
    d.sort(byDist)
    let k = 0
    for (let i = 0; i < n; i++) { const p = d[i]; if (p.covered || p.host) { p.near = false; continue } if (k < NEAR_IN) p.near = true; else if (k >= NEAR_OUT) p.near = false; k++ }
    c.length = n
    const steady = now >= this.settleUntil
    c.sort(m === 'ads' ? byAds : steady ? byHold : byRank)
    // the hero is laid out first, so its name always has a place
    const hp = this.hero ? this.bySlug.get(this.hero) : undefined
    if (hp) { const k = c.indexOf(hp); if (k > 0) { for (let j = k; j > 0; j--) c[j] = c[j - 1]; c[0] = hp } }
    let cards = 0, farTags = 0
    for (let i = 0; i < n; i++) {
      const p = c[i]
      let tier = 0, slot = -1
      // a pin still dropping carries nothing yet; its picture or name rises in once it stands
      if (!p.covered && !p.host && p.shown >= 1 && !(p.far && farTags >= MAX_FAR)) {
        // a chip that stands stays until it would overlap. Ads beat: the names go to those that run ads without a video ad (the red ones)
        const wantCard = !p.far && cards < this.maxCards && (p.b.slug === this.hero || (m === 'ads' ? p.adRank === 1 : steady ? p.tier !== 1 : RANK[p.b.status] >= 3 || p.near))
        const held = now < p.hold
        if (p.tier === 2 && wantCard && this.fit(p, 2, p.slot, KEEP)) { tier = 2; slot = p.slot }
        else if (p.tier === 1 && (held || !wantCard) && this.fit(p, 1, p.slot, KEEP)) { tier = 1; slot = p.slot }
        else if (!(held && p.tier === 0)) {
          if (wantCard) for (let s = 0; s < CARD_STEM.length * 2; s++) if (this.fit(p, 2, s, NEW)) { tier = 2; slot = s; break }
          if (!tier) {
            if (p.tier === 1 && this.fit(p, 1, p.slot, KEEP)) { tier = 1; slot = p.slot }
            else {
              // far away on the skyline: a short stem only
              const reach = p.far ? 50 : 1e9
              for (let s = 0; s < TAG_STEM.length * 2; s++) { const st = TAG_STEM[s >> 1]; if (!(p.far && st <= 0) && Math.abs(st) < reach && this.fit(p, 1, s, NEW)) { tier = 1; slot = s; break } }
            }
          }
        }
        if (tier) {
          this.box(p, tier, slot)
          const b = this.bx
          this.push(b[0], b[1], b[2], b[3])
          if (b[7] > b[5]) this.push(b[4], b[5], b[6], b[7])
          if (tier === 2) cards++
          if (p.far) farTags++
        }
      }
      this.place(p, tier, slot, now)
    }
  }

  /** writes a pin's label or card to the DOM, only when it changed */
  private place(p: Pin, tier: number, slot: number, now: number) {
    if (tier === p.tier && slot === p.slot) return
    const was = p.tier
    p.tier = tier; p.slot = slot
    this.changes++
    p.hold = now + (tier === 0 ? 500 : 900)
    const cl = p.el.classList
    if ((tier === 2) !== (was === 2)) cl.toggle('card-on', tier === 2)
    if ((tier === 1) !== (was === 1)) cl.toggle('tag-on', tier === 1)
    if (tier) {
      this.box(p, tier, slot)
      const b = this.bx
      const t = 'translate(' + Math.round(b[0] - p.x) + 'px,' + Math.round(b[1] - p.y) + 'px)'
      if (tier === 2) p.card.style.transform = t
      else p.tag.style.transform = t
      const sh = b[7] > b[5] ? Math.round(b[7] - b[5]) : 0
      p.stem.style.height = sh + 'px'
      cl.toggle('stem-on', sh > 0)
      cl.toggle('down', sh > 0 && b[5] > p.y)
      p.flip = !p.flip
      cl.toggle('f2', p.flip)
    } else cl.remove('stem-on', 'down')
    p.el.style.zIndex = tier === 2 ? '3' : tier === 1 ? '2' : '1'
  }

  /** nearest pins to the camera that are on screen (for the floating screens) */
  nearest(n: number, filter: (b: Biz) => boolean) {
    return this.pins.filter((p) => p.vis && p.shown >= 1 && filter(p.b)).sort((a, b) => a.dist - b.dist).slice(0, n)
  }

  /** a landmark (Startup Sauna): a label on its roof, shown while markOn is true */
  markOn = false
  private markVis = false
  private markX = 0
  private markY = 0
  private markW = 330
  private mark: { el: HTMLDivElement; lat: number; lon: number; pos: THREE.Vector3; roof: number | null; tries: number; h0: number; next: number; tx: number; ty: number } | null = null
  setMark(lat: number, lon: number, h: number, title: string, sub: string) {
    const el = document.createElement('div')
    el.className = 'cp-mark'
    el.style.display = 'none'
    el.innerHTML = '<i class="cp-mark-dot"></i><i class="cp-mark-ring"></i><i class="cp-mark-stem"></i><div class="cp-mark-card"><b></b><span></span></div>'
    ;(el.querySelector('b') as HTMLElement).textContent = title
    // one plain sentence under the title: 'this room · the first hunt ran here' reads 'The first hunt ran here.'
    const line = (sub.split(' · ').pop() ?? '').trim()
    const text = line ? line[0].toUpperCase() + line.slice(1) + (/[.!?]$/.test(line) ? '' : '.') : ''
    ;(el.querySelector('span') as HTMLElement).textContent = text
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) { ctx.font = '600 28px ' + this.family(); const a = ctx.measureText(title).width; ctx.font = '400 20px ' + this.family(); this.markW = Math.ceil(Math.max(a, ctx.measureText(text).width * 1.06)) + 56 }
    this.layer.appendChild(el)
    this.mark = { el, lat, lon, pos: ecef(lat, lon, h), roof: null, tries: 0, h0: h, next: 0, tx: -1e9, ty: -1e9 }
  }
  private updateMark(e: number[], cx: number, cy: number, cz: number, W: number, H: number) {
    const m = this.mark
    if (!m) return
    if (!this.markOn) { if (this.markVis) { m.el.style.display = 'none'; this.markVis = false } return }
    // its roof, asked twice a second for the first half minute (the tiles arrive late); a height far from the one given is not believed
    if (m.tries < 60 && this.world.altitude() < 20000 && performance.now() >= m.next) {
      m.tries++
      m.next = performance.now() + 500
      const h = this.world.surfaceHeight(m.lat, m.lon)
      if (h != null && Math.abs(h - m.h0) < 60 && h !== m.roof) { m.roof = h; ecef(m.lat, m.lon, h + 2, m.pos) }
    }
    const X = m.pos.x, Y = m.pos.y, Z = m.pos.z
    const cw = e[3] * X + e[7] * Y + e[11] * Z + e[15]
    let vis = cw > 0
    let x = 0, y = 0
    if (vis) {
      const nz = (e[2] * X + e[6] * Y + e[10] * Z + e[14]) / cw
      x = ((e[0] * X + e[4] * Y + e[8] * Z + e[12]) / cw * 0.5 + 0.5) * W
      y = (-(e[1] * X + e[5] * Y + e[9] * Z + e[13]) / cw * 0.5 + 0.5) * H
      const dx = cx - X, dy = cy - Y, dz = cz - Z
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz), r = Math.sqrt(X * X + Y * Y + Z * Z)
      vis = nz < 1 && nz > -1 && (X * dx + Y * dy + Z * dz) / r > -Math.max(30, dist * 0.002) && x > -200 && x < W + 200 && y > -200 && y < H + 200
    }
    if (vis !== this.markVis) { m.el.style.display = vis ? 'block' : 'none'; this.markVis = vis }
    if (vis && (Math.abs(x - m.tx) > 0.04 || Math.abs(y - m.ty) > 0.04)) {
      m.tx = x; m.ty = y; this.markX = x; this.markY = y
      m.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)'
    }
  }

  dispose() { this.layer.remove() }
}

const byDist = (a: Pin, b: Pin) => a.dist - b.dist
const byRank = (a: Pin, b: Pin) => RANK[b.b.status] - RANK[a.b.status] || Number(b.near) - Number(a.near) || a.i - b.i
/** once the layout has settled: whoever carries a name keeps it, then whoever carries a picture */
const byHold = (a: Pin, b: Pin) => b.tier - a.tier || RANK[b.b.status] - RANK[a.b.status] || Number(b.near) - Number(a.near) || a.i - b.i
const byAds = (a: Pin, b: Pin) => Number(b.adRank === 1) - Number(a.adRank === 1) || Number(b.tier === 2) - Number(a.tier === 2) || Number(b.near) - Number(a.near) || RANK[b.b.status] - RANK[a.b.status] || a.i - b.i

export const distKm = (a: Biz, lat: number, lon: number) => haversine(a.lat, a.lon, lat, lon) / 1000

// dev only: a saved edit of this file must not reload the page mid-pitch (the world would start cold); a reload picks the new code up
if (import.meta.hot) import.meta.hot.accept()
