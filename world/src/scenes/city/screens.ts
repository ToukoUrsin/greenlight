// Floating work screens over buildings on the pins beat (and under the find overlay). Owner: lane city.
// A screen is a white card on a hairline stem above a pin: ONE real picture of the business (or its finished film playing) and its
// name. Two at most. A screen opens only once its picture has decoded, so it never shows an empty body. Real data only.
import type { Biz } from '../../contract'
import type { Pins } from './pins'
import { S } from './state'
import { useShow } from '../../store'
import './screens.css'

type Item =
  | { kind: 'keenable'; at: string; feature: 'fetch' | 'search' | string; url?: string; query?: string; calls?: number }
  | { kind: 'review'; at: string; quote: string; author: string | null; rating: number | null; site: string | null }
  | { kind: 'storyboard'; at: string; seconds?: number; shots: { id: string; role: string | null; type: string | null; image: string | null }[] }
  | { kind: 'shot'; at: string; shot: string; clip: string }
  | { kind: 'critique'; at: string; score: number; scores: Record<string, number> }
  | { kind: 'film'; at: string; preview: string; poster: string; seconds: number }
  | { kind: 'status'; at: string; done: number; total: number; line: string }
  | { kind: 'pic'; at: string; srcs: string[] }

type Pin = Pins['pins'][number]

const MAX = 3 // screens at once
const VIDEOS = 2 // video decodes at once
const DWELL = 4200 // ms per item
const DWELL_FILM = 8400
const PW = 300 // card width (picture 282x160 inside)
const PH = 250 // panel height
const STEMS = [118, 200, 64, 282]
const STEP = ['Found', 'Researched', 'Storyboard', 'Film']
interface Body { el: HTMLElement; tick?: (k: number, ms: number) => void; video?: HTMLVideoElement }
/** an item built off screen while its pictures decode and its clip loads: 0 loading, 1 ready, 2 failed */
interface Prep { i: number; body: Body; state: 0 | 1 | 2; t0: number }

interface Scr {
  p: Pin
  items: Item[]
  i: number
  t0: number // ms when the current item started
  el: HTMLDivElement
  stem: HTMLElement
  media: HTMLElement
  body: Body | null
  next: Prep | null
  fails: number
  skip: number
  alpha: number
  want: boolean
  stemH: number
  left: boolean
  box: [number, number, number, number]
  sbox: [number, number, number, number]
  playing: boolean
  tx: number; ty: number; op: number
  flip: boolean
  seq: number
}

export class Screens {
  on = false
  layer: HTMLDivElement
  private list: Scr[] = []
  private itemsCache = new Map<string, Item[]>()
  private lastPick = 0
  private lastT = performance.now()
  private made = 0
  /** businesses whose screen media would not load: not tried again */
  private dead = new Set<string>()
  private warm: (HTMLImageElement | HTMLVideoElement)[] = []
  private out: [number, number, number, number][] = []
  /** ms spent in update(), for measuring */
  cost = { ms: 0, n: 0 }

  constructor(public pins: Pins, public parent: HTMLElement) {
    const L = (this.layer = document.createElement('div'))
    L.className = 'cs-layer'
    parent.appendChild(L)
    // the pin cards keep clear of the screens: pins.ts lays its cards out around these boxes
    const prev = pins.reserved
    pins.reserved = () => [...prev(), ...this.boxes()]
    this.preload()
  }

  /** before the pitch: the pictures of every screen of the show city and its first film previews, so the first screens open at once */
  private preload() {
    let city = 'new-york'
    try { city = useShow.getState().city || city } catch { /* store not ready */ }
    const seen = new Set<string>()
    let clips = 0
    const list = S.biz.filter((b) => b.city === city)
    for (const b of list) {
      for (const it of this.items(b)) {
        const urls = it.kind === 'pic' ? it.srcs : it.kind === 'film' ? [it.poster] : []
        for (const u of urls) {
          if (!u || seen.has(u) || this.warm.length > 160) continue
          seen.add(u)
          const im = new Image()
          im.decoding = 'async'
          im.src = u
          this.warm.push(im)
        }
        const clip = it.kind === 'film' ? it.preview : null
        if (clip && b.city === city && clips < 3 && !seen.has(clip)) {
          seen.add(clip)
          clips++
          const v = document.createElement('video')
          v.muted = true
          v.preload = 'auto'
          v.src = clip
          this.warm.push(v)
        }
      }
    }
  }

