import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { LinesBiz } from '../data'
import { video } from '../data'
import { count, useClock } from '../common'

// 02 Lines, one step of the pipeline: the pitches that were written and the one that was chosen, the storyboard, the film made from it, the critics' score.
// Everything is read from lines.json (tools/studio/lines.ts). The reasons, the notes and the times stay in the JSON, off the screen.
// Depth (tokens.css): the pitch cards and the frames are a plane on the left, the film is a plane on the right; headline and numbers stay flat.
interface Pitch { key: string; text: string; score: number | null; chosen: boolean }
interface Review { round: number; mean: number; shipsAt?: number; pass?: boolean }
interface Ev { kind: string; text: string }
interface Beat { id: string; text: string; t0?: number; t1?: number; image?: string }
interface Show { candidates?: Pitch[]; storyboard: Beat[]; reviews?: Review[]; events?: Ev[]; film: { poster: string; preview: string; seconds: number; start?: number } | null }

const EASE = 'cubic-bezier(.2,.8,.2,1)'
const enter = (i: number, d?: number) => ({ '--i': i, ...(d != null ? { '--d': d + 's' } : {}) }) as CSSProperties
const quoted = (s: string) => s.replace(/^"(.*)"$/, '\u201C$1\u201D')

/** the finished film: its poster is there at once, playback starts on the sharpest two seconds of the film */
function Film({ src, poster, start, on }: { src: string; poster: string; start: number; on: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState(false)
  useEffect(() => {
    const v = video(src), el = host.current!
    el.appendChild(v)
    return () => { v.pause(); if (v.parentNode === el) el.removeChild(v) }
  }, [src])
  useEffect(() => {
    const v = video(src)
    if (!on) { v.pause(); setLive(false); return }
    let dead = false
    const shown = () => { if (!dead) setLive(true) }
    const go = () => { if (!dead) v.play().then(shown).catch(() => {}) }
    try { v.currentTime = start } catch {}
    if (v.seeking) v.addEventListener('seeked', go, { once: true }); else go()
    return () => { dead = true; v.removeEventListener('seeked', go) }
  }, [on, src, start])
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 20, overflow: 'hidden', backgroundImage: 'url(' + poster + ')', backgroundSize: 'cover', backgroundPosition: 'center' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0, opacity: live ? 1 : 0, transition: 'opacity .6s ' + EASE }} />
    </div>
  )
}

