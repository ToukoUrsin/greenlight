// Beat 'world' (2:26 to 2:42, music only): on the cut the hero film IS a billboard on One Times Square in Veikka's game world; the
// camera pulls back with no jump in the picture, the square opens up with every screen playing our ads, the camera sweeps up the
// square, dives down a subway entrance at its north end, the subway ride rushes through the tunnel (subway.ts) and arrives in the
// light the station comes out of: onStation() at exactly WORLD_TIMING.stationMs after the cut (the music's drums drop out there).
//
// Design (simple on purpose):
// - His build runs unchanged in ONE same-origin iframe (public/ts/, synced by tools/finale/ts-sync.sh) that lives in a fixed dock
//   on <body> for the whole life of the page. It is never re-parented and never visible to the eye (under the shell, opacity 0.001,
//   visibility:hidden while the beat is off). public/ts/gl-host.js is our side of the gl:* protocol (PROTOCOL.md): frame gate,
//   billboard, camera path.
// - What the audience sees is a MIRROR canvas in this layer: after each of his frames we copy his canvas into ours (one GPU blit).
//   So the lane lead's stacking holds (film above, sale chip above) and nothing of his DOM (HUD, badges) can ever show.
// - While the beat is off: his requestAnimationFrame is gated (zero frames), every video is paused, no timers or key listeners here.
// Usage (lane lead): <WorldLayer active={beat === 'world'} film={...} onTakeover={hideFilm} onStation={() => go('orbit')} />,
// mounted always, and preloadWorld() once at load.
import { useEffect, useRef, type CSSProperties } from 'react'
import { useShow } from '../../../store'

export interface WorldLayerProps {
  /** beat 'world' is on screen. When false: the iframe's render loop and videos are paused, everything stays loaded */
  active: boolean
  /** the hero film (clean 16:9 file, same one playing full screen) and the live current time of the playing film element */
  film: { src: string; poster: string; time: () => number; slug: string } | null
  /** called once per activation when this layer shows the film full screen, pixel-identical, at the film's own time */
  onTakeover: () => void
  /** called when the ride arrives at the station (the globe framing of beat 'orbit'): exactly stationMs after active */
  onStation: () => void
}

/** The beat's clock, ms after active turns true (= the cut = the music's hit). stationMs is when onStation() is called. */
export const WORLD_TIMING = {
  /** the film holds full frame on the billboard (the takeover happens inside this, ~250 ms after active) */
  holdMs: 1000,
  /** pull-back done: One Times Square's stack and the screens around it are in frame */
  revealMs: 4200,
  /** the sweep up the square (a half turn past the east side's screens) ends looking uptown; the descent starts */
  sweepEndMs: 8600,
  /** fade into the dark of the subway stair starts */
  fadeMs: 10020,
  /** black: we are down the stairs; the subway ride (subway.ts, 3.6 s) starts */
  subwayMs: 10400,
  /** the ride blooms into the station light; onStation() */
  stationMs: 14000,
} as const
export const WORLD_MS = WORLD_TIMING.stationMs

const Q = new URLSearchParams(location.search)
// his world: night look (the screens carry the picture) on the WebGL2 backend, so the stage laptop renders exactly what we tested on
// the GPU browser (which has no WebGPU adapter; his bloom pass renders black on WebGL2, so no bloom). ?tsargs=a,b adds flags;
// tsargs=day drops night, tsargs=webgpu lets his build pick WebGPU (its 'high' quality: bloom, more traffic; untested here).
const TS_EXTRA = (Q.get('tsargs') || '').split(',').filter(Boolean)
const TS_ARGS = ['nohud', 'nocityaudio', 'notitle', 'nosw', ...(TS_EXTRA.includes('webgpu') ? [] : ['webgl']), ...(TS_EXTRA.includes('night') ? ['night'] : []), ...TS_EXTRA.filter((a) => a !== 'day' && a !== 'night' && a !== 'webgpu')]   // day is the default (Touko 17:51 EET); ?tsargs=night is the night look
// ?ts=next loads the newer build synced beside the working one (public/ts-next, tools/finale/ts-sync.sh with GL_TS_NAME=ts-next);
// ?ts=next&tsride=native also hands the ride to that build's own subway -> ISS sequence (see PROTOCOL.md: gl:ride).
// THE SWITCH (one word): 'native' makes public/ts-next with Veikka's own subway ride the default; 'ours' is public/ts + subway.ts.
// Whatever it says, ?ts=ours forces ours, ?ts=next his new build with our ride, ?ts=next&tsride=native his ride.
const TS_DEFAULT = 'ours' as 'ours' | 'native'
const TS_Q = Q.get('ts')
// THE MODE (one word): 'ride' is the scripted flight and subway ride (public/ts). 'play' (the default) is a short opening (film -> billboard ->
// pull back to Veikka's player, PLAY_MS), then his game has the camera, the keyboard and the mouse (public/ts-next) until Enter,
// PageDown or his own subway ride to space end the beat. ?world=play / ?world=ride picks either whatever the constant says.
const WORLD_MODE = 'play' as 'play' | 'ride'
const PLAY = Q.get('world') === 'play' || (Q.get('world') !== 'ride' && WORLD_MODE === 'play')
const PLAY_MS = 3000
// THE BUILD play mode uses (one word): 'ts-new' is Veikka's newest head (63bbd2c: new station, walkable ISS, 2 ad atlases),
// 'ts-next' the one before (721281f). ?ts=new / ?ts=next force either; ?ts=ours is public/ts.
const PLAY_DIR = 'ts-head' as 'ts-head' | 'ts-new' | 'ts-next'
const TS_DIR = TS_Q === 'head' ? 'ts-head' : TS_Q === 'new' ? 'ts-new' : TS_Q === 'next' ? 'ts-next' : TS_Q === 'ours' ? 'ts' : PLAY ? PLAY_DIR : TS_DEFAULT === 'native' ? 'ts-next' : 'ts'
const RIDE_NATIVE = !PLAY && TS_DIR === 'ts-next' && (TS_Q === 'next' ? Q.get('tsride') === 'native' : true)
// his ride is 12.5 s on his clock; his clock runs this much faster while it lasts (8 s on ours). ?tsrate=1 is his own pace
const RIDE_RATE = Number(Q.get('tsrate')) || 1.56
const SRC = new URL('./' + TS_DIR + '/index.html?' + TS_ARGS.join('&'), document.baseURI).href
/** dev: ?glt=<s> freezes the beat clock (screenshots) */
const FROZEN = Q.has('glt') ? Number(Q.get('glt')) : null
const FOV = 45
const NIGHT = '#0B0D0C'

