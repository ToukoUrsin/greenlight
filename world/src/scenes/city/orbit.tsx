// Orbit beat (last beat): the globe from orbit, every business a pin, a few of the films, the day replayed as a timeline
// spreading out from Startup Sauna. Owner: lane city.
// Look (director 16:12 EET, lane lead 16:17 EET): the globe is the hero; over it one white card (two numbers that count with the
// replay, one hairline timeline from the first hunt to now), two white city pills, at most five real film posters. Helsinki and New York only: Boston's
// pins, arcs, label and posters are not drawn; the big total stays the real day.json total.
// Everything here is real: pins = businesses.json (real foundAt, real coordinates), arcs = Startup Sauna -> each placed business
// at its foundAt, posters = Biz.film.poster at their film event, counts and the track = day.json events (found, film) at their
// real times: the same counting as the sauna beat (hud.tsx useReplay), so the end state equals day.json totals.
// Cost: 2 draw calls (all arcs = one ribbon mesh revealed in its shader by birth time, all pins = one Points), uniforms only per
// frame; DOM is written only when a value changes. window.__orbitCost = mean/max ms of the frame callback over the last 300 frames.
// Debug: ?orbitT=0..1 freezes the replay at that fraction (1 = the end state).
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { Biz, CityId } from '../../contract'
import { useShow } from '../../store'
import { DEG, ecef, haversine } from './geo'
import { S, dayEnd } from './state'
import { CITY_CENTRE, SAUNA, VIEWS } from './views'
import './orbit.css'

const P = new URLSearchParams(location.search)
const FREEZE = P.has('orbitT') ? Math.min(1, Math.max(0, Number(P.get('orbitT')) || 0)) : null

// wall-clock seconds after the key. The whole replay is over 8.4 s after the key, then it holds.
const HOLD0 = 0.3 // Startup Sauna alone, at the time of the first hunt
const RUN = 5.4 // the day (the beat is 8 s: the whole replay ends at 6.7 s)
const ARC = 1.0 // one arc crosses
const TOTAL = HOLD0 + RUN + ARC
const LIFT = 15000 // pins and arc ends sit 15 km up: above the coarse globe tiles, under a pixel at this range
const SEG = 64 // segments per arc

const EET = (ms: number) => new Date(ms + 2 * 3600e3).toISOString().slice(11, 16)
const fmt = (n: number) => n.toLocaleString('en-US')
const CITIES: CityId[] = ['helsinki', 'new-york'] // the cities on screen
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) % 10000) / 10000 }
const ub = (a: number[], x: number) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m } return lo }

/** the day as the replay sees it: clock range, event times, and the warp from clock time to replay seconds */
function buildDay() {
  const day = S.day
  const bizT = S.biz.map((b) => Date.parse(b.foundAt)).filter(Number.isFinite)
  const raw = (day?.events ?? []).map((e) => ({ ...e, ms: Date.parse(e.t) })).filter((e) => Number.isFinite(e.ms))
  // the same range as the sauna beat: first hunt -> the snapshot. An event stamped before the first hunt counts from the start.
  const start = day ? Date.parse(day.firstHuntAt) : Math.min(...bizT)
  const end = Math.max(start + 1, dayEnd(), ...raw.map((e) => e.ms)) // the real time now, the same clock as the sauna card
  const cl = (ms: number) => Math.min(end, Math.max(start, ms))
  const ev = raw.map((e) => ({ ...e, ms: cl(e.ms) }))
  const times = (kind: string, city?: string) => ev.filter((e) => e.kind === kind && (!city || e.city === city)).map((e) => e.ms).sort((a, b) => a - b)
  const T: Record<string, number[]> = { found: times('found'), film: times('film') }
  for (const c of CITIES) { T['found:' + c] = times('found', c); T['film:' + c] = times('film', c) }
  if (!day) T.found = bizT.map(cl).sort((a, b) => a - b) // no day.json: the pinned businesses
  const filmAt = new Map<string, number>()
  for (const e of ev) if (e.kind === 'film' && e.slug && !filmAt.has(e.slug)) filmAt.set(e.slug, e.ms)
  // warp: busy stretches of the day get more screen time (the clock on the track stays true)
  const all = [...T.found, ...T.film].sort((a, b) => a - b)
  const N = 1024, span = end - start, U = new Float64Array(N + 1)
  for (let i = 0; i <= N; i++) { const c = start + (span * i) / N; U[i] = 0.3 * (i / N) + 0.7 * (all.length ? ub(all, c) / all.length : i / N) }
  const u0 = U[0], u1 = Math.max(1e-9, U[N] - U[0])
  for (let i = 0; i <= N; i++) U[i] = (U[i] - u0) / u1
  /** replay seconds at which the clock shows c */
  const wallOf = (c: number) => { const x = Math.min(N, Math.max(0, ((c - start) / span) * N)); const i = Math.floor(x), f = x - i; return HOLD0 + RUN * (U[i] + (U[Math.min(N, i + 1)] - U[i]) * f) }
  /** clock at replay seconds t */
  const clockAt = (t: number) => {
    const u = Math.min(1, Math.max(0, (t - HOLD0) / RUN))
    if (u >= 1) return end
    let lo = 0, hi = N
    while (lo < hi) { const m = (lo + hi) >> 1; if (U[m] < u) lo = m + 1; else hi = m }
    const i = Math.max(1, lo), a = U[i - 1], b = U[i]
    return start + (span * (i - 1 + (b > a ? (u - a) / (b - a) : 0))) / N
  }
  return { start, end, span, T, filmAt, wallOf, clockAt, cl }
}

