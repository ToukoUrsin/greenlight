// The architecture view: white stage slabs standing on a white floor, one light rail in front of them, real items riding it and changing at every stage.
// Halfway between flat step cards and a 3D machine (Touko 16:48 EET 3.12.2026). One WebGL canvas per mounted view; it only draws while on.
// Layout comes from the flows (columns by longest path) and the lane numbers (parallel stations in one column: short lanes that split and rejoin).
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PipeStage, PipeFlow } from './types'

const SX = 2.7 // column pitch
const SX_LANES = 1.4 // more room next to a column of parallel lanes
const SLAB_W = 2.3
const LANE_H = 0.8 // the short slab of a parallel lane
const SLAB_T = 0.16
const LEAN = 0.1 // slabs lean back a little
const LANE_DOCK = 0.65 // the same in front of a short lane slab
const LANE_CARD = 0.58 // items on the parallel lanes are smaller
const BELT_Y = 0.09
const BELT_W = 0.2
const SPEED = 1.5 // units a second
const MAX_ITEMS = 300
const GRID = 10 // atlas cells per side
const CELL = 160
const EASE_MS = 900

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 8; i++) {
      const fx = ((ax * t + bx) * t + cx) * t - x
      const d = (3 * ax * t + 2 * bx) * t + cx
      if (Math.abs(d) < 1e-6) break
      t -= fx / d
    }
    return ((ay * t + by) * t + cy) * t
  }
}
const ease = bezier(0.2, 0.8, 0.2, 1)
function rng(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
/** equal arc length samples of a curve, for cheap position lookups every frame */
class Path {
  n: number; len: number; pts: Float32Array
  constructor(curve: THREE.Curve<THREE.Vector3>, n = 72) {
    this.n = n; this.len = curve.getLength(); this.pts = new Float32Array((n + 1) * 3)
    const v = new THREE.Vector3()
    for (let i = 0; i <= n; i++) { curve.getPointAt(i / n, v); this.pts[i * 3] = v.x; this.pts[i * 3 + 1] = v.y; this.pts[i * 3 + 2] = v.z }
  }
  at(d: number, out: THREE.Vector3) {
    const f = Math.min(0.99999, Math.max(0, d / this.len)) * this.n, i = Math.floor(f), k = f - i, p = this.pts, o = i * 3
    out.set(p[o] + (p[o + 3] - p[o]) * k, p[o + 1] + (p[o + 4] - p[o + 1]) * k, p[o + 2] + (p[o + 5] - p[o + 2]) * k)
    return out
  }
  dir(d: number, out: THREE.Vector3) {
    const f = Math.min(0.99999, Math.max(0, d / this.len)) * this.n, i = Math.floor(f), p = this.pts, o = i * 3
    return out.set(p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]).normalize()
  }
}

