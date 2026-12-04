import { useEffect, useRef, type CSSProperties } from 'react'
import type { Blender as B, Pair } from '../data'
import { video } from '../data'
import { useShow } from '../../../store'
import { clamp, count, useClock } from '../common'

const HOLD = Number(new URLSearchParams(location.search).get('st_t') ?? NaN) // screenshots: same freeze as useClock
const inOut = (x: number) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 }
// the blockout stands alone until the station has landed and entered, then one wipe, then the line keeps moving by itself
const ALL_GREY = 0.94, ALL_FINAL = 0.4, T_WIPE = 1.2, T_DONE = 2.4, T_SWEEP = 3.0
/** where the divider stands t seconds after the key: the blockout alone, one deliberate wipe to the finished shot, then a slow sweep */
function dividerAt(t: number) {
  if (t < T_WIPE) return ALL_GREY
  if (t < T_DONE) return ALL_GREY + (ALL_FINAL - ALL_GREY) * inOut((t - T_WIPE) / (T_DONE - T_WIPE))
  if (t < T_SWEEP) return ALL_FINAL
  return 0.5 - (0.5 - ALL_FINAL) * Math.cos((t - T_SWEEP) * 0.8) // sweeps 0.40 .. 0.60: the grey Blender side stays in view with its label
}
const enter = (i: number, more?: CSSProperties) => ({ '--i': i, ...more }) as CSSProperties

/** Before/after from ONE stacked video (blockout on top, finished below), so the two sides can never drift.
 *  Like Swipe in common.tsx, but the divider tells the story in order: blockout first, then the wipe. Drag to take over. */
function Wipe({ src, w: fullW, h, on, width, height, delay, posterL, posterR }: { src: string; w: number; h: number; on: boolean; width: number; height: number; delay: number; posterL?: string; posterR?: string }) {
  // the picture fills its holder like object-fit: cover: the same centred strip is taken from both halves of the stacked video
  const w = Math.min(fullW, Math.round(h * width / height)), ox = Math.round((fullW - w) / 2)
  const cv = useRef<HTMLCanvasElement>(null), line = useRef<HTMLDivElement>(null), tagL = useRef<HTMLDivElement>(null), tagR = useRef<HTMLDivElement>(null)
  const drag = useRef<{ until: number; x: number }>({ until: 0, x: 0.5 })
  useEffect(() => {
    const v = video(src); const c = cv.current!; const g = c.getContext('2d')!
    const pl = posterL ? Object.assign(new Image(), { src: posterL }) : null, pr = posterR ? Object.assign(new Image(), { src: posterR }) : null
    let raf = 0; const t0 = performance.now()
    if (on) { try { v.currentTime = 0 } catch {} v.play().catch(() => {}) } else v.pause()
    const draw = () => {
      const now = performance.now(), t = (isNaN(HOLD) ? (now - t0) / 1000 : HOLD) - delay
      const x = !on ? ALL_GREY : drag.current.until > now ? drag.current.x : dividerAt(t)
      if (drag.current.until <= now) drag.current.x = x
      const sx = Math.round(x * w)
      if (v.readyState >= 2) {
        g.drawImage(v, ox, 0, sx, h, 0, 0, sx, h)
        g.drawImage(v, ox + sx, h, w - sx, h, sx, 0, w - sx, h)
      } else {
        const k = (p: HTMLImageElement) => p.naturalWidth / fullW // poster pixels per video pixel
        if (pl?.complete && pl.naturalWidth) g.drawImage(pl, ox * k(pl), 0, sx * k(pl), pl.naturalHeight, 0, 0, sx, h)
        if (pr?.complete && pr.naturalWidth) g.drawImage(pr, (ox + sx) * k(pr), 0, (w - sx) * k(pr), pr.naturalHeight, sx, 0, w - sx, h)
      }
      if (line.current) line.current.style.transform = 'translateX(' + (x * width) + 'px)'
      // one chip at a time: the side that holds more of the picture names itself
      if (tagL.current) tagL.current.style.opacity = String(clamp((x - 0.12) / 0.1))
      if (tagR.current) tagR.current.style.opacity = String(clamp((0.88 - x) / 0.1))
      if (on) raf = requestAnimationFrame(draw)
    }
    draw()
    return () => { cancelAnimationFrame(raf); if (!on) v.pause() }
  }, [src, fullW, w, ox, h, on, width, delay, posterL, posterR])
  const onMove = (e: React.PointerEvent) => {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    drag.current = { until: performance.now() + 5000, x: clamp((e.clientX - r.left) / r.width, 0.02, 0.98) }
  }
  return (
    <div onPointerDown={onMove} onPointerMove={onMove} className="st-media" style={{ width, height, cursor: 'ew-resize', touchAction: 'none', boxShadow: 'none' }}>
      <canvas ref={cv} width={w} height={h} style={{ width, height, display: 'block', background: 'var(--l-bg-2)' }} />
      <div ref={line} style={{ position: 'absolute', top: 0, bottom: 0, left: -1, width: 2, pointerEvents: 'none', willChange: 'transform' }}>
        <div style={{ position: 'absolute', inset: 0, background: 'var(--l-bg)', boxShadow: '0 0 0 1px rgba(11,11,12,.06), 0 0 18px rgba(11,11,12,.35)' }} />
        <div style={{ position: 'absolute', top: '50%', left: -21, width: 44, height: 44, marginTop: -22, borderRadius: '50%', background: 'var(--l-bg)', boxShadow: '0 1px 2px rgba(11,11,12,.12), 0 8px 24px rgba(11,11,12,.22)', display: 'grid', placeItems: 'center' }}>
          <svg width="20" height="12" viewBox="0 0 20 12" fill="none" stroke="var(--l-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 1 1 6l5 5M14 1l5 5-5 5" /></svg>
        </div>
      </div>
      <div ref={tagL} className="st-chip" style={{ position: 'absolute', left: 16, top: 16, fontSize: 22 }}>Blender</div>
      <div ref={tagR} className="st-chip ink" style={{ position: 'absolute', right: 16, top: 16, fontSize: 22, opacity: 0 }}>Final</div>
    </div>
  )
}

