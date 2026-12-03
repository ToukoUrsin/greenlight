// Beat timemachine: the business's own site as Keenable's Time Machine captured it years ago, beside the live site today, and the one line that changed.
// Data: public/data/dossier/tm-<slug>.json (tools/dossier/timemachine.ts). Sources stay in the JSON, not on screen.
// One pipeline step, top to bottom: the dates the Time Machine went back to (a hairline with the real captures as dots),
// what it saw there and what is there now (the two real pages), and what came out (the line that changed).
// The scrub moves by itself: a knob travels from the first capture to today, stopping at each real capture; the left frame shows that capture
// (only captures with a clean picture: at the others the knob passes with a pulse and the picture stays), its date label follows,
// and the changed line lands when the knob reaches today. Then it rests on first capture against today and, after a while, runs again.
// No per-frame work: the whole scrub is CSS keyframes built once from the capture dates (transform and opacity only).
// Depth: the show's one rule (tokens.css): .l-deck > .l-plane.is-right holds the two browser frames (.l-z1), the old page's picture on it (.l-z2) and
// today's page, the one being talked about (.l-z3); the other captures lie behind the left frame as blank cards. Headline, sub line, timeline and the changed line stay flat.
// The presenter can also drag the timeline: that is one React render per date picked, and the scrub stops until the beat is entered again.
import './tm.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useJSON, useLinger } from './lib'

interface Cap { as_of: string; shown_date?: string | null; img_captured_at?: string | null; headline?: string | null; img?: string | null; broken?: boolean; live?: boolean }
interface TM {
  captures?: Cap[]; today?: Cap | null
  line?: { then?: { text?: string; as_of?: string; still_on_page_today?: boolean }; now?: { text?: string } } | null
  conclusion?: { text?: string; title?: string | null } | null
  keenable?: { hunter_calls?: number } | null
}
type Row = [at: number, css: string, ease?: string]

const AW = 1116
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const GO = 'cubic-bezier(.5,0,.2,1)', EASE = 'cubic-bezier(.2,.8,.2,1)'
const ms = (iso: string) => new Date(iso).getTime()
const when = (c: Cap) => c.shown_date || c.img_captured_at || c.as_of
const monthYear = (iso: string) => MON[+iso.slice(5, 7) - 1] + ' ' + iso.slice(0, 4)
/** a capture may be shown as a picture only when the tool did not refuse it and the picture is from within 45 days of the capture */
const clean = (c: Cap) => !!c.img && !c.broken && Math.abs(ms(when(c)) - ms(c.as_of)) < 45 * 864e5

export function TimeMachine({ on, slug }: { on: boolean; slug: string | null }) {
  const tm = useJSON<TM>(slug ? './data/dossier/tm-' + slug + '.json' : null)
  // stays mounted (pictures decoded, nothing animating) so the first frame is there the moment the beat is entered; "play" starts the motion
  const play = useLinger(on)
  return <div className={'dz-beat' + (on ? '' : ' off')}>{tm?.today?.img && tm.captures?.some(clean) && <Machine tm={tm} on={on} play={play} />}</div>
}

