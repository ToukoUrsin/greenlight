// Station 06, revision: one step of the pipeline as a picture.
// In: our test note and the film as delivered. Then the agent edits the code, the farm renders, a check passes. Out: the new film,
// and the time it really took (replayed from the run's own timestamps). Data: public/data/studio/revise-live.json (tools/studio/revise-live.ts)
// and revision.json (tools/studio/revision.ts). Sources, the code diff, clock times and machine counts stay in the JSON, not on the screen.
import { useEffect, useState, type CSSProperties } from 'react'
import type { Revision as R, ReviseLive } from '../data'
import { video } from '../data'
import { Vid, clamp } from '../common'

interface Live extends ReviseLive { noteShort?: string; clip?: { seconds: number }; changeFullAt?: number; bySlug?: Record<string, Live> }

const T_NOTE = 0.6   // the note arrives
const T0 = 1.0       // the clock starts
const RUN = 2.4      // the real run, note to checked film, replayed in this many seconds (short: an empty card must not read as a film still loading)
const END = T0 + RUN
const REST = END + 2.2
const REPLAY_EVERY = 5 // seconds the takes stay on the finished card before the picture stretch runs again
const HOLD = Number(new URLSearchParams(location.search).get('st_t') ?? NaN) // screenshots: freeze the station clock at this second
const DBG = new URLSearchParams(location.search).get('st_rev')               // screenshots: the station as another business gets it
const EASE = 'opacity .6s cubic-bezier(.2,.8,.2,1), transform .6s cubic-bezier(.2,.8,.2,1)'
const FW = 461, FH = 820 // one 9:16 take; the two of them are the hero. Not the full 888: tilted, they must stay clear of the pipeline strip under the station
const LEFT = 1680 - 2 * FW - 24 - 48
// a film frame: the hairline keeps a white frame of the film readable as a film on the white page
const FRAME: CSSProperties = { width: FW, height: FH, flex: 'none', position: 'relative', overflow: 'hidden', boxSizing: 'border-box', border: '1px solid var(--l-hair)', background: 'var(--l-bg-2)' }

/** seconds since the station came on; stops redrawing once everything has landed */
function useRun(on: boolean) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!on) { setT(0); return }
    if (!isNaN(HOLD)) { setT(HOLD); return }
    const t0 = performance.now(); let raf = 0, last = 0
    const f = (now: number) => {
      const s = (now - t0) / 1000
      if (s >= REST) { setT(REST); return }
      raf = requestAnimationFrame(f)
      if (now - last > 33) { last = now; setT(s) }
    }
    raf = requestAnimationFrame(f)
    return () => cancelAnimationFrame(raf)
  }, [on])
  return on ? t : 0
}

/** The two clips are the film's last seconds. They rest on the finished end card (the changed line readable): before alone until the
 *  new film lands, then both. Every few seconds both replay, in step, the stretch of the film before the card that is full of picture
 *  (inAt to outAt), then cut straight back to the finished card: the near-empty frames of the card building are never shown. */
function useTakes(a: string | undefined, b: string | undefined, on: boolean, landed: boolean, inAt: number, outAt: number, cardAt: number) {
  useEffect(() => {
    if (!on || !a || !b) return
    const A = video(a), B = video(b), vs = landed ? [A, B] : [A]
    let dead = false, timer = 0, poll = 0, wait = 0
    // all seek first and start together only when all are there, so the two films cannot be a few frames apart
    const together = (at: number) => {
      let left = vs.length, started = false
      const start = () => { if (dead || started) return; started = true; for (const v of vs) v.play().catch(() => {}) }
      const one = () => { if (--left <= 0) start() }
      for (const v of vs) { v.pause(); v.loop = false; v.addEventListener('seeked', one, { once: true }); try { v.currentTime = at } catch { one() } }
      clearTimeout(wait); wait = window.setTimeout(start, 500)
    }
    const card = () => { clearInterval(poll); together(cardAt); if (landed) timer = window.setTimeout(stretch, REPLAY_EVERY * 1000) }
    const stretch = () => {
      if (dead) return
      if (outAt - inAt < 1) { together(0); timer = window.setTimeout(stretch, REPLAY_EVERY * 1000); return } // a short clip is all picture: run it whole
      together(inAt)
      poll = window.setInterval(() => { if (A.currentTime >= outAt || A.ended) card() }, 40)
    }
    if (!landed) { B.pause(); try { B.currentTime = cardAt } catch { /* not ready yet */ } } // the new take waits, decoded, on its card
    card()
    return () => { dead = true; clearTimeout(timer); clearTimeout(wait); clearInterval(poll) }
  }, [a, b, on, landed, inAt, outAt, cardAt])
}

const quote = (s: string) => '\u201C' + s.replace(/"([^"]*)"/g, '\u2018$1\u2019') + '\u201D'
const enter = (i: number, d?: number) => ({ '--i': i, ...(d != null ? { '--d': d + 's' } : {}) }) as CSSProperties

