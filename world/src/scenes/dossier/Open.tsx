// Beat open: what the agents learned about one business, landing in the order the research really happened.
// White look: one headline, one line that says what Keenable is doing right now, the business's own photos and brand as the hero on a tilted deck (director's depth classes in tokens.css), and the shared 3D pipes with this business's real counts.
// No per-frame React state: flights are launched once (Web Animations API), the line re-renders once per real call, the pipes draw themselves.
import './open.css'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { FALLBACK, host, replay, useAnchor, useEntry, useJSON, useLinger, useSteps } from './lib'
import type { Call, Dossier } from './types'
import { Pipes, type PipeFlow, type PipeStage } from '../../shared/pipes'

const TOTAL = 2600 // replay length, ms: every count is final by 4 s (director, judge review 17:30 EET)
const EASE = 'cubic-bezier(.2,.8,.2,1)'

export function Open({ on, slug }: { on: boolean; slug: string | null }) {
  const d = useJSON<Dossier>(slug ? './data/dossier/' + slug + '.json' : null)
  const n = useEntry(on)
  const live = useLinger(on)
  const M = useMemo(() => (d ? plan(d) : null), [d])
  // how many stages the replay has reached, for this entry only: a stage shows 0 until it is reached, then counts up once (counts never restart or go down)
  const [r, setR] = useState({ n: 0, k: 0 })
  const report = useMemo(() => (k: number) => setR({ n, k }), [n])
  const k = on && r.n === n ? r.k : 0
  const stages = useMemo(() => (M ? M.P.stages.map((s, i) => (i < k ? s : { ...s, count: 0 })) : []), [M, k])
  if (!d || !M) return <div className="dz-beat off" />
  return (
    <div className={'dz-beat' + (on ? '' : ' off')}>
      {live && n > 0 && <Wall key={n} d={d} on={on} R={M.R} P={M.P} onReached={report} />}
      {/* how it was researched: the real calls and what came out, flowing. Mounted from the start (stopped while the beat is off), so entering the beat builds nothing */}
      <div className="op-pipes"><Pipes stages={stages} flows={M.P.flows} active={k > 0 ? M.P.ids[k - 1] : null} on={on} /></div>
    </div>
  )
}

/** one clock for calls and findings (real order and proportion, long idle gaps capped), and the research as the machine it is (shared 3D pipes): Keenable's calls in, what the presenter names out (reviews, their own ads, their rivals' ads), the dossier at the end. Real counts of this business. */
function plan(d: Dossier) {
  const r = replay([...d.calls.map((c) => c.at), ...d.items.map((i) => i.at)], TOTAL, 12, 700)
  const callAt = r.at.slice(0, d.calls.length), itemAt = r.at.slice(d.calls.length)
  const of = (kind: string) => d.items.map((it, i) => (it.kind === kind ? itemAt[i] : null)).filter((v): v is number => v != null).sort((a, b) => a - b)
  const nth = (kind: string, k: number) => { const xs = of(kind); return xs[Math.min(k, xs.length - 1)] ?? 700 }
  const R = { ...r, callAt, itemAt: [...itemAt].sort((a, b) => a - b), nth }
  const st = [
    { id: 'keenable', label: 'Keenable', count: d.calls.length, unit: 'calls', at: 0 },
    { id: 'reviews', label: 'Reviews', count: d.review_total, unit: 'read', at: Math.min(TOTAL - 200, R.nth('review', 0)) },
    { id: 'own', label: 'Their own ads', count: d.own_ads.running, unit: d.own_ads.has_video ? '' : 'no video', at: Math.min(TOTAL, R.nth('own_ads', 0)) },
    { id: 'rivals', label: "Rivals' ads", count: d.comp_total ?? d.comp_ads.length, unit: 'found', at: Math.min(TOTAL - 100, R.nth('comp_ad', 0)) },
    { id: 'dossier', label: 'Dossier', count: d.evidence_count, unit: 'facts', at: TOTAL + 300 },
  ].filter((s) => s.count > 0).sort((a, b) => a.at - b.at)
  const stages: PipeStage[] = st.map(({ id, label, count, unit }) => ({ id, label, count, unit: unit || undefined }))
  const pics = [...d.products.map((p) => p.img), ...d.photos.map((p) => p.img)]
  const flows: PipeFlow[] = st.slice(1).map((s, i) => ({ from: st[i].id, to: s.id, rate: Math.max(0.5, Math.min(6, (6 * s.count) / Math.max(1, d.evidence_count))), thumbs: pics.slice(i * 3, i * 3 + 4) }))
  return { R, P: { stages, flows, at: st.map((s) => s.at), ids: st.map((s) => s.id) } }
}
type Plan = ReturnType<typeof plan>

/** a tile that flies out of the building to its place: (x, y) is its own centre on the canvas, at = ms after entry */
const fly = (x: number, y: number, at: number) => ({ 'data-fly': Math.round(at) + ',' + x + ',' + y })
const land = (at: number): CSSProperties => ({ animationDelay: Math.round(at) + 'ms' })