function Machine({ tm, on, play }: { tm: TM; on: boolean; play: boolean }) {
  const all = useMemo(() => (tm.captures || []).slice().sort((a, b) => a.as_of.localeCompare(b.as_of)), [tm])
  const today = tm.today!
  // the picture the beat opens and rests on: the capture the change line is about, else the oldest clean one
  const first = useMemo(() => { const k = all.findIndex((c) => clean(c) && c.as_of === tm.line?.then?.as_of); return k >= 0 ? k : all.findIndex(clean) }, [all, tm])
  const [picked, setSel] = useState<number | null>(null)
  const manual = play && picked !== null // the presenter took the timeline; every entry starts on the automatic scrub again
  const sel = manual ? picked! : first
  useEffect(() => { if (!play) setSel(null) }, [play])

  // the timeline: true positions from the oldest capture to today; neighbours closer than a dot are nudged apart
  const axis = useMemo(() => {
    const t0 = ms(all[0].as_of), t1 = Math.max(ms(today.as_of), t0 + 1)
    const tx = (t: number) => 10 + ((t - t0) / (t1 - t0)) * (AW - 20)
    const xs = all.map((c) => tx(ms(c.as_of)))
    let right = AW - 10
    for (let k = xs.length - 1; k >= 0; k--) { xs[k] = Math.min(xs[k], right - 34); right = xs[k] }
    const y0 = new Date(t0).getUTCFullYear() + 1, y1 = new Date(t1).getUTCFullYear()
    const years: { y: number; x: number }[] = []
    for (let y = y1; y >= y0; y -= 4) years.push({ y, x: Math.max(26, tx(Date.UTC(y, 0, 1))) })
    return { xs, years }
  }, [all, today])

  // the automatic scrub, as keyframes on one shared clock (seconds from the moment the beat is entered)
  const auto = useMemo(() => {
    const N = all.length, X = [...axis.xs, AW - 10], x0 = X[0], span = Math.max(1, X[N] - x0)
    const arrive: number[] = [], leave: number[] = []
    let t = 0.4
    X.forEach((x, i) => {
      if (i) t += 0.3 + (0.25 * (x - X[i - 1])) / AW
      arrive[i] = t
      if (i < N) t += clean(all[i]) ? 0.8 : 0.2
      if (i === first) t = Math.max(t, 1.8) // today's frame has slid in before the knob moves on
      leave[i] = t
    })
    const end = arrive[N], P = end + 10, back = P - 0.9
    const kf = (name: string, rows: Row[]) => {
      let last = -1
      const keep = rows.filter(([at]) => { const ok = at > last + 1e-4 && at <= P; if (ok) last = at; return ok })
      return '@keyframes ' + name + '{' + keep.map(([at, css, ease]) => ((at / P) * 100).toFixed(3) + '%{' + css + (ease ? ';animation-timing-function:' + ease : '') + '}').join('') + '}'
    }
    const run = (target: string, name: string, before = '') => '.tm.play.auto ' + target + '{animation:' + before + name + ' ' + P.toFixed(2) + 's linear infinite both}'
    const out: string[] = []
    // the knob and the line it leaves behind
    const path = (css: (x: number) => string): Row[] => [[0, css(x0)], ...X.flatMap((x, i): Row[] => [[arrive[i], css(x), 'linear'], [leave[i], css(x), GO]]), [back, css(X[N]), GO], [P, css(x0)]]
    out.push(kf('tma-knob', path((x) => 'transform:translateX(' + x.toFixed(1) + 'px)')), run('.tm-knob', 'tma-knob', 'tm-fade .4s .3s both,'))
    out.push(kf('tma-prog', path((x) => 'transform:scaleX(' + ((x - x0) / span).toFixed(4) + ')')), run('.tm-prog', 'tma-prog'))
    // a pulse on every dot as the knob gets there
    X.forEach((_, i) => out.push(
      kf('tma-p' + i, [[0, 'opacity:0;transform:scale(1)'], [arrive[i] - 0.02, 'opacity:0;transform:scale(1)'], [arrive[i], 'opacity:.9;transform:scale(1)', 'ease-out'], [arrive[i] + 0.7, 'opacity:0;transform:scale(2)'], [P, 'opacity:0;transform:scale(2)']]),
      run('.tm-j' + i + '::before', 'tma-p' + i),
    ))
    // the left frame: the resting picture lies underneath; each later pictured capture fades in over it when the knob gets there, and all are gone again at today
    const over = all.map((c, i) => (clean(c) && i !== first && i > first ? i : -1)).filter((i) => i >= 0)
    over.forEach((i, j) => {
      const next = over[j + 1]
      const off: Row[] = next !== undefined ? [[arrive[next] + 0.5, 'opacity:1'], [arrive[next] + 0.52, 'opacity:0']] : [[end + 0.1, 'opacity:1', EASE], [end + 0.7, 'opacity:0']]
      out.push(kf('tma-o' + i, [[0, 'opacity:0'], [arrive[i] - 0.1, 'opacity:0', EASE], [arrive[i] + 0.45, 'opacity:1'], ...off, [P, 'opacity:0']]), run('.tm-pic img.o' + i, 'tma-o' + i, 'tm-push 14s cubic-bezier(.3,0,.6,1) .9s both,'))
      const until = next !== undefined ? arrive[next] : end
      out.push(kf('tma-l' + i, [[0, 'opacity:0;transform:translateY(8px)'], [arrive[i] + 0.12, 'opacity:0;transform:translateY(8px)', EASE], [arrive[i] + 0.45, 'opacity:1;transform:none'], [until, 'opacity:1;transform:none'], [until + 0.12, 'opacity:0;transform:none'], [P, 'opacity:0;transform:none']]), run('.tm-lab b.o' + i, 'tma-l' + i))
    })
    if (over.length) out.push(
      kf('tma-l' + first, [[0, 'opacity:1;transform:none'], [arrive[over[0]], 'opacity:1;transform:none'], [arrive[over[0]] + 0.12, 'opacity:0;transform:none'], [end + 0.1, 'opacity:0;transform:translateY(8px)', EASE], [end + 0.5, 'opacity:1;transform:none'], [P, 'opacity:1;transform:none']]),
      run('.tm-lab b.o' + first, 'tma-l' + first),
    )
    return { css: out.join('\n'), end: Math.round(end * 1000) }
  }, [all, axis, first])

  // the keyframes live in the document head (one style element, replaced when the data changes), not in the beat's own markup
  useLayoutEffect(() => {
    const st = document.createElement('style'); st.dataset.tm = 'scrub'; st.textContent = auto.css; document.head.appendChild(st)
    return () => st.remove()
  }, [auto])

  const el = useRef<HTMLDivElement>(null)
  const geo = useRef<{ left: number; k: number } | null>(null)
  const pick = (e: React.PointerEvent) => {
    if (e.type === 'pointerdown') { const r = el.current!.getBoundingClientRect(); geo.current = { left: r.left, k: AW / r.width }; el.current!.setPointerCapture(e.pointerId) }
    if (!geo.current || (e.type === 'pointermove' && !(e.buttons & 1))) return
    const x = (e.clientX - geo.current.left) * geo.current.k
    let best = -1; axis.xs.forEach((cx, k) => { if (clean(all[k]) && (best < 0 || Math.abs(cx - x) < Math.abs(axis.xs[best] - x))) best = k })
    if (best >= 0 && (best !== sel || !manual)) setSel(best)
  }

  const year = when(all[first]).slice(0, 4)
  const was = tm.line?.then?.text || all[first].headline || null
  const now = tm.line?.now?.text || tm.conclusion?.title || tm.conclusion?.text || null
  const x0 = axis.xs[0], xs = axis.xs[sel] ?? x0

  return (
    <div className={'tm' + (play ? ' play' : '') + (manual ? ' manual' : ' auto')}>
      <h1 className="dz-headline tm-in" style={{ animationDelay: '0ms' }}>Their site, {year} <span className="tm-arrow">→</span> today.</h1>
      <div className="dz-sub tm-in" style={{ animationDelay: '70ms' }}>Keenable Time Machine, {all.length} captures</div>

      <div className={'tm-axis tm-in' + (on ? ' dz-live' : '')} style={{ animationDelay: '140ms' }} ref={el} onPointerDown={pick} onPointerMove={pick}>
        <div className="tm-rail" />
        <div className="tm-prog" style={{ left: x0, width: AW - 10 - x0, transform: manual ? 'scaleX(' + (xs - x0) / Math.max(1, AW - 10 - x0) + ')' : undefined }} />
        {axis.years.map((y) => <span key={y.y} className="tm-year" style={{ left: y.x }}>{y.y}</span>)}
        {all.map((c, k) => <i key={c.as_of} className={'tm-joint tm-j' + k + (clean(c) ? ' ok' : '') + (manual && k === sel ? ' on' : '')} style={{ left: axis.xs[k], animationDelay: 260 + k * 70 + 'ms' }} />)}
        <i className={'tm-joint ok tm-j' + all.length} style={{ left: AW - 10, animationDelay: 260 + all.length * 70 + 'ms' }} />
        <i className="tm-knob" style={{ transform: manual ? 'translateX(' + xs + 'px)' : undefined }} />
      </div>

      <div className="tm-pair l-deck">
        <div className={'tm-plane l-plane is-right' + (on ? ' is-in' : '')}>
          <figure className="tm-win pic" style={{ animationDelay: '420ms' }}>
            {/* the other captures, as a deck behind: blank cards, one step back each (never readable) */}
            {all.slice(1).map((c, d) => <i key={c.as_of} className="tm-back tm-fd" style={{ transform: 'translate3d(0,' + -(d + 1) * 10 + 'px,' + -(d + 1) * 40 + 'px)', animationDelay: 560 + d * 70 + 'ms' }} />)}
            <div className="tm-card l-z1 tm-fd" style={{ animationDelay: '420ms' }}>
              <div className="tm-bar"><i /><i /><i /><span className="tm-lab">{all.map((c, k) => clean(c) && <b key={c.as_of} className={'o' + k + (k === sel ? ' on' : '')}>{monthYear(when(c))}</b>)}</span></div>
            </div>
            <div className="tm-pic l-z2 tm-fd" style={{ animationDelay: '490ms' }}>
              {all.map((c, k) => clean(c) && <img key={c.as_of} className={'o' + k + (k === sel ? ' on' : '')} src={c.img!} alt="" decoding="sync" draggable={false} />)}
            </div>
          </figure>
          <figure className="tm-win slide" style={{ animationDelay: '1300ms' }}>
            <div className="tm-card l-z1 tm-fd" style={{ animationDelay: '1300ms' }}>
              <div className="tm-bar"><i /><i /><i /><span>Today</span></div>
            </div>
            <div className="tm-pic l-z3 tm-fd" style={{ animationDelay: '1370ms' }}><img className="on" src={today.img!} alt="" decoding="sync" draggable={false} /></div>
          </figure>
        </div>
      </div>

      {was && now && (
        <div className="tm-line">
          <span className={'was tm-in' + (tm.line?.then?.still_on_page_today === false ? ' gone' : '')} style={{ animationDelay: auto.end + 'ms' }}>“{was}”</span>
          <span className="tm-arrow tm-in" style={{ animationDelay: auto.end + 150 + 'ms' }}>→</span>
          <b className="tm-in" style={{ animationDelay: auto.end + 300 + 'ms' }}>“{now}”</b>
        </div>
      )}
    </div>
  )
}
