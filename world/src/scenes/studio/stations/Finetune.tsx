import { useEffect, useRef, type CSSProperties } from 'react'
import type { Finetune as F, Clip } from '../data'
import { video, warmImage } from '../data'
import { clamp, count, useClock } from '../common'
import { Gpu3D } from './Gpu3D'

/** 04 Fine-tune, ONE picture read left to right: what goes in, what comes out. Nothing changes phase.
 *  In (left 3 columns): the number of real ads collected, one line, and a small wall that is alive: long runners play in colour in
 *  the top row, stopped ads drop into the bottom row and go grey; a new ad arrives every second.
 *  Out (right 9 columns): the headline, the measured "10 of 12", and three swipes: same photo, same base model, a handheld camera
 *  against the move the outcome critic chose. Depth: the two planes use the shared l-deck / l-plane classes; text and numbers stay flat. */
type Shot = { id: string; pair: string; w: number; h: number; posterBase?: string; posterOurs?: string; chipLeft: string; chipRight: string }
type Version = { move: string; label: string; scoreBeforeRender: number }
type Choice = { up: number; of: number; label: string; pairs: (Shot & { photo?: string })[]; lead?: { photo: string; versions: Version[] } | null; big?: { videos: number; businesses: number } | null }
type D = F & { choice?: Choice | null; fineTune?: { line?: string } | null }
const COL = 402, GUT = 24, RX = COL + GUT // left 3 of the 12 columns, then the right 9 start
const TW = 62, TH = 110, TG = 8, PAD = 14 // wall tile, gap, card padding
const BOTTOM = 850 // the shared pipeline strip's label starts right under the station: stop 24 px short of 888
const CARD_W = 4 * TW + 3 * TG + 2 * PAD, CARD_H = 3 * PAD + 2 * TH, CARD_TOP = BOTTOM - CARD_H
const ROW1 = PAD, ROW2 = PAD + TH + PAD
const SW = COL, ST = 240, SH = BOTTOM - ST // one swipe
const EASE = 'cubic-bezier(.2,.8,.2,1)'
let SWEEP0 = 0 // performance.now() when the station came on: one divider position for all three

