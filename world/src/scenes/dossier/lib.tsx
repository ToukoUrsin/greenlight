// Shared pieces of the dossier lane: the 1920x1080 canvas, data cache, building anchor, leader lines, replay clock.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export const CW = 1920, CH = 1080

/** canvas scale and offset: the lane draws on a fixed 1920x1080 canvas, centred and scaled to the window */
export function fit() {
  const s = Math.min(innerWidth / CW, innerHeight / CH)
  return { s, ox: (innerWidth - CW * s) / 2, oy: (innerHeight - CH * s) / 2 }
}
export function toCanvas(x: number, y: number) { const f = fit(); return { x: (x - f.ox) / f.s, y: (y - f.oy) / f.s } }

export function Canvas({ children }: { children: ReactNode }) {
  const [f, setF] = useState(fit)
  useEffect(() => { const r = () => setF(fit()); addEventListener('resize', r); return () => removeEventListener('resize', r) }, [])
  return <div className="dz-canvas" style={{ transform: `translate(${f.ox}px,${f.oy}px) scale(${f.s})` }}>{children}</div>
}

// ---------- data ----------
const cache = new Map<string, Promise<any>>()
export function getJSON<T = any>(url: string): Promise<T> {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json() }))
  return cache.get(url)!
}
export function useJSON<T = any>(url: string | null): T | null {
  const [v, setV] = useState<T | null>(null)
  useEffect(() => { let live = true; setV(null); if (url) getJSON<T>(url).then((d) => live && setV(d)).catch((e) => console.warn('dossier', e)); return () => { live = false } }, [url])
  return v
}
const imgs = new Map<string, Promise<void>>()
export function warmImage(src: string) {
  if (!imgs.has(src)) imgs.set(src, new Promise((res) => { const i = new Image(); i.decoding = 'async'; i.src = src; i.decode().then(() => res(), () => res()) }))
  return imgs.get(src)!
}
/** a film fetched and its first frames decoded before the show starts; the element is kept so the browser's media cache stays warm */
const vids = new Map<string, Promise<void>>()
const keptVids: HTMLVideoElement[] = []
export function warmVideo(src: string, ms = 12000) {
  if (!vids.has(src)) vids.set(src, new Promise((res) => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'
    const t = setTimeout(done, ms)
    function done() { clearTimeout(t); res() }
    v.addEventListener('canplaythrough', done, { once: true }); v.addEventListener('error', done, { once: true })
    v.src = src; v.load(); keptVids.push(v)
  }))
  return vids.get(src)!
}

// ---------- entering a beat ----------
/** increments each time on turns true: use as a React key so a beat replays from its start every time it is entered */
export function useEntry(on: boolean) {
  const [n, setN] = useState(0)
  const was = useRef(false)
  useEffect(() => { if (on && !was.current) setN((v) => v + 1); was.current = on }, [on])
  return n
}

/** true while on, and for ms after it turns off: keeps a beat's content mounted through its fade-out */
export function useLinger(on: boolean, ms = 460) {
  const [v, setV] = useState(on)
  useEffect(() => { if (on) { setV(true); return } const t = setTimeout(() => setV(false), ms); return () => clearTimeout(t) }, [on, ms])
  return on || v
}

/** DEPRECATED (per-frame React state): use useFrame / useSteps. ms since the beat was entered, ticking with rAF while on */
export function useElapsed(on: boolean, fps = 30) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!on) return
    const t0 = performance.now(); let raf = 0, last = 0
    const tick = (now: number) => { if (now - last > 1000 / fps) { last = now; setT(now - t0) } raf = requestAnimationFrame(tick) }
    setT(0); raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on, fps])
  return t
}