/** a raised great circle from a to b in ECEF, height growing with distance; n + 1 points */
function arcPoints(a: { lat: number; lon: number }, b: { lat: number; lon: number }, seed: number, n: number) {
  const v = (lat: number, lon: number) => new THREE.Vector3(Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG))
  const A = v(a.lat, a.lon), B = v(b.lat, b.lon)
  const w = Math.acos(Math.min(1, Math.max(-1, A.dot(B))))
  const d = haversine(a.lat, a.lon, b.lat, b.lon)
  const H = d * (0.07 + 0.25 * seed)
  const out = new Float32Array((n + 1) * 3)
  const p = new THREE.Vector3(), q = new THREE.Vector3()
  for (let i = 0; i <= n; i++) {
    const t = i / n
    p.copy(A).multiplyScalar(Math.sin((1 - t) * w)).addScaledVector(B, Math.sin(t * w)).divideScalar(Math.sin(w) || 1)
    const lat = Math.asin(Math.max(-1, Math.min(1, p.z))) / DEG, lon = Math.atan2(p.y, p.x) / DEG
    ecef(lat, lon, LIFT + H * Math.sin(Math.PI * t), q)
    out[i * 3] = q.x; out[i * 3 + 1] = q.y; out[i * 3 + 2] = q.z
  }
  return out
}

// ---- all arcs: one ribbon mesh. aP = (side, u along the arc, birth second, seed); the shader reveals it ----
const ARC_VS = /* glsl */ `
  attribute vec3 aOther; attribute vec4 aP;
  uniform float uT; uniform float uArc; uniform vec2 uRes;
  varying float vU; varying float vK; varying float vS; varying float vSeed;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vS = aP.x; vU = aP.y; vSeed = aP.w;
    float k = (uT - aP.z) / uArc; vK = k;
    float front = 1.0 - pow(1.0 - clamp(k, 0.0, 1.0), 3.0);
    float head = k < 1.0 ? exp(-pow((front - vU) * 12.0, 2.0)) : 0.0;
    vec4 c = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec4 o = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
    float ok = step(0.0, c.w) * step(0.0, o.w) * step(0.0, k);
    vec2 d = (o.xy / max(o.w, 1e-6) - c.xy / max(c.w, 1e-6)) * uRes;
    d = normalize(d + vec2(1e-6, 0.0));
    float hw = 1.5 + 2.6 * head;
    c.xy += vec2(-d.y, d.x) * aP.x * hw / uRes * 2.0 * c.w * ok;
    gl_Position = c;
    #include <logdepthbuf_vertex>
  }`