// ---------- small maths ----------
type V = [number, number, number]
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }

interface Hero { id?: string; center: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number }; width: number; height: number }
interface Plane { w: number; h: number }
interface Pose { pos: V; look: V; fov: number; roll?: number; quat?: number[] }

/** distance at which a w x h quad covers a viewport of this aspect exactly like the lead's film element (object-fit: cover) */
function coverDistance(w: number, h: number, aspect: number) {
  const tan = Math.tan((FOV * Math.PI) / 360)
  return aspect >= w / h ? w / 2 / (tan * aspect) : h / 2 / tan
}

// The flight after the hold, in his world's metres (x east, y up, z south; One Times Square's north face is at z 187.7 and looks
// north up the square; the subway stair we dive into is the prop at (-11.5, -176.8) under Two Times Square, open to the south).
// yaw: 0 looks south (at One Times Square), PI/2 east, PI north. Each key: t, x, y, z, yaw, pitch, fov, roll.
const KEYS: number[][] = [
  [1.0, 0, 0, 0, 0, 0, FOV, 0], // replaced by the pose in front of the billboard
  [2.5, 19.5, 37, 150, 0.02, 0.05, 48, 0],
  [4.2, 7, 33, 94, 0.16, 0.13, 54, 0],
  [5.6, -5, 31, 42, 1.3, 0.0, 58, -0.07],
  [7.0, -8.5, 27, -22, 2.72, -0.07, 60, -0.06],
  [8.6, -8, 16, -104, Math.PI, -0.1, 62, 0],
  [9.7, -11.5, 4.6, -158, Math.PI, -0.2, 66, 0],
  [10.4, -11.5, 0.35, -177.4, Math.PI, -0.72, 72, 0],
]
/** cubic Hermite through the keys, tangents by finite differences in time; the first key starts from rest */
function hermite(keys: number[][], t: number, out: number[]) {
  const n = keys.length
  let i = 0
  while (i < n - 2 && t > keys[i + 1][0]) i++
  const a = keys[i], b = keys[i + 1], dt = b[0] - a[0], u = clamp((t - a[0]) / dt)
  const h00 = 2 * u ** 3 - 3 * u * u + 1, h10 = u ** 3 - 2 * u * u + u, h01 = -2 * u ** 3 + 3 * u * u, h11 = u ** 3 - u * u
  for (let k = 1; k < a.length; k++) {
    const ma = i === 0 ? 0 : (b[k] - keys[i - 1][k]) / (b[0] - keys[i - 1][0])
    const mb = i + 2 < n ? (keys[i + 2][k] - a[k]) / (keys[i + 2][0] - a[0]) : (b[k] - a[k]) / dt
    out[k] = h00 * a[k] + h10 * dt * ma + h01 * b[k] + h11 * dt * mb
  }
  return out
}
const scratch: number[] = []
let keyed: number[][] | null = null, keyedFor = ''
/** width of the lead's film element as a fraction of the layer's width (1 at 16:9; less when its 16:9 box has side bars) */
let boxFrac = 1
function slerp(a: number[], b: number[], t: number): number[] {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const s = d < 0 ? -1 : 1
  d = Math.abs(d)
  if (d > 0.9995) { const o = a.map((x, i) => x + (b[i] * s - x) * t), l = Math.hypot(o[0], o[1], o[2], o[3]) || 1; return o.map((x) => x / l) }
  const th = Math.acos(d), k0 = Math.sin((1 - t) * th) / Math.sin(th), k1 = (Math.sin(t * th) / Math.sin(th)) * s
  return a.map((x, i) => x * k0 + b[i] * k1)
}