  /** the screen rects on view and their stems, for the pin labels and cards to avoid */
  boxes(): [number, number, number, number][] {
    const o = this.out
    o.length = 0
    for (const s of this.list) if (s.alpha > 0.02 || s.want) { o.push(s.box); o.push(s.sbox) }
    // on 'find' the white panel of the dossier lane: no pin, picture or name under it
    if (this.fdX > 0) { this.fdBox[0] = this.fdX; this.fdBox[2] = this.pins.world.W + 400; this.fdBox[3] = this.pins.world.H + 400; o.push(this.fdBox) }
    return o
  }

  setOn(on: boolean) {
    if (on === this.on) return
    this.on = on
    this.layer.classList.toggle('on', on)
    this.tried.clear()
    if (!on) {
      this.fdX = -1
      for (const s of this.list) { s.want = false; this.stopVideo(s); if (s.next) { this.drop(s.next.body); s.next = null } }
    }
  }

  /** what a screen of this business can show: its finished film playing, else its real pictures (its own picture, storyboard frames,
   *  the film's poster) fading into one another */
  private items(b: Biz): Item[] {
    const c = this.itemsCache.get(b.slug)
    if (c) return c
    const out: Item[] = []
    const srcs: string[] = []
    const add = (u: string | null | undefined) => { if (u && !srcs.includes(u) && srcs.length < 6) srcs.push(u) }
    add(b.image)
    for (const it of (S.screens[b.slug] ?? []) as Item[]) {
      if (it.kind === 'film' && it.preview && it.poster) { if (!out.length) out.push(it); add(it.poster) }
      else if (it.kind === 'storyboard') for (const sh of it.shots ?? []) add(sh.image)
    }
    if (srcs.length) out.push({ kind: 'pic', at: '', srcs })
    this.itemsCache.set(b.slug, out)
    return out
  }

  private build(it: Item): Body {
    const el = document.createElement('div')
    el.className = 'cs-body cs-k-' + it.kind
    if (it.kind === 'film') {
      const v = this.newVideo()
      v.src = it.preview
      v.poster = it.poster
      // the poster leaves only when frames really flow
      v.addEventListener('playing', () => el.classList.add('live'))
      v.addEventListener('pause', () => el.classList.remove('live'))
      el.appendChild(v)
      const img = document.createElement('img')
      img.className = 'cs-poster'
      img.src = it.poster
      img.alt = ''
      el.appendChild(img)
      return { el, video: v }
    }
    if (it.kind === 'pic') {
      for (const src of it.srcs) {
        const img = document.createElement('img')
        img.src = src
        img.alt = ''
        el.appendChild(img)
      }
      // the pictures fade into one another, one every 1.4 s (a class moves, only when the picture changes)
      let cur = -1
      return { el, tick: (_k, ms) => {
        const n = el.children.length
        if (!n) return
        const i = Math.floor(ms / 1400) % n
        if (i === cur) return
        if (cur >= 0 && cur < n) el.children[cur].classList.remove('on')
        el.children[i].classList.add('on')
        cur = i
      } }
    }
    return { el }
  }

  private newVideo() {
    const v = document.createElement('video')
    v.muted = true
    v.loop = true
    v.playsInline = true
    v.preload = 'auto'
    v.className = 'cs-video'
    v.setAttribute('muted', '')
    v.setAttribute('playsinline', '')
    return v
  }

  private stopVideo(s: Scr) {
    const v = s.body?.video
    if (v && !v.paused) v.pause()
    s.playing = false
  }

  /** a body that leaves: its clip stops and lets go of its decoder */
  private drop(b: Body) {
    const v = b.video
    if (v) { v.pause(); v.removeAttribute('src'); v.load() }
    b.el.remove()
  }

  /** builds item i off screen and waits for its media: every picture decoded, a shot's clip with its first frame */
  private prepare(s: Scr, i: number, now: number) {
    const it = s.items[i]
    const body = this.build(it)
    const prep: Prep = { i, body, state: 0, t0: now }
    const waits: Promise<unknown>[] = []
    // a film needs its poster; of several pictures the ones that will not decode are left out, one that does is enough
    let good = 0
    const pic = it.kind === 'pic'
    body.el.querySelectorAll('img').forEach((im) => waits.push(pic ? im.decode().then(() => { good++ }, () => { im.remove() }) : im.decode()))
    const v = body.video
    if (v && it.kind === 'shot') waits.push(new Promise<void>((res, rej) => {
      if (v.readyState >= 2) return res()
      v.addEventListener('loadeddata', () => res(), { once: true })
      v.addEventListener('error', () => rej(new Error('clip')), { once: true })
    }))
    // nothing to wait for means nothing to show: such an item never opens
    if (waits.length === 0) prep.state = 2
    else Promise.all(waits).then(() => { prep.state = !pic || good > 0 ? 1 : 2 }, () => { prep.state = 2 })
    s.next = prep
  }

