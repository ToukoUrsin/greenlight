// Price (stepper "Offer"): the offer as one white card that stands off the sheet (the director's depth classes: l-deck, l-plane, l-z1..3):
// the business's real watermarked preview film playing, one ink button, and the address of the owner's page as the one reference to it.
// Flat beside it: the list price struck and the launch price. Under both, CREEM drawn as the show's shared 3D pipes: checkout, tax, paid,
// licence, signed webhook, watermark off. The stations light in the order and at the pace of a real test-mode sale, replayed from CREEM's
// signed webhook; the only green is the paid moment.
// White look: the sheet is the lane's; this beat lives in x 716..1832, y 124..1000 (the pipes' box is the sheet's whole lower band).
// Data: public/data/dossier/price.json, built by world/tools/dossier/price.ts (every source is kept there, none is drawn here).
// No per-frame React state: entries are CSS animations with delays, the price is written through a ref, the plane's entry and the active
// station are step counters (one render per step). The film and the pipes are mounted only while the beat is on.
import { useMemo, useRef, type CSSProperties } from 'react'
import './Price.css'
import { useEntry, useFrame, useJSON, useLinger, useSteps } from './lib'
import { Pipes } from '../../shared/pipes'
import type { PipeFlow, PipeStage } from '../../shared/pipes'

type Cap = { slug: string; phone: { paid: boolean; code: string | null; button: string | null } }
type Film = { video?: string; poster?: string }
type BizPage = { slug: string; name: string; page: Cap | null; film?: Film | null }
type Station = { id: string; label: string; count?: number; unit?: string; at: string | null; src: string }
type PriceData = {
  site: string
  price: { list_eur: number; launch_eur: number; hours: number; src: string }
  creem: { mode: string; replay: { from: string; to: string; src: string }; pipe?: { stages: Station[]; rate: number; rate_src: string } } | null
  biz: Record<string, BizPage>
}

// the beat's clock, ms after entry (70 ms stagger). Touko's line is about eight seconds: the button is pressed at 1.7 s, the payment is in
// the checkout at 2.0 s and the watermark is off by 6.7 s.
const T_HEAD = 0, T_CARD = 70, T_SIDE = 140, T_PIPES = 350
const T_NUM = 500, COUNT_MS = 900, T_PRESS = 1700, T_RUN = 2000, RUN_MS = 2000, MIN_GAP = 700, T_BACK = 2600
const NONE: number[] = [], CARD_IN = [T_CARD]
const delay = (ms: number): CSSProperties => ({ animationDelay: ms + 'ms' })

export function Price({ on, slug }: { on: boolean; slug: string | null }) {
  const n = useEntry(on)
  const d = useJSON<PriceData>('./data/dossier/price.json')
  const live = useLinger(on, 300)                  // stay through the 250 ms fade-out, then unmount: nothing runs while the beat is off
  return (
    <div className={on ? 'dz-beat pr-root' : 'dz-beat pr-root off'}>
      {d && slug && (on || live) && <Body key={slug + n} on={on} d={d} slug={slug} />}
    </div>
  )
}