/** the camera path in his world (metres), t in seconds after active. Called inside his frame by gl-host.js */
export function worldPose(t: number, aspect: number, hero: Hero | null, plane: Plane | null): Pose | null {
  if (!hero) return null
  const C: V = [hero.center.x, hero.center.y, hero.center.z]
  const nl = Math.hypot(hero.normal.x, hero.normal.z) || 1
  const n: V = [hero.normal.x / nl, 0, hero.normal.z / nl]
  const w = plane?.w ?? Math.min(hero.width, (hero.height * 16) / 9), h = plane?.h ?? (w * 9) / 16
  // the billboard fills exactly the box the lead's film element has on screen (a 16:9 box: the full width, or less with side bars)
  const d0 = aspect >= w / h ? coverDistance(w, h, aspect) / boxFrac : coverDistance(w, h, aspect)
  const hold = WORLD_TIMING.holdMs / 1000
  // the hold: dead still on the billboard for the takeover, then the first centimetres of the pull
  const creep = 0.35 * smooth(0.3, hold, t) ** 2
  if (t <= hold) return { pos: [C[0] + n[0] * (d0 + creep), C[1], C[2] + n[2] * (d0 + creep)], look: C, fov: FOV }
  if (PLAY) {
    // play mode: one straight pull back up the square that ends exactly on his player's own camera (recorded by gl-host), so the
    // hand-over to his game has no jump
    const cam = host()?.cam
    const p0: V = [C[0] + n[0] * (d0 + 0.35), C[1], C[2] + n[2] * (d0 + 0.35)]
    if (!cam) return { pos: p0, look: C, fov: FOV }
    const u = clamp((t - hold) / (PLAY_MS / 1000 - hold)), e = u * u * u * (u * (u * 6 - 15) + 10)
    const yaw = Math.atan2(n[0], n[2])
    const er = smooth(0.25, 1, u)
    return {
      pos: [p0[0] + (cam.p[0] - p0[0]) * e, p0[1] + (cam.p[1] - p0[1]) * (e * (0.35 + 0.65 * e)), p0[2] + (cam.p[2] - p0[2]) * e],
      look: C, quat: slerp([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], cam.q, er), fov: FOV + (cam.fov - FOV) * e,
    }
  }
  const sig = aspect.toFixed(4) + '|' + C.join(',') + '|' + w + '|' + boxFrac
  if (!keyed || keyedFor !== sig) {
    keyed = KEYS.map((k) => k.slice())
    keyed[0] = [hold, C[0] + n[0] * (d0 + 0.35), C[1], C[2] + n[2] * (d0 + 0.35), Math.atan2(-n[0], -n[2]), 0, FOV, 0]
    keyedFor = sig
  }
  const k = hermite(keyed, Math.min(t, WORLD_TIMING.subwayMs / 1000), scratch)
  const cp = Math.cos(k[5])
  return { pos: [k[1], k[2], k[3]], look: [k[1] + Math.sin(k[4]) * cp * 20, k[2] + Math.sin(k[5]) * 20, k[3] + Math.cos(k[4]) * cp * 20], fov: k[6], roll: k[7] }
}

// ---------- homography: a w x h element onto four screen points (TL, TR, BR, BL) ----------
type M3 = number[]
const adj = (m: M3): M3 => [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]]
const mm = (a: M3, b: M3): M3 => { const c: number[] = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j]; c.push(s) } return c }
const mv = (m: M3, v: number[]) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
const basis = (p: number[]): M3 => { const m = [p[0], p[2], p[4], p[1], p[3], p[5], 1, 1, 1]; const v = mv(adj(m), [p[6], p[7], 1]); return mm(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]) }
function matrix3d(w: number, h: number, q: number[]) {
  // q: TL, TR, BR, BL; basis() wants corners 1,2,3 then 4 in the order TL, TR, BL, BR
  const s = basis([0, 0, w, 0, 0, h, w, h]), d = basis([q[0], q[1], q[2], q[3], q[6], q[7], q[4], q[5]])
  const t = mm(d, adj(s)).map((x, _i, a) => x / a[8])
  return 'matrix3d(' + [t[0], t[3], 0, t[6], t[1], t[4], 0, t[7], 0, 0, 1, 0, t[2], t[5], 0, t[8]].join(',') + ')'
}

// ---------- the subway ride (subway.ts, written in parallel; a fade through black stands in until it exists) ----------
interface SubwayLike { load(): Promise<void>; resize(w: number, h: number): void; render(t: number): void; dispose(): void }
const subMods = import.meta.glob<{ Subway: new (c: HTMLCanvasElement) => SubwayLike; SUBWAY_S?: number }>('./subway.ts')
const loadSubway = subMods['./subway.ts']
const ARRIVE = '#EAF7EF'