  /** the prepared item comes on, the one before it leaves */
  private show(s: Scr, prep: Prep, now: number) {
    s.next = null
    s.i = prep.i
    s.t0 = now
    s.skip = 0
    const it = s.items[prep.i]
    const old = s.body
    if (old) {
      old.el.classList.add('out')
      if (old.video && !old.video.paused) old.video.pause()
      s.playing = false
      setTimeout(() => this.drop(old), 300)
    }
    s.body = prep.body
    s.media.appendChild(prep.body.el)
    s.el.dataset.kind = it.kind
    s.el.classList.toggle('done', it.kind === 'film')
    if (!s.p.host) { s.p.host = true; s.p.el.classList.add('cs-host') }
    this.videos()
  }

  /** at most VIDEOS clips decode at once, nearest first; the others hold their poster or first frame */
  private vids: Scr[] = []
  private videos() {
    const v = this.vids
    v.length = 0
    for (const s of this.list) {
      if (s.body?.video && this.on && s.want) v.push(s)
      else if (s.playing) this.stopVideo(s)
    }
    v.sort((a, b) => a.p.dist - b.p.dist)
    for (let i = 0; i < v.length; i++) {
      const s = v[i]
      if (i < VIDEOS) { if (!s.playing) { s.playing = true; void s.body!.video!.play().catch(() => {}) } }
      else if (s.playing) this.stopVideo(s)
    }
  }

  private make(p: Pin, items: Item[], start: number, stemH: number, left: boolean, now: number): Scr {
    const el = document.createElement('div')
    el.className = 'cs-scr' + (left ? ' left' : '')
    // where this business is in the pipeline, from its real status
    const st = p.b.status
    const step = p.b.film || st === 'filmed' || st === 'paid' ? 4 : st === 'filming' || st === 'planned' ? 3 : st === 'researched' ? 2 : 1
    const base = p.el.classList.contains('hero') ? 44 : 32 // the stem starts above the head of the red pin
    el.style.opacity = '0'
    el.innerHTML = '<i class="cs-stem"></i><div class="cs-panel"><div class="cs-media"></div><div class="cs-name"></div><div class="cs-step">' + '<i class="on"></i>'.repeat(step) + '<i></i>'.repeat(4 - step) + '<span>' + STEP[step - 1] + '</span></div></div>'
    ;(el.querySelector('.cs-name') as HTMLElement).textContent = p.b.name
    this.layer.appendChild(el)
    const s: Scr = {
      p, items, i: start, t0: now, el, stem: el.querySelector('.cs-stem') as HTMLElement,
      media: el.querySelector('.cs-media') as HTMLElement, body: null, next: null, fails: 0, skip: 0, alpha: 0, want: true, stemH, left,
      box: [0, 0, 0, 0], sbox: [0, 0, 0, 0], playing: false, tx: -1e9, ty: -1e9, op: 0, flip: false, seq: this.made,
    }
    s.stem.style.height = stemH - base + 'px'
    s.stem.style.bottom = base + 'px'
    el.style.setProperty('--stem', stemH + 'px')
    el.style.zIndex = String(10 + (this.made % 50))
    this.made++
    // nothing is shown until the media of its first item has loaded (update() brings it on)
    this.prepare(s, start, now)
    return s
  }

  private boxFor(p: Pin, stemH: number, left: boolean, out: [number, number, number, number] = [0, 0, 0, 0]): [number, number, number, number] {
    const x0 = left ? p.x - PW + 16 : p.x - 16
    out[0] = x0; out[1] = p.y - stemH - PH; out[2] = x0 + PW; out[3] = p.y - stemH
    return out
  }

  private fits(bx: [number, number, number, number], taken: [number, number, number, number][], px?: number, py?: number) {
    const W = this.pins.world.W, H = this.pins.world.H
    if (bx[0] < 12 || bx[2] > Math.min(W - 12, this.maxX) || bx[1] < 12 || bx[3] > H - 40) return false
    if (this.hud.some((o) => bx[0] < o[2] + 16 && bx[2] > o[0] - 16 && bx[1] < o[3] + 16 && bx[3] > o[1] - 16)) return false
    if (taken.some((o) => bx[0] < o[2] + 14 && bx[2] > o[0] - 14 && bx[1] < o[3] + 14 && bx[3] > o[1] - 14)) return false
    // its stem (under the panel, down to the pin) crosses no other screen
    if (px != null && py != null && taken.some((o) => px - 8 < o[2] && px + 8 > o[0] && bx[3] < o[3] && py > o[1])) return false
    return true
  }

