// The persistent 3D world of lane city: Google Photorealistic 3D Tiles (Cesium ion asset 2275207) on the whole globe in ECEF,
// one camera that flies in one continuous move between named views, a sky that turns to space with altitude, and prewarm cameras
// that keep every view of the pitch loaded so no beat waits. Overlays are DOM and read project() every frame.
import * as THREE from 'three'
import { TilesRenderer } from '3d-tiles-renderer'
import { CesiumIonAuthPlugin, GLTFExtensionsPlugin, TileCompressionPlugin } from '3d-tiles-renderer/plugins'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { DEG, R_EARTH, cartographic, ecef, enu, haversine, slerpLatLon } from './geo'

export interface Pose { lat: number; lon: number; h: number; heading: number; pitch: number; range: number }
export interface View { pose: Pose; /** degrees per second of slow orbit once there */ spin?: number; /** screen x (0..1) where the target sits */ sx?: number; sy?: number; /** tile detail of this view: resolution scale for the tile error (1 = errorTarget px at CSS size; under 1 = coarser, cheaper) */ detail?: number }

const P = new URLSearchParams(location.search)
// 16 px of tile error at 1920x1080: sharp on a projector, about 280 tiles and 320 draw calls over a whole city (10 px was 1,270 tiles,
// 1.4 GB, and the cache thrashed: 25 fps on an RTX card). Views ask for more or less through View.detail.
const ET = Number(P.get('et')) || 16
const PR_CAP = Number(P.get('pr')) || 1.5
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const easeIO = (t: number) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 }
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const angDiff = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180

interface Flight { from: Pose; to: Pose; t0: number; dur: number; peak: number; u: Float32Array; resolve: () => void; spin: number; detail: number; detail0: number; high: boolean; ghost: THREE.PerspectiveCamera | null; lr: (t: number) => number; lo: number }

export class World {
  renderer: THREE.WebGLRenderer
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(38, 16 / 9, 1, 1e9)
  tiles: TilesRenderer | null = null
  pose: Pose
  spin = 0
  /** a slow look left and right around the heading of arrival instead of turning on for ever (the view that waits for the pitch to start must not keep loading new tiles) */
  private swayAmp = 0; private swayOn = false; private swayBase = 0; private swayT0 = 0
  setSway(deg: number) { this.swayAmp = deg; if (!deg) this.swayOn = false }
  /** where on screen the target sits (0..1), eased */
  sx = 0.5; sy = 0.5
  private wantSx = 0.5; private wantSy = 0.5
  private flight: Flight | null = null
  private frameCbs = new Set<() => void>()
  private raf = 0
  private last = performance.now()
  running = false
  ready = false
  tilesLoaded = 0
  tilesFailed = ''
  private ghosts: THREE.PerspectiveCamera[] = []
  /** tile detail of the view on screen (see View.detail) and what the tiles renderer has now */
  private viewDetail = 1
  private detailNow = -1
  private texQueue: THREE.Texture[] = []
  private sky: THREE.Mesh
  private skyMat: THREE.ShaderMaterial
  private atmo: THREE.Mesh
  private atmoMat: THREE.ShaderMaterial
  private stars: THREE.Points
  private bgScene = new THREE.Scene()
  private bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  /** objects in ECEF drawn over the tiles (arcs, rings) */
  overlay = new THREE.Group()
  attributions: string[] = []
  private tmp = new THREE.Vector3()
  private tmp2 = new THREE.Vector3()
  W = 1920; H = 1080