export function Revision({ live, on, slug }: { d: R | null; live: ReviseLive | null; on: boolean; slug?: string | null }) {
  const all = live as Live | null
  const want = DBG ?? slug
  const L = (want && all?.bySlug?.[want]) || all
  const t = useRun(on)
  const landed = on && t >= END
  const dur = L?.clip?.seconds ?? 3
  // in and out points, read off the films: the scene before the card is full of picture until 0.6 s before the changed line starts to rise,
  // and the card is finished 1.4 s after the line is fully in (both on half seconds, where the clips have key frames)
  const chg = L?.changeAt ?? 0
  const cardAt = Math.min(Math.round(((L?.changeFullAt ?? chg + 0.3) + 1.4) * 2) / 2, Math.max(0, Math.floor((dur - 0.4) * 2) / 2))
  useTakes(L?.before, L?.after, on, landed, 0.5, chg - 0.6, cardAt)
  if (!L?.totalSeconds || !L.before || !L.after) return null

  const total = L.totalSeconds
  const p = clamp((t - T0) / RUN)
  const real = Math.round(total * p)
  const noteAt = +new Date(L.noteAt)
  const steps = (L.steps ?? []).filter((s) => s.seconds > 0.5).slice(0, 3).map((s, i) => {
    const a = (+new Date(s.startedAt) - noteAt) / 1000, b = (+new Date(s.endedAt) - noteAt) / 1000
    const now = total * p
    return { name: ['edit', 'render', 'check'][i], state: t < T0 || now < a ? 0 : now < b && !landed ? 1 : 2 }
  })
  const note = L.noteShort ?? L.note.split(' ').slice(0, 9).join(' ')
  return (
    <div className="l-deck" style={{ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'space-between' }}>
      {/* what goes in, and how long it took */}
      <div style={{ width: LEFT, flex: 'none', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '8px 0 4px' }}>
        <div>
          <h1 className="st-h1 st-enter" style={{ fontSize: 84, ...enter(0) }}>A change takes <em>minutes.</em></h1>
          <div className="st-sub st-enter" style={enter(1)}>Not two weeks of emails.</div>
        </div>
        <div className="st-enter" style={enter(0, T_NOTE)}>
          <div className="st-card" style={{ display: 'inline-block', maxWidth: 540, padding: '24px 30px', borderRadius: '28px 28px 28px 6px' }}>
            <div className="st-name" style={{ fontSize: 30, lineHeight: 1.25, fontWeight: 500 }}>{quote(note)}</div>
          </div>
          <div className="st-label" style={{ marginTop: 14, fontSize: 22 }}>our test note</div>
        </div>
        <div className="st-enter" style={enter(4)}>
          <div className="st-num" style={{ whiteSpace: 'nowrap' }}>
            {real >= 60 && <>{Math.floor(real / 60)}<small>min</small>{' '}</>}{real % 60}<small>s</small>
          </div>
          <div className="st-label" style={{ marginTop: 14, fontSize: 22 }}>note to checked film</div>
        </div>
      </div>

      {/* the film before, what the agent does, the film after: one tilted plane, the films standing off it, the new one highest */}
      <div className={'l-plane is-right' + (on ? ' is-in' : '')} style={{ width: 2 * FW + 24, height: FH, flex: 'none', position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div className="l-z2" style={{ ...FRAME }}>
          <Vid src={L.before} on={on} restart={false} style={{ width: '100%', height: '100%', background: L.beforePoster ? 'url(' + L.beforePoster + ') center / cover' : 'var(--l-bg-2)' }} />
          <div className="st-chip" style={{ position: 'absolute', left: 18, top: 18, fontSize: 22 }}>Before</div>
        </div>
        <div className={landed ? 'l-z3' : 'l-z2'} style={{ ...FRAME, transition: 'transform .9s cubic-bezier(.2,.8,.2,1), box-shadow .9s cubic-bezier(.2,.8,.2,1)' }}>
          <div className="st-label" style={{ position: 'absolute', left: 0, right: 0, top: '31%', textAlign: 'center', fontSize: 22, opacity: landed ? 0 : 1, transition: 'opacity .3s' }}>{steps.find((s) => s.state === 1)?.name === 'check' ? 'checking' : steps.find((s) => s.state === 1)?.name === 'edit' ? 'editing' : 'rendering'}</div>
          <div style={{ position: 'absolute', left: '50%', top: '38%', width: 180, height: 6, marginLeft: -90, borderRadius: 999, background: 'var(--l-hair)', overflow: 'hidden' }}>
            <div className="st-bar" style={{ transform: 'scaleX(' + p + ')' }} />
          </div>
          <div style={{ position: 'absolute', inset: 0, opacity: landed ? 1 : 0, transition: 'opacity .6s cubic-bezier(.2,.8,.2,1)' }}>
            <Vid src={L.after} on={landed} restart={false} style={{ width: '100%', height: '100%', background: L.afterPoster ? 'url(' + L.afterPoster + ') center / cover' : 'var(--l-bg-2)' }} />
          </div>
          <div className={'st-chip' + (landed ? ' ink' : ' quiet')} style={{ position: 'absolute', left: 18, top: 18, fontSize: 22, transition: 'background .6s, color .6s' }}>After</div>
        </div>
        {/* what happens in between: the three steps sit on the seam between the two films and land when they really started */}
        <div style={{ position: 'absolute', left: '50%', top: 490, transform: 'translateX(-50%) translateZ(110px)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          {steps.map((s) => (
            <div key={s.name} className={'st-chip' + (s.state === 1 ? ' ink' : '')} style={{ fontSize: 22, opacity: s.state ? 1 : 0, transform: s.state ? 'none' : 'translateY(12px)', transition: EASE + ', background .4s, color .4s' }}>
              {s.name}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