// ---------- module state: the one iframe (docked on <body> for life), the mirror, the subway ----------
interface GlHost {
  ready: boolean; paused: boolean; frames: number; canvas: HTMLCanvasElement | null
  hero: Hero | null; plane: Plane | null; film: { video: HTMLVideoElement } | null
  /** his own camera, recorded on every frame he drives it himself (world metres, quaternion x y z w) */
  cam?: { p: number[]; q: number[]; fov: number } | null
  cam0?: { p: number[]; q: number[]; fov: number } | null
  onFrame: ((f: { t: number; ndc: number[]; behind: boolean }) => void) | null
  afterFrame: (() => void) | null
  path: typeof worldPose | null
  clock: (() => number) | null
}
const S = {
  dock: null as HTMLDivElement | null,
  frame: null as HTMLIFrameElement | null,
  mirror: null as HTMLCanvasElement | null,
  mctx: null as CanvasRenderingContext2D | null,
  subCanvas: null as HTMLCanvasElement | null,
  subway: null as SubwayLike | null,
  ready: null as Promise<void> | null,
  warm: null as Promise<void> | null,
  native: false,
  /** dev: a fixed beat time (seconds), set by window.__glWorldSeek(t); null runs the real clock */
  freeze: null as number | null,
  /** debug state for screenshots and the lead's checks (kept truthful) */
  state: { ready: false, warm: false, active: false, takeover: false, station: false, t: 0, frames: 0, mirrored: 0, film: '', hero: '', subway: 'none' as 'none' | 'loading' | 'ready' | 'fallback', build: TS_DIR, mode: (PLAY ? 'play' : 'ride') as 'play' | 'ride', playing: false, left: '', activeAt: -1, flipAt: -1, flip: false, ride: 'ours' as 'ours' | 'native', native: false, paused: true, takeoverMs: -1, stationMs: -1, error: '' },
}
declare global { interface Window { __glWorld?: typeof S.state } }
window.__glWorld = S.state
;(window as unknown as { __glWorldSeek: (t: number | null) => void }).__glWorldSeek = (t) => { S.freeze = t }

const host = (): GlHost | null => { try { return (S.frame?.contentWindow as unknown as { __glHost?: GlHost } | null)?.__glHost ?? null } catch { return null } }
const send = (m: Record<string, unknown>) => { S.frame?.contentWindow?.postMessage(m, location.origin); if (m.type === 'gl:pause') S.state.paused = true; else if (m.type === 'gl:play' || m.type === 'gl:fly') S.state.paused = false }
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
/** the dock is "seen" by the browser (so his frames run) only while we warm it or the beat is on */
const dockOn = (on: boolean) => { if (S.dock) S.dock.style.visibility = on ? 'visible' : 'hidden' }

/** copy his canvas into ours; runs inside his frame, right after he rendered */
function mirror() {
  const src = host()?.canvas, m = S.mirror
  if (!src || !m || !src.width) return
  if (m.width !== src.width || m.height !== src.height) { m.width = src.width; m.height = src.height; S.mctx = null }
  const c = (S.mctx ??= m.getContext('2d', { alpha: false }))
  if (!c) return
  c.drawImage(src, 0, 0)
  S.state.mirrored++
}

// idle and ride: his page is never seen itself (the mirror is). Play: his page IS the picture, on top of everything, with the pointer
const DOCK_IDLE = 'position:fixed;inset:0;pointer-events:none;z-index:-1;opacity:0.001;contain:strict'
const DOCK_PLAY = 'position:fixed;inset:0;pointer-events:auto;z-index:2147483000;opacity:1;contain:strict;visibility:visible'
/** after a play: his player is put back at the spawn (gl-host) and a few hidden frames record his camera there; then the gate closes */
function settle() {
  let n = 0
  const step = () => {
    if (S.state.active) return
    if (++n < 24) requestAnimationFrame(step)
    else { send({ type: 'gl:pause' }); dockOn(false) }
  }
  requestAnimationFrame(step)
}

function ensure() {
  if (S.frame) return
  const d = document.createElement('div')
  d.setAttribute('aria-hidden', 'true')
  d.style.cssText = DOCK_IDLE
  const f = document.createElement('iframe')
  f.src = SRC
  f.title = 'Times Square'
  f.setAttribute('allow', 'autoplay; pointer-lock; fullscreen')
  f.setAttribute('inert', '')
  f.tabIndex = -1
  f.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none;background:' + NIGHT
  d.appendChild(f)
  document.body.appendChild(d)
  S.dock = d; S.frame = f
  S.mirror = document.createElement('canvas')
  S.mirror.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block'
  S.subCanvas = document.createElement('canvas')
  S.subCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;visibility:hidden'
  S.ready = new Promise<void>((resolve) => {
    const on = (e: MessageEvent) => {
      if (e.source !== f.contentWindow || e.data?.type !== 'gl:ready') return
      removeEventListener('message', on)
      S.native = S.state.native = !!e.data.native
      S.state.hero = e.data.hero?.id ?? ''
      S.state.ready = true
      resolve()
    }
    addEventListener('message', on)
  })
}

