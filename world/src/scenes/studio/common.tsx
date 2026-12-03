import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { video } from './data'

/** seconds since `on` turned true (0 while off), at ~30 fps */
const HOLD = Number(new URLSearchParams(location.search).get('st_t') ?? NaN) // screenshots: freeze the station clock at this second
export function useClock(on: boolean, fps = 30) {
  const [t, setT] = useState(0)
  if (!isNaN(HOLD)) return on ? HOLD : 0
  useEffect(() => {
    if (!on) { setT(0); return }
    const t0 = performance.now(); let raf = 0, last = 0
    const f = (now: number) => { raf = requestAnimationFrame(f); if (now - last > 1000 / fps) { last = now; setT((now - t0) / 1000) } }
    raf = requestAnimationFrame(f)
    return () => cancelAnimationFrame(raf)
  }, [on, fps])
  return t
}

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3)

/** a pooled <video> shown here; plays only while on. The frames are drawn to a canvas: a <video> element inside the 3D stage
 *  halves the frame rate of the whole page (measured: two 540 px films, 31 fps against 61). */
export function Vid({ src, on, style, rate = 1, restart = true }: { src: string; on: boolean; style?: CSSProperties; rate?: number; restart?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const v = video(src), c = ref.current!, g = c.getContext('2d')!
    let raf = 0, last = -1
    const paint = () => {
      if (v.readyState < 2 || !v.videoWidth) return
      const W = c.clientWidth || v.videoWidth, H = c.clientHeight || v.videoHeight
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; last = -1 }
      if (v.currentTime === last) return
      last = v.currentTime
      const s = Math.max(W / v.videoWidth, H / v.videoHeight), sw = W / s, sh = H / s // cover
      g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, W, H)
    }
    const loop = () => { paint(); raf = requestAnimationFrame(loop) }
    if (on) loop(); else paint()
    v.addEventListener('seeked', paint); v.addEventListener('loadeddata', paint)
    return () => { cancelAnimationFrame(raf); v.removeEventListener('seeked', paint); v.removeEventListener('loadeddata', paint) }
  }, [src, on])
  useEffect(() => () => { video(src).pause() }, [src])
  useEffect(() => {
    const v = video(src)
    if (on) { if (restart) try { v.currentTime = 0 } catch {} v.playbackRate = rate; v.play().catch(() => {}) } else v.pause()
  }, [on, src, rate, restart])
  return <div style={{ overflow: 'hidden', background: 'var(--l-bg-2)', ...style }}><canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} /></div>
}

/** Before/after from ONE stacked video (before on top, after below), so the two sides can never drift.
 *  Dashed divider sweeps by itself; drag it to take over. */
export function Swipe({ src, w, h, on, width, height, left, right, posterL, posterR, phase = 0 }: { phase?: number; src: string; w: number; h: number; on: boolean; width: number; height: number; left: string; right: string; posterL?: string; posterR?: string }) {
  const cv = useRef<HTMLCanvasElement>(null), line = useRef<HTMLDivElement>(null)
  const drag = useRef<{ until: number; x: number }>({ until: 0, x: 0.5 })
  useEffect(() => {
    const v = video(src); const c = cv.current!; const g = c.getContext('2d')!
    const pl = posterL ? Object.assign(new Image(), { src: posterL }) : null, pr = posterR ? Object.assign(new Image(), { src: posterR }) : null
    let raf = 0; const t0 = performance.now()
    if (on) { try { v.currentTime = 0 } catch {} v.play().catch(() => {}) } else v.pause()
    const draw = () => {
      const now = performance.now(), t = (now - t0) / 1000
      let x = drag.current.until > now ? drag.current.x : 0.5 + 0.36 * Math.sin(t * 0.85 - 0.6 + phase)
      if (drag.current.until <= now) drag.current.x = x
      const sx = Math.round(x * w)
      if (v.readyState >= 2) {
        g.drawImage(v, 0, 0, sx, h, 0, 0, sx, h)
        g.drawImage(v, sx, h, w - sx, h, sx, 0, w - sx, h)
      } else {
        if (pl?.complete && pl.naturalWidth) g.drawImage(pl, 0, 0, pl.naturalWidth * x, pl.naturalHeight, 0, 0, sx, h)
        if (pr?.complete && pr.naturalWidth) g.drawImage(pr, pr.naturalWidth * x, 0, pr.naturalWidth * (1 - x), pr.naturalHeight, sx, 0, w - sx, h)
      }
      if (line.current) line.current.style.transform = 'translateX(' + (x * width) + 'px)'
      if (on) raf = requestAnimationFrame(draw)
    }
    draw()
    return () => { cancelAnimationFrame(raf); if (!on) v.pause() }
  }, [src, w, h, on, width, posterL, posterR])
  const onMove = (e: React.PointerEvent) => {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    drag.current = { until: performance.now() + 5000, x: clamp((e.clientX - r.left) / r.width, 0.02, 0.98) }
  }
  return (
    <div onPointerDown={onMove} onPointerMove={onMove} className="st-media" style={{ width, height, cursor: 'ew-resize', touchAction: 'none' }}>
      <canvas ref={cv} width={w} height={h} style={{ width, height, display: 'block', background: 'var(--l-bg-2)' }} />
      <div ref={line} style={{ position: 'absolute', top: 0, bottom: 0, left: -1, width: 2, pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', inset: 0, background: '#fff', boxShadow: '0 0 0 1px rgba(11,11,12,.06), 0 0 18px rgba(11,11,12,.35)' }} />
        <div style={{ position: 'absolute', top: '50%', left: -21, width: 44, height: 44, marginTop: -22, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 2px rgba(11,11,12,.12), 0 8px 24px rgba(11,11,12,.22)', display: 'grid', placeItems: 'center' }}>
          <svg width="20" height="12" viewBox="0 0 20 12" fill="none" stroke="#0B0B0C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 1 1 6l5 5M14 1l5 5-5 5" /></svg>
        </div>
      </div>
      {left ? <div className="st-chip" style={{ position: 'absolute', left: 16, top: 16 }}>{left}</div> : null}
      {right ? <div className="st-chip ink" style={{ position: 'absolute', right: 16, top: 16 }}>{right}</div> : null}
    </div>
  )
}

/** No step labels on screen in the white look (the presenter says where we are). Kept so stations compile. */
export function Kicker(_: { n: number; text: string }) { return null }
/** Sources stay in the JSON and the status file, not on the screen. Kept so stations compile. */
export function Src(_: { children: React.ReactNode; style?: CSSProperties }) { return null }

/** A number that counts up from 0 when its station comes on: t is the station clock in seconds. */
export function count(to: number, t: number, start = 0.3, dur = 1.1, digits = 0): string {
  const k = Math.max(0, Math.min(1, (t - start) / dur)), e = 1 - Math.pow(1 - k, 3), v = to * e
  return digits ? v.toFixed(digits) : Math.round(v).toLocaleString('en-US')
}