const ARC_FS = /* glsl */ `
  uniform float uT; uniform float uArc;
  varying float vU; varying float vK; varying float vS; varying float vSeed;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    if (vK <= 0.0) discard;
    float front = 1.0 - pow(1.0 - clamp(vK, 0.0, 1.0), 3.0);
    if (vU > front) discard;
    float edge = 1.0 - smoothstep(0.3, 1.0, abs(vS));
    float head = vK < 1.0 ? exp(-pow((front - vU) * 12.0, 2.0)) : 0.0;
    float settle = clamp((vK - 1.0) * uArc / 1.6, 0.0, 1.0);
    // once landed: a faint light keeps travelling out from Startup Sauna along every arc
    float p = fract(uT / 6.5 + vSeed) * 1.5 - 0.25;
    float live = settle * exp(-pow((vU - p) * 8.0, 2.0));
    float body = mix(0.85, 0.3, settle) * (0.45 + 0.55 * vU);
    vec3 col = mix(vec3(0.86, 0.89, 0.94), vec3(1.0), clamp(head * 0.9 + live * 0.7, 0.0, 1.0));
    float a = edge * clamp(body + head + live * 0.5, 0.0, 1.0);
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
  }`

const DOT_VS = /* glsl */ `
  attribute float aBorn; attribute float aFilm; attribute float aKind;
  uniform float uT; uniform float uPR; uniform float uSize;
  varying float vAge; varying float vFilm; varying float vKind;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vAge = uT - aBorn; vFilm = uT - aFilm; vKind = aKind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = vAge < 0.0 ? 0.0 : uSize * uPR;
    #include <logdepthbuf_vertex>
  }`
const DOT_FS = /* glsl */ `
  uniform float uT; uniform float uSize;
  varying float vAge; varying float vFilm; varying float vKind;
  #include <logdepthbuf_pars_fragment>
  float ring(float r, float age, float dur, float r0, float r1, float w) {
    if (age < 0.0 || age > dur) return 0.0;
    float a = age / dur; float rr = mix(r0, r1, 1.0 - pow(1.0 - a, 2.0));
    return (1.0 - smoothstep(0.0, w, abs(r - rr))) * (1.0 - a);
  }
  void main() {
    #include <logdepthbuf_fragment>
    if (vAge < 0.0) discard;
    float r = length(gl_PointCoord - 0.5) * uSize;
    vec3 white = vec3(1.0), pin = vec3(0.878, 0.208, 0.169); // --l-pin #E0352B
    vec3 col; float a;
    if (vKind > 0.5) {            // Startup Sauna: the larger pin, a slow white beat
      float core = 1.0 - smoothstep(7.4, 8.6, r);
      float beat = ring(r, mod(vAge, 2.6), 2.6, 9.0, 34.0, 2.2);
      float first = ring(r, vAge, 1.4, 9.0, 38.0, 2.6);
      col = mix(pin, white, smoothstep(5.2, 6.2, r));
      a = max(core, max(beat * 0.6, first * 0.85));
    } else {                      // a business: lands with a ring; one more ring when its film is done
      float core = 1.0 - smoothstep(4.6, 5.8, r);
      float land = ring(r, vAge, 0.9, 5.0, 20.0, 1.8) * 0.7;
      float done = ring(r, vFilm, 1.1, 5.0, 28.0, 2.0) * 0.85;
      col = mix(pin, white, smoothstep(3.0, 4.0, r));
      a = max(core, max(land, done));
    }
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, min(1.0, a));
  }`

interface Poster { city: CityId; k: number; t: number; el: HTMLDivElement; dx: number; dy: number; ready: boolean; dead: boolean; on: boolean; x: number; y: number }
interface Label { city: CityId; tf: number[]; total: number; el: HTMLDivElement; n: HTMLElement; lastN: number; shown: boolean; x: number; y: number }

const PW = 208, PH = 117 // poster size, 16:9 like the films
// poster slots at the final view, in 1920x1080 design px (top left corner), filled in this order: five in all. All inside the
// middle 70% (288..1632) and above the bottom 22% (842), beside the globe: New York's on its side, Helsinki's on its side.
const SLOTS: Partial<Record<CityId, [number, number][]>> = {
  'new-york': [[288, 236], [288, 369], [288, 502]],
  helsinki: [[1424, 236], [1424, 369]],
}