export function Lines({ biz, on }: { biz: LinesBiz | null; on: boolean }) {
  const t = useClock(on)
  if (!biz) return null
  const b = biz as unknown as Show
  const pitches = (b.candidates ?? []).slice(0, 4), beats = (b.storyboard ?? []).filter((x) => x.image).slice(0, 8), reviews = b.reviews ?? [], events = b.events ?? []
  const last = reviews[reviews.length - 1], ships = last?.shipsAt, passed = !!last?.pass
  const fixes = Number((events.find((e) => e.kind === 'fix')?.text.match(/^(\d+)\s+fix/) ?? [])[1] ?? 0)
  const T_PICK = 1.6, picked = t > T_PICK

  // at most three numbers, all read from the critics' own files: the score of each round, the pass mark, the fixes they sent back
  const nums: { v: number; digits: number; unit?: string; label: string }[] = []
  reviews.slice(ships != null ? -2 : -3).forEach((r) => nums.push({ v: r.mean, digits: 1, unit: '/10', label: 'critics, round ' + r.round }))
  if (ships != null) nums.push({ v: ships, digits: 1, label: 'pass mark' })
  if (nums.length < 3 && fixes > 0 && !passed) nums.push({ v: fixes, digits: 0, label: 'fixes sent back' })
  const T_NUM = 1.7, NUM_GAP = 0.4

  // storyboard: the frame the film is on right now
  const ct = on && b.film ? video(b.film.preview).currentTime : -1
  const liveBeat = beats.findIndex((x) => x.t0 != null && x.t1 != null && ct >= x.t0 && ct < x.t1)

  // geometry of the 1680 x 888 station: left 856 (headline, pitches, frames), film 450 x 800, numbers on the last two columns
  const L = 856, TOP = 212, FW = 96, FH = 171, FILM_X = 916, FILM_W = 450, FILM_H = 800, NUM_X = 1420
  const inCls = on ? ' is-in' : ''

  return (
    <div className="l-deck" style={{ position: 'absolute', inset: 0 }}>
      <h1 className="st-h1 st-enter" style={{ position: 'absolute', left: 0, top: 0, fontSize: 84, whiteSpace: 'nowrap', ...enter(0) }}>Written, scored,<br /><em>{passed ? 'approved.' : 'sent back.'}</em></h1>

      <div className={'l-plane is-left' + inCls} style={{ position: 'absolute', left: 0, top: TOP, width: L, height: 888 - TOP, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div style={{ display: 'grid', gap: 12, transformStyle: 'preserve-3d' }}>
          {pitches.map((p, i) => {
            const fill = p.chosen && picked
            return (
              <div key={p.key} className="st-enter" style={{ transformStyle: 'preserve-3d', ...enter(1 + i) }}>
                <div className={fill ? 'l-z2' : 'l-z1'} style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '20px 24px', border: '1px solid ' + (fill ? 'var(--l-ink)' : 'var(--l-hair)'), borderRadius: 'var(--l-radius)', background: fill ? 'var(--l-ink)' : 'var(--l-bg)', transition: 'transform .6s ' + EASE + ', background-color .6s ' + EASE + ', border-color .6s ' + EASE + ', box-shadow .6s ' + EASE }}>
                  <div className="st-name" style={{ flex: 1, minWidth: 0, fontSize: 30, lineHeight: 1.2, color: fill ? '#fff' : picked ? 'var(--l-ink-2)' : 'var(--l-ink)', transition: 'color .6s ' + EASE, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{quoted(p.text)}</div>
                  {p.score != null && <div className="st-name" style={{ fontSize: 30, color: fill ? '#fff' : 'var(--l-ink)' }}>{p.score.toFixed(1)}</div>}
                  {p.chosen && <span className="st-chip" style={{ fontSize: 22, flex: 'none', boxShadow: 'none', opacity: fill ? 1 : 0, transform: fill ? 'none' : 'translateY(8px)', transition: 'opacity .6s ' + EASE + ', transform .6s ' + EASE }}>chosen direction</span>}
                </div>
              </div>
            )
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', transformStyle: 'preserve-3d' }}>
          {beats.map((x, i) => (
            <div key={x.id} className="st-enter" style={{ transformStyle: 'preserve-3d', ...enter(3 + i * 0.5) }}>
              <div className={i === liveBeat ? 'l-z3' : 'l-z2'} style={{ width: FW, height: FH, borderRadius: 10, ...(i === liveBeat ? { transform: 'translateZ(var(--l-z3)) translateY(-14px) scale(1.14)' } : {}), transition: 'transform .6s ' + EASE + ', box-shadow .6s ' + EASE }}>
                <img src={x.image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', borderRadius: 10 }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {b.film && (
        <div className={'l-plane is-right' + inCls} style={{ position: 'absolute', left: FILM_X, top: (888 - FILM_H) / 2, width: FILM_W, height: FILM_H }}>
          <div className="l-z3" style={{ width: '100%', height: '100%', borderRadius: 20 }}>
            <Film src={b.film.preview} poster={b.film.poster} start={b.film.start ?? 0} on={on} />
          </div>
        </div>
      )}

      {nums.length > 0 && (
        <div style={{ position: 'absolute', left: NUM_X, top: TOP, bottom: 0, width: 1680 - NUM_X, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          {nums.map((n, i) => (
            <div key={n.label} className="st-enter" style={enter(0, T_NUM + i * NUM_GAP)}>
              <div className="st-num" style={{ fontSize: 120 }}>{count(n.v, t, T_NUM + i * NUM_GAP + 0.1, 0.8, n.digits)}{n.unit && <small>{n.unit}</small>}</div>
              <div className="st-label" style={{ marginTop: 10, fontSize: 22 }}>{n.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
