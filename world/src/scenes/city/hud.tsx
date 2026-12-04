// The type over the world: white cards on the city (the look of 16:07 EET 3.12.: white, few words, big numbers that count up).
// The counters at Startup Sauna, the city name, the ads count, the tile credits. Owner: lane city.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Beat, CityId } from '../../contract'
import './hud.css'
import { S, cover, dayEnd, onCover } from './state'
import { CITY_CENTRE } from './views'
import { Orbit } from './orbit'

const EET = (iso: string | number) => new Date(new Date(iso).getTime() + 2 * 3600e3).toISOString().slice(11, 16)
const fmt = (n: number) => n.toLocaleString('en-US')
const i = (n: number) => ({ '--i': n }) as CSSProperties

/** how many of a sorted list of times are at or before t */
function upTo(a: number[], t: number) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m + 1; else hi = m } return lo }

/** counts over the day, replayed from the real event times, sped up to ms; they end exactly on day.json totals */
function useReplay(ms: number, run: boolean) {
  const day = S.day
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!run) return
    let raf = 0
    const t0 = performance.now()
    const tick = () => { const k = Math.min(1, (performance.now() - t0) / ms); setT(k); if (k < 1) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [run, ms])
  const series = useMemo(() => {
    const found: number[] = [], pages: number[] = [], films: number[] = []
    if (day) for (const e of day.events) {
      const et = Date.parse(e.t)
      if (!Number.isFinite(et)) continue
      if (e.kind === 'found') found.push(et)
      else if (e.kind === 'page') pages.push(et)
      else if (e.kind === 'film') films.push(et)
    } else for (const b of S.biz) { const et = Date.parse(b.foundAt); if (Number.isFinite(et)) found.push(et) }
    const num = (a: number, b: number) => a - b
    return { found: found.sort(num), pages: pages.sort(num), films: films.sort(num) }
  }, [day])
  const start = day ? Date.parse(day.firstHuntAt) : (series.found[0] ?? Date.now())
  // the clock runs to the real time now; the counts are the snapshot's (day.json), so they stand still after it
  const end = useMemo(() => dayEnd(), [run, day])
  const [live, setLive] = useState(0)
  const done = t >= 1
  useEffect(() => {
    if (!done) return
    const id = window.setInterval(() => setLive(Date.now()), 10000)
    return () => clearInterval(id)
  }, [done])
  // ease out: the morning goes fast, the last minutes land slowly
  const k = 1 - Math.pow(1 - t, 2.2)
  const now = done ? Math.max(end, live) : start + (end - start) * k
  // some found businesses carry no time (day.json sources): the replay is scaled so every counter ends on its total
  const at = (a: number[], total: number) => (t >= 1 ? total : a.length ? Math.min(total, Math.round((upTo(a, now) / a.length) * total)) : Math.round(total * k))
  const tot = day?.totals
  const total = { found: tot?.found ?? series.found.length, pages: tot?.pagesRead ?? series.pages.length, films: tot?.films ?? S.biz.filter((b) => b.film).length }
  return { now, start, done, hasPages: !!day, total, found: at(series.found, total.found), pages: at(series.pages, total.pages), films: at(series.films, total.films) }
}

/** one big number with its label; as wide as its final value from the start, so nothing moves while it counts */
function Num({ v, end, label, n, mark }: { v: number; end: number; label: string; n: number; mark?: boolean }) {
  return <div className="ch-num" style={i(n)}><b style={{ minWidth: fmt(end).length - (end >= 1000 ? 0.55 : 0) + 'ch' }}>{fmt(v)}</b><span>{mark && <i className="ch-mark" />}{label}</span></div>
}

/** keeps its child for the 250 ms it takes to leave */
function Fade({ on, children }: { on: boolean; children: (out: boolean) => ReactNode }) {
  const [live, setLive] = useState(on)
  useEffect(() => {
    if (on) { setLive(true); return }
    const t = window.setTimeout(() => setLive(false), 280)
    return () => clearTimeout(t)
  }, [on])
  return on || live ? <>{children(!on)}</> : null
}

function Counters({ run, out }: { run: boolean; out: boolean }) {
  const r = useReplay(6000, run)
  return (
    <div className={'ch-card ch-counters' + (out ? ' out' : '')}>
      <h1 style={i(0)}>Working since {EET(r.start)}</h1>
      <p style={i(1)}>Startup Sauna, Espoo. <span className={'ch-now' + (r.done ? ' on' : '')}>Now {EET(r.done ? r.now : Date.now())}.</span></p>
      <div className="ch-nums">
        <Num v={r.found} end={r.total.found} label="businesses found" n={2} />
        {r.hasPages && <Num v={r.pages} end={r.total.pages} label="pages read with Keenable" n={3} />}
        <Num v={r.films} end={r.total.films} label="films finished" n={4} />
      </div>
    </div>
  )
}