/** rAF loop without React state: cb(ms since entry) every frame while on. Write to the DOM through refs inside cb (textContent, style); never setState per frame. */
export function useFrame(on: boolean, cb: (ms: number) => void) {
  const cbr = useRef(cb); cbr.current = cb
  useEffect(() => {
    if (!on) return
    const t0 = performance.now(); let raf = 0
    const tick = (now: number) => { cbr.current(now - t0); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on])
}
/** a step counter that re-renders only when the step changes: returns how many of the ascending times (ms after entry) have passed. Use for "which items have landed", not for clocks. */
export function useSteps(on: boolean, times: number[]) {
  const [n, setN] = useState(0)
  const nr = useRef(0)
  useEffect(() => {
    nr.current = 0; setN(0)
    if (!on) return
    const t0 = performance.now(); let to = 0
    const next = () => {
      const t = performance.now() - t0
      let k = nr.current; while (k < times.length && times[k] <= t) k++
      if (k !== nr.current) { nr.current = k; setN(k) }
      if (k < times.length) to = window.setTimeout(next, Math.max(8, times[k] - t))
    }
    next()
    return () => clearTimeout(to)
  }, [on, times])
  return n
}

// ---------- the building ----------
/** where the opened business sits on screen in canvas px. Uses window.world.project when the city lane is there; else the left-third fallback. */
export const FALLBACK = { x: 330, y: 610 }
export function worldReady() { return !!(window.world && window.world.ready) }
export function useWorldReady() {
  const [r, setR] = useState(worldReady())
  useEffect(() => { if (r) return; const i = setInterval(() => { if (worldReady()) { setR(true); clearInterval(i) } }, 400); return () => clearInterval(i) }, [r])
  return r
}
/** calls cb(x, y, visible) with the canvas position of lat/lon after every world frame (or once with the fallback) */
/** alt undefined: the city lane answers with the roof of that business (the same point its own pin stands on) */
export function useAnchor(on: boolean, lat: number | undefined, lon: number | undefined, cb: (x: number, y: number, vis: boolean) => void, alt?: number) {
  const ready = useWorldReady()
  const cbr = useRef(cb); cbr.current = cb
  useLayoutEffect(() => {
    if (!on) return
    if (!ready || lat == null || lon == null || !window.world) { cbr.current(FALLBACK.x, FALLBACK.y, true); return }
    const w = window.world
    const run = () => { const p = w.project(lat, lon, alt); if (!p) return; const c = toCanvas(p.x, p.y); cbr.current(c.x, c.y, p.visible) }
    run()
    return w.onFrame(run)
  }, [on, ready, lat, lon, alt])
}

/** a curved hairline from the building to a fixed point on the wall. Redrawn only when the building moves on screen (camera flying), never through React; no SVG filters. */
export function Leader({ on, lat, lon, to, dot = true, flow = true }: { on: boolean; lat?: number; lon?: number; to: { x: number; y: number }; dot?: boolean; flow?: boolean }) {
  const path = useRef<SVGPathElement>(null), glow = useRef<SVGPathElement>(null), mark = useRef<HTMLDivElement>(null), beads = useRef<SVGGElement>(null)
  const pid = 'dzl' + useId().replace(/[^a-z0-9]/gi, '')
  const last = useRef({ x: NaN, y: NaN, vis: true })
  useAnchor(on, lat, lon, (x, y, vis) => {
    const l = last.current
    if (Math.abs(x - l.x) < 0.5 && Math.abs(y - l.y) < 0.5 && vis === l.vis) return
    l.x = x; l.y = y; l.vis = vis
    const mx = x + (to.x - x) * 0.55
    const d = `M${x.toFixed(1)},${y.toFixed(1)} C${mx.toFixed(1)},${y.toFixed(1)} ${mx.toFixed(1)},${to.y} ${to.x},${to.y}`
    path.current?.setAttribute('d', d); glow.current?.setAttribute('d', d)
    if (mark.current) { mark.current.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; mark.current.style.opacity = vis ? '1' : '0' }
    if (path.current) path.current.style.opacity = vis ? '1' : '0'
    if (glow.current) glow.current.style.opacity = vis ? '' : '0'
    if (beads.current) beads.current.style.opacity = vis ? '1' : '0'
  })
  return (
    <>
      <svg className="dz-leader" width={CW} height={CH} viewBox={`0 0 ${CW} ${CH}`}>
        <path ref={glow} className="dz-leader-glow" pathLength={1} />
        <path ref={path} id={pid} className="dz-leader-path" pathLength={1} />
        {/* what the agents read about this business, on its way into the sheet */}
        {flow && <g ref={beads} className="dz-leader-beads" style={{ opacity: 0 }}>
          {[0, 1, 2, 3].map((i) => <circle key={i} r={5}><animateMotion dur="2.4s" begin={(0.9 + i * 0.6).toFixed(1) + 's'} repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keySplines=".4 0 .6 1"><mpath href={'#' + pid} /></animateMotion><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.12;.85;1" dur="2.4s" begin={(0.9 + i * 0.6).toFixed(1) + 's'} repeatCount="indefinite" /></circle>)}
        </g>}
      </svg>
      {dot && <div ref={mark} className="dz-mark"><i className="ring" /><i className="core" /></div>}
    </>
  )
}

// ---------- replay of real timestamps ----------
/** maps real ISO times onto a replay of totalMs: real gaps kept in proportion, long idle gaps capped at capS seconds. Returns offsets (ms) per input and the real span. */
export function replay(times: (string | null | undefined)[], totalMs: number, capS = 25, startMs = 400) {
  const ts = times.map((t) => (t ? new Date(t).getTime() : NaN))
  const sorted = [...new Set(ts.filter((t) => !isNaN(t)))].sort((a, b) => a - b)
  const comp = new Map<number, number>(); let acc = 0
  sorted.forEach((t, i) => { if (i) acc += Math.min(t - sorted[i - 1], capS * 1000); comp.set(t, acc) })
  const k = acc > 0 ? totalMs / acc : 0
  const at = ts.map((t) => (isNaN(t) ? startMs : startMs + (comp.get(t) ?? 0) * k))
  const first = sorted[0] ?? Date.now(), last = sorted[sorted.length - 1] ?? first
  /** the real clock time shown at replay ms */
  const clock = (ms: number) => {
    const c = Math.max(0, ms - startMs) / (k || 1)
    for (let i = 1; i < sorted.length; i++) { const a = comp.get(sorted[i - 1])!, b = comp.get(sorted[i])!; if (c <= b) return sorted[i - 1] + (b > a ? (c - a) / (b - a) : 0) * (sorted[i] - sorted[i - 1]) }
    return last
  }
  return { at, first, last, realMs: last - first, speed: k ? (last - first) / totalMs : 1, clock }
}

const loadedFonts = new Set<string>()
/** loads a business's own brand font (files under media) as family "biz-<slug>" */
export async function loadBizFont(slug: string, files: { weight: number; style: string; url: string }[]) {
  if (!files?.length || loadedFonts.has(slug)) return
  loadedFonts.add(slug)
  await Promise.all(files.map(async (f) => { try { const ff = new FontFace('biz-' + slug, `url(${f.url})`, { weight: String(f.weight), style: f.style }); await ff.load(); document.fonts.add(ff) } catch (e) { console.warn('font', e) } }))
}

// ---------- formatting ----------
export const hhmmss = (iso: string) => new Date(iso).toISOString().slice(11, 19)
/** EET clock, the room's time zone */
export const eet = (iso: string | number) => new Date(new Date(iso).getTime() + 2 * 3600e3).toISOString().slice(11, 19)
export const host = (u?: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, '') : '' } catch { return u || '' } }
export const ago = (iso: string) => { const d = (Date.now() - new Date(iso).getTime()) / 864e5; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? Math.round(d) + ' days ago' : d < 730 ? Math.round(d / 30.4) + ' months ago' : Math.round(d / 365) + ' years ago' }