/** a few frames of his world at beat time t, with the gate opened for just that long (compiles pipelines, uploads textures) */
async function warmAt(times: number[]) {
  const h = host()
  if (!h || S.state.active) return
  h.path = worldPose
  h.afterFrame = mirror
  dockOn(true)
  for (const t of times) {
    if (S.state.active) return
    h.clock = () => t
    send({ type: 'gl:park', player: PLAY }); send({ type: 'gl:play' })
    const f0 = h.frames
    for (let i = 0; i < 90 && h.frames < f0 + 3 && !S.state.active; i++) await nextFrame()
  }
  if (!S.state.active) { send({ type: 'gl:pause' }); dockOn(false) }
}

/** Load the iframe hidden and warm it (world built, ad videos decoding, the path's pipelines compiled), and the subway. */
export function preloadWorld(): Promise<void> {
  ensure()
  if (!S.warm) {
    const world = (async () => {
      await S.ready
      if (S.native) { send({ type: 'gl:pause' }); dockOn(false); return }
      if (RIDE_NATIVE) {
        // his station's shaders and textures, hidden and ahead of time (else the first ride stalls for seconds)
        await new Promise<void>((resolve) => {
          const on = (e: MessageEvent) => { if (e.source === S.frame?.contentWindow && e.data?.type === 'gl:warm-ride') { removeEventListener('message', on); resolve() } }
          addEventListener('message', on); setTimeout(() => { removeEventListener('message', on); resolve() }, 12000)
          dockOn(true); send({ type: 'gl:warm-ride' })
        })
      }
      if (PLAY) {
        // his station once (hidden), then his own camera at the spawn (the opening ends on it), then the opening's own views
        const h = host()
        await new Promise<void>((resolve) => {
          const on = (e: MessageEvent) => { if (e.source === S.frame?.contentWindow && e.data?.type === 'gl:warm-ride') { removeEventListener('message', on); resolve() } }
          addEventListener('message', on); setTimeout(() => { removeEventListener('message', on); resolve() }, 30000)
          dockOn(true); send({ type: 'gl:warm-ride' })
        })
        if (!S.state.active) { dockOn(true); send({ type: 'gl:release' }); send({ type: 'gl:play' }) }
        if (h) h.cam = null
        for (let i = 0; i < 300 && !(h?.cam && i > 20) && !S.state.active; i++) await nextFrame()
        if (h?.cam && !S.state.active) h.cam0 = { p: h.cam.p.slice(), q: h.cam.q.slice(), fov: h.cam.fov }
        await warmAt([0, 1.6, 2.1, 2.5, 2.8, 3, 0])
        return
      }
      await warmAt([0, 2.5, 4.2, 5.6, 7, 8.6, 9.7, 10.3, 0])
    })().catch((e) => { S.state.error = 'world: ' + String(e); console.warn('world: warm', e) })
    const sub = (async () => {
      if (!loadSubway) { S.state.subway = 'fallback'; return }
      S.state.subway = 'loading'
      const m = await loadSubway()
      const s = new m.Subway(S.subCanvas!)
      await s.load()
      s.resize(innerWidth, innerHeight)
      s.render(0.01)
      S.subway = s
      S.state.subway = 'ready'
    })().catch((e) => { S.state.subway = 'fallback'; S.state.error = 'subway: ' + String(e); console.warn('world: subway', e) })
    S.warm = Promise.all([world, sub]).then(() => { S.state.warm = true })
  }
  return S.warm
}

const LAYER: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none' }