function CityLine({ city, out }: { city: CityId; out: boolean }) {
  // the chain of the whole pitch, in its words: found (day.json, every business the hunt turned up in this city), worth an ad
  // (the ones kept: the pins), films
  const list = S.biz.filter((b) => b.city === city)
  const films = list.filter((b) => b.film).length
  const found = Math.max(list.length, S.day?.totals?.perCity?.[city]?.found ?? 0)
  return (
    <div className={'ch-card ch-city' + (out ? ' out' : '')}>
      <h1 style={i(0)}>{CITY_CENTRE[city].name}</h1>
      <p style={i(1)}>{found} found, {list.length} worth an ad{films ? ', ' + films + (films === 1 ? ' film' : ' films') : ''}.</p>
    </div>
  )
}

/** 0..1 over ms, once; one rAF that ends itself */
function useRamp(ms: number, run: boolean) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!run) return
    let raf = 0
    const t0 = performance.now()
    const tick = () => { const k = Math.min(1, (performance.now() - t0) / ms); setT(k); if (k < 1) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [ms, run])
  return t
}

interface AdCount { read: number; runs: number; video: number }
const okCount = (c: unknown): c is { researched: number; runsAds: number; videoAds: number } => { const x = c as Record<string, unknown> | null; return !!x && Number.isFinite(x.researched) && Number.isFinite(x.runsAds) && Number.isFinite(x.videoAds) }
/** the count of the ads beat: every business researched today (day.json totals.ads, one count with the pins); counted from the pins when the file does not carry it */
function adCounts(): AdCount {
  const ads = (S.day?.totals as Record<string, unknown> | undefined)?.ads
  if (okCount(ads)) return { read: ads.researched, runs: ads.runsAds, video: ads.videoAds }
  const list = S.biz
  return { read: list.filter((b) => b.ownAds).length, runs: list.filter((b) => (b.ownAds?.running ?? 0) > 0).length, video: list.filter((b) => b.ownAds?.hasVideo).length }
}

function Ads({ out }: { city: CityId; out: boolean }) {
  const c = useMemo(() => adCounts(), [S.day, S.biz])
  // the count runs with the wave over the pins: researched first, then who runs ads, then who has no video ad
  const t = useRamp(2300, !out)
  const ease = (a: number, b: number) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return 1 - Math.pow(1 - k, 3) }
  return (
    <div className={'ch-card ch-ads' + (out ? ' out' : '')}>
      <h1 style={i(0)}>Their own ads</h1>
      <p style={i(1)}>Meta Ad Library, read today. All cities.</p>
      <div className="ch-nums">
        <div className="ch-num" style={i(2)}>
          <div className="ch-of"><b style={{ minWidth: fmt(c.video).length + 'ch' }}>{fmt(Math.round(c.video * ease(0.45, 1)))}</b><em>of {fmt(Math.round(c.read * ease(0.04, 0.5)))}</em></div>
          <span><i className="ch-mark" />researched businesses have a video ad</span>
        </div>
      </div>
      <p className="ch-cap" style={i(3)}>{c.runs} run ads at all.</p>
    </div>
  )
}

function Attrib() {
  const [lines, setLines] = useState<string[]>([])
  const last = useRef('')
  useEffect(() => {
    const id = window.setInterval(() => {
      const a = S.world?.readAttributions() ?? []
      const k = a.join('|')
      if (k !== last.current) { last.current = k; setLines(a) }
    }, 1000)
    return () => clearInterval(id)
  }, [])
  return <div className="city-attrib">{lines.length ? lines.join(' · ') : 'Google'} · 3D tiles via Cesium ion</div>
}

export function Hud({ beat, city }: { beat: Beat; city: CityId; dossier: boolean }) {
  const id = beat.id
  // the cards are drawn for a 1920x1080 screen and scale with the window (a MacBook mirroring the projector is 1512 wide)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const fit = () => root.current?.style.setProperty('--ch-z', Math.min(window.innerWidth / 1920, window.innerHeight / 1080).toFixed(4))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  // under the shell's loading cover nothing plays: the card comes in and counts when the cover lifts
  const [up, setUp] = useState(cover.up)
  useEffect(() => onCover(() => setUp(false)), [])
  if (up && cover.up) return <div className="ch-root" ref={root}><Attrib /></div>
  return (
    <div className="ch-root" ref={root}>
      <Fade on={id === 'sauna'}>{(out) => <Counters run={!out} out={out} />}</Fade>
      <Fade on={id === 'pins'}>{(out) => <CityLine city={city} out={out} />}</Fade>
      <Fade on={id === 'ads'}>{(out) => <Ads city={city} out={out} key={city} />}</Fade>
      {id === 'orbit' && <Orbit />}
      <Attrib />
    </div>
  )
}