export function Orbit() {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const mount = (w: NonNullable<typeof S.world>, root: HTMLDivElement) => {
      S.root?.classList.add('orbit-on')
      const D = buildDay()
      const hero = useShow.getState().show?.heroAd
      const biz = S.biz.filter((b) => CITIES.includes(b.city))

      // ---------- 3D: one ribbon mesh for all arcs, one Points for all pins, in ECEF in the world's overlay ----------
      const g = new THREE.Group()
      g.name = 'orbit'
      w.overlay.add(g)
      const far = biz.filter((b) => haversine(SAUNA.lat, SAUNA.lon, b.lat, b.lon) > 150000) // Helsinki is under a pixel away: rings only
      const arcT0 = new Map<string, number>()
      const VPA = (SEG + 1) * 2
      const aPos = new Float32Array(far.length * VPA * 3), aOther = new Float32Array(far.length * VPA * 3), aP = new Float32Array(far.length * VPA * 4)
      const aIdx = new Uint16Array(far.length * SEG * 6)
      far.forEach((b, k) => {
        const seed = hash(b.slug)
        const pts = arcPoints(SAUNA, b, seed, SEG)
        const t0 = D.wallOf(D.cl(Date.parse(b.foundAt)))
        arcT0.set(b.slug, t0)
        for (let i = 0; i <= SEG; i++) {
          const j = Math.min(SEG, i + 1), h = Math.max(0, i - 1)
          for (let s = 0; s < 2; s++) {
            const v = k * VPA + i * 2 + s
            for (let c = 0; c < 3; c++) {
              aPos[v * 3 + c] = pts[i * 3 + c]
              // the next point along the arc (the last one looks past its end), so the ribbon's normal keeps one side
              aOther[v * 3 + c] = i < SEG ? pts[j * 3 + c] : 2 * pts[i * 3 + c] - pts[h * 3 + c]
            }
            aP[v * 4] = s ? 1 : -1; aP[v * 4 + 1] = i / SEG; aP[v * 4 + 2] = t0; aP[v * 4 + 3] = seed
          }
          if (i < SEG) { const a = k * VPA + i * 2, o = (k * SEG + i) * 6; aIdx[o] = a; aIdx[o + 1] = a + 1; aIdx[o + 2] = a + 2; aIdx[o + 3] = a + 1; aIdx[o + 4] = a + 3; aIdx[o + 5] = a + 2 }
        }
      })
      const ag = new THREE.BufferGeometry()
      ag.setAttribute('position', new THREE.BufferAttribute(aPos, 3))
      ag.setAttribute('aOther', new THREE.BufferAttribute(aOther, 3))
      ag.setAttribute('aP', new THREE.BufferAttribute(aP, 4))
      ag.setIndex(new THREE.BufferAttribute(aIdx, 1))
      const am = new THREE.ShaderMaterial({
        vertexShader: ARC_VS, fragmentShader: ARC_FS,
        uniforms: { uT: { value: 0 }, uArc: { value: ARC }, uRes: { value: new THREE.Vector2(w.W, w.H) } },
        transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      })
      const arcMesh = new THREE.Mesh(ag, am)
      arcMesh.frustumCulled = false
      arcMesh.renderOrder = 5
      if (far.length) g.add(arcMesh)

      // pins: the businesses (land when found, or when their arc arrives) and Startup Sauna
      const np = biz.length + 1
      const pos = new Float32Array(np * 3), born = new Float32Array(np), film = new Float32Array(np), kind = new Float32Array(np)
      const v = new THREE.Vector3()
      biz.forEach((b, i) => {
        ecef(b.lat, b.lon, LIFT, v); pos.set([v.x, v.y, v.z], i * 3)
        const a = arcT0.get(b.slug)
        born[i] = a != null ? a + ARC * 0.9 : D.wallOf(D.cl(Date.parse(b.foundAt)))
        const f = D.filmAt.get(b.slug)
        film[i] = f != null ? Math.max(born[i] + 0.3, D.wallOf(f)) : b.film ? TOTAL - 0.3 : 1e9
        kind[i] = 0
      })
      ecef(SAUNA.lat, SAUNA.lon, LIFT, v); pos.set([v.x, v.y, v.z], (np - 1) * 3)
      born[np - 1] = 0; film[np - 1] = 1e9; kind[np - 1] = 1
      const pg = new THREE.BufferGeometry()
      pg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      pg.setAttribute('aBorn', new THREE.BufferAttribute(born, 1))
      pg.setAttribute('aFilm', new THREE.BufferAttribute(film, 1))
      pg.setAttribute('aKind', new THREE.BufferAttribute(kind, 1))
      const pm = new THREE.ShaderMaterial({
        vertexShader: DOT_VS, fragmentShader: DOT_FS,
        uniforms: { uT: { value: 0 }, uPR: { value: w.renderer.getPixelRatio() }, uSize: { value: 96 } },
        transparent: true, depthWrite: false, depthTest: true,
      })
      const pts = new THREE.Points(pg, pm)
      pts.frustumCulled = false
      pts.renderOrder = 7
      g.add(pts)

      // ---------- screen layout at the final camera (VIEWS.orbit), as offsets from each city's anchor ----------
      // u = one pixel of the 1920x1080 design on this screen; the CSS sizes everything in it
      const cam = new THREE.PerspectiveCamera(w.camera.fov, w.W / w.H, 1, 1e9)
      w.poseCamera(cam, VIEWS.orbit.pose)
      let u = Math.min(w.W / 1920, w.H / 1080), uW = w.W, uH = w.H
      root.style.setProperty('--u', u.toFixed(4) + 'px')
      const anchorLL = {} as Record<CityId, { lat: number; lon: number }>
      const final = {} as Record<CityId, { x: number; y: number }>
      for (const c of CITIES) {
        const mine = biz.filter((b) => b.city === c)
        let lat = CITY_CENTRE[c].lat, lon = CITY_CENTRE[c].lon
        if (c === 'helsinki') { lat = SAUNA.lat; lon = SAUNA.lon } // the Helsinki pill hangs on Startup Sauna itself
        else if (mine.length) { const la = mine.map((b) => b.lat).sort((a, b) => a - b), lo = mine.map((b) => b.lon).sort((a, b) => a - b); lat = la[la.length >> 1]; lon = lo[lo.length >> 1] }
        anchorLL[c] = { lat, lon }
        const p = ecef(lat, lon, LIFT).project(cam)
        final[c] = { x: (p.x * 0.5 + 0.5) * w.W, y: (-p.y * 0.5 + 0.5) * w.H }
      }

      // city pills: the name and how many it found there
      const labels: Label[] = []
      const side: Partial<Record<CityId, string>> = { helsinki: 'r', 'new-york': 'lu' }
      for (const c of CITIES) {
        const tf = D.T['found:' + c] ?? []
        if (!biz.some((b) => b.city === c) && !tf.length) continue
        const el = document.createElement('div')
        el.className = 'ob-label ob-' + (side[c] ?? 'r')
        el.innerHTML = '<div class="ob-pill"><span class="ob-city"></span><b class="n">0</b></div>'
        ;(el.querySelector('.ob-city') as HTMLElement).textContent = CITY_CENTRE[c].name
        root.appendChild(el)
        const total = S.day?.totals?.perCity?.[c]?.found ?? tf.length
        ;(el.querySelector('.n') as HTMLElement).style.minWidth = fmt(total).length + 'ch' // the pill keeps its width while it counts
        labels.push({ city: c, tf, total, el, n: el.querySelector('.n') as HTMLElement, lastN: -1, shown: false, x: -1e9, y: -1e9 })
      }

      // posters: real films only (Biz.film.poster), five in all, spread over the day; the hero film always in. A poster
      // shows only once its picture has loaded; one that fails to load is never shown.
      const posters: Poster[] = []
      for (const c of CITIES) {
        const slots = SLOTS[c] ?? []
        const all = biz.filter((b) => b.city === c && b.film?.poster).map((b: Biz) => ({ b, t: D.filmAt.get(b.slug) ?? D.end })).sort((a, b) => a.t - b.t)
        let list = all
        if (list.length > slots.length) {
          const n = slots.length, pick = new Set<number>()
          for (let i = 0; i < n; i++) pick.add(Math.round((i * (list.length - 1)) / Math.max(1, n - 1)))
          const h = list.findIndex((x) => x.b.slug === hero)
          if (h >= 0 && !pick.has(h)) { let best = -1; for (const i of pick) if (best < 0 || Math.abs(i - h) < Math.abs(best - h)) best = i; pick.delete(best); pick.add(h) }
          list = list.filter((_, i) => pick.has(i))
        }
        // a film whose poster is upright (a vertical cut) gives its slot to the next film of the city by time
        const spare = all.filter((x) => !list.includes(x))
        const A = final[c]
        list.forEach((item, i) => {
          const [px, py] = slots[i]
          const el = document.createElement('div')
          el.className = 'ob-poster'
          const card = document.createElement('div')
          card.className = 'ob-poster-in'
          const img = document.createElement('img')
          const p: Poster = { city: c, k: posters.length, t: Math.min(TOTAL - 0.2, D.wallOf(item.t)), el, dx: w.W / 2 + (px - 960) * u - A.x, dy: w.H / 2 + (py - 540) * u - A.y, ready: false, dead: false, on: false, x: -1e9, y: -1e9 }
          img.alt = ''; img.decoding = 'async'
          img.onload = () => {
            const next = img.naturalWidth < img.naturalHeight * 1.3 ? spare.shift() : undefined
            if (next) { p.t = Math.min(TOTAL - 0.2, D.wallOf(next.t)); img.src = next.b.film!.poster } else p.ready = true
          }
          img.onerror = () => { p.dead = true }
          img.src = item.b.film!.poster
          card.appendChild(img)
          el.appendChild(card)
          root.appendChild(el)
          posters.push(p)
        })
      }

      // ---------- the card: found and films; under them the day as one line, from the first hunt to now ----------
      const dock = document.createElement('div')
      dock.className = 'ob-dock'
      dock.innerHTML =
        '<div class="ob-card">' +
        '<div class="ob-stats">' +
        '<div class="ob-stat" style="--i:0"><b class="ob-found">0</b><span>businesses found</span></div>' +
        '<div class="ob-stat" style="--i:1"><b class="ob-films-n">0</b><span>films finished</span></div>' +
        '</div>' +
        '<div class="ob-line" style="--i:2"><i class="ob-fill"></i></div>' +
        '<div class="ob-axis" style="--i:3"><span class="ob-a0"></span><span class="ob-a1"><i class="ob-now">now </i><b class="ob-clock"></b></span></div>' +
        '</div>'
      root.appendChild(dock)
      const q = <T extends Element>(s: string) => dock.querySelector(s) as T
      const elClock = q<HTMLElement>('.ob-clock'), elFound = q<HTMLElement>('.ob-found'), elFilms = q<HTMLElement>('.ob-films-n'), fill = q<HTMLElement>('.ob-fill')
      const card = q<HTMLElement>('.ob-card')
      q<HTMLElement>('.ob-a0').textContent = EET(D.start) + ' Startup Sauna'
      // the counts end exactly on day.json totals, the same way as the sauna beat (hud.tsx useReplay): an event without a
      // usable time still counts, spread over the replay
      const tot = S.day?.totals
      const totFound = tot?.found ?? D.T.found.length, totFilm = tot?.films ?? D.T.film.length
      const count = (a: number[], total: number, clock: number) => (clock >= D.end ? total : a.length ? Math.min(total, Math.round((ub(a, clock) / a.length) * total)) : 0)
      // the numbers keep the width of their totals, so the card does not change size while they count
      elFound.style.minWidth = fmt(totFound).length + 'ch'
      elFilms.style.minWidth = fmt(totFilm).length + 'ch'
      elClock.textContent = EET(D.start)

      // ---------- per frame: two uniforms; DOM only when something changed ----------
      // a remount inside the same beat (React recovering, a hot reload) carries on from where the replay was
      const keep = window as unknown as { __orbitT0?: number; __orbitOff?: number }
      const t0 = keep.__orbitT0 != null && keep.__orbitOff != null && performance.now() - keep.__orbitOff < 3000 ? keep.__orbitT0 : performance.now()
      keep.__orbitT0 = t0
      let lastMin = -1, lastFound = -1, lastFilm = -1, lastFill = -1, endOn = false
      let camKey = NaN, lastT = -1, tGate = 0, gated = false, allIn = false
      const live = {} as Record<CityId, { x: number; y: number; visible: boolean }>
      for (const c of CITIES) live[c] = { x: 0, y: 0, visible: false }
      let costSum = 0, costMax = 0, costN = 0
      const tr = (x: number, y: number) => 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)'
      const off = w.onFrame(() => {
        const c0 = performance.now()
        const t = FREEZE != null ? FREEZE * TOTAL + (FREEZE >= 1 ? 4 : 0) : (c0 - t0) / 1000
        pm.uniforms.uT.value = t; am.uniforms.uT.value = t
        if (uW !== w.W || uH !== w.H) { // the screen changed size
          const nu = Math.min(w.W / 1920, w.H / 1080)
          for (const p of posters) { p.dx *= nu / u; p.dy *= nu / u }
          u = nu; uW = w.W; uH = w.H
          root.style.setProperty('--u', u.toFixed(4) + 'px')
          am.uniforms.uRes.value.set(w.W, w.H)
        }

        // where the cities are on screen: only while the camera moves
        const me = w.camera.matrixWorld.elements
        const ck = me[12] + me[13] * 1.37 + me[14] * 1.91 + me[0] * 1e6 + me[5] * 2e6 + w.sx * 3e3 + w.sy * 7e3 + w.W
        const moved = ck !== camKey
        if (moved) {
          camKey = ck
          for (const c of CITIES) { const p = w.project(anchorLL[c].lat, anchorLL[c].lon, LIFT); const L = live[c]; L.x = Math.round(p.x * 2) / 2; L.y = Math.round(p.y * 2) / 2; L.visible = p.visible }
        }
        // posters wait until the camera has all but arrived (they would swing across the screen with the globe), then land in turn
        if (!gated && (!w.flying || w.flightT() > 0.9)) { gated = true; tGate = FREEZE != null ? -10 : t }
        const run = t <= TOTAL + 0.5 || lastT < 0 || !gated || t <= tGate + 1.5 || !allIn
        if (moved || run) {
          lastT = t
          const clock = D.clockAt(t)
          for (const L of labels) {
            const A = live[L.city]
            const nF = count(L.tf, L.total, clock)
            const shown = A.visible && (nF > 0 || L.city === 'helsinki')
            if (shown !== L.shown) { L.shown = shown; L.el.classList.toggle('on', shown) }
            if (!shown) continue
            if (A.x !== L.x || A.y !== L.y) { L.x = A.x; L.y = A.y; L.el.style.transform = tr(A.x, A.y) }
            if (nF !== L.lastN) { L.lastN = nF; L.n.textContent = fmt(nF) }
          }
          // posters at their film's time, 70 ms apart at the least
          allIn = true
          for (const p of posters) {
            const A = live[p.city]
            const on = p.ready && gated && t >= Math.max(p.t, tGate + p.k * 0.07) && A.visible
            if (on !== p.on) { p.on = on; p.el.classList.toggle('on', on) }
            if (!on) { if (!p.dead) allIn = false; continue }
            const x = A.x + p.dx, y = A.y + p.dy
            if (x === p.x && y === p.y) continue
            p.x = x; p.y = y
            p.el.style.transform = tr(x, y)
          }
          // the card
          const min = Math.floor(clock / 60000)
          if (min !== lastMin) { lastMin = min; elClock.textContent = EET(clock) }
          const nF = count(D.T.found, totFound, clock), nM = count(D.T.film, totFilm, clock)
          if (nF !== lastFound) { lastFound = nF; elFound.textContent = fmt(nF) }
          if (nM !== lastFilm) { lastFilm = nM; elFilms.textContent = fmt(nM) }
          const f = Math.round(Math.min(1, Math.max(0, (clock - D.start) / D.span)) * 1000) / 1000
          if (f !== lastFill) { lastFill = f; fill.style.transform = 'scaleX(' + f + ')' }
          if (f >= 1 !== endOn) { endOn = f >= 1; card.classList.toggle('end', endOn) }
        }
        const c = performance.now() - c0
        costSum += c; if (c > costMax) costMax = c
        if (++costN === 300) { ;(window as unknown as { __orbitCost: unknown }).__orbitCost = { meanMs: +(costSum / costN).toFixed(4), maxMs: +costMax.toFixed(3), frames: costN, t: +t.toFixed(1) }; costSum = 0; costMax = 0; costN = 0 }
      })

      return () => {
        off()
        keep.__orbitOff = performance.now()
        S.root?.classList.remove('orbit-on')
        w.overlay.remove(g)
        ag.dispose(); am.dispose(); pg.dispose(); pm.dispose()
        root.replaceChildren()
      }
    }
    // the world can be a moment away (a cold load on this beat, the scene recovering): wait for it, only while mounted
    let unmount: (() => void) | undefined, wait = 0
    const begin = () => { const w = S.world, root = host.current; if (w && root) unmount = mount(w, root); else wait = window.setTimeout(begin, 120) }
    begin()
    return () => { window.clearTimeout(wait); unmount?.() }
  }, [])

  return <div ref={host} className="ob-root" />
}