/** the rail from one dock to the next: straight, with one soft shift sideways when the lanes differ */
class Seg extends THREE.Curve<THREE.Vector3> {
  constructor(private xa: number, private za: number, private xb: number, private zb: number, private t0 = 0.1, private t1 = 0.9) { super() }
  getPoint(t: number, target = new THREE.Vector3()) {
    const u = Math.min(1, Math.max(0, (t - this.t0) / (this.t1 - this.t0)))
    return target.set(this.xa + (this.xb - this.xa) * t, 0, this.za + (this.zb - this.za) * (u * u * (3 - 2 * u)))
  }
}
/** sweep a flat profile (sideways, up) along a curve; counter clockwise profile, flat shaded edges */
function sweep(curve: THREE.Curve<THREE.Vector3>, profile: [number, number][], uPer: number, segLen = 0.14) {
  const len = curve.getLength(), n = Math.max(4, Math.ceil(len / segLen)), ne = profile.length
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []
  const P = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3()
  for (let i = 0; i <= n; i++) {
    curve.getPointAt(i / n, P); curve.getTangentAt(i / n, T); S.set(-T.z, 0, T.x).normalize(); U.crossVectors(S, T).normalize()
    for (let k = 0; k < ne; k++) {
      const a = profile[k], b = profile[(k + 1) % ne], ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1, nx = ey / el, ny = -ex / el
      for (let w = 0; w < 2; w++) { const q = w ? b : a; pos.push(P.x + S.x * q[0] + U.x * q[1], P.y + S.y * q[0] + U.y * q[1], P.z + S.z * q[0] + U.z * q[1]); nor.push(S.x * nx + U.x * ny, S.y * nx + U.y * ny, S.z * nx + U.z * ny); uv.push(((i / n) * len) / uPer, w) }
    }
  }
  const rs = ne * 2
  for (let i = 0; i < n; i++) for (let k = 0; k < ne; k++) { const a = i * rs + k * 2, b = a + 1, c = a + rs, d = c + 1; idx.push(a, c, b, b, c, d) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
  return g
}

/** What an item looks like. A stage hands on what it makes, so the item changes its form at every stage. Read from the stage (id, label, unit),
 *  or said by the thumb itself: "chip:the query", "line:the words", "biz:photo.jpg|Name", "face:photo.jpg", "price:EUR 99", "film:frame.jpg" ... */
type Kind = 'photo' | 'chip' | 'page' | 'biz' | 'sheet' | 'face' | 'price' | 'line' | 'text' | 'grey' | 'frame' | 'tick' | 'film'
const KINDS: [RegExp, Kind][] = [
  [/\bsearch|quer/, 'chip'], [/page|\bread|crawl/, 'page'], [/judg|kept|keep|filter|business/, 'biz'], [/dossier/, 'sheet'], [/people|person|contact/, 'face'],
  [/price|checkout|paid|\bpay|\btax|offer|\beur/, 'price'], [/licen|\bkey|webhook|sign|event/, 'text'], [/\bline|script|pitch/, 'line'], [/block|blender/, 'grey'],
  [/critic|review|product|motion|brand/, 'tick'], [/finish|film|4k/, 'film'], [/research|model|render|shot|revis|\bads?\b/, 'frame'],
]
const EXPLICIT = /^(photo|chip|page|biz|sheet|face|price|line|text|grey|frame|tick|film):([\s\S]*)$/
const IS_SRC = /\.(jpe?g|png|webp|avif|gif|svg)(\?|#|$)|^(data:|blob:|https?:|\.{0,2}\/)/i
interface Station {
  stage: PipeStage; col: number; x: number; z: number; h: number; slab: THREE.Mesh
  el: HTMLDivElement; numEl: HTMLSpanElement | null; unitEl: HTMLSpanElement | null; labelEl: HTMLDivElement
  shown: number; from: number; to: number; t0: number; mix: number; hopT0: number; css: string
}
interface FlowRT { flow: PipeFlow; from: number; to: number; path: Path; acc: number; cells: number[]; n: number; last: boolean; rand: () => number; back: boolean; drops: boolean; scale: number }
interface Item { f: number; d: number; cell: number; drop: boolean; mode: 0 | 1; age: number; hold: number; life: number; px: number; py: number; pz: number }
interface Cam { yaw: number; pitch: number; dist: number; tx: number; ty: number; tz: number }

const CARD_VERT = /* glsl */ `
attribute vec4 aPos; attribute vec4 aFx; uniform float uSize; varying vec2 vUv; varying vec4 vFx;
void main() {
  vUv = uv; vFx = aFx;
  vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
  float c = cos(aFx.z), s = sin(aFx.z);
  vec2 p = (position.xy + vec2(0.0, 0.5)) * uSize * aPos.w; // the instance stands on its bottom edge
  mv.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  gl_Position = projectionMatrix * mv;
}`
const CARD_FRAG = /* glsl */ `
uniform sampler2D uAtlas; uniform float uGrid; varying vec2 vUv; varying vec4 vFx;
void main() {
  float cell = floor(vFx.x + 0.5);
  vec2 cxy = vec2(mod(cell, uGrid), floor(cell / uGrid));
  vec2 auv = (cxy + vec2(vUv.x, 1.0 - vUv.y)) / uGrid;
  vec4 t = texture2D(uAtlas, vec2(auv.x, 1.0 - auv.y));
  float grey = clamp(-vFx.w, 0.0, 1.0);
  vec3 col = mix(t.rgb, vec3(dot(t.rgb, vec3(0.299, 0.587, 0.114)) * 0.45 + 0.42), grey);
  gl_FragColor = vec4(col, t.a * vFx.y);
  if (gl_FragColor.a < 0.04) discard;
  #include <colorspace_fragment>
}`
const QUAD_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tMap; uniform vec2 uDir; varying vec2 vUv;
void main() {
  float a = texture2D(tMap, vUv).a * 0.2270270270;
  a += (texture2D(tMap, vUv + uDir * 1.3846153846).a + texture2D(tMap, vUv - uDir * 1.3846153846).a) * 0.3162162162;
  a += (texture2D(tMap, vUv + uDir * 3.2307692308).a + texture2D(tMap, vUv - uDir * 3.2307692308).a) * 0.0702702703;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`
const GROUND_VERT = /* glsl */ `uniform mat4 uLight; varying vec2 vUv; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vec4 l = uLight * w; vUv = l.xy * 0.5 + 0.5; gl_Position = projectionMatrix * viewMatrix * w; }`
const GROUND_FRAG = /* glsl */ `
uniform sampler2D tTight; uniform sampler2D tSoft; uniform vec3 uInk; varying vec2 vUv;
void main() {
  float a = texture2D(tTight, vUv).a * 0.07 + texture2D(tSoft, vUv).a * 0.15;
  a *= step(0.0, vUv.x) * step(vUv.x, 1.0) * step(0.0, vUv.y) * step(vUv.y, 1.0);
  gl_FragColor = vec4(uInk, a);
  #include <colorspace_fragment>
}`


function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape(), x0 = -w / 2, x1 = w / 2
  s.moveTo(x0 + r, 0); s.lineTo(x1 - r, 0); s.quadraticCurveTo(x1, 0, x1, r); s.lineTo(x1, h - r); s.quadraticCurveTo(x1, h, x1 - r, h)
  s.lineTo(x0 + r, h); s.quadraticCurveTo(x0, h, x0, h - r); s.lineTo(x0, r); s.quadraticCurveTo(x0, 0, x0 + r, 0)
  return s
}
/** CSS matrix3d that maps a w x h box (origin top left) onto four screen points: top left, top right, bottom right, bottom left */
function quadCss(w: number, h: number, p: number[][]) {
  const [x0, y0] = p[0], [x1, y1] = p[1], [x2, y2] = p[2], [x3, y3] = p[3]
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3
  const f = (n: number) => (Math.abs(n) < 1e-7 ? '0' : n.toFixed(7))
  return 'matrix3d(' + [f(a / w), f(d / w), '0', f(g / w), f(b / h), f(e / h), '0', f(k / h), '0', '0', '1', '0', x0.toFixed(2), y0.toFixed(2), '0', '1'].join(',') + ')'
}

export class PipesEngine {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(17, 1, 0.5, 600)
  private world = new THREE.Group()
  private built: { dispose(): void }[] = []
  private stations: Station[] = []
  private flows: FlowRT[] = []
  private items: Item[] = []
  private cards: THREE.Mesh | null = null
  private cardPos!: THREE.InstancedBufferAttribute
  private cardFx!: THREE.InstancedBufferAttribute
  private cardGeo!: THREE.InstancedBufferGeometry
  private beltMat: THREE.MeshStandardMaterial | null = null
  private atlasCanvas = document.createElement('canvas')
  private atlas: THREE.CanvasTexture
  private atlasKeys: string[] = []
  private atlasDirty = false
  private atlasGen = 0
  private ribs: THREE.CanvasTexture
  private env: THREE.Texture
  private topo = ''
  private active: string | null = null
  private tone: 'ink' | 'paid' = 'ink'
  private on = false
  private raf = 0
  private last = 0
  private time = 0
  private shownOnce = false
  private w = 0
  private slabH = 3.0
  private slabW = SLAB_W // wider in a strip, so a label stays on one line
  private sx = SX
  private card = 1.2
  private laneZ = 1.25
  private pitch = 0.45
  private strip = false // a wide low box: lower slabs, smaller items, no unit lines
  private data: [PipeStage[], PipeFlow[]] | null = null
  private paidOf: number[] = []
  private u = 100 // screen pixels for one unit of the farthest slab: the labels are laid out at this scale, so their type keeps its real size
  private h = 0
  private ro: ResizeObserver
  private camFrom: Cam = { yaw: -0.2, pitch: 0.5, dist: 30, tx: 0, ty: 1, tz: 0 }
  private camTo: Cam = { ...this.camFrom }
  private camNow: Cam = { ...this.camFrom }
  private camT0 = -1e9
  private fitPts: THREE.Vector3[] = []
  private paid = new THREE.Color('#0E9F4F')
  private frames: number[] = []
  private cost = 0
  private disposed = false
  private v = new THREE.Vector3()
  private v2 = new THREE.Vector3()

  constructor(private host: HTMLElement, private labels: HTMLElement) {
    const paid = getComputedStyle(host).getPropertyValue('--l-paid').trim()
    if (paid) this.paid.set(paid)
    const r = (this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' }))
    r.setClearColor(0x000000, 0)
    r.toneMapping = THREE.NeutralToneMapping
    r.toneMappingExposure = 1.0
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    const c = r.domElement
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    host.appendChild(c)
    const pm = new THREE.PMREMGenerator(r)
    this.env = pm.fromScene(new RoomEnvironment(), 0.04).texture
    pm.dispose()
    this.scene.environment = this.env
    this.scene.environmentIntensity = 0.7
    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(-5, 9, 9)
    this.scene.add(key, new THREE.HemisphereLight(0xffffff, 0xd4d7dd, 0.6))
    this.scene.add(this.world)
    this.atlasCanvas.width = this.atlasCanvas.height = GRID * CELL
    this.atlas = new THREE.CanvasTexture(this.atlasCanvas)
    this.atlas.colorSpace = THREE.SRGBColorSpace
    this.atlas.anisotropy = 4
    // fine ribs of the rail
    const rc = document.createElement('canvas'); rc.width = 64; rc.height = 4
    const r2 = rc.getContext('2d')!, rg = r2.createLinearGradient(0, 0, 64, 0)
    rg.addColorStop(0, '#E9E9EB'); rg.addColorStop(0.38, '#E6E6E9'); rg.addColorStop(0.5, '#D2D3D7'); rg.addColorStop(0.62, '#E6E6E9'); rg.addColorStop(1, '#E9E9EB')
    r2.fillStyle = rg; r2.fillRect(0, 0, 64, 4)
    this.ribs = new THREE.CanvasTexture(rc); this.ribs.colorSpace = THREE.SRGBColorSpace; this.ribs.wrapS = THREE.RepeatWrapping; this.ribs.anisotropy = 8
    document.fonts?.ready.then(() => { if (!this.disposed && this.atlasKeys.length) { this.atlasKeys = []; this.loadAtlas(); if (!this.on) this.still() } })
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
  }

  /** frames a second over the last 2 s of drawing; 0 when stopped */
  fps() { const f = this.frames; return !this.on || f.length < 2 ? 0 : ((f.length - 1) * 1000) / (f[f.length - 1] - f[0]) }
  /** our own main thread time for one frame, in ms (smoothed) */
  ms() { return this.cost }
  /** share of the last frames that took longer than 20 ms */
  slow() { const f = this.frames; let n = 0; for (let i = 1; i < f.length; i++) if (f[i] - f[i - 1] > 20) n++; return f.length > 1 ? n / (f.length - 1) : 0 }

  setData(stages: PipeStage[], flows: PipeFlow[]) {
    if (this.disposed) return
    const topo = JSON.stringify([stages.map((s) => [s.id, s.lane ?? 0, s.count != null]), flows.map((f) => [f.from, f.to, (f.drop ?? 0) > 0])])
    const fresh = topo !== this.topo
    this.data = [stages, flows]
    if (fresh) { this.topo = topo; this.build(stages, flows) } else this.soft(stages, flows)
    this.loadAtlas()
    if (fresh) this.prefill()
    if (!this.on) this.still()
  }
  setActive(id: string | null) {
    if (id === this.active) return
    this.active = id
    const st = this.stations.find((s) => s.stage.id === id)
    if (st && st.stage.count != null && this.shownOnce) { st.from = 0; st.to = st.stage.count; st.t0 = this.time }
    this.markLabels()
    if (!this.on) this.still()
  }
  setTone(tone: 'ink' | 'paid') {
    if (tone === this.tone) return
    this.tone = tone
    const lastSt = this.stations[this.stations.length - 1]
    if (lastSt) { lastSt.hopT0 = tone === 'paid' ? this.time : -1e9; lastSt.el.classList.toggle('is-paid', tone === 'paid') }
    if (!this.on) this.still()
  }
  setOn(on: boolean) {
    if (on === this.on || this.disposed) return
    this.on = on
    if (on) {
      this.resize()
      if (!this.shownOnce) {
        this.shownOnce = true
        for (const s of this.stations) if (s.stage.count != null) { s.from = 0; s.to = s.stage.count; s.t0 = this.time + s.col * 0.12 }
      }
      this.last = performance.now(); this.frames.length = 0
      this.raf = requestAnimationFrame(this.frame)
    } else cancelAnimationFrame(this.raf)
  }
  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.clear()
    this.atlas.dispose(); this.env.dispose(); this.ribs.dispose()
    this.renderer.dispose(); this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
    this.labels.replaceChildren()
  }

  /** fill the rails so the first frame already flows */
  private prefill() { this.flows.forEach((f, fi) => { const gap = SPEED / this.rate(f); for (let d = f.path.len - gap * f.rand(); d > 0; d -= gap) this.spawn(fi, d) }) }
  private rebuild() { if (!this.data) return; this.build(this.data[0], this.data[1]); this.loadAtlas(); this.prefill() }

  private clear() {
    for (const d of this.built) d.dispose()
    this.built = []
    this.world.clear()
    this.stations = []; this.flows = []; this.items = []; this.cards = null; this.beltMat = null
    this.labels.replaceChildren()
  }
  private keep<T extends { dispose(): void }>(x: T) { this.built.push(x); return x }
  /** items a second on screen: real proportions, pressed together at the top so big cards never pile up */
  private rate(f: FlowRT) { const r = Math.max(0.05, f.flow.rate); return Math.min(1.15, r <= 0.7 ? r : 0.7 + (r - 0.7) * 0.12) * (f.scale < 1 && !f.back ? 0.6 : 1) }

  /** how long the last build took on the main thread (geometry, shadow bake, shader compile), ms */
  buildMs = 0
  private build(stages: PipeStage[], flows: PipeFlow[]) {
    const b0 = performance.now()
    this.clear()
    if (!stages.length) return
    const idx = new Map(stages.map((s, i) => [s.id, i] as const))
    const ok = flows.filter((f) => idx.has(f.from) && idx.has(f.to) && f.from !== f.to)
    // columns: longest path over the forward flows
    const col: number[] = []
    stages.forEach((s, i) => {
      const preds = ok.filter((f) => f.to === s.id && idx.get(f.from)! < i)
      if (preds.length) col[i] = Math.max(...preds.map((f) => col[idx.get(f.from)!] + 1))
      else if (i === 0) col[i] = 0
      else { const a = s.lane ?? 0, b = stages[i - 1].lane ?? 0; col[i] = col[i - 1] + (a !== 0 && b !== 0 && a !== b ? 0 : 1) }
      // only stages with their own lane numbers stand side by side; anything else that lands on a taken column moves one on, so the path stays one row
      while (stages.some((q, j) => j < i && col[j] === col[i] && !((q.lane ?? 0) !== 0 && (s.lane ?? 0) !== 0 && q.lane !== s.lane))) col[i]++
    })
    const ncol = Math.max(...col) + 1
    const X: number[] = [], Z: number[] = [], Hs: number[] = [], D: number[] = []
    const per = Array.from({ length: ncol }, (_, c) => stages.map((_, i) => i).filter((i) => col[i] === c).sort((a, b) => (stages[a].lane ?? 0) - (stages[b].lane ?? 0) || a - b))
    const cx: number[] = [0]
    for (let c = 1; c < ncol; c++) cx[c] = cx[c - 1] + this.sx + (per[c].length > 1 || per[c - 1].length > 1 ? SX_LANES : 0)
    let front = this.laneZ
    per.forEach((ids, c) => {
      // parallel lanes: short slabs one behind the other, far enough apart that the camera sees every rail
      const n = ids.length, h = n > 1 ? (ids.some((q) => stages[q].count != null) ? 1.75 : LANE_H) : this.slabH, gap = h * 2.1 + LANE_DOCK + 0.05
      ids.forEach((i, j) => {
        X[i] = cx[c] - cx[ncol - 1] / 2; Z[i] = (j - (n - 1) / 2) * gap; Hs[i] = h; D[i] = n > 1 ? LANE_DOCK : this.laneZ
        front = Math.max(front, Z[i] + D[i])
      })
    })

    // slabs: one white rounded slab for every stage, leaning back a little; label and count are printed on its face
    const slabMat = this.keep(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.75 }))
    const geos = new Map<number, THREE.BufferGeometry>()
    this.fitPts = []
    stages.forEach((stage, i) => {
      const h = Hs[i]
      let g = geos.get(h)
      if (!g) { g = this.keep(new THREE.ExtrudeGeometry(roundedRect(this.slabW, h, 0.16), { depth: SLAB_T, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 4, curveSegments: 12 })); g.translate(0, 0.03, -SLAB_T / 2); geos.set(h, g) }
      const slab = new THREE.Mesh(g, slabMat); slab.position.set(X[i], 0, Z[i]); slab.rotation.x = -LEAN; this.world.add(slab)
      this.fitPts.push(new THREE.Vector3(X[i] - this.slabW / 2, 0, Z[i]), new THREE.Vector3(X[i] + this.slabW / 2, 0, Z[i]), new THREE.Vector3(X[i] - this.slabW / 2, h + 0.4, Z[i]), new THREE.Vector3(X[i] + this.slabW / 2, h + 0.4, Z[i]), new THREE.Vector3(X[i] - this.slabW / 2, 0, Z[i] + D[i] + 0.5), new THREE.Vector3(X[i] + this.slabW / 2, 0, Z[i] + D[i] + 0.5))
      const el = document.createElement('div'); el.className = 'gl-pipes-st' + (h < this.slabH ? ' is-short' : '') + (stage.count == null ? ' no-num' : '')
      el.style.width = 2 * this.slabW * this.u + 'px'; el.style.height = 2 * h * this.u + 'px'
      let numEl: HTMLSpanElement | null = null, unitEl: HTMLSpanElement | null = null
      const inner = document.createElement('div'); inner.className = 'gl-pipes-in'
      const labelEl = document.createElement('div'); labelEl.className = 'gl-pipes-l' + (stage.label.length > 17 ? ' is-long' : ''); labelEl.textContent = stage.label; labelEl.style.setProperty('--c', String(Math.max(8, stage.label.length)))
      inner.append(labelEl)
      if (stage.count != null) {
        numEl = document.createElement('span'); numEl.className = 'gl-pipes-num'; numEl.textContent = (this.shownOnce ? stage.count : 0).toLocaleString('en-US')
        unitEl = document.createElement('span'); unitEl.className = 'gl-pipes-unit'; unitEl.textContent = stage.unit ?? ''
        // a long number is set smaller so it stays on its slab
        numEl.style.setProperty('--k', String(Math.min(1, 3.3 / Math.max(1, stage.count.toLocaleString('en-US').replace(/[.,]/g, '').length + 0.4 * (stage.count.toLocaleString('en-US').match(/[.,]/g)?.length ?? 0)))))
        inner.append(numEl, unitEl)
      }
      el.append(inner); this.labels.append(el)
      const done = this.shownOnce ? stage.count ?? 0 : 0
      this.stations.push({ stage, col: col[i], x: X[i], z: Z[i], h, slab, el, numEl, unitEl, labelEl, shown: done, from: done, to: done, t0: -1e9, mix: this.active == null || this.active === stage.id ? 1 : 0, hopT0: -1e9, css: '' })
    })

    // rails: a low ribbed belt from dock to dock; a flow back to an earlier stage is a thin return rail along the front
    const belt: THREE.BufferGeometry[] = [], rail: THREE.BufferGeometry[] = []
    const seen = new Map<string, Path>()
    ok.forEach((flow, fi) => {
      const key = flow.from + '>' + flow.to, ia = idx.get(flow.from)!, ib = idx.get(flow.to)!, back = X[ib] < X[ia] + 0.5
      // a flow back to an earlier stage draws nothing: the path stays one line, the count on the slab says it
      if (back) return
      let path = seen.get(key)
      if (!path) {
        // lanes run straight and parallel in front of their slabs; the split and the rejoin are short
        const out = per[col[ib]].length > 1, inn = per[col[ia]].length > 1
        const curve = new Seg(X[ia], Z[ia] + D[ia], X[ib], Z[ib] + D[ib], out && !inn ? 0.12 : inn && !out ? 0.5 : 0.1, out && !inn ? 0.5 : inn && !out ? 0.88 : 0.9)
        const y = BELT_Y + (seen.size % 5) * 0.0015
        belt.push(sweep(curve, [[-BELT_W, 0.004], [BELT_W, 0.004], [BELT_W, y], [-BELT_W, y]], 0.16))
        path = new Path(curve, 72)
        seen.set(key, path)
      }
      this.flows.push({ flow, from: ia, to: ib, path, acc: (fi * 0.37) % 1, scale: per[col[ia]].length > 1 || per[col[ib]].length > 1 ? LANE_CARD : 1, cells: [], n: 0, last: false, rand: rng(977 + fi * 131), back: false, drops: (flow.drop ?? 0) > 0 })
    })
    if (this.flows.length) this.flows[this.flows.length - 1].last = true
    const beltMat = (this.beltMat = this.keep(new THREE.MeshStandardMaterial({ color: 0xffffff, map: this.ribs, roughness: 0.8, metalness: 0, envMapIntensity: 0.6 })))
    const add = (geosIn: THREE.BufferGeometry[], mat: THREE.Material) => {
      if (!geosIn.length) return
      const g = this.keep(mergeGeometries(geosIn, false)!)
      for (const x of geosIn) x.dispose()
      this.world.add(new THREE.Mesh(g, mat))
    }
    add(belt, beltMat); add(rail, beltMat)

    // soft shadow on the floor, baked once from the light
    const bb = new THREE.Box3()
    for (const p of this.fitPts) bb.expandByPoint(p)
    const ctr = bb.getCenter(new THREE.Vector3()).setY(0), ext = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2 + 4
    const tw = 1536, th = 1536
    const mk = () => new THREE.WebGLRenderTarget(tw, th, { depthBuffer: false })
    const raw = new THREE.WebGLRenderTarget(tw, th), tmpT = mk(), t1 = mk(), tight = this.keep(mk()), s1 = mk(), soft = this.keep(mk())
    const oc = new THREE.OrthographicCamera(-ext, ext, ext, -ext, 0.1, 120)
    oc.position.copy(ctr).add(new THREE.Vector3(-0.24, 1, -0.3).normalize().multiplyScalar(50)); oc.lookAt(ctr); oc.updateMatrixWorld()
    const black = new THREE.MeshBasicMaterial({ color: 0x000000 })
    const r = this.renderer
    this.scene.overrideMaterial = black
    r.setRenderTarget(raw); r.clear(); r.render(this.scene, oc)
    this.scene.overrideMaterial = null
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: BLUR_FRAG, uniforms: { tMap: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false }))
    const qs = new THREE.Scene(); qs.add(quad)
    const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const qm = quad.material as THREE.ShaderMaterial
    const blur = (srcT: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget, px: number) => {
      qm.uniforms.tMap.value = srcT.texture; qm.uniforms.uDir.value.set(px / tw, 0); r.setRenderTarget(tmpT); r.clear(); r.render(qs, qc)
      qm.uniforms.tMap.value = tmpT.texture; qm.uniforms.uDir.value.set(0, px / th); r.setRenderTarget(dst); r.clear(); r.render(qs, qc)
    }
    blur(raw, t1, 1.5); blur(t1, tight, 3.5); blur(tight, s1, 9); blur(s1, soft, 18)
    r.setRenderTarget(null)
    raw.dispose(); tmpT.dispose(); t1.dispose(); s1.dispose(); black.dispose(); quad.geometry.dispose(); qm.dispose()
    const light = new THREE.Matrix4().multiplyMatrices(oc.projectionMatrix, oc.matrixWorldInverse)
    const groundMat = this.keep(new THREE.ShaderMaterial({ vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG, uniforms: { tTight: { value: tight.texture }, tSoft: { value: soft.texture }, uInk: { value: new THREE.Color(0x1a1d24) }, uLight: { value: light } }, transparent: true, depthWrite: false, toneMapped: false }))
    const ground = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(ext * 2.4, ext * 2.4)), groundMat)
    ground.rotation.x = -Math.PI / 2; ground.position.copy(ctr); ground.renderOrder = -1
    this.world.add(ground)

    // items: camera facing cards that stand on the rail
    const cg = (this.cardGeo = this.keep(new THREE.InstancedBufferGeometry()))
    const plane = new THREE.PlaneGeometry(1, 1)
    cg.index = plane.index; cg.setAttribute('position', plane.getAttribute('position')); cg.setAttribute('uv', plane.getAttribute('uv'))
    this.cardPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ITEMS * 4), 4); this.cardPos.setUsage(THREE.DynamicDrawUsage)
    this.cardFx = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ITEMS * 4), 4); this.cardFx.setUsage(THREE.DynamicDrawUsage)
    cg.setAttribute('aPos', this.cardPos); cg.setAttribute('aFx', this.cardFx); cg.instanceCount = 0
    const cardMat = this.keep(new THREE.ShaderMaterial({ vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, uniforms: { uAtlas: { value: this.atlas }, uGrid: { value: GRID }, uSize: { value: this.card } }, alphaToCoverage: true, toneMapped: false }))
    this.cards = new THREE.Mesh(cg, cardMat); this.cards.frustumCulled = false; this.world.add(this.cards)

    this.atlasKeys = []
    this.markLabels()
    this.aim()
    const lastSt = this.stations[this.stations.length - 1]
    if (lastSt && this.tone === 'paid') lastSt.el.classList.add('is-paid')
    this.renderer.compile(this.scene, this.camera)
    this.buildMs = performance.now() - b0
  }

  private soft(stages: PipeStage[], flows: PipeFlow[]) {
    const by = new Map(stages.map((s) => [s.id, s] as const))
    for (const st of this.stations) {
      const s = by.get(st.stage.id); if (!s) continue
      if (s.label !== st.stage.label) st.labelEl.textContent = s.label
      if (st.unitEl && (s.unit ?? '') !== (st.stage.unit ?? '')) st.unitEl.textContent = s.unit ?? ''
      if (s.count != null && s.count !== st.stage.count && this.shownOnce) { st.from = Math.max(0, st.shown); st.to = s.count; st.t0 = this.time }
      st.stage = s
    }
    let i = 0
    for (const f of flows) { const rt = this.flows[i]; if (rt && rt.flow.from === f.from && rt.flow.to === f.to) { rt.flow = f; i++ } }
  }

  /** what a stage hands on, read from its id, label and unit */
  private kindOf(st: PipeStage): Kind { const s = (st.id + ' ' + st.label + ' ' + (st.unit ?? '')).toLowerCase(); for (const [re, k] of KINDS) if (re.test(s)) return k; return 'photo' }
  private wordOf(st: PipeStage, kind: Kind) {
    const l = st.label.trim(), u = (st.unit ?? '').trim()
    if (kind === 'price') { const m = l.match(/(EUR|€)\s?[\d.,]*\d/i); return m ? m[0] : st.count != null ? (/eur|€/i.test(u) ? 'EUR ' + st.count : st.count + (u ? ' ' + u : '')) : l }
    return kind === 'text' ? (u && u.length <= 12 ? u : l) : ''
  }
  /** every kind of item of every flow, drawn once into one texture: cell = kind + picture + words (+ the paid look for the last flow) */
  private loadAtlas() {
    const keys: string[] = []
    const cellOf = (k: string) => { let c = keys.indexOf(k); if (c < 0 && keys.length < GRID * GRID) { keys.push(k); c = keys.length - 1 } return c }
    const leaves = new Set(this.flows.map((f) => f.from))
    this.paidOf = []
    for (const rt of this.flows) {
      const st = this.stations[rt.from].stage, end = this.stations[rt.to].stage
      // the film comes out of the last stage: a flow into a last stage that makes films carries the film tile
      const auto: Kind = !leaves.has(rt.to) && this.kindOf(end) === 'film' ? 'film' : this.kindOf(st)
      const list = (rt.flow.thumbs ?? []).slice(0, 6)
      const specs = (list.length ? list : ['']).map((th) => {
        const m = EXPLICIT.exec(th)
        let kind: Kind = m ? (m[1] as Kind) : auto, src = '', text = ''
        for (const part of (m ? m[2] : th).split('|')) { const p = part.trim(); if (!p) continue; if (IS_SRC.test(p)) src = p; else text = p }
        if (!m && !src && kind === 'photo') kind = 'text'
        if (!text && (kind === 'price' || kind === 'text')) text = this.wordOf(st, kind)
        return kind + '\n' + src + '\n' + text + '\n'
      })
      rt.cells = specs.map(cellOf).filter((c) => c >= 0)
      if (rt.last) for (const c of rt.cells) { const p = cellOf(keys[c] + 'paid'); if (p >= 0) this.paidOf[c] = p }
    }
    if (keys.join('|') === this.atlasKeys.join('|')) return
    this.atlasKeys = keys
    const gen = ++this.atlasGen, ctx = this.atlasCanvas.getContext('2d')!
    ctx.clearRect(0, 0, GRID * CELL, GRID * CELL)
    keys.forEach((k, c) => {
      const [kind, src, text, flag] = k.split('\n')
      this.drawCell(ctx, c, kind as Kind, null, text, flag === 'paid')
      if (!src) return
      const img = new Image(); img.crossOrigin = 'anonymous'; img.decoding = 'async'
      img.onload = () => { if (gen !== this.atlasGen || this.disposed) return; this.drawCell(ctx, c, kind as Kind, img, text, flag === 'paid'); this.atlasDirty = true; if (!this.on) this.still() }
      img.src = src
    })
    this.atlasDirty = true
  }
  private drawCell(ctx: CanvasRenderingContext2D, c: number, kind: Kind, img: HTMLImageElement | null, text: string, paid: boolean) {
    const S = CELL, P = 13, ink = '#0B0B0C', soft = '#E2E3E7'
    ctx.save(); ctx.translate((c % GRID) * S, Math.floor(c / GRID) * S)
    ctx.beginPath(); ctx.rect(0, 0, S, S); ctx.clip(); ctx.clearRect(0, 0, S, S)
    const rr = (x: number, y: number, w: number, h: number, r: number) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath() }
    const outline = () => { if (kind === 'face') { ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2) } else if (kind === 'sheet') rr(22, 5, S - 44, S - 10, 9); else rr(5, 5, S - 10, S - 10, kind === 'chip' ? 30 : 16) }
    const font = (w: number, px: number) => { ctx.font = w + ' ' + px + "px 'Inter Tight Var', 'Inter Var', system-ui, sans-serif" }
    const pic = (x: number, y: number, w: number, h: number, r: number, grey = false) => {
      ctx.save(); rr(x, y, w, h, r); ctx.clip()
      if (img) {
        const a = w / h, ia = img.naturalWidth / img.naturalHeight; let sw = img.naturalWidth, sh = img.naturalHeight
        if (ia > a) sw = sh * a; else sh = sw / a
        if (grey) ctx.filter = 'grayscale(1) brightness(1.08) contrast(.85)'
        ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h); ctx.filter = 'none'
      } else { ctx.fillStyle = '#ECEDEF'; ctx.fillRect(x, y, w, h) }
      ctx.restore()
    }
    const bars = (x: number, y: number, w: number, n: number, gap = 14, hh = 7) => { ctx.fillStyle = soft; for (let i = 0; i < n; i++) { rr(x, y + i * gap, i === n - 1 ? w * 0.6 : w, hh, hh / 2); ctx.fill() } }
    /** the words as big as they fit, wrapped */
    const fit = (s: string, x: number, y: number, w: number, h: number, max: number, weight: number, align: CanvasTextAlign = 'center') => {
      const words = s.split(/\s+/); let size = max, lines: string[] = []
      for (; size >= 12; size -= 2) {
        font(weight, size); lines = []; let cur = ''
        for (const wd of words) { const n = cur ? cur + ' ' + wd : wd; if (!cur || ctx.measureText(n).width <= w) cur = n; else { lines.push(cur); cur = wd } }
        if (cur) lines.push(cur)
        if (lines.length * size * 1.12 <= h && lines.every((l) => ctx.measureText(l).width <= w)) break
      }
      ctx.fillStyle = ink; ctx.textAlign = align; ctx.textBaseline = 'middle'
      const lh = size * 1.12, top = y + (h - lines.length * lh) / 2 + lh / 2
      lines.forEach((l, i) => ctx.fillText(l, align === 'center' ? x + w / 2 : x, top + i * lh))
    }
    outline(); ctx.fillStyle = '#FFFFFF'; ctx.fill()
    if (kind === 'photo' || kind === 'frame' || kind === 'grey' || kind === 'tick' || kind === 'film') {
      pic(P, P, S - 2 * P, S - 2 * P, 8, kind === 'grey')
      if (kind === 'tick') {
        ctx.beginPath(); ctx.arc(S - 40, S - 40, 21, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill()
        ctx.beginPath(); ctx.moveTo(S - 50, S - 40); ctx.lineTo(S - 43, S - 32); ctx.lineTo(S - 30, S - 48); ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = ink; ctx.stroke()
      }
      if (kind === 'film') {
        ctx.beginPath(); ctx.arc(S / 2, S / 2, 27, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.96)'; ctx.fill()
        ctx.beginPath(); ctx.moveTo(S / 2 - 8, S / 2 - 13); ctx.lineTo(S / 2 - 8, S / 2 + 13); ctx.lineTo(S / 2 + 15, S / 2); ctx.closePath(); ctx.fillStyle = ink; ctx.fill()
      }
    } else if (kind === 'page') {
      ctx.save(); outline(); ctx.clip(); ctx.fillStyle = '#F0F1F3'; ctx.fillRect(0, 0, S, 30)
      ctx.fillStyle = '#C6C8CE'; for (const x of [20, 32, 44]) { ctx.beginPath(); ctx.arc(x, 18, 3.6, 0, Math.PI * 2); ctx.fill() }
      rr(58, 12, 82, 12, 6); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.restore()
      if (img) pic(P, 38, S - 2 * P, S - 38 - P, 5); else bars(P + 5, 48, S - 2 * P - 10, 6, 15, 7)
    } else if (kind === 'biz') {
      pic(P, P, S - 2 * P, 86, 8)
      if (text) fit(text, P + 2, 102, S - 2 * P - 4, 44, 24, 600); else bars(P + 3, 112, S - 2 * P - 6, 2, 17, 9)
    } else if (kind === 'sheet') {
      pic(34, 18, 40, 40, 6); bars(82, 24, 44, 2, 15, 7); bars(34, 72, 92, 5, 15, 7)
    } else if (kind === 'face') {
      if (img) pic(15, 15, S - 30, S - 30, (S - 30) / 2)
      else {
        ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 15, 0, Math.PI * 2); ctx.fillStyle = '#ECEDEF'; ctx.fill()
        if (text) fit(text.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(), 30, 30, S - 60, S - 60, 60, 600)
        else { ctx.save(); ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 15, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = '#C6C8CE'; ctx.beginPath(); ctx.arc(S / 2, 64, 22, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(S / 2, 142, 44, 0, Math.PI * 2); ctx.fill(); ctx.restore() }
      }
    } else if (kind === 'price') fit(text, P + 2, P, S - 2 * P - 4, S - 2 * P, 54, 700)
    else if (kind === 'chip') {
      ctx.beginPath(); ctx.arc(38, 42, 11, 0, Math.PI * 2); ctx.moveTo(46, 50); ctx.lineTo(55, 59); ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.strokeStyle = ink; ctx.stroke()
      if (text) fit(text, 24, 66, S - 46, S - 66 - 20, 26, 600, 'left'); else bars(24, 78, S - 48, 3, 21, 10)
    } else if (kind === 'line') {
      font(700, 60); ctx.fillStyle = '#C6C8CE'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('\u201C', 18, 52)
      if (text) fit(text, 20, 62, S - 40, S - 62 - 16, 26, 600, 'left'); else bars(20, 76, S - 40, 3, 21, 10)
    } else fit(text, P + 2, P, S - 2 * P - 4, S - 2 * P, 40, 600)
    outline(); ctx.lineWidth = paid ? 7 : 1.5; ctx.strokeStyle = paid ? '#' + this.paid.getHexString() : 'rgba(11,11,12,.18)'; ctx.stroke()
    ctx.restore()
  }

  private spawn(fi: number, d: number) {
    if (this.items.length >= MAX_ITEMS) return
    const f = this.flows[fi]
    const cell = f.cells.length ? f.cells[f.n++ % f.cells.length] : 0
    const drop = f.drops && f.rand() < (f.flow.drop ?? 0)
    if (drop && d > 0.5 * f.path.len) return
    const hold = d === 0 && this.active != null && this.stations[f.from].stage.id === this.active ? 0.6 : 0
    this.items.push({ f: fi, d, cell, drop, mode: 0, age: d > 0 ? 1 : 0, hold, life: 1, px: 0, py: 0, pz: 0 })
  }

  private step(dt: number) {
    const v = this.v
    this.flows.forEach((f, fi) => { f.acc += this.rate(f) * dt; while (f.acc >= 1) { f.acc -= 1; this.spawn(fi, 0) } })
    let nc = 0
    const cp = this.cardPos.array as Float32Array, cf = this.cardFx.array as Float32Array
    const paidOn = this.tone === 'paid'
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i], f = this.flows[it.f], base = f.scale
      let scale = base, alpha = 1, roll = 0, tint = 0
      it.age += dt
      if (it.mode === 0) {
        if (it.hold > 0) it.hold -= dt; else it.d += SPEED * dt
        if (it.drop && it.d >= 0.5 * f.path.len) { it.mode = 1; it.life = 1 }
        else if (it.d >= f.path.len) { this.items[i] = this.items[this.items.length - 1]; this.items.pop(); continue }
        f.path.at(it.d, v); it.px = v.x; it.py = f.back ? 0.04 : BELT_Y; it.pz = v.z
        // comes out of the stage with a small pop, goes into the next one by shrinking: it leaves as something else
        const a = Math.min(1, it.age / 0.32), pop = 1 + 2.2 * (a - 1) ** 3 + 1.2 * (a - 1) ** 2, out = Math.min(1, (f.path.len - it.d) / 0.45)
        scale = base * Math.max(0, pop) * Math.max(0, Math.min(1, out * 1.15)) // no see-through items: they grow out of a stage and shrink into the next
      }
      if (it.mode === 1) {
        // dropped: slides off the front of the rail, greys and fades
        it.life -= dt / 1.1
        if (it.life <= 0) { this.items[i] = this.items[this.items.length - 1]; this.items.pop(); continue }
        const u = 1 - it.life, e2 = 1 - (1 - u) ** 3
        it.px += SPEED * 0.35 * dt * it.life; it.pz += dt * 1.5 * it.life; it.py = Math.max(0.01, BELT_Y - e2 * BELT_Y * 1.6)
        scale = base * (1 - 0.3 * e2) * Math.min(1, it.life * 3.5); roll = -0.22 * e2; tint = -Math.min(1, u * 3)
      }
      const o = nc * 4
      cp[o] = it.px; cp[o + 1] = it.py; cp[o + 2] = it.pz; cp[o + 3] = scale
      cf[o] = paidOn && f.last ? this.paidOf[it.cell] ?? it.cell : it.cell; cf[o + 1] = alpha; cf[o + 2] = roll; cf[o + 3] = tint
      nc++
    }
    this.cardGeo.instanceCount = nc; this.cardPos.needsUpdate = true; this.cardFx.needsUpdate = true
    this.cards!.visible = nc > 0
    if (this.beltMat?.map) this.beltMat.map.offset.x -= (SPEED * dt) / 0.16
  }

  /** one fixed three quarter view with the whole machine in frame */
  private aim() {
    if (!this.stations.length || !this.w) return
    const bb = new THREE.Box3(); for (const p of this.fitPts) bb.expandByPoint(p)
    const c = bb.getCenter(new THREE.Vector3())
    const goal: Cam = { yaw: -0.13, pitch: this.pitch, dist: 30, tx: c.x, ty: c.y * 0.9, tz: c.z }
    goal.dist = this.fit(goal)
    this.pose(goal)
    let wmin = 1e9
    for (const s of this.stations) {
      s.slab.updateMatrixWorld()
      const a = this.v.set(-this.slabW / 2, s.h, 0).applyMatrix4(s.slab.matrixWorld).project(this.camera), ax = a.x, ay = a.y
      const b = this.v2.set(this.slabW / 2, s.h, 0).applyMatrix4(s.slab.matrixWorld).project(this.camera)
      wmin = Math.min(wmin, Math.hypot(((b.x - ax) * this.w) / 2, ((b.y - ay) * this.h) / 2))
    }
    this.u = Math.max(36, Math.round(wmin / this.slabW))
    this.labels.style.setProperty('--u', this.u + 'px')
    // a strip too low for label and count on every slab: the count only on the stage being talked about
    this.labels.classList.toggle('is-tight', this.strip && this.u * this.slabH * 0.7 < 104)
    for (const s of this.stations) { s.el.style.width = 2 * this.slabW * this.u + 'px'; s.el.style.height = 2 * s.h * this.u + 'px'; s.css = '' }
    this.camFrom = goal; this.camTo = goal; this.camT0 = -1e9
  }
  private pose(c: Cam) {
    const cp = Math.cos(c.pitch)
    this.camera.position.set(c.tx + c.dist * Math.sin(c.yaw) * cp, c.ty + c.dist * Math.sin(c.pitch), c.tz + c.dist * Math.cos(c.yaw) * cp)
    this.camera.lookAt(c.tx, c.ty, c.tz)
    this.camera.updateMatrixWorld()
  }
  private fit(c: Cam) {
    const m = Math.min(56, this.w * 0.03, this.h * 0.07), top = Math.max(0.3, 1 - (2 * m) / Math.max(1, this.h)), side = Math.max(0.5, 1 - (2 * m) / Math.max(1, this.w))
    const okAt = (dist: number) => {
      this.pose({ ...c, dist })
      for (const p of this.fitPts) { const n = this.v.copy(p).project(this.camera); if (Math.abs(n.x) > side || Math.abs(n.y) > top) return false }
      return true
    }
    let lo = 4, hi = 400
    for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (okAt(mid)) hi = mid; else lo = mid }
    return hi
  }
  private markLabels() {
    for (const s of this.stations) { s.el.classList.toggle('is-active', s.stage.id === this.active); s.el.classList.toggle('is-dim', this.active != null && s.stage.id !== this.active) }
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h || (w === this.w && h === this.h)) return
    this.w = w; this.h = h
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix()
    const strip = w / h > 4.2
    if (strip !== this.strip) {
      this.strip = strip; this.slabH = strip ? 1.75 : 3.0; this.slabW = strip ? 3.5 : SLAB_W; this.sx = strip ? 3.9 : SX; this.card = strip ? 0.62 : 1.2; this.laneZ = strip ? 1.0 : 1.25; this.pitch = strip ? 0.32 : 0.45
      this.labels.classList.toggle('is-strip', strip); this.rebuild()
    }
    this.aim()
    if (!this.on) this.still()
  }

  /** one still frame while stopped (after a resize or new data), so a visible but stopped view is never stale */
  private still() { if (this.w && !this.disposed && this.stations.length) this.draw(0) }

  private frame = (now: number) => {
    if (!this.on) return
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000)); this.last = now
    const f = this.frames; f.push(now); while (f.length > 2 && now - f[0] > 2000) f.shift()
    const c0 = performance.now(); this.draw(dt); this.cost += (performance.now() - c0 - this.cost) * 0.05
  }

  private draw(dt: number) {
    this.time += dt
    const t = this.time
    if (this.atlasDirty) { this.atlasDirty = false; this.atlas.needsUpdate = true }
    if (this.cards) this.step(dt)
    const k = ease((t - this.camT0) / (EASE_MS / 1000)), A = this.camFrom, B = this.camTo, c = this.camNow
    c.yaw = A.yaw + (B.yaw - A.yaw) * k; c.pitch = A.pitch + (B.pitch - A.pitch) * k; c.dist = A.dist + (B.dist - A.dist) * k
    c.tx = A.tx + (B.tx - A.tx) * k; c.ty = A.ty + (B.ty - A.ty) * k; c.tz = A.tz + (B.tz - A.tz) * k
    this.pose(c)
    // stations: the active slab lifts; labels are mapped onto the slab faces
    const v = this.v, W = this.w, H = this.h, zf = SLAB_T / 2 + 0.034
    for (const s of this.stations) {
      const want = this.active != null && s.stage.id === this.active ? 1 : 0
      s.mix += (want - s.mix) * Math.min(1, dt * 6.5)
      const hp = t - s.hopT0, hop = hp >= 0 && hp < 0.9 ? Math.sin((hp / 0.9) * Math.PI) * 0.34 * (1 - hp / 0.9) * 1.6 : 0
      s.slab.position.y = 0.26 * s.mix + hop
      s.slab.position.z = s.z + 0.1 * s.mix
      s.slab.updateMatrixWorld()
      if (s.numEl) {
        const u = Math.min(1, Math.max(0, (t - s.t0) / 0.9)), val = u >= 1 ? s.to : Math.round(s.from + (s.to - s.from) * (1 - (1 - u) ** 3))
        if (val !== s.shown) { s.shown = val; s.numEl.textContent = val.toLocaleString('en-US') }
      }
      const pts: number[][] = []
      for (const [lx, ly] of [[-this.slabW / 2, s.h + 0.03], [this.slabW / 2, s.h + 0.03], [this.slabW / 2, 0.03], [-this.slabW / 2, 0.03]]) { v.set(lx, ly, zf).applyMatrix4(s.slab.matrixWorld).project(this.camera); pts.push([(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H]) }
      const css = quadCss(2 * this.slabW * this.u, 2 * s.h * this.u, pts)
      if (css !== s.css) { s.css = css; s.el.style.transform = css }
    }
    this.renderer.render(this.scene, this.camera)
  }
}