const COLS = 9, BOX_H = 848, NAME_H = 45, // the tilted plane comes towards the viewer on its right edge: 40 px of the 888 are left for that
   COL = (1680 - 11 * 24) / 12, HERO_W = COLS * COL + (COLS - 1) * 24 // the hero takes 9 of the 12 columns

/** 03 Blender: the grey blockout alone, then the finished shot wipes in over it on the same camera move, and the line keeps moving. */
export function Blender({ d, on }: { d: B | null; on: boolean }) {
  const t = useClock(on)
  const want = useShow((st) => st.show?.biz?.[st.city]) as string | undefined
  const all = ((d?.pairs ?? []) as Pair[]).filter((p) => p.slug !== 'stadinpanimo') // judge review 17:30 EET: the lettering on that glass is garbled
  const totals = (d as (B & { totals?: { blockouts: number; businesses: number } }) | null)?.totals
  if (!all.length) return <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><div className="st-sub">The blockouts are not built yet.</div></div>
  // when the business of this city has its own pair it leads; the rest keep their rank
  const pairs = [...all.filter((p) => p.slug === want), ...all.filter((p) => p.slug !== want)]
  const vertical = pairs[0].h > pairs[0].w
  const shown = vertical ? pairs.filter((p) => p.h > p.w).slice(0, 3) : pairs.slice(0, 1)
  const cw = Math.floor((HERO_W - 24 * (shown.length - 1)) / shown.length)
  // each picture runs to the bottom edge of the station (its name sits under it); a tall shot gives up to a fifth of its width for that
  const sizes = shown.map((p) => { const full = Math.round(cw * p.h / p.w), h = Math.min(BOX_H - NAME_H, vertical ? Math.round(full * 1.2) : full); return { h, w: vertical ? cw : Math.min(cw, Math.round(h * p.w / p.h)) } })
  return (
    <div className="l-deck" style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', columnGap: 24 }}>
      <div style={{ gridColumn: '1 / span 3', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <h1 className="st-h1 st-enter" style={enter(0, { fontSize: 76 })}>Blocked in Blender <em>first.</em></h1>
        <div className="st-sub st-enter" style={enter(1)}>Then rendered for real.</div>
        {totals && totals.blockouts > 0 && (
          <div className="st-enter" style={enter(6, { marginTop: 'auto' })}>
            <div className="st-num">{count(totals.blockouts, t, 0.9, 1.3)}</div>
            <div className="st-label" style={{ marginTop: 12, fontSize: 24 }}>blockouts today</div>
          </div>
        )}
      </div>
      {/* the three swipes are the tilted plane (shared depth classes of tokens.css); headline and number stay flat beside it */}
      <div className={'l-plane is-right' + (on ? ' is-in' : '')} style={{ gridColumn: '4 / span 9', alignSelf: 'center', display: 'flex', gap: 24, alignItems: 'flex-start', justifyContent: 'space-between' }}>
        {shown.map((p, i) => (
          <div key={p.id} style={{ width: sizes[i].w, transformStyle: 'preserve-3d' }}>
            <div className="l-z2" style={{ borderRadius: 20 }}>
              <Wipe delay={i * 0.28} src={p.pair} w={p.w} h={p.h} on={on} width={sizes[i].w} height={sizes[i].h} posterL={p.posterBefore} posterR={p.poster} />
            </div>
            <div className="st-name" style={{ marginTop: 16, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