  /** keep what still fits, then add the best new ones: filming and filmed first, then nearest */
  private hud: [number, number, number, number][] = []
  private maxX = 1e9
  private tried = new Set<string>()
  private fdX = -1
  private fdBox: [number, number, number, number] = [0, -400, 0, 0]
  private pick(now: number) {
    // the HUD type over the world (city line, counters), as measured by state.ts
    this.hud = S.reserved()
    // on 'find' the dossier lane's overlay (.fd) owns everything right of 31% of the screen (its scrim): screens stay left of it
    const fd = document.querySelector('.fd')
    const r0 = this.parent.getBoundingClientRect()
    // (only while that overlay is really on view: in the shared shell it stays mounted, hidden, on every beat)
    const cs = fd ? getComputedStyle(fd) : null
    if (fd && cs && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05) { const r = fd.getBoundingClientRect(); this.maxX = r.width > 0 ? r.left - r0.left + r.width * 0.31 - 12 : this.pins.world.W - 12; this.fdX = r.width > 0 ? r.left - r0.left + r.width * 0.344 : -1 } else { this.maxX = this.pins.world.W - 12; this.fdX = -1 }
    const taken: [number, number, number, number][] = []
    const W = this.pins.world.W, H = this.pins.world.H
    const keep = new Set<Pin>()
    const live = this.list.filter((s) => s.want).sort((a, b) => a.p.dist - b.p.dist)
    for (const s of live) {
      const p = s.p
      // a screen stays while its pin is on screen (a little past the edge, so it does not flicker there)
      const ok = p.vis && p.shown >= 1 && this.pins.mode !== 'off' && this.pins.mode !== 'focus' && p.x > 0 && p.x < W && p.y > 0 && p.y < H - 24
      const bx = this.boxFor(p, s.stemH, s.left)
      if (ok && this.fits(bx, taken, p.x, p.y)) { taken.push(bx); taken.push([p.x - 3, bx[3], p.x + 3, p.y]); keep.add(p) }
      else s.want = false
    }
    let n = keep.size
    if (n >= MAX) {
      // the hero's finished film on view with no screen, while a plain picture holds one: the farthest picture gives way (once)
      let weak: Scr | null = null
      for (const s of live) if (keep.has(s.p) && s.body && !s.p.b.film && now - s.t0 > 2500) weak = s
      if (weak) {
        for (const p of this.pins.pins) {
          if (p.b.slug !== this.pins.hero || !p.b.film || this.tried.has(p.b.slug) || !p.vis || p.shown < 1 || p.x < 24 || p.x > W - 24 || p.y < 24 || p.y > H - 64 || keep.has(p) || this.dead.has(p.b.slug)) continue
          this.tried.add(p.b.slug)
          weak.want = false
          break
        }
      }
      return
    }
    const rank = (b: Biz) => (b.film ? 2 : b.status === 'filming' ? 1 : 0)
    const cand = this.pins.pins.filter((p) => p.vis && p.shown >= 1 && p.x > 24 && p.x < W - 24 && p.y > 24 && p.y < H - 64 && !keep.has(p) && !this.list.some((s) => s.p === p) && !this.dead.has(p.b.slug) && this.items(p.b).length > 0)
    // nearest first; a business without a picture of its own counts as farther (its screens have less to show)
    const hero = this.pins.hero
    let films = 0
    for (const s of this.list) if (s.want && s.items.some((it) => it.kind === 'film')) films++
    cand.sort((a, b) => Number(b.b.slug === hero) - Number(a.b.slug === hero) || rank(b.b) - rank(a.b) || a.dist * (a.b.image ? 1 : 1.7) - b.dist * (b.b.image ? 1 : 1.7))
    for (const p of cand) {
      if (n >= MAX) break
      let placed: { stemH: number; left: boolean; bx: [number, number, number, number] } | null = null
      for (const stemH of STEMS) {
        for (const left of [false, true]) {
          const bx = this.boxFor(p, stemH, left)
          if (this.fits(bx, taken, p.x, p.y)) { placed = { stemH, left, bx }; break }
        }
        if (placed) break
      }
      if (!placed) continue
      let items = this.items(p.b)
      if (films >= VIDEOS && items.some((it) => it.kind === 'film')) items = items.filter((it) => it.kind !== 'film')
      if (!items.length) continue
      if (items.some((it) => it.kind === 'film')) films++
      const start = Math.max(0, items.findIndex((it) => it.kind === 'film'))
      const s = this.make(p, items, start, placed.stemH, placed.left, now)
      this.boxFor(p, s.stemH, s.left, s.box)
      this.list.push(s)
      taken.push(placed.bx)
      taken.push([p.x - 3, placed.bx[3], p.x + 3, p.y])
      n++
    }
    this.videos()
  }