export default function WorldLayer({ active, film, onTakeover, onStation }: WorldLayerProps) {
  const box = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const subSlot = useRef<HTMLDivElement>(null)
  const vid = useRef<HTMLVideoElement>(null)
  const black = useRef<HTMLDivElement>(null)
  const light = useRef<HTMLDivElement>(null)
  const cb = useRef({ onTakeover, onStation, film })
  cb.current = { onTakeover, onStation, film }

  // our two canvases move into this layer once (plain canvases: moving them costs nothing and loses nothing)
  useEffect(() => {
    ensure()
    slot.current!.appendChild(S.mirror!)
    subSlot.current!.appendChild(S.subCanvas!)
    void preloadWorld()
  }, [])

  // the film: our own muted copy for the takeover, and the billboard's copy inside his world (both paused until the beat)
  useEffect(() => {
    const v = vid.current!
    if (!film) { v.removeAttribute('src'); v.load(); S.state.film = ''; return }
    const abs = new URL(film.src, document.baseURI).href
    if (v.src !== abs) { v.src = abs; v.preload = 'auto'; v.load() }
    S.state.film = film.slug
    let gone = false
    const slug = film.slug
    void S.ready?.then(async () => {
      if (gone) return
      send({ type: 'gl:billboard', src: abs, slug, t: 0, play: false })
      await S.warm
      if (!gone && !S.native) await warmAt([0])   // the billboard's own pipeline and first video frame
    })
    return () => { gone = true }
  }, [film?.src])

  useEffect(() => {
    const el = box.current!, v = vid.current!
    S.state.active = active
    if (!active) return
    const T = WORLD_TIMING
    const t0 = performance.now()
    S.state.activeAt = t0; S.state.flipAt = -1; S.state.flip = false
    const clock = () => S.freeze ?? FROZEN ?? (performance.now() - t0) / 1000
    let dead = false, raf = 0, took = false, stationed = false, flying = false, worldOff = false, videoOk = false, synced = false, playing = false, played = false
    let size = { w: 0, h: 0 }, fv = { w: 0, h: 0 }, mirrored0 = S.state.mirrored
    S.state.takeover = false; S.state.station = false; S.state.takeoverMs = -1; S.state.stationMs = -1; S.state.t = 0
    const fit = () => {
      const W = el.clientWidth || innerWidth, H = el.clientHeight || innerHeight
      size = { w: W, h: H }
      // our film copy is laid out exactly like the lead's film element (its real box on screen: a 16:9 box, contain), then rides
      // the billboard's corners. If that element is not there or is mid-transform, the same 16:9 contain box of this layer.
      const r = document.querySelector('.fin-film video')?.getBoundingClientRect()
      const cw = Math.min(W, (H * 16) / 9), er = el.getBoundingClientRect()
      const ok = !!r && r.width > 0 && Math.abs(r.width / r.height - 16 / 9) < 0.02 && Math.abs(r.left + r.width / 2 - (er.left + W / 2)) < 3 && Math.abs(r.top + r.height / 2 - (er.top + H / 2)) < 3 && (Math.abs(r.width - cw) < cw * 0.02 || Math.abs(r.width - Math.max(W, (H * 16) / 9)) < W * 0.02)
      const fw = ok ? r!.width : cw
      boxFrac = clamp(fw / W, 0.3, 1.2)
      fv = { w: fw, h: (fw * 9) / 16 }
      v.style.width = fv.w + 'px'; v.style.height = fv.h + 'px'
      S.subway?.resize(W, H)
    }
    fit()
    v.style.visibility = 'visible'; v.style.opacity = '1'
    v.style.transform = 'translate(' + (size.w - fv.w) / 2 + 'px,' + (size.h - fv.h) / 2 + 'px)'
    black.current!.style.opacity = '0'; light.current!.style.opacity = '0'
    S.subCanvas!.style.visibility = 'hidden'
    S.mirror!.style.visibility = 'visible'

    // ?ts=next&tsride=native: 'no' until the dive ends, then 'native' (his subway -> ISS ride runs, he posts gl:station) or 'ours'
    let ride: 'no' | 'native' | 'ours' = 'no', rideT = 0
    const onMsg = (e: MessageEvent) => {
      const d = e.data
      if (e.source !== S.frame?.contentWindow || !d) return
      if (d.type === 'gl:key' && playing) {
        // the presenter's clicker, pressed while his game has the keys
        if (d.key === 'PageDown') leave('PageDown')
        else if (d.key === 'PageUp') { S.state.left = 'PageUp'; giveBack(); useShow.getState().set({ beat: 'pay' }) }
        return
      }
      if (d.type !== 'gl:station') return
      if (PLAY) { if (playing && d.from === 'Enter') leave('Enter'); return }   // his ride ends in his space station and stays there
      if (ride === 'native' && light.current) light.current.style.opacity = '1'   // his white peak: we leave on white
      station()
    }
    addEventListener('message', onMsg)

    // ---- play mode: his game gets the picture, the keyboard and the mouse; and gives them back
    const focusGame = () => { try { S.frame?.focus(); S.frame?.contentWindow?.focus() } catch { /* gone */ } }
    const onKey = (e: KeyboardEvent) => {
      // a key that landed on our page while he plays (focus was lost): Enter leaves, PageDown / PageUp are the shell's, the rest goes back to his game
      if (!playing) return
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); leave('Enter') }
      else if (e.key !== 'PageDown' && e.key !== 'PageUp') focusGame()
    }
    const handOver = () => {
      if (playing || played || dead || stationed) return
      playing = played = true
      const h = host()
      if (h) h.onFrame = null
      v.pause(); v.style.visibility = 'hidden'
      // his player has the picture from this very call on, and goes straight into his backflip (a build without one: nothing happens)
      const hp = h as unknown as { playNow?: (on: boolean) => void } | null
      if (hp?.playNow) hp.playNow(true); else send({ type: 'gl:playmode', on: true })
      try {
        const flip = (S.frame?.contentWindow as unknown as { backflip?: () => void } | null)?.backflip
        if (typeof flip === 'function') { flip(); S.state.flip = true }
      } catch { /* his build changed */ }
      S.state.flipAt = performance.now()
      S.dock!.style.cssText = DOCK_PLAY
      S.frame!.removeAttribute('inert'); S.frame!.style.pointerEvents = 'auto'
      focusGame()
      addEventListener('keydown', onKey, true)
      addEventListener('focus', focusGame)
      useShow.getState().set({ hold: true })
      S.state.playing = true
    }
    const giveBack = () => {
      if (!playing) return
      playing = false
      removeEventListener('keydown', onKey, true)
      removeEventListener('focus', focusGame)
      try { S.frame?.contentDocument?.exitPointerLock() } catch { /* none */ }
      S.dock!.style.cssText = DOCK_IDLE
      S.frame!.setAttribute('inert', ''); S.frame!.style.pointerEvents = 'none'
      S.frame!.blur(); window.focus()
      useShow.getState().set({ hold: false })
      S.state.playing = false
    }
    /** out of his world to the station (Enter, PageDown, or his own subway ride reaching space): we leave on white */
    const leave = (how: string) => {
      S.state.left = how
      if (light.current) light.current.style.opacity = '1'
      giveBack()
      station()
    }

    const station = () => {
      if (stationed || dead) return
      stationed = true
      S.state.station = true; S.state.stationMs = Math.round(performance.now() - t0)
      cb.current.onStation()
    }
    const takeover = () => {
      if (took || dead) return
      took = true
      el.style.opacity = '1'
      S.state.takeover = true; S.state.takeoverMs = Math.round(performance.now() - t0)
      cb.current.onTakeover()
    }
    /** the lead's film element stands in its full box (it flies back from the payment card for the first 0.7 s): only then may we take over */
    const filmHome = () => {
      const r = document.querySelector('.fin-film video')?.getBoundingClientRect()
      return !r || !r.width || (Math.abs(r.width - fv.w) < 2 && Math.abs(r.left + r.width / 2 - (el.getBoundingClientRect().left + size.w / 2)) < 2)
    }
    /** his world is built: hand it our clock and path and open the gate */
    const fly = () => {
      const h = host()
      if (flying || !h || !h.ready) return
      flying = true
      dockOn(true)
      h.path = worldPose
      h.clock = clock
      h.afterFrame = mirror
      h.onFrame = (f) => {
        S.state.frames = h.frames
        if (f.behind) { v.style.visibility = 'hidden'; return }
        const q = f.ndc.map((x, i) => (i % 2 === 0 ? ((x + 1) / 2) * size.w : ((1 - x) / 2) * size.h))
        v.style.transform = matrix3d(fv.w, fv.h, q)
      }
      mirrored0 = S.state.mirrored
      send({ type: 'gl:fly', at: clock(), stationAt: T.stationMs / 1000, player: PLAY })
    }

    // sync our copy to the live film: seek a little ahead, hold that frame until the live film reaches it, then run together
    const f = cb.current.film
    const live = FROZEN === null && S.freeze === null
    let target = 0
    if (f && v.src && live) {
      target = Math.min(f.time() + 0.25, (v.duration || 1e9) - 0.04)
      try { v.currentTime = target } catch { /* not loaded */ }
      send({ type: 'gl:billboard', src: v.src, slug: f.slug, t: target, play: false })
    } else if (f && v.src) {
      // frozen clock (screenshots): a fixed frame of the film
      const ft = Math.min(17.5 + (S.freeze ?? FROZEN ?? 0), (v.duration || 20) - 0.1)
      try { v.currentTime = ft } catch { /* not loaded */ }
      send({ type: 'gl:billboard', src: v.src, slug: f.slug, t: ft, play: false })
      videoOk = true
    } else { v.style.visibility = 'hidden'; videoOk = true }

    const tick = () => {
      if (dead) return
      raf = requestAnimationFrame(tick)
      const t = clock()
      S.state.t = t
      if (size.w !== (el.clientWidth || innerWidth) || size.h !== (el.clientHeight || innerHeight)) fit()
      if (!flying && !worldOff) fly()
      // ---- the takeover: our copy shows the very frame the live film shows, over the billboard that shows it too
      if (!videoOk && f) {
        const ft = f.time()
        if ((ft >= target - 0.012 && !v.seeking && v.readyState >= 2) || t > 0.7) {
          if (t > 0.7) { try { v.currentTime = ft } catch { /* not loaded */ } }
          videoOk = true
          void v.play().catch(() => {})
          send({ type: 'gl:billboard', src: v.src, slug: f.slug, t: Math.max(target, ft), play: true })
        }
      }
      if (!took && videoOk && ((flying && S.state.mirrored > mirrored0 && (t >= 0.9 || filmHome())) || t >= T.fadeMs / 1000)) takeover()
      if (took && !synced && !live) synced = true
      // our DOM copy rides the billboard for the first metres, then the in-world texture carries it; keep the two in step
      const bv = host()?.film?.video
      if (live && bv && !v.paused && !v.ended && t < 3) {
        const d = v.currentTime - bv.currentTime
        bv.playbackRate = Math.abs(d) < 1 ? 1 + clamp(d * 2, -0.3, 0.3) : 1
      } else if (bv && bv.playbackRate !== 1) bv.playbackRate = 1
      v.style.opacity = String(1 - smooth(2.0, 2.6, t))
      if (t > 2.7 && !v.paused) v.pause()
      // ---- down the stairs into the dark, the ride, the light
      const ts = t - T.subwayMs / 1000
      if (S.native) { /* his build flies itself to the station and posts gl:station; we only mirror it */ }
      else if (PLAY) { if (live && took && t >= PLAY_MS / 1000) handOver() }
      else if (RIDE_NATIVE && live && ts >= 0 && ride !== 'ours') {
        if (ride === 'no') {
          const sub = (S.frame?.contentWindow as unknown as { __subway?: { state(): { train: boolean; where: string } } } | null)?.__subway
          ride = sub && sub.state().train && sub.state().where === 'street' ? 'native' : 'ours'
          if (ride === 'native') { rideT = t; S.state.ride = 'native'; send({ type: 'gl:ride', hold: 0, rate: RIDE_RATE }); const h = host(); if (h) h.onFrame = null }
        }
        if (ride === 'native') {
          // his white flash and his colour grade live in his page's DOM/CSS, not in the canvas: carry them onto the mirror
          const fd = S.frame?.contentDocument
          black.current!.style.opacity = String(1 - smooth(0.1, 0.6, t - rideT))
          light.current!.style.opacity = fd?.getElementById('subway-flash')?.style.opacity || '0'
          S.mirror!.style.filter = host()?.canvas?.style.filter || ''
          if (!stationed && t - rideT > 12.5 / RIDE_RATE + 6) station()   // his ride is 12.5 s on his clock; never hang here
        }
      }
      else {
        black.current!.style.opacity = String(smooth(T.fadeMs / 1000, T.subwayMs / 1000 - 0.02, t))
        const riding = ts >= 0
        if (riding && !worldOff) { worldOff = true; send({ type: 'gl:pause' }); dockOn(false); const h = host(); if (h) h.onFrame = null }
        if (!riding && worldOff && !live) { worldOff = false; flying = false }   // dev seek back
        const len = (T.stationMs - T.subwayMs) / 1000
        if (S.subway) {
          S.subCanvas!.style.visibility = riding ? 'visible' : 'hidden'
          if (riding) S.subway.render(clamp(ts, 0, len))
        } else light.current!.style.opacity = String(riding ? smooth(len - 0.35, len, ts) : 0)
      }
      if (!stationed && live && !PLAY && t >= T.stationMs / 1000 && ride !== 'native' && !(RIDE_NATIVE && ride === 'no')) station()
    }
    raf = requestAnimationFrame(tick)
    tick()
    // the hand-over on the clock, not on the next frame: PLAY_MS after the beat opened (the music's drop is timed to it)
    // director 18:02 EET: in play mode the shell's arrows and Space are held from the moment the beat opens (a second press in the first 3 s skipped Times Square); PageDown / PageUp still move
    if (PLAY && live) useShow.getState().set({ hold: true })
    const exact = PLAY && live ? window.setTimeout(() => { if (took) handOver() }, Math.max(0, PLAY_MS - (performance.now() - t0))) : 0
    // Times Square is left by PageDown / PageUp / Enter only, from its first frame: an arrow or Space in the 3 s before the hand-over
    // skipped the whole beat (Touko, deployed v6, 18:01 EET)
    const held = PLAY && live
    if (held) useShow.getState().set({ hold: true })
    return () => {
      dead = true
      clearTimeout(exact)
      cancelAnimationFrame(raf)
      removeEventListener('message', onMsg)
      giveBack()
      if (held) useShow.getState().set({ hold: false })
      if (PLAY) useShow.getState().set({ hold: false })   // also when the beat was left before the hand-over
      const h = host()
      if (h) { h.onFrame = null; h.clock = () => 0 }
      S.state.takeover = false; S.state.active = false
      el.style.opacity = '0'
      S.subCanvas!.style.visibility = 'hidden'
      S.mirror!.style.visibility = 'hidden'; S.mirror!.style.filter = ''
      v.pause(); v.style.visibility = 'hidden'
      send({ type: 'gl:billboard', play: false })
      if (played) { send({ type: 'gl:playmode', on: false }); settle() }
      else { send({ type: 'gl:pause' }); dockOn(false) }
    }
  }, [active])

  return (
    <div ref={box} style={{ position: 'absolute', inset: 0, opacity: 0, overflow: 'hidden', background: NIGHT, pointerEvents: 'none', contain: 'strict' }}>
      <div ref={slot} style={LAYER} />
      <video ref={vid} muted playsInline preload="auto" style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', objectFit: 'fill', willChange: 'transform', pointerEvents: 'none', visibility: 'hidden' }} />
      <div ref={black} style={{ ...LAYER, opacity: 0, background: '#000' }} />
      <div ref={subSlot} style={LAYER} />
      <div ref={light} style={{ ...LAYER, opacity: 0, background: ARRIVE }} />
    </div>
  )
}