  constructor(public el: HTMLElement, start: Pose, ionToken: string | undefined) {
    this.pose = { ...start }
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true }))
    r.setPixelRatio(Math.min(PR_CAP, window.devicePixelRatio || 1))
    r.outputColorSpace = THREE.SRGBColorSpace
    r.autoClear = false
    r.setClearColor(0x0b0d0c, 1)
    r.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    el.appendChild(r.domElement)

    // sky: a screen quad that reads the view ray; daylight near the ground, black space with altitude
    this.skyMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { camRot: { value: new THREE.Matrix3() }, proj: { value: new THREE.Vector4(1, 1, 0, 0) }, up: { value: new THREE.Vector3(0, 0, 1) }, space: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform mat3 camRot; uniform vec4 proj; uniform vec3 up; uniform float space; varying vec2 vP;
        void main(){
          // the view ray from the projection itself (exact with the view offset; an inverse of the whole matrix loses it at this far plane)
          vec3 d = normalize(camRot * vec3((vP.x + proj.z) / proj.x, (vP.y + proj.w) / proj.y, -1.0));
          float h = dot(d, up);
          vec3 zen = vec3(0.30, 0.50, 0.76), hor = vec3(0.86, 0.90, 0.94), low = vec3(0.16, 0.175, 0.19);
          // haze at the horizon, blue above; below the horizon it turns to a dark ground grey, so a view whose tiles are not in yet never reads as a white sheet
          vec3 day = h > -0.02 ? mix(hor, zen, pow(clamp((h + 0.02) / 1.02, 0.0, 1.0), 0.55)) : mix(hor, low, smoothstep(0.02, 0.2, -h));
          vec3 sp = vec3(0.0012, 0.0016, 0.0024);
          gl_FragColor = vec4(mix(day, sp, space), 1.0);
          #include <colorspace_fragment>
        }`,
    })
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.skyMat)
    this.sky.frustumCulled = false
    this.bgScene.add(this.sky)

    // stars (only in space)
    const sg = new THREE.BufferGeometry(), n = 2600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(4e8)
      pos.set([v.x, v.y, v.z], i * 3)
      const b = 0.35 + Math.pow(Math.random(), 3) * 0.65
      col.set([b, b, b * 1.04], i * 3)
    }
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('color', new THREE.BufferAttribute(col, 3))
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, depthTest: false }))
    this.stars.frustumCulled = false
    this.bgScene.add(this.stars)

    // atmosphere rim seen from space (drawn before the tiles, without depth: the globe covers its middle)
    this.atmoMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { cam: { value: new THREE.Vector3() }, k: { value: 0 } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `
        uniform vec3 cam; uniform float k; varying vec3 vW;
        void main(){
          vec3 d = normalize(vW - cam);
          // closest approach of the view ray to the earth centre, in earth radii
          float t = -dot(cam, d); vec3 c = cam + d * t; float r = length(c) / ${R_EARTH.toFixed(1)};
          float g = r < 1.0 ? 1.0 : exp(-(r - 1.0) * 38.0);
          vec3 col = mix(vec3(0.42, 0.66, 1.0), vec3(0.75, 0.88, 1.0), g);
          gl_FragColor = vec4(col * g * 0.9 * k, 1.0);
        }`,
    })
    this.atmo = new THREE.Mesh(new THREE.SphereGeometry(R_EARTH * 1.06, 96, 64), this.atmoMat)
    this.atmo.frustumCulled = false
    this.bgScene.add(this.atmo)

    this.scene.add(this.overlay)
    if (ionToken) this.initTiles(ionToken)
    else this.tilesFailed = 'no Cesium ion token'
    this.resize()
    const ro = new ResizeObserver(() => this.resize())
    ro.observe(el)
    this.place()
  }

  private initTiles(token: string) {
    const tiles = (this.tiles = new TilesRenderer())
    tiles.registerPlugin(new CesiumIonAuthPlugin({ apiToken: token, assetId: '2275207', autoRefreshToken: true }))
    const draco = new DRACOLoader().setDecoderPath('./media/city/draco/').setWorkerLimit(Math.max(4, Math.min(8, (navigator.hardwareConcurrency || 8) - 2)))
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }))
    tiles.registerPlugin(new TileCompressionPlugin({ disableMipmaps: false } as never))
    tiles.errorTarget = ET
    // only the tiles a camera needs, not their siblings: a third of the downloads and of the memory; the views are warmed ahead instead
    ;(tiles as unknown as { loadSiblings: boolean }).loadSiblings = false
    tiles.lruCache.maxSize = 20000
    tiles.lruCache.minSize = 12000
    // every view of the pitch stays in memory (about 1.5 GB at these details); nothing is thrown out below that
    tiles.lruCache.minBytesSize = 2.0 * 2 ** 30
    tiles.lruCache.maxBytesSize = 2.6 * 2 ** 30
    ;(tiles.downloadQueue as unknown as { maxJobs: number }).maxJobs = 40
    ;(tiles.parseQueue as unknown as { maxJobs: number }).maxJobs = 10
    tiles.addEventListener('load-root-tileset', (() => { tiles.errorTarget = ET }) as never)
    // a tile's textures go to the GPU when it loads (a few per frame), not on the frame it first shows: arriving at a warmed view never hitches
    tiles.addEventListener('load-model', ((ev: { scene?: THREE.Object3D }) => {
      this.tilesLoaded++
      ev.scene?.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; if (m?.map) this.texQueue.push(m.map) })
    }) as never)
    // a tile that failed (the tile server answers 429 when many pages load at once) is asked for again, slower and with a growing wait:
    // the library itself never retries, which left holes in the city for the rest of the session
    let errs = 0, retryT = 0, rounds = 0, calmT = 0
    tiles.addEventListener('load-error', ((e: { error?: unknown }) => {
      errs++
      if (errs > 30 && this.tilesLoaded < 5) this.tilesFailed = 'tiles: ' + String(e?.error ?? 'load error')
      if (retryT) return
      retryT = window.setTimeout(() => {
        retryT = 0
        ;(tiles.downloadQueue as unknown as { maxJobs: number }).maxJobs = 12
        ;(tiles as unknown as { resetFailedTiles?: () => void }).resetFailedTiles?.()
        this.pendingNow = 1
        if (this.tilesLoaded >= 5) this.tilesFailed = ''
        // 20 s without a new failure: full speed again (the flights of the pitch need it)
        clearTimeout(calmT)
        calmT = window.setTimeout(() => { if (!retryT) { (tiles.downloadQueue as unknown as { maxJobs: number }).maxJobs = 40; rounds = 0 } }, 20000)
      }, Math.min(8000, 1500 * ++rounds))
    }) as never)
    tiles.setCamera(this.camera)
    this.scene.add(tiles.group)
  }

  private warmQueue: { pose: Pose; detail: number }[] = []
  private warmCur: { cam: THREE.PerspectiveCamera; t0: number; quiet: number } | null = null
  /** load a view ahead of time: a camera the tiles load for but nobody renders from, one view at a time, removed once its tiles are in
   *  (they stay in the cache, so the traversal only pays for the camera on screen). ?prewarm=0 turns it off. */
  warm(pose: Pose, detail = 1) { if (P.get('prewarm') !== '0') this.warmQueue.push({ pose: { ...pose }, detail }) }
  clearWarm() { this.warmQueue.length = 0 }
  /** true while views are still being loaded ahead */
  get warming() { return !!this.warmCur || this.warmQueue.length > 0 }
  /** views still to load ahead */
  get warmLeft() { return this.warmQueue.length + (this.warmCur ? 1 : 0) }
  private pumpWarm(now: number) {
    if (!this.tiles) return
    const cur = this.warmCur
    if (cur) {
      if (this.pending() > 0) cur.quiet = 0
      else if (!cur.quiet) cur.quiet = now
      if ((cur.quiet && now - cur.quiet > 450 && now - cur.t0 > 900) || now - cur.t0 > 30000) { this.dropGhost(cur.cam); this.warmCur = null }
      return
    }
    // the view on screen loads first
    if (!this.warmQueue.length || this.tilesLoaded < 8 || this.pending() > 24) return
    const q = this.warmQueue.shift()!
    this.warmCur = { cam: this.addGhost(q.pose, q.detail)!, t0: now, quiet: 0 }
  }
  private addGhost(pose: Pose, detail = 1) {
    if (!this.tiles) return null
    const c = new THREE.PerspectiveCamera(this.camera.fov, this.W / this.H, 1, 1e9)
    this.poseCamera(c, pose)
    this.tiles.setCamera(c)
    this.tiles.setResolution(c, Math.round(this.W * detail), Math.round(this.H * detail))
    this.ghosts.push(c)
    return c
  }
  private dropGhost(c: THREE.PerspectiveCamera | null) {
    if (!c || !this.tiles) return
    this.tiles.deleteCamera(c)
    const i = this.ghosts.indexOf(c)
    if (i >= 0) this.ghosts.splice(i, 1)
  }
  /** a few textures of freshly loaded tiles to the GPU */
  private pumpTex() {
    const q = this.texQueue
    for (let n = 0; n < 6 && q.length; ) {
      const t = q.shift()!
      const im = t.image as { width?: number } | null
      if (!im || !im.width) continue
      try { this.renderer.initTexture(t) } catch { /* the tile was thrown out meanwhile */ }
      n++
    }
  }

  /** queued, downloading, parsing */
  pending() {
    const s = (this.tiles as unknown as { stats?: { queued: number; downloading: number; parsing: number } })?.stats
    return s ? s.queued + s.downloading + s.parsing : 0
  }

  private resize() {
    const W = this.el.clientWidth || window.innerWidth, H = this.el.clientHeight || window.innerHeight
    this.W = W; this.H = H
    this.renderer.setSize(W, H, false)
    this.camera.aspect = W / H
    this.camera.updateProjectionMatrix()
    this.detailNow = -1
    for (const g of this.ghosts) { g.aspect = W / H; g.updateProjectionMatrix() }
  }

  /** put a camera at a pose */
  poseCamera(cam: THREE.PerspectiveCamera, p: Pose) {
    const T = ecef(p.lat, p.lon, p.h)
    const { e, n, u } = enu(p.lat, p.lon)
    const hd = p.heading * DEG, pt = p.pitch * DEG
    const hz = e.clone().multiplyScalar(Math.sin(hd)).add(n.clone().multiplyScalar(Math.cos(hd)))
    const look = hz.clone().multiplyScalar(Math.cos(pt)).add(u.clone().multiplyScalar(Math.sin(pt)))
    cam.position.copy(T).addScaledVector(look, -p.range)
    cam.up.copy(hz).multiplyScalar(-Math.sin(pt)).addScaledVector(u, Math.cos(pt)).normalize()
    cam.lookAt(T)
    const alt = Math.max(1, cartographic(cam.position).height)
    cam.near = clamp(alt * 0.02, 0.5, 2e5)
    cam.far = 4e9
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }

  /** camera altitude above the sphere, metres */
  altitude() { return cartographic(this.camera.position).height }

  setScreenTarget(sx: number, sy: number, instant = false) { this.wantSx = sx; this.wantSy = sy; if (instant) { this.sx = sx; this.sy = sy } }

  /** one continuous move: up, along the great circle, down. Lateral speed follows altitude, so it crosses oceans high and fast.
   *  The tiles of the destination load from the first frame of the move (a camera there), so it is sharp on arrival. */
  fly(to: Pose, ms: number, spin = 0, detail = 1): Promise<void> {
    this.endFlight()
    const from = { ...this.pose }
    const dist = haversine(from.lat, from.lon, to.lat, to.lon)
    const peak = Math.max(from.range, to.range, Math.min(1.25e7, dist * 1.05))
    const N = 240, u = new Float32Array(N + 1)
    const lA = Math.log(from.range), lB = Math.log(to.range), lP = Math.log(peak)
    const m = lP - lA + (lP - lB) > 1e-6 ? (lP - lA) / ((lP - lA) + (lP - lB)) : 0.5
    const lr = (t: number) => (t < m ? lerp(lA, lP, easeIO(t / Math.max(m, 1e-6))) : lerp(lP, lB, easeIO((t - m) / Math.max(1 - m, 1e-6))))
    let acc = 0
    for (let i = 0; i <= N; i++) { u[i] = acc; acc += Math.exp(lr(i / N)) }
    for (let i = 0; i <= N; i++) u[i] /= u[N] || 1
    // keep turning the way the orbit turns: never unwind the heading
    const toPose = { ...to }
    return new Promise((resolve) => {
      this.flight = { from, to: toPose, t0: performance.now(), dur: Math.max(1, ms), peak, u, resolve, spin, detail, detail0: this.viewDetail, high: lP - Math.max(lA, lB) > 1.2, ghost: ms > 1 ? this.addGhost(toPose, detail) : null, lr, lo: Math.max(lA, lB) }
      this.spin = 0; this.swayAmp = 0; this.swayOn = false
      if (ms <= 1) this.step(performance.now())
    })
  }
  private endFlight() {
    const f = this.flight
    if (!f) return
    this.dropGhost(f.ghost)
    this.flight = null
    f.resolve()
  }

  /** cut to a pose (no flight) */
  jump(to: Pose, spin = 0, detail = 1) { this.endFlight(); this.pose = { ...to }; this.spin = spin; this.swayAmp = 0; this.swayOn = false; this.viewDetail = detail; this.place() }

  get flying() { return !!this.flight }
  /** 0..1 progress of the current flight, or 1 */
  flightT() { return this.flight ? clamp((performance.now() - this.flight.t0) / this.flight.dur) : 1 }

  private step(now: number) {
    const f = this.flight
    if (!f) return
    const t = clamp((now - f.t0) / f.dur)
    const k = easeIO(t)
    const lr = f.lr(k)
    const ui = f.u[Math.min(f.u.length - 1, Math.floor(k * (f.u.length - 1)))]
    const ll = slerpLatLon(f.from.lat, f.from.lon, f.to.lat, f.to.lon, ui)
    const high = f.lo < Math.log(f.peak) - 0.3 ? smooth(f.lo, Math.log(f.peak), lr) : 0
    const basePitch = lerp(f.from.pitch, f.to.pitch, ui)
    // high up, the screen's up is the way we travel (the move reads as flying forward over the ocean)
    const nx = slerpLatLon(f.from.lat, f.from.lon, f.to.lat, f.to.lon, Math.min(1, ui + 0.002))
    const y = Math.sin((nx.lon - ll.lon) * DEG) * Math.cos(nx.lat * DEG)
    const x = Math.cos(ll.lat * DEG) * Math.sin(nx.lat * DEG) - Math.sin(ll.lat * DEG) * Math.cos(nx.lat * DEG) * Math.cos((nx.lon - ll.lon) * DEG)
    const bearing = Math.atan2(y, x) / DEG
    const baseHd = f.from.heading + angDiff(f.from.heading, f.to.heading) * ui
    const travel = ui > 0.0001 && ui < 0.999 && (Math.abs(nx.lat - ll.lat) + Math.abs(nx.lon - ll.lon)) > 1e-7
    this.pose = {
      lat: ll.lat, lon: ll.lon,
      h: lerp(f.from.h, f.to.h, ui),
      heading: travel ? baseHd + angDiff(baseHd, bearing) * smooth(0.15, 0.9, high) : baseHd,
      pitch: lerp(basePitch, -89.5, high),
      range: Math.exp(lr),
    }
    // tile detail on the way: coarse while high and fast, the destination's from the last third on
    this.viewDetail = f.high ? lerp(Math.min(0.5, f.detail), f.detail, smooth(0.62, 0.9, t)) : lerp(f.detail0, f.detail, smooth(0, 0.5, t))
    if (t >= 1) { this.pose = { ...f.to }; this.spin = f.spin; this.viewDetail = f.detail; this.endFlight() }
  }

  /** screen position (CSS px) of an ECEF point; behind: z > 1 or below the horizon */
  projectV(v: THREE.Vector3) {
    const c = this.camera
    const p = this.tmp.copy(v).project(c)
    const W = this.W, H = this.H
    const x = (p.x * 0.5 + 0.5) * W, y = (-p.y * 0.5 + 0.5) * H
    // horizon: the point faces the camera
    const toCam = this.tmp2.copy(c.position).sub(v)
    const dist = toCam.length()
    const facing = toCam.dot(v) / Math.max(1, v.length()) > -Math.max(30, dist * 0.002)
    const visible = p.z < 1 && p.z > -1 && facing && x > -200 && x < W + 200 && y > -200 && y < H + 200
    return { x, y, visible, dist }
  }
  project(lat: number, lon: number, alt = 0) { return this.projectV(ecef(lat, lon, alt)) }

  onFrame(cb: () => void) { this.frameCbs.add(cb); return () => { this.frameCbs.delete(cb) } }

  /** nothing left to load: the view on screen and every view loaded ahead are in memory, their textures on the GPU */
  get settled() { return !!this.tiles && !this.warming && this.pending() === 0 && !this.texQueue.length && this.tilesLoaded > 40 }
  /** the shaders of everything in the scene, before a frame needs them */
  compile() { try { this.renderer.compile(this.scene, this.camera) } catch { /* the first frame compiles them */ } }

  start() { if (this.running) return; this.running = true; this.last = performance.now(); this.raf = requestAnimationFrame(this.loop) }
  stop() { this.running = false; cancelAnimationFrame(this.raf) }

  /** keeps the tiles loading while the scene is off screen (no render) */
  tickHidden() {
    if (this.running || !this.tiles) return
    if (!this.warming && this.pending() === 0 && !this.texQueue.length && this.tilesLoaded > 8) return
    this.place(); this.syncDetail(); this.tiles.update(); this.pumpWarm(performance.now()); this.pumpTex()
  }
  private syncDetail() {
    const d = this.viewDetail
    if (this.tiles && Math.abs(d - this.detailNow) > 0.015) { this.detailNow = d; this.tiles.setResolution(this.camera, Math.round(this.W * d), Math.round(this.H * d)) }
  }

  private place() {
    this.poseCamera(this.camera, this.pose)
    const W = this.W, H = this.H
    const dx = (this.sx - 0.5) * W, dy = (this.sy - 0.5) * H
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) this.camera.setViewOffset(W, H, -dx, -dy, W, H)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
  }

  private updN = 0
  /** the longest wait between two frames since perf() was last read, ms */
  private gapMax = 0
  private pendingNow = 1
  private loop = () => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.loop)
    const now = performance.now()
    if (now - this.last > this.gapMax) this.gapMax = now - this.last
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    if (this.flight) this.step(now)
    else if (this.swayAmp) {
      if (!this.swayOn) { this.swayOn = true; this.swayBase = this.pose.heading; this.swayT0 = now }
      this.pose.heading = this.swayBase + this.swayAmp * Math.sin(((now - this.swayT0) / 1000) * (Math.PI * 2 / 44))
    } else if (this.spin) this.pose.heading += this.spin * dt
    const ek = 1 - Math.exp(-dt * 2.2)
    this.sx += (this.wantSx - this.sx) * ek
    this.sy += (this.wantSy - this.sy) * ek
    this.place()
    const alt = this.altitude()
    const space = smooth(3e4, 6e5, alt)
    this.skyMat.uniforms.space.value = space
    this.skyMat.uniforms.up.value.copy(this.camera.position).normalize()
    { const pe = this.camera.projectionMatrix.elements; this.skyMat.uniforms.proj.value.set(pe[0], pe[5], pe[8], pe[9]); this.skyMat.uniforms.camRot.value.setFromMatrix4(this.camera.matrixWorld) }
    this.stars.position.copy(this.camera.position)
    ;(this.stars.material as THREE.PointsMaterial).opacity = space
    this.stars.visible = space > 0.01
    this.atmoMat.uniforms.cam.value.copy(this.camera.position)
    this.atmoMat.uniforms.k.value = smooth(2e5, 2e6, alt)
    this.atmo.visible = this.atmoMat.uniforms.k.value > 0.01
    const p0 = performance.now()
    if (this.tiles) {
      this.syncDetail()
      // the walk through the tile tree is the dearest thing in a frame: while the camera only drifts and nothing is loading, every third
      // frame is enough (a view turning 2 degrees a second moves 0.1 degree between two walks)
      const calm = !this.flight && !this.warming && this.pendingNow === 0 && Math.abs(this.sx - this.wantSx) < 0.002 && Math.abs(this.sy - this.wantSy) < 0.002
      if (!calm || this.updN++ % 3 === 0) { this.tiles.update(); this.pendingNow = this.pending() }
      this.pumpWarm(now); this.pumpTex()
    }
    const p1 = performance.now()
    const r = this.renderer
    r.clear()
    r.render(this.bgScene, this.camera)
    r.render(this.scene, this.camera)
    const p2 = performance.now()
    for (const cb of this.frameCbs) cb()
    const p3 = performance.now()
    const pf = this.pf
    pf.n++; pf.upd += p1 - p0; pf.ren += p2 - p1; pf.cb += p3 - p2; pf.dt += dt * 1000
    this.adapt(dt * 1000)
  }

  // ---- the canvas resolution follows the machine: if frames run long at this pixel ratio, step it down once; if that does not help
  //      (the CPU is the limit, not the fill), go back up and leave it ----
  private prLevels = [1.5, 1.25, 1].filter((x) => x < Math.min(PR_CAP, window.devicePixelRatio || 1))
  private prEma = 16.7
  private prN = 0
  private prTry: { before: number; prev: number } | null = null
  private prLocked = false
  private adapt(dtMs: number) {
    if (this.prLocked || this.flight || this.pending() > 0) { this.prN = 0; return }
    this.prEma += (Math.min(100, dtMs) - this.prEma) * 0.05
    if (++this.prN < 90) return
    this.prN = 0
    const r = this.renderer
    if (this.prTry) {
      if (this.prEma > this.prTry.before * 0.87) { r.setPixelRatio(this.prTry.prev); this.prLocked = true; this.resize() }
      this.prTry = null
      return
    }
    if (this.prEma > 21 && this.prLevels.length) {
      const next = this.prLevels.shift()!
      this.prTry = { before: this.prEma, prev: r.getPixelRatio() }
      r.setPixelRatio(next); this.resize()
    }
  }

  // ---- measured cost per frame (ms, mean since the last call) ----
  private pf = { n: 0, upd: 0, ren: 0, cb: 0, dt: 0 }
  perf() {
    const p = this.pf, n = Math.max(1, p.n)
    const lru = this.tiles?.lruCache as unknown as { itemList?: unknown[]; cachedBytes?: number } | undefined
    const gap = Math.round(this.gapMax); this.gapMax = 0
    const out = { gap, fps: Math.round(1000 / Math.max(0.01, p.dt / n)), upd: +(p.upd / n).toFixed(2), ren: +(p.ren / n).toFixed(2), cb: +(p.cb / n).toFixed(2), calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles, pr: this.renderer.getPixelRatio(), cached: lru?.itemList?.length ?? 0, mb: Math.round((lru?.cachedBytes ?? 0) / 2 ** 20), ghosts: this.ghosts.length, warm: this.warmQueue.length + (this.warmCur ? 1 : 0), detail: +this.viewDetail.toFixed(2), visible: (this.tiles as unknown as { visibleTiles?: Set<unknown> })?.visibleTiles?.size ?? 0 }
    this.pf = { n: 0, upd: 0, ren: 0, cb: 0, dt: 0 }
    return out
  }

  renderOnce() { const was = this.running; this.running = true; this.loop(); cancelAnimationFrame(this.raf); this.running = was }

  readAttributions(): string[] {
    if (!this.tiles) return []
    const out = new Set<string>()
    for (const a of this.tiles.getAttributions()) {
      if (a.type === 'string' && a.value) out.add(String(a.value))
      else if (a.type === 'html' && a.value) { const d = document.createElement('div'); d.innerHTML = String(a.value); const t = (d.textContent || '').trim(); if (t) out.add(t) }
      else if (a.type === 'image') out.add('Google')
    }
    return [...out]
  }

  /** height of the tile surface at lat, lon (metres above the ellipsoid), or null when nothing is loaded there */
  private ray = new THREE.Raycaster()
  surfaceHeight(lat: number, lon: number, from = 1200): number | null {
    if (!this.tiles) return null
    const o = ecef(lat, lon, from)
    const d = o.clone().normalize().negate()
    this.ray.set(o, d)
    ;(this.ray as unknown as { firstHitOnly: boolean }).firstHitOnly = true
    this.ray.far = from + 400
    const hit = this.ray.intersectObject(this.tiles.group, true)[0]
    return hit ? from - hit.distance : null
  }
}

// dev only: a saved edit of this file must not reload the page mid-pitch (the world would start cold); a reload picks the new code up
if (import.meta.hot) import.meta.hot.accept()