  update() {
    if (!this.on && this.list.length === 0) return
    const now = performance.now()
    const dt = Math.min(0.1, (now - this.lastT) / 1000)
    this.lastT = now
    if (this.on && now - this.lastPick > 300) { this.lastPick = now; this.pick(now) }
    const ek = 1 - Math.exp(-dt * 5), ekOut = 1 - Math.exp(-dt * 14)
    let gone = false
    for (const s of this.list) {
      const len = s.items.length
      if (!s.body) {
        // waiting for the media of its first item; an item that will not load is passed over, a business with none is left alone
        const n = s.next
        if (!this.on || !s.want) { /* leaving */ }
        else if (n && n.state === 1) { this.show(s, n, now); s.t0 = now - ((s.seq * 1450) % 2900) }
        else if (!n || n.state === 2 || now - n.t0 > 7000) {
          if (n) this.drop(n.body)
          s.next = null
          s.fails++
          if (s.fails >= Math.min(len, 4)) { s.want = false; this.dead.add(s.p.b.slug) }
          else this.prepare(s, ((n ? n.i : s.i) + 1) % len, now)
        }
      } else if (this.on && s.want && len > 1 && s.items[s.i].kind !== 'film') {
        // (a film that plays stays; a picture that stands in for a film not loaded yet gives way to it)
        // next item, in the order it happened, prepared while this one shows
        const it = s.items[s.i]
        const dwell = it.kind === 'film' ? DWELL_FILM : DWELL
        const age = now - s.t0
        if (!s.next && age > dwell * 0.45) { const j = (s.i + 1 + s.skip) % len; if (j !== s.i) this.prepare(s, j, now); else s.skip = 0 }
        if (s.next && age > dwell) {
          if (s.next.state === 1) this.show(s, s.next, now)
          else if (s.next.state === 2 || now - s.next.t0 > 8000) { this.drop(s.next.body); s.next = null; s.skip = (s.skip + 1) % len; s.t0 = now - dwell * 0.5 }
        }
      }
      const target = this.on && s.want && s.body ? 1 : 0
      if (s.alpha !== target) {
        s.alpha += (target - s.alpha) * (target ? ek : ekOut)
        if (target === 1 && s.alpha > 0.995) s.alpha = 1
        if (target === 0 && s.alpha < 0.01) s.alpha = 0
      }
      if (s.alpha === 0 && !s.want) { gone = true; continue }
      if (s.body?.tick) { const it = s.items[s.i]; s.body.tick((now - s.t0) / (it.kind === 'film' ? DWELL_FILM : DWELL), now - s.t0) }
      const p = s.p
      const y = p.y + (1 - s.alpha) * 20
      if (Math.abs(p.x - s.tx) > 0.04 || Math.abs(y - s.ty) > 0.04) { s.tx = p.x; s.ty = y; s.el.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)' }
      const op = Math.round(s.alpha * 100) / 100
      if (op !== s.op) { s.op = op; s.el.style.opacity = String(op) }
      this.boxFor(p, s.stemH, s.left, s.box)
      s.sbox[0] = p.x - 3; s.sbox[1] = p.y - s.stemH; s.sbox[2] = p.x + 3; s.sbox[3] = p.y - 32
    }
    // gone screens leave the DOM
    if (gone) this.list = this.list.filter((s) => {
      if (s.alpha > 0 || s.want) return true
      if (s.next) this.drop(s.next.body)
      if (s.body) this.drop(s.body)
      s.p.host = false
      s.p.el.classList.remove('cs-host')
      s.el.remove()
      return false
    })
    this.cost.ms += performance.now() - now
    this.cost.n++
  }
}

// dev only: a saved edit of this file must not reload the page mid-pitch (the world would start cold); a reload picks the new code up
if (import.meta.hot) import.meta.hot.accept()