function Body({ on, d, slug }: { on: boolean; d: PriceData; slug: string }) {
  const b: BizPage | undefined = d.biz[slug]          // only the opened business: never another business's film or page
  const ph = b?.page && b.page.slug === slug ? b.page.phone : null
  const film = b?.film ?? null
  const creem = d.creem
  // the pipe and its replay: checkout to webhook at their real pace, sped up; stations under 0.7 s apart are held 0.7 s apart so each
  // can be seen to light. The last time is when the view goes back to the whole pipe.
  const plan = useMemo(() => {
    const pipe = creem?.pipe
    if (!creem || !pipe || !pipe.stages.length) return null
    const from = new Date(creem.replay.from).getTime(), to = new Date(creem.replay.to).getTime()
    const speed = Math.max(1, to - from) / RUN_MS
    let last = -1e9
    const times = pipe.stages.map((s) => {
      const real = s.at ? T_RUN + Math.max(0, new Date(s.at).getTime() - from) / speed : 0
      return (last = Math.round(Math.max(T_RUN, last + MIN_GAP, real)))
    })
    const stages: PipeStage[] = pipe.stages.map((s) => ({ id: s.id, label: s.label.replace(' ', '\n'), ...(s.count != null ? { count: s.count } : {}), ...(s.unit ? { unit: s.unit } : {}) }))
    const flows: PipeFlow[] = stages.slice(1).map((s, i) => ({ from: stages[i].id, to: s.id, rate: pipe.rate }))
    return { stages, flows, times: [...times, last + T_BACK], paid: stages.findIndex((s) => s.id === 'paid') }
  }, [creem])
  const step = useSteps(on, plan ? plan.times : NONE)
  const active = plan && step > 0 && step <= plan.stages.length ? plan.stages[step - 1].id : null
  const paid = !!plan && plan.paid >= 0 && step > plan.paid   // from the moment the payment lands: the only green on the beat
  const up = useSteps(on, CARD_IN) > 0               // the plane settles from twice the tilt: the class goes on one step after mounting
  const offer = !!(ph && !ph.paid && ph.code)        // the launch price is on this owner's page right now
  const list = d.price.list_eur, now = offer ? d.price.launch_eur : list
  const address = d.site.replace(/^https?:\/\//, '') + '/v/' + slug
  return (
    <>
      <h1 className="dz-headline pr-head pr-in" style={delay(T_HEAD)}>EUR {list}. One button.</h1>

      <div className="pr-stage l-deck">
        <div className={up && on ? 'pr-plane l-plane is-right is-in' : 'pr-plane l-plane is-right'}>
          <div className="pr-card l-z1">
            <div className="pr-url">{address}</div>
            <div className="pr-film l-z2">
              {film && (film.video || film.poster)
                ? film.video
                  ? <video className="pr-vid" src={film.video} poster={film.poster} muted loop autoPlay playsInline preload="auto" />
                  : <img className="pr-vid" src={film.poster} alt="" />
                : <div className="pr-none">Not on the site yet</div>}
            </div>
            <div className="pr-btn l-z3">
              <div className="pr-pill" style={delay(T_PRESS)}>{ph && !ph.paid && ph.button ? ph.button : 'Buy the ad, EUR ' + now.toFixed(now % 1 ? 2 : 0)}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="pr-side">
        {offer && <div className="pr-was pr-in" style={delay(T_SIDE)}><s>EUR {list}</s></div>}
        <div className="pr-now pr-in" style={delay(T_SIDE + 70)}>
          <span className="pr-cur">EUR</span>
          <Count on={on} from={offer ? list : 0} to={now} dp={now % 1 ? 2 : 0} at={T_NUM} />
        </div>
        <div className="pr-launch dz-sub pr-in" style={delay(T_SIDE + 140)}>
          {offer ? <>first {d.price.hours} hours</> : <>EUR {d.price.launch_eur.toFixed(2)} in the first {d.price.hours} hours</>}
        </div>
      </div>

      {creem && plan && (
        <>
          <div className="pr-cap dz-cap pr-in" style={delay(T_PIPES)}>CREEM, {creem.mode} mode</div>
          <div className={paid ? 'pr-pipes pr-in is-paid' : 'pr-pipes pr-in'} style={delay(T_PIPES + 70)}>
            <Pipes stages={plan.stages} flows={plan.flows} active={active} on={on} tone={paid ? 'paid' : 'ink'} />
          </div>
        </>
      )}
    </>
  )
}

/** the price, counted once from the list price to what the button charges, written straight to the DOM; the hidden copy holds the width */
function Count({ on, from, to, dp, at }: { on: boolean; from: number; to: number; dp: number; at: number }) {
  const el = useRef<HTMLElement>(null), done = useRef(false)
  useFrame(on, (t) => {
    if (done.current || !el.current) return
    const k = Math.min(1, Math.max(0, (t - at) / COUNT_MS))
    el.current.textContent = (from + (to - from) * (1 - Math.pow(1 - k, 3))).toFixed(dp)
    if (k >= 1) done.current = true
  })
  return <div className="pr-n"><i>{to.toFixed(dp)}</i><b ref={el}>{from.toFixed(dp)}</b></div>
}
