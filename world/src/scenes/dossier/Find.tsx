// Find: built by lane dossier. Beat "find": the finding pipeline as one machine on the white sheet.
// Headline, then the search field (one real Keenable query at a time), then the shared architecture view (world/src/shared/pipes):
// Keenable search -> pages read -> judged (the real share falls out) -> kept, and on to the lane's next steps. The counts live at
// the stations. Under it the kept businesses that have a real picture land as small photo tiles in the real order they were kept,
// on a tilted plane (the show's depth rule, tokens.css: l-deck / l-plane / l-z1..3); the business the pitch opens next is the
// first tile, raised, tied to its building with the lane's hairline.
// Data: ./data/dossier/find-<city>.json (world/tools/dossier/find.ts); every number and picture keeps its source there.
// Drive: React renders once per entry and once per step of the replay (6 times). Everything of this file that moves is a
// CSS animation with a delay (transform and opacity only). Nothing runs when the beat is off: the content is unmounted.
import { Component, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './Find.css'
import { useShow } from '../../store'
import { Pipes, type PipeFlow, type PipeStage } from '../../shared/pipes'
import { Leader, toCanvas, useAnchor, useJSON, useSteps, warmImage } from './lib'

type Ev = { t: number; k: string; x: string; slug?: string; lat?: number; lon?: number; img?: string | null; src: string }
type Tot = { n: number; via: string; src: string }
type FindData = {
  city: string; totals: Record<string, Tot>; events: Ev[]; ticker?: { x: string; src: string }[]; warm?: string[]
  pipes?: { stages: (PipeStage & { src: string })[]; flows: (PipeFlow & { n: number | null; src: string })[] }
}
type Tile = { slug: string; img: string | null; name: string; hero: boolean; x: number; y: number; at: number }

const PLANE = { x: 716, y: 812, w: 1092, h: 188 }   // the tilted plane with the tiles, inside the sheet's content column
const PAD = 14, GAP = 8, ROWS = 2
const STATION_AT = [1100, 2200, 3300]  // ms after entry: the replay reaches pages read, judged, kept
const STATIONS = ['search', 'read', 'judged', 'kept']
const PLANE_AT = 3000                  // the plane with the tiles settles
const TILE_T0 = 3300, TILE_SPAN = 2600 // the kept ones land over this window, in their real order
const GAP_CAP = 60000                  // real ms: a longer pause between two kept businesses is shortened to this
const QN = 6, Q_EACH = 1.9             // queries in the search field, seconds each (Find.css fd-q runs QN * Q_EACH s)

/** the shared 3D view is another lane's code: if it throws, this beat keeps its headline, search field and tiles and shows the stations flat */
class Guard extends Component<{ flat: ReactNode; children: ReactNode }, { bad: boolean }> {
  state = { bad: false }
  static getDerivedStateFromError() { return { bad: true } }
  componentDidCatch(e: unknown) { console.warn('find: the pipes view failed, showing the stations flat', e) }
  render() { return this.state.bad ? this.props.flat : this.props.children }
}

const fmt = (n: number) => (n < 1000 ? String(n) : String(n).replace(/\B(?=(\d{3})+$)/g, ','))

function prep(d: FindData, hero: string | null) {
  // one tile for every kept business; one without a real picture gets a clean tile with its initial, never a made-up picture
  const keeps = d.events.filter((e) => e.k === 'keep' && e.slug)
  const n = keeps.length
  const cols = Math.max(1, Math.ceil(n / ROWS))
  const cw = (PLANE.w - 2 * PAD - (cols - 1) * GAP) / cols, ch = (PLANE.h - 2 * PAD - (ROWS - 1) * GAP) / ROWS
  // when each lands: half the real rhythm (gaps capped), half an even beat, so no two land together and none waits
  let acc = 0; const real = keeps.map((e, i) => (i ? (acc += Math.min(e.t - keeps[i - 1].t, GAP_CAP)) : 0))
  // where: the business the pitch opens next takes the first cell (its line leaves the sheet from there), the others follow in real order
  const hi = keeps.findIndex((e) => e.slug === hero)
  let k = hi >= 0 ? 1 : 0
  const tiles: Tile[] = keeps.map((e, i) => {
    const cell = i === hi ? 0 : k++
    return { slug: e.slug!, img: e.img || null, name: e.x || e.slug!, hero: i === hi, x: PAD + (cell % cols) * (cw + GAP), y: PAD + Math.floor(cell / cols) * (ch + GAP), at: TILE_T0 + TILE_SPAN * (0.5 * (n > 1 ? i / (n - 1) : 0) + 0.5 * (acc ? real[i] / acc : 0)) }
  })
  const h = tiles.find((t) => t.hero) || null
  const he = hi >= 0 ? keeps[hi] : null
  const qsAll = d.ticker?.length ? d.ticker.map((q) => q.x) : d.events.filter((e) => e.k === 'q' && e.x.split(/\s+/).length <= 6).map((e) => e.x)
  const qs = qsAll.length ? Array.from({ length: QN }, (_, i) => qsAll[i % qsAll.length]) : []
  // the shared component gets plain props: the sources stay in the JSON
  const stages: PipeStage[] = (d.pipes?.stages || []).map((s) => ({ id: s.id, label: s.label, ...(s.count != null ? { count: s.count } : {}), ...(s.unit ? { unit: s.unit } : {}) }))
  // director 17:26: the search flow carries the real queries as chips; a flow that drops items carries no pictures (they were kept businesses, falling off grey)
  const chips = qsAll.slice(0, 8).map((q) => 'chip:' + q)
  const flows: PipeFlow[] = (d.pipes?.flows || []).map((f) => {
    const thumbs = f.from === 'search' && chips.length ? chips : f.drop ? [] : f.thumbs || []
    return { from: f.from, to: f.to, rate: f.rate, ...(thumbs.length ? { thumbs } : {}), ...(f.drop ? { drop: f.drop } : {}) }
  })
  return { n: d.totals.kept?.n ?? n, cw, ch, tiles, qs, stages, flows, lat: he?.lat, lon: he?.lon, tie: !!h,
    // ascending: pages read, judged, the plane settles, kept, the first tile has landed and the plane is still
    steps: [STATION_AT[0], STATION_AT[1], PLANE_AT, STATION_AT[2], Math.max((h ? h.at : TILE_T0) + 350, PLANE_AT + 1000)] }
}

function Run({ d, on, hero }: { d: FindData; on: boolean; hero: string | null }) {
  const p = useMemo(() => prep(d, hero), [d, hero])
  const step = useSteps(on, p.steps)
  const station = STATIONS[(step >= 1 ? 1 : 0) + (step >= 2 ? 1 : 0) + (step >= 4 ? 1 : 0)]
  const tied = step >= 5 && p.tie
  // where the hairline ends: the raised tile's left edge as it stands on the tilted plane, read once when the line starts
  const root = useRef<HTMLDivElement>(null)
  const [to, setTo] = useState<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const e = tied ? root.current?.querySelector('.fd-tile.hero') : null; if (!e) return
    const r = e.getBoundingClientRect(), c = toCanvas(r.left, r.top + r.height / 2)
    setTo({ x: Math.round(c.x) - 6, y: Math.round(c.y) })
  }, [tied])
  // the end of the hairline on the building: a white dot (the city draws its own red pin there)
  const dot = useRef<HTMLDivElement>(null), at = useRef({ x: NaN, y: NaN, vis: true })
  useAnchor(on && tied, p.lat, p.lon, (x, y, vis) => {
    const e = dot.current, l = at.current; if (!e || (Math.abs(x - l.x) < 0.5 && Math.abs(y - l.y) < 0.5 && vis === l.vis)) return
    l.x = x; l.y = y; l.vis = vis; e.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)'; e.style.opacity = vis ? '1' : '0'
  })
  return (
    <div className="fd-run" ref={root}>
      <h1 className="dz-headline dz-land fd-h">{fmt(p.n)} businesses worth an ad.</h1>
      {p.qs.length > 0 && (
        <div className="fd-search dz-land" style={{ animationDelay: '70ms' }}>
          <svg width="24" height="24" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></svg>
          <div className="fd-qs">{p.qs.map((q, i) => <span key={i} className="fd-q" style={{ animationDelay: (0.3 + i * Q_EACH).toFixed(2) + 's' }}>{q}</span>)}</div>
        </div>
      )}
      {p.stages.length > 0 && (
        <div className="fd-pipes dz-land" style={{ animationDelay: '140ms' }}>
          <Guard flat={<div className="fd-flat">{p.stages.map((s) => <div key={s.id} className={s.id === station ? 'on' : ''}>{s.count != null && <b>{fmt(s.count)}</b>}<span>{s.label}</span></div>)}</div>}>
            <Pipes stages={p.stages} flows={p.flows} active={station} on={on} />
          </Guard>
        </div>
      )}
      <div className="fd-deck l-deck" style={{ left: PLANE.x, top: PLANE.y, width: PLANE.w, height: PLANE.h }}>
        <div className={'fd-plane l-plane is-right' + (step >= 3 ? ' is-in' : '')}>
          <div className="fd-tray l-z1" />
          {p.tiles.map((t) => (
            <div key={t.slug} className={t.hero ? 'fd-tile hero l-z3' : 'fd-tile l-z2'} style={{ left: t.x, top: t.y, width: p.cw, height: p.ch, animationDelay: Math.round(t.at) + 'ms' }}>{t.img ? <img src={t.img} alt="" /> : <span className="fd-ini">{t.name.trim().slice(0, 1).toUpperCase()}</span>}</div>
          ))}
        </div>
      </div>
      {tied && to && p.lat != null && p.lon != null && <><Leader on={on} lat={p.lat} lon={p.lon} to={to} dot={false} /><div ref={dot} className="fd-dot"><i /></div></>}
    </div>
  )
}

export function Find({ on, city }: { on: boolean; city: string }) {
  const data = useJSON<FindData>('./data/dossier/find-' + city + '.json')
  const hero = useShow((s) => (s.show?.biz as Record<string, string> | undefined)?.[city]) || null
  const [run, setRun] = useState(0)
  const [mounted, setMounted] = useState(false)
  // the pictures (tiles, what rides through the pipes) are decoded when the data arrives (at load), not when the beat is entered
  useEffect(() => { data?.warm?.forEach((src) => { warmImage(src) }) }, [data])
  // every entry replays from the start; the content leaves the DOM once the beat has faded out
  useEffect(() => {
    if (on) { setRun((n) => n + 1); setMounted(true); return }
    const to = setTimeout(() => setMounted(false), 600)
    return () => clearTimeout(to)
  }, [on])
  // the class fd stays on this full-canvas element: the city lane reads its box to keep its screens clear of the sheet
  return <div className={on ? 'dz-beat fd' : 'dz-beat fd off'}>{data && mounted && <Run key={run + city} d={data} on={on} hero={hero} />}</div>
}