export function Finetune({ d, on }: { d: D | null; on: boolean }) {
  // decode a first frame of every clip before the beat
  useEffect(() => {
    if (!d) return
    for (const c of d.long.slice(0, 8)) { video(c.clip); warmImage(c.poster) }
    for (const c of d.died.slice(0, 8)) warmImage(c.poster)
    for (const p of (d.choice?.pairs ?? []).filter((x) => !d.choice?.lead || x.photo === d.choice.lead.photo)) { video(p.pair); if (p.posterBase) warmImage(p.posterBase); if (p.posterOurs) warmImage(p.posterOurs) }
  }, [d])
  useEffect(() => { if (on) SWEEP0 = performance.now() }, [on])
  if (!d) return null
  const ch = d.choice ?? null, lead = ch?.lead?.versions?.length ? ch.lead : null
  // with a ranked list: the list and the swipe of the same photo are the hero; without it, the three swipes as before
  const pairs = lead ? (ch?.pairs ?? []).filter((p) => p.photo === lead.photo).slice(0, 1) : (ch?.pairs ?? []).slice(0, 3)
  const listW = 3 * SW + 2 * GUT - SW - GUT
  const inCls = on ? ' is-in' : ''

  return (
    <div className="l-deck" style={{ position: 'absolute', inset: 0 }}>
      {/* in: the ads, sorted by how long they ran (flat) */}
      <div style={{ position: 'absolute', left: 0, top: 0, width: COL }}>
        <div className="st-num st-enter" style={{ fontSize: 120, '--d': '.1s' } as CSSProperties}><Count to={d.counts.adsRead} on={on} start={0.05} dur={0.6} /></div>
        <div className="st-sub st-enter" style={{ '--d': '.1s', '--i': 1 } as CSSProperties}>real ads, sorted by how long advertisers kept paying</div>
        {ch?.big ? (
          <>
            <div className="st-num st-enter" style={{ fontSize: 96, marginTop: 12, '--d': '.1s', '--i': 2 } as CSSProperties}><Count to={ch.big.videos} on={on} start={0.1} dur={0.6} /></div>
            <div className="st-sub st-enter" style={{ marginTop: 10, whiteSpace: 'nowrap', '--d': '.1s', '--i': 3 } as CSSProperties}>videos · {ch.big.businesses.toLocaleString('en-US')} businesses<br />trained a second scorer</div>
          </>
        ) : null}
      </div>
      {d.fineTune?.line ? <div className="st-sub st-enter" style={{ position: 'absolute', left: 0, top: 400, width: COL, marginTop: 0, fontSize: 26, fontWeight: 600, color: 'var(--l-ink)', '--d': '.1s', '--i': 4 } as CSSProperties}>{(() => { const [a, ...r] = d.fineTune.line.split(': '); return r.length ? <>{a}:<br />{r.join(': ')}</> : a })()}</div> : null}
      <div style={{ position: 'absolute', left: 0, top: 468, width: 300, height: 124, pointerEvents: 'none' }}><Gpu3D on={on} width={300} height={124} /></div>
      <div className={'l-plane is-left' + inCls} style={{ position: 'absolute', left: 0, top: CARD_TOP, width: CARD_W, height: CARD_H }}>
        <div className="l-z1" style={{ position: 'absolute', inset: 0 }}>
          <Wall long={d.long} died={d.died} on={on} />
        </div>
      </div>
      <svg className="st-enter" width="42" height="16" viewBox="0 0 42 16" fill="none" stroke="var(--l-ink-3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
        style={{ position: 'absolute', left: CARD_W + 6, top: CARD_TOP + CARD_H / 2 - 8, '--d': '.5s' } as CSSProperties}><path d="M1 8h39M33 2l7 6-7 6" /></svg>

      {/* out: which shots perform (headline and number flat, the swipes on the plane) */}
      <h1 className="st-h1 st-enter" style={{ position: 'absolute', left: RX, top: 0, whiteSpace: 'nowrap', '--d': '.15s' } as CSSProperties}>It learned <em>which shots perform.</em></h1>
      {ch ? (
        <div className="st-enter" style={{ position: 'absolute', left: RX, top: 112, display: 'flex', alignItems: 'baseline', gap: 22, whiteSpace: 'nowrap', '--d': '.15s', '--i': 2 } as CSSProperties}>
          <div className="st-num" style={{ fontSize: 104 }}>{ch.up} of {ch.of}</div>
          <div className="st-sub" style={{ marginTop: 0 }}>{ch.label}</div>
        </div>
      ) : null}
      <div className={'l-plane is-right' + inCls} style={{ position: 'absolute', left: RX, top: ST, width: 3 * SW + 2 * GUT, height: SH }}>
        {lead ? (
          <div className="l-z1" style={{ position: 'absolute', left: 0, top: 0, width: listW, height: SH }}>
            <Rank vs={lead.versions} on={on} />
          </div>
        ) : null}
        {pairs.map((p, i) => (
          <div key={p.id} className="l-z2" style={{ position: 'absolute', left: lead ? listW + GUT : i * (SW + GUT), top: 0, width: SW, height: SH }}>
            <PairSwipe p={p} on={on} width={SW} height={SH} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** The scorer at work: the six ways the same photo was shot, ranked by the description scorer before anything was rendered.
 *  Bars are the score itself from zero (the top score fills the track). The top row is lit, the handheld row at the bottom is grey. */
function Rank({ vs, on }: { vs: Version[]; on: boolean }) {
  const max = Math.max(...vs.map((v) => v.scoreBeforeRender), 0.0001)
  const P = 30, HEAD = 46, RH = (SH - 2 * P - HEAD) / vs.length
  return (
    <>
      <div className="st-label" style={{ position: 'absolute', left: P, top: P, fontSize: 22 }}>Scored before rendering</div>
      {vs.map((v, i) => {
        const top = i === 0, low = i === vs.length - 1
        const ink = top ? 'var(--l-ink)' : low ? 'var(--l-ink-3)' : 'var(--l-ink-2)'
        return (
          <div key={v.move} className="st-enter" style={{ position: 'absolute', left: P, right: P, top: P + HEAD + i * RH, '--d': '.1s', '--i': i } as CSSProperties}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', whiteSpace: 'nowrap' }}>
              <div className="st-name" style={{ fontSize: 26, fontWeight: top ? 600 : 500, color: ink }}>{v.label.charAt(0).toUpperCase() + v.label.slice(1)}</div>
              <div className="st-name" style={{ fontSize: 26, fontWeight: top ? 600 : 500, color: ink, fontVariantNumeric: 'tabular-nums' }}>{v.scoreBeforeRender.toFixed(3)}</div>
            </div>
            <div style={{ marginTop: 10, height: 12, borderRadius: 999, background: 'var(--l-bg-2)', overflow: 'hidden' }}>
              <div className="st-bar" style={{ background: top ? 'var(--l-ink)' : 'var(--l-ink-3)', opacity: top ? 1 : low ? 0.4 : 0.7, transform: 'scaleX(' + (on ? v.scoreBeforeRender / max : 0) + ')', transition: 'transform .5s ' + EASE + ' ' + (0.1 + i * 0.05).toFixed(2) + 's' }} />
            </div>
          </div>
        )
      })}
    </>
  )
}

/** a number that counts up on the station clock; only this text re-renders */
function Count({ to, on, start, dur }: { to: number; on: boolean; start: number; dur: number }) {
  const t = useClock(on, 30)
  return <>{count(to, t, start, dur)}</>
}

/** The wall, alive: 4 x 2 real ads. Every second one arrives: on even seconds a long runner into the top row (it plays), on odd
 *  seconds a stopped ad drops into the bottom row and goes grey. Cycles through the 8 + 8 clips for as long as the station is on. */
function Wall({ long, died, on }: { long: Clip[]; died: Clip[]; on: boolean }) {
  const t = useClock(on, 8)
  const A = t < 2 ? -1 : Math.floor((t - 2) / 2), B = t < 3 ? -1 : Math.floor((t - 3) / 2) // arrivals so far: top at 2, 4, 6 s; bottom at 3, 5, 7 s
  const last = (n: number, j: number) => (n < j ? -1 : n - ((n - j) % 4)) // the latest arrival that landed in column j
  return (
    <>
      {[0, 1, 2, 3].map((j) => {
        const a = last(A, j), c = a < 0 ? long[j] : long[(4 + a) % long.length]
        return c ? <Tile key={'l' + j + ':' + a} c={c} x={PAD + j * (TW + TG)} y={ROW1} first={a < 0} i={j} plays on={on} grey={false} /> : null
      })}
      {[0, 1, 2, 3].map((j) => {
        const b = last(B, j), c = b < 0 ? died[j] : died[(4 + b) % died.length]
        const grey = b < 0 ? t > 0.5 : t > 3 + 2 * b + 0.7 // it arrives in colour, then it stops
        return c ? <Tile key={'d' + j + ':' + b} c={c} x={PAD + j * (TW + TG)} y={ROW2} first={b < 0} i={4 + j} plays={false} on={on} grey={grey} /> : null
      })}
    </>
  )
}

/** one ad on the wall: the first eight enter with the station, a later one rises (top row) or drops (bottom row) into its place */
function Tile({ c, x, y, first, i, plays, on, grey }: { c: Clip; x: number; y: number; first: boolean; i: number; plays: boolean; on: boolean; grey: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!first) ref.current?.animate([{ opacity: 0, transform: 'translate3d(0,' + (plays ? 20 : -20) + 'px,0)' }, { opacity: 1, transform: 'none' }], { duration: 600, easing: EASE })
  }, [first, plays])
  return (
    <div ref={ref} className={first ? 'st-enter' : undefined} style={{ position: 'absolute', left: x, top: y, width: TW, height: TH, borderRadius: 10, overflow: 'hidden', background: 'var(--l-bg-2)', '--d': '.1s', '--i': i * 0.5 } as CSSProperties}>
      <div style={{ position: 'absolute', inset: 0, background: 'url("' + c.poster + '") center / cover no-repeat', filter: grey ? 'saturate(.06)' : 'none', opacity: grey ? 0.55 : 1, transition: 'filter .6s ' + EASE + ', opacity .6s ' + EASE }}>
        {plays ? <TileVid src={c.clip} on={on} /> : null}
      </div>
    </div>
  )
}

/** One wall tile: the pooled video drawn to a small canvas, only when its frame changes. Off = paused, and the canvas keeps the last frame. */
function TileVid({ src, on }: { src: string; on: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const v = video(src), g = cv.current!.getContext('2d')!
    const W = TW * 2, H = TH * 2
    let raf = 0, last = -1
    const paint = () => {
      if (v.readyState < 2 || !v.videoWidth) return
      const f = Math.floor(v.currentTime * 30)
      if (f === last) return
      last = f
      const s = Math.max(W / v.videoWidth, H / v.videoHeight), sw = W / s, sh = H / s // cover
      g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, W, H)
    }
    if (!on) { v.pause(); paint(); return }
    try { v.currentTime = 0 } catch {}
    v.loop = true
    v.play().catch(() => {})
    const loop = () => { paint(); raf = requestAnimationFrame(loop) }
    loop()
    return () => { cancelAnimationFrame(raf); v.pause() }
  }, [src, on])
  return <canvas ref={cv} width={TW * 2} height={TH * 2} style={{ position: 'absolute', left: 0, top: 0, width: TW, height: TH, display: 'block' }} />
}

/** Two shots of the same photo from ONE stacked video (handheld on top, the chosen move below), so the sides cannot drift.
 *  The clip loops; the divider sweeps by itself from the start; drag to take over.
 *  Two canvases (right side underneath, left side clipped on top): a video frame is copied only when it changes, the sweep itself is transform only. */
function PairSwipe({ p, on, width, height }: { p: Shot; on: boolean; width: number; height: number }) {
  const cvB = useRef<HTMLCanvasElement>(null), cvO = useRef<HTMLCanvasElement>(null)
  const clip = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null)
  const drag = useRef({ until: 0, x: 0.5 })
  const { w, h } = p
  const ch = Math.min(h, Math.round(w * height / width)), cy = Math.round((h - ch) / 2) // the part of each half that is shown (cover, centred)
  useEffect(() => {
    const v = video(p.pair), gB = cvB.current!.getContext('2d')!, gO = cvO.current!.getContext('2d')!
    const pl = p.posterBase ? Object.assign(new Image(), { src: p.posterBase }) : null, pr = p.posterOurs ? Object.assign(new Image(), { src: p.posterOurs }) : null
    let raf = 0, alive = true, last = -2
    const paint = () => { // copy the frame only when it changed
      if (v.readyState >= 2) {
        const f = Math.floor(v.currentTime * 30)
        if (f === last) return
        last = f
        gB.drawImage(v, 0, cy, w, ch, 0, 0, w, ch)
        gO.drawImage(v, 0, h + cy, w, ch, 0, 0, w, ch)
      } else if (last === -2 && pl?.complete && pl.naturalWidth && pr?.complete && pr.naturalWidth) {
        last = -1
        const k = pl.naturalHeight / h
        gB.drawImage(pl, 0, cy * k, pl.naturalWidth, ch * k, 0, 0, w, ch); gO.drawImage(pr, 0, cy * k, pr.naturalWidth, ch * k, 0, 0, w, ch)
      }
    }
    const place = () => {
      const now = performance.now(), tau = (now - SWEEP0) / 1000
      const x = drag.current.until > now ? drag.current.x : on ? 0.5 + 0.34 * Math.cos(tau * 1.5 + 1.23) : 0.5
      if (drag.current.until <= now) drag.current.x = x
      const off = (1 - x) * width
      if (clip.current) { clip.current.style.transform = 'translate3d(' + -off + 'px,0,0)'; cvB.current!.style.transform = 'translate3d(' + off + 'px,0,0)' }
      if (line.current) line.current.style.transform = 'translate3d(' + x * width + 'px,0,0)'
    }
    if (!on) { // waiting: paused on the first frame (or the poster until it is decoded), so the picture is there the moment the station comes on
      v.pause(); try { v.currentTime = 0 } catch {}
      paint(); place()
      const again = () => { if (alive) paint() }
      pl?.addEventListener('load', again); pr?.addEventListener('load', again); v.addEventListener('loadeddata', again); v.addEventListener('seeked', again)
      return () => { alive = false; v.removeEventListener('loadeddata', again); v.removeEventListener('seeked', again) }
    }
    v.loop = true
    try { v.currentTime = 0 } catch {}
    v.play().catch(() => {})
    const loop = () => { paint(); place(); raf = requestAnimationFrame(loop) }
    loop()
    return () => { alive = false; cancelAnimationFrame(raf); v.pause() }
  }, [p.pair, p.posterBase, p.posterOurs, w, h, ch, cy, on, width])
  const onMove = (e: React.PointerEvent) => {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    drag.current = { until: performance.now() + 5000, x: clamp((e.clientX - r.left) / r.width, 0.02, 0.98) }
  }
  const cs: CSSProperties = { position: 'absolute', left: 0, top: 0, width, height, display: 'block' }
  const chip: CSSProperties = { position: 'absolute', top: 14, fontSize: 22 }
  return (
    <div className="st-media" onPointerDown={onMove} onPointerMove={onMove} style={{ width, height, borderRadius: 12, boxShadow: 'none', cursor: 'ew-resize', touchAction: 'none' }}>
      <canvas ref={cvO} width={w} height={ch} style={cs} />
      <div ref={clip} style={{ ...cs, overflow: 'hidden', willChange: 'transform' }}>
        <canvas ref={cvB} width={w} height={ch} style={{ ...cs, willChange: 'transform' }} />
      </div>
      <div ref={line} style={{ position: 'absolute', top: 0, bottom: 0, left: -1, width: 2, background: '#fff', boxShadow: '0 0 0 1px rgba(11,11,12,.10)', pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', top: '50%', left: -21, width: 44, height: 44, marginTop: -22, borderRadius: '50%', background: '#fff', boxShadow: 'var(--l-shadow)', display: 'grid', placeItems: 'center' }}>
          <svg width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="var(--l-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 1 1 6l5 5M16 1l5 5-5 5" /></svg>
        </div>
      </div>
      <div className="st-chip" style={{ ...chip, left: 14 }}>{p.chipLeft}</div>
      <div className="st-chip ink" style={{ ...chip, right: 14 }}>{p.chipRight}</div>
    </div>
  )
}