// the picture row: one wide tile and four small ones, inside x 716..1832
const BIG = { x: 716, y: 262, w: 372, h: 252 }
const SMALL = [1106, 1292, 1478, 1664].map((x) => ({ x, y: 262, w: 168, h: 252 }))
// the deck: the tilted slab the pictures stand on (tokens.css .l-deck / .l-plane); tiles are placed relative to it
const DECK = { x: 698, y: 246, w: 1152, h: 284 }
const box = (b: { x: number; y: number; w: number; h: number }): CSSProperties => ({ left: b.x - DECK.x, top: b.y - DECK.y, width: b.w, height: b.h })
const mid = (b: { x: number; y: number; w: number; h: number }) => [b.x + b.w / 2, b.y + b.h / 2] as const

function Wall({ d, on, R, P, onReached }: { d: Dossier; on: boolean; R: Plan['R']; P: Plan['P']; onReached: (k: number) => void }) {
  const root = useRef<HTMLDivElement>(null)
  // the building's place on screen, kept in a ref: each flight starts from where the building is at its launch
  const anchor = useRef({ ...FALLBACK })
  useAnchor(on, d.lat, d.lon, (x, y) => { anchor.current.x = x; anchor.current.y = y })
  useEffect(() => {
    if (!on || !root.current) return
    const timers: number[] = []
    root.current.querySelectorAll<HTMLElement>('[data-fly]').forEach((el) => {
      const [at, x, y] = el.dataset.fly!.split(',').map(Number)
      timers.push(window.setTimeout(() => {
        const a = anchor.current
        // it lands at its own height above the slab (.l-z2 / .l-z3)
        const z = 'translateZ(' + (getComputedStyle(el).getPropertyValue(el.classList.contains('l-z3') ? '--l-z3' : '--l-z2').trim() || '0px') + ')'
        el.animate([{ opacity: 0, transform: `translate(${(a.x - x).toFixed(0)}px,${(a.y - y).toFixed(0)}px) ${z} scale(.06)` }, { opacity: 1, offset: 0.3 }, { opacity: 1, transform: z }], { duration: 600, easing: EASE, fill: 'forwards' })
      }, at))
    })
    return () => timers.forEach(clearTimeout)
  }, [on])

  const steps = useSteps(on, R.callAt)
  const done = steps >= d.calls.length
  const reached = useSteps(on, P.at)
  useEffect(() => { onReached(reached) }, [reached, onReached])
  const [inn, setInn] = useState(false)
  useEffect(() => { if (!on) return; const r = requestAnimationFrame(() => requestAnimationFrame(() => setInn(true))); return () => cancelAnimationFrame(r) }, [on])

  // the closest shot leads
  const prods = useMemo(() => { const p = d.products.slice(0, 4); const i = p.findIndex((x) => /macro|close/i.test(x.name)); return i > 0 ? [p[i], ...p.filter((_, j) => j !== i)] : p }, [d])
  const fam = d.brand.font.files.length ? `"biz-${d.slug}", Georgia, serif` : 'var(--display)'
  const mins = Math.round(R.realMs / 60000)

  return (
    <div className="op" ref={root}>
      <h2 className="dz-headline dz-land op-h" style={land(80)}>{mins >= 2 ? `Known in ${mins} minutes.` : 'Known in a minute.'}</h2>
      <div className="dz-sub dz-land op-line" style={land(220)}>
        {done
          ? <span key="done" className="op-say">{d.calls.length} Keenable calls{d.keenable.cost_usd != null ? ', $' + d.keenable.cost_usd.toFixed(2) : ''}</span>
          : <><i className="dz-dot pulse" /><span key={steps} className="op-say">{steps ? say(d.calls[steps - 1]) : 'Keenable is starting'}</span></>}
      </div>

      {/* their own pictures and brand, out of the building, onto the tilted deck */}
      <div className="op-deck l-deck" style={{ left: DECK.x, top: DECK.y, width: DECK.w, height: DECK.h }}>
        <div className={'op-plane l-plane is-right' + (inn ? ' is-in' : '')}>
          <div className="op-slab l-z1" />
          {prods[0] && <div className="op-tile op-fly l-z3" style={box(BIG)} {...fly(...mid(BIG), 60)}><div className="im slow" style={{ backgroundImage: `url(${prods[0].img})` }} /></div>}
          {prods.slice(1, 4).map((p, i) => (
            <div key={i} className="op-tile op-fly l-z2" style={box(SMALL[i])} {...fly(...mid(SMALL[i]), 60 + (i + 1) * 70)}><div className="im" style={{ backgroundImage: `url(${p.img})` }} /></div>
          ))}
          <div className="op-tile op-brand op-fly l-z2" style={box(SMALL[3])} {...fly(...mid(SMALL[3]), 340)}>
            <div className="aa" style={{ fontFamily: fam }}>Aa</div>
            <div className="sw">{d.brand.colors.filter((c) => !/^#f{3,6}$/i.test(c)).slice(0, 4).map((c) => <i key={c} style={{ background: c }} />)}</div>
          </div>
        </div>
      </div>

    </div>
  )
}

/** what Keenable is doing in this call, in plain words */
function say(c: Call) {
  const a = c.arg
  if (/facebook\.com\/ads\/library/.test(a)) return 'Reading the Meta Ad Library'
  if (c.tool === 'search') return 'Keenable search: ' + clip(a, 38)
  const u = a.split(',').find((x) => /^https?:/.test(x))
  if (c.tool === 'time machine') return 'Keenable Time Machine: ' + (u ? host(u) : 'their site')
  return 'Reading ' + (u ? host(u) : clip(a, 38))
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s)
